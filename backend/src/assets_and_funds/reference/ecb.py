"""ECB euro reference rates (free, published each working day around 16:00 CET)."""

import csv
import io
from collections.abc import Mapping
from datetime import date
from decimal import Decimal

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import ParseError, RateNotFoundError

BASE_URL = "https://data-api.ecb.europa.eu"
DAILY = "/service/data/EXR/D..EUR.SP00.A"
LIMITS = {DAILY: 1.0}


def parse_rates(text: str) -> list[tuple[date, str, Decimal]]:
    """Parse the SDMX CSV into ``(day, currency, units per EUR)``.

    Raises:
        ParseError: If an expected column is missing or a value is not a number.
    """
    try:
        return [
            (date.fromisoformat(r["TIME_PERIOD"]), r["CURRENCY"], Decimal(r["OBS_VALUE"]))
            for r in csv.DictReader(io.StringIO(text))
            if r["OBS_VALUE"]
        ]
    except KeyError, ValueError, ArithmeticError:
        raise ParseError("ECB rates changed format") from None


async def fetch_rates(api: ReadOnlyClient, since: date) -> list[tuple[date, str, Decimal]]:
    """Download every daily rate from ``since`` on."""
    text = await api.get_text(DAILY, startPeriod=since.isoformat(), format="csvdata")
    return parse_rates(text)


def to_eur(amount: Decimal, currency: str, rates: Mapping[str, Decimal]) -> Decimal:
    """Convert ``amount`` to EUR with ``rates`` (units of currency per EUR).

    Raises:
        RateNotFoundError: If the currency has no rate.
    """
    if currency == "EUR":
        return amount
    if currency not in rates:
        raise RateNotFoundError(currency)
    return amount / rates[currency]
