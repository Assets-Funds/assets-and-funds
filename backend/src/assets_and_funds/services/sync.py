"""Read one connection and store the result, without losing the last good data on failure."""

from collections.abc import Callable, Mapping
from dataclasses import replace
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Literal

from pydantic import SecretStr
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.adapters.base import (
    CashBalance,
    DocumentSource,
    MovementRead,
    MovementSource,
    OrderSource,
)
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.exceptions import (
    ParseError,
    ProviderUnavailable,
    ReauthRequired,
    SecretsError,
)
from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.models import Connection, Document, SyncRun
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.services.classifier import classified
from assets_and_funds.telemetry import get_logger, logged
from assets_and_funds.vault import SecretBox

Outcome = Literal["ok", "skipped", "locked", "failed"]


async def _try_lock(session: AsyncSession, connection_id: str) -> bool:
    """Take a PostgreSQL advisory lock for this transaction, one per connection."""
    got = await session.scalar(select(func.pg_try_advisory_xact_lock(func.hashtext(connection_id))))
    return bool(got)


# Banks allow about 4 reads a day per account when the user is not present, and each sync makes
# two (balances and transactions): twice a day at most.
# shortcut: only a success counts, so failed retries are not limited; upgrade if a bank bans.
PSD2_MIN_GAP = timedelta(hours=12)


@logged("Connection read finished")
async def sync_connection(
    engine: AsyncEngine,
    registry: Registry,
    box: Callable[[], SecretBox],
    connection_id: str,
    now: datetime,
) -> Outcome:
    """Read cash and positions of a connection.

    A second run on the same connection returns ``locked`` instead of waiting. A failure sets the
    connection state and keeps the stored data untouched.
    """
    async with AsyncSession(engine, expire_on_commit=False) as session, session.begin():
        if not await _try_lock(session, connection_id):
            return "locked"
        connection = await session.get(Connection, connection_id)
        if connection is None or not connection.enabled or connection.channel in FILE_CHANNELS:
            return "skipped"  # files and hand entry are never read by a schedule
        if (
            connection.channel == "psd2"
            and connection.last_success_at
            and now - connection.last_success_at < PSD2_MIN_GAP
        ):
            return "skipped"
        adapter = registry.get(connection.provider_id, connection.channel)
        run = SyncRun(connection_id=connection_id, started_at=now, status="running")
        session.add(run)
        try:
            credentials = box().open(connection.secret) if connection.secret else {}
            cash = await adapter.get_cash(credentials)
            positions = await adapter.get_positions(credentials)
            movements: list[MovementRead] = []
            if isinstance(adapter, MovementSource):
                since = await PortfolioRepository(session).latest_booking(connection_id)
                movements = await adapter.get_movements(
                    credentials,
                    since - timedelta(days=7) if since else now.date() - timedelta(days=90),
                )
        except (ReauthRequired, ProviderUnavailable, ParseError, SecretsError) as exc:
            status, reason = _FAILURES[type(exc)]
            # Our own messages carry the path and status code, never credentials or payloads.
            get_logger().warning(f"Read failed ({type(exc).__name__}): {exc}")
            connection.set_state(status, reason, now)
            run.status, run.error_code, run.finished_at = "failed", reason, now
            return "failed"
        repo = PortfolioRepository(session)
        await repo.save_cash(connection_id, _available(cash, movements))
        await repo.save_movements(connection_id, classified(movements))
        await repo.save_positions(connection_id, connection.channel, positions)
        connection.set_state("ok", None, now)
        connection.last_success_at = now
        run.status, run.finished_at = "ok", now
        if isinstance(adapter, OrderSource):
            await _save_orders(repo, adapter, credentials, connection_id)
        if isinstance(adapter, DocumentSource):
            await _save_documents(session, adapter, credentials, connection_id, now)
        return "ok"


async def _save_orders(
    repo: PortfolioRepository,
    adapter: OrderSource,
    credentials: Mapping[str, SecretStr],
    connection_id: str,
) -> None:
    """Keep the orders; a failure here never undoes the read that just succeeded."""
    try:
        orders = await adapter.get_orders(credentials)
    except (ReauthRequired, ProviderUnavailable, ParseError) as exc:
        get_logger().warning(f"Orders not read ({type(exc).__name__}): {exc}")
        return
    await repo.save_orders(connection_id, orders)


async def _save_documents(
    session: AsyncSession,
    adapter: DocumentSource,
    credentials: Mapping[str, SecretStr],
    connection_id: str,
    now: datetime,
) -> None:
    """Keep today's documents; a failure here never undoes the read that just succeeded."""
    try:
        files = await adapter.get_documents(credentials)
    except (ReauthRequired, ProviderUnavailable, ParseError) as exc:
        get_logger().warning(f"Documents not downloaded ({type(exc).__name__}): {exc}")
        return
    for f in files:
        await session.execute(
            delete(Document).where(
                Document.connection_id == connection_id,
                Document.kind == f.kind,
                Document.period == f.period,
            )
        )
        session.add(
            Document(
                connection_id=connection_id,
                kind=f.kind,
                period=f.period,
                media_type=f.media_type,
                content=f.content,
                created_at=now,
            )
        )


def _available(cash: list[CashBalance], movements: list[MovementRead]) -> list[CashBalance]:
    """Booked balance plus pending movements: what the bank's own app shows as available."""
    held: dict[str, Decimal] = {}
    for m in movements:
        if m.status == "pending":
            held[m.external_account_id] = held.get(m.external_account_id, Decimal(0)) + m.amount
    return [replace(c, balance=c.balance + held.get(c.external_id, Decimal(0))) for c in cash]


_FAILURES = {
    ReauthRequired: ("needs-reauth", "credentials-refused"),
    ProviderUnavailable: ("error", "provider-unavailable"),
    ParseError: ("degraded", "format-changed"),
    SecretsError: ("needs-reauth", "secret-unreadable"),
}
