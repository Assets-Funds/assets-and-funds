"""The recurring expenses, the rest of the spending and the evidence behind them."""

from datetime import date
from typing import Literal

from pydantic import BaseModel

from assets_and_funds.schemas.common import Channel, DecimalStr, Money, ProviderId
from assets_and_funds.schemas.profile import Confidence, Frequency, Origin, ProfileKey
from assets_and_funds.services.expenses import ExpenseReview, PaymentMethod, Purpose
from assets_and_funds.services.spending import ExclusionReason

ExpenseFlag = Literal[ExpenseReview, "no-recent-evidence", "ended"]


class ExpenseAccount(BaseModel):
    """The account a movement belongs to; the IBAN is only ever masked."""

    id: str
    name: str
    alias: str | None
    iban_masked: str | None


class ExpenseEvidence(BaseModel):
    """One movement behind a figure, signed and in its original currency."""

    id: str
    booking_date: date
    description: str
    amount: Money
    provider_id: ProviderId
    source_channel: Channel
    account: ExpenseAccount


class LoanTerms(BaseModel):
    """What the user stated about a loan; ``null`` is unknown. Payments never fill it in."""

    remaining_principal: Money | None
    principal_as_of: date | None
    interest_rate: DecimalStr | None
    end_date: date | None


class ExpenseConcept(BaseModel):
    """One subscription, loan or bill. Amounts in EUR; a manual value wins over the payments."""

    key: ProfileKey
    label: str | None
    origin: Origin
    purpose: Purpose | None
    method: PaymentMethod
    cadence: Frequency | None
    amount: DecimalStr | None  # per period; null without exchange rate
    annual: DecimalStr | None  # null if cancelled or ignored, or without rate or cadence
    observed: DecimalStr  # paid in the coverage period, net of refunds
    confidence: Confidence | None  # null without payments
    flags: list[ExpenseFlag]
    loan_terms: LoanTerms | None
    movements: list[ExpenseEvidence]


class OtherSpending(BaseModel):
    """The spending that is not recurring. Candidates and ``items`` are already inside it."""

    observed: DecimalStr
    annual: DecimalStr | None
    origin: Origin
    confidence: Confidence | None
    items: list[ExpenseConcept]  # the ones the user chose to count here


class ReconciliationTotals(BaseModel):
    """How the outflows of the period add up: the last one is the sum of the other three."""

    eligible_spending: DecimalStr
    applied_refunds: DecimalStr
    system_exclusions: DecimalStr
    total_outflows: DecimalStr
    complete: bool  # false when a spending movement has no exchange rate


class ExpenseExclusion(BaseModel):
    """Outflows the system does not count as spending, for one reason."""

    reason: ExclusionReason
    total: DecimalStr
    movements: list[ExpenseEvidence]


class ExpenseBreakdown(BaseModel):
    """Where the money goes: every eligible payment counts once, in one of the groups.

    ``recurring``, ``cancelled``, ``ignored`` and ``other_spending`` add up to the eligible
    spending. ``candidates`` wait for review and are part of ``other_spending``. The yearly
    projection is ``recurring`` plus ``other_spending``.
    """

    currency: Literal["EUR"] = "EUR"
    coverage_start: date | None
    coverage_end: date | None
    reconciliation: ReconciliationTotals | None
    recurring: list[ExpenseConcept]
    candidates: list[ExpenseConcept]
    cancelled: list[ExpenseConcept]
    ignored: list[ExpenseConcept]
    other_spending: OtherSpending | None
    annual_total: DecimalStr | None  # null when anything in it is unknown
    exclusions: list[ExpenseExclusion]
    unmatched_refunds: list[ExpenseEvidence]
    unreconciled_card_settlements: list[ExpenseEvidence]
    missing_rate: list[ExpenseEvidence]
