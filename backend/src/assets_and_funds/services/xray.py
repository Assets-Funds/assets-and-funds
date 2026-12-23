"""Calculate an auditable portfolio breakdown without guessing missing exposures."""

from collections import defaultdict
from datetime import UTC, datetime
from decimal import ROUND_DOWN, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.errors import ApiError
from assets_and_funds.queries import Scope
from assets_and_funds.repositories.breakdowns import BreakdownRepository
from assets_and_funds.schemas.xray import (
    Bucket,
    Dimension,
    DimensionCoverage,
    Exposure,
    PortfolioXRay,
    XRayCosts,
)
from assets_and_funds.services.valuation import valuate
from assets_and_funds.services.views import eur

DIMENSIONS: tuple[Dimension, ...] = (
    "asset-class",
    "region",
    "country",
    "sector",
    "currency",
    "provider",
)
UNIT = Decimal("0.0001")
ZERO = Decimal(0)
ONE = Decimal(1)


def _rounded_weights(values: dict[str, Decimal], total: Decimal) -> list[Bucket]:
    """Distribute rounding remainders so the returned weights add exactly to one."""
    if not total:
        return []
    exact = {name: amount / total for name, amount in values.items() if amount}
    weights = {name: value.quantize(UNIT, rounding=ROUND_DOWN) for name, value in exact.items()}
    remainder = int((ONE - sum(weights.values(), ZERO)) / UNIT)
    names = sorted(exact, key=lambda name: (-(exact[name] - weights[name]), name))
    for name in names[:remainder]:
        weights[name] += UNIT
    if exact.get("unclassified", ZERO) > 0 and weights["unclassified"] == 0:
        # Keep a visible unknown slice instead of rounding incomplete data to full coverage.
        largest = max(weights, key=weights.__getitem__)
        weights[largest] -= UNIT
        weights["unclassified"] = UNIT
    return [
        Bucket(bucket=name, weight=weight) for name, weight in sorted(weights.items()) if weight
    ]


async def portfolio_xray(session: AsyncSession, user_id: str, scope: Scope) -> PortfolioXRay:
    """Calculate current exposures with per-dimension coverage and the oldest data date."""
    now = datetime.now(UTC)
    valuation = await valuate(session, user_id, now)
    positions = [
        p
        for p in valuation.positions
        if (not scope.provider or p.connection.provider_id == scope.provider)
        and (not scope.account or p.connection.id == scope.account)
    ]
    accounts = [
        a
        for a in valuation.accounts
        if (not scope.provider or a.connection.provider_id == scope.provider)
        and (not scope.account or a.connection.id == scope.account or a.account.id == scope.account)
    ]
    values = [p.value_eur for p in positions] + [a.balance_eur for a in accounts]
    if any(value < 0 for value in values):
        raise ApiError(400, "invalid-state", "X-ray requires non-negative position and cash values")
    total = sum(values, ZERO)
    breakdowns = {
        (b.instrument_id, b.dimension): b
        for b in await BreakdownRepository(session).list_for_user(user_id)
        if b.as_of <= now
    }
    exposures: list[Exposure] = []
    coverage: list[DimensionCoverage] = []
    for dimension in DIMENSIONS:
        amounts: dict[str, Decimal] = defaultdict(Decimal)
        dates: list[datetime] = []
        for p in positions:
            breakdown = breakdowns.get((p.instrument.id, dimension))
            if dimension == "provider":
                allocations = {p.connection.provider_id: ONE}
                dates.append(p.position.as_of)
            elif breakdown:
                allocations = {k: Decimal(v) for k, v in breakdown.buckets.items()}
                dates.append(breakdown.as_of)
            elif dimension == "asset-class" and p.instrument.kind == "stock":
                allocations = {"equity": ONE}
                dates.append(p.position.as_of)
            else:
                allocations = {}
            for bucket, weight in allocations.items():
                amounts[bucket] += p.value_eur * weight
            amounts["unclassified"] += p.value_eur * (ONE - sum(allocations.values(), ZERO))
        for a in accounts:
            bucket = {
                "asset-class": "cash",
                "currency": a.account.currency,
                "provider": a.connection.provider_id,
            }.get(dimension, "unclassified")
            amounts[bucket] += a.balance_eur
            if bucket != "unclassified":
                dates.append(a.account.balance_as_of)
        buckets = _rounded_weights(amounts, total)
        unknown = next(
            (bucket.weight for bucket in buckets if bucket.bucket == "unclassified"), ZERO
        )
        exposures.append(Exposure(dimension=dimension, buckets=buckets))
        coverage.append(
            DimensionCoverage(
                dimension=dimension,
                covered=ONE - unknown if total else ZERO,
                as_of=min(dates, default=now),
            )
        )
    holdings: dict[str, Decimal] = defaultdict(Decimal)
    for position in positions:
        holdings[position.instrument.id] += position.value_eur
    if accounts:
        holdings["cash"] = sum((account.balance_eur for account in accounts), ZERO)
    concentration = (
        sum(((value / total) ** 2 for value in holdings.values()), ZERO).quantize(UNIT)
        if total
        else None
    )
    return PortfolioXRay(
        as_of=now,
        total_value=eur(total),
        coverage=coverage,
        exposures=exposures,
        top_holdings=[],
        concentration_index=concentration,
        costs=XRayCosts(weighted_ter=None, annual_cost=None),
        warnings=valuation.warnings,
    )
