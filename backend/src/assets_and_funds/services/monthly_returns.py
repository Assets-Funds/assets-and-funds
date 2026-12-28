"""Monthly returns in euros from daily closes and ECB rates (pure functions, no I/O)."""

from bisect import bisect_right
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from decimal import Decimal
from operator import itemgetter

from assets_and_funds.reference.prices import PricePoint

# A close or a rate older than this is missing data, not a weekend or a holiday.
MAX_OBSERVATION_GAP = timedelta(days=7)
# Listings quoted in the minor unit of a currency. The factor 100 cancels in a return.
MINOR_UNITS = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}


def normalize_currency(currency: str) -> str:
    """Give the ISO code whose exchange rate applies to a quote currency.

    Args:
        currency: Currency of a listing, maybe a minor unit such as ``GBp``.

    Returns:
        The ISO 4217 code.
    """
    return MINOR_UNITS.get(currency, currency)


def _latest(rows: Sequence[tuple[date, Decimal]], day: date) -> tuple[date, Decimal] | None:
    i = bisect_right(rows, day, key=itemgetter(0))
    if not i or day - rows[i - 1][0] > MAX_OBSERVATION_GAP:
        return None
    return rows[i - 1]


def month_end_values(
    points: Sequence[PricePoint],
    rates: Sequence[tuple[date, Decimal]],
    currency: str,
    months: Sequence[date],
) -> dict[date, Decimal | None]:
    """Value a series in EUR at each month end, to be used in ratios only.

    A minor-unit quote is not divided by 100, so its values are not amounts in EUR.

    Args:
        points: Daily closes of the series.
        rates: Units of the currency per EUR by day, oldest first; unused for EUR.
        currency: Quote currency of the series.
        months: Month-end dates, complete months only.

    Returns:
        By month end, the last close of the month at the rate of its day, or ``None`` when
        the close or the rate is missing.
    """
    closes = sorted((p.day, p.price) for p in points)
    in_euros = normalize_currency(currency) == "EUR"
    values: dict[date, Decimal | None] = {}
    for end in months:
        values[end] = None
        if (close := _latest(closes, end)) is None:
            continue
        day, price = close
        if in_euros:
            values[end] = price
        elif (rate := _latest(rates, day)) is not None:
            values[end] = price / rate[1]
    return values


def monthly_returns(values: Mapping[date, Decimal | None]) -> dict[date, Decimal | None]:
    """Compute the return of each month over the previous one.

    Args:
        values: Value by month end.

    Returns:
        By month end, the return as a fraction, or ``None`` when either value is missing.
        The first month has no previous one and is left out.
    """
    returns: dict[date, Decimal | None] = {}
    for end in sorted(values)[1:]:
        # The calendar month before, so a month absent from ``values`` is never jumped over.
        previous = values.get(end.replace(day=1) - timedelta(days=1))
        current = values[end]
        returns[end] = None if previous is None or current is None else current / previous - 1
    return returns


def common_months(series: Sequence[Mapping[date, Decimal | None]]) -> tuple[date, ...]:
    """List the months for which every series has a return.

    Args:
        series: Returns by month end, one mapping per series.

    Returns:
        The month ends, oldest first; empty without series.
    """
    if not series:
        return ()
    first, *others = series
    return tuple(
        end
        for end in sorted(first)
        if first[end] is not None and all(other.get(end) is not None for other in others)
    )
