"""Stored income suggestions, on the database. All data is fictitious."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
import pytest_asyncio
from cryptography.fernet import Fernet
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.adapters.registry import Registry
from assets_and_funds.db import make_engine
from assets_and_funds.imports import service
from assets_and_funds.imports.service import import_file
from assets_and_funds.main import create_app
from assets_and_funds.models import (
    Account,
    AuthSession,
    AuthUser,
    Connection,
    ImportFile,
    Movement,
    Snapshot,
)
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import PersonalData, ProfileValueInput
from assets_and_funds.services import daily, income_profile
from assets_and_funds.services.deductions import gross_from_net
from assets_and_funds.services.profile import reset_value, save_override, save_personal
from assets_and_funds.vault import SecretBox

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
PAYDAYS = [date(2025, month, 28) for month in (10, 11, 12)]
PAYDAYS += [date(2026, month, 28) for month in range(1, 12)]
ANNUAL_NET = Decimal("24000.00")


@pytest_asyncio.fixture
async def engine(database: None) -> AsyncIterator[AsyncEngine]:
    """The test database with two users, ``u1`` and ``u2``."""
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            AuthUser(id=user, name="Jane Doe", email=f"{user}@example.test", created_at=NOW)
            for user in ("u1", "u2")
        )
    yield engine
    async with AsyncSession(engine) as session, session.begin():
        # Two owners' photos of one day would break the downgrade of the next test.
        await session.execute(delete(Snapshot))
    await engine.dispose()


async def add_account(
    engine: AsyncEngine, user: str, channel: str = "file-import", provider: str = "bank"
) -> str:
    async with AsyncSession(engine) as session, session.begin():
        connection = await ConnectionRepository(session).add(provider, "Bank", channel, None)
        connection.user_id = user
        account = Account(
            connection_id=connection.id,
            external_id=str(uuid4()),
            name="Cash",
            currency="EUR",
            balance=Decimal(0),
            balance_as_of=NOW,
        )
        session.add(account)
        await session.flush()
        return account.id


async def pay(
    engine: AsyncEngine, account: str, days: list[date] = PAYDAYS, amount: str = "2000"
) -> None:
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            Movement(
                account_id=account,
                key=str(uuid4()),
                booking_date=day,
                amount=Decimal(amount),
                currency="EUR",
                concept="Nomina",
                counterparty="Acme SL",
                kind="transfer",
                status="booked",
            )
            for day in days
        )


async def refresh(engine: AsyncEngine, user: str = "u1") -> None:
    async with AsyncSession(engine) as session, session.begin():
        await income_profile.refresh_income(session, user, NOW)


async def stored(engine: AsyncEngine, user: str = "u1") -> dict[tuple[str, str], Decimal]:
    async with AsyncSession(engine) as session:
        rows = await ProfileRepository(session).list_values(user)
        return {(r.key, r.origin): r.amount for r in rows}


def suggested(net: Decimal = ANNUAL_NET, rate: str | None = None) -> dict[tuple[str, str], Decimal]:
    gross = gross_from_net(net, Decimal(rate) if rate else None)
    return {("base-salary", "inferred"): gross}


async def test_suggestions_are_stored_from_movements(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))

    await refresh(engine)

    async with AsyncSession(engine) as session:
        (row,) = await ProfileRepository(session).list_values("u1")
    assert (row.key, row.origin, row.basis, row.frequency) == (
        "base-salary",
        "inferred",
        "gross",
        "annual",
    )
    assert row.amount == gross_from_net(ANNUAL_NET, None)
    assert (row.currency, row.label, row.confidence) == ("EUR", None, "medium")
    assert (row.coverage_start, row.coverage_end) == (date(2025, 12, 1), date(2026, 11, 30))


async def test_refreshing_twice_keeps_the_same_rows(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))

    await refresh(engine)
    first = await stored(engine)
    await refresh(engine)

    assert await stored(engine) == first == suggested()


async def test_a_manual_zero_survives_and_reset_returns_the_latest(engine: AsyncEngine) -> None:
    account = await add_account(engine, "u1")
    await pay(engine, account)
    await refresh(engine)
    zero = ProfileValueInput(
        kind="base-salary", amount=Decimal(0), currency="EUR", frequency="annual", basis="gross"
    )
    async with AsyncSession(engine) as session, session.begin():
        await save_override(session, "u1", "base-salary", zero)
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(update(Movement).values(amount=Decimal(2100)))

    await refresh(engine)

    latest = suggested(Decimal(25200))
    assert await stored(engine) == {**latest, ("base-salary", "manual"): Decimal(0)}
    async with AsyncSession(engine) as session, session.begin():
        await reset_value(session, "u1", "base-salary")
    assert await stored(engine) == latest


async def test_a_suggestion_without_evidence_is_removed(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await refresh(engine)
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(delete(Movement))

    await refresh(engine)

    assert await stored(engine) == {}


async def test_a_disabled_connection_is_not_evidence(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await refresh(engine)
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(update(Connection).values(enabled=False))

    await refresh(engine)

    assert await stored(engine) == {}


async def test_users_never_read_or_change_each_other(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await pay(engine, await add_account(engine, "u2"), amount="1000")
    await refresh(engine, "u1")

    assert await stored(engine, "u2") == {}
    await refresh(engine, "u2")

    assert await stored(engine, "u1") == suggested()
    assert await stored(engine, "u2") == suggested(Decimal(12000))


async def test_file_and_api_movements_of_two_connections_count_once(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1", "file-import"))
    await pay(engine, await add_account(engine, "u1", "private-api"))

    await refresh(engine)

    assert await stored(engine) == suggested()


async def test_the_user_rate_changes_the_gross_on_save(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))

    async with AsyncSession(engine) as session, session.begin():
        await save_personal(session, "u1", PersonalData(deduction_rate=Decimal("0.2")), NOW)
    assert await stored(engine) == suggested(rate="0.2")

    async with AsyncSession(engine) as session, session.begin():
        await save_personal(session, "u1", PersonalData(), NOW)
    assert await stored(engine) == suggested()


@pytest.mark.parametrize(
    ("rate", "status"),
    [("0", 200), ("0.6", 200), ("0.6001", 422), ("-0.0001", 422), ("0.12345", 422)],
)
async def test_the_rate_is_bounded(database: None, rate: str, status: int) -> None:
    app = create_app()
    async with AsyncSession(app.state.engine) as session, session.begin():
        session.add(AuthUser(id="u1", name="Test", email="u1@example.test", created_at=NOW))
        await session.flush()
        expires = datetime.now(UTC) + timedelta(hours=1)
        session.add(AuthSession(id="s1", token="u1", user_id="u1", expires_at=expires))  # noqa: S106
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        response = await http.put(
            "/profile/personal",
            headers={"Authorization": "Bearer u1"},
            json={"deduction_rate": rate},
        )
    await app.state.engine.dispose()

    assert response.status_code == status
    if status == 200:
        assert Decimal(response.json()["personal"]["deduction_rate"]) == Decimal(rate)


async def no_rates(since: date) -> list[tuple[date, str, Decimal]]:
    return []


async def run_daily(engine: AsyncEngine) -> None:
    box = SecretBox(SecretStr(Fernet.generate_key().decode()))
    await daily.run_daily(engine, Registry(), lambda: box, NOW, no_rates)


async def test_the_daily_job_refreshes_every_owner(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await pay(engine, await add_account(engine, "u2"))

    await run_daily(engine)

    assert await stored(engine, "u1") == await stored(engine, "u2") == suggested()


async def test_one_failing_owner_does_not_stop_the_others(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await pay(engine, await add_account(engine, "u2"))

    async def fail_for_u1(session: AsyncSession, user_id: str, now: datetime) -> None:
        await income_profile.refresh_income(session, user_id, now)
        if user_id == "u1":
            raise RuntimeError("broken")

    monkeypatch.setattr(daily, "refresh_income", fail_for_u1)

    await run_daily(engine)

    assert await stored(engine, "u1") == {}
    assert await stored(engine, "u2") == suggested()


async def test_an_import_refreshes_the_owner(engine: AsyncEngine) -> None:
    rows = "".join(f"{d:%d/%m/%Y};{d:%d/%m/%Y};Nomina;2.000,00;EUR\n" for d in PAYDAYS)
    movements = f"Fecha de operación;Fecha de valor;Concepto;Importe;Divisa\n{rows}".encode()
    cash = b"account,name,currency,balance,balance_date\nES01,Cuenta,EUR,1.00,2026-12-11\n"
    async with AsyncSession(engine) as session, session.begin():
        connection = await ConnectionRepository(session).add(
            "myinvestor", "MyInvestor", "file-import", None
        )
        connection.user_id = "u1"
        await import_file(session, connection.id, "cash.csv", cash, NOW)
        await import_file(session, connection.id, "moves.csv", movements, NOW, dry_run=True)
        assert await ProfileRepository(session).list_values("u1") == []

        await import_file(session, connection.id, "moves.csv", movements, NOW)

    assert await stored(engine) == suggested()


@pytest.mark.parametrize("database_error", [False, True])
async def test_a_failing_estimate_keeps_the_import(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch, database_error: bool
) -> None:
    await add_account(engine, "u1", provider="myinvestor")

    async def fail(session: AsyncSession, user_id: str, now: datetime) -> None:
        await income_profile.refresh_income(session, user_id, now)
        if database_error:
            await session.execute(text("SELECT 1 / 0"))
        raise RuntimeError("broken")

    monkeypatch.setattr(service, "refresh_income", fail)
    rows = "".join(f"{d:%d/%m/%Y};{d:%d/%m/%Y};Nomina;2.000,00;EUR\n" for d in PAYDAYS)
    content = f"Fecha de operación;Fecha de valor;Concepto;Importe;Divisa\n{rows}".encode()
    async with AsyncSession(engine) as session, session.begin():
        connection_id = (await session.scalars(select(Connection.id))).one()
        result = await import_file(session, connection_id, "moves.csv", content, NOW)

    assert result.status == "imported"
    async with AsyncSession(engine) as session:
        assert await session.scalar(select(func.count(Movement.id))) == len(PAYDAYS)
        assert await session.scalar(select(func.count(ImportFile.id))) == 1
    assert await stored(engine) == {}


async def test_the_daily_job_clears_suggestions_without_connections(engine: AsyncEngine) -> None:
    await pay(engine, await add_account(engine, "u1"))
    await refresh(engine)
    zero = ProfileValueInput(
        kind="variable-pay", amount=Decimal(0), currency="EUR", frequency="annual", basis="gross"
    )
    async with AsyncSession(engine) as session, session.begin():
        await save_override(session, "u1", "variable-pay", zero)
        await session.execute(delete(Connection))

    await run_daily(engine)

    assert await stored(engine) == {("variable-pay", "manual"): Decimal(0)}
    async with AsyncSession(engine) as session:
        assert list(await session.scalars(select(Snapshot.user_id))) == []
