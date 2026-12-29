"""Measure the convergence and runtime of the Monte Carlo projection at 40 years.

Synthetic data only: no database, no network, no arguments. Takes several minutes::

    uv run python scripts/measure_monte_carlo.py
"""

import statistics
import time
from datetime import UTC, date, datetime
from decimal import Decimal

from assets_and_funds.schemas.simulation import Horizon
from assets_and_funds.services.cash_flow import CashFlowMonth, CashFlowProjection
from assets_and_funds.services.monte_carlo import simulate_wealth
from assets_and_funds.services.movements import first_day, month_index
from assets_and_funds.services.simulation_inputs import (
    HoldingWeight,
    ReturnSeries,
    SimulationInputs,
)

AS_OF = datetime(2026, 1, 31, tzinfo=UTC)
HORIZON: Horizon = 40
HISTORY_MONTHS = 240
MONTHLY_RETURN = statistics.NormalDist(mu=0.005, sigma=0.045)
INVESTED = Decimal(100_000)
PATH_COUNTS = (1_000, 2_000, 5_000, 10_000)
SEEDS = range(20)


def build_inputs() -> SimulationInputs:
    # Evenly spaced quantiles of the normal: the same history on every run and Python version.
    window = tuple(date(2000 + i // 12, i % 12 + 1, 28) for i in range(HISTORY_MONTHS))
    returns = {
        month: Decimal(f"{MONTHLY_RETURN.inv_cdf((i + 0.5) / HISTORY_MONTHS):.6f}")
        for i, month in enumerate(window)
    }
    holding = HoldingWeight("a", None, "a", (), INVESTED, Decimal(1), Decimal(1), AS_OF)
    return SimulationInputs(
        as_of=AS_OF,
        total_eur=INVESTED,
        invested_eur=INVESTED,
        cash_eur=Decimal(0),
        holdings=(holding,),
        cash=(),
        issues=(),
        series=(ReturnSeries("a", None, "EUR", False, returns),),
        common_months=window,
    )


def build_cash_flow() -> CashFlowProjection:
    zero = Decimal(0)
    months = [
        CashFlowMonth(
            month=first_day(month_index(AS_OF.date()) + offset),
            income=zero,
            expenses=zero,
            interest=zero,
            principal=zero,
            unsplit_payments=zero,
            net_flow=zero,
            real_net_flow=zero,
            debt=zero,
            real_debt=zero,
            price_index=Decimal(1),
        )
        for offset in range(1, HORIZON * 12 + 1)
    ]
    return CashFlowProjection(months, zero, True, True, [])


def main() -> None:
    inputs, cash_flow = build_inputs(), build_cash_flow()
    print("paths  sd P10  sd P50  sd P90  median runtime", flush=True)
    for paths in PATH_COUNTS:
        finals, runtimes = [], []
        for seed in SEEDS:
            started = time.perf_counter()
            projection = simulate_wealth(inputs, cash_flow, HORIZON, seed=seed, paths=paths)
            runtimes.append(time.perf_counter() - started)
            final = projection.years[-1]
            finals.append((final.p10, final.p50, final.p90))
        deviations = [
            statistics.stdev(values) / statistics.mean(values)
            for values in zip(*finals, strict=True)
        ]
        cells = "  ".join(f"{float(d):6.2%}" for d in deviations)
        print(f"{paths:>5}  {cells}  {statistics.median(runtimes):10.2f} s", flush=True)


if __name__ == "__main__":
    main()
