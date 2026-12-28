"""The dated starting portfolio of the model, reconciled with the summary screen."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.schemas.connections import Notification
from assets_and_funds.services.notifications import balance_mismatches
from assets_and_funds.services.valuation import (
    Valuation,
    ValuedAccount,
    ValuedPosition,
    valuate,
)

STALE_PRICE_AFTER = timedelta(days=7)

IssueCode = Literal[
    "stale-connection",
    "stale-price",
    "balance-mismatch",
    "limited-history",
    "proxy-used",
    "empty-portfolio",
    "non-positive-total",
    "unvalued-item",
    "duplicate-source",
    "missing-source",
    "missing-prices",
    "missing-fx",
    "stale-series",
    "short-series",
    "short-common-window",
]
WARNING_CODES: frozenset[IssueCode] = frozenset(
    {"stale-connection", "stale-price", "balance-mismatch", "limited-history", "proxy-used"}
)


@dataclass(frozen=True)
class InputIssue:
    """Something the reader of a projection must know; a blocking one forbids it."""

    code: IssueCode
    blocking: bool
    subject: str
    as_of: datetime | None = None


@dataclass(frozen=True)
class ReturnSeries:
    """Monthly returns in EUR of an instrument or of a cash currency."""

    key: str  # instrument id, or "cash:USD"
    symbol: str | None
    currency: str
    is_proxy: bool
    returns: Mapping[date, Decimal | None]


@dataclass(frozen=True)
class HoldingWeight:
    """An instrument held, added up over its connections."""

    instrument_id: str
    isin: str | None
    name: str
    connection_ids: tuple[str, ...]
    value_eur: Decimal
    weight: Decimal  # over the total
    invested_weight: Decimal  # over what is invested
    price_as_of: datetime  # the oldest price among its positions


@dataclass(frozen=True)
class CashWeight:
    """The cash of one currency; negative when overdrawn."""

    currency: str
    value_eur: Decimal
    weight: Decimal


@dataclass(frozen=True)
class SimulationInputs:
    """What the model starts from: amounts in EUR, unrounded weights and what is wrong."""

    as_of: datetime
    total_eur: Decimal
    invested_eur: Decimal
    cash_eur: Decimal
    holdings: tuple[HoldingWeight, ...]
    cash: tuple[CashWeight, ...]
    issues: tuple[InputIssue, ...]
    series: tuple[ReturnSeries, ...] = ()
    common_months: tuple[date, ...] = ()
    uncovered_weight: Decimal = Decimal(0)
    base_currency: Literal["EUR"] = "EUR"

    @property
    def is_ready(self) -> bool:
        """Whether nothing blocks a projection."""
        return not any(issue.blocking for issue in self.issues)


def make_issue(code: IssueCode, subject: str, as_of: datetime | None = None) -> InputIssue:
    """Build an issue; its code decides whether it blocks."""
    return InputIssue(code, code not in WARNING_CODES, subject, as_of)


def _share(value: Decimal, whole: Decimal) -> Decimal:
    return value / whole if whole > 0 else Decimal(0)


def _holdings(positions: Sequence[ValuedPosition], total: Decimal) -> tuple[HoldingWeight, ...]:
    groups: dict[str, list[ValuedPosition]] = {}
    for p in positions:
        groups.setdefault(p.instrument.id, []).append(p)
    invested = sum((p.value_eur for p in positions), Decimal(0))
    holdings = []
    for instrument_id, group in groups.items():
        value = sum((p.value_eur for p in group), Decimal(0))
        holdings.append(
            HoldingWeight(
                instrument_id,
                group[0].instrument.isin,
                group[0].instrument.name,
                tuple(sorted(p.connection.id for p in group)),
                value,
                _share(value, total),
                _share(value, invested),
                min(p.position.price_date for p in group),
            )
        )
    return tuple(holdings)


def _cash(accounts: Sequence[ValuedAccount], total: Decimal) -> tuple[CashWeight, ...]:
    values: dict[str, Decimal] = {}
    for a in accounts:
        currency = a.account.currency
        values[currency] = values.get(currency, Decimal(0)) + a.balance_eur
    return tuple(
        CashWeight(currency, value, _share(value, total))
        for currency, value in sorted(values.items())
        if value
    )


def _duplicates(
    positions: Sequence[ValuedPosition], accounts: Sequence[ValuedAccount]
) -> list[InputIssue]:
    # (provider, asset) -> whether it came from a live channel, from a file or by hand, or both.
    origins: dict[tuple[str, str], set[bool]] = {}
    ibans: dict[tuple[str, str], set[str]] = {}
    for p in positions:
        key = (p.connection.provider_id, p.instrument.id)
        origins.setdefault(key, set()).add(p.connection.channel in FILE_CHANNELS)
    for a in accounts:
        if not a.account.balance:
            continue
        currency = a.account.currency
        key = (a.connection.provider_id, f"cash:{currency}")
        origins.setdefault(key, set()).add(a.connection.channel in FILE_CHANNELS)
        if a.account.iban_masked:
            ibans.setdefault((a.account.iban_masked, currency), set()).add(a.connection.id)
    subjects = {asset for (_, asset), kinds in origins.items() if len(kinds) > 1}
    subjects |= {f"cash:{currency}" for (_, currency), ids in ibans.items() if len(ids) > 1}
    return [make_issue("duplicate-source", subject) for subject in sorted(subjects)]


def _portfolio_issues(
    valuation: Valuation, holdings: Sequence[HoldingWeight], now: datetime
) -> list[InputIssue]:
    unpriced = {u.provider for u in valuation.unvalued}
    issues = [
        make_issue("stale-connection", w.provider_id, w.as_of)
        for w in valuation.warnings
        # ``missing-data`` of a provider with unvalued items is reported item by item below.
        if not (w.code == "missing-data" and w.provider_id in unpriced)
    ]
    issues += [make_issue("unvalued-item", u.name) for u in valuation.unvalued]
    issues += [
        make_issue("stale-price", h.instrument_id, h.price_as_of)
        for h in holdings
        if now.date() - h.price_as_of.date() >= STALE_PRICE_AFTER
    ]
    return issues


def build_portfolio(
    valuation: Valuation, now: datetime, balance_alerts: Sequence[Notification] = ()
) -> SimulationInputs:
    """Turn a valuation into weights and issues, without return series.

    Weights are neither rounded nor renormalised, and are zero over a total that is not
    positive.

    Args:
        valuation: Everything held by one user.
        now: Moment of the valuation.
        balance_alerts: The user's ``balance-mismatch`` notifications.

    Returns:
        The starting portfolio; ``invested_eur + cash_eur`` equals ``total_eur``.
    """
    held = [p for p in valuation.positions if p.position.quantity]
    total = valuation.total_eur
    holdings = _holdings(held, total)
    cash = _cash(valuation.accounts, total)
    issues = _portfolio_issues(valuation, holdings, now)
    issues += _duplicates(held, valuation.accounts)
    issues += [
        make_issue("balance-mismatch", n.provider_id or "portfolio", n.created_at)
        for n in balance_alerts
    ]
    if not holdings and not cash:
        issues.append(make_issue("empty-portfolio", "portfolio"))
    elif total <= 0:
        issues.append(make_issue("non-positive-total", "portfolio"))
    return SimulationInputs(
        as_of=now,
        total_eur=total,
        invested_eur=sum((h.value_eur for h in holdings), Decimal(0)),
        cash_eur=valuation.cash_eur,
        holdings=holdings,
        cash=cash,
        issues=tuple(issues),
    )


async def load_portfolio(
    session: AsyncSession, user_id: str, now: datetime | None = None
) -> SimulationInputs:
    """Read the starting portfolio of one user from the enabled connections.

    Args:
        session: Session of the request.
        user_id: Owner of the data.
        now: Moment of the valuation; the current one by default.

    Returns:
        The starting portfolio, without return series.
    """
    now = now or datetime.now(UTC)
    valuation = await valuate(session, user_id, now)
    movements = await PortfolioRepository(session).latest_psd2_movements(user_id)
    return build_portfolio(valuation, now, balance_mismatches(movements))
