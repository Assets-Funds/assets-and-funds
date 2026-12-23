"""Calculate an auditable portfolio breakdown without guessing missing exposures."""

from collections import defaultdict
from datetime import UTC, datetime
from decimal import ROUND_DOWN, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.models import InstrumentBreakdown
from assets_and_funds.queries import Scope
from assets_and_funds.repositories.breakdowns import BreakdownRepository
from assets_and_funds.schemas.common import ConnectionWarning
from assets_and_funds.schemas.xray import (
    Bucket,
    Dimension,
    DimensionCoverage,
    Exposure,
    PortfolioXRay,
    XRayCosts,
)
from assets_and_funds.services.valuation import ValuedAccount, ValuedPosition, valuate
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


def _dimension(
    dimension: Dimension,
    positions: list[ValuedPosition],
    accounts: list[ValuedAccount],
    breakdowns: dict[tuple[str, str], InstrumentBreakdown],
) -> tuple[dict[str, Decimal], list[datetime]]:
    """Amounts per bucket and the dates of the data that classified them."""
    amounts: dict[str, Decimal] = defaultdict(Decimal)
    dates: list[datetime] = []
    for p in positions:
        used = [p.position.as_of]
        if dimension == "provider":
            allocations = {p.connection.provider_id: ONE}
        elif breakdown := breakdowns.get((p.instrument.id, dimension)):
            allocations = {k: Decimal(v) for k, v in breakdown.buckets.items()}
            used.append(breakdown.as_of)
        elif dimension == "asset-class" and p.instrument.kind == "stock":
            allocations = {"equity": ONE}
        else:
            allocations = {}
        for bucket, weight in allocations.items():
            amounts[bucket] += p.value_eur * weight
        amounts["unclassified"] += p.value_eur * (ONE - sum(allocations.values(), ZERO))
        if allocations and p.value_eur:
            dates += used
    for a in accounts:
        bucket = {
            "asset-class": "cash",
            "currency": a.account.currency,
            "provider": a.connection.provider_id,
        }.get(dimension, "unclassified")
        amounts[bucket] += a.balance_eur
        if bucket != "unclassified" and a.balance_eur:
            dates.append(a.account.balance_as_of)
    return amounts, dates


def _concentration(
    positions: list[ValuedPosition], accounts: list[ValuedAccount], total: Decimal
) -> Decimal | None:
    """Herfindahl index of the direct holdings, with all cash as one."""
    if not total:
        return None
    holdings: dict[str, Decimal] = defaultdict(Decimal)
    for position in positions:
        holdings[position.instrument.id] += position.value_eur
    holdings["cash"] = sum((account.balance_eur for account in accounts), ZERO)
    return sum(((value / total) ** 2 for value in holdings.values()), ZERO).quantize(UNIT)


async def portfolio_xray(session: AsyncSession, user_id: str, scope: Scope) -> PortfolioXRay:
    """Calculate current exposures with per-dimension coverage and the oldest data date.

    Negative positions and balances have no weight: they are left out and reported as
    ``missing-data``, so that one overdraft does not blank the whole X-ray.
    """
    now = datetime.now(UTC)
    valuation = await valuate(session, user_id, now)
    scoped_positions = [
        p
        for p in valuation.positions
        if (not scope.provider or p.connection.provider_id == scope.provider)
        and (not scope.account or p.connection.id == scope.account)
    ]
    scoped_accounts = [
        a
        for a in valuation.accounts
        if (not scope.provider or a.connection.provider_id == scope.provider)
        and (not scope.account or a.connection.id == scope.account or a.account.id == scope.account)
    ]
    positions = [p for p in scoped_positions if p.value_eur >= 0]
    accounts = [a for a in scoped_accounts if a.balance_eur >= 0]
    negative = {p.connection.provider_id for p in scoped_positions if p.value_eur < 0}
    negative |= {a.connection.provider_id for a in scoped_accounts if a.balance_eur < 0}
    reported = {w.provider_id for w in valuation.warnings if w.code == "missing-data"}
    warnings = valuation.warnings + [
        ConnectionWarning(code="missing-data", provider_id=provider, as_of=None)
        for provider in sorted(negative - reported)
    ]
    total = sum((p.value_eur for p in positions), ZERO)
    total += sum((a.balance_eur for a in accounts), ZERO)
    breakdowns = {
        (b.instrument_id, b.dimension): b
        for b in await BreakdownRepository(session).list_for_user(user_id)
        if b.as_of <= now
    }
    # A dimension with no data is as old as the holdings it could not classify, never "now".
    held = [p.position.as_of for p in positions if p.value_eur]
    held += [a.account.balance_as_of for a in accounts if a.balance_eur]
    oldest = min(held, default=now)
    exposures: list[Exposure] = []
    coverage: list[DimensionCoverage] = []
    for dimension in DIMENSIONS:
        amounts, dates = _dimension(dimension, positions, accounts, breakdowns)
        buckets = _rounded_weights(amounts, total)
        unknown = next((b.weight for b in buckets if b.bucket == "unclassified"), ZERO)
        exposures.append(Exposure(dimension=dimension, buckets=buckets))
        coverage.append(
            DimensionCoverage(
                dimension=dimension,
                covered=ONE - unknown if total else ZERO,
                as_of=min(dates, default=oldest),
            )
        )
    return PortfolioXRay(
        as_of=now,
        total_value=eur(total),
        coverage=coverage,
        exposures=exposures,
        top_holdings=[],
        concentration_index=_concentration(positions, accounts, total),
        costs=XRayCosts(weighted_ter=None, annual_cost=None),
        warnings=warnings,
    )
