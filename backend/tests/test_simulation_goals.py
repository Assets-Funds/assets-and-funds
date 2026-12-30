import math
import random
import statistics
import time
from datetime import date
from decimal import Decimal
from typing import get_args

import pytest
from pydantic import ValidationError

from assets_and_funds.schemas.simulation import Goal, Horizon
from assets_and_funds.services.cash_flow import CashFlowProjection
from assets_and_funds.services.monte_carlo import (
    DEFAULT_PATHS,
    MODEL_VERSION,
    WealthProjection,
    WealthYear,
    simulate_wealth,
)
from assets_and_funds.services.simulation import SIMULATION_TIMEOUT_SECONDS
from assets_and_funds.services.simulation_inputs import SimulationInputs
from assets_and_funds.services.valuation import cents
from tests.test_monte_carlo import PATHS, VOLATILE, _cash_flow, _inputs, _volatile_inputs

CENT = Decimal("0.01")
BASE = {"amount": "20000.00", "target_date": "2030-06-15", "price_basis": "today"}


@pytest.mark.parametrize(
    "fields",
    [
        {"kind": "car"},
        {"kind": "home", "home_payment": "deposit"},
        {"kind": "home", "home_payment": "full"},
        {"kind": "savings"},
        {"kind": "other", "name": "  Sailing course "},
    ],
)
def test_goal_valid_kind_is_accepted(fields: dict[str, str]) -> None:
    goal = Goal.model_validate(BASE | fields)

    assert goal.amount == Decimal("20000.00")
    assert goal.currency == "EUR"
    assert goal.target_date == date(2030, 6, 15)
    assert goal.name == ("Sailing course" if "name" in fields else None)


@pytest.mark.parametrize(
    "fields",
    [
        {"kind": "home"},
        {"kind": "car", "home_payment": "full"},
        {"kind": "other"},
        {"kind": "savings", "name": "Rainy day"},
        {"kind": "other", "name": "   "},
        {"kind": "other", "name": "a" * 101},
        {"kind": "other", "name": "a\x00b"},
    ],
    ids=[
        "home without payment",
        "payment outside home",
        "other without name",
        "name outside other",
        "blank name",
        "long name",
        "nul in name",
    ],
)
def test_goal_wrong_conditional_field_is_rejected(fields: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        Goal.model_validate(BASE | fields)


@pytest.mark.parametrize(
    "fields",
    [
        {"amount": "0"},
        {"amount": "-1"},
        {"amount": "10.001"},
        {"currency": "USD"},
        {"price_basis": None},
        {"monthly_payment": "300"},
    ],
)
def test_goal_invalid_value_is_rejected(fields: dict[str, str | None]) -> None:
    with pytest.raises(ValidationError):
        Goal.model_validate(BASE | {"kind": "car"} | fields)


def test_goal_missing_price_basis_is_rejected() -> None:
    fields = {key: value for key, value in BASE.items() if key != "price_basis"}

    with pytest.raises(ValidationError):
        Goal.model_validate(fields | {"kind": "car"})


KINDS = [
    ("car", None),
    ("home", "deposit"),
    ("home", "full"),
    ("savings", None),
    ("other", None),
]


def _goal(
    kind: str = "car",
    amount: str = "1000",
    target: date = date(2027, 1, 15),
    basis: str = "nominal",
    payment: str = "full",
) -> Goal:
    extra = {"home": {"home_payment": payment}, "other": {"name": "Trip"}}.get(kind, {})
    fields = {"kind": kind, "amount": amount, "target_date": target, "price_basis": basis}
    return Goal.model_validate(fields | extra)


def _project(
    goal: Goal | None,
    inputs: SimulationInputs | None = None,
    cash_flow: CashFlowProjection | None = None,
    horizon: Horizon = 2,
) -> WealthProjection:
    inputs = inputs or _inputs(cash={"EUR": "1000"})
    cash_flow = cash_flow or _cash_flow()
    return simulate_wealth(inputs, cash_flow, horizon, seed=7, paths=PATHS, goal=goal)


def _medians(years: tuple[WealthYear, ...]) -> list[Decimal]:
    return [year.p50 for year in years]


@pytest.mark.parametrize(("kind", "payment"), KINDS)
def test_simulate_wealth_goal_equal_to_available_succeeds(kind: str, payment: str | None) -> None:
    outcome = _project(_goal(kind, payment=payment or "full")).goal

    assert outcome is not None
    assert (outcome.month, outcome.price) == (date(2027, 1, 1), Decimal(1000))
    assert outcome.success_share == 1
    assert outcome.median_shortfall is None


@pytest.mark.parametrize(("kind", "payment"), KINDS)
def test_simulate_wealth_goal_one_cent_above_available_fails_uncharged(
    kind: str, payment: str | None
) -> None:
    projection = _project(_goal(kind, "1000.01", payment=payment or "full"))

    outcome = projection.goal
    assert outcome is not None
    assert outcome.success_share == 0
    assert outcome.median_shortfall == Decimal("0.01")
    assert outcome.available == outcome.baseline_available
    assert outcome.wealth == projection.years


def test_simulate_wealth_goal_partial_success_matches_an_independent_count() -> None:
    inputs = _inputs({"a": "100000"}, returns={"a": [Decimal(0)] * 24 + [Decimal("0.01")] * 24})
    goal = _goal("home", "106000", date(2027, 12, 1))

    projection = _project(goal, inputs, horizon=1)

    rng = random.Random(7)  # noqa: S311 - replays the draws of the simulation
    months = [[rng.random() * 48 >= 24 for _ in range(PATHS)] for _ in range(12)]
    values = [100000 * Decimal("1.01") ** sum(path) for path in zip(*months, strict=True)]
    shortfalls = [106000 - value.quantize(CENT) for value in values if value < 106000]
    median = statistics.median(shortfalls).quantize(CENT)
    outcome = projection.goal
    assert outcome is not None
    assert 0 < outcome.success_share < 1
    assert outcome.success_share == Decimal(PATHS - len(shortfalls)) / PATHS
    assert median != min(shortfalls)
    assert outcome.median_shortfall == median
    # Only the buyers hold a home, and for them it replaces exactly what they paid.
    assert outcome.wealth == projection.years


def test_simulate_wealth_paths_after_a_purchase_keep_the_baseline_draws() -> None:
    goal = _goal(amount="60000", target=date(2027, 6, 15))

    outcome = _project(goal, _volatile_inputs()).goal

    rng = random.Random(7)  # noqa: S311 - replays the draws of the simulation
    balances = [(Decimal(10000), Decimal(50000))] * PATHS  # cash, investments
    yearly = []
    for month in range(1, 25):
        returns = [VOLATILE[int(rng.random() * 48)] for _ in range(PATHS)]
        balances = [(c, i * (1 + r)) for (c, i), r in zip(balances, returns, strict=True)]
        if month == 6:  # the price exceeds the cash, so buyers sell investments for the rest
            balances = [
                (Decimal(0), c + i - 60000) if (c + i).quantize(CENT) >= 60000 else (c, i)
                for c, i in balances
            ]
        if month % 12 == 0:
            deciles = statistics.quantiles([c + i for c, i in balances], n=10, method="inclusive")
            yearly.append([deciles[n].quantize(CENT) for n in (0, 4, 8)])
    assert outcome is not None
    assert 0 < outcome.success_share < 1
    # No overdraft, debt or acquired value: net worth and available money are the same.
    for years in (outcome.available, outcome.wealth):
        assert [[year.p10, year.p50, year.p90] for year in years[1:]] == yearly


@pytest.mark.parametrize(("basis", "price"), [("today", "1012.00"), ("nominal", "1000.00")])
def test_simulate_wealth_goal_price_follows_its_basis(basis: str, price: str) -> None:
    outcome = _project(_goal(target=date(2027, 12, 31), basis=basis)).goal

    assert outcome is not None
    assert str(outcome.price) == price


def test_simulate_wealth_savings_goal_met_withdraws_nothing() -> None:
    projection = _project(_goal("savings"), _volatile_inputs(), _cash_flow(["500"]))

    outcome = projection.goal
    assert outcome is not None
    assert outcome.success_share == 1
    assert outcome.available == outcome.baseline_available
    assert outcome.wealth == projection.years


def test_simulate_wealth_car_bought_is_charged_once() -> None:
    outcome = _project(_goal(), _inputs(cash={"EUR": "5000"}), horizon=3).goal

    assert outcome is not None
    assert _medians(outcome.baseline_available) == [5000, 5000, 5000, 5000]
    assert _medians(outcome.available) == [5000, 4000, 4000, 4000]


@pytest.mark.parametrize(
    ("kind", "payment", "net_worth"),
    [("home", "deposit", 5000), ("home", "full", 5000), ("car", "full", 4000)],
)
def test_simulate_wealth_purchase_lowers_available_and_keeps_only_a_home(
    kind: str, payment: str, net_worth: int
) -> None:
    outcome = _project(_goal(kind, payment=payment), _inputs(cash={"EUR": "5000"})).goal

    assert outcome is not None
    assert _medians(outcome.available) == [5000, 4000, 4000]
    assert _medians(outcome.wealth) == [5000, net_worth, net_worth]


def test_simulate_wealth_goal_counts_the_flow_of_its_month() -> None:
    outcome = _project(_goal(), _inputs(cash={"EUR": "900"}), _cash_flow(["100", "0"])).goal

    assert outcome is not None
    assert outcome.success_share == 1


def test_simulate_wealth_deficit_after_a_purchase_is_a_goal_shortfall_only() -> None:
    cash_flow = _cash_flow(["-100"] * 6 + ["0"])

    projection = _project(_goal(amount="900"), cash_flow=cash_flow, horizon=1)

    outcome = projection.goal
    assert outcome is not None
    assert outcome.success_share == 1
    assert outcome.available[1].shortfall_share == 1
    assert outcome.baseline_available[1].shortfall_share == 0
    assert projection.years[1].shortfall_share == 0


def test_simulate_wealth_debt_does_not_reduce_what_a_goal_can_use() -> None:
    outcome = _project(_goal("savings"), cash_flow=_cash_flow(debts=["300"])).goal

    assert outcome is not None
    assert outcome.success_share == 1
    assert _medians(outcome.available) == [1000, 1000, 1000]
    assert _medians(outcome.wealth) == [700, 700, 700]


def test_simulate_wealth_overdraft_reduces_net_worth_but_not_what_a_goal_can_use() -> None:
    inputs = _inputs(cash={"EUR": "1000", "CHF": "-500"}, returns={"cash:CHF": [Decimal(0)] * 48})

    outcome = _project(_goal(), inputs).goal

    assert outcome is not None
    assert outcome.success_share == 1
    assert _medians(outcome.available) == [1000, 0, 0]
    assert _medians(outcome.wealth) == [500, -500, -500]


def test_simulate_wealth_purchase_keeps_an_earlier_deficit() -> None:
    cash_flow = _cash_flow(["-5000", "2000", "0"])

    outcome = _project(_goal(target=date(2027, 2, 15)), cash_flow=cash_flow).goal

    assert outcome is not None
    assert outcome.success_share == 1
    assert _medians(outcome.available) == [1000, 1000, 1000]
    assert [year.shortfall_share for year in outcome.available] == [0, 1, 1]


@pytest.mark.parametrize("target", [date(2027, 12, 1), date(2027, 12, 31)])
def test_simulate_wealth_goal_in_the_last_month_is_accepted(target: date) -> None:
    outcome = _project(_goal(target=target), horizon=1).goal

    assert outcome is not None
    assert outcome.month == date(2027, 12, 1)


@pytest.mark.parametrize("target", [date(2028, 1, 1), date(2026, 12, 31), date(2026, 11, 30)])
def test_simulate_wealth_goal_outside_the_projection_is_rejected(target: date) -> None:
    with pytest.raises(ValueError, match="the goal date is outside the projection"):
        _project(_goal(target=target), horizon=1)


def test_simulate_wealth_goals_leave_the_baseline_and_inputs_unchanged() -> None:
    inputs, cash_flow = _volatile_inputs(), _cash_flow(["500", "-900"])
    baseline = _project(None, inputs, cash_flow)

    for kind, payment in KINDS:
        goal = _goal(kind, "30000", date(2027, 6, 1), payment=payment or "full")
        projection = _project(goal, inputs, cash_flow)

        assert projection.years == baseline.years
    assert baseline.goal is None
    assert inputs == _volatile_inputs()
    assert cash_flow == _cash_flow(["500", "-900"])
    assert MODEL_VERSION == "1"


@pytest.mark.parametrize(("kind", "payment"), KINDS)
@pytest.mark.parametrize("horizon", get_args(Horizon))
def test_simulate_wealth_every_horizon_and_goal_is_consistent(
    horizon: Horizon, kind: str, payment: str | None
) -> None:
    inputs, cash_flow = _volatile_inputs(), _cash_flow(["500", "-900", "700"])
    last_month = date(2026 + horizon, 12, 15)
    goal = _goal(kind, "60000", last_month, "today", payment or "full")

    projection = _project(goal, inputs, cash_flow, horizon)

    outcome = projection.goal
    assert outcome is not None
    series = (projection.years, outcome.baseline_available, outcome.available, outcome.wealth)
    for years in series:
        assert [year.year for year in years] == list(range(horizon + 1))
        assert all(year.p10 <= year.p50 <= year.p90 for year in years)
    assert 0 <= outcome.success_share <= 1
    baseline = _project(None, inputs, cash_flow, horizon).years
    assert projection.years == baseline
    # Without debt or overdraft, the money available is the net worth.
    assert outcome.baseline_available == baseline


def test_simulate_wealth_goal_success_share_matches_the_binomial_tail() -> None:
    inputs = _inputs({"a": "100000"}, returns={"a": [Decimal(0)] * 24 + [Decimal("0.01")] * 24})
    needed = 8  # months out of 12 that must draw the 1% return
    price = cents(100000 * Decimal("1.01") ** needed)
    goal = _goal("savings", str(price), date(2027, 12, 1))
    paths = 10_000

    outcome = simulate_wealth(inputs, _cash_flow(), 1, seed=7, paths=paths, goal=goal).goal

    probability = sum(math.comb(12, k) for k in range(needed, 13)) / 2**12
    standard_error = math.sqrt(probability * (1 - probability) / paths)
    assert outcome is not None
    assert abs(float(outcome.success_share) - probability) <= 4 * standard_error


def test_simulate_wealth_longest_worst_case_ends_within_the_product_limit() -> None:
    # A car bought in the first month makes every later month advance two sets of paths.
    deadline = time.monotonic() + SIMULATION_TIMEOUT_SECONDS

    outcome = simulate_wealth(
        _volatile_inputs(),
        _cash_flow(),
        40,
        paths=DEFAULT_PATHS,
        goal=_goal(),
        deadline=deadline,
    ).goal

    assert time.monotonic() < deadline
    assert outcome is not None
    assert outcome.success_share == 1
