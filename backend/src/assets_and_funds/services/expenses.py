"""Propose the recurring expenses behind the eligible spending. Pure: no database and no I/O."""

import uuid
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from statistics import median
from typing import Literal

from assets_and_funds.schemas.profile import Confidence, Frequency, Treatment
from assets_and_funds.services.movements import (
    LOAN_WORDS,
    MONTH_NAMES,
    CashMovement,
    Window,
    first_day,
    has_words,
    long_words,
    month_index,
    movement_text,
    payer_key,
    words,
)
from assets_and_funds.services.spending import CARD_WORDS, Reconciliation, Spend
from assets_and_funds.services.valuation import cents

Purpose = Literal["loan", "bill", "subscription"]
PaymentMethod = Literal["direct-debit", "card", "transfer", "unknown"]
Status = Literal["active", "cancelled", "candidate", "residual", "ignored"]
ExpenseReview = Literal["unidentified-purpose", "unknown-loan-terms", "possible-several-contracts"]

HISTORY_MONTHS = 13  # loaded before the window, so that two annual charges are visible
KEY_NAMESPACE = uuid.UUID("7f0c5b0e-3a52-4d8e-9a57-2f4f6a1c9b10")
PERIODS_PER_YEAR: dict[Frequency, int] = {
    "weekly": 52,
    "monthly": 12,
    "bimonthly": 6,
    "quarterly": 4,
    "semiannual": 2,
    "annual": 1,
}
# Cadence: days between payments (lowest, highest) and the usual length of a period.
CADENCES: tuple[tuple[Frequency, int, int, int], ...] = (
    ("weekly", 6, 8, 7),
    ("monthly", 26, 35, 31),
    ("bimonthly", 55, 66, 61),
    ("quarterly", 84, 98, 92),
    ("semiannual", 170, 195, 183),
    ("annual", 350, 380, 365),
)
PERIOD_DAYS: dict[Frequency, int] = {name: days for name, _, _, days in CADENCES}
FITTING_SHARE = 0.75  # of the intervals, and of the periods with the same number of payments
SAME_PERIOD_SHARE = 0.75  # of the shortest interval: a payment this soon is in the same period
CANCELLED_PERIODS = 1.5
MIN_PAYMENTS = 3
MIN_LONG_PAYMENTS = 2  # semiannual and annual
HIGH_PAYMENTS = 6
MAX_VARIATION = Decimal("0.05")
MIN_RESIDUAL_MONTHS = 3

# The keyword lists are assumptions: there are no real bank concepts to check them against.
MORTGAGE_WORDS = (*LOAN_WORDS, "mortgage")
DIRECT_DEBIT_WORDS = ("domiciliacion", "domiciliado", "adeudo", "recibo", "direct debit")
BILL_WORDS = (
    "luz",
    "electricidad",
    "electricity",
    "energia",
    "gas",
    "agua",
    "water",
    "alquiler",
    "arrendamiento",
    "rent",
    "comunidad",
    "community",
    "seguro",
    "seguros",
    "insurance",
    "telefono",
    "telefonia",
    "phone",
    "internet",
    "fibra",
    *DIRECT_DEBIT_WORDS,
)
SUBSCRIPTION_WORDS = ("suscripcion", "subscription", "membresia", "membership", "premium")
TRANSFER_WORDS = ("transferencia", "transf")
YEARLY_WORDS = ("anual", "annual")


@dataclass(frozen=True)
class ExpenseItem:
    """One merchant and concept that is, or may be, a recurring expense. Amounts are in EUR."""

    key: str
    label: str
    purpose: Purpose | None
    method: PaymentMethod
    cadence: Frequency | None
    status: Status
    confidence: Confidence
    review: tuple[ExpenseReview, ...]
    amount: Decimal  # per period
    observed: Decimal  # paid inside the window
    first_payment: date
    last_payment: date
    movement_ids: tuple[str, ...]

    @property
    def annual_amount(self) -> Decimal | None:
        """The amount of a year at this cadence, or ``None`` without cadence."""
        return None if self.cadence is None else self.amount * PERIODS_PER_YEAR[self.cadence]


@dataclass(frozen=True)
class Residual:
    """The spending that is not recurring, one-off purchases included."""

    observed: Decimal
    annual: Decimal
    confidence: Confidence


@dataclass(frozen=True)
class ExpenseEstimate:
    """The recurring expenses and the rest of the eligible spending of the window."""

    window: Window | None
    items: tuple[ExpenseItem, ...]
    residual: Residual | None
    complete: bool

    def observed(self, *statuses: Status) -> Decimal:
        """Return what the items with any of the statuses paid inside the window."""
        return sum((i.observed for i in self.items if i.status in statuses), Decimal(0))

    @property
    def annual_recurring(self) -> Decimal:
        """The projection of a year of the active items."""
        return sum(
            (i.annual_amount or Decimal(0) for i in self.items if i.status == "active"),
            Decimal(0),
        )


@dataclass(frozen=True)
class _Occurrence:
    """The payments of one period."""

    spends: tuple[Spend, ...]

    @property
    def day(self) -> date:
        return self.spends[0].movement.day

    @property
    def amount(self) -> Decimal:
        return sum((s.net_eur for s in self.spends), Decimal(0))


def _clean(text: str) -> str:
    # References, dates and amounts change from payment to payment.
    return " ".join(
        w for w in words(text).split() if w not in MONTH_NAMES and not any(c.isdigit() for c in w)
    )


def _identity(movement: CashMovement) -> tuple[str, str, str]:
    concept = _clean(movement.concept)
    merchant = payer_key(movement) if movement.counterparty else concept
    return merchant, concept, movement.currency


def _word_identities(
    outflows: Sequence[CashMovement],
) -> dict[str, set[tuple[str, str, str]]]:
    used: dict[str, set[tuple[str, str, str]]] = {}
    for movement in outflows:
        for word in movement_text(movement).split():
            used.setdefault(word, set()).add(_identity(movement))
    return used


def _identity_aliases(
    duplicates: Sequence[tuple[CashMovement, CashMovement]],
    outflows: Sequence[CashMovement],
) -> dict[tuple[str, str, str], tuple[str, str, str]]:
    # A file copy names no payer. Its older movements take the identity of the copy that does,
    # or of an unnamed copy with a word that no other expense uses, unless the same concept
    # points at several identities.
    used = _word_identities(outflows)
    targets: dict[tuple[str, str, str], set[tuple[str, str, str]]] = {}
    for dropped, kept in duplicates:
        if dropped.counterparty:
            continue
        old, new = _identity(dropped), _identity(kept)
        shared = long_words(dropped.concept) & long_words(kept.concept)
        distinctive = (
            dropped.amount < 0  # only the words of the outflows are counted
            and old != new
            and any(used[w] <= {old, new} for w in shared)
        )
        if kept.counterparty or distinctive:
            targets.setdefault(old, set()).add(new)
    return {old: next(iter(new)) for old, new in targets.items() if len(new) == 1}


def _expense_key(user_id: str, identity: tuple[str, str, str]) -> str:
    return str(uuid.uuid5(KEY_NAMESPACE, "|".join((user_id, *identity))))


def _clustered(spends: Sequence[Spend], shortest: int) -> list[_Occurrence]:
    groups: list[list[Spend]] = []
    for spend in spends:
        first = groups[-1][0].movement.day if groups else None
        if first and (spend.movement.day - first).days < shortest * SAME_PERIOD_SHARE:
            groups[-1].append(spend)
        else:
            groups.append([spend])
    return [_Occurrence(tuple(group)) for group in groups]


def _intervals(occurrences: Sequence[_Occurrence]) -> list[int]:
    return [(b.day - a.day).days for a, b in zip(occurrences, occurrences[1:], strict=False)]


def _cadence(spends: Sequence[Spend]) -> tuple[Frequency | None, list[_Occurrence]]:
    """Return the cadence that fits the payments and the payments of each of its periods."""
    for name, lowest, highest, _ in CADENCES:
        occurrences = _clustered(spends, lowest)
        needed = MIN_LONG_PAYMENTS if name in ("semiannual", "annual") else MIN_PAYMENTS
        if len(occurrences) < needed:
            continue
        gaps = _intervals(occurrences)
        fitting = sum(lowest <= gap <= highest for gap in gaps)
        # Irregular shopping gives periods with all sorts of numbers of payments.
        usual = Counter(len(o.spends) for o in occurrences).most_common(1)[0][1]
        if (
            lowest <= median(gaps) <= highest
            and fitting >= FITTING_SHARE * len(gaps)
            and usual >= FITTING_SHARE * len(occurrences)
        ):
            return name, occurrences
    single = len(spends) == 1 and has_words(movement_text(spends[0].movement), YEARLY_WORDS)
    return ("annual" if single else None), [_Occurrence((s,)) for s in spends]


def _method(movement: CashMovement) -> PaymentMethod:
    text = movement_text(movement)
    # A card statement is paid by the bank, not by card.
    if movement.kind == "card" or (
        has_words(text, CARD_WORDS) and not has_words(text, DIRECT_DEBIT_WORDS)
    ):
        return "card"
    if has_words(text, DIRECT_DEBIT_WORDS):
        return "direct-debit"
    if movement.kind == "transfer" or has_words(text, TRANSFER_WORDS):
        return "transfer"
    return "unknown"


def _purpose(text: str, method: PaymentMethod, *, stable: bool) -> Purpose | None:
    if has_words(text, MORTGAGE_WORDS):
        return "loan"
    if has_words(text, BILL_WORDS):
        return "bill"
    if has_words(text, SUBSCRIPTION_WORDS) or (method == "card" and stable):
        return "subscription"
    return None


def _status(
    treatment: Treatment | None,
    *,
    proposed: bool,
    confidence: Confidence,
    cancelled: bool,
) -> Status | None:
    if treatment == "ignore":
        return "ignored"
    if treatment == "residual":
        return "residual"
    if treatment != "count":
        if not proposed:
            return None
        if confidence == "low":
            return "candidate"
    return "cancelled" if cancelled else "active"


def _item(
    key: str, spends: Sequence[Spend], window: Window, treatment: Treatment | None
) -> ExpenseItem | None:
    """Return what one merchant and concept amounts to, or ``None`` when it is just spending."""
    cadence, occurrences = _cadence(spends)
    in_window = [o for o in occurrences if o.day >= window.start]
    amounts = [o.amount for o in in_window or occurrences]
    # One payment in the window says nothing about variation: compare the earlier ones too.
    compared = amounts if len(amounts) > 1 else [o.amount for o in occurrences]
    stable = max(compared) - min(compared) <= MAX_VARIATION * max(compared)
    last = spends[-1].movement
    text = movement_text(last)
    method = _method(last)
    named = _purpose(text, method, stable=stable)
    unidentified = named is None and cadence is not None and stable and method != "card"
    purpose: Purpose | None = "bill" if unidentified else named
    proposed = cadence is not None and (purpose is not None or len(spends) == 1)
    confidence: Confidence = "low"
    if cadence and named and len(occurrences) >= MIN_LONG_PAYMENTS and not window.stale:
        gaps = _intervals(occurrences)
        lowest, highest = next((low, high) for n, low, high, _ in CADENCES if n == cadence)
        clean = all(lowest <= gap <= highest for gap in gaps)
        confidence = "high" if len(occurrences) >= HIGH_PAYMENTS and clean else "medium"
    age = (window.end - last.day).days
    cancelled = cadence is not None and age > CANCELLED_PERIODS * PERIOD_DAYS[cadence]
    status = _status(
        treatment,
        proposed=proposed,
        confidence=confidence,
        cancelled=cancelled,
    )
    observed = sum((s.net_eur for s in spends if s.movement.day >= window.start), Decimal(0))
    # An old service that no longer charges is history, not something to show.
    if status is None or (not observed and (cadence is None or cancelled)):
        return None
    review: tuple[tuple[bool, ExpenseReview], ...] = (
        (unidentified, "unidentified-purpose"),
        (purpose == "loan", "unknown-loan-terms"),
        (any(len(o.spends) > 1 for o in occurrences) and cadence is not None,
         "possible-several-contracts"),
    )  # fmt: skip
    return ExpenseItem(
        key=key,
        label=last.counterparty or last.concept,
        purpose=purpose,
        method=method,
        cadence=cadence,
        status=status,
        confidence=confidence,
        review=tuple(reason for applies, reason in review if applies),
        amount=amounts[-1] if stable else cents(sum(amounts, Decimal(0)) / len(amounts)),
        observed=observed,
        first_payment=spends[0].movement.day,
        last_payment=last.day,
        movement_ids=tuple(s.movement.id for s in spends),
    )


def _covered_months(window: Window) -> int:
    return month_index(window.end) - month_index(window.start) + 1


def estimate_expenses(
    reconciliation: Reconciliation, user_id: str, treatments: Mapping[str, Treatment]
) -> ExpenseEstimate:
    """Split the eligible spending of the window into recurring expenses and the residual.

    Args:
        reconciliation: The reconciled outflows of one user.
        user_id: Owner of the movements, part of every expense key.
        treatments: What the user decided about each expense key.

    Returns:
        The recurring expenses, the candidates to review and the residual spending.
    """
    window = reconciliation.window
    if window is None:
        return ExpenseEstimate(None, (), None, complete=True)
    start = first_day(month_index(window.start) - HISTORY_MONTHS)
    history = sorted(
        (
            s
            for s in reconciliation.spending
            if start <= s.movement.day <= window.end and s.net_eur > 0
        ),
        key=lambda s: (s.movement.day, s.movement.id),
    )
    groups: dict[tuple[str, str, str], list[Spend]] = {}
    outflows = [s.movement for s in reconciliation.spending]
    outflows += [e.movement for e in reconciliation.excluded]  # the dropped copies too
    aliases = _identity_aliases(
        reconciliation.duplicates, [*outflows, *reconciliation.missing_rate]
    )
    for spend in history:
        # A card statement is a bundle of purchases, and a blank concept names nothing.
        identity = _identity(spend.movement)
        identity = aliases.get(identity, identity)
        if not spend.flags and any(identity[:2]):
            groups.setdefault(identity, []).append(spend)
    items = []
    for identity, spends in groups.items():
        key = _expense_key(user_id, identity)
        if item := _item(key, spends, window, treatments.get(key)):
            items.append(item)
    total = sum((s.net_eur for s in history if s.movement.day >= window.start), Decimal(0))
    apart: tuple[Status, ...] = ("active", "cancelled", "ignored")
    residual = total - sum((i.observed for i in items if i.status in apart), Decimal(0))
    months = _covered_months(window)
    return ExpenseEstimate(
        window=window,
        items=tuple(sorted(items, key=lambda i: (-i.observed, i.key))),
        residual=Residual(
            observed=residual,
            annual=cents(residual / months * 12),
            confidence="low" if months < MIN_RESIDUAL_MONTHS or window.stale else "medium",
        ),
        complete=not any(window.start <= m.day <= window.end for m in reconciliation.missing_rate),
    )
