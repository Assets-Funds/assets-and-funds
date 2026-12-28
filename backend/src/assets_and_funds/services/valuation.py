"""Value everything held in EUR at the ECB rate of a day."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_EVEN, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import RateNotFoundError
from assets_and_funds.models import Account, Connection, Instrument, Position
from assets_and_funds.reference.ecb import to_eur
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.schemas.common import ConnectionWarning

CENT = Decimal("0.01")
STALE_AFTER = timedelta(hours=36)


def cents(value: Decimal) -> Decimal:
    """Round to cents once, at the edge, half to even."""
    return value.quantize(CENT, rounding=ROUND_HALF_EVEN)


@dataclass(frozen=True)
class ValuedPosition:
    """A position with its value and cost in EUR."""

    position: Position
    instrument: Instrument
    connection: Connection
    value: Decimal  # instrument currency
    value_eur: Decimal
    cost_eur: Decimal  # shortcut: today's rate, so the FX effect on the cost is lost


@dataclass(frozen=True)
class ValuedAccount:
    """A cash account with its balance in EUR."""

    account: Account
    connection: Connection
    balance_eur: Decimal


@dataclass(frozen=True)
class UnvaluedItem:
    """A position or account left out of the totals because its currency has no rate."""

    name: str
    currency: str
    provider: str


@dataclass(frozen=True)
class Valuation:
    """The whole portfolio valued on one day."""

    day: date
    positions: list[ValuedPosition]
    accounts: list[ValuedAccount]
    warnings: list[ConnectionWarning]
    unvalued: tuple[UnvaluedItem, ...] = ()

    @property
    def cash_eur(self) -> Decimal:
        """Total cash in EUR."""
        return sum((a.balance_eur for a in self.accounts), Decimal(0))

    @property
    def total_eur(self) -> Decimal:
        """Net worth in EUR: positions plus cash."""
        return self.cash_eur + sum((p.value_eur for p in self.positions), Decimal(0))


def _warning(c: Connection, now: datetime) -> ConnectionWarning | None:
    code: str | None = None
    if c.status == "needs-reauth":
        code = "needs-reauth"
    elif c.status in ("error", "degraded"):
        code = "error"
    elif c.last_success_at is None:
        code = "missing-data"
    elif now - c.last_success_at > STALE_AFTER:
        code = "stale-data"
    if code is None:
        return None
    return ConnectionWarning.model_validate(
        {"code": code, "provider_id": c.provider_id, "as_of": c.last_success_at}
    )


async def valuate(
    session: AsyncSession, user_id: str | None, now: datetime | None = None
) -> Valuation:
    """Value every position and account of the enabled connections of one user.

    An item whose currency has no rate is left out and, unless its balance or quantity is
    zero, reported as ``missing-data``: one unknown currency must not blank the whole summary.
    """
    now = now or datetime.now(UTC)
    day = now.date()
    rates = await FxRepository(session).rates_on(day)
    repo = PortfolioRepository(session)
    positions: list[ValuedPosition] = []
    accounts: list[ValuedAccount] = []
    unvalued: list[UnvaluedItem] = []
    for p, i, c in await repo.positions(user_id):
        if not c.enabled:
            continue
        value = p.quantity * p.price
        try:
            positions.append(
                ValuedPosition(
                    p,
                    i,
                    c,
                    value,
                    cents(to_eur(value, p.currency, rates)),
                    cents(to_eur(p.quantity * p.average_cost, p.currency, rates)),
                )  # fmt: skip
            )
        except RateNotFoundError:
            if p.quantity:  # nothing held is worth zero EUR whatever the rate
                unvalued.append(UnvaluedItem(i.name, p.currency, c.provider_id))
    for a, c in await repo.accounts(user_id):
        if not c.enabled:
            continue
        try:
            accounts.append(ValuedAccount(a, c, cents(to_eur(a.balance, a.currency, rates))))
        except RateNotFoundError:
            if a.balance:
                unvalued.append(UnvaluedItem(a.name, a.currency, c.provider_id))
    warnings = [
        w
        for c in await ConnectionRepository(session).owned_by(user_id)
        if c.enabled
        if (w := _warning(c, now))
    ]
    warnings += [
        ConnectionWarning(code="missing-data", provider_id=pid, as_of=None)
        for pid in sorted({u.provider for u in unvalued})
    ]
    return Valuation(day, positions, accounts, warnings, tuple(unvalued))
