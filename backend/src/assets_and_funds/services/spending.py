"""Decide which booked outflows are spending. Pure: no database and no I/O."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from assets_and_funds.services.movements import (
    MATCH_DAYS,
    PAYROLL_WORDS,
    REFUND_WORDS,
    CashMovement,
    Window,
    can_refund,
    days_apart,
    evidence_window,
    has_words,
    movement_text,
    paired_own_transfers,
    payer_aliases,
    payer_key,
    split_duplicates,
    words,
)
from assets_and_funds.services.valuation import cents

ExclusionReason = Literal[
    "duplicate", "own-transfer", "investment", "withholding", "card-settlement"
]
SpendFlag = Literal["unreconciled-card-settlement"]

# The keyword lists are assumptions: there are no real bank concepts to check them against.
INVESTMENT_WORDS = (
    "compra valores",
    "compra de valores",
    "suscripcion fondo",
    "suscripcion fondos",
    "suscripcion de fondo",
    "suscripcion de fondos",
    "plan de pensiones",
    "trading 212",
)
WITHHOLDING_WORDS = ("retencion", "retenciones", "withholding")
INCOME_WORDS = ("interes", "intereses", "dividendo", "dividendos", "interest", "dividend")
CARD_WORDS = ("tarjeta", "tarj", "visa", "mastercard", "card")
SETTLEMENT_WORDS = ("liquidacion", "extracto", "recibo")
SETTLEMENT_PERIOD_DAYS = range(28, 32)
SETTLEMENT_DELAY_DAYS = range(21)  # between the end of the period and the charge
# Words around the merchant in a concept without counterparty.
MERCHANT_NOISE = (*REFUND_WORDS, "compra", "pago")
# A charge that names the instrument of a buy order.
NAME_MATCH_DAYS = 5  # from the order to the charge
NAME_AMOUNT_TOLERANCE = Decimal("0.01")  # of the order amount, for its fees
NAME_WORD_LENGTH = 3  # shorter words say nothing about the instrument


@dataclass(frozen=True)
class Purchase:
    """What a completed buy order took out of the cash of a provider."""

    provider_id: str
    day: date
    amount: Decimal | None  # None when the order says no amount
    currency: str
    name: str  # of the instrument


@dataclass(frozen=True)
class Spend:
    """One outflow that counts as spending, on the day of the purchase."""

    movement: CashMovement
    amount_eur: Decimal  # positive, before refunds
    refunds: tuple[CashMovement, ...] = ()
    flags: tuple[SpendFlag, ...] = ()

    @property
    def refunded_eur(self) -> Decimal:
        """The part given back by the refunds."""
        return sum((r.amount_eur for r in self.refunds if r.amount_eur is not None), Decimal(0))

    @property
    def net_eur(self) -> Decimal:
        """The spending left after the refunds."""
        return self.amount_eur - self.refunded_eur


@dataclass(frozen=True)
class Exclusion:
    """One outflow that the system leaves out of spending."""

    reason: ExclusionReason
    movement: CashMovement


@dataclass(frozen=True)
class Reconciliation:
    """Every loaded outflow in one place; totals are in EUR and cover all of them."""

    window: Window | None
    spending: tuple[Spend, ...]
    excluded: tuple[Exclusion, ...]
    unmatched_refunds: tuple[CashMovement, ...]  # they subtract nothing
    missing_rate: tuple[CashMovement, ...]  # spending without exchange rate, in no total
    duplicates: tuple[tuple[CashMovement, CashMovement], ...]  # (dropped, kept) copies

    @property
    def complete(self) -> bool:
        """Whether every spending outflow is in the totals."""
        return not self.missing_rate

    @property
    def eligible_spending(self) -> Decimal:
        """Spending net of refunds."""
        return sum((s.net_eur for s in self.spending), Decimal(0))

    @property
    def applied_refunds(self) -> Decimal:
        """What the refunds took off the spending."""
        return sum((s.refunded_eur for s in self.spending), Decimal(0))

    @property
    def system_exclusions(self) -> Decimal:
        """The excluded outflows that have an exchange rate."""
        return sum(
            (-e.movement.amount_eur for e in self.excluded if e.movement.amount_eur is not None),
            Decimal(0),
        )


def purchase_of(
    *,
    provider_id: str,
    ordered_on: date,
    quantity: Decimal | None,
    price: Decimal | None,
    cash: Decimal,
    currency: str,
    name: str,
) -> Purchase:
    """Return what a completed buy order paid; its amount is ``None`` when it says none.

    The sign of the provider's ``cash`` is not documented, so only absolute values are used.
    """
    value = quantity * price if quantity is not None and price is not None else cash
    amount = cents(abs(value))
    return Purchase(provider_id, ordered_on, amount or None, currency, name)


def _is_card_purchase(movement: CashMovement) -> bool:
    return movement.kind == "card" and not _is_settlement(movement)


def _name_words(name: str) -> set[str]:
    return {w for w in words(name).split() if len(w) >= NAME_WORD_LENGTH and w.isalpha()}


def _purchase_rank(movement: CashMovement, purchase: Purchase) -> tuple[bool, int, int] | None:
    """Rank how well a charge pays a purchase, the lowest first; ``None`` when it does not."""
    if movement.provider_id != purchase.provider_id or movement.currency != purchase.currency:
        return None
    paid = -movement.amount
    delay = (movement.day - purchase.day).days
    exact = paid == purchase.amount and abs(delay) <= MATCH_DAYS
    shared = len(_name_words(purchase.name) & set(movement_text(movement).split()))
    named = (
        shared > 0
        and 0 <= delay <= NAME_MATCH_DAYS
        and (
            purchase.amount is None
            or abs(paid - purchase.amount) <= purchase.amount * NAME_AMOUNT_TOLERANCE
        )
    )
    return (not exact, -shared, abs(delay)) if exact or named else None


def _matched_purchases(outflows: Sequence[CashMovement], purchases: Sequence[Purchase]) -> set[str]:
    # One to one, the best rank first; orders go by position, as two may be identical.
    candidates = sorted(
        (rank, m.id, index)
        for m in outflows
        for index, p in enumerate(purchases)
        if (rank := _purchase_rank(m, p))
    )
    matched: set[str] = set()
    used: set[int] = set()
    for _, movement_id, index in candidates:
        if movement_id not in matched and index not in used:
            matched.add(movement_id)
            used.add(index)
    return matched


def _is_withholding(movement: CashMovement, incomes: Sequence[CashMovement]) -> bool:
    text = movement_text(movement)
    withheld = has_words(text, WITHHOLDING_WORDS)
    if (withheld or movement.kind == "tax") and has_words(text, INCOME_WORDS):
        return True
    return withheld and any(
        i.account_id == movement.account_id and days_apart(i, movement) <= MATCH_DAYS
        for i in incomes
    )


def _is_settlement(movement: CashMovement) -> bool:
    text = movement_text(movement)
    return has_words(text, CARD_WORDS) and has_words(text, SETTLEMENT_WORDS)


def _settled_purchases(
    settlement: CashMovement,
    purchases: Sequence[CashMovement],
    refunds: Sequence[CashMovement],
) -> list[CashMovement]:
    """Return the card movements of one other account that add up to a settlement.

    A statement may charge the purchases of its period with or without its refunds.
    """
    by_account: dict[str, list[CashMovement]] = {}
    for p in purchases:
        if p.account_id != settlement.account_id and p.currency == settlement.currency:
            by_account.setdefault(p.account_id, []).append(p)
    for found in by_account.values():
        for delay in SETTLEMENT_DELAY_DAYS:
            end = settlement.day - timedelta(days=delay)
            for length in SETTLEMENT_PERIOD_DAYS:
                start = end - timedelta(days=length - 1)
                period = [p for p in found if start <= p.day <= end]
                if not period:
                    continue
                total = sum(p.amount for p in period)
                if total == settlement.amount:
                    return period
                back = [
                    r
                    for r in refunds
                    if r.account_id == period[0].account_id
                    and r.currency == settlement.currency
                    and start <= r.day <= end
                ]
                if back and total + sum(r.amount for r in back) == settlement.amount:
                    return period + back
    return []


def _reconciled_settlements(
    settlements: Sequence[CashMovement],
    purchases: Sequence[CashMovement],
    refunds: Sequence[CashMovement],
) -> set[str]:
    settled: set[str] = set()
    used: set[str] = set()  # a purchase or refund is charged once
    for settlement in settlements:
        found = _settled_purchases(
            settlement,
            [p for p in purchases if p.id not in used],
            [r for r in refunds if r.id not in used],
        )
        if found:
            settled.add(settlement.id)
            used |= {p.id for p in found}
    return settled


def _exclusion_reasons(
    outflows: Sequence[CashMovement],
    *,
    purchases: Sequence[Purchase],
    paired: set[str],
    own_tokens: set[str],
    incomes: Sequence[CashMovement],
    card_refunds: Sequence[CashMovement],
) -> dict[str, ExclusionReason]:
    # Each step only sees what the earlier ones left: that is the precedence.
    reasons: dict[str, ExclusionReason] = {}
    for m in outflows:
        if m.id in paired or _is_own(m, own_tokens):
            reasons[m.id] = "own-transfer"
    left = [m for m in outflows if m.id not in reasons]
    bought = _matched_purchases([m for m in left if not _is_card_purchase(m)], purchases)
    for m in left:
        if m.id in bought or has_words(movement_text(m), INVESTMENT_WORDS):
            reasons[m.id] = "investment"
        elif _is_withholding(m, incomes):
            reasons[m.id] = "withholding"
    # A statement also charges the purchases that another reason already leaves out.
    settled = _reconciled_settlements(
        [m for m in outflows if m.id not in reasons and _is_settlement(m)],
        [m for m in outflows if _is_card_purchase(m)],
        card_refunds,
    )
    return reasons | dict.fromkeys(settled, "card-settlement")


def _is_own(movement: CashMovement, own_tokens: set[str]) -> bool:
    named = set(words(movement.counterparty).split())
    return (len(own_tokens) >= 2 and own_tokens <= named) or has_words(
        movement_text(movement), ("traspaso",)
    )


def _merchant(movement: CashMovement, aliases: Mapping[str, str]) -> str:
    if movement.counterparty:
        return payer_key(movement)
    key = f" {payer_key(movement)} "
    for word in MERCHANT_NOISE:
        key = key.replace(f" {word} ", " ")
    return aliases.get(key.strip(), key.strip())


def _net_refunds(
    spending: Sequence[Spend], inflows: Sequence[CashMovement], aliases: Mapping[str, str]
) -> tuple[tuple[Spend, ...], tuple[CashMovement, ...]]:
    """Return the spending with its refunds, and the refunds that fit no purchase."""
    pending = {s.movement.id: -s.movement.amount for s in spending}
    refunds: dict[str, list[CashMovement]] = {}
    unmatched: list[CashMovement] = []
    merchants = {s.movement.id: _merchant(s.movement, aliases) for s in spending}
    for inflow in inflows:
        merchant = _merchant(inflow, aliases)
        found = [
            s.movement
            for s in spending
            if merchant
            and merchants[s.movement.id] == merchant
            and can_refund(inflow, s.movement)
            and pending[s.movement.id] >= inflow.amount
        ]
        if found:
            # The purchase of exactly that amount, or else the latest one.
            bought = max(found, key=lambda m: (pending[m.id] == inflow.amount, m.day, m.id))
            pending[bought.id] -= inflow.amount
            refunds.setdefault(bought.id, []).append(inflow)
        elif inflow.kind in ("card", "tax") or has_words(movement_text(inflow), REFUND_WORDS):
            unmatched.append(inflow)
    netted = tuple(
        Spend(s.movement, s.amount_eur, tuple(refunds.get(s.movement.id, ())), s.flags)
        for s in spending
    )
    return netted, tuple(unmatched)


def reconcile_outflows(
    movements: Sequence[CashMovement],
    purchases: Sequence[Purchase],
    own_name: str | None,
    today: date,
) -> Reconciliation:
    """Put every booked outflow in one bucket and net the refunds on their purchases.

    Args:
        movements: Booked movements of one user, inflows and outflows, in any order.
        purchases: What the completed buy orders of the user paid.
        own_name: Name of the user, to tell their own transfers apart.
        today: Day of the estimate, which sets the evidence window.

    Returns:
        The spending and the exclusions of all the loaded movements, with the evidence window.
    """
    ordered = sorted(movements, key=lambda m: (m.day, m.id))
    kept, duplicates = split_duplicates(ordered)
    # An equal amount never turns a card purchase into a transfer or an investment.
    pairs = paired_own_transfers([m for m in kept if m.amount > 0 or not _is_card_purchase(m)])
    own_tokens = set(words(own_name).split())
    outflows = [m for m in kept if m.amount < 0]
    incomes = [m for m in kept if m.amount > 0 and m.kind in ("interest", "dividend")]
    reasons = _exclusion_reasons(
        outflows,
        purchases=purchases,
        paired={out.id for out, _ in pairs},
        own_tokens=own_tokens,
        incomes=incomes,
        card_refunds=[
            m
            for m in kept
            if m.amount > 0
            and not _is_settlement(m)  # the payment of a statement is not a refund
            and (m.kind == "card" or has_words(movement_text(m), REFUND_WORDS))
        ],
    )
    excluded = [Exclusion("duplicate", m) for m, _ in duplicates if m.amount < 0]
    excluded += [Exclusion(reasons[m.id], m) for m in outflows if m.id in reasons]
    eligible = [m for m in outflows if m.id not in reasons]
    spending = [
        Spend(
            m,
            -m.amount_eur,
            flags=("unreconciled-card-settlement",) if _is_settlement(m) else (),
        )
        for m in eligible
        if m.amount_eur is not None
    ]
    transferred = {inflow.id for _, inflow in pairs} | {m.id for m in incomes}
    refundable = [
        m
        for m in kept
        if m.amount > 0
        and m.id not in transferred
        and not _is_own(m, own_tokens)
        and not has_words(movement_text(m), PAYROLL_WORDS)
    ]
    netted, unmatched = _net_refunds(spending, refundable, payer_aliases(duplicates))
    return Reconciliation(
        window=evidence_window(ordered, today),
        spending=netted,
        excluded=tuple(sorted(excluded, key=lambda e: (e.movement.day, e.movement.id))),
        unmatched_refunds=unmatched,
        missing_rate=tuple(m for m in eligible if m.amount_eur is None),
        duplicates=tuple(duplicates),
    )
