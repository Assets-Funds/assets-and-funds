"""The journey from booked movements to a projection. All data is fictitious."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import uuid4

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.base import MovementRead
from assets_and_funds.imports.service import import_file
from assets_and_funds.models import Base
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.services.movements import first_day, month_index
from tests.test_simulation import (
    OTHER_TOKEN,
    TOKEN,
    blocking,
    client,  # noqa: F401 - fixture
    few_paths,  # noqa: F401 - autouse fixture
    money,
    post,
    request,
    run,
    save_profile,
    session,  # noqa: F401 - fixture
)
from tests.test_simulation_inputs import FakeMarket, closes, connect, deposit, live_cash

TODAY = datetime.now(UTC).date()  # over HTTP the clock is the real one
MONTHS_OF_HISTORY = 14
PAYER, UTILITY = "Acme Research SL", "Electra Ficticia SA"
# the salary concept names a payer of its own, which only the API copies tie to the real one
PAYMENTS = (("Nomina Acme", "2000", 28, PAYER), ("Recibo electricidad", "-100", 5, UTILITY))
OPENING, NET_INCOME, SPENDING = Decimal(1000), Decimal(24000), Decimal(1200)
CENT = Decimal("0.01")


def months_from_now(offset: int) -> date:
    """Return the first day of the month ``offset`` months from the current one."""
    return first_day(month_index(TODAY) + offset)


def payments(months: int = MONTHS_OF_HISTORY) -> list[tuple[date, str, Decimal, str]]:
    """Return the pay and the bill of each of the last complete months."""
    return [
        (months_from_now(-back).replace(day=day), concept, Decimal(amount), payer)
        for back in range(months, 0, -1)
        for concept, amount, day, payer in PAYMENTS
    ]


def statement(months: int = MONTHS_OF_HISTORY) -> bytes:
    """Return the MyInvestor movement export of those payments."""
    lines = ["Fecha de operación;Fecha de valor;Concepto;Importe;Divisa"]
    lines += [
        f"{day:%d/%m/%Y};{day:%d/%m/%Y};{concept};{amount};EUR"
        for day, concept, amount, _ in payments(months)
    ]
    return "\n".join(lines).encode()


async def import_statement(
    session: AsyncSession,  # noqa: F811
    connection_id: str,
    months: int = MONTHS_OF_HISTORY,
) -> str:
    content = statement(months)
    result = await import_file(session, connection_id, "movements.csv", content, datetime.now(UTC))
    await session.commit()
    return result.status


@pytest.fixture
async def bank(session: AsyncSession) -> str:  # noqa: F811
    """The id of a MyInvestor account of the user holding 1000 EUR, with its history."""
    connection = await connect(session, "myinvestor", "private-api")
    await live_cash(session, connection, str(OPENING))
    connection_id = connection.id  # the commit of the import expires the row
    assert await import_statement(session, connection_id) == "imported"
    return connection_id


async def call(
    client: AsyncClient,  # noqa: F811
    method: str,
    path: str,
    token: str = TOKEN,
    body: dict[str, object] | None = None,
) -> Any:  # noqa: ANN401 - decoded JSON
    headers = {"Authorization": f"Bearer {token}"}
    response: Response = await client.request(method, path, json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def simulate(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
    horizon: int = 1,
) -> Any:  # noqa: ANN401 - decoded JSON
    response = await post(client, session, request(horizon).model_dump(mode="json"))
    assert response.status_code == 200, response.text
    return response.json()


def wealth(result: Any) -> list[Decimal]:  # noqa: ANN401 - decoded JSON
    """Return the yearly wealth of a result without market risk, where percentiles agree."""
    assert result["projection"] is not None, result["issues"]
    years = result["projection"]["years"]
    assert all(y["p10"] == y["p50"] == y["p90"] for y in years)
    return [Decimal(y["p50"]["amount"]) for y in years]


def yearly(amount: str, basis: str | None, kind: str) -> dict[str, object]:
    return {
        "kind": kind,
        "amount": amount,
        "currency": "EUR",
        "frequency": "annual",
        "basis": basis,
    }


@pytest.mark.usefixtures("bank")
async def test_journey_imported_movements_project_their_surplus(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    income = await call(client, "GET", "/profile/income")
    expenses = await call(client, "GET", "/profile/expenses")

    result = await simulate(client, session)

    net_income = Decimal(income["take_home"]["total"])
    spending = Decimal(expenses["annual_total"])
    assert (net_income, spending) == (NET_INCOME, SPENDING)
    opening, first_year = wealth(result)
    assert opening == OPENING
    assert abs(first_year - (opening + net_income - spending)) <= CENT


@pytest.mark.usefixtures("bank")
async def test_journey_saved_salary_changes_only_its_owner_until_deleted(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    path = "/profile/values/base-salary"
    before = await simulate(client, session)

    await call(client, "PUT", path, body=yearly("30000", "net", "base-salary"))
    changed = await simulate(client, session)
    await call(client, "PUT", path, OTHER_TOKEN, yearly("90000", "net", "base-salary"))
    after_stranger = await simulate(client, session)
    await call(client, "DELETE", path)
    restored = await simulate(client, session)

    assert wealth(changed)[1] - wealth(before)[1] == Decimal(30000) - NET_INCOME
    assert after_stranger["projection"] == changed["projection"]
    assert restored["projection"] == before["projection"]


@pytest.mark.usefixtures("bank")
async def test_journey_temporary_assumptions_store_nothing(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    async def read_rows() -> list[list[str]]:
        await session.commit()
        return [
            sorted(str(row) for row in await session.execute(select(table)))
            for table in Base.metadata.sorted_tables
        ]

    async def read_profile() -> list[object]:
        paths = ("/profile", "/profile/income", "/profile/expenses")
        return [await call(client, "GET", path) for path in paths]

    asked = {
        "horizon": 5,
        "assumptions": {"salary_growth": "0.05", "inflation": "0.03"},
        "goal": {
            "kind": "car",
            "amount": "10000",
            "target_date": months_from_now(18).isoformat(),
            "price_basis": "today",
        },
    }
    rows, profile = await read_rows(), await read_profile()

    response = await post(client, session, asked)

    assert response.status_code == 200, response.text
    assert response.json()["projection"]["goal"] is not None
    assert await read_rows() == rows
    assert await read_profile() == profile


async def test_journey_repeated_and_aliased_movements_count_once(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
    bank: str,
) -> None:
    before = await simulate(client, session)
    [alone] = (await call(client, "GET", "/profile/income"))["sources"]
    copies = [
        MovementRead(
            "live", f"api-{number}", day, day, amount, "EUR", concept, payer, "transfer", "booked"
        )
        for number, (day, concept, amount, payer) in enumerate(
            payments(3)
        )  # older months only come from the file
    ]

    assert await import_statement(session, bank) == "duplicate"
    same_file = await simulate(client, session)
    assert await import_statement(session, bank, months=6) == "imported"
    overlap = await simulate(client, session)
    await PortfolioRepository(session).save_movements(bank, copies)
    aliased = await simulate(client, session)
    income = await call(client, "GET", "/profile/income")

    assert wealth(before)[1] == OPENING + NET_INCOME - SPENDING
    for result in (same_file, overlap, aliased):
        assert result["projection"] == before["projection"]
    [source] = income["sources"]
    assert source["payer"] == PAYER  # the API copies were read
    assert source["coverage_start"] == alone["coverage_start"]  # and name the older pay too


async def test_journey_disputed_balance_is_reported_and_still_projects(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    disputed = await connect(session, "bank", "psd2")
    await live_cash(session, disputed, "100")
    movements = [
        MovementRead(
            "live",
            str(day),
            months_from_now(0).replace(day=day),
            None,
            Decimal(10),
            "EUR",
            "x",
            None,
            "transfer",
            "booked",
            Decimal(after),
            "EUR",
            True,
        )
        for day, after in ((1, "50"), (2, "100"))
    ]
    await PortfolioRepository(session).save_movements(disputed.id, movements)
    await save_profile(session)

    result = await simulate(client, session)

    mismatches = [i for i in result["issues"] if i["code"] == "balance-mismatch"]
    assert [(i["blocking"], i["subject"]) for i in mismatches] == [(False, "bank")]
    assert result["projection"] is not None


async def test_journey_cash_without_history_projects_after_manual_values(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    await deposit(session, await connect(session, "bank"), str(OPENING))
    empty = await simulate(client, session)

    salary = yearly("24000", "net", "base-salary")
    await call(client, "PUT", "/profile/values/base-salary", body=salary)
    spending = yearly("12000", None, "other-spending")
    await call(client, "PUT", "/profile/values/other-spending", body=spending)
    filled = await simulate(client, session)

    assert empty["projection"] is None
    assert {i["code"] for i in empty["issues"] if i["blocking"]} == {
        "missing-income",
        "missing-expense",
    }
    assert wealth(filled) == [OPENING, Decimal(13000)]


@pytest.mark.usefixtures("bank")
async def test_journey_spending_above_income_reports_the_uncovered_deficit(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    await live_cash(session, await connect(session, "other"), "29000")
    spending = yearly("36000", None, "other-spending")
    await call(client, "PUT", "/profile/values/other-spending", body=spending)

    result = await simulate(client, session, horizon=3)

    # 13200 a year short of the 24000 of income, out of 30000
    assert wealth(result) == [30000, 16800, 3600, 0]
    shares = [Decimal(y["shortfall_share"]) for y in result["projection"]["years"]]
    assert shares == [0, 0, 0, 1]


@pytest.mark.usefixtures("bank")
async def test_journey_loan_ending_inside_the_horizon_frees_its_instalment(
    client: AsyncClient,  # noqa: F811
    session: AsyncSession,  # noqa: F811
) -> None:
    last_day = months_from_now(13) - timedelta(days=1)  # of the twelfth projected month
    loan: dict[str, object] = {
        "kind": "loan",
        "amount": "500",
        "currency": "EUR",
        "frequency": "monthly",
        "end_date": last_day.isoformat(),
    }
    await call(client, "PUT", f"/profile/values/{uuid4()}", body=loan)

    result = await simulate(client, session, horizon=2)

    opening, first_year, second_year = wealth(result)
    instalments = Decimal(6000)
    assert first_year - opening == NET_INCOME - SPENDING - instalments
    assert second_year - first_year == NET_INCOME - SPENDING


async def test_journey_mixed_currencies_open_with_the_converted_total(
    session: AsyncSession,  # noqa: F811
) -> None:
    await FxRepository(session).upsert([(date(2026, 12, 11), "USD", Decimal("1.25"))])
    broker = await connect(session, "bank")
    await deposit(session, broker, "1000")
    await deposit(session, broker, "500", currency="USD")
    await save_profile(session)
    rates = [
        (point.day, Decimal("1.25") if number % 2 else Decimal("1.00"))
        for number, point in enumerate(closes()[1])
    ]

    result = await run(session, market=FakeMarket(rates={"USD": rates}))

    assert result.projection is not None, blocking(result)
    percentiles = [tuple(map(Decimal, year)) for year in money(result.projection.years)]
    assert percentiles[0] == (Decimal(1400),) * 3  # 1000 EUR and 500 USD at 1.25
    p10, p50, p90 = percentiles[1]
    assert p10 <= p50 <= p90
    assert p10 < p90
