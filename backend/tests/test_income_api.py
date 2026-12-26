"""``GET /profile/income`` on the database. All data is fictitious."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.main import create_app
from assets_and_funds.models import Account, AuthSession, AuthUser, Movement
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.services.deductions import gross_from_net, net_from_gross
from assets_and_funds.services.income_profile import refresh_income

NOW = datetime.now(UTC)
# The 28th of each of the last 14 complete months: the window is always the last twelve.
_MONTH = NOW.year * 12 + NOW.month - 1
PAYDAYS = [date(m // 12, m % 12 + 1, 28) for m in range(_MONTH - 14, _MONTH)]
NET = Decimal("24000.00")


@pytest_asyncio.fixture
async def app_client(database: None) -> AsyncIterator[tuple[AsyncClient, AsyncEngine]]:
    """A client with two signed-in users, tokens ``u1`` and ``u2``, and the engine."""
    app = create_app()
    engine = app.state.engine
    async with AsyncSession(engine) as session, session.begin():
        for user in ("u1", "u2"):
            session.add(
                AuthUser(id=user, name="Jane Doe", email=f"{user}@example.test", created_at=NOW)
            )
            await session.flush()
            expires = NOW + timedelta(hours=1)
            session.add(AuthSession(id=f"s-{user}", token=user, user_id=user, expires_at=expires))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        yield http, engine
    await engine.dispose()


async def add_movements(
    engine: AsyncEngine, user: str, rows: list[tuple[date, str, str]] | None = None
) -> None:
    rows = rows if rows is not None else [(day, "2000", "Nomina") for day in PAYDAYS]
    async with AsyncSession(engine) as session, session.begin():
        connection = await ConnectionRepository(session).add("bank", "Bank", "file-import", None)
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
        session.add_all(
            Movement(
                account_id=account.id,
                key=str(uuid4()),
                booking_date=day,
                amount=Decimal(amount),
                currency="EUR",
                concept=concept,
                counterparty="Acme SL",
                kind="transfer",
                status="booked",
            )
            for day, amount, concept in rows
        )


def _as(user: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {user}"}


async def read(http: AsyncClient, user: str = "u1") -> dict:  # type: ignore[type-arg]
    response = await http.get("/profile/income", headers=_as(user))
    assert response.status_code == 200
    return dict(response.json())


async def override(
    http: AsyncClient,
    kind: str,
    amount: str,
    basis: str,
    *,
    frequency: str = "annual",
    currency: str = "EUR",
) -> None:
    body = {
        "kind": kind,
        "amount": amount,
        "basis": basis,
        "frequency": frequency,
        "currency": currency,
    }
    response = await http.put(f"/profile/values/{kind}", headers=_as("u1"), json=body)
    assert response.status_code == 200


def nets(body: dict) -> dict[str, Decimal | None]:  # type: ignore[type-arg]
    return {
        item["kind"]: None if item["annual_net"] is None else Decimal(item["annual_net"])
        for item in body["take_home"]["items"]
    }


def total(body: dict) -> Decimal | None:  # type: ignore[type-arg]
    value = body["take_home"]["total"]
    return None if value is None else Decimal(value)


async def test_an_empty_history_has_no_income(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, _ = app_client

    body = await read(http)

    assert (body["coverage_start"], body["gross_pay"], body["sources"]) == (None, None, [])
    assert body["assumption"] == {"version": "es-2026.1", "rate": None, "source": "default"}
    assert body["take_home"] == {"items": [], "total": None}
    assert body["review"] == ["no-income"]


async def test_sources_and_exclusions_carry_their_movements(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    pay = [(day, "2000", "Nomina") for day in PAYDAYS]
    await add_movements(engine, "u1", [*pay, (PAYDAYS[-2], "15", "Bizum de Ana")])

    body = await read(http)

    (source,) = body["sources"]
    assert (source["kind"], source["payer"], source["instalments"]) == (
        "base-salary",
        "Acme SL",
        12,
    )
    assert len(source["movements"]) == 12
    assert set(source["movements"][-1]) == {"id", "booking_date", "description", "amount"}
    assert source["movements"][-1]["booking_date"] == PAYDAYS[-1].isoformat()
    (exclusion,) = body["exclusions"]
    assert exclusion["reason"] == "peer-transfer"
    assert exclusion["movements"][0]["description"] == "Bizum de Ana"
    assert exclusion["movements"][0]["amount"] == {"amount": "15.00", "currency": "EUR"}
    assert (body["currency"], body["review"]) == ("EUR", ["default-deductions"])


async def test_the_gross_matches_the_stored_suggestion_within_a_range(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")
    async with AsyncSession(engine) as session, session.begin():
        await refresh_income(session, "u1", NOW)

    body = await read(http)

    async with AsyncSession(engine) as session:
        (row,) = await ProfileRepository(session).list_values("u1")
    gross = body["gross_pay"]
    assert Decimal(gross["amount"]) == row.amount == gross_from_net(NET, None)
    assert Decimal(gross["low"]) < row.amount < Decimal(gross["high"])
    assert (nets(body), total(body)) == ({"base-salary": NET}, NET)  # the gross is never added


async def test_the_user_rate_replaces_the_default_assumption(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")
    await override(http, "base-salary", "40000", "gross")
    assert total(await read(http)) == net_from_gross(Decimal(40000), None)

    await http.put("/profile/personal", headers=_as("u1"), json={"deduction_rate": "0.25"})
    body = await read(http)

    assert body["assumption"]["source"] == "manual"
    assert Decimal(body["assumption"]["rate"]) == Decimal("0.25")
    assert {Decimal(v) for v in body["gross_pay"].values()} == {Decimal("32000.00")}
    assert (total(body), body["review"]) == (Decimal("30000.00"), [])


async def test_a_manual_net_wins_and_is_annualised(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")
    await override(http, "base-salary", "2500", "net", frequency="monthly")
    await override(http, "other-income", "100", "net", frequency="weekly")

    body = await read(http)

    assert nets(body) == {"base-salary": Decimal(30000), "other-income": Decimal(5200)}
    assert total(body) == Decimal(35200)
    assert [i["origin"] for i in body["take_home"]["items"]] == ["manual", "manual"]


async def test_a_manual_zero_counts_as_zero(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")
    await override(http, "base-salary", "0", "net")

    body = await read(http)

    assert (nets(body), total(body)) == ({"base-salary": Decimal(0)}, Decimal(0))


async def test_a_manual_gross_variable_is_taxed_on_top_of_the_base(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await override(http, "variable-pay", "5000", "gross")
    alone = await read(http)
    assert (nets(alone), total(alone)) == ({"variable-pay": None}, None)
    assert alone["review"] == ["default-deductions"]

    await add_movements(engine, "u1")
    body = await read(http)

    base = gross_from_net(NET, None)
    marginal = net_from_gross(base + 5000, None) - net_from_gross(base, None)
    assert nets(body) == {"base-salary": NET, "variable-pay": marginal}
    assert total(body) == NET + marginal

    await override(http, "base-salary", "50000", "gross")
    marginal = net_from_gross(Decimal(55000), None) - net_from_gross(Decimal(50000), None)
    assert nets(await read(http))["variable-pay"] == marginal


async def test_an_unknown_part_leaves_the_total_unknown(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")
    await override(http, "other-income", "1000", "gross")

    body = await read(http)

    assert nets(body) == {"base-salary": NET, "other-income": None}
    assert total(body) is None
    assert body["review"] == ["default-deductions", "missing-deductions"]


async def test_a_manual_value_without_rate_is_unknown(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, _ = app_client
    await override(http, "base-salary", "1000", "gross", currency="USD")
    await override(http, "variable-pay", "1000", "gross")

    body = await read(http)

    assert nets(body) == {"base-salary": None, "variable-pay": None}
    assert total(body) is None
    assert body["review"] == ["default-deductions", "missing-rate"]


async def test_each_user_reads_only_their_own_income(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")

    assert (await read(http, "u2"))["sources"] == []
    assert len((await read(http))["sources"]) == 1


async def test_without_a_session_the_income_is_refused(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, _ = app_client

    assert (await http.get("/profile/income")).status_code == 401


async def test_reading_the_income_writes_nothing(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, engine = app_client
    await add_movements(engine, "u1")

    await read(http)

    async with AsyncSession(engine) as session:
        repository = ProfileRepository(session)
        assert await repository.list_values("u1") == []
        assert await repository.get_personal("u1") is None


async def test_a_user_rate_covers_a_gross_variable_without_base(
    app_client: tuple[AsyncClient, AsyncEngine],
) -> None:
    http, _ = app_client
    await http.put("/profile/personal", headers=_as("u1"), json={"deduction_rate": "0.25"})
    await override(http, "variable-pay", "5000", "gross")

    assert total(await read(http)) == Decimal(3750)
