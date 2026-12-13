"""Daily prices from Yahoo Finance (free and unofficial: it may change or refuse without notice)."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import AafError, ParseError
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
class Candidate:
    """A listing the search found for an ISIN."""

    symbol: str
    exchange: str
    name: str


def client(symbols: Iterable[str] = ()) -> ReadOnlyClient:
    """Build a client that may read the search and the chart of ``symbols`` only."""
    allowed = {SEARCH: 1.0, **{CHART + s: 0.5 for s in symbols}}
    return ReadOnlyClient(BASE_URL, allowed, headers=HEADERS)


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
