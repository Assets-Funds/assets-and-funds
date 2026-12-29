"""Daily prices from Yahoo Finance (free and unofficial: it may change or refuse without notice)."""

from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from functools import partial
from zoneinfo import ZoneInfo

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import AafError, ParseError
from assets_and_funds.reference import downloads
from assets_and_funds.telemetry import get_logger

BASE_URL = "https://query1.finance.yahoo.com"
SEARCH = "/v1/finance/search"
CHART = "/v8/finance/chart/"
HEADERS = {"User-Agent": "Mozilla/5.0"}  # Yahoo answers 429 to clients without one


@dataclass(frozen=True)
class Quote:
    """The last close of a symbol, in the currency of its listing."""

    symbol: str
    currency: str
    day: date
    price: Decimal


@dataclass(frozen=True)
class SeriesPoint:
    """One close of a price series."""

    at: datetime
    close: Decimal


@dataclass(frozen=True)
class PricePoint:
    """The adjusted close of one trading day of the exchange."""

    day: date
    price: Decimal


# Range name → (Yahoo ``range``, Yahoo ``interval``): fine bars for short spans, coarse for long.
SERIES_RANGES: dict[str, tuple[str, str]] = {
    "1d": ("1d", "5m"),
    "1w": ("5d", "30m"),
    "1m": ("1mo", "1d"),
    "3m": ("3mo", "1d"),
    "6m": ("6mo", "1d"),
    "1y": ("1y", "1d"),
    "max": ("max", "1wk"),
}


@dataclass(frozen=True)
class Candidate:
    """A listing the search found for an ISIN."""

    symbol: str
    exchange: str
    name: str


def client(
    symbols: Iterable[str] = (), before_request: Callable[[], Awaitable[None]] | None = None
) -> ReadOnlyClient:
    """Build a client that may read the search and the chart of ``symbols`` only."""
    allowed = {SEARCH: 1.0, **{CHART + s: 0.5 for s in symbols}}
    return ReadOnlyClient(BASE_URL, allowed, headers=HEADERS, before_request=before_request)


def history_client(symbols: Iterable[str]) -> ReadOnlyClient:
    """Build the client of the history downloads, held to their shared request limit."""
    return client(symbols, downloads.shared.wait_for_slot)


def parse_quote(symbol: str, data: dict[str, object]) -> Quote:
    """Take the last non-empty close from a chart answer.

    Raises:
        ParseError: If the answer has no close or a different shape.
    """
    try:
        result = data["chart"]["result"][0]  # type: ignore[index]
        pairs = [
            (t, c)
            for t, c in zip(
                result["timestamp"], result["indicators"]["quote"][0]["close"], strict=True
            )
            if c is not None
        ]
        stamp, close = pairs[-1]
        # shortcut: the UTC date, which is the market's day except for Asian opens; upgrade then.
        return Quote(
            symbol,
            result["meta"]["currency"],
            datetime.fromtimestamp(stamp, UTC).date(),
            Decimal(str(close)).quantize(Decimal("0.0001")),
        )
    except KeyError, IndexError, TypeError, ValueError, ArithmeticError:
        raise ParseError(f"no price for {symbol}") from None


async def fetch_quote(api: ReadOnlyClient, symbol: str) -> Quote:
    """Read the last close of ``symbol``."""
    return parse_quote(symbol, await api.get(CHART + symbol, range="5d", interval="1d"))


def parse_series(symbol: str, data: dict[str, object]) -> tuple[str, list[SeriesPoint]]:
    """Take the currency and every non-empty close from a chart answer, oldest first.

    Raises:
        ParseError: If the answer has no close or a different shape.
    """
    try:
        result = data["chart"]["result"][0]  # type: ignore[index]
        points = [
            SeriesPoint(datetime.fromtimestamp(t, UTC), Decimal(str(c)).quantize(Decimal("0.0001")))
            for t, c in zip(
                result["timestamp"], result["indicators"]["quote"][0]["close"], strict=True
            )
            if c is not None
        ]
        currency = result["meta"]["currency"]
    except KeyError, IndexError, TypeError, ValueError, ArithmeticError:
        raise ParseError(f"no series for {symbol}") from None
    if not points:
        raise ParseError(f"no series for {symbol}")
    return currency, points


async def fetch_series(
    api: ReadOnlyClient, symbol: str, span: str
) -> tuple[str, list[SeriesPoint]]:
    """Read the closes of ``symbol`` over ``span``, one of ``SERIES_RANGES``."""
    yahoo_range, interval = SERIES_RANGES[span]
    return parse_series(symbol, await api.get(CHART + symbol, range=yahoo_range, interval=interval))


def parse_history(symbol: str, data: dict[str, object]) -> tuple[str, list[PricePoint]]:
    """Take the currency and every daily adjusted close from a chart answer, oldest first.

    The adjusted close already accounts for splits and gross distributions. Days without a
    value are skipped.

    Raises:
        ParseError: If the bars are not daily, a price is not positive, there is none, the
            currency is missing or the answer has a different shape.
    """
    try:
        result = data["chart"]["result"][0]  # type: ignore[index]
        meta = result["meta"]
        if meta["dataGranularity"] != "1d":
            raise ParseError(f"history of {symbol} is not daily")
        zone = ZoneInfo(meta["exchangeTimezoneName"])
        points = [
            PricePoint(datetime.fromtimestamp(t, zone).date(), Decimal(str(c)))
            for t, c in zip(
                result["timestamp"], result["indicators"]["adjclose"][0]["adjclose"], strict=True
            )
            if c is not None
        ]
        currency = meta["currency"]
    except KeyError, IndexError, TypeError, ValueError, ArithmeticError:
        raise ParseError(f"no history for {symbol}") from None
    if not isinstance(currency, str) or not currency:
        raise ParseError(f"no history for {symbol}")
    if not points or any(not p.price.is_finite() or p.price <= 0 for p in points):
        raise ParseError(f"no history for {symbol}")
    return currency, points


async def fetch_history(
    api: ReadOnlyClient, symbol: str, since: date, until: date
) -> tuple[str, list[PricePoint]]:
    """Read the daily adjusted closes of ``symbol`` from ``since`` to ``until``.

    Explicit periods, because with ``range=max`` Yahoo may answer coarser bars than asked.
    """
    start, end = (
        str(int(datetime.combine(day, time(), UTC).timestamp()))
        for day in (since, until + timedelta(days=1))  # period2 is exclusive
    )
    data = await api.get(CHART + symbol, period1=start, period2=end, interval="1d")
    return parse_history(symbol, data)


async def load_histories(
    symbols: Sequence[str], since: date, until: date
) -> dict[str, tuple[str, list[PricePoint]]]:
    """Fetch the daily history of every symbol; one that fails is left out.

    Each one is cached and the requests are limited, as ``downloads`` says.
    """
    api = history_client(symbols)
    found: dict[str, tuple[str, list[PricePoint]]] = {}
    try:
        for symbol in symbols:
            try:
                found[symbol] = await downloads.shared.cached(
                    ("price-history", symbol, since, until),
                    partial(fetch_history, api, symbol, since, until),
                )
            except (AafError, ValueError) as exc:  # ValueError: a body that is not JSON
                get_logger().warning(f"Price history not read: {type(exc).__name__}")
    finally:
        await api.aclose()
    return found


async def search(api: ReadOnlyClient, isin: str) -> list[Candidate]:
    """List the listings Yahoo knows for ``isin``."""
    data = await api.get(SEARCH, q=isin, quotesCount="10", newsCount="0")
    try:
        return [
            Candidate(q["symbol"], q.get("exchange", "?"), q.get("shortname") or q["symbol"])
            for q in data["quotes"]
        ]
    except KeyError, TypeError:
        raise ParseError(f"search for {isin} changed format") from None


async def load_quotes(symbols: list[str]) -> dict[str, Quote]:
    """Fetch every symbol; one that fails is logged and left out, the others still load."""
    api = client(symbols)
    found: dict[str, Quote] = {}
    try:
        for symbol in symbols:
            try:
                found[symbol] = await fetch_quote(api, symbol)
            except AafError as exc:
                get_logger().warning(f"Price not read for {symbol}: {type(exc).__name__}")
    finally:
        await api.aclose()
    return found
