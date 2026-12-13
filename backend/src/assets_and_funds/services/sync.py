"""Read one connection and store the result, without losing the last good data on failure."""

from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.adapters.base import CashBalance, MovementRead, MovementSource
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.exceptions import (
    ParseError,
    ProviderUnavailable,
    ReauthRequired,
    SecretsError,
)
from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.models import Connection, SyncRun
from assets_and_funds.repositories.portfolio import PortfolioRepository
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
            connection.status, connection.reason = status, reason
            run.status, run.error_code, run.finished_at = "failed", reason, now
            return "failed"
        repo = PortfolioRepository(session)
        await repo.save_cash(connection_id, _available(cash, movements))
        await repo.save_movements(connection_id, movements)
        await repo.save_positions(connection_id, connection.channel, positions)
        connection.status, connection.reason, connection.last_success_at = "ok", None, now
        run.status, run.finished_at = "ok", now
        return "ok"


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
