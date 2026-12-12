"""Persistence of exchange rates."""

from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.models import FxRate


class FxRepository:
    """Reads and writes ECB rates. The caller owns the transaction."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    async def upsert(self, rows: list[tuple[date, str, Decimal]]) -> None:
        """Store rates, replacing any already stored for the same day and currency."""
        if not rows:
            return
        stmt = insert(FxRate).values([{"day": d, "currency": c, "rate": r} for d, c, r in rows])
        await self._session.execute(
            stmt.on_conflict_do_update(
                index_elements=["day", "currency"], set_={"rate": stmt.excluded.rate}
            )
        )

    async def latest_day(self) -> date | None:
        """Return the most recent day with rates."""
        return await self._session.scalar(select(func.max(FxRate.day)))

    async def rates_on(self, day: date) -> dict[str, Decimal]:
        """Return, per currency, the latest rate on or before ``day`` (weekends have none)."""
        newest = (
            select(FxRate.currency, func.max(FxRate.day).label("day"))
            .where(FxRate.day <= day)
            .group_by(FxRate.currency)
            .subquery()
        )
        rows = await self._session.execute(
            select(FxRate.currency, FxRate.rate).join(
                newest, (FxRate.currency == newest.c.currency) & (FxRate.day == newest.c.day)
            )
        )
        return {currency: rate for currency, rate in rows}
