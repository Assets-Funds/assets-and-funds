"""CSV formats. Each one accepts exactly its columns: an extra or missing one rejects the file."""

import csv
import io
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Protocol

from assets_and_funds.adapters.base import CashBalance, PositionRead
from assets_and_funds.exceptions import ParseError

KINDS = ("stock", "etf", "fund", "other")
CLASSES = (
    "cash", "equity", "fixed-income", "money-market", "real-estate", "mixed", "other",
)  # fmt: skip


@dataclass(frozen=True)
class ParsedFile:
    """What a file holds. A positions file is a full snapshot of its connection."""

    cash: list[CashBalance]
    positions: list[PositionRead]


class FileFormat(Protocol):
    """One accepted file format."""

    format_id: str
    columns: tuple[str, ...]

    def parse(self, rows: list[dict[str, str]], as_of: datetime) -> ParsedFile:
        """Turn validated rows into data. Raises ``ParseError`` naming the row and column."""
        ...


def _value[T](row: dict[str, str], line: int, column: str, convert: Callable[[str], T]) -> T:
    try:
        return convert(row[column].strip())
    except ValueError, InvalidOperation, KeyError:
        raise ParseError(f"line {line}: invalid value in column {column}") from None


def _choice(allowed: tuple[str, ...]) -> Callable[[str], str]:
    def check(text: str) -> str:
        if text not in allowed:
            raise ValueError(text)
        return text

    return check


def _day(text: str) -> datetime:
    return datetime.combine(date.fromisoformat(text), datetime.min.time(), tzinfo=UTC)


def _currency(text: str) -> str:
    if len(text) != 3 or not text.isalpha() or text != text.upper():
        raise ValueError(text)
    return text


def _positive(text: str) -> Decimal:
    value = Decimal(text)
    if not value.is_finite() or value < 0:
        raise ValueError(text)
    return value


class PositionsCsv:
    """``aaf-positions``: one row per holding. Works for any provider with no format of its own."""

    format_id = "aaf-positions"
    columns: tuple[str, ...] = (
        "isin", "symbol", "name", "kind", "asset_class", "currency",
        "quantity", "average_cost", "price", "price_date",
    )  # fmt: skip

    def parse(self, rows: list[dict[str, str]], as_of: datetime) -> ParsedFile:
        """Build the positions; ``isin`` and ``symbol`` may be empty, but not both."""
        positions = []
        for line, r in enumerate(rows, start=2):
            isin = r["isin"].strip() or None
            symbol = r["symbol"].strip() or None
            if not (isin or symbol):
                raise ParseError(f"line {line}: isin and symbol are both empty")
            positions.append(
                PositionRead(
                    isin,
                    symbol,
                    _value(r, line, "name", str) or "?",
                    _value(r, line, "kind", _choice(KINDS)),  # type: ignore[arg-type]
                    _value(r, line, "asset_class", _choice(CLASSES)),  # type: ignore[arg-type]
                    _value(r, line, "currency", _currency),
                    _value(r, line, "quantity", _positive),
                    _value(r, line, "average_cost", _positive),
                    _value(r, line, "price", _positive),
                    _value(r, line, "price_date", _day),
                    as_of,
                )  # fmt: skip
            )
        return ParsedFile(cash=[], positions=positions)


def _quantity(text: str) -> Decimal:
    value = Decimal(text)
    if not value.is_finite() or value <= 0:
        raise ValueError(text)
    return value


class ValuedCsv:
    """``aaf-valued``: a holding as most apps show it, with market value and gain, not prices.

    The unit price is ``market_value / quantity`` and the average cost is
    ``(market_value - unrealized_gain) / quantity``, both in the file's currency.
    """

    format_id = "aaf-valued"
    columns: tuple[str, ...] = (
        "isin", "symbol", "name", "kind", "asset_class", "currency",
        "quantity", "market_value", "unrealized_gain", "value_date",
    )  # fmt: skip

    def parse(self, rows: list[dict[str, str]], as_of: datetime) -> ParsedFile:
        """Build the positions; ``isin`` and ``symbol`` may be empty, but not both."""
        positions = []
        for line, r in enumerate(rows, start=2):
            isin = r["isin"].strip() or None
            symbol = r["symbol"].strip() or None
            if not (isin or symbol):
                raise ParseError(f"line {line}: isin and symbol are both empty")
            quantity = _value(r, line, "quantity", _quantity)
            value = _value(r, line, "market_value", _positive)
            gain = _value(r, line, "unrealized_gain", Decimal)
            unit = Decimal(10) ** -10
            positions.append(
                PositionRead(
                    isin,
                    symbol,
                    _value(r, line, "name", str) or "?",
                    _value(r, line, "kind", _choice(KINDS)),  # type: ignore[arg-type]
                    _value(r, line, "asset_class", _choice(CLASSES)),  # type: ignore[arg-type]
                    _value(r, line, "currency", _currency),
                    quantity,
                    ((value - gain) / quantity).quantize(unit),
                    (value / quantity).quantize(unit),
                    _value(r, line, "value_date", _day),
                    as_of,
                )  # fmt: skip
            )
        return ParsedFile(cash=[], positions=positions)


class CashCsv:
    """``aaf-cash``: one row per cash account."""

    format_id = "aaf-cash"
    columns: tuple[str, ...] = ("account", "name", "currency", "balance", "balance_date")

    def parse(self, rows: list[dict[str, str]], as_of: datetime) -> ParsedFile:
        """Build the balances, keyed by the ``account`` identifier."""
        cash = [
            CashBalance(
                _value(r, line, "account", str) or "?",
                _value(r, line, "name", str) or "?",
                _value(r, line, "currency", _currency),
                _value(r, line, "balance", Decimal),
                _value(r, line, "balance_date", _day),
            )
            for line, r in enumerate(rows, start=2)
        ]
        return ParsedFile(cash=cash, positions=[])


FORMATS: tuple[FileFormat, ...] = (PositionsCsv(), ValuedCsv(), CashCsv())


def read_rows(text: str) -> tuple[list[str], list[dict[str, str]]]:
    """Split a CSV into its header and rows; a ragged row is an error."""
    reader = csv.reader(io.StringIO(text))
    try:
        header = [h.strip() for h in next(reader)]
    except StopIteration:
        raise ParseError("the file is empty") from None
    rows = []
    for line, cells in enumerate(reader, start=2):
        if not any(c.strip() for c in cells):
            continue
        if len(cells) != len(header):
            raise ParseError(f"line {line}: {len(cells)} columns, the header has {len(header)}")
        rows.append(dict(zip(header, cells, strict=True)))
    return header, rows


def detect(header: list[str]) -> FileFormat:
    """Pick the format whose columns the header matches exactly.

    Raises:
        ParseError: Naming the extra and missing columns of the closest format.
    """
    for fmt in FORMATS:
        if set(header) == set(fmt.columns) and len(header) == len(fmt.columns):
            return fmt
    best = max(FORMATS, key=lambda f: len(set(f.columns) & set(header)))
    extra = sorted(set(header) - set(best.columns))
    missing = sorted(set(best.columns) - set(header))
    raise ParseError(
        f"unknown format; closest is {best.format_id}: unexpected {extra or 'none'}, "
        f"missing {missing or 'none'}"
    )
