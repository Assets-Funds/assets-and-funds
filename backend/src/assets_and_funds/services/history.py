"""Pure helpers to rebuild a past net-worth series from transaction files (no I/O)."""

from bisect import bisect_right
from calendar import monthrange
from datetime import date
from decimal import Decimal
from itertools import product

TOLERANCE = Decimal("0.01")


def month_ends(first: date, last: date) -> list[date]:
    """Month-end dates from the month of ``first`` up to the last one before ``last``."""
    days: list[date] = []
    year, month = first.year, first.month
    while (end := date(year, month, monthrange(year, month)[1])) < last:
        days.append(end)
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)  # noqa: PLR2004
    return days


def roll_back(current: Decimal, movements: list[tuple[date, Decimal]], day: date) -> Decimal:
    """Balance at the end of ``day``: the current one minus what moved after it."""
    return current - sum((amount for when, amount in movements if when > day), Decimal(0))


def balance_on(rows: list[tuple[date, Decimal]], day: date) -> Decimal:
    """Running balance after the last row on or before ``day``; ``rows`` oldest first."""
    i = bisect_right([when for when, _ in rows], day)
    return rows[i - 1][1] if i else Decimal(0)


def choose_signs(units: list[Decimal], hints: list[int], target: Decimal) -> list[int]:
    """Pick buy (+1) or sell (-1) for each order so the units end at ``target``.

    An order file does not say the direction. Among the assignments that end at ``target`` and
    never hold a negative amount, take the one that disagrees least with ``hints`` (+1, -1, or
    0 when unknown). Brute force: a fund has a few dozen orders at most.

    Raises:
        ValueError: If no assignment reaches the target.
    """
    best: tuple[int, tuple[int, ...]] | None = None
    for signs in product((1, -1), repeat=len(units)):
        total = Decimal(0)
        for s, u in zip(signs, units, strict=True):
            total += s * u
            if total < -TOLERANCE:
                break
        else:
            if abs(total - target) <= TOLERANCE:
                miss = sum(1 for s, h in zip(signs, hints, strict=True) if h and s != h)
                best = min(best, (miss, signs)) if best else (miss, signs)
    if best is None:
        raise ValueError("no buy/sell assignment reaches the target units")
    return list(best[1])
