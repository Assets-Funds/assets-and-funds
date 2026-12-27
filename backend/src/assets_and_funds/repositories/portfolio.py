"""Persistence of accounts, instruments and positions."""

import uuid
from datetime import date

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.base import CashBalance, MovementRead, OrderRead, PositionRead
from assets_and_funds.models import (
    Account,
    BrokerOrder,
    Connection,
    Instrument,
    Movement,
    Position,
)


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
            account.interest_configured = b.interest_configured
            account.interest_effective = b.interest_effective

    async def set_psd2_alias(self, user_id: str, alias: str) -> int:
        """Set the alias of existing PSD2 accounts owned by one user."""
        accounts = await self._session.scalars(
            select(Account)
            .join(Connection, Account.connection_id == Connection.id)
            .where(Connection.user_id == user_id, Connection.channel == "psd2")
        )
        rows = list(accounts)
        for account in rows:
            account.alias = alias
        return len(rows)

    async def latest_booking(self, connection_id: str) -> date | None:
        """Return the date of the newest booked movement of a connection."""
        return await self._session.scalar(
            select(func.max(Movement.booking_date))
            .join(Account, Account.id == Movement.account_id)
            .where(Account.connection_id == connection_id, Movement.status == "booked")
        )

    async def latest_booking_of_user(self, user_id: str) -> date | None:
        """Return the date of the newest booked movement of the enabled connections of a user."""
        return await self._session.scalar(
            select(func.max(Movement.booking_date))
            .join(Account, Account.id == Movement.account_id)
            .join(Connection, Connection.id == Account.connection_id)
            .where(Connection.user_id == user_id, Connection.enabled, Movement.status == "booked")
        )

    async def booked_movements(
        self, user_id: str, since: date
    ) -> list[tuple[Movement, Account, Connection]]:
        """Return the booked movements of the enabled connections of a user, oldest first."""
        rows = await self._session.execute(
            select(Movement, Account, Connection)
            .join(Account, Account.id == Movement.account_id)
            .join(Connection, Connection.id == Account.connection_id)
            .where(
                Connection.user_id == user_id,
                Connection.enabled,
                Movement.status == "booked",
                Movement.booking_date >= since,
            )
            .order_by(Movement.booking_date, Movement.id)
        )
        return [(movement, account, connection) for movement, account, connection in rows]

    async def buy_orders(self, user_id: str, since: date) -> list[tuple[BrokerOrder, Connection]]:
        """Return the completed purchases of the enabled connections of a user, oldest first.

        A fund switch moves no cash, so it is left out.
        """
        rows = await self._session.execute(
            select(BrokerOrder, Connection)
            .join(Connection, Connection.id == BrokerOrder.connection_id)
            .where(
                Connection.user_id == user_id,
                Connection.enabled,
                BrokerOrder.side == "buy",
                BrokerOrder.status == "completed",
                BrokerOrder.kind != "fund-switch",
                BrokerOrder.ordered_on >= since,
            )
            .order_by(BrokerOrder.ordered_on, BrokerOrder.id)
        )
        return [(order, connection) for order, connection in rows]

    async def save_movements(
        self,
        connection_id: str,
        reads: list[MovementRead],
        *,
        replace_pending: bool = True,
        source_channel: str | None = None,
    ) -> None:
        """Store booked movements idempotently and replace every pending one of the accounts.

        Pending movements have no stable identity: the bank drops them when they are booked
        (as a new booked one), so keeping the old ones would count the same money twice.
        """
        ids = {
            a.external_id: a.id
            for a in await self._session.scalars(
                select(Account).where(Account.connection_id == connection_id)
            )
        }
        if replace_pending:
            await self._session.execute(
                delete(Movement).where(
                    Movement.account_id.in_(ids.values()), Movement.status == "pending"
                )
            )
        rows = [
            {
                "account_id": ids[r.external_account_id], "key": r.key,
                "booking_date": r.booking_date, "value_date": r.value_date, "amount": r.amount,
                "currency": r.currency, "concept": r.concept, "counterparty": r.counterparty,
                "booking_date_known": r.booking_date_known,
                "balance_after": r.balance_after,
                "balance_after_currency": r.balance_after_currency,
                "kind": r.kind, "status": r.status, "source_channel": source_channel,
            }
            for r in reads
            if r.external_account_id in ids
        ]  # fmt: skip
        if rows:
            stmt = insert(Movement).values(rows)
            await self._session.execute(
                stmt.on_conflict_do_update(
                    index_elements=["account_id", "key"],
                    set_={
                        c: getattr(stmt.excluded, c)
                        for c in (
                            "booking_date",
                            "value_date",
                            "concept",
                            "status",
                            "kind",
                            "source_channel",
                            "booking_date_known",
                            "balance_after",
                            "balance_after_currency",
                        )
                    },
                )
            )

    async def save_orders(self, connection_id: str, reads: list[OrderRead]) -> None:
        """Store orders idempotently: a re-read updates the state of the ones already known."""
        if not reads:
            return
        stmt = insert(BrokerOrder).values(
            [
                {
                    "id": str(uuid.uuid4()), "connection_id": connection_id, "key": r.key,
                    "isin": r.isin, "name": r.name, "side": r.side, "kind": r.kind,
                    "status": r.status, "quantity": r.quantity, "price": r.price,
                    "cash": r.cash, "currency": r.currency, "ordered_on": r.ordered_on,
                }
                for r in reads
            ]
        )  # fmt: skip
        await self._session.execute(
            stmt.on_conflict_do_update(
                index_elements=["connection_id", "key"],
                set_={
                    c: getattr(stmt.excluded, c) for c in ("status", "quantity", "price", "cash")
                },
            )
        )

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

    async def latest_psd2_movements(
        self, user_id: str
    ) -> list[tuple[Movement, Account, Connection]]:
        """Return up to three recent booked movements for each owned PSD2 account."""
        ranked = (
            select(
                Movement.id,
                func.row_number()
                .over(
                    partition_by=Movement.account_id,
                    order_by=(Movement.booking_date.desc(), Movement.id),
                )
                .label("position"),
            )
            .join(Account, Movement.account_id == Account.id)
            .join(Connection, Account.connection_id == Connection.id)
            .where(
                Connection.user_id == user_id,
                Connection.channel == "psd2",
                Connection.enabled,
                Movement.status == "booked",
            )
            .subquery()
        )
        rows = await self._session.execute(
            select(Movement, Account, Connection)
            .join(ranked, ranked.c.id == Movement.id)
            .join(Account, Movement.account_id == Account.id)
            .join(Connection, Account.connection_id == Connection.id)
            .where(ranked.c.position <= 3)
            .order_by(Account.id, ranked.c.position)
        )
        return [(movement, account, connection) for movement, account, connection in rows]

    async def positions(self, user_id: str | None) -> list[tuple[Position, Instrument, Connection]]:
        """Return the positions of a user (``None``: the unclaimed ones) with their context."""
        rows = await self._session.execute(
            select(Position, Instrument, Connection)
            .join(Instrument, Position.instrument_id == Instrument.id)
            .join(Connection, Position.connection_id == Connection.id)
            .where(Connection.user_id.is_not_distinct_from(user_id))
        )
        return [(p, i, c) for p, i, c in rows]

    async def accounts(self, user_id: str | None) -> list[tuple[Account, Connection]]:
        """Return the cash accounts of a user (``None``: unclaimed) with their connection."""
        rows = await self._session.execute(
            select(Account, Connection)
            .join(Connection, Account.connection_id == Connection.id)
            .where(Connection.user_id.is_not_distinct_from(user_id))
        )
        return [(a, c) for a, c in rows]
