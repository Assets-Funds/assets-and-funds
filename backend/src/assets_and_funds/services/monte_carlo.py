"""Monte Carlo projection of net worth: history resampled month by month over the cash flow."""

import random
import statistics
import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, get_args

from assets_and_funds.schemas.simulation import Goal
from assets_and_funds.services.cash_flow import (
    MONTHS_PER_YEAR,
    CashFlowMonth,
    CashFlowProjection,
    settle_flow,
)
from assets_and_funds.services.movements import first_day, month_index
from assets_and_funds.services.simulation_inputs import SimulationInputs
from assets_and_funds.services.valuation import cents

Horizon = Literal[1, 2, 3, 5, 10, 15, 20, 25, 30, 40]

MODEL_VERSION = "1"  # bump on any change that alters results
DEFAULT_SEED = 0
DEFAULT_PATHS = 10_000  # measured with scripts/measure_monte_carlo.py


@dataclass(frozen=True)
class WealthYear:
    """Distribution of an amount at the end of one projected year, over all paths.

    Amounts are in nominal EUR.
    """

    year: int  # 0 is the opening
    p10: Decimal
    p50: Decimal
    p90: Decimal
    shortfall_share: Decimal  # fraction of paths with any uncovered deficit so far, 0 to 1
    price_index: Decimal  # divide by it for money of the start date


@dataclass(frozen=True)
class GoalOutcome:
    """Whether the paths reach a goal and what it does to them, on the baseline draws."""

    month: date  # first day of the evaluated month; the goal is checked at its end
    price: Decimal  # nominal EUR that month
    success_share: Decimal  # fraction of paths that can pay it, 0 to 1
    median_shortfall: Decimal | None  # over the paths that miss; None if none does
    baseline_available: tuple[WealthYear, ...]  # positive cash plus investments, without the goal
    available: tuple[WealthYear, ...]  # the same with the goal
    wealth: tuple[WealthYear, ...]  # net worth with the goal, including what was acquired


@dataclass(frozen=True)
class WealthProjection:
    """The yearly distribution of net worth and what is needed to reproduce it."""

    as_of: datetime
    years: tuple[WealthYear, ...]
    seed: int
    paths: int
    model_version: str
    window_start: date | None
    window_end: date | None
    window_months: int
    goal: GoalOutcome | None = None


@dataclass
class _Paths:
    """Balances of every simulated path and whether it has had an uncovered deficit."""

    cash: list[Decimal]
    invested: list[Decimal]
    short: list[bool]


@dataclass
class _GoalRun:
    """The evaluation of a goal while the paths advance."""

    goal: Goal
    number: int  # projected month at whose end the goal is due
    state: _Paths  # the baseline object until an outlay is charged
    acquired: list[Decimal]  # value each path holds from the purchase
    baseline_available: list[WealthYear]
    available: list[WealthYear]
    wealth: list[WealthYear]
    price: Decimal = Decimal(0)
    success_share: Decimal = Decimal(0)
    median_shortfall: Decimal | None = None


def _goal_month(inputs: SimulationInputs, goal: Goal) -> int:
    return month_index(goal.target_date) - month_index(inputs.as_of.date())


def _check_inputs(
    inputs: SimulationInputs,
    cash_flow: CashFlowProjection,
    horizon: int,
    paths: int,
    goal: Goal | None,
) -> None:
    moves = bool(inputs.holdings) or any(c.currency != "EUR" for c in inputs.cash)
    if not inputs.is_ready or (moves and not inputs.common_months):
        raise ValueError("the inputs are not ready for a projection")
    if horizon not in get_args(Horizon):
        raise ValueError("unsupported horizon")
    if paths < 2:
        raise ValueError("at least two paths are needed")
    if len(cash_flow.months) < horizon * MONTHS_PER_YEAR:
        raise ValueError("the cash flow is shorter than the horizon")
    if cash_flow.months[0].month != first_day(month_index(inputs.as_of.date()) + 1):
        raise ValueError("the cash flow does not start the month after the inputs")
    if goal is not None and not 1 <= _goal_month(inputs, goal) <= horizon * MONTHS_PER_YEAR:
        raise ValueError("the goal date is outside the projection")


def _monthly_factors(inputs: SimulationInputs) -> list[tuple[Decimal, Decimal]]:
    # One (investments, cash) growth factor per historical month, at today's weights.
    if not inputs.common_months:
        return [(Decimal(1), Decimal(1))]
    returns = {
        series.key: {month: value for month, value in series.returns.items() if value is not None}
        for series in inputs.series
    }
    positive = [c for c in inputs.cash if c.value_eur > 0]
    cash_total = sum((c.value_eur for c in positive), Decimal(0))
    factors = []
    for month in inputs.common_months:
        invested = Decimal(1)
        for holding in inputs.holdings:
            invested += holding.invested_weight * returns[holding.instrument_id][month]
        cash = Decimal(1)
        for balance in positive:
            if balance.currency != "EUR":
                monthly = returns[f"cash:{balance.currency}"][month]
                cash += balance.value_eur / cash_total * monthly
        factors.append((invested, cash))
    return factors


def _advance(state: _Paths, draws: Sequence[tuple[Decimal, Decimal]], net_flow: Decimal) -> None:
    # One month of every path: its drawn returns, then the net flow settled at the end.
    for path, (invested_factor, cash_factor) in enumerate(draws):
        settled = settle_flow(
            state.cash[path] * cash_factor, state.invested[path] * invested_factor, net_flow
        )
        state.cash[path], state.invested[path] = settled.cash, settled.invested
        state.short[path] = state.short[path] or settled.unfunded > 0


def _summarise_year(
    year: int, wealth: Sequence[Decimal], short: Sequence[bool], price_index: Decimal
) -> WealthYear:
    deciles = statistics.quantiles(wealth, n=10, method="inclusive")
    return WealthYear(
        year=year,
        p10=cents(deciles[0]),
        p50=cents(deciles[4]),
        p90=cents(deciles[8]),
        shortfall_share=Decimal(sum(short)) / len(short),
        price_index=price_index,
    )


def _available(state: _Paths) -> list[Decimal]:
    return [c + i for c, i in zip(state.cash, state.invested, strict=True)]


def _net_worth(state: _Paths, overdraft: Decimal, debt: Decimal) -> list[Decimal]:
    return [c + overdraft + i - debt for c, i in zip(state.cash, state.invested, strict=True)]


def _start_goal(goal: Goal, number: int, baseline: _Paths, opening: WealthYear) -> _GoalRun:
    available = _summarise_year(0, _available(baseline), baseline.short, opening.price_index)
    acquired = [Decimal(0)] * len(baseline.short)
    return _GoalRun(goal, number, baseline, acquired, [available], [available], [opening])


def _buy(baseline: _Paths, price: Decimal, affordable: Sequence[bool]) -> _Paths:
    # A copy of the paths where those that can pay have been charged the whole price.
    state = _Paths(list(baseline.cash), list(baseline.invested), list(baseline.short))
    for path, pays in enumerate(affordable):
        if pays:
            # The unfunded part is only the sub-cent residue of rounding: not a shortfall.
            settled = settle_flow(state.cash[path], state.invested[path], -price)
            state.cash[path], state.invested[path] = settled.cash, settled.invested
    return state


def _reach_goal(run: _GoalRun, baseline: _Paths, price_index: Decimal) -> None:
    # Evaluate at the end of the target month, after its returns and net flow.
    goal = run.goal
    factor = price_index if goal.price_basis == "today" else Decimal(1)
    run.price = cents(goal.amount * factor)
    available = [cents(value) for value in _available(baseline)]
    affordable = [value >= run.price for value in available]
    missed = [run.price - value for value in available if value < run.price]
    run.success_share = Decimal(sum(affordable)) / len(affordable)
    run.median_shortfall = cents(statistics.median(missed)) if missed else None
    if goal.kind == "savings" or not any(affordable):
        return
    run.state = _buy(baseline, run.price, affordable)
    if goal.kind == "home":
        run.acquired = [run.price if pays else Decimal(0) for pays in affordable]


def _add_goal_year(
    run: _GoalRun, baseline: _Paths, year: int, overdraft: Decimal, month: CashFlowMonth
) -> None:
    worth = _net_worth(run.state, overdraft, month.debt)
    wealth = [value + held for value, held in zip(worth, run.acquired, strict=True)]
    index = month.price_index
    run.baseline_available.append(
        _summarise_year(year, _available(baseline), baseline.short, index)
    )
    run.available.append(_summarise_year(year, _available(run.state), run.state.short, index))
    run.wealth.append(_summarise_year(year, wealth, run.state.short, index))


def _goal_outcome(run: _GoalRun, cash_flow: CashFlowProjection) -> GoalOutcome:
    return GoalOutcome(
        month=cash_flow.months[run.number - 1].month,
        price=run.price,
        success_share=run.success_share,
        median_shortfall=run.median_shortfall,
        baseline_available=tuple(run.baseline_available),
        available=tuple(run.available),
        wealth=tuple(run.wealth),
    )


def simulate_wealth(
    inputs: SimulationInputs,
    cash_flow: CashFlowProjection,
    horizon: Horizon,
    seed: int = DEFAULT_SEED,
    paths: int = DEFAULT_PATHS,
    goal: Goal | None = None,
    deadline: float | None = None,
) -> WealthProjection:
    """Project the distribution of net worth by resampling historical months.

    Each path draws one month of the common window per projected month, so all assets and
    currencies move together. Returns apply to the opening balances and the net flow is settled
    at the end of the month. Investments keep today's weights. An uncovered deficit is not
    subtracted: its share of paths is reported.

    A goal is evaluated on the same draws at the end of its month, against positive cash plus
    investments. A purchase is charged once to the paths that can pay it in full; savings never
    withdraw. The baseline is the same with or without a goal.

    This is CPU-bound: asynchronous callers run it with ``asyncio.to_thread``.

    Args:
        inputs: Starting portfolio with its return series.
        cash_flow: Monthly cash flow and debt from the month after ``inputs.as_of``; months
            beyond the horizon are ignored.
        horizon: Years to project.
        seed: Seed of the draws; the same data and seed give the same result.
        paths: Number of simulated paths.
        goal: Optional goal to evaluate.
        deadline: ``time.monotonic()`` instant after which the projection is abandoned. It is
            checked before each month; ``None`` never stops it.

    Returns:
        The percentiles of each year, the opening being year 0, and the outcome of the goal.

    Raises:
        ValueError: If the inputs are not ready, the horizon is not supported, there are fewer
            than two paths, the cash flow is short or starts in the wrong month, or the goal date
            is outside the projected months.
        TimeoutError: If the deadline passes before the last month is simulated.
    """
    _check_inputs(inputs, cash_flow, horizon, paths, goal)
    factors = _monthly_factors(inputs)
    positive_cash = sum((c.value_eur for c in inputs.cash if c.value_eur > 0), Decimal(0))
    overdraft = sum((c.value_eur for c in inputs.cash if c.value_eur < 0), Decimal(0))
    state = _Paths([positive_cash] * paths, [inputs.invested_eur] * paths, [False] * paths)
    opening = inputs.total_eur - cash_flow.opening_debt
    years = [_summarise_year(0, [opening] * paths, state.short, Decimal(1))]
    run = None
    if goal is not None:
        run = _start_goal(goal, _goal_month(inputs, goal), state, years[0])
    rng = random.Random(seed)  # noqa: S311 - reproducible simulation, not security
    # Months outside and paths inside, so a shorter horizon is a prefix of a longer one.
    for number, month in enumerate(cash_flow.months[: horizon * MONTHS_PER_YEAR], start=1):
        # A thread cannot be cancelled, so the loop has to stop itself.
        if deadline is not None and time.monotonic() > deadline:
            raise TimeoutError("the projection ran out of time")
        # random() is stable across Python versions; choices() is not.
        draws = [factors[int(rng.random() * len(factors))] for _ in range(paths)]
        if run is not None and run.state is not state:
            _advance(run.state, draws, month.net_flow)
        _advance(state, draws, month.net_flow)
        if run is not None and number == run.number:
            _reach_goal(run, state, month.price_index)
        if number % MONTHS_PER_YEAR == 0:
            year = number // MONTHS_PER_YEAR
            wealth = _net_worth(state, overdraft, month.debt)
            years.append(_summarise_year(year, wealth, state.short, month.price_index))
            if run is not None:
                _add_goal_year(run, state, year, overdraft, month)
    window = inputs.common_months
    return WealthProjection(
        as_of=inputs.as_of,
        years=tuple(years),
        seed=seed,
        paths=paths,
        model_version=MODEL_VERSION,
        window_start=window[0] if window else None,
        window_end=window[-1] if window else None,
        window_months=len(window),
        goal=None if run is None else _goal_outcome(run, cash_flow),
    )
