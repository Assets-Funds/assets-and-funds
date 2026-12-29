"""ECB euro reference rates (free, published each working day around 16:00 CET)."""

import csv
import io
import re
from collections.abc import Iterable, Mapping, Sequence
from datetime import date
from decimal import Decimal
from functools import partial

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import AafError, ParseError, RateNotFoundError
from assets_and_funds.reference import downloads
from assets_and_funds.telemetry import get_logger

BASE_URL = "https://data-api.ecb.europa.eu"
DAILY = "/service/data/EXR/D..EUR.SP00.A"
LIMITS = {DAILY: 1.0}
# Twenty years of one series take about ten seconds. A hung answer must fail well inside the time of
# a simulation, so it is not retried either.
HISTORY_TIMEOUT = 15.0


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


def history_path(currency: str) -> str:
    """Give the path of the daily rate series of ``currency``.

    Raises:
        RateNotFoundError: If ``currency`` is not an ISO 4217 code.
    """
    # The code becomes part of the URL, so nothing but three capital letters gets through.
    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise RateNotFoundError(currency)
    return f"/service/data/EXR/D.{currency}.EUR.SP00.A"


def history_client(currencies: Iterable[str]) -> ReadOnlyClient:
    """Build a client that may read the rate history of ``currencies`` only."""
    allowed = {history_path(c): 1.0 for c in currencies}
    return ReadOnlyClient(
        BASE_URL,
        allowed,
        timeout=HISTORY_TIMEOUT,
        before_request=downloads.shared.wait_for_slot,
        retry_timeouts=False,
    )


async def fetch_rate_history(
    api: ReadOnlyClient, currency: str, since: date
) -> list[tuple[date, Decimal]]:
    """Download the daily units of ``currency`` per EUR from ``since`` on, oldest first.

    Raises:
        RateNotFoundError: If ``currency`` is not an ISO 4217 code.
        ParseError: If the answer changed format or a rate is not positive.
    """
    text = await api.get_text(
        history_path(currency), startPeriod=since.isoformat(), format="csvdata"
    )
    # NaN is how the series marks a day without an observation.
    rows = sorted((d, r) for d, c, r in parse_rates(text) if c == currency and not r.is_nan())
    if any(rate <= 0 for _, rate in rows):
        raise ParseError("ECB rates changed format")
    return rows


async def _download_history(currency: str, since: date) -> list[tuple[date, Decimal]]:
    api = history_client([currency])
    try:
        return await fetch_rate_history(api, currency, since)
    finally:
        await api.aclose()


async def load_rate_histories(
    currencies: Sequence[str], since: date
) -> dict[str, list[tuple[date, Decimal]]]:
    """Fetch the history of every currency; one that fails or has no rate is left out.

    Each one is cached and the requests are limited, as ``downloads`` says.
    """
    found: dict[str, list[tuple[date, Decimal]]] = {}
    for currency in currencies:
        try:
            rows = await downloads.shared.cached(
                ("rate-history", currency, since), partial(_download_history, currency, since)
            )
        except AafError as exc:
            get_logger().warning(f"Rate history not read: {type(exc).__name__}")
            continue
        if rows:
            found[currency] = rows
    return found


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
