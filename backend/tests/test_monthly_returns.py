from datetime import date
from decimal import Decimal

import pytest

from assets_and_funds.reference.prices import PricePoint
from assets_and_funds.services.history import month_ends
from assets_and_funds.services.monthly_returns import (
    common_months,
    month_end_values,
    monthly_returns,
    normalize_currency,
)

OCT, NOV, DEC = date(2026, 10, 31), date(2026, 11, 30), date(2026, 12, 31)


def points(*rows: tuple[date, str]) -> list[PricePoint]:
    return [PricePoint(day, Decimal(price)) for day, price in rows]


@pytest.mark.parametrize(
    ("quoted", "iso"),
    [("GBp", "GBP"), ("GBX", "GBP"), ("ZAc", "ZAR"), ("ILA", "ILS"), ("USD", "USD")],
)
def test_normalize_currency_maps_minor_units_to_iso(quoted: str, iso: str) -> None:
    assert normalize_currency(quoted) == iso


def test_month_end_values_flat_usd_price_moves_with_the_rate() -> None:
    closes = points((date(2026, 10, 30), "100"), (NOV, "100"))
    rates = [(date(2026, 10, 30), Decimal("1.25")), (NOV, Decimal("1.00"))]

    returns = monthly_returns(month_end_values(closes, rates, "USD", [OCT, NOV]))

    assert returns == {NOV: Decimal("0.25")}


def test_month_end_values_pence_quote_gives_the_return_of_pounds() -> None:
    closes = points((date(2026, 10, 30), "200"), (NOV, "220"))
    rates = [(date(2026, 10, 30), Decimal("0.80")), (NOV, Decimal("0.80"))]

    returns = monthly_returns(month_end_values(closes, rates, "GBp", [OCT, NOV]))

    assert returns == {NOV: Decimal("0.1")}


def test_common_months_aligns_closes_on_different_days_of_a_month() -> None:
    first = points((date(2026, 10, 28), "10"), (date(2026, 11, 30), "11"))
    second = points((date(2026, 10, 30), "5"), (date(2026, 11, 25), "6"))

    returns = [monthly_returns(month_end_values(s, [], "EUR", [OCT, NOV])) for s in (first, second)]

    assert common_months(returns) == (NOV,)
    assert [r[NOV] for r in returns] == [Decimal("0.1"), Decimal("0.2")]


def test_monthly_returns_missing_month_leaves_two_returns_unknown() -> None:
    months = [date(2026, 9, 30), OCT, NOV, DEC]
    closes = points((date(2026, 9, 30), "10"), (date(2026, 10, 20), "11"), (NOV, "12"), (DEC, "15"))

    returns = monthly_returns(month_end_values(closes, [], "EUR", months))

    assert returns == {OCT: None, NOV: None, DEC: Decimal("0.25")}
    assert common_months([returns]) == (DEC,)


def test_monthly_returns_does_not_join_across_an_absent_month() -> None:
    assert monthly_returns({OCT: Decimal(10), DEC: Decimal(12)}) == {DEC: None}


def test_month_end_values_leaves_the_current_month_out() -> None:
    closes = points((NOV, "10"), (date(2026, 12, 24), "20"))
    months = month_ends(date(2026, 11, 1), date(2026, 12, 28))

    assert month_end_values(closes, [], "EUR", months) == {NOV: Decimal(10)}


@pytest.mark.parametrize(("rate_day", "value"), [(23, Decimal(8)), (22, None)])
def test_month_end_values_rate_older_than_a_week_is_missing(
    rate_day: int, value: Decimal | None
) -> None:
    rates = [(date(2026, 11, rate_day), Decimal("1.25"))]

    values = month_end_values(points((NOV, "10")), rates, "USD", [NOV])

    assert values == {NOV: value}


def test_monthly_returns_spans_the_change_of_year() -> None:
    january = date(2027, 1, 31)

    returns = monthly_returns({DEC: Decimal(10), january: Decimal(9)})

    assert returns == {january: Decimal("-0.1")}


def test_common_months_without_series_is_empty() -> None:
    assert common_months([]) == ()
