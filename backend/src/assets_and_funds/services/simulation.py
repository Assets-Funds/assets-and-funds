"""Run one projection for the signed-in user; nothing is stored or logged."""

import asyncio
import time
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.errors import ApiError
from assets_and_funds.models import Profile
from assets_and_funds.reference.ecb import load_rate_histories
from assets_and_funds.reference.prices import load_histories
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.common import Money
from assets_and_funds.schemas.simulation import (
    SimulationCoverage,
    SimulationGoalOutcome,
    SimulationIssue,
    SimulationModel,
    SimulationProjection,
    SimulationRequest,
    SimulationResult,
    SimulationYear,
)
from assets_and_funds.services.cash_flow import (
    FLOW_GAPS,
    MONTHS_PER_YEAR,
    CashFlowProjection,
    project_cash_flow,
)
from assets_and_funds.services.expense_profile import read_expenses
from assets_and_funds.services.income_profile import read_income
from assets_and_funds.services.monte_carlo import (
    DEFAULT_PATHS,
    DEFAULT_SEED,
    MODEL_VERSION,
    WealthProjection,
    WealthYear,
    simulate_wealth,
)
from assets_and_funds.services.movements import month_index
from assets_and_funds.services.simulation_inputs import (
    HistoryLoader,
    RateLoader,
    SimulationInputs,
    load_stored_inputs,
    prepare_inputs,
)
from assets_and_funds.services.valuation import cents

SIMULATION_TIMEOUT_SECONDS = 60  # downloads, wait for the lock and computation together
RATIO_UNIT = Decimal("0.0001")
# With any of these the portfolio weights are zero or partial, so no share of them means anything.
UNKNOWN_WEIGHTS = {"empty-portfolio", "non-positive-total", "unvalued-item"}


def _check_goal_date(request: SimulationRequest, today: date) -> None:
    if request.goal is None:
        return
    month = month_index(request.goal.target_date) - month_index(today)
    if not 1 <= month <= request.horizon * MONTHS_PER_YEAR:
        raise ApiError(422, "invalid-filter", "The goal date is outside the horizon", "target_date")


def _opening_age(personal: Profile | None, today: date) -> int | None:
    if personal is None or personal.age is None or personal.age_as_of is None:
        return None
    since = personal.age_as_of
    # The age was true on ``since``; a year is complete on its anniversary.
    return (
        personal.age
        + today.year
        - since.year
        - ((today.month, today.day) < (since.month, since.day))
    )


def _eur(value: Decimal) -> Money:
    return Money(amount=cents(value), currency="EUR")


def _years(years: tuple[WealthYear, ...]) -> list[SimulationYear]:
    return [
        SimulationYear(
            year=y.year,
            p10=_eur(y.p10),
            p50=_eur(y.p50),
            p90=_eur(y.p90),
            real_p10=_eur(y.p10 / y.price_index),
            real_p50=_eur(y.p50 / y.price_index),
            real_p90=_eur(y.p90 / y.price_index),
            shortfall_share=y.shortfall_share,
            price_index=y.price_index,
        )
        for y in years
    ]


def _projection(wealth: WealthProjection) -> SimulationProjection:
    goal = wealth.goal
    outcome = None
    if goal is not None:
        missed = goal.median_shortfall
        outcome = SimulationGoalOutcome(
            month=goal.month,
            price=_eur(goal.price),
            success_share=goal.success_share,
            median_shortfall=None if missed is None else _eur(missed),
            baseline_available=_years(goal.baseline_available),
            available=_years(goal.available),
            wealth=_years(goal.wealth),
        )
    return SimulationProjection(years=_years(wealth.years), goal=outcome)


def _issues(inputs: SimulationInputs, cash_flow: CashFlowProjection) -> list[SimulationIssue]:
    portfolio = [
        SimulationIssue(area="portfolio", code=i.code, blocking=i.blocking, subject=i.subject)
        for i in inputs.issues
    ]
    return portfolio + [
        SimulationIssue(area="cash-flow", code=i.code, blocking=i.code in FLOW_GAPS, subject=i.key)
        for i in cash_flow.issues
    ]


def _result(
    request: SimulationRequest,
    inputs: SimulationInputs,
    cash_flow: CashFlowProjection,
    opening_age: int | None,
    wealth: WealthProjection | None = None,
) -> SimulationResult:
    # Without a complete flow the histories are never read, so their coverage is unknown.
    read = cash_flow.flow_complete
    window = inputs.common_months
    weighted = read and not any(i.code in UNKNOWN_WEIGHTS for i in inputs.issues)
    return SimulationResult(
        as_of=inputs.as_of,
        horizon=request.horizon,
        opening_age=opening_age,
        coverage=SimulationCoverage(
            window_start=window[0] if window else None,
            window_end=window[-1] if window else None,
            window_months=len(window) if read else None,
            uncovered_weight=inputs.uncovered_weight.quantize(RATIO_UNIT) if weighted else None,
            flow_complete=cash_flow.flow_complete,
            debt_complete=cash_flow.debt_complete,
        ),
        model=SimulationModel(version=MODEL_VERSION, seed=DEFAULT_SEED, paths=DEFAULT_PATHS),
        issues=_issues(inputs, cash_flow),
        projection=None if wealth is None else _projection(wealth),
    )


async def run_simulation(
    session: AsyncSession,
    user_id: str,
    request: SimulationRequest,
    lock: asyncio.Lock,
    now: datetime | None = None,
    load_history: HistoryLoader = load_histories,
    load_rates: RateLoader = load_rate_histories,
) -> SimulationResult:
    """Project the net worth of one user from their portfolio and profile.

    Args:
        session: Session of the request; it is committed before anything is downloaded.
        user_id: Owner of the data.
        request: Horizon, assumptions and goal of this run.
        lock: Shared by the process, so only one projection computes at a time.
        now: Moment of the run; the current one by default.
        load_history: Reads the daily closes of some symbols.
        load_rates: Reads the daily ECB rates of some currencies.

    Returns:
        The result, without projection when the data is insufficient.

    Raises:
        ApiError: If the goal date is outside the horizon.
        TimeoutError: If downloading, waiting and computing take longer than allowed.
    """
    now = now or datetime.now(UTC)
    deadline = time.monotonic() + SIMULATION_TIMEOUT_SECONDS
    _check_goal_date(request, now.date())
    stored = await load_stored_inputs(session, user_id, now)
    income = await read_income(session, user_id, now)
    expenses = await read_expenses(session, user_id, now)
    personal = await ProfileRepository(session).get_personal(user_id)
    opening_age = _opening_age(personal, now.date())
    await session.commit()  # no transaction stays open during the downloads
    months = request.horizon * MONTHS_PER_YEAR
    cash_flow = project_cash_flow(income, expenses, request.assumptions, now.date(), months)
    if not cash_flow.flow_complete:
        return _result(request, stored.portfolio, cash_flow, opening_age)
    async with asyncio.timeout(deadline - time.monotonic()):
        inputs = await prepare_inputs(stored, load_history=load_history, load_rates=load_rates)
    if not inputs.is_ready:
        return _result(request, inputs, cash_flow, opening_age)
    async with asyncio.timeout(deadline - time.monotonic()):
        await lock.acquire()
    # A thread cannot be cancelled: the lock is freed when it ends, even if the request is gone,
    # so there is no asyncio timeout here either.
    computation = asyncio.create_task(
        asyncio.to_thread(
            simulate_wealth,
            inputs,
            cash_flow,
            request.horizon,
            paths=DEFAULT_PATHS,
            goal=request.goal,
            deadline=deadline,
        )
    )
    computation.add_done_callback(lambda _: lock.release())
    wealth = await asyncio.shield(computation)
    return _result(request, inputs, cash_flow, opening_age, wealth)
