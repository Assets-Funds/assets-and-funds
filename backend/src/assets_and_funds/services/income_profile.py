"""Turn the booked movements of a user into the stored income suggestions."""

from collections.abc import Sequence
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import RateNotFoundError
from assets_and_funds.models import Account, Connection, Movement
from assets_and_funds.reference.ecb import to_eur
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import Confidence, SuggestedValue
from assets_and_funds.services.deductions import gross_from_net
from assets_and_funds.services.income import (
    Estimate,
    IncomeMovement,
    Source,
    SourceKind,
    estimate_income,
    history_start,
)

INCOME_KEYS: tuple[SourceKind, ...] = ("base-salary", "variable-pay", "other-income")
CONFIDENCE_ORDER: tuple[Confidence, ...] = ("low", "medium", "high")


def _income_movement(
    movement: Movement, account: Account, connection: Connection, rates: dict[str, Decimal]
) -> IncomeMovement:
    try:
        amount_eur = to_eur(movement.amount, movement.currency, rates)
    except RateNotFoundError:
        amount_eur = None
    return IncomeMovement(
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


async def load_estimate(session: AsyncSession, user_id: str, today: date) -> Estimate:
    """Estimate the income of a user from the booked movements of their enabled connections."""
    repository = PortfolioRepository(session)
    latest = await repository.latest_booking_of_user(user_id)
    if latest is None:
        return estimate_income([], None, today)
    rows = await repository.booked_movements(user_id, history_start(latest, today))
    rates = await FxRepository(session).rates_on(today)
    name = await ProfileRepository(session).get_user_name(user_id)
    movements = [_income_movement(m, a, c, rates) for m, a, c in rows]
    return estimate_income(movements, name, today)


def annual_net(sources: Sequence[Source]) -> Decimal:
    """Return the annual net pay of several sources together."""
    return sum((s.annual_net for s in sources), Decimal(0))


def _suggestion(
    kind: SourceKind, sources: Sequence[Source], rate: Decimal | None
) -> SuggestedValue:
    net = annual_net(sources)
    gross = kind == "base-salary"
    confidence = min((s.confidence for s in sources), key=CONFIDENCE_ORDER.index)
    if gross and rate is None and confidence == "high":
        confidence = "medium"  # the gross then rests on an approximation
    return SuggestedValue(
        kind=kind,
        amount=gross_from_net(net, rate) if gross else net,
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
