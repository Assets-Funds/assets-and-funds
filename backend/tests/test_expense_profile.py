"""Stored expense suggestions, on the database. All data is fictitious."""

# ruff: noqa: F811 (the imported fixture is named again by each test)

from datetime import date, datetime
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import delete, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.imports.service import import_file
from assets_and_funds.models import BrokerOrder, Connection, Movement, ProfileValueRow
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import ProfileValueInput, Treatment
from assets_and_funds.services import expense_profile
from assets_and_funds.services.profile import reset_value, save_override
from tests.test_income_profile import (
    NOW,
    PAYDAYS,
    add_account,
    engine,  # noqa: F401
    pay,
    run_daily,
    stored,
)

# The last 14 months up to November 2026; twelve of them are in the window.
MONTHS = PAYDAYS
RESIDUAL = ("other-spending", "inferred")


async def spend(
    engine: AsyncEngine,
    account: str,
    concept: str,
    amount: str,
    days: list[date] = MONTHS,
    kind: str = "other",
) -> None:
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            Movement(
                account_id=account,
                key=str(uuid4()),
                booking_date=day,
                amount=-Decimal(amount),
                currency="EUR",
                concept=concept,
                kind=kind,
                status="booked",
            )
            for day in days
        )


async def household(engine: AsyncEngine, user: str = "u1") -> str:
    """A sure subscription of 10, an unidentified charge of 15 and one purchase of 100."""
    account = await add_account(engine, user)
    await spend(engine, account, "Suscripcion Streambox", "10", kind="card")
    await spend(engine, account, "Cargo Zeta", "15")
    await spend(engine, account, "Tienda", "100", [date(2026, 5, 3)])
    return account


async def refresh(engine: AsyncEngine, user: str = "u1") -> None:
    async with AsyncSession(engine) as session, session.begin():
        await expense_profile.refresh_expenses(session, user, NOW)


async def rows(engine: AsyncEngine, user: str = "u1") -> list[ProfileValueRow]:
    async with AsyncSession(engine) as session:
        return await ProfileRepository(session).list_values(user)


async def suggestions(engine: AsyncEngine, user: str = "u1") -> dict[str, Decimal]:
    """The suggested amounts by label; the residual under its kind."""
    return {r.label or r.kind: r.amount for r in await rows(engine, user) if r.origin == "inferred"}


SURE = {"Suscripcion Streambox": Decimal(10), "other-spending": Decimal(280)}


async def key_of(engine: AsyncEngine, label: str) -> str:
    return next(r.key for r in await rows(engine) if r.label == label)


def manual(treatment: Treatment) -> ProfileValueInput:
    return ProfileValueInput(
        kind="subscription",
        amount=Decimal(11),
        currency="EUR",
        frequency="monthly",
        treatment=treatment,
    )


async def test_refresh_stores_sure_expenses_and_the_residual(engine: AsyncEngine) -> None:
    await household(engine)

    await refresh(engine)

    assert await suggestions(engine) == SURE
    subscription = next(r for r in await rows(engine) if r.kind == "subscription")
    assert (subscription.frequency, subscription.confidence) == ("monthly", "high")
    assert (subscription.coverage_start, subscription.coverage_end) == (MONTHS[0], MONTHS[-1])


async def test_refresh_twice_changes_no_row(engine: AsyncEngine) -> None:
    await household(engine)
    await refresh(engine)
    first = [(r.key, r.amount, r.updated_at) for r in await rows(engine)]

    await refresh(engine)

    assert [(r.key, r.amount, r.updated_at) for r in await rows(engine)] == first


@pytest.mark.parametrize(("treatment", "residual"), [("residual", 400), ("ignore", 280)])
async def test_treatment_and_reset_recompute_the_residual(
    engine: AsyncEngine, treatment: Treatment, residual: int
) -> None:
    await household(engine)
    await refresh(engine)
    key = await key_of(engine, "Suscripcion Streambox")

    async with AsyncSession(engine) as session, session.begin():
        profile = await save_override(session, "u1", key, manual(treatment), NOW)

    values = {v.key: v for v in profile.values}
    assert values[key].suggestion is None
    assert values[key].override is not None
    suggestion = values["other-spending"].suggestion
    assert suggestion is not None
    assert suggestion.amount == residual
    async with AsyncSession(engine) as session, session.begin():
        await reset_value(session, "u1", key, NOW)
    assert await suggestions(engine) == SURE


async def test_counting_keeps_the_manual_value_beside_the_suggestion(
    engine: AsyncEngine,
) -> None:
    await household(engine)
    await refresh(engine)
    key = await key_of(engine, "Suscripcion Streambox")
    async with AsyncSession(engine) as session, session.begin():
        await save_override(session, "u1", key, manual("count"), NOW)

    await refresh(engine)

    found = {r.origin: r.amount for r in await rows(engine) if r.key == key}
    assert found == {"inferred": Decimal(10), "manual": Decimal(11)}


async def test_completed_purchases_of_investments_are_not_spending(engine: AsyncEngine) -> None:
    account = await add_account(engine, "u1")
    await spend(engine, account, "Cargo", "500", [date(2026, 11, 27)])
    await spend(engine, account, "Tienda", "100", [date(2026, 11, 2)])
    async with AsyncSession(engine) as session, session.begin():
        connection_id = (await session.scalars(select(Connection.id))).one()
        session.add(
            BrokerOrder(
                connection_id=connection_id,
                key="order",
                isin="XX0000000000",
                name="Fund",
                side="buy",
                kind="market",
                status="completed",
                cash=Decimal(500),
                currency="EUR",
                ordered_on=date(2026, 11, 26),
            )
        )

    await refresh(engine)

    assert list(await suggestions(engine)) == ["other-spending"]
    (row,) = await rows(engine)
    assert row.amount == 100 * 12  # one covered month


async def test_refresh_truncates_a_long_label(engine: AsyncEngine) -> None:
    account = await add_account(engine, "u1")
    await spend(engine, account, f"Suscripcion {'x' * 120}", "10", kind="card")

    await refresh(engine)

    labels = [r.label for r in await rows(engine) if r.label]
    assert [len(label) for label in labels] == [100]


async def test_users_never_read_or_change_each_other(engine: AsyncEngine) -> None:
    await household(engine)
    await household(engine, "u2")
    await refresh(engine)

    assert await suggestions(engine, "u2") == {}
    await refresh(engine, "u2")

    assert await suggestions(engine) == await suggestions(engine, "u2") == SURE
    assert {r.key for r in await rows(engine)} & {r.key for r in await rows(engine, "u2")} == {
        "other-spending"
    }


async def test_a_disabled_connection_is_not_evidence(engine: AsyncEngine) -> None:
    await household(engine)
    await refresh(engine)
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(update(Connection).values(enabled=False))

    await refresh(engine)

    assert await suggestions(engine) == {}


async def test_the_daily_job_clears_expenses_without_connections(engine: AsyncEngine) -> None:
    await household(engine)
    await refresh(engine)
    key = await key_of(engine, "Suscripcion Streambox")
    async with AsyncSession(engine) as session, session.begin():
        await save_override(session, "u1", key, manual("count"), NOW)
        await session.execute(delete(Connection))

    await run_daily(engine)

    assert [(r.key, r.origin) for r in await rows(engine)] == [(key, "manual")]


@pytest.mark.parametrize("failing", ["refresh_income", "refresh_expenses"])
async def test_one_failing_estimate_keeps_the_other(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch, failing: str
) -> None:
    account = await household(engine)
    await pay(engine, account)
    original = getattr(expense_profile, failing)

    async def fail(session: AsyncSession, user_id: str, now: datetime) -> None:
        await original(session, user_id, now)
        await session.execute(text("SELECT 1 / 0"))

    monkeypatch.setattr(expense_profile, failing, fail)

    await run_daily(engine)

    keys = {key for key, _ in await stored(engine)}
    assert ("base-salary" in keys, RESIDUAL[0] in keys) == (
        failing == "refresh_expenses",
        failing == "refresh_income",
    )


async def test_an_import_refreshes_the_expenses(engine: AsyncEngine) -> None:
    lines = "".join(f"{d:%d/%m/%Y};{d:%d/%m/%Y};Recibo luz;-40,00;EUR\n" for d in MONTHS)
    movements = f"Fecha de operación;Fecha de valor;Concepto;Importe;Divisa\n{lines}".encode()
    cash = b"account,name,currency,balance,balance_date\nES01,Cuenta,EUR,1.00,2026-12-11\n"
    async with AsyncSession(engine) as session, session.begin():
        connection = await ConnectionRepository(session).add(
            "myinvestor", "MyInvestor", "file-import", None
        )
        connection.user_id = "u1"
        await import_file(session, connection.id, "cash.csv", cash, NOW)

        await import_file(session, connection.id, "moves.csv", movements, NOW)

    assert await suggestions(engine) == {"Recibo luz": Decimal(40), "other-spending": Decimal(0)}
