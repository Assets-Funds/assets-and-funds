"""Turn the booked movements of a user into income suggestions and their evidence."""

from collections.abc import Sequence
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import RateNotFoundError
from assets_and_funds.models import Account, Connection, Movement, ProfileValueRow
from assets_and_funds.reference.ecb import to_eur
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.common import Money
from assets_and_funds.schemas.income import (
    DeductionAssumption,
    GrossPay,
    IncomeEstimate,
    IncomeEvidence,
    IncomeExclusion,
    IncomeReview,
    IncomeSource,
    TakeHome,
    TakeHomeItem,
)
from assets_and_funds.schemas.profile import Confidence, Frequency, SuggestedValue
from assets_and_funds.services.deductions import (
    ASSUMPTION_VERSION,
    gross_from_net,
    net_from_gross,
)
from assets_and_funds.services.income import (
    Estimate,
    Source,
    SourceKind,
    estimate_income,
)
from assets_and_funds.services.movements import LOOKBACK_MONTHS, CashMovement, history_start
from assets_and_funds.services.valuation import cents

INCOME_KEYS: tuple[SourceKind, ...] = ("base-salary", "variable-pay", "other-income")
CONFIDENCE_ORDER: tuple[Confidence, ...] = ("low", "medium", "high")
PERIODS_PER_YEAR: dict[Frequency, int] = {
    "weekly": 52,
    "monthly": 12,
    "bimonthly": 6,
    "quarterly": 4,
    "semiannual": 2,
    "annual": 1,
}
GROSS_UNCERTAINTY = Decimal("0.03")  # points of effective rate on each side of the default


def _cash_movement(
    movement: Movement, account: Account, connection: Connection, rates: dict[str, Decimal]
) -> CashMovement:
    try:
        amount_eur = to_eur(movement.amount, movement.currency, rates)
    except RateNotFoundError:
        amount_eur = None
    return CashMovement(
        id=movement.id,
        account_id=account.id,
        provider_id=connection.provider_id,
        source_channel=movement.source_channel or connection.channel,
        day=movement.booking_date,
        amount=movement.amount,
        currency=movement.currency,
        concept=movement.concept,
        counterparty=movement.counterparty,
        kind=movement.kind,
        amount_eur=amount_eur,
    )


async def load_movements(
    session: AsyncSession, user_id: str, today: date, lookback_months: int
) -> tuple[list[CashMovement], str | None]:
    """Load the booked movements of a user for an estimate.

    Args:
        session: Database session.
        user_id: Owner of the movements.
        today: Day of the estimate.
        lookback_months: Months of history loaded before the evidence window.

    Returns:
        The movements and the name of the user; no movements and no name without history.
    """
    repository = PortfolioRepository(session)
    latest = await repository.latest_booking_of_user(user_id)
    if latest is None:
        return [], None
    start = history_start(latest, today, lookback_months)
    rows = await repository.booked_movements(user_id, start)
    rates = await FxRepository(session).rates_on(today)
    name = await ProfileRepository(session).get_user_name(user_id)
    return [_cash_movement(m, a, c, rates) for m, a, c in rows], name


async def _load(
    session: AsyncSession, user_id: str, today: date
) -> tuple[Estimate, dict[str, CashMovement]]:
    movements, name = await load_movements(session, user_id, today, LOOKBACK_MONTHS)
    return estimate_income(movements, name, today), {m.id: m for m in movements}


async def load_estimate(session: AsyncSession, user_id: str, today: date) -> Estimate:
    """Estimate the income of a user from the booked movements of their enabled connections."""
    estimate, _ = await _load(session, user_id, today)
    return estimate


def annual_net(sources: Sequence[Source]) -> Decimal:
    """Return the annual net pay of several sources together."""
    return sum((s.annual_net for s in sources), Decimal(0))


def _base_gross(sources: Sequence[Source], rate: Decimal | None) -> Decimal:
    """Return the annual gross behind the base sources; suggestions and reads share it."""
    return gross_from_net(annual_net(sources), rate)


def _suggestion(
    kind: SourceKind, sources: Sequence[Source], rate: Decimal | None
) -> SuggestedValue:
    gross = kind == "base-salary"
    confidence = min((s.confidence for s in sources), key=CONFIDENCE_ORDER.index)
    if gross and rate is None and confidence == "high":
        confidence = "medium"  # the gross then rests on an approximation
    return SuggestedValue(
        kind=kind,
        amount=_base_gross(sources, rate) if gross else annual_net(sources),
        currency="EUR",
        frequency="annual",
        basis="gross" if gross else "net",
        coverage_start=min(s.coverage_start for s in sources),
        coverage_end=max(s.coverage_end for s in sources),
        confidence=confidence,
    )


async def refresh_income(session: AsyncSession, user_id: str, now: datetime) -> None:
    """Store the income suggestions of a user; a manual value is never touched.

    A kind without evidence loses its suggestion: it is unknown, not zero.
    """
    estimate = await load_estimate(session, user_id, now.date())
    repository = ProfileRepository(session)
    personal = await repository.get_personal(user_id)
    rate = personal.deduction_rate if personal else None
    for kind in INCOME_KEYS:
        sources = [s for s in estimate.sources if s.kind == kind]
        if sources:
            await repository.save_value(user_id, kind, _suggestion(kind, sources, rate))
        else:
            await repository.delete_inferred_value(user_id, kind)


def _gross_pay(sources: Sequence[Source], rate: Decimal | None) -> GrossPay | None:
    if not sources:
        return None
    amount = _base_gross(sources, rate)
    if rate is not None:
        return GrossPay(amount=amount, low=amount, high=amount)
    net = annual_net(sources)
    effective = 1 - net / amount
    low = max(Decimal(0), effective - GROSS_UNCERTAINTY)
    return GrossPay(
        amount=amount,
        low=cents(net / (1 - low)),
        high=cents(net / (1 - (effective + GROSS_UNCERTAINTY))),
    )


def _yearly(row: ProfileValueRow, rates: dict[str, Decimal]) -> Decimal | None:
    """Return a manual value as an annual amount in EUR, or ``None`` without exchange rate."""
    try:
        amount = to_eur(row.amount, row.currency, rates)
    except RateNotFoundError:
        return None
    return cents(amount * PERIODS_PER_YEAR[cast("Frequency", row.frequency)])


def _take_home(
    sources: Sequence[Source],
    manual: dict[SourceKind, ProfileValueRow],
    rates: dict[str, Decimal],
    rate: Decimal | None,
) -> TakeHome:
    observed = {
        kind: annual_net(found)
        for kind in INCOME_KEYS
        if (found := [s for s in sources if s.kind == kind])
    }
    yearly = {kind: _yearly(row, rates) for kind, row in manual.items()}

    def base_gross() -> Decimal | None:
        row = manual.get("base-salary")
        if row is None:
            net = observed.get("base-salary")
            if net is None:  # unknown, not zero; a user rate does not depend on the base
                return None if rate is None else Decimal(0)
            return gross_from_net(net, rate)
        amount = yearly["base-salary"]
        if amount is None or row.basis == "gross":
            return amount
        return gross_from_net(amount, rate)

    def net_of(kind: SourceKind) -> Decimal | None:
        row = manual.get(kind)
        if row is None:
            return observed[kind]
        amount = yearly[kind]
        if amount is None or row.basis == "net":
            return amount
        if kind == "base-salary":
            return net_from_gross(amount, rate)
        base = base_gross() if kind == "variable-pay" else None
        if base is None:
            return None  # no deduction assumption covers other gross income
        return net_from_gross(base + amount, rate) - net_from_gross(base, rate)

    items = [
        TakeHomeItem(
            kind=kind,
            origin="manual" if kind in manual else "inferred",
            annual_net=net_of(kind),
        )
        for kind in INCOME_KEYS
        if kind in manual or kind in observed
    ]
    nets = [item.annual_net for item in items if item.annual_net is not None]
    complete = bool(items) and len(nets) == len(items)
    return TakeHome(items=items, total=sum(nets, Decimal(0)) if complete else None)


def _review(
    base: Sequence[Source],
    manual: dict[SourceKind, ProfileValueRow],
    rates: dict[str, Decimal],
    rate: Decimal | None,
    take_home: TakeHome,
) -> list[IncomeReview]:
    gross = {kind for kind, row in manual.items() if row.basis == "gross"}
    flags: tuple[tuple[bool, IncomeReview], ...] = (
        (
            rate is None and bool(base or gross & {"base-salary", "variable-pay"}),
            "default-deductions",
        ),
        ("other-income" in gross, "missing-deductions"),
        (any(_yearly(row, rates) is None for row in manual.values()), "missing-rate"),
        (not take_home.items, "no-income"),
    )
    return [reason for applies, reason in flags if applies]


async def read_income(
    session: AsyncSession, user_id: str, now: datetime | None = None
) -> IncomeEstimate:
    """Return the estimated income, its evidence and the take-home pay; nothing is stored."""
    today = (now or datetime.now(UTC)).date()
    estimate, movements = await _load(session, user_id, today)
    repository = ProfileRepository(session)
    personal = await repository.get_personal(user_id)
    rate = personal.deduction_rate if personal else None
    rows = {row.key: row for row in await repository.list_values(user_id) if row.origin == "manual"}
    manual = {kind: rows[kind] for kind in INCOME_KEYS if kind in rows}
    rates = await FxRepository(session).rates_on(today)
    base = [s for s in estimate.sources if s.kind == "base-salary"]
    take_home = _take_home(estimate.sources, manual, rates, rate)

    def evidence(ids: Sequence[str]) -> list[IncomeEvidence]:
        return [
            IncomeEvidence(
                id=movement.id,
                booking_date=movement.day,
                description=movement.concept,
                amount=Money(amount=cents(movement.amount), currency=movement.currency),
            )
            for movement in (movements[i] for i in ids)
        ]

    return IncomeEstimate(
        coverage_start=estimate.coverage_start,
        coverage_end=estimate.coverage_end,
        assumption=DeductionAssumption(
            version=ASSUMPTION_VERSION,
            rate=rate,
            source="default" if rate is None else "manual",
        ),
        gross_pay=_gross_pay(base, rate),
        sources=[
            IncomeSource(
                kind=s.kind,
                payer=s.payer,
                instalments=s.instalments,
                annual_net=s.annual_net,
                coverage_start=s.coverage_start,
                coverage_end=s.coverage_end,
                confidence=s.confidence,
                review=list(s.review),
                movements=evidence(s.movement_ids),
            )
            for s in estimate.sources
        ],
        exclusions=[
            IncomeExclusion(reason=e.reason, movements=evidence(e.movement_ids))
            for e in estimate.exclusions
        ],
        take_home=take_home,
        review=_review(base, manual, rates, rate, take_home),
    )
