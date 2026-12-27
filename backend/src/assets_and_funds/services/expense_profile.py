"""Turn the booked movements of a user into expense suggestions and their breakdown."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import cast, get_args

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import RateNotFoundError
from assets_and_funds.models import Account, Connection, ProfileValueRow
from assets_and_funds.reference.ecb import to_eur
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.common import Money
from assets_and_funds.schemas.expenses import (
    ExpenseAccount,
    ExpenseBreakdown,
    ExpenseConcept,
    ExpenseEvidence,
    ExpenseExclusion,
    ExpenseFlag,
    LoanTerms,
    OtherSpending,
    ReconciliationTotals,
)
from assets_and_funds.schemas.profile import (
    REPEATABLE_KINDS,
    Frequency,
    SuggestedValue,
    Treatment,
)
from assets_and_funds.services.expenses import (
    CANCELLED_PERIODS,
    HISTORY_MONTHS,
    PERIOD_DAYS,
    PERIODS_PER_YEAR,
    ExpenseEstimate,
    ExpenseItem,
    Purpose,
    estimate_expenses,
)
from assets_and_funds.services.income_profile import load_movements, refresh_income
from assets_and_funds.services.movements import MATCH_DAYS, CashMovement
from assets_and_funds.services.spending import (
    NAME_MATCH_DAYS,
    ExclusionReason,
    Purchase,
    Reconciliation,
    purchase_of,
    reconcile_outflows,
)
from assets_and_funds.services.valuation import cents
from assets_and_funds.telemetry import get_logger

EXPENSE_KINDS = REPEATABLE_KINDS | {"other-spending"}
RESIDUAL_KEY = "other-spending"
LABEL_LENGTH = 100  # of profile_value.label


async def _purchases(
    session: AsyncSession, user_id: str, movements: list[CashMovement]
) -> list[Purchase]:
    if not movements:
        return []
    lead = max(MATCH_DAYS, NAME_MATCH_DAYS)  # an order can come this long before its charge
    since = min(m.day for m in movements) - timedelta(days=lead)
    rows = await PortfolioRepository(session).buy_orders(user_id, since)
    return [
        purchase_of(
            provider_id=connection.provider_id,
            ordered_on=order.ordered_on,
            quantity=order.quantity,
            price=order.price,
            cash=order.cash,
            currency=order.currency,
            name=order.name,
        )
        for order, connection in rows
    ]


@dataclass(frozen=True)
class _Reading:
    estimate: ExpenseEstimate
    reconciliation: Reconciliation
    movements: dict[str, CashMovement]


def _manual(rows: Sequence[ProfileValueRow]) -> dict[str, ProfileValueRow]:
    return {r.key: r for r in rows if r.origin == "manual" and r.kind in EXPENSE_KINDS}


async def _estimate(
    session: AsyncSession, user_id: str, today: date, manual: Mapping[str, ProfileValueRow]
) -> _Reading:
    treatments = {
        key: cast("Treatment", row.treatment)
        for key, row in manual.items()
        if row.kind in REPEATABLE_KINDS
    }
    movements, name = await load_movements(session, user_id, today, HISTORY_MONTHS)
    purchases = await _purchases(session, user_id, movements)
    reconciliation = reconcile_outflows(movements, purchases, name, today)
    return _Reading(
        estimate=estimate_expenses(reconciliation, user_id, treatments),
        reconciliation=reconciliation,
        movements={m.id: m for m in movements},
    )


def _suggestions(estimate: ExpenseEstimate) -> dict[str, SuggestedValue]:
    """Return what is sure enough to suggest: recurring expenses and the rest of the spending."""
    values = {
        item.key: SuggestedValue(
            kind=item.purpose,
            label=item.label[:LABEL_LENGTH],
            amount=cents(item.amount),
            currency="EUR",
            frequency=item.cadence,
            coverage_start=item.first_payment,
            coverage_end=item.last_payment,
            confidence=item.confidence,
        )
        for item in estimate.items
        if item.status == "active" and item.confidence != "low" and item.purpose and item.cadence
    }
    window, residual = estimate.window, estimate.residual
    # Without any spending the rest is unknown, not zero.
    if window and residual:
        spent = residual.observed + estimate.observed("active", "cancelled", "ignored")
        if spent:
            values[RESIDUAL_KEY] = SuggestedValue(
                kind="other-spending",
                amount=residual.annual,
                currency="EUR",
                frequency="annual",
                coverage_start=window.start,
                coverage_end=window.end,
                confidence=residual.confidence,
            )
    return values


async def refresh_expenses(session: AsyncSession, user_id: str, now: datetime) -> None:
    """Store the expense suggestions of a user; a manual value is never touched.

    A suggestion that no longer appears is removed, and an unchanged one is not written again.
    """
    repository = ProfileRepository(session)
    rows = await repository.list_values(user_id)
    stored = {
        row.key: row for row in rows if row.origin == "inferred" and row.kind in EXPENSE_KINDS
    }
    reading = await _estimate(session, user_id, now.date(), _manual(rows))
    values = _suggestions(reading.estimate)
    # Key order, so that two refreshes of one user cannot deadlock.
    for key in sorted(stored.keys() | values.keys()):
        value, row = values.get(key), stored.get(key)
        if value is None:
            await repository.delete_inferred_value(user_id, key)
        elif row is None or value.model_dump() != {
            name: getattr(row, name) for name in SuggestedValue.model_fields
        }:
            await repository.save_value(user_id, key, value)


async def refresh_estimates(session: AsyncSession, user_id: str, now: datetime) -> None:
    """Refresh the income and expense suggestions; the failure of one only logs.

    The caller owns the transaction and each estimate has its own savepoint.
    """
    for name, refresh in (("Income", refresh_income), ("Expenses", refresh_expenses)):
        try:
            async with session.begin_nested():
                await refresh(session, user_id, now)
        except Exception as exc:  # the daily job retries; the text may hold data
            get_logger().warning(f"{name} not refreshed: {type(exc).__name__}")


@dataclass(frozen=True)
class _Context:
    """What turning concepts and movements into the response needs."""

    today: date
    reading: _Reading
    accounts: dict[str, tuple[Account, Connection]]
    rates: dict[str, Decimal]

    def evidence(self, ids: Sequence[str]) -> list[ExpenseEvidence]:
        found = sorted((self.reading.movements[i] for i in ids), key=lambda m: (m.day, m.id))
        return [
            ExpenseEvidence(
                id=m.id,
                booking_date=m.day,
                description=m.concept,
                amount=Money(amount=cents(m.amount), currency=m.currency),
                provider_id=m.provider_id,
                source_channel=m.source_channel,
                account=self._account(m.account_id),
            )
            for m in found
        ]

    def _account(self, account_id: str) -> ExpenseAccount:
        account, _ = self.accounts[account_id]
        return ExpenseAccount(
            id=account.id,
            name=account.alias or account.name,
            alias=account.alias,
            iban_masked=account.iban_masked,
        )

    def euros(self, amount: Decimal, currency: str) -> Decimal | None:
        try:
            return cents(to_eur(amount, currency, self.rates))
        except RateNotFoundError:
            return None


def _yearly(amount: Decimal | None, cadence: Frequency | None) -> Decimal | None:
    if amount is None or cadence is None:
        return None
    return cents(amount * PERIODS_PER_YEAR[cadence])


def _has_ended(row: ProfileValueRow | None, today: date) -> bool:
    return bool(row and row.end_date and row.end_date < today)


def _is_recent(item: ExpenseItem | None, cadence: Frequency, context: _Context) -> bool:
    window = context.reading.estimate.window
    if item is None or window is None:
        return False
    return (window.end - item.last_payment).days <= CANCELLED_PERIODS * PERIOD_DAYS[cadence]


def _loan_terms(row: ProfileValueRow | None) -> LoanTerms:
    if row is None:
        return LoanTerms(
            remaining_principal=None, principal_as_of=None, interest_rate=None, end_date=None
        )
    principal = row.remaining_principal
    return LoanTerms(
        remaining_principal=None
        if principal is None
        else Money(amount=cents(principal), currency=row.currency),
        principal_as_of=row.principal_as_of,
        interest_rate=row.interest_rate,
        end_date=row.end_date,
    )


def _concept(
    key: str,
    group: str,
    item: ExpenseItem | None,
    row: ProfileValueRow | None,
    context: _Context,
) -> ExpenseConcept:
    purpose = cast("Purpose", row.kind) if row else item.purpose if item else None
    cadence = cast("Frequency", row.frequency) if row else item.cadence if item else None
    if row:
        amount = context.euros(row.amount, row.currency)
    else:
        amount = cents(item.amount) if item else None
    terms = _loan_terms(row) if purpose == "loan" else None
    flags: list[ExpenseFlag] = [
        flag for flag in (item.review if item else ()) if flag != "unknown-loan-terms"
    ]
    # A payment plan is only known with all three: what is owed, at what rate and until when.
    if terms and None in (terms.remaining_principal, terms.interest_rate, terms.end_date):
        flags.append("unknown-loan-terms")
    if group == "recurring" and row and cadence and not _is_recent(item, cadence, context):
        flags.append("no-recent-evidence")
    if _has_ended(row, context.today):
        flags.append("ended")
    return ExpenseConcept(
        key=key,
        label=row.label if row and row.label else item.label if item else None,
        origin="manual" if row else "inferred",
        purpose=purpose,
        method=item.method if item else "unknown",
        cadence=cadence,
        amount=amount,
        annual=None if group in ("cancelled", "ignored") else _yearly(amount, cadence),
        observed=cents(item.observed) if item else Decimal(0),
        confidence=item.confidence if item else None,
        flags=flags,
        loan_terms=terms,
        movements=context.evidence(_evidence_ids(item, context)) if item else [],
    )


def _evidence_ids(item: ExpenseItem, context: _Context) -> list[str]:
    # The refunds explain why the amounts are lower than the payments.
    refunds = {s.movement.id: s.refunds for s in context.reading.reconciliation.spending}
    return [i for paid in item.movement_ids for i in (paid, *(r.id for r in refunds[paid]))]


def _group(item: ExpenseItem | None, row: ProfileValueRow | None, today: date) -> str:
    if row is None:  # only a detected item, never ignored or moved without a manual value
        status = item.status if item else "candidate"
        return {"active": "recurring", "candidate": "candidates"}.get(status, status)
    if row.treatment == "count":
        return "cancelled" if _has_ended(row, today) else "recurring"
    return "ignored" if row.treatment == "ignore" else "residual"


def _concepts(
    manual: Mapping[str, ProfileValueRow], context: _Context
) -> dict[str, list[ExpenseConcept]]:
    items = {i.key: i for i in context.reading.estimate.items}
    repeatable = {k: r for k, r in manual.items() if r.kind in REPEATABLE_KINDS}
    groups: dict[str, list[ExpenseConcept]] = {
        name: [] for name in ("recurring", "candidates", "cancelled", "ignored", "residual")
    }
    for key in sorted(items.keys() | repeatable.keys()):
        item, row = items.get(key), repeatable.get(key)
        group = _group(item, row, context.today)
        groups[group].append(_concept(key, group, item, row, context))
    for concepts in groups.values():
        concepts.sort(key=lambda c: (-c.observed, c.key))
    return groups


def _totals(context: _Context) -> ReconciliationTotals | None:
    estimate, found = context.reading.estimate, context.reading.reconciliation
    window = estimate.window
    if window is None:
        return None
    spending = [s for s in found.spending if window.start <= s.movement.day <= window.end]
    eligible = cents(sum((s.net_eur for s in spending), Decimal(0)))
    refunded = cents(sum((s.refunded_eur for s in spending), Decimal(0)))
    excluded = sum((e.total for e in _exclusions(context)), Decimal(0))
    return ReconciliationTotals(
        eligible_spending=eligible,
        applied_refunds=refunded,
        system_exclusions=excluded,
        total_outflows=eligible + refunded + excluded,
        complete=estimate.complete,
    )


def _in_window(movements: Sequence[CashMovement], context: _Context) -> list[str]:
    window = context.reading.estimate.window
    return [m.id for m in movements if window and window.start <= m.day <= window.end]


def _exclusions(context: _Context) -> list[ExpenseExclusion]:
    excluded = context.reading.reconciliation.excluded
    found = []
    for reason in get_args(ExclusionReason):
        ids = _in_window([e.movement for e in excluded if e.reason == reason], context)
        if not ids:
            continue
        rated = [context.reading.movements[i].amount_eur for i in ids]
        total = -sum((a for a in rated if a is not None), Decimal(0))
        found.append(
            ExpenseExclusion(reason=reason, total=cents(total), movements=context.evidence(ids))
        )
    return found


def _other_spending(
    totals: ReconciliationTotals | None,
    groups: Mapping[str, list[ExpenseConcept]],
    row: ProfileValueRow | None,
    context: _Context,
) -> OtherSpending | None:
    residual = context.reading.estimate.residual
    spent = totals.eligible_spending if totals else Decimal(0)
    # Without any spending the rest is unknown, not zero.
    if not spent and row is None and not groups["residual"]:
        return None
    apart = (c.observed for g in ("recurring", "cancelled", "ignored") for c in groups[g])
    if row:
        amount = context.euros(row.amount, row.currency)
        annual = _yearly(amount, cast("Frequency", row.frequency))
    else:
        annual = residual.annual if residual and spent else None
    return OtherSpending(
        observed=spent - sum(apart, Decimal(0)),
        annual=annual,
        origin="manual" if row else "inferred",
        confidence=residual.confidence if residual and not row else None,
        items=groups["residual"],
    )


def _annual_total(
    recurring: Sequence[ExpenseConcept], other: OtherSpending | None, *, complete: bool
) -> Decimal | None:
    parts = [c.annual for c in recurring] + ([other.annual] if other else [])
    known = [p for p in parts if p is not None]
    if not complete or not parts or len(known) != len(parts):
        return None
    return sum(known, Decimal(0))


async def read_expenses(
    session: AsyncSession, user_id: str, now: datetime | None = None
) -> ExpenseBreakdown:
    """Return the expense breakdown and its evidence; nothing is stored."""
    today = (now or datetime.now(UTC)).date()
    manual = _manual(await ProfileRepository(session).list_values(user_id))
    context = _Context(
        today=today,
        reading=await _estimate(session, user_id, today, manual),
        accounts={a.id: (a, c) for a, c in await PortfolioRepository(session).accounts(user_id)},
        rates=await FxRepository(session).rates_on(today),
    )
    window = context.reading.estimate.window
    found = context.reading.reconciliation
    totals = _totals(context)
    groups = _concepts(manual, context)
    other = _other_spending(totals, groups, manual.get(RESIDUAL_KEY), context)
    unreconciled = [s.movement for s in found.spending if s.flags]
    return ExpenseBreakdown(
        coverage_start=window.start if window else None,
        coverage_end=window.end if window else None,
        reconciliation=totals,
        recurring=groups["recurring"],
        candidates=groups["candidates"],
        cancelled=groups["cancelled"],
        ignored=groups["ignored"],
        other_spending=other,
        annual_total=_annual_total(
            groups["recurring"], other, complete=context.reading.estimate.complete
        ),
        exclusions=_exclusions(context),
        unmatched_refunds=context.evidence(_in_window(found.unmatched_refunds, context)),
        unreconciled_card_settlements=context.evidence(_in_window(unreconciled, context)),
        missing_rate=context.evidence(_in_window(found.missing_rate, context)),
    )
