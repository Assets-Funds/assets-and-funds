import time
from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any, get_args

import pytest

from assets_and_funds.schemas.simulation import Goal
from assets_and_funds.services.cash_flow import CashFlowMonth, CashFlowProjection
from assets_and_funds.services.monte_carlo import (
    Horizon,
    WealthProjection,
    simulate_wealth,
)
from assets_and_funds.services.movements import first_day, month_index
from assets_and_funds.services.simulation_inputs import (
    CashWeight,
    HoldingWeight,
    InputIssue,
    ReturnSeries,
    SimulationInputs,
)
from assets_and_funds.services.valuation import cents

AS_OF = datetime(2026, 12, 28, tzinfo=UTC)
PATHS = 50
WINDOW = tuple(date(2020 + i // 12, i % 12 + 1, 28) for i in range(48))
VOLATILE = [Decimal(r) for r in ("0.08", "-0.07", "0.03", "-0.01")] * 12


def _inputs(
    holdings: Mapping[str, str] | None = None,
    cash: Mapping[str, str] | None = None,
    returns: Mapping[str, Sequence[Decimal]] | None = None,
) -> SimulationInputs:
    held = {key: Decimal(value) for key, value in (holdings or {}).items()}
    balances = {key: Decimal(value) for key, value in (cash or {}).items()}
    invested = sum(held.values(), Decimal(0))
    total = invested + sum(balances.values(), Decimal(0))
    series = tuple(
        ReturnSeries(key, None, "EUR", False, dict(zip(WINDOW, values, strict=True)))
        for key, values in (returns or {}).items()
    )
    return SimulationInputs(
        as_of=AS_OF,
        total_eur=total,
        invested_eur=invested,
        cash_eur=total - invested,
        holdings=tuple(
            HoldingWeight(key, None, key, (), value, value / total, value / invested, AS_OF)
            for key, value in held.items()
        ),
        cash=tuple(CashWeight(key, value, value / total) for key, value in balances.items()),
        issues=(),
        series=series,
        common_months=WINDOW if series else (),
    )


def _cash_flow(
    flows: Sequence[str] = ("0",), months: int = 480, debts: Sequence[str] = ("0",)
) -> CashFlowProjection:
    # Flows and debts repeat their last value; the first debt is the opening one.
    projected = []
    for offset in range(1, months + 1):
        flow = Decimal(flows[min(offset, len(flows)) - 1])
        debt = Decimal(debts[min(offset, len(debts) - 1)])
        projected.append(
            CashFlowMonth(
                month=first_day(month_index(AS_OF.date()) + offset),
                income=max(flow, Decimal(0)),
                expenses=max(-flow, Decimal(0)),
                interest=Decimal(0),
                principal=Decimal(0),
                unsplit_payments=Decimal(0),
                net_flow=flow,
                real_net_flow=flow,
                debt=debt,
                real_debt=debt,
                price_index=Decimal(1) + Decimal(offset) / 1000,
            )
        )
    return CashFlowProjection(projected, Decimal(debts[0]), True, True, [])


def _volatile_inputs() -> SimulationInputs:
    return _inputs({"a": "50000"}, {"EUR": "10000"}, {"a": VOLATILE})


def _run(
    inputs: SimulationInputs,
    cash_flow: CashFlowProjection,
    horizon: Horizon = 3,
    seed: int = 7,
) -> WealthProjection:
    return simulate_wealth(inputs, cash_flow, horizon, seed=seed, paths=PATHS)


def test_simulate_wealth_same_seed_reproduces_the_result() -> None:
    inputs, cash_flow = _volatile_inputs(), _cash_flow(["500", "-900"])

    first = _run(inputs, cash_flow)
    again = _run(inputs, cash_flow)
    other = _run(inputs, cash_flow, seed=8)

    assert first == again
    assert other.years != first.years
    assert (first.seed, first.paths, first.model_version) == (7, PATHS, "1")
    assert (first.window_start, first.window_end, first.window_months) == (
        WINDOW[0],
        WINDOW[-1],
        48,
    )


CAR = Goal.model_validate(
    {"kind": "car", "amount": "1000", "target_date": date(2027, 1, 15), "price_basis": "nominal"}
)


@pytest.mark.parametrize("goal", [None, CAR], ids=["no-goal", "goal"])
def test_simulate_wealth_past_deadline_raises(goal: Goal | None) -> None:
    with pytest.raises(TimeoutError, match="the projection ran out of time"):
        simulate_wealth(
            _volatile_inputs(),
            _cash_flow(),
            1,
            paths=PATHS,
            goal=goal,
            deadline=time.monotonic() - 1,
        )


@pytest.mark.parametrize("goal", [None, CAR], ids=["no-goal", "goal"])
def test_simulate_wealth_distant_deadline_changes_nothing(goal: Goal | None) -> None:
    inputs, cash_flow = _volatile_inputs(), _cash_flow(["500", "-900"])

    bounded = simulate_wealth(
        inputs, cash_flow, 3, paths=PATHS, goal=goal, deadline=time.monotonic() + 3600
    )

    assert bounded == simulate_wealth(inputs, cash_flow, 3, paths=PATHS, goal=goal)


def test_simulate_wealth_shorter_horizons_are_prefixes_of_the_longest() -> None:
    inputs, cash_flow = _volatile_inputs(), _cash_flow(["500"])
    longest = simulate_wealth(inputs, cash_flow, 40, paths=5)

    for horizon in get_args(Horizon):
        shorter = simulate_wealth(inputs, cash_flow, horizon, paths=5)

        assert shorter.years == longest.years[: horizon + 1]
    opening = longest.years[0]
    assert {opening.p10, opening.p50, opening.p90} == {Decimal(60000)}
    assert longest.years[1].price_index == Decimal("1.012")


def test_simulate_wealth_volatile_returns_keep_the_percentile_order() -> None:
    projection = _run(_volatile_inputs(), _cash_flow(["2000", "-3000", "1000"]), horizon=10)

    assert all(y.p10 <= y.p50 <= y.p90 for y in projection.years)
    assert projection.years[-1].p10 < projection.years[-1].p90


def test_simulate_wealth_constant_return_without_flows_compounds_monthly() -> None:
    inputs = _inputs({"a": "100000"}, returns={"a": [Decimal("0.01")] * 48})

    projection = _run(inputs, _cash_flow(), horizon=10)

    assert projection.years[1].p50 == Decimal("112682.50")
    for y in projection.years:
        expected = cents(100000 * Decimal("1.01") ** (12 * y.year))
        assert (y.p10, y.p50, y.p90) == (expected, expected, expected)


def test_simulate_wealth_two_valued_returns_match_the_binomial_percentiles() -> None:
    inputs = _inputs({"a": "100000"}, returns={"a": [Decimal(0)] * 24 + [Decimal("0.01")] * 24})

    projection = simulate_wealth(inputs, _cash_flow(), 2, seed=7, paths=10_000)

    year = projection.years[2]
    # Out of 24 months, P10, P50 and P90 draw the 1% return 9, 12 and 15 times.
    expected = tuple(cents(100000 * Decimal("1.01") ** k) for k in (9, 12, 15))
    assert (year.p10, year.p50, year.p90) == expected


def test_simulate_wealth_constant_return_and_flow_matches_the_annuity() -> None:
    rate, flow = Decimal("0.01"), Decimal(300)
    inputs = _inputs({"a": "100000"}, returns={"a": [rate] * 48})

    projection = _run(inputs, _cash_flow(["300"]), horizon=1)

    growth = (1 + rate) ** 12
    assert projection.years[1].p50 == cents(100000 * growth + flow * (growth - 1) / rate)


def test_simulate_wealth_opposite_assets_in_equal_weights_do_not_disperse() -> None:
    inputs = _inputs(
        {"a": "5000", "b": "5000"}, returns={"a": VOLATILE, "b": [-r for r in VOLATILE]}
    )

    projection = _run(inputs, _cash_flow())

    assert all({y.p10, y.p90} == {Decimal(10000)} for y in projection.years)


def test_simulate_wealth_only_positive_foreign_cash_follows_its_series() -> None:
    inputs = _inputs(
        cash={"EUR": "1000", "USD": "1000", "CHF": "-500"},
        returns={
            "cash:USD": [Decimal("0.01")] * 48,
            "cash:CHF": [Decimal("0.10")] * 48,
        },
    )

    projection = _run(inputs, _cash_flow(), horizon=1)

    # Half of the positive cash is USD; the overdraft stays at -500.
    assert projection.years[1].p50 == cents(2000 * Decimal("1.005") ** 12 - 500)


def test_simulate_wealth_repaying_principal_leaves_net_worth_unchanged() -> None:
    debts = [str(1200 - 100 * month) for month in range(13)]

    projection = _run(
        _inputs(cash={"EUR": "10000"}), _cash_flow(["-100"] * 12 + ["0"], debts=debts), horizon=2
    )

    assert [y.p50 for y in projection.years] == [8800, 8800, 8800]


def test_simulate_wealth_deficit_above_wealth_is_reported_not_subtracted() -> None:
    inputs = _inputs({"a": "1000"}, {"EUR": "1000"}, {"a": VOLATILE})

    projection = _run(inputs, _cash_flow(["-5000"]), horizon=2)

    assert [y.shortfall_share for y in projection.years] == [0, 1, 1]
    assert {projection.years[-1].p10, projection.years[-1].p90} == {Decimal(0)}


def test_simulate_wealth_past_shortfall_stays_reported_after_it_ends() -> None:
    projection = _run(_inputs(cash={"EUR": "2000"}), _cash_flow(["-5000", "0"]), horizon=2)

    assert [y.shortfall_share for y in projection.years] == [0, 1, 1]


def test_simulate_wealth_euro_cash_only_runs_without_a_window() -> None:
    projection = _run(_inputs(cash={"EUR": "1000"}), _cash_flow(["100"]), horizon=1)

    assert projection.years[1].p50 == 2200
    assert (projection.window_start, projection.window_end, projection.window_months) == (
        None,
        None,
        0,
    )


@pytest.mark.parametrize(
    ("changes", "match"),
    [
        (
            {"inputs": replace(_volatile_inputs(), issues=(InputIssue("missing-fx", True, "x"),))},
            "the inputs are not ready for a projection",
        ),
        (
            {"inputs": replace(_volatile_inputs(), series=(), common_months=())},
            "the inputs are not ready for a projection",
        ),
        ({"horizon": 4}, "unsupported horizon"),
        ({"paths": 1}, "at least two paths are needed"),
        ({"cash_flow": _cash_flow(months=11)}, "the cash flow is shorter than the horizon"),
        (
            {"inputs": replace(_volatile_inputs(), as_of=datetime(2026, 11, 30, tzinfo=UTC))},
            "the cash flow does not start the month after the inputs",
        ),
    ],
    ids=["blocked", "no-series", "horizon", "paths", "short-flow", "wrong-start"],
)
def test_simulate_wealth_invalid_arguments_are_rejected(
    changes: dict[str, Any], match: str
) -> None:
    arguments: dict[str, Any] = {
        "inputs": _volatile_inputs(),
        "cash_flow": _cash_flow(months=12),
        "horizon": 1,
        "paths": PATHS,
    }

    with pytest.raises(ValueError, match=match):
        simulate_wealth(**{**arguments, **changes})
