"""The evidence behind the estimated income and the projected take-home pay."""

from datetime import date
from typing import Literal

from pydantic import BaseModel

from assets_and_funds.schemas.common import DecimalStr, Money
from assets_and_funds.services.income import (
    Confidence,
    ExclusionReason,
    ReviewReason,
    SourceKind,
)

IncomeReview = Literal["default-deductions", "missing-deductions", "missing-rate", "no-income"]


class IncomeEvidence(BaseModel):
    """One movement behind a source or an exclusion, in its original currency."""

    id: str
    booking_date: date
    description: str
    amount: Money


class IncomeSource(BaseModel):
    """One estimated annual income, net, in EUR."""

    kind: SourceKind
    payer: str | None
    instalments: Literal[12, 14] | None
    annual_net: DecimalStr
    coverage_start: date
    coverage_end: date
    confidence: Confidence
    review: list[ReviewReason]
    movements: list[IncomeEvidence]


class IncomeExclusion(BaseModel):
    """Inflows left out of every source for one reason."""

    reason: ExclusionReason
    movements: list[IncomeEvidence]


class DeductionAssumption(BaseModel):
    """How gross pay is turned into net pay: the user's rate, or the default approximation."""

    version: str
    rate: DecimalStr | None
    source: Literal["default", "manual"]


class GrossPay(BaseModel):
    """Annual gross base pay estimated from the observed net, with its uncertainty range."""

    amount: DecimalStr
    low: DecimalStr
    high: DecimalStr


class TakeHomeItem(BaseModel):
    """Annual net pay of one kind of income; ``null`` when it cannot be computed."""

    kind: SourceKind
    origin: Literal["inferred", "manual"]
    annual_net: DecimalStr | None


class TakeHome(BaseModel):
    """Projected annual take-home pay; ``total`` is ``null`` when any part is unknown."""

    items: list[TakeHomeItem]
    total: DecimalStr | None


class IncomeEstimate(BaseModel):
    """The estimated income of the user, its evidence and the take-home pay. Amounts in EUR."""

    currency: Literal["EUR"] = "EUR"
    coverage_start: date | None
    coverage_end: date | None
    assumption: DeductionAssumption
    gross_pay: GrossPay | None
    sources: list[IncomeSource]
    exclusions: list[IncomeExclusion]
    take_home: TakeHome
    review: list[IncomeReview]
