"""The expense breakdown over HTTP. All data is fictitious.

Dates are relative to today, so that the evidence never goes stale.
"""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.main import create_app
from assets_and_funds.models import Account, AuthSession, AuthUser, Movement, ProfileValueRow
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.services.movements import first_day, month_index

TODAY = datetime.now(UTC).date()
App = tuple[AsyncClient, AsyncEngine]
Body = dict[str, Any]


def paid(months_ago: int, day: int = 28) -> date:
    return first_day(month_index(TODAY) - months_ago).replace(day=day)


MONTHLY = range(1, 15)


@pytest_asyncio.fixture
async def app_client(database: None) -> AsyncIterator[App]:
    """A client on the test database with two signed-in users, tokens ``u1`` and ``u2``."""
    app = create_app()
    async with AsyncSession(app.state.engine) as session, session.begin():
        for user in ("u1", "u2"):
            session.add(
                AuthUser(
                    id=user,
                    name="Jane Doe",
                    email=f"{user}@example.test",
                    created_at=datetime.now(UTC),
                )
            )
            await session.flush()
            session.add(
                AuthSession(
                    id=f"s-{user}",
                    token=user,
                    user_id=user,
                    expires_at=datetime.now(UTC) + timedelta(hours=1),
                )
            )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        yield http, app.state.engine
    await app.state.engine.dispose()


async def add_account(engine: AsyncEngine, user: str = "u1") -> str:
    async with AsyncSession(engine) as session, session.begin():
        connection = await ConnectionRepository(session).add("bank", "Bank", "psd2", None)
        connection.user_id = user
        account = Account(
            connection_id=connection.id,
            external_id=str(uuid4()),
            name="Cash",
            alias="Daily",
            iban_masked="ES** **** 0001",
            currency="EUR",
            balance=Decimal(0),
            balance_as_of=datetime.now(UTC),
        )
        session.add(account)
        await session.flush()
        return account.id


async def add(
    engine: AsyncEngine,
    account: str,
    concept: str,
    amounts: dict[int, str],
    *,
    kind: str = "other",
    currency: str = "EUR",
) -> None:
    """Add outflows, one per month given as months ago."""
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            Movement(
                account_id=account,
                key=str(uuid4()),
                booking_date=paid(months_ago),
                amount=-Decimal(amount),
                currency=currency,
                concept=concept,
                kind=kind,
                status="booked",
            )
            for months_ago, amount in amounts.items()
        )


async def household(engine: AsyncEngine, user: str = "u1") -> str:
    account = await add_account(engine, user)
    await add(engine, account, "Recibo luz", {m: "60" if m % 2 else "40" for m in MONTHLY})
    await add(engine, account, "Suscripcion Cloudbox", {2: "90", 14: "90"}, kind="card")
    await add(engine, account, "Transferencia alquiler", dict.fromkeys(MONTHLY, "700"))
    await add(engine, account, "Adeudo prestamo", dict.fromkeys(MONTHLY, "250"))
    await add(engine, account, "Suscripcion gym", dict.fromkeys(range(6, 15), "30"))
    await add(engine, account, "Tienda", {3: "100"})
    await add(engine, account, "Traspaso a ahorro", {2: "500"})
    return account


def _as(user: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {user}"}


async def read(http: AsyncClient, user: str = "u1") -> Body:
    response = await http.get("/profile/expenses", headers=_as(user))
    assert response.status_code == 200, response.text
    return dict(response.json())


def money(value: str) -> Any:  # noqa: ANN401 (compared with plain integers)
    return Decimal(value)


def by_label(concepts: list[Body]) -> dict[str, Body]:
    return {c["label"]: c for c in concepts}


def assert_reconciles(body: Body) -> None:
    totals, other = body["reconciliation"], body["other_spending"]
    groups = (*body["recurring"], *body["cancelled"], *body["ignored"])
    observed = sum((money(c["observed"]) for c in groups), money(other["observed"]))
    assert observed == money(totals["eligible_spending"])
    assert money(totals["total_outflows"]) == sum(
        money(totals[part])
        for part in ("eligible_spending", "applied_refunds", "system_exclusions")
    )


async def test_the_breakdown_reconciles_to_the_eligible_spending(app_client: App) -> None:
    http, engine = app_client
    await household(engine)

    body = await read(http)

    assert_reconciles(body)
    assert (body["coverage_start"], body["currency"]) == (paid(12, 1).isoformat(), "EUR")
    recurring = by_label(body["recurring"])
    assert {
        label: (c["purpose"], c["method"], c["cadence"], money(c["annual"]))
        for label, c in recurring.items()
    } == {
        "Recibo luz": ("bill", "direct-debit", "monthly", 600),
        "Suscripcion Cloudbox": ("subscription", "card", "annual", 90),
        "Transferencia alquiler": ("bill", "transfer", "monthly", 8400),
        "Adeudo prestamo": ("loan", "direct-debit", "monthly", 3000),
    }
    loan = recurring["Adeudo prestamo"]
    assert loan["flags"] == ["unknown-loan-terms"]
    assert set(loan["loan_terms"].values()) == {None}
    (gym,) = body["cancelled"]
    assert (gym["label"], money(gym["observed"]), gym["annual"]) == ("Suscripcion gym", 210, None)
    assert money(body["other_spending"]["observed"]) == 100
    assert money(body["annual_total"]) == 12190
    assert money(body["reconciliation"]["eligible_spending"]) == 12400
    (exclusion,) = body["exclusions"]
    assert (exclusion["reason"], money(exclusion["total"])) == ("own-transfer", 500)
    evidence = loan["movements"][-1]
    assert (evidence["source_channel"], evidence["provider_id"]) == ("psd2", "bank")
    assert evidence["amount"] == {"amount": "-250.00", "currency": "EUR"}
    assert set(evidence["account"]) == {"id", "name", "alias", "iban_masked"}
    assert (evidence["account"]["name"], evidence["account"]["iban_masked"]) == (
        "Daily",
        "ES** **** 0001",
    )


async def test_a_candidate_can_be_confirmed_and_any_expense_excluded(app_client: App) -> None:
    http, engine = app_client
    account = await add_account(engine)
    await add(engine, account, "Cargo Zeta", dict.fromkeys(MONTHLY, "15"))
    before = await read(http)
    (candidate,) = before["candidates"]
    assert (before["recurring"], money(before["annual_total"])) == ([], 180)
    assert_reconciles(before)
    url = f"/profile/values/{candidate['key']}"
    value = {"kind": "bill", "amount": "16", "currency": "EUR", "frequency": "monthly"}

    await http.put(url, headers=_as("u1"), json=value)
    confirmed = await read(http)
    await http.put(url, headers=_as("u1"), json={**value, "treatment": "residual"})
    residual = await read(http)
    await http.put(url, headers=_as("u1"), json={**value, "treatment": "ignore"})
    ignored = await read(http)

    (concept,) = confirmed["recurring"]
    assert (concept["origin"], money(concept["annual"])) == ("manual", 192)
    assert (confirmed["candidates"], money(confirmed["other_spending"]["observed"])) == ([], 0)
    assert money(residual["other_spending"]["observed"]) == 180
    assert [c["key"] for c in residual["other_spending"]["items"]] == [candidate["key"]]
    assert money(residual["annual_total"]) == 180
    assert [c["key"] for c in ignored["ignored"]] == [candidate["key"]]
    assert money(ignored["other_spending"]["observed"]) == 0
    for body in (confirmed, residual, ignored):
        assert_reconciles(body)


async def test_loan_terms_clear_the_flag_and_an_ended_loan_is_not_projected(
    app_client: App,
) -> None:
    http, engine = app_client
    account = await add_account(engine)
    await add(engine, account, "Adeudo prestamo", dict.fromkeys(MONTHLY, "250"))
    (loan,) = (await read(http))["recurring"]
    url = f"/profile/values/{loan['key']}"
    value = {
        "kind": "loan",
        "amount": "250",
        "currency": "EUR",
        "frequency": "monthly",
        "remaining_principal": "1000",
        "principal_as_of": TODAY.isoformat(),
        "interest_rate": "0",
    }

    await http.put(url, headers=_as("u1"), json=value)
    (partial,) = (await read(http))["recurring"]
    end = (TODAY + timedelta(days=365)).isoformat()
    await http.put(url, headers=_as("u1"), json={**value, "end_date": end})
    (full,) = (await read(http))["recurring"]
    end = (TODAY - timedelta(days=1)).isoformat()
    await http.put(url, headers=_as("u1"), json={**value, "end_date": end})
    body = await read(http)

    assert partial["flags"] == ["unknown-loan-terms"]
    assert full["flags"] == []
    assert full["loan_terms"]["remaining_principal"] == {"amount": "1000.00", "currency": "EUR"}
    (ended,) = body["cancelled"]
    assert (body["recurring"], ended["annual"], ended["flags"]) == ([], None, ["ended"])
    assert_reconciles(body)


async def test_a_manual_value_without_payments_is_projected_and_flagged(app_client: App) -> None:
    http, _ = app_client
    value = {"kind": "bill", "amount": "10", "currency": "EUR", "frequency": "monthly"}
    await http.put(f"/profile/values/{uuid4()}", headers=_as("u1"), json=value)

    body = await read(http)

    (concept,) = body["recurring"]
    assert (concept["flags"], concept["movements"]) == (["no-recent-evidence"], [])
    assert (money(concept["annual"]), money(body["annual_total"])) == (120, 120)


async def test_a_missing_rate_leaves_the_total_unknown(app_client: App) -> None:
    http, engine = app_client
    account = await add_account(engine)
    await add(engine, account, "Recibo luz", dict.fromkeys(MONTHLY, "40"))
    await add(engine, account, "Tienda", {2: "5"}, currency="USD")

    body = await read(http)

    assert not body["reconciliation"]["complete"]
    assert len(body["missing_rate"]) == 1
    assert body["annual_total"] is None
    assert money(body["recurring"][0]["annual"]) == 480


async def test_an_empty_history_is_unknown(app_client: App) -> None:
    http, _ = app_client

    body = await read(http)

    assert (body["coverage_start"], body["reconciliation"], body["other_spending"]) == (
        None,
        None,
        None,
    )
    assert (body["recurring"], body["annual_total"]) == ([], None)


async def test_the_breakdown_needs_a_session(app_client: App) -> None:
    http, _ = app_client

    response = await http.get("/profile/expenses")

    assert response.status_code == 401


async def test_users_only_read_their_own_expenses(app_client: App) -> None:
    http, engine = app_client
    await household(engine)

    body = await read(http, "u2")

    assert (body["coverage_start"], body["recurring"], body["exclusions"]) == (None, [], [])


async def test_reading_stores_nothing(app_client: App) -> None:
    http, engine = app_client
    await household(engine)

    await read(http)

    async with AsyncSession(engine) as session:
        assert await session.scalar(select(func.count()).select_from(ProfileValueRow)) == 0
