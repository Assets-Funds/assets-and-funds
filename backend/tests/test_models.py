from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.models import (
    Account,
    AuthUser,
    Connection,
    ImportFile,
    Instrument,
    Movement,
    Position,
    Provider,
    Snapshot,
    SyncRun,
)

pytestmark = pytest.mark.usefixtures("database")

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


async def test_decimals_and_utc_survive_a_round_trip() -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        # No relationships are mapped, so the insert order is ours to give.
        session.add(Provider(id="t212", name="Trading 212"))
        await session.flush()
        session.add(Connection(id="c1", provider_id="t212", channel="official-api"))
        session.add(
            Instrument(id="i1", isin="IE00B4L5Y983", name="ETF", kind="etf",
                       asset_class="equity", currency="EUR")
        )  # fmt: skip
        await session.flush()
        session.add(
            Position(
                connection_id="c1",
                instrument_id="i1",
                quantity=Decimal("0.1234567891"),
                average_cost=Decimal("12345678.1234567891"),
                price=Decimal("0.1"),
                currency="EUR",
                price_date=NOW,
                as_of=NOW,
                source_channel="official-api",
            )  # fmt: skip
        )
        session.add(
            Snapshot(day=date(2026, 12, 1), total_value_eur=Decimal("1024310.55"), payload={})
        )
    async with AsyncSession(engine) as session:
        position = (await session.execute(select(Position))).scalar_one()
        snapshot = (await session.execute(select(Snapshot))).scalar_one()
    assert position.quantity == Decimal("0.1234567891")
    assert position.average_cost == Decimal("12345678.1234567891")
    assert position.price_date == NOW
    assert snapshot.total_value_eur == Decimal("1024310.55")
    await engine.dispose()


async def test_one_snapshot_per_day() -> None:
    engine = make_engine()
    with pytest.raises(IntegrityError):
        async with AsyncSession(engine) as session, session.begin():
            for _ in range(2):
                session.add(Snapshot(day=date(2026, 12, 1), total_value_eur=Decimal(1), payload={}))
    await engine.dispose()


async def test_delete_user_with_synced_data_removes_only_their_data() -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add(Provider(id="t212", name="Trading 212"))
        session.add(
            Instrument(id="i1", isin="IE00B4L5Y983", name="ETF", kind="etf",
                       asset_class="equity", currency="EUR")
        )  # fmt: skip
        session.add_all(
            AuthUser(id=user, name="Test", email=f"{user}@example.test", created_at=NOW)
            for user in ("u1", "u2")
        )
        await session.flush()
        for user in ("u1", "u2"):
            session.add(
                Connection(id=f"c-{user}", provider_id="t212", channel="file", user_id=user)
            )
            await session.flush()
            session.add(
                Account(id=f"a-{user}", connection_id=f"c-{user}", external_id="1", name="Cash",
                        currency="EUR", balance=Decimal(1), balance_as_of=NOW)
            )  # fmt: skip
            session.add(
                ImportFile(id=f"f-{user}", connection_id=f"c-{user}", filename="example.csv",
                           sha256="0" * 64, format_id="example", content=b"example")
            )  # fmt: skip
            session.add(SyncRun(id=f"s-{user}", connection_id=f"c-{user}", status="ok"))
            await session.flush()
            session.add(
                Movement(id=f"m-{user}", account_id=f"a-{user}", key="1", booking_date=NOW.date(),
                         amount=Decimal(1), currency="EUR", concept="Example", kind="other",
                         status="booked")
            )  # fmt: skip
            session.add(
                Position(id=f"p-{user}", connection_id=f"c-{user}", instrument_id="i1",
                         quantity=Decimal(1), average_cost=Decimal(1), price=Decimal(1),
                         currency="EUR", price_date=NOW, as_of=NOW, source_channel="file",
                         import_file_id=f"f-{user}")
            )  # fmt: skip
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(delete(AuthUser).where(AuthUser.id == "u1"))
    async with AsyncSession(engine) as session:
        for model, prefix in (
            (Connection, "c"),
            (Account, "a"),
            (Movement, "m"),
            (ImportFile, "f"),
            (Position, "p"),
            (SyncRun, "s"),
        ):
            ids = (await session.execute(select(model.id))).scalars().all()
            assert ids == [f"{prefix}-u2"], model.__tablename__
        assert (await session.execute(select(Instrument.id))).scalars().all() == ["i1"]
    await engine.dispose()


async def test_failed_statement_does_not_expose_its_parameters() -> None:
    engine = make_engine()
    statement = text("SELECT * FROM missing_table WHERE name = :name")
    with pytest.raises(ProgrammingError) as error:
        async with engine.connect() as connection:
            await connection.execute(statement, {"name": "private-value"})
    assert "private-value" not in str(error.value)
    await engine.dispose()


def test_migrations_match_the_models() -> None:
    from alembic import command
    from alembic.config import Config

    command.check(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")))
