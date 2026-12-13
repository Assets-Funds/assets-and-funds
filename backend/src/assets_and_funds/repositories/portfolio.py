"""Persistence of accounts, instruments and positions."""

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.base import CashBalance, PositionRead
from assets_and_funds.models import Account, Connection, Instrument, Position


class PortfolioRepository:
    """Reads and writes what a connection holds. The caller owns the transaction."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    async def save_cash(self, connection_id: str, balances: list[CashBalance]) -> None:
        """Upsert the cash accounts of a connection by their provider id."""
        for b in balances:
            account = await self._session.scalar(
                select(Account).where(
                    Account.connection_id == connection_id, Account.external_id == b.external_id
                )
            )
            if account is None:
                account = Account(connection_id=connection_id, external_id=b.external_id)
                self._session.add(account)
            account.name, account.iban_masked, account.currency = b.name, b.iban_masked, b.currency
            account.balance, account.balance_as_of = b.balance, b.as_of

    async def save_positions(
        self,
        connection_id: str,
        channel: str,
        reads: list[PositionRead],
        import_file_id: str | None = None,
    ) -> None:
        """Make the connection's positions equal ``reads``: upsert, and delete those gone."""
        kept = [
            await self.upsert_position(connection_id, channel, r, import_file_id) for r in reads
        ]
        await self._session.execute(
            delete(Position).where(
                Position.connection_id == connection_id, Position.id.not_in(kept)
            )
        )

    async def upsert_position(
        self,
        connection_id: str,
        channel: str,
        r: PositionRead,
        import_file_id: str | None = None,
    ) -> str:
        """Create or update one position and return its id; the others stay untouched."""
        instrument = await self._instrument(r)
        position = await self._session.scalar(
            select(Position).where(
                Position.connection_id == connection_id, Position.instrument_id == instrument.id
            )
        )
        if position is None:
            position = Position(connection_id=connection_id, instrument_id=instrument.id)
            self._session.add(position)
        position.quantity, position.average_cost, position.price = (
            r.quantity, r.average_cost, r.price,
        )  # fmt: skip
        position.currency, position.price_date, position.as_of = (
            r.currency, r.price_date, r.as_of,
        )  # fmt: skip
        position.source_channel, position.import_file_id = channel, import_file_id
        await self._session.flush()
        return position.id

    async def _instrument(self, r: PositionRead) -> Instrument:
        if r.isin:
            query = select(Instrument).where(Instrument.isin == r.isin)
        else:  # no ISIN: the provider's own symbol is the only key
            query = select(Instrument).where(
                Instrument.isin.is_(None), Instrument.symbol == r.symbol
            )
        instrument = await self._session.scalar(query)
        if instrument is None:
            instrument = Instrument(isin=r.isin, symbol=r.symbol)
            self._session.add(instrument)
        instrument.name, instrument.kind, instrument.asset_class = r.name, r.kind, r.asset_class
        instrument.currency = r.currency
        await self._session.flush()
        return instrument

    async def positions(self) -> list[tuple[Position, Instrument, Connection]]:
        """Return every position with its instrument and connection."""
        rows = await self._session.execute(
            select(Position, Instrument, Connection)
            .join(Instrument, Position.instrument_id == Instrument.id)
            .join(Connection, Position.connection_id == Connection.id)
        )
        return [(p, i, c) for p, i, c in rows]

    async def accounts(self) -> list[tuple[Account, Connection]]:
        """Return every cash account with its connection."""
        rows = await self._session.execute(
            select(Account, Connection).join(Connection, Account.connection_id == Connection.id)
        )
        return [(a, c) for a, c in rows]
