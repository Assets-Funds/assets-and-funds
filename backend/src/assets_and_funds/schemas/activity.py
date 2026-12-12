"""Movements, orders, withholdings and realized gains (fase 2, §2)."""

from datetime import date
from typing import Literal

from pydantic import AwareDatetime, BaseModel

from assets_and_funds.schemas.common import (
    DecimalStr,
    InstrumentRef,
    Money,
    Page,
    ProviderId,
    Source,
)


class CashMovement(BaseModel):
    """A movement of a cash account."""

    id: str
    account_id: str
    provider_id: ProviderId
    booking_date: date
    value_date: date | None
    amount: Money
    balance_after: Money | None
    concept: str
    counterparty: str | None
    category: str | None
    kind: Literal["transfer", "card", "interest", "dividend", "fee", "tax", "other"]
    status: Literal["booked", "pending"]
    source: Source


class MovementPage(Page[CashMovement]):
    """Cash movements."""


class Order(BaseModel):
    """A buy, sell or transfer order, including those still in progress."""

    id: str
    provider_id: ProviderId
    instrument: InstrumentRef
    side: Literal["buy", "sell", "transfer-in", "transfer-out"]
    kind: Literal["market", "limit", "savings-plan", "fund-switch"]
    status: Literal["completed", "in-progress", "cancelled"]
    quantity: DecimalStr
    price: Money | None
    fees: Money
    taxes: Money
    gross: Money
    net: Money
    executed_at: AwareDatetime | None
    settled_at: AwareDatetime | None
    source: Source


class OrderPage(Page[Order]):
    """Orders."""


class TaxWithholding(BaseModel):
    """Tax withheld on a dividend, interest or capital gain. Gross and net are always kept."""

    id: str
    provider_id: ProviderId
    related_id: str | None
    date: date
    kind: Literal["dividend", "interest", "capital-gain", "other"]
    gross: Money
    withheld: Money
    country: str | None
    rate: DecimalStr | None


class WithholdingYearTotal(BaseModel):
    """Gross and withheld amounts of one year, in EUR."""

    year: int
    gross: Money
    withheld: Money


class WithholdingPage(Page[TaxWithholding]):
    """Withholdings with totals per year over the whole filter."""

    totals_by_year: list[WithholdingYearTotal]


class GainLot(BaseModel):
    """The purchase lot matched against a sale."""

    buy_order_id: str
    quantity: DecimalStr
    cost: Money
    proceeds: Money


class RealizedGain(BaseModel):
    """A realized gain. ``incomplete`` is set when the order history does not reach the purchase."""

    id: str
    provider_id: ProviderId
    instrument: InstrumentRef
    sell_order_id: str
    date: date
    lots: list[GainLot]
    gain: Money
    method: Literal["provider", "computed-fifo"]
    computed_at: AwareDatetime
    incomplete: bool


class GainYearTotal(BaseModel):
    """Realized gain of one year, in EUR."""

    year: int
    gain: Money
    incomplete: bool


class RealizedGainPage(Page[RealizedGain]):
    """Realized gains with totals per year over the whole filter."""

    totals_by_year: list[GainYearTotal]
