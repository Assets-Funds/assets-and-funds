"""Monte Carlo projection of net worth: history resampled month by month over the cash flow."""

import random
import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, get_args

from assets_and_funds.services.cash_flow import MONTHS_PER_YEAR, CashFlowProjection, settle_flow
from assets_and_funds.services.movements import first_day, month_index
from assets_and_funds.services.simulation_inputs import SimulationInputs
from assets_and_funds.services.valuation import cents

Horizon = Literal[1, 2, 3, 5, 10, 15, 20, 25, 30, 40]

MODEL_VERSION = "1"  # bump on any change that alters results
DEFAULT_SEED = 0
DEFAULT_PATHS = 10_000  # measured with scripts/measure_monte_carlo.py


@dataclass(frozen=True)
class WealthYear:
    """Net worth at the end of one projected year, over all paths, in nominal EUR."""

    year: int  # 0 is the opening
    p10: Decimal
    p50: Decimal
    p90: Decimal
    shortfall_share: Decimal  # fraction of paths with any uncovered deficit so far, 0 to 1
    price_index: Decimal  # divide by it for money of the start date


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


@dataclass
class _Paths:
    """Balances of every simulated path and whether it has had an uncovered deficit."""

    cash: list[Decimal]
    invested: list[Decimal]
    short: list[bool]


def _check_inputs(
    inputs: SimulationInputs, cash_flow: CashFlowProjection, horizon: int, paths: int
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


def simulate_wealth(
    inputs: SimulationInputs,
    cash_flow: CashFlowProjection,
    horizon: Horizon,
    seed: int = DEFAULT_SEED,
    paths: int = DEFAULT_PATHS,
) -> WealthProjection:
    """Project the distribution of net worth by resampling historical months.

    Each path draws one month of the common window per projected month, so all assets and
    currencies move together. Returns apply to the opening balances and the net flow is settled
    at the end of the month. Investments keep today's weights. An uncovered deficit is not
    subtracted: its share of paths is reported.

    This is CPU-bound: asynchronous callers run it with ``asyncio.to_thread``.

    Args:
        inputs: Starting portfolio with its return series.
        cash_flow: Monthly cash flow and debt from the month after ``inputs.as_of``; months
            beyond the horizon are ignored.
        horizon: Years to project.
        seed: Seed of the draws; the same data and seed give the same result.
        paths: Number of simulated paths.

    Returns:
        The percentiles of each year, the opening being year 0.

    Raises:
        ValueError: If the inputs are not ready, the horizon is not supported, there are fewer
            than two paths, or the cash flow is short or starts in the wrong month.
    """
    _check_inputs(inputs, cash_flow, horizon, paths)
    factors = _monthly_factors(inputs)
    positive_cash = sum((c.value_eur for c in inputs.cash if c.value_eur > 0), Decimal(0))
    overdraft = sum((c.value_eur for c in inputs.cash if c.value_eur < 0), Decimal(0))
    state = _Paths([positive_cash] * paths, [inputs.invested_eur] * paths, [False] * paths)
    opening = inputs.total_eur - cash_flow.opening_debt
    years = [_summarise_year(0, [opening] * paths, state.short, Decimal(1))]
    rng = random.Random(seed)  # noqa: S311 - reproducible simulation, not security
    # Months outside and paths inside, so a shorter horizon is a prefix of a longer one.
    for number, month in enumerate(cash_flow.months[: horizon * MONTHS_PER_YEAR], start=1):
        # random() is stable across Python versions; choices() is not.
        draws = [factors[int(rng.random() * len(factors))] for _ in range(paths)]
        _advance(state, draws, month.net_flow)
        if number % MONTHS_PER_YEAR == 0:
            wealth = [
                c + overdraft + i - month.debt
                for c, i in zip(state.cash, state.invested, strict=True)
            ]
            years.append(
                _summarise_year(number // MONTHS_PER_YEAR, wealth, state.short, month.price_index)
            )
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
    )
