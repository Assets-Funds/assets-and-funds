"""Summary, net-worth history, positions and cash accounts."""

from datetime import date
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field

from assets_and_funds.schemas.common import (
    AssetClass,
    ConnectionWarning,
    CurrencyCode,
    DecimalStr,
    Gain,
    InstrumentKind,
    Money,
    Page,
    ProviderId,
    Source,
)

PriceRange = Literal["1d", "1w", "1m", "3m", "6m", "1y", "max"]


class AllocationItem(BaseModel):
    """Share of the total held in one asset class."""

    asset_class: AssetClass
    value: Money
    weight: DecimalStr


class ProviderShare(BaseModel):
    """Share of the total held at one provider."""

    provider_id: ProviderId
    value: Money
    weight: DecimalStr


class Summary(BaseModel):
    """Net worth and its breakdown, in EUR."""

    as_of: AwareDatetime
    total_value: Money
    cash_total: Money
    cash_weight: DecimalStr
    unrealized_gain: Gain
    change_ytd: Gain
    allocation: list[AllocationItem]
    by_provider: list[ProviderShare]
    warnings: list[ConnectionWarning]


class NetWorthPoint(BaseModel):
    """Net worth on one day that has a snapshot."""

    date: date
    value: Money


class NetWorthHistory(BaseModel):
    """Net worth series; days without a snapshot are absent, never invented."""

    points: list[NetWorthPoint]
    change: Gain | None
    warnings: list[ConnectionWarning]


class Instrument(BaseModel):
    """A financial instrument held in a position."""

    isin: str | None
    symbol: str | None
    name: str
    kind: InstrumentKind
    asset_class: AssetClass
    sri: int | None = Field(ge=1, le=7, description="Synthetic risk indicator, 1 to 7.")
    currency: str


class Position(BaseModel):
    """A holding at one provider. ``value_eur`` and ``weight`` are computed by the backend."""

    instrument: Instrument
    provider_id: ProviderId
    account_id: str
    quantity: DecimalStr
    average_cost: Money
    price: Money
    price_date: AwareDatetime
    value: Money
    value_eur: Money
    weight: DecimalStr
    unrealized_gain: Gain
    as_of: AwareDatetime
    source: Source


class ClassSubtotal(BaseModel):
    """Count and value of the positions of one asset class within the filter."""

    asset_class: AssetClass
    count: int
    value_eur: Money


class PositionPage(Page[Position]):
    """Positions page, with subtotals computed over the whole filter, not just the page."""

    total_value: Money
    subtotals: list[ClassSubtotal]


class InterestRate(BaseModel):
    """Remuneration of a cash account, as annual decimal fractions."""

    configured: DecimalStr | None
    effective: DecimalStr | None


class Account(BaseModel):
    """A cash account. The IBAN is always masked."""

    id: str
    provider_id: ProviderId
    name: str
    iban_masked: str | None
    balance: Money
    balance_eur: Money
    interest_rate: InterestRate
    as_of: AwareDatetime
    source: Source


class AccountList(Page[Account]):
    """Cash accounts."""


class PricePoint(BaseModel):
    """One close of an instrument."""

    at: AwareDatetime
    close: DecimalStr


class PriceHistory(BaseModel):
    """Closes of an instrument in the currency of its listing, oldest first."""

    symbol: str
    currency: CurrencyCode
    range: PriceRange
    points: list[PricePoint]
