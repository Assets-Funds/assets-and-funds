"""One projection of the signed-in user, on the database. All data is fictitious."""

import asyncio
import threading
from collections.abc import AsyncIterator, Sequence
from datetime import date
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.errors import ApiError
from assets_and_funds.models import Base
from assets_and_funds.reference.prices import PricePoint
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import ProfileValueInput
from assets_and_funds.schemas.simulation import (
    Goal,
    SimulationRequest,
    SimulationResult,
    SimulationYear,
)
from assets_and_funds.services import simulation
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
