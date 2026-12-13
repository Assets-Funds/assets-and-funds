"""Manual entry: one position or one balance, validated like a file row."""

from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.formats import CashCsv, PositionsCsv
from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository


async def _manual_connection(session: AsyncSession, connection_id: str, now: datetime) -> None:
    """Check the channel and mark the connection as freshly read, as an import does."""
    connection = await ConnectionRepository(session).get(connection_id)
    if connection.channel not in FILE_CHANNELS:
        raise ParseError(f"connection reads through {connection.channel}, not by hand")
    connection.status, connection.reason, connection.last_success_at = "ok", None, now


async def set_position(
    session: AsyncSession, connection_id: str, row: dict[str, str], now: datetime
) -> None:
    """Create or update one position; the connection's other positions stay as they are."""
    await _manual_connection(session, connection_id, now)
    [position] = PositionsCsv().parse([row], now).positions
    await PortfolioRepository(session).upsert_position(connection_id, "manual", position)


async def set_account(
    session: AsyncSession, connection_id: str, row: dict[str, str], now: datetime
) -> None:
    """Create or update one cash account by its ``account`` identifier."""
    await _manual_connection(session, connection_id, now)
    [cash] = CashCsv().parse([row], now).cash
    await PortfolioRepository(session).save_cash(connection_id, [cash])
