"""Estimate annual pay and other income from booked movements. Pure: no database and no I/O."""

import re
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from statistics import median
from typing import Literal, get_args

from assets_and_funds.services.classifier import plain_text
from assets_and_funds.services.valuation import cents

SourceKind = Literal["base-salary", "variable-pay", "other-income"]
Confidence = Literal["low", "medium", "high"]
ReviewReason = Literal[
    "short-history",
    "stale-history",
    "instalments-unconfirmed",
    "multiple-employers",
    "unidentified-payer",
    "partial-pay",
    "possible-payroll",
    "missing-rate",
]
ExclusionReason = Literal[
    "duplicate",
    "own-transfer",
    "investment-income",
    "refund",
    "loan-proceeds",
    "investment-sale",
    "peer-transfer",
    "one-off",
    "irregular",
    "ended",
    "insufficient-history",
    "missing-rate",
]

WINDOW_MONTHS = 12
COMPLETE_END_DAY = 25  # a month whose last movement is this late is taken as complete
COMPLETE_START_DAY = 5  # a first month that starts this early is taken as complete
STALE_MONTHS = 3
MATCH_DAYS = 3
REFUND_DAYS = 90
EARLY_PAY_DAY = 5  # pay this early in a month may belong to the month before
LATE_PAY_DAYS = 3  # pay in the last days of a month may belong to the month after
REFERENCE_MONTHS = 2  # months on each side that set the usual pay of a month
LOOKBACK_MONTHS = 4  # history loaded before the window, for refunds and pay months
LOWEST_REGULAR = Decimal("0.75")
HIGHEST_REGULAR = Decimal("1.35")
LOWEST_EXTRA = Decimal("0.6")
HIGHEST_EXTRA = Decimal("1.4")
EXTRA_MONTHS = (6, 7, 12)
MAX_EXTRAS = 2
BASE_PAYMENTS = 3
MIN_REGULAR = 2
MIN_OTHER_MONTHS = 3
SHORT_MONTHS = 6
MAX_SPREAD = Decimal("0.25")
PERIODS_BY_GAP: dict[float, int] = {1: 12, 3: 4}  # months between payments: per year

PAYROLL_WORDS = (
    "nomina",
    "nominas",
    "salario",
    "sueldo",
    "haberes",
    "payroll",
    "salary",
    "paga extra",
)
OVERTIME_WORDS = ("hora extra", "horas extra")
BONUS_WORDS = ("bonus", "bono", "incentivo", "incentivos", "retribucion variable")
REFUND_WORDS = ("devolucion", "reembolso", "refund", "retrocesion", "anulacion")
LOAN_WORDS = ("prestamo", "hipoteca", "financiacion", "loan")
SALE_WORDS = ("venta", "rescate", "valores", "acciones", "fondo", "fondos", "etf")
MONTH_NAMES = (
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "setiembre",
    "octubre",
    "noviembre",
    "diciembre",
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
)
# "extra" goes too: "nomina extra junio" must not become a payer of its own.
CONCEPT_NOISE = (
    *PAYROLL_WORDS,
    *BONUS_WORDS,
    *MONTH_NAMES,
    "transferencia",
    "abono",
    "de",
    "extra",
    "hora",
    "horas",
)
LEGAL_SUFFIXES = ("s l u", "s a u", "s l", "s a", "slu", "sau", "sl", "sa")


@dataclass(frozen=True)
class IncomeMovement:
    """A booked movement. ``amount_eur`` is ``None`` when there is no exchange rate."""

    id: str
    account_id: str
    provider_id: str
    source_channel: str
    day: date
    amount: Decimal
    currency: str
    concept: str
    counterparty: str | None
    kind: str
    amount_eur: Decimal | None


@dataclass(frozen=True)
class Source:
    """One estimated annual income with the evidence behind it."""

    kind: SourceKind
    payer: str | None
    instalments: Literal[12, 14] | None
    annual_net: Decimal
    coverage_start: date
    coverage_end: date
    confidence: Confidence
    review: tuple[ReviewReason, ...]
    movement_ids: tuple[str, ...]


@dataclass(frozen=True)
class Exclusion:
    """Inflows left out of every source for one reason."""

    reason: ExclusionReason
    movement_ids: tuple[str, ...]


@dataclass(frozen=True)
class Estimate:
    """The estimated sources and exclusions over the evidence period."""

    coverage_start: date | None
    coverage_end: date | None
    sources: tuple[Source, ...]
    exclusions: tuple[Exclusion, ...]


@dataclass(frozen=True)
class _Window:
    start: date
    end: date
    stale: bool


@dataclass(frozen=True)
class _Payment:
    movement: IncomeMovement
    amount: Decimal  # EUR
    month: int  # the month the money is for: the pay month of a payslip
    earlier: tuple[IncomeMovement, ...] = ()  # the other payments added into this one


@dataclass(frozen=True)
class _Extra:
    payment: _Payment
    amount: Decimal  # the whole payment, or the excess of a split one
    reference: Decimal  # the usual pay around its month


Excluded = list[tuple[ExclusionReason, IncomeMovement]]


def _month_index(day: date) -> int:
    return day.year * 12 + day.month - 1


def _first_day(month_index: int) -> date:
    return date(month_index // 12, month_index % 12 + 1, 1)


def _end_month(latest: date, today: date) -> int:
    end_month = _month_index(latest)
    if latest.day < COMPLETE_END_DAY:
        end_month -= 1
    return min(end_month, _month_index(today) - 1)


def history_start(latest: date, today: date) -> date:
    """Return the first day to load for an estimate, given the latest movement."""
    return _first_day(_end_month(latest, today) - (WINDOW_MONTHS - 1) - LOOKBACK_MONTHS)


def _window(movements: Sequence[IncomeMovement], today: date) -> _Window | None:
    if not movements:
        return None
    first, latest = movements[0].day, movements[-1].day
    end_month = _end_month(latest, today)
    start_month = end_month - (WINDOW_MONTHS - 1)
    if _month_index(first) >= start_month:
        start_month = _month_index(first) + (first.day > COMPLETE_START_DAY)
    if start_month > end_month:
        return None
    return _Window(
        start=_first_day(start_month),
        end=_first_day(end_month + 1) - timedelta(days=1),
        stale=_month_index(today) - end_month > STALE_MONTHS,
    )


def _words(*texts: str | None) -> str:
    joined = plain_text(" ".join(t for t in texts if t))
    return f" {' '.join(re.findall(r'[a-z0-9]+', joined))} "


def _text(movement: IncomeMovement) -> str:
    return _words(movement.concept, movement.counterparty)


def _has(text: str, words: Iterable[str]) -> bool:
    return any(f" {word} " in text for word in words)


def _payer_key(movement: IncomeMovement) -> str:
    named = bool(movement.counterparty)
    raw = movement.counterparty if named else movement.concept
    text = _words(re.sub(r"\d", " ", raw or ""))
    if not named:
        for word in CONCEPT_NOISE:
            while f" {word} " in text:
                text = text.replace(f" {word} ", " ")
    key = text.strip()
    while suffix := next((s for s in LEGAL_SUFFIXES if f" {key}".endswith(f" {s}")), None):
        key = key.removesuffix(suffix).strip()
    return key


def _match(
    candidates: Iterable[tuple[tuple[object, ...], IncomeMovement, IncomeMovement]],
) -> list[tuple[IncomeMovement, IncomeMovement]]:
    # Greedy one to one: the best ranked pair first, and each movement only once.
    used: set[str] = set()
    pairs = []
    for _, one, other in sorted(candidates, key=lambda c: (c[0], c[1].id, c[2].id)):
        if one.id not in used and other.id not in used:
            used |= {one.id, other.id}
            pairs.append((one, other))
    return pairs


def _days_apart(one: IncomeMovement, other: IncomeMovement) -> int:
    return abs((one.day - other.day).days)


def _split_duplicates(
    movements: Sequence[IncomeMovement],
) -> tuple[list[IncomeMovement], list[tuple[IncomeMovement, IncomeMovement]]]:
    """Return the movements kept and the (dropped, kept) pair of each duplicate."""
    by_value: dict[tuple[str, Decimal, str], list[IncomeMovement]] = {}
    for m in movements:
        by_value.setdefault((m.provider_id, m.amount, m.currency), []).append(m)
    pairs = _match(
        ((_days_apart(a, b), a.day), a, b)
        for group in by_value.values()
        for index, a in enumerate(group)
        for b in group[index + 1 :]
        if a.source_channel != b.source_channel and _days_apart(a, b) <= MATCH_DAYS
    )
    duplicates = [_dropped_first(*pair) for pair in pairs]
    dropped_ids = {dropped.id for dropped, _ in duplicates}
    return [m for m in movements if m.id not in dropped_ids], duplicates


def _dropped_first(
    one: IncomeMovement, other: IncomeMovement
) -> tuple[IncomeMovement, IncomeMovement]:
    # The copy that names the payer is kept.
    def rank(m: IncomeMovement) -> tuple[bool, bool]:
        return bool(m.counterparty), m.source_channel == "psd2"

    return (one, other) if rank(one) <= rank(other) else (other, one)


def _payer_aliases(duplicates: Sequence[tuple[IncomeMovement, IncomeMovement]]) -> dict[str, str]:
    """Map the payer read from a concept to the named one, as seen in both copies of a movement.

    A concept that points to several payers says nothing and is left as it is.
    """
    named: dict[str, set[str]] = {}
    for dropped, kept in duplicates:
        if not dropped.counterparty and kept.counterparty and (key := _payer_key(dropped)):
            named.setdefault(key, set()).add(_payer_key(kept))
    return {key: next(iter(found)) for key, found in named.items() if len(found) == 1}


def _paired_own_transfers(movements: Sequence[IncomeMovement]) -> set[str]:
    outflows: dict[tuple[Decimal, str], list[IncomeMovement]] = {}
    for m in movements:
        if m.amount < 0:
            outflows.setdefault((-m.amount, m.currency), []).append(m)
    pairs = _match(
        ((_has(_text(inflow), PAYROLL_WORDS), _days_apart(inflow, out), inflow.day), inflow, out)
        for inflow in movements
        if inflow.amount > 0
        for out in outflows.get((inflow.amount, inflow.currency), [])
        if out.account_id != inflow.account_id and _days_apart(inflow, out) <= MATCH_DAYS
    )
    return {inflow.id for inflow, _ in pairs}


def _is_refunded_purchase(inflow: IncomeMovement, outflows: Sequence[IncomeMovement]) -> bool:
    key = _payer_key(inflow)
    return bool(key) and any(
        out.currency == inflow.currency
        and -out.amount >= inflow.amount
        and 0 <= (inflow.day - out.day).days <= REFUND_DAYS
        and _payer_key(out) == key
        for out in outflows
    )


def _outcome(
    inflow: IncomeMovement,
    *,
    own_tokens: set[str],
    paired: set[str],
    employers: set[str],
    outflows: Sequence[IncomeMovement],
) -> ExclusionReason | Literal["payroll", "candidate"]:
    text = _text(inflow)
    named = _words(inflow.counterparty).split()
    if (
        inflow.id in paired
        or (len(own_tokens) >= 2 and own_tokens <= set(named))
        or _has(text, ("traspaso",))
    ):
        return "own-transfer"
    if _has(text, PAYROLL_WORDS) or (
        _has(text, BONUS_WORDS) and bool(inflow.counterparty) and _payer_key(inflow) in employers
    ):
        return "payroll"
    if inflow.kind in ("dividend", "interest"):
        return "investment-income"
    if (
        inflow.kind in ("tax", "card")
        or _has(text, REFUND_WORDS)
        or _is_refunded_purchase(inflow, outflows)
    ):
        return "refund"
    if _has(text, LOAN_WORDS):
        return "loan-proceeds"
    if _has(text, SALE_WORDS):
        return "investment-sale"
    if _has(text, ("bizum",)):
        return "peer-transfer"
    return "candidate"


def _ordered(movements: Iterable[IncomeMovement]) -> tuple[str, ...]:
    return tuple(m.id for m in sorted(movements, key=lambda m: (m.day, m.id)))


def _payer_name(payments: Sequence[_Payment]) -> str | None:
    return next(
        (p.movement.counterparty for p in reversed(payments) if p.movement.counterparty), None
    )


def _reviews(*flags: tuple[bool, ReviewReason]) -> tuple[ReviewReason, ...]:
    return tuple(reason for applies, reason in flags if applies)


def _says_extra(payment: _Payment) -> bool:
    text = _text(payment.movement)
    return _has(text, ("extra",)) and not _has(text, OVERTIME_WORDS)


def _is_bonus(payment: _Payment) -> bool:
    return _has(_text(payment.movement), BONUS_WORDS)


def _assign_pay_months(
    payments: Sequence[_Payment], *, first_month: int, running_month: int
) -> list[_Payment]:
    """Move payslips of regular size paid around a month boundary to the month they pay."""
    ordinary = [p for p in payments if not _is_bonus(p)]
    if not ordinary:
        return list(payments)
    reference = median(p.amount for p in ordinary)
    regular = [
        p
        for p in sorted(ordinary, key=lambda p: (p.movement.day, p.movement.id))
        if not _says_extra(p)
        and LOWEST_REGULAR * reference <= p.amount <= HIGHEST_REGULAR * reference
    ]
    by_month: dict[int, list[_Payment]] = {}
    for p in regular:
        by_month.setdefault(p.month, []).append(p)
    occupied = set(by_month)
    moved: dict[str, int] = {}
    for month, found in sorted(by_month.items()):
        earliest, latest = found[0], found[-1]
        several = len(found) > 1
        before, after = month - 1, month + 1
        if (
            (several or month == running_month)
            and earliest.movement.day.day <= EARLY_PAY_DAY
            and before >= first_month
            and before not in occupied
        ):
            moved[earliest.movement.id] = before
            occupied.add(before)
        elif (
            several
            and latest.movement.day > _first_day(after) - timedelta(days=LATE_PAY_DAYS + 1)
            and after not in occupied
            # Only a payer that usually pays early brings pay forward; else it is an extra.
            and median(p.movement.day.day for p in regular if p is not latest) <= EARLY_PAY_DAY
        ):
            moved[latest.movement.id] = after
            occupied.add(after)
    return [replace(p, month=moved.get(p.movement.id, p.month)) for p in payments]


def _paid_in_parts(payments: Sequence[_Payment]) -> bool:
    """Tell whether most months hold more than one payment that is not labelled extra."""
    counts = Counter(p.month for p in payments if not _says_extra(p))
    return 2 * sum(n > 1 for n in counts.values()) > len(counts)


def _join_parts(payments: Sequence[_Payment]) -> list[_Payment]:
    """Add up the payments of each month; the ones labelled extra stay apart."""
    by_month: dict[int, list[_Payment]] = {}
    for p in payments:
        if not _says_extra(p):
            by_month.setdefault(p.month, []).append(p)
    joined = [
        replace(
            found[-1],
            amount=sum((p.amount for p in found), Decimal(0)),
            earlier=tuple(p.movement for p in found[:-1]),
        )
        for found in by_month.values()
    ]
    return joined + [p for p in payments if _says_extra(p)]


def _reference(loaded: Sequence[_Payment], month: int) -> Decimal:
    """Return the usual pay around a month, so that a raise or a cut moves it."""
    return median(p.amount for p in loaded if abs(p.month - month) <= REFERENCE_MONTHS)


def _split_payments(
    payments: Sequence[_Payment], loaded: Sequence[_Payment]
) -> tuple[list[_Payment], list[_Extra], list[_Payment]]:
    """Split pay without bonus words into regular pay, extra items and partial pay.

    ``payments`` are the ones to split; ``loaded`` also holds those around the evidence period,
    which only set the usual pay.
    """
    regulars: list[_Payment] = []
    extras: list[_Extra] = []
    partials: list[_Payment] = []
    for month in sorted({p.month for p in payments}):
        reference = _reference(loaded, month)
        in_month = [p for p in payments if p.month == month]
        closest = min(in_month, key=lambda p: (abs(p.amount - reference), _says_extra(p)))
        extras += [_Extra(p, p.amount, reference) for p in in_month if p is not closest]
        if closest.amount > HIGHEST_REGULAR * reference:
            regulars.append(replace(closest, amount=reference))
            extras.append(_Extra(closest, closest.amount - reference, reference))
        elif closest.amount < LOWEST_REGULAR * reference:
            partials.append(closest)
        else:
            regulars.append(closest)
    return regulars, extras, partials


def _extra_instalments(extras: Sequence[_Extra]) -> list[_Extra]:
    found: list[_Extra] = []
    taken: set[str] = set()
    for extra in sorted(
        extras,
        key=lambda e: (
            not _says_extra(e.payment),
            abs(e.amount - e.reference),
            e.payment.movement.id,
        ),
    ):
        month = extra.payment.month % 12 + 1
        slot = ("december" if month == 12 else "summer") if month in EXTRA_MONTHS else None
        usual_size = (
            LOWEST_EXTRA * extra.reference <= extra.amount <= HIGHEST_EXTRA * extra.reference
        )
        if len(found) < MAX_EXTRAS and slot not in taken:
            if _says_extra(extra.payment) or (slot and usual_size):
                found.append(extra)
                if slot:
                    taken.add(slot)
    return found


def _covers_extra_months(first_month: int, last_month: int) -> bool:
    months = {index % 12 + 1 for index in range(first_month, last_month + 1)}
    return bool(months & {6, 7}) and 12 in months


@dataclass(frozen=True)
class _Employer:
    payments: list[_Payment]
    regulars: list[_Payment]
    extras: list[_Extra]
    partials: list[_Payment]
    bonuses: list[_Payment]


def _employer(
    payments: list[_Payment], loaded: Sequence[_Payment], window: _Window
) -> tuple[_Employer | None, ExclusionReason | None]:
    bonuses = [p for p in payments if _is_bonus(p)]
    ordinary = [p for p in payments if not _is_bonus(p)]
    around = [p for p in loaded if not _is_bonus(p)]
    if _paid_in_parts(around):
        ordinary, around = _join_parts(ordinary), _join_parts(around)
    regulars, extras, partials = _split_payments(ordinary, around)
    last_month = _month_index(window.end)
    if not any(p.month >= last_month - 1 for p in regulars):
        return None, "ended"
    if len(regulars) < MIN_REGULAR:
        return None, "insufficient-history"
    return _Employer(payments, regulars, extras, partials, bonuses), None


def _salary_sources(
    employer: _Employer,
    window: _Window,
    *,
    concurrent: bool,
    unidentified: bool,
    missing_rate: bool,
) -> list[Source]:
    first_month = employer.payments[0].month
    last_month = _month_index(window.end)
    months = last_month - first_month + 1
    found = _extra_instalments(employer.extras)
    instalments: Literal[12, 14] | None = None
    if len(found) == MAX_EXTRAS:
        instalments = 14
    elif not found and _covers_extra_months(first_month, last_month):
        instalments = 12
    review = _reviews(
        (months < SHORT_MONTHS, "short-history"),
        (window.stale, "stale-history"),
        (instalments is None, "instalments-unconfirmed"),
        (concurrent, "multiple-employers"),
        (unidentified, "unidentified-payer"),
        (bool(employer.partials), "partial-pay"),
        (missing_rate, "missing-rate"),
    )
    confidence: Confidence = "low"
    if window.stale or missing_rate:
        confidence = "low"
    elif instalments and months >= WINDOW_MONTHS and not review:
        confidence = "high"
    elif instalments and months >= SHORT_MONTHS:
        confidence = "medium"
    base = median(p.amount for p in employer.regulars[-BASE_PAYMENTS:])
    variable = [e for e in employer.extras if e not in found]
    others = [(p.movement, p.amount) for p in employer.bonuses]
    others += [(e.payment.movement, e.amount) for e in variable]
    base_movements = [
        m for p in (*employer.regulars, *employer.partials) for m in (p.movement, *p.earlier)
    ]
    base_movements += [e.payment.movement for e in found]
    start = _first_day(first_month)
    name = _payer_name(employer.payments)
    sources = [
        Source(
            kind="base-salary",
            payer=name,
            instalments=instalments,
            annual_net=cents(base * 12 + sum((e.amount for e in found), Decimal(0))),
            coverage_start=start,
            coverage_end=window.end,
            confidence=confidence,
            review=review,
            movement_ids=_ordered({m.id: m for m in base_movements}.values()),
        )
    ]
    if others:
        sources.append(
            Source(
                kind="variable-pay",
                payer=name,
                instalments=None,
                annual_net=cents(sum((amount for _, amount in others), Decimal(0))),
                coverage_start=start,
                coverage_end=window.end,
                confidence=(
                    "medium"
                    if months >= WINDOW_MONTHS and not (window.stale or missing_rate)
                    else "low"
                ),
                review=_reviews(
                    (months < WINDOW_MONTHS, "short-history"),
                    (window.stale, "stale-history"),
                    (concurrent, "multiple-employers"),
                    (unidentified, "unidentified-payer"),
                    (missing_rate, "missing-rate"),
                ),
                # A split payment is also in the base; only its excess is counted here.
                movement_ids=_ordered(movement for movement, _ in others),
            )
        )
    return sources


def _payroll(
    by_payer: dict[str, list[_Payment]],
    loaded: dict[str, list[_Payment]],
    window: _Window,
    missing: set[str],
) -> tuple[list[Source], Excluded]:
    employers: dict[str, _Employer] = {}
    excluded: Excluded = []
    for payer, payments in sorted(by_payer.items()):
        employer, reason = _employer(payments, loaded[payer], window)
        if employer:
            employers[payer] = employer
        elif reason:
            excluded += [(reason, p.movement) for p in payments]
    sources = [
        source
        for payer, employer in employers.items()
        for source in _salary_sources(
            employer,
            window,
            concurrent=len(employers) > 1,
            unidentified=not payer,
            missing_rate=payer in missing,
        )
    ]
    return sources, excluded


def _other_source(
    payments: list[_Payment], window: _Window, *, unidentified: bool, missing_rate: bool
) -> tuple[Source | None, ExclusionReason | None]:
    totals: dict[int, Decimal] = {}
    for p in payments:
        totals[p.month] = totals.get(p.month, Decimal(0)) + p.amount
    months_paid = sorted(totals)
    if len(months_paid) < MIN_OTHER_MONTHS:
        return None, "one-off"
    gap = median(b - a for a, b in zip(months_paid, months_paid[1:], strict=False))
    periods = PERIODS_BY_GAP.get(gap)
    if periods is None:
        return None, "irregular"
    last_month = _month_index(window.end)
    if last_month - months_paid[-1] > gap + 1:
        return None, "ended"
    typical = median(totals.values())
    doubtful = window.stale or missing_rate
    months = last_month - months_paid[0] + 1
    spread = (max(totals.values()) - min(totals.values())) / typical
    return Source(
        kind="other-income",
        payer=_payer_name(payments),
        instalments=None,
        annual_net=cents(typical * periods),
        coverage_start=_first_day(months_paid[0]),
        coverage_end=window.end,
        confidence=(
            "medium" if months >= SHORT_MONTHS and spread <= MAX_SPREAD and not doubtful else "low"
        ),
        review=_reviews(
            (window.stale, "stale-history"),
            (unidentified, "unidentified-payer"),
            (periods == PERIODS_BY_GAP[1], "possible-payroll"),
            (missing_rate, "missing-rate"),
        ),
        movement_ids=_ordered(p.movement for p in payments),
    ), None


def _other_income(
    by_payer: dict[str, list[_Payment]], window: _Window, missing: set[str]
) -> tuple[list[Source], Excluded]:
    sources: list[Source] = []
    excluded: Excluded = []
    for payer, payments in sorted(by_payer.items()):
        source, reason = _other_source(
            payments, window, unidentified=not payer, missing_rate=payer in missing
        )
        if source:
            sources.append(source)
        elif reason:
            excluded += [(reason, p.movement) for p in payments]
    return sources, excluded


def _exclusions(excluded: Excluded) -> tuple[Exclusion, ...]:
    return tuple(
        Exclusion(reason, _ordered(found))
        for reason in get_args(ExclusionReason)
        if (found := [m for r, m in excluded if r == reason])
    )


def estimate_income(
    movements: Sequence[IncomeMovement], own_name: str | None, today: date
) -> Estimate:
    """Estimate the annual net pay and other income behind the booked movements.

    Args:
        movements: Booked movements of one user, inflows and outflows, in any order.
        own_name: Name of the user, to tell their own transfers apart.
        today: Day of the estimate; its month is never part of the evidence.

    Returns:
        The evidence period, the estimated sources and the excluded inflows of the period.
    """
    ordered = sorted(movements, key=lambda m: (m.day, m.id))
    window = _window(ordered, today)
    if window is None:
        return Estimate(None, None, (), ())
    kept, duplicates = _split_duplicates(ordered)

    def in_window(movement: IncomeMovement) -> bool:
        return window.start <= movement.day <= window.end

    excluded: Excluded = [("duplicate", m) for m, _ in duplicates if m.amount > 0 and in_window(m)]
    aliases = _payer_aliases(duplicates)

    def payer_of(movement: IncomeMovement) -> str:
        key = _payer_key(movement)
        return key if movement.counterparty else aliases.get(key, key)

    paired = _paired_own_transfers(kept)
    outflows = [m for m in kept if m.amount < 0]
    employers = {payer_of(m) for m in kept if m.amount > 0 and _has(_text(m), PAYROLL_WORDS)}
    own_tokens = set(_words(own_name).split())
    # Every loaded inflow is classified: pay outside the window decides the pay months.
    outcomes = [
        (
            m,
            _outcome(
                m,
                own_tokens=own_tokens,
                paired=paired,
                employers=employers,
                outflows=outflows,
            ),
        )
        for m in kept
        if m.amount > 0
    ]
    identified = {
        payer_of(m) for m, outcome in outcomes if outcome == "payroll" and in_window(m)
    } - {""}
    payslips: dict[str, list[_Payment]] = {}
    other: dict[str, list[_Payment]] = {}
    missing: set[str] = set()
    for movement, outcome in outcomes:
        if outcome != "payroll" and outcome != "candidate":
            if in_window(movement):
                excluded.append((outcome, movement))
            continue
        key = payer_of(movement)
        if outcome == "payroll" and not key and len(identified) == 1:
            (key,) = identified
        if movement.amount_eur is None:
            if in_window(movement):
                excluded.append(("missing-rate", movement))
                missing.add(key)
        elif outcome == "payroll" or in_window(movement):
            group = payslips if outcome == "payroll" else other
            payment = _Payment(movement, movement.amount_eur, _month_index(movement.day))
            group.setdefault(key, []).append(payment)
    payroll: dict[str, list[_Payment]] = {}
    for key, payments in payslips.items():
        payslips[key] = assigned = _assign_pay_months(
            payments,
            first_month=_month_index(ordered[0].day),
            running_month=_month_index(today),
        )
        in_months = [
            p for p in assigned if _month_index(window.start) <= p.month <= _month_index(window.end)
        ]
        if in_months:
            payroll[key] = sorted(in_months, key=lambda p: (p.month, p.movement.day, p.movement.id))
    salary_sources, salary_excluded = _payroll(payroll, payslips, window, missing)
    other_sources, other_excluded = _other_income(other, window, missing)
    kinds = get_args(SourceKind)
    return Estimate(
        coverage_start=window.start,
        coverage_end=window.end,
        sources=tuple(sorted((*salary_sources, *other_sources), key=lambda s: kinds.index(s.kind))),
        exclusions=_exclusions(excluded + salary_excluded + other_excluded),
    )
