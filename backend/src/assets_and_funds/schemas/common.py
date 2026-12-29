"""Building blocks shared by every response: money, provenance, pagination, errors."""

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, StringConstraints, WithJsonSchema

# Decimals travel as strings so JavaScript never rounds them (fase 4, §3).
DecimalStr = Annotated[
    Decimal,
    WithJsonSchema(
        {"type": "string", "pattern": r"^-?\d+(\.\d+)?$", "examples": ["1234.56"]},
    ),
]
CurrencyCode = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
ProviderId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]+$")]

Channel = Literal["official-api", "psd2", "private-api", "file-import", "manual"]
AssetClass = Literal[
    "cash", "equity", "fixed-income", "money-market", "real-estate", "mixed", "other"
]
InstrumentKind = Literal["stock", "etf", "fund", "other"]


class Money(BaseModel):
    """An amount with its currency. ``amount`` is a decimal string, e.g. ``"1234.56"``."""

    amount: DecimalStr
    currency: CurrencyCode


class Gain(BaseModel):
    """A gain or loss: amount in EUR and its percentage as a decimal fraction (``"0.0325"``)."""

    amount: Money
    percent: DecimalStr | None


class Source(BaseModel):
    """Where a datum comes from, for auditing."""

    provider: ProviderId
    channel: Channel


class InstrumentRef(BaseModel):
    """The minimum needed to show an instrument in a list. Some have no ISIN."""

    isin: str | None
    symbol: str | None
    name: str


class ConnectionWarning(BaseModel):
    """A connection whose data is old or missing; the response still carries its last good data."""

    code: Literal["stale-data", "missing-data", "needs-reauth", "error"]
    provider_id: ProviderId
    as_of: AwareDatetime | None


class Page[T](BaseModel):
    """Common envelope of list responses."""

    items: list[T]
    page: int
    page_size: int
    total: int


class Problem(BaseModel):
    """``application/problem+json`` error. ``code`` is stable and translatable."""

    type: str = "about:blank"
    title: str
    status: int
    code: Literal[
        "not-found",
        "invalid-filter",
        "invalid-state",
        "unauthenticated",
        "internal-error",
        "simulation-timeout",
    ]
    detail: str | None = None


ZERO_EUR = Money(amount=Decimal(0), currency="EUR")
