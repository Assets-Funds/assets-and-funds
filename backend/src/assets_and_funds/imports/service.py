"""The import pipeline: hash, detect, validate everything, then store in one transaction."""

import hashlib
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.formats import detect, read_rows
from assets_and_funds.models import Account, ImportFile
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.services.classifier import classified
from assets_and_funds.services.income_profile import refresh_income
from assets_and_funds.telemetry import get_logger, logged

FILE_CHANNELS = ("file-import", "manual")


@dataclass(frozen=True)
class ImportResult:
    """What an import did, or would do with ``dry_run``."""

    status: Literal["imported", "duplicate", "dry-run"]
    format_id: str
    positions: int
    cash: int
    movements: int = 0


@logged("File import finished")
async def import_file(
    session: AsyncSession,
    connection_id: str,
    filename: str,
    content: bytes,
    now: datetime,
    dry_run: bool = False,
) -> ImportResult:
    """Import one file into a connection.

    The same bytes twice on one connection change nothing. Any invalid row rejects the whole file.
    MyInvestor movement files can supplement a private API connection without updating its state.
    A positions file replaces all positions of the connection; a cash file updates its accounts.

    Raises:
        ParseError: Unknown format, unexpected column, invalid value or wrong connection channel.
        ConnectionNotFoundError: If ``connection_id`` is unknown.
    """
    connection = await ConnectionRepository(session).get(connection_id)
    private_myinvestor = (
        connection.provider_id == "myinvestor" and connection.channel == "private-api"
    )
    if connection.channel not in FILE_CHANNELS and not private_myinvestor:
        raise ParseError(f"connection reads through {connection.channel}, not from files")
    sha = hashlib.sha256(content).hexdigest()
    known = await session.scalar(
        select(ImportFile).where(
            ImportFile.connection_id == connection_id, ImportFile.sha256 == sha
        )
    )
    if known is not None:
        return ImportResult("duplicate", known.format_id, 0, 0)
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ParseError("the file is not UTF-8 text") from None
    header, rows = read_rows(text)
    fmt = detect(header)
    is_movement_format = fmt.format_id == "myinvestor-movements"
    if private_myinvestor and not is_movement_format:
        raise ParseError("MyInvestor private-api accepts only movement files")
    parsed = fmt.parse(rows, now)  # everything is validated before anything is stored
    movements = parsed.movements
    if is_movement_format:
        if connection.provider_id != "myinvestor":
            raise ParseError("MyInvestor movements require a MyInvestor connection")
        accounts = list(
            await session.scalars(select(Account).where(Account.connection_id == connection_id))
        )
        if len(accounts) != 1 or any(m.currency != accounts[0].currency for m in movements):
            raise ParseError(
                "MyInvestor movements require exactly one account with matching currency"
            )
        movements = [replace(m, external_account_id=accounts[0].external_id) for m in movements]
    if dry_run:
        return ImportResult(
            "dry-run", fmt.format_id, len(parsed.positions), len(parsed.cash), len(movements)
        )
    stmt = insert(ImportFile).values(
        connection_id=connection_id, filename=filename, sha256=sha, format_id=fmt.format_id,
        content=content,
    )  # fmt: skip
    record_id = await session.scalar(
        stmt.on_conflict_do_nothing(index_elements=["connection_id", "sha256"]).returning(
            ImportFile.id
        )
    )
    if record_id is None:
        return ImportResult("duplicate", fmt.format_id, 0, 0)
    repo = PortfolioRepository(session)
    if parsed.cash:
        await repo.save_cash(connection_id, parsed.cash)
    if movements:
        await repo.save_movements(
            connection_id,
            classified(movements),
            replace_pending=False,
            source_channel="file-import",
        )
    if parsed.positions:
        await repo.save_positions(connection_id, connection.channel, parsed.positions, record_id)
    if not private_myinvestor:
        connection.set_state("ok", None, now)
        connection.last_success_at = now
    if movements and connection.user_id:
        try:
            async with session.begin_nested():
                await refresh_income(session, connection.user_id, now)
        except Exception as exc:  # the daily job retries; the text may hold data
            get_logger().warning(f"Income not refreshed: {type(exc).__name__}")
    return ImportResult(
        "imported", fmt.format_id, len(parsed.positions), len(parsed.cash), len(movements)
    )
