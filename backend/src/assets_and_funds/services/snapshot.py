"""The daily snapshot (fase 3, §6.1): taken once a day, with its real capture time."""

from collections import defaultdict
from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.models import Snapshot
from assets_and_funds.services.valuation import valuate


def breakdown(valuation_items: list[tuple[str, Decimal]]) -> dict[str, Decimal]:
    """Sum EUR values by key."""
    totals: dict[str, Decimal] = defaultdict(Decimal)
    for key, value in valuation_items:
        totals[key] += value
    return dict(totals)


async def ensure_snapshot(session: AsyncSession, now: datetime) -> Snapshot | None:
    """Create today's snapshot unless it exists. A missed day stays a gap; it is never invented.

    Returns:
        The new snapshot, or ``None`` if today already had one.
    """
    day = now.date()
    if await session.scalar(select(Snapshot.id).where(Snapshot.day == day)):
        return None
    v = await valuate(session, now)
    by_class = breakdown(
        [(p.instrument.asset_class, p.value_eur) for p in v.positions]
        + [("cash", a.balance_eur) for a in v.accounts]
    )
    by_provider = breakdown(
        [(p.connection.provider_id, p.value_eur) for p in v.positions]
        + [(a.connection.provider_id, a.balance_eur) for a in v.accounts]
    )
    snapshot = Snapshot(
        day=day,
        captured_at=now,
        total_value_eur=v.total_eur,
        payload={
            "cash_eur": str(v.cash_eur),
            "allocation": {k: str(x) for k, x in by_class.items()},
            "by_provider": {k: str(x) for k, x in by_provider.items()},
            "positions": len(v.positions),
            "warnings": [w.model_dump(mode="json") for w in v.warnings],
        },
    )
    session.add(snapshot)
    await session.flush()
    return snapshot
