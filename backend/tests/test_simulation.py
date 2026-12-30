"""One projection of the signed-in user, on the database. All data is fictitious."""

import asyncio
import threading
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient, Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.errors import ApiError
from assets_and_funds.main import create_app
from assets_and_funds.models import Base, Profile
from assets_and_funds.reference.prices import PricePoint
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.common import Money
from assets_and_funds.schemas.profile import PersonalData, ProfileValueInput
from assets_and_funds.schemas.simulation import (
    Goal,
    SimulationRequest,
    SimulationResult,
    SimulationYear,
)
from assets_and_funds.services import simulation
from assets_and_funds.services.monte_carlo import WealthYear
from tests.test_simulation_inputs import (
    ISIN,
    NOW,
    OTHER,
    USER,
    FakeMarket,
    closes,
    connect,
    deposit,
    hold,
)
from tests.test_views import add_user

SALARY, SPENDING = "24000", "12000"  # a surplus of 1000 a month without growth or inflation


@pytest.fixture(autouse=True)
def few_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(simulation, "DEFAULT_PATHS", 50)


@pytest.fixture
async def session(database: None) -> AsyncIterator[AsyncSession]:
    await add_user("me@example.test")
    await add_user("other@example.test")
    engine = make_engine()
    async with AsyncSession(engine) as open_session:
        await FxRepository(open_session).upsert([(date(2026, 12, 11), "USD", Decimal(1))])
        yield open_session
    await engine.dispose()


async def save_profile(
    session: AsyncSession,
    salary: str | None = SALARY,
    spending: str | None = SPENDING,
    user: str = USER,
) -> None:
    repo = ProfileRepository(session)
    for key, amount, basis in (("base-salary", salary, "net"), ("other-spending", spending, None)):
        if amount is None:
            continue
        value = ProfileValueInput.model_validate(
            {
                "kind": key,
                "amount": amount,
                "currency": "EUR",
                "frequency": "annual",
                "basis": basis,
            }
        )
        await repo.save_value(user, key, value)


async def save_cash_and_profile(
    session: AsyncSession, balance: str = "1000", salary: str = SALARY, user: str = USER
) -> None:
    await deposit(session, await connect(session, "bank", user=user), balance)
    await save_profile(session, salary=salary, user=user)


async def hold_fund(session: AsyncSession) -> None:
    broker = await connect(session, "degiro")
    await hold(session, broker)
    await PriceRepository(session).set_source(ISIN, "AAA")


def request(horizon: int = 1, **goal: str) -> SimulationRequest:
    fields = {"kind": "car", "amount": "1000", "price_basis": "nominal"}
    return SimulationRequest.model_validate(
        {
            "horizon": horizon,
            "assumptions": {"salary_growth": "0", "inflation": "0"},
            "goal": fields | goal if goal else None,
        }
    )


async def run(
    session: AsyncSession,
    asked: SimulationRequest | None = None,
    user: str = USER,
    market: FakeMarket | None = None,
    lock: asyncio.Lock | None = None,
) -> SimulationResult:
    await session.commit()
    market = market or FakeMarket({"AAA": closes()})
    return await simulation.run_simulation(
        session,
        user,
        asked or request(),
        lock or asyncio.Lock(),
        NOW,
        market.load_history,
        market.load_rates,
    )


def money(years: Sequence[SimulationYear]) -> list[tuple[str, str, str]]:
    dumped = [y.model_dump(mode="json") for y in years]
    assert {y[p]["currency"] for y in dumped for p in ("p10", "p50", "p90")} == {"EUR"}
    return [(y["p10"]["amount"], y["p50"]["amount"], y["p90"]["amount"]) for y in dumped]


def assert_real(years: Sequence[SimulationYear]) -> None:
    for y in years:
        for nominal, real in ((y.p10, y.real_p10), (y.p50, y.real_p50), (y.p90, y.real_p90)):
            assert abs(real.amount - nominal.amount / y.price_index) <= Decimal("0.01")
            assert real.currency == "EUR"


def blocking(result: SimulationResult) -> list[str]:
    return [issue.code for issue in result.issues if issue.blocking]


async def test_run_simulation_ready_portfolio_projects_the_surplus(session: AsyncSession) -> None:
    await hold_fund(session)
    await save_cash_and_profile(session)

    result = await run(session)

    assert result.projection is not None
    assert money(result.projection.years) == [("1100.00",) * 3, ("13100.00",) * 3]
    assert result.projection.goal is None
    assert (result.as_of, result.horizon, result.issues) == (NOW, 1, [])
    assert result.coverage.model_dump(mode="json") == {
        "window_start": "2016-03-31",
        "window_end": "2026-11-30",
        "window_months": 129,
        "uncovered_weight": "0.0000",
        "flow_complete": True,
        "debt_complete": True,
    }
    assert result.model.model_dump() == {"version": "1", "seed": 0, "paths": 50}


async def test_run_simulation_inflation_reports_every_series_in_money_of_the_start_date(
    session: AsyncSession,
) -> None:
    await save_cash_and_profile(session)
    asked = SimulationRequest.model_validate(
        {
            "horizon": 2,
            "assumptions": {"salary_growth": "0", "inflation": "0.02"},
            "goal": {
                "kind": "car",
                "amount": "1000",
                "target_date": "2027-06-01",
                "price_basis": "nominal",
            },
        }
    )

    result = await run(session, asked)

    assert result.projection is not None and result.projection.goal is not None
    goal = result.projection.goal
    opening, *later = result.projection.years
    assert (opening.real_p10, opening.real_p50, opening.real_p90) == (
        opening.p10,
        opening.p50,
        opening.p90,
    )
    assert all(y.real_p50.amount < y.p50.amount for y in later)
    for years in (result.projection.years, goal.baseline_available, goal.available, goal.wealth):
        assert_real(years)


@pytest.mark.parametrize(
    ("age", "age_as_of", "today", "expected"),
    [
        (None, None, date(2026, 12, 13), None),
        (40, date(2025, 6, 15), date(2026, 6, 14), 40),
        (40, date(2025, 6, 15), date(2026, 6, 15), 41),
        (40, date(2024, 2, 29), date(2025, 2, 28), 40),
        (40, date(2024, 2, 29), date(2025, 3, 1), 41),
        (40, date(2024, 2, 29), date(2028, 2, 29), 44),
    ],
)
def test_opening_age_counts_the_complete_years_since_the_age_was_given(
    age: int | None, age_as_of: date | None, today: date, expected: int | None
) -> None:
    personal = Profile(user_id=USER, age=age, age_as_of=age_as_of)

    assert simulation._opening_age(personal, today) == expected


def test_opening_age_without_a_profile_is_unknown() -> None:
    assert simulation._opening_age(None, date(2026, 12, 13)) is None


async def test_run_simulation_reports_the_age_of_its_user_only(session: AsyncSession) -> None:
    repo = ProfileRepository(session)
    for user, age in ((USER, 40), (OTHER, 70)):
        await repo.save_personal(user, PersonalData(age=age, age_as_of=date(2024, 6, 1)))
    await save_cash_and_profile(session)

    result = await run(session)

    assert result.projection is not None
    assert result.opening_age == 42


async def test_run_simulation_without_a_profile_row_has_no_age(session: AsyncSession) -> None:
    await save_cash_and_profile(session)

    result = await run(session)

    assert result.opening_age is None


async def test_run_simulation_without_projection_still_reports_the_age(
    session: AsyncSession,
) -> None:
    await ProfileRepository(session).save_personal(
        USER, PersonalData(age=40, age_as_of=date(2024, 6, 1))
    )

    result = await run(session)

    assert result.projection is None
    assert result.opening_age == 42


def test_years_negative_wealth_keeps_its_sign_in_real_money() -> None:
    value = Decimal("-1020")
    year = WealthYear(
        year=1,
        p10=value,
        p50=value,
        p90=value,
        shortfall_share=Decimal(1),
        price_index=Decimal("1.02"),
    )

    (result,) = simulation._years((year,))

    assert (result.real_p10, result.real_p50, result.real_p90) == (
        Money(amount=Decimal("-1000.00"), currency="EUR"),
    ) * 3


async def test_run_simulation_goal_reports_its_outcome_without_its_name(
    session: AsyncSession,
) -> None:
    await save_cash_and_profile(session)
    asked = request(kind="other", name="Secret boat", target_date="2027-01-15")

    result = await run(session, asked)

    assert result.projection is not None and result.projection.goal is not None
    goal = result.projection.goal.model_dump(mode="json")
    assert (goal["month"], goal["price"], goal["success_share"], goal["median_shortfall"]) == (
        "2027-01-01",
        {"amount": "1000.00", "currency": "EUR"},
        "1",
        None,
    )
    assert money(result.projection.goal.available)[-1] == ("12000.00",) * 3
    assert money(result.projection.goal.baseline_available)[-1] == ("13000.00",) * 3
    assert money(result.projection.goal.wealth)[-1] == ("12000.00",) * 3
    assert money(result.projection.years)[-1] == ("13000.00",) * 3
    assert "Secret boat" not in result.model_dump_json()


async def test_run_simulation_empty_portfolio_has_no_projection(session: AsyncSession) -> None:
    await save_profile(session)

    result = await run(session)

    assert (result.projection, blocking(result)) == (None, ["empty-portfolio"])
    assert result.coverage.flow_complete
    assert result.coverage.uncovered_weight is None


@pytest.mark.parametrize(
    ("balances", "code"),
    [({"EUR": "100", "JPY": "100"}, "unvalued-item"), ({"EUR": "-100"}, "non-positive-total")],
)
async def test_run_simulation_unknown_weights_report_no_uncovered_share(
    session: AsyncSession, balances: dict[str, str], code: str
) -> None:
    await save_profile(session)
    broker = await connect(session, "degiro")
    for currency, balance in balances.items():
        await deposit(session, broker, balance, currency=currency)

    result = await run(session)

    assert (result.projection, blocking(result)) == (None, [code])
    assert result.coverage.uncovered_weight is None


@pytest.mark.parametrize(("currency", "code"), [("EUR", "missing-prices"), ("USD", "missing-fx")])
async def test_run_simulation_missing_history_has_no_projection(
    session: AsyncSession, currency: str, code: str
) -> None:
    await save_profile(session)
    if currency == "EUR":
        await hold_fund(session)
    else:
        await deposit(session, await connect(session, "bank"), "100", currency=currency)

    result = await run(session, market=FakeMarket())

    assert (result.projection, blocking(result)) == (None, [code])
    assert result.issues[0].area == "portfolio"
    assert result.issues[0].subject is not None


@pytest.mark.parametrize(
    ("salary", "spending", "code"),
    [(None, SPENDING, "missing-income"), (SALARY, None, "missing-expense")],
)
async def test_run_simulation_incomplete_profile_downloads_nothing(
    session: AsyncSession, salary: str | None, spending: str | None, code: str
) -> None:
    await hold_fund(session)
    await save_profile(session, salary=salary, spending=spending)
    market = FakeMarket()

    result = await run(session, market=market)

    assert result.projection is None
    assert set(blocking(result)) == {code}
    assert {i.area for i in result.issues} == {"cash-flow"}
    assert (result.coverage.flow_complete, result.coverage.window_months) == (False, None)
    assert (market.symbols, market.currencies) == ([], [])


async def test_run_simulation_incomplete_debt_still_projects(session: AsyncSession) -> None:
    await save_cash_and_profile(session)
    loan = ProfileValueInput(kind="loan", amount=100, currency="EUR", frequency="monthly")
    await ProfileRepository(session).save_value(USER, str(uuid4()), loan)

    result = await run(session)

    assert result.projection is not None
    assert not result.coverage.debt_complete
    assert "unknown-principal" in [i.code for i in result.issues]
    assert blocking(result) == []


@pytest.mark.parametrize("target", ["2026-12-31", "2028-01-01"])
async def test_run_simulation_goal_outside_the_horizon_is_rejected(
    session: AsyncSession, target: str
) -> None:
    await save_cash_and_profile(session)

    with pytest.raises(ApiError) as error:
        await run(session, request(target_date=target))

    assert (error.value.problem["status"], error.value.problem["code"]) == (422, "invalid-filter")
    assert error.value.problem["detail"] == "target_date"


@pytest.mark.parametrize("target", ["2027-01-01", "2027-12-31"])
async def test_run_simulation_goal_at_the_edges_of_the_horizon_is_evaluated(
    session: AsyncSession, target: str
) -> None:
    await save_cash_and_profile(session)

    result = await run(session, request(target_date=target))

    assert result.projection is not None and result.projection.goal is not None
    assert result.projection.goal.month == date.fromisoformat(target).replace(day=1)


async def test_run_simulation_slow_download_times_out(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    class SlowMarket(FakeMarket):
        async def load_history(
            self, symbols: Sequence[str], since: date, until: date
        ) -> dict[str, tuple[str, list[PricePoint]]]:
            await asyncio.sleep(30)
            return {}

    await hold_fund(session)
    await save_profile(session)
    monkeypatch.setattr(simulation, "SIMULATION_TIMEOUT_SECONDS", 0.5)
    lock = asyncio.Lock()

    with pytest.raises(TimeoutError):
        await run(session, market=SlowMarket(), lock=lock)

    assert not lock.locked()


async def test_run_simulation_occupied_lock_times_out_without_taking_it(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await save_cash_and_profile(session)
    monkeypatch.setattr(simulation, "SIMULATION_TIMEOUT_SECONDS", 0.5)
    lock = asyncio.Lock()

    async with lock:
        with pytest.raises(TimeoutError):
            await run(session, lock=lock)

    assert not lock.locked()


async def test_run_simulation_engine_timeout_frees_the_lock(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    def run_out_of_time(*args: object, **kwargs: object) -> None:
        raise TimeoutError

    await save_cash_and_profile(session)
    monkeypatch.setattr(simulation, "simulate_wealth", run_out_of_time)
    lock = asyncio.Lock()

    with pytest.raises(TimeoutError):
        await run(session, lock=lock)

    assert not lock.locked()


async def test_run_simulation_cancelled_keeps_the_lock_until_the_thread_ends(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    started, finish = threading.Event(), threading.Event()

    def compute(*args: object, **kwargs: object) -> None:
        started.set()
        finish.wait(timeout=10)

    await save_cash_and_profile(session)
    monkeypatch.setattr(simulation, "simulate_wealth", compute)
    lock = asyncio.Lock()
    task = asyncio.create_task(run(session, lock=lock))
    assert await asyncio.to_thread(started.wait, 10)

    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    assert lock.locked()
    finish.set()
    async with asyncio.timeout(10):
        await lock.acquire()


async def test_run_simulation_reads_only_the_data_of_its_user(session: AsyncSession) -> None:
    await save_cash_and_profile(session)
    await save_cash_and_profile(session, balance="5000", salary="36000", user=OTHER)
    await deposit(session, await connect(session, "other", user=OTHER), "1", currency="JPY")

    mine = await run(session)
    theirs = await run(session, user=OTHER)

    assert mine.projection is not None
    assert money(mine.projection.years) == [("1000.00",) * 3, ("13000.00",) * 3]
    assert mine.issues == []
    assert (theirs.projection, blocking(theirs)) == (None, ["unvalued-item"])


async def test_run_simulation_stores_nothing(session: AsyncSession) -> None:
    async def read_rows() -> list[list[str]]:
        return [
            sorted(str(row) for row in await session.execute(select(table)))
            for table in Base.metadata.sorted_tables
        ]

    await hold_fund(session)
    await save_cash_and_profile(session)
    before = await read_rows()

    await run(session, request(target_date="2027-06-01"))

    assert await read_rows() == before


def test_result_validation_error_hides_the_values() -> None:
    money = {"amount": AMOUNT, "currency": "EUR"}

    with pytest.raises(ValidationError) as error:
        SimulationYear.model_validate(
            {
                "year": 1,
                **{key: money for key in ("p10", "p50", "p90")},
                **{f"real_{key}": money for key in ("p10", "p50", "p90")},
                "shortfall_share": NAME,
            }
        )

    assert AMOUNT not in str(error.value)
    assert NAME not in str(error.value)


def test_goal_validation_error_hides_the_input() -> None:
    with pytest.raises(ValidationError) as error:
        Goal.model_validate(
            {
                "kind": "car",
                "amount": "1234567.891",
                "name": "Secret boat",
                "target_date": "2027-01-15",
                "price_basis": "nominal",
            }
        )

    assert "1234567" not in str(error.value)
    assert "Secret boat" not in str(error.value)


# Over HTTP the clock is the real one and nothing is faked: these portfolios need no download.
NEXT_MONTH = (datetime.now(UTC).date().replace(day=1) + timedelta(days=32)).replace(day=15)
AMOUNT, NAME = "987654.32", "Secret boat"
TOKEN, OTHER_TOKEN = "token-me@example.test", "token-other@example.test"


@pytest.fixture
async def client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        yield http
    await app.state.engine.dispose()


def body(horizon: int = 1, **goal: str) -> dict[str, object]:
    fields = {
        "kind": "other",
        "name": NAME,
        "amount": AMOUNT,
        "target_date": NEXT_MONTH.isoformat(),
        "price_basis": "nominal",
    }
    return {
        "horizon": horizon,
        "assumptions": {"salary_growth": "0", "inflation": "0"},
        "goal": fields | goal,
    }


async def post(
    client: AsyncClient,
    session: AsyncSession,
    payload: dict[str, object],
    token: str | None = TOKEN,
) -> Response:
    await session.commit()
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return await client.post("/simulation", json=payload, headers=headers)


async def test_post_simulation_ready_data_is_projected_and_not_cached(
    client: AsyncClient, session: AsyncSession
) -> None:
    await save_cash_and_profile(session)

    response = await post(client, session, body())

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    projection = response.json()["projection"]
    assert projection["years"][1]["p50"] == {"amount": "13000.00", "currency": "EUR"}
    assert projection["goal"]["success_share"] == "0"
    assert NAME not in response.text


@pytest.mark.parametrize(
    "payload",
    [
        body(target_date="2027-13-40"),
        body(target_date="2020-01-15"),
        body(target_date="2099-01-15"),
        body(horizon=4),
        body() | {"seed": 1},
        body(kind="car"),
    ],
    ids=["malformed", "past", "too-far", "horizon", "extra-field", "car-with-name"],
)
async def test_post_simulation_invalid_input_is_rejected_without_echoing_it(
    client: AsyncClient,
    session: AsyncSession,
    payload: dict[str, object],
    capfd: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    await save_cash_and_profile(session)

    response = await post(client, session, payload)

    assert (response.status_code, response.json()["code"]) == (422, "invalid-filter")
    output = response.text + caplog.text + "".join(capfd.readouterr())
    assert AMOUNT not in output
    assert NAME not in output


@pytest.mark.parametrize(("salary", "code"), [(SALARY, "missing-source"), (None, "missing-income")])
async def test_post_simulation_insufficient_data_answers_without_projection(
    client: AsyncClient, session: AsyncSession, salary: str | None, code: str
) -> None:
    await hold(session, await connect(session, "degiro"))
    await save_profile(session, salary=salary)

    response = await post(client, session, body())

    assert response.status_code == 200, response.text
    assert response.json()["projection"] is None
    assert code in [i["code"] for i in response.json()["issues"] if i["blocking"]]


async def test_post_simulation_out_of_time_is_a_problem_document(
    client: AsyncClient, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await save_cash_and_profile(session)
    monkeypatch.setattr(simulation, "SIMULATION_TIMEOUT_SECONDS", 0)

    response = await post(client, session, body())

    assert (response.status_code, response.json()["code"]) == (503, "simulation-timeout")
    assert response.headers["content-type"].startswith("application/problem+json")


async def test_post_simulation_each_token_sees_only_its_own_data(
    client: AsyncClient, session: AsyncSession
) -> None:
    await save_cash_and_profile(session)
    await save_cash_and_profile(session, balance="5000", salary="36000", user=OTHER)

    mine = await post(client, session, body())
    theirs = await post(client, session, body(), token=OTHER_TOKEN)

    medians = [r.json()["projection"]["years"][1]["p50"]["amount"] for r in (mine, theirs)]
    assert medians == ["13000.00", "29000.00"]


async def test_post_simulation_without_a_token_is_refused(
    client: AsyncClient, session: AsyncSession
) -> None:
    response = await post(client, session, body(), token=None)

    assert (response.status_code, response.json()["code"]) == (401, "unauthenticated")
