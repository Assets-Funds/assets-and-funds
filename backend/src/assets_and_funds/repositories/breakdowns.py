"""Persist dated instrument allocations owned by a user."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import ParseError
from assets_and_funds.models import Connection, Instrument, InstrumentBreakdown, Position
from assets_and_funds.schemas.xray import BreakdownInput


class BreakdownRepository:
    """Read and replace user-specific allocations."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    async def list_for_user(self, user_id: str) -> list[InstrumentBreakdown]:
        """Return only allocations owned by the requested user."""
        return list(
            await self._session.scalars(
                select(InstrumentBreakdown).where(InstrumentBreakdown.user_id == user_id)
            )
        )

    async def save(self, user_id: str, inputs: list[BreakdownInput]) -> None:
        """Replace allocations for instruments currently owned by this user.

        Raises:
            ParseError: A breakdown repeats or its instrument is not owned.
        """
        keys = {(item.isin, item.dimension) for item in inputs}
        if len(keys) != len(inputs):
            raise ParseError("duplicate instrument and dimension")
        rows = await self._session.execute(
            select(Instrument.isin, Instrument.id)
            .join(Position, Position.instrument_id == Instrument.id)
            .join(Connection, Position.connection_id == Connection.id)
            .where(
                Connection.user_id == user_id,
                Connection.enabled,
                Instrument.isin.in_([item.isin for item in inputs]),
            )
        )
        instruments = dict(rows.all())
        if any(item.isin not in instruments for item in inputs):
            raise ParseError("instrument is not held by this user")
        for item in inputs:
            stmt = insert(InstrumentBreakdown).values(
                user_id=user_id,
                instrument_id=instruments[item.isin],
                dimension=item.dimension,
                as_of=item.as_of,
                source=item.source.strip(),
                buckets={key: str(value) for key, value in item.buckets.items()},
            )
            await self._session.execute(
                stmt.on_conflict_do_update(
                    index_elements=["user_id", "instrument_id", "dimension"],
                    set_={
                        key: getattr(stmt.excluded, key) for key in ("as_of", "source", "buckets")
                    },
                )
            )
