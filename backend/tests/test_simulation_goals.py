from datetime import date
from decimal import Decimal

import pytest
from pydantic import ValidationError

from assets_and_funds.schemas.simulation import Goal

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
