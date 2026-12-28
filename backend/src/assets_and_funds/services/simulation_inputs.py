"""The dated starting portfolio of the model, reconciled with the summary screen."""

import re
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.reference.ecb import load_rate_histories
from assets_and_funds.reference.prices import PricePoint, load_histories
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.schemas.connections import Notification
from assets_and_funds.services.history import month_ends
from assets_and_funds.services.monthly_returns import (
    common_months,
    month_end_values,
    monthly_returns,
    normalize_currency,
)
from assets_and_funds.services.notifications import balance_mismatches
from assets_and_funds.services.valuation import (
    Valuation,
    ValuedAccount,
    ValuedPosition,
    valuate,
)

STALE_PRICE_AFTER = timedelta(days=7)
MIN_MONTHS = 36
RECOMMENDED_MONTHS = 120
HISTORY_YEARS = 20
# A proxy symbol becomes part of a URL: no slash, query or leading dot.
SYMBOL = re.compile(r"[A-Za-z0-9^][A-Za-z0-9.=-]{0,19}")

History = tuple[str, list[PricePoint]]  # listing currency and daily closes
Rates = Sequence[tuple[date, Decimal]]  # units per EUR by day, oldest first
HistoryLoader = Callable[[Sequence[str], date, date], Awaitable[Mapping[str, History]]]
RateLoader = Callable[[Sequence[str], date], Awaitable[Mapping[str, Rates]]]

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
    # (provider, asset) -> the channels it came through; a connection has only one.
    origins: dict[tuple[str, str], set[str]] = {}
    ibans: dict[tuple[str, str], set[str]] = {}
    for p in positions:
        key = (p.connection.provider_id, p.instrument.id)
        origins.setdefault(key, set()).add(p.connection.channel)
    for a in accounts:
        if not a.account.balance:
            continue
        currency = a.account.currency
        key = (a.connection.provider_id, f"cash:{currency}")
        origins.setdefault(key, set()).add(a.connection.channel)
        if a.account.iban_masked:
            ibans.setdefault((a.account.iban_masked, currency), set()).add(a.connection.id)
    subjects = {asset for (_, asset), channels in origins.items() if len(channels) > 1}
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


@dataclass(frozen=True)
class _Coverage:
    """What the histories give for one asset."""

    weight: Decimal
    series: ReturnSeries | None
    issues: tuple[InputIssue, ...]

    @property
    def is_usable(self) -> bool:
        return self.series is not None and not any(i.blocking for i in self.issues)


def _cover(
    weight: Decimal,
    series: ReturnSeries,
    values: Mapping[date, Decimal | None],
    last_month: date,
) -> _Coverage:
    issues = []
    if values[last_month] is None:
        issues.append(make_issue("stale-series", series.key))
    if sum(r is not None for r in series.returns.values()) < MIN_MONTHS:
        issues.append(make_issue("short-series", series.key))
    return _Coverage(weight, series, tuple(issues))


def _cover_holding(
    holding: HoldingWeight,
    symbol: str | None,
    is_proxy: bool,
    histories: Mapping[str, History],
    rates: Mapping[str, Rates],
    months: Sequence[date],
) -> _Coverage:
    key = holding.instrument_id
    used = (make_issue("proxy-used", key),) if is_proxy else ()
    if symbol is None:
        return _Coverage(holding.weight, None, (make_issue("missing-source", key),))
    if symbol not in histories:
        return _Coverage(holding.weight, None, (*used, make_issue("missing-prices", key)))
    quoted, points = histories[symbol]
    currency = normalize_currency(quoted)
    if currency != "EUR" and currency not in rates:
        return _Coverage(holding.weight, None, (*used, make_issue("missing-fx", key)))
    values = month_end_values(points, rates.get(currency, ()), currency, months)
    series = ReturnSeries(key, symbol, currency, is_proxy, monthly_returns(values))
    covered = _cover(holding.weight, series, values, months[-1])
    return replace(covered, issues=(*used, *covered.issues))


def _cover_cash(cash: CashWeight, rates: Mapping[str, Rates], months: Sequence[date]) -> _Coverage:
    key = f"cash:{cash.currency}"
    if cash.currency not in rates:
        return _Coverage(cash.weight, None, (make_issue("missing-fx", key),))
    # Cash earns nothing: one unit of the currency, so only the exchange rate moves it.
    units = [PricePoint(day, Decimal(1)) for day, _ in rates[cash.currency]]
    values = month_end_values(units, rates[cash.currency], cash.currency, months)
    series = ReturnSeries(key, None, cash.currency, False, monthly_returns(values))
    return _cover(cash.weight, series, values, months[-1])


def _add_coverage(inputs: SimulationInputs, covered: Sequence[_Coverage]) -> SimulationInputs:
    series = tuple(c.series for c in covered if c.series)
    issues = [issue for c in covered for issue in c.issues]
    common: tuple[date, ...] = ()
    # A common window only exists when every asset that moves has a series.
    if covered and len(series) == len(covered):
        common = common_months([s.returns for s in series])
        if len(common) < MIN_MONTHS:
            issues.append(make_issue("short-common-window", "portfolio"))
        elif len(common) < RECOMMENDED_MONTHS:
            issues.append(make_issue("limited-history", "portfolio"))
    return replace(
        inputs,
        series=series,
        common_months=common,
        uncovered_weight=sum((abs(c.weight) for c in covered if not c.is_usable), Decimal(0)),
        issues=(*inputs.issues, *issues),
    )


def _check_proxies(proxies: Mapping[str, str], holdings: Sequence[HoldingWeight]) -> None:
    if set(proxies) - {h.instrument_id for h in holdings}:
        raise ValueError("a proxy was given for an instrument that is not held")
    if not all(SYMBOL.fullmatch(symbol) for symbol in proxies.values()):
        raise ValueError("a proxy is not a price symbol")


@dataclass(frozen=True)
class StoredInputs:
    """What the database gives to the model, as plain data usable after the transaction."""

    portfolio: SimulationInputs  # without return series
    sources: Mapping[str, str]  # price symbol by ISIN


async def load_stored_inputs(
    session: AsyncSession, user_id: str, now: datetime | None = None
) -> StoredInputs:
    """Read from the database everything ``prepare_inputs`` needs.

    The caller ends the transaction before ``prepare_inputs``, so it is not held open during
    the downloads.

    Args:
        session: Session of the request.
        user_id: Owner of the data.
        now: Moment of the valuation; the current one by default.

    Returns:
        The starting portfolio and the price symbols.
    """
    portfolio = await load_portfolio(session, user_id, now)
    return StoredInputs(portfolio, await PriceRepository(session).sources())


async def prepare_inputs(
    stored: StoredInputs,
    proxies: Mapping[str, str] | None = None,
    load_history: HistoryLoader = load_histories,
    load_rates: RateLoader = load_rate_histories,
) -> SimulationInputs:
    """Add the monthly returns in EUR to a starting portfolio, without using the database.

    Only complete months count. An asset without a usable series keeps its weight, adds to
    ``uncovered_weight`` and blocks: nothing is filled in or renormalised.

    Args:
        stored: What ``load_stored_inputs`` read.
        proxies: Price symbol to use for an instrument id instead of its own, whole series.
        load_history: Reads the daily closes of some symbols.
        load_rates: Reads the daily ECB rates of some currencies.

    Returns:
        The portfolio, its series, their common months and every issue.

    Raises:
        ValueError: If a proxy is for an instrument not held or is not a symbol.
    """
    proxies = proxies or {}
    inputs = stored.portfolio
    _check_proxies(proxies, inputs.holdings)
    symbols = {
        h.instrument_id: proxies.get(h.instrument_id) or stored.sources.get(h.isin or "")
        for h in inputs.holdings
    }
    today = inputs.as_of.date()
    # The month before the window, to have a return for its first month.
    base = date(today.year - HISTORY_YEARS, today.month, 1) - timedelta(days=1)
    months = month_ends(base, today)
    start = base.replace(day=1)
    wanted = sorted({symbol for symbol in symbols.values() if symbol})
    histories = await load_history(wanted, start, today) if wanted else {}
    currencies = {normalize_currency(quoted) for quoted, _ in histories.values()}
    currencies |= {c.currency for c in inputs.cash}
    currencies.discard("EUR")
    rates = await load_rates(sorted(currencies), start) if currencies else {}
    covered = [
        _cover_holding(
            h, symbols[h.instrument_id], h.instrument_id in proxies, histories, rates, months
        )
        for h in inputs.holdings
    ]
    covered += [_cover_cash(c, rates, months) for c in inputs.cash if c.currency != "EUR"]
    return _add_coverage(inputs, covered)
