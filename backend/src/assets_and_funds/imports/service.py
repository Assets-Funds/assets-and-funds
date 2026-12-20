"""The import pipeline: hash, detect, validate everything, then store in one transaction."""

import hashlib
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.formats import detect, read_rows
from assets_and_funds.models import Account, ImportFile
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.telemetry import logged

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

    The same bytes twice change nothing. Any invalid row rejects the whole file. A positions file
    replaces all positions of the connection; a cash file updates the accounts it names.

    Raises:
        ParseError: Unknown format, unexpected column, invalid value or wrong connection channel.
        ConnectionNotFoundError: If ``connection_id`` is unknown.
    """
    connection = await ConnectionRepository(session).get(connection_id)
    if connection.channel not in FILE_CHANNELS:
        raise ParseError(f"connection reads through {connection.channel}, not from files")
    sha = hashlib.sha256(content).hexdigest()
    known = await session.scalar(select(ImportFile).where(ImportFile.sha256 == sha))
    if known is not None:
        return ImportResult("duplicate", known.format_id, 0, 0)
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ParseError("the file is not UTF-8 text") from None
    header, rows = read_rows(text)
    fmt = detect(header)
    parsed = fmt.parse(rows, now)  # everything is validated before anything is stored
    movements = parsed.movements
    if movements:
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
    record = ImportFile(
        connection_id=connection_id, filename=filename, sha256=sha, format_id=fmt.format_id,
        content=content,
    )  # fmt: skip
    session.add(record)
    await session.flush()
    repo = PortfolioRepository(session)
    if parsed.cash:
        await repo.save_cash(connection_id, parsed.cash)
    if movements:
        await repo.save_movements(connection_id, movements, replace_pending=False)
    if parsed.positions:
        await repo.save_positions(connection_id, connection.channel, parsed.positions, record.id)
    connection.set_state("ok", None, now)
    connection.last_success_at = now
    return ImportResult(
        "imported", fmt.format_id, len(parsed.positions), len(parsed.cash), len(movements)
    )
