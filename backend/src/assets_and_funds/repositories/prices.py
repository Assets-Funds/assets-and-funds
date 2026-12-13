"""Persistence of the ISIN → price symbol map and of the prices it feeds."""

from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.models import Instrument, Position, PriceSource
from assets_and_funds.reference.prices import Quote


class PriceRepository:
    """Reads the symbol map and writes prices into positions. The caller owns the transaction."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    async def set_source(self, isin: str, symbol: str) -> None:
        """Map ``isin`` to ``symbol``, replacing any earlier choice."""
        stmt = insert(PriceSource).values(isin=isin, symbol=symbol)
        await self._session.execute(
            stmt.on_conflict_do_update(index_elements=["isin"], set_={"symbol": symbol})
        )

    async def sources(self) -> dict[str, str]:
        """Return the whole map, ISIN to symbol."""
        rows = await self._session.execute(select(PriceSource.isin, PriceSource.symbol))
        return {isin: symbol for isin, symbol in rows}

    async def apply(self, isin: str, quote: Quote) -> int:
        """Reprice the file or manual positions of ``isin``; return how many changed.

        A quote in another currency than the position is ignored (pence and dollars never mix).
        """
        held = select(Instrument.id).where(Instrument.isin == isin)
        result = await self._session.execute(
            update(Position)
            .where(
                Position.instrument_id.in_(held),
                Position.source_channel.in_(FILE_CHANNELS),
                Position.currency == quote.currency,
            )
            .values(
                price=quote.price,
                price_date=datetime.combine(quote.day, datetime.min.time(), tzinfo=UTC),
            )
        )
        return result.rowcount  # type: ignore[attr-defined,no-any-return]
