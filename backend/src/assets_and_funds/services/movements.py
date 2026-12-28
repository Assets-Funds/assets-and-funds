"""Booked movements and the helpers to read and match them. Pure: no database and no I/O."""

import re
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from assets_and_funds.services.classifier import plain_text

WINDOW_MONTHS = 12
COMPLETE_END_DAY = 25  # a month whose last movement is this late is taken as complete
COMPLETE_START_DAY = 5  # a first month that starts this early is taken as complete
STALE_MONTHS = 3
MATCH_DAYS = 3
NAME_WORD_LENGTH = 3  # shorter words say nothing about a name
REFUND_DAYS = 90
LOOKBACK_MONTHS = 4  # history loaded before the window, for refunds and pay months by default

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
REFUND_WORDS = ("devolucion", "reembolso", "refund", "retrocesion", "anulacion")
LOAN_WORDS = ("prestamo", "hipoteca", "financiacion", "loan")
BONUS_WORDS = ("bonus", "bono", "incentivo", "incentivos", "retribucion variable")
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
class CashMovement:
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
class Window:
    """The period of evidence; ``stale`` when it ended long ago."""

    start: date
    end: date
    stale: bool


def month_index(day: date) -> int:
    """Return the months from year zero to the month of a day."""
    return day.year * 12 + day.month - 1


def first_day(index: int) -> date:
    """Return the first day of a month index."""
    return date(index // 12, index % 12 + 1, 1)


def end_month_index(latest: date, today: date) -> int:
    """Return the index of the last complete month before today."""
    end_month = month_index(latest)
    if latest.day < COMPLETE_END_DAY:
        end_month -= 1
    return min(end_month, month_index(today) - 1)


def history_start(latest: date, today: date, lookback_months: int = LOOKBACK_MONTHS) -> date:
    """Return the first day to load for an estimate, given the latest movement."""
    return first_day(end_month_index(latest, today) - (WINDOW_MONTHS - 1) - lookback_months)


def evidence_window(movements: Sequence[CashMovement], today: date) -> Window | None:
    """Return the period of complete months that movements sorted by day give evidence for."""
    if not movements:
        return None
    first, latest = movements[0].day, movements[-1].day
    end_month = end_month_index(latest, today)
    start_month = end_month - (WINDOW_MONTHS - 1)
    if month_index(first) >= start_month:
        start_month = month_index(first) + (first.day > COMPLETE_START_DAY)
    if start_month > end_month:
        return None
    return Window(
        start=first_day(start_month),
        end=first_day(end_month + 1) - timedelta(days=1),
        stale=month_index(today) - end_month > STALE_MONTHS,
    )


def words(*texts: str | None) -> str:
    """Return the plain words of the texts, padded by spaces."""
    joined = plain_text(" ".join(t for t in texts if t))
    return f" {' '.join(re.findall(r'[a-z0-9]+', joined))} "


def long_words(*texts: str | None) -> set[str]:
    """Return the words that can name something: letters only, and not too short."""
    return {w for w in words(*texts).split() if len(w) >= NAME_WORD_LENGTH and w.isalpha()}


def movement_text(movement: CashMovement) -> str:
    """Return the words of the concept and counterparty of a movement."""
    return words(movement.concept, movement.counterparty)


def has_words(text: str, phrases: Iterable[str]) -> bool:
    """Tell whether a text from ``words`` contains any of the given words or phrases."""
    return any(f" {word} " in text for word in phrases)


def payer_key(movement: CashMovement) -> str:
    """Return the normalised payer of a movement, from the counterparty or else the concept."""
    named = bool(movement.counterparty)
    raw = movement.counterparty if named else movement.concept
    text = words(re.sub(r"\d", " ", raw or ""))
    if not named:
        for word in CONCEPT_NOISE:
            while f" {word} " in text:
                text = text.replace(f" {word} ", " ")
    key = text.strip()
    while suffix := next((s for s in LEGAL_SUFFIXES if f" {key}".endswith(f" {s}")), None):
        key = key.removesuffix(suffix).strip()
    return key


def match_pairs(
    candidates: Iterable[tuple[tuple[object, ...], CashMovement, CashMovement]],
) -> list[tuple[CashMovement, CashMovement]]:
    """Pair ranked candidates one to one: best rank first, each movement only once."""
    used: set[str] = set()
    pairs = []
    for _, one, other in sorted(candidates, key=lambda c: (c[0], c[1].id, c[2].id)):
        if one.id not in used and other.id not in used:
            used |= {one.id, other.id}
            pairs.append((one, other))
    return pairs


def days_apart(one: CashMovement, other: CashMovement) -> int:
    """Return the days between two movements."""
    return abs((one.day - other.day).days)


def can_refund(inflow: CashMovement, outflow: CashMovement) -> bool:
    """Tell whether an inflow can give back an outflow by currency, amount and time."""
    return (
        outflow.currency == inflow.currency
        and -outflow.amount >= inflow.amount
        and 0 <= (inflow.day - outflow.day).days <= REFUND_DAYS
    )


def split_duplicates(
    movements: Sequence[CashMovement],
) -> tuple[list[CashMovement], list[tuple[CashMovement, CashMovement]]]:
    """Return the movements kept and the (dropped, kept) pair of each duplicate."""
    by_value: dict[tuple[str, Decimal, str], list[CashMovement]] = {}
    for m in movements:
        by_value.setdefault((m.provider_id, m.amount, m.currency), []).append(m)
    pairs = match_pairs(
        # Between equal amounts and days, the copies with more words in common are paired.
        ((days_apart(a, b), -_shared_words(a, b), a.day), a, b)
        for group in by_value.values()
        for index, a in enumerate(group)
        for b in group[index + 1 :]
        if a.source_channel != b.source_channel and days_apart(a, b) <= MATCH_DAYS
    )
    duplicates = [_dropped_first(*pair) for pair in pairs]
    dropped_ids = {dropped.id for dropped, _ in duplicates}
    return [m for m in movements if m.id not in dropped_ids], duplicates


def _shared_words(one: CashMovement, other: CashMovement) -> int:
    return len(set(movement_text(one).split()) & set(movement_text(other).split()))


def _dropped_first(one: CashMovement, other: CashMovement) -> tuple[CashMovement, CashMovement]:
    # The copy that names the payer is kept.
    def rank(m: CashMovement) -> tuple[bool, bool]:
        return bool(m.counterparty), m.source_channel == "psd2"

    return (one, other) if rank(one) <= rank(other) else (other, one)


def payer_aliases(
    duplicates: Sequence[tuple[CashMovement, CashMovement]],
    key_of: Callable[[CashMovement], str] = payer_key,
) -> dict[str, str]:
    """Map the payer read from a concept to the named one, as seen in both copies of a movement.

    A concept that points to several payers says nothing and is left as it is.
    """
    named: dict[str, set[str]] = {}
    for dropped, kept in duplicates:
        if not dropped.counterparty and kept.counterparty and (key := key_of(dropped)):
            named.setdefault(key, set()).add(key_of(kept))
    return {key: next(iter(found)) for key, found in named.items() if len(found) == 1}


def paired_own_transfers(
    movements: Sequence[CashMovement],
) -> list[tuple[CashMovement, CashMovement]]:
    """Return the (outflow, inflow) pairs that move money between two accounts."""
    outflows: dict[tuple[Decimal, str], list[CashMovement]] = {}
    for m in movements:
        if m.amount < 0:
            outflows.setdefault((-m.amount, m.currency), []).append(m)
    pairs = match_pairs(
        (
            (has_words(movement_text(inflow), PAYROLL_WORDS), days_apart(inflow, out), inflow.day),
            inflow,
            out,
        )
        for inflow in movements
        if inflow.amount > 0
        for out in outflows.get((inflow.amount, inflow.currency), [])
        if out.account_id != inflow.account_id and days_apart(inflow, out) <= MATCH_DAYS
    )
    return [(out, inflow) for inflow, out in pairs]


def ordered_ids(movements: Iterable[CashMovement]) -> tuple[str, ...]:
    """Return the ids of the movements by day and id."""
    return tuple(m.id for m in sorted(movements, key=lambda m: (m.day, m.id)))
