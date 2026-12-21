"""Build the API responses from the valuation and the snapshots."""

from collections import defaultdict
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Literal, cast

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.registry import Registry
from assets_and_funds.config import get_settings
from assets_and_funds.errors import ApiError
from assets_and_funds.imports.formats import FORMATS
from assets_and_funds.imports.service import FILE_CHANNELS
from assets_and_funds.models import Account as AccountRow
from assets_and_funds.models import BrokerOrder, Movement, Snapshot
from assets_and_funds.models import Connection as ConnectionRow
from assets_and_funds.queries import (
    HistoryFilters,
    ListFilters,
    MovementFilters,
    OrderFilters,
    PositionFilters,
)
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.schemas.activity import (
    CashMovement,
    GainLot,
    GainYearTotal,
    MovementPage,
    Order,
    OrderPage,
    RealizedGain,
    RealizedGainPage,
)
from assets_and_funds.schemas.common import (
    AssetClass,
    Channel,
    Gain,
    InstrumentRef,
    Money,
    Source,
)
from assets_and_funds.schemas.connections import Connection, ConnectionList, NotificationList
from assets_and_funds.schemas.portfolio import (
    Account,
    AccountList,
    AllocationItem,
    ClassSubtotal,
    Instrument,
    InterestRate,
    NetWorthHistory,
    NetWorthPoint,
    Position,
    PositionPage,
    ProviderShare,
    Summary,
)
from assets_and_funds.services.gains import fifo
from assets_and_funds.services.notifications import balance_mismatch, derive
from assets_and_funds.services.valuation import Valuation, ValuedPosition, cents, valuate

EUR = "EUR"


def eur(amount: Decimal) -> Money:
    """Wrap an EUR amount."""
    return Money(amount=cents(amount), currency=EUR)


def _weight(part: Decimal, whole: Decimal) -> Decimal:
    return (part / whole).quantize(Decimal("0.0001")) if whole else Decimal(0)


def _gain(value: Decimal, cost: Decimal) -> Gain:
    pct = (value - cost) / cost if cost else None
    return Gain(amount=eur(value - cost), percent=pct.quantize(Decimal("0.0001")) if pct else pct)


def with_gain(
    positions: list[ValuedPosition], provider: str, gain: Decimal | None
) -> list[ValuedPosition]:
    """Make the provider's positions add up to its own reported gain, spread by value.

    The positions alone lose the cost of funds moved between funds, so the provider's figure wins.
    """
    mine = [p for p in positions if p.connection.provider_id == provider]
    whole = sum((p.value_eur for p in mine), Decimal(0))
    if gain is None or not whole:
        return positions
    return [
        replace(p, cost_eur=p.value_eur * (1 - gain / whole))
        if p.connection.provider_id == provider
        else p
        for p in positions
    ]


async def change_ytd(
    session: AsyncSession, user_id: str | None, total: Decimal, today: date
) -> Gain:
    """Net worth now minus the last snapshot of the previous year (else the first of this year).

    This is the change in net worth, contributions included, not investment performance
    (shortcut: a time-weighted return needs the movements, which arrive in a later phase).
    """
    base = await session.scalar(
        select(Snapshot)
        .where(Snapshot.user_id == user_id, Snapshot.day <= date(today.year - 1, 12, 31))
        .order_by(Snapshot.day.desc())
        .limit(1)
    ) or await session.scalar(
        select(Snapshot)
        .where(Snapshot.user_id == user_id, Snapshot.day >= date(today.year, 1, 1))
        .order_by(Snapshot.day)
        .limit(1)
    )
    return (
        _gain(total, base.total_value_eur) if base else Gain(amount=eur(Decimal(0)), percent=None)
    )


async def summary(session: AsyncSession, user_id: str, now: datetime | None = None) -> Summary:
    """Net worth, gains and breakdowns from the stored positions and accounts."""
    now = now or datetime.now(UTC)
    v = await valuate(session, user_id, now)
    total = v.total_eur
    by_class: dict[str, Decimal] = defaultdict(Decimal)
    by_provider: dict[str, Decimal] = defaultdict(Decimal)
    for p in v.positions:
        by_class[p.instrument.asset_class] += p.value_eur
        by_provider[p.connection.provider_id] += p.value_eur
    for a in v.accounts:
        by_class["cash"] += a.balance_eur
        by_provider[a.connection.provider_id] += a.balance_eur
    held = with_gain(v.positions, "myinvestor", get_settings().myinvestor_gain)
    value = sum((p.value_eur for p in held), Decimal(0))
    cost = sum((p.cost_eur for p in held), Decimal(0))
    return Summary(
        as_of=now,
        total_value=eur(total),
        cash_total=eur(v.cash_eur),
        cash_weight=_weight(v.cash_eur, total),
        unrealized_gain=_gain(value, cost),
        change_ytd=await change_ytd(session, user_id, total, now.date()),
        allocation=[
            AllocationItem(asset_class=cast(AssetClass, k), value=eur(x), weight=_weight(x, total))
            for k, x in sorted(by_class.items(), key=lambda kv: -kv[1])
        ],
        by_provider=[
            ProviderShare(provider_id=k, value=eur(x), weight=_weight(x, total))
            for k, x in sorted(by_provider.items(), key=lambda kv: -kv[1])
        ],
        warnings=v.warnings,
    )


async def history(
    session: AsyncSession, user_id: str, f: HistoryFilters, now: datetime | None = None
) -> NetWorthHistory:
    """The snapshot series. A day without snapshot is absent, never filled in."""
    query = select(Snapshot).where(Snapshot.user_id == user_id).order_by(Snapshot.day)
    if f.from_:
        query = query.where(Snapshot.day >= f.from_)
    if f.to:
        query = query.where(Snapshot.day <= f.to)
    points: list[tuple[date, Decimal]] = []
    for s in await session.scalars(query):
        if f.provider:  # shortcut: the per-provider split lives in the payload, cash included
            by_provider = cast(dict[str, str], s.payload.get("by_provider", {}))
            points.append((s.day, Decimal(by_provider.get(f.provider, "0"))))
        else:
            points.append((s.day, s.total_value_eur))
    v = await valuate(session, user_id, now)
    today = (now or datetime.now(UTC)).date()
    if (v.positions or v.accounts) and (
        not f.to or f.to >= today
    ):  # today is the live valuation, never an older snapshot of it
        live = (
            sum(
                (p.value_eur for p in v.positions if p.connection.provider_id == f.provider),
                Decimal(0),
            )
            + sum(
                (a.balance_eur for a in v.accounts if a.connection.provider_id == f.provider),
                Decimal(0),
            )
            if f.provider
            else v.total_eur
        )
        points = [(d, x) for d, x in points if d != today] + [(today, live)]
    change = _gain(points[-1][1], points[0][1]) if len(points) > 1 else None
    return NetWorthHistory(
        points=[NetWorthPoint(date=d, value=eur(x)) for d, x in points],
        change=change,
        warnings=v.warnings,
    )


def _position(p: ValuedPosition, total: Decimal) -> Position:
    pos, ins, con = p.position, p.instrument, p.connection
    return Position(
        instrument=Instrument(
            isin=ins.isin,
            symbol=ins.symbol,
            name=ins.name,
            kind=ins.kind,
            asset_class=ins.asset_class,
            sri=None,
            currency=ins.currency,
        ),  # fmt: skip
        provider_id=con.provider_id,
        account_id=con.id,
        quantity=pos.quantity,
        average_cost=Money(amount=pos.average_cost, currency=pos.currency),
        price=Money(amount=pos.price, currency=pos.currency),
        price_date=pos.price_date,
        value=Money(amount=cents(p.value), currency=pos.currency),
        value_eur=eur(p.value_eur),
        weight=_weight(p.value_eur, total),
        unrealized_gain=_gain(p.value_eur, p.cost_eur),
        as_of=pos.as_of,
        source=Source(provider=con.provider_id, channel=cast(Channel, pos.source_channel)),
    )


_POSITION_SORTS = {
    "value": lambda p: p.value_eur,
    "name": lambda p: p.instrument.name.lower(),
    "gain": lambda p: p.value_eur - p.cost_eur,
}


def _matches(p: ValuedPosition, f: PositionFilters) -> bool:
    text = " ".join(
        filter(None, (p.instrument.name, p.instrument.isin, p.instrument.symbol))
    ).lower()
    return (
        (not f.provider or p.connection.provider_id == f.provider)
        and (not f.account or p.connection.id == f.account)
        and (not f.asset_class or p.instrument.asset_class == f.asset_class)
        and (not f.q or f.q.lower() in text)
    )


async def positions(session: AsyncSession, user_id: str, f: PositionFilters) -> PositionPage:
    """Positions with value and weight over the whole portfolio, subtotals over the filter."""
    v: Valuation = await valuate(session, user_id)
    held = with_gain(v.positions, "myinvestor", get_settings().myinvestor_gain)
    sort = f.sort or "-value"
    key = _POSITION_SORTS.get(sort.lstrip("-"))
    if key is None:
        raise ApiError(400, "invalid-filter", "Unknown sort field", detail=sort)
    chosen = sorted((p for p in held if _matches(p, f)), key=key, reverse=sort.startswith("-"))
    subtotals: dict[str, list[Decimal]] = defaultdict(list)
    for p in chosen:
        subtotals[p.instrument.asset_class].append(p.value_eur)
    start = (f.page - 1) * f.page_size
    return PositionPage(
        items=[_position(p, v.total_eur) for p in chosen[start : start + f.page_size]],
        page=f.page,
        page_size=f.page_size,
        total=len(chosen),
        total_value=eur(sum((p.value_eur for p in chosen), Decimal(0))),
        subtotals=[
            ClassSubtotal(
                asset_class=cast(AssetClass, k), count=len(x), value_eur=eur(sum(x, Decimal(0)))
            )
            for k, x in sorted(subtotals.items(), key=lambda kv: -sum(kv[1]))
        ],
    )


async def accounts(session: AsyncSession, user_id: str, f: ListFilters) -> AccountList:
    """Cash accounts with their balance in the account currency and in EUR."""
    v = await valuate(session, user_id)
    rows = [
        a for a in v.accounts
        if (not f.provider or a.connection.provider_id == f.provider)
        and (not f.account or a.account.id == f.account)
        and (
            not f.q
            or f.q.lower() in (
                f"{a.account.alias or a.account.name} " f"{a.connection.provider_id}"
            ).lower()
        )
    ]  # fmt: skip
    start = (f.page - 1) * f.page_size
    return AccountList(
        items=[
            Account(
                id=a.account.id,
                provider_id=a.connection.provider_id,
                name=a.account.alias or a.account.name,
                iban_masked=a.account.iban_masked,
                balance=Money(amount=cents(a.account.balance), currency=a.account.currency),
                balance_eur=eur(a.balance_eur),
                interest_rate=InterestRate(
                    configured=a.account.interest_configured, effective=a.account.interest_effective
                ),
                as_of=a.account.balance_as_of,
                source=Source(
                    provider=a.connection.provider_id, channel=cast(Channel, a.connection.channel)
                ),
            )
            for a in rows[start : start + f.page_size]
        ],
        page=f.page,
        page_size=f.page_size,
        total=len(rows),
    )


_MOVEMENT_SORTS = {"booking_date": Movement.booking_date, "amount": Movement.amount}
_Kind = Literal["transfer", "card", "interest", "dividend", "fee", "tax", "other"]


async def movements(session: AsyncSession, user_id: str, f: MovementFilters) -> MovementPage:
    """Cash movements, newest first, with their pending ones."""
    sort = f.sort or "-booking_date"
    column = _MOVEMENT_SORTS.get(sort.lstrip("-"))
    if column is None:
        raise ApiError(400, "invalid-filter", "Unknown sort field", detail=sort)
    query = (
        select(Movement, AccountRow, ConnectionRow)
        .join(AccountRow, AccountRow.id == Movement.account_id)
        .join(ConnectionRow, ConnectionRow.id == AccountRow.connection_id)
        .where(ConnectionRow.enabled, ConnectionRow.user_id == user_id)
    )
    if f.provider:
        query = query.where(ConnectionRow.provider_id == f.provider)
    if f.account:
        query = query.where(AccountRow.id == f.account)
    if f.from_:
        query = query.where(Movement.booking_date >= f.from_)
    if f.to:
        query = query.where(Movement.booking_date <= f.to)
    if f.kind:
        query = query.where(Movement.kind == f.kind)
    if f.q:
        like = f"%{f.q}%"
        query = query.where(Movement.concept.ilike(like) | Movement.counterparty.ilike(like))
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    order = column.desc() if sort.startswith("-") else column.asc()
    rows = await session.execute(
        query.order_by(order, Movement.id).offset((f.page - 1) * f.page_size).limit(f.page_size)
    )
    return MovementPage(
        items=[
            CashMovement(
                id=m.id,
                account_id=a.id,
                provider_id=c.provider_id,
                booking_date=m.booking_date,
                value_date=m.value_date,
                amount=Money(amount=cents(m.amount), currency=m.currency),
                balance_after=(
                    Money(amount=cents(m.balance_after), currency=m.balance_after_currency)
                    if m.balance_after is not None and m.balance_after_currency is not None
                    else None
                ),
                concept=m.concept,
                counterparty=m.counterparty,
                category=None,
                kind=cast(_Kind, m.kind),
                status=cast(Literal["booked", "pending"], m.status),
                source=Source(
                    provider=c.provider_id, channel=cast(Channel, m.source_channel or c.channel)
                ),
            )
            for m, a, c in rows
        ],
        page=f.page,
        page_size=f.page_size,
        total=total or 0,
    )


_ORDER_SORTS = {"ordered_on": BrokerOrder.ordered_on, "cash": BrokerOrder.cash}


async def orders(session: AsyncSession, user_id: str, f: OrderFilters) -> OrderPage:
    """Orders, newest first, including those still in progress."""
    sort = f.sort or "-ordered_on"
    column = _ORDER_SORTS.get(sort.lstrip("-"))
    if column is None:
        raise ApiError(400, "invalid-filter", "Unknown sort field", detail=sort)
    query = (
        select(BrokerOrder, ConnectionRow)
        .join(ConnectionRow, ConnectionRow.id == BrokerOrder.connection_id)
        .where(ConnectionRow.enabled, ConnectionRow.user_id == user_id)
    )
    if f.provider:
        query = query.where(ConnectionRow.provider_id == f.provider)
    if f.from_:
        query = query.where(BrokerOrder.ordered_on >= f.from_)
    if f.to:
        query = query.where(BrokerOrder.ordered_on <= f.to)
    if f.status:
        query = query.where(BrokerOrder.status == f.status)
    if f.q:
        query = query.where(BrokerOrder.name.ilike(f"%{f.q}%") | BrokerOrder.isin.ilike(f"%{f.q}%"))
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    order = column.desc() if sort.startswith("-") else column.asc()
    rows = await session.execute(
        query.order_by(order, BrokerOrder.id).offset((f.page - 1) * f.page_size).limit(f.page_size)
    )
    return OrderPage(
        items=[
            Order(
                id=o.id,
                provider_id=c.provider_id,
                instrument=InstrumentRef(isin=o.isin, symbol=None, name=o.name),
                side=cast(Literal["buy", "sell"], o.side),
                kind=cast(Literal["market", "fund-switch"], o.kind),
                status=cast(Literal["completed", "in-progress", "cancelled"], o.status),
                quantity=o.quantity if o.quantity is not None else Decimal(0),
                price=Money(amount=o.price, currency=o.currency) if o.price is not None else None,
                # shortcut: the provider gives neither fees nor taxes; gross and net are its amount.
                fees=Money(amount=Decimal(0), currency=o.currency),
                taxes=Money(amount=Decimal(0), currency=o.currency),
                gross=Money(amount=cents(o.cash), currency=o.currency),
                net=Money(amount=cents(o.cash), currency=o.currency),
                executed_at=(
                    datetime(o.ordered_on.year, o.ordered_on.month, o.ordered_on.day, tzinfo=UTC)
                    if o.status == "completed"
                    else None
                ),
                settled_at=None,
                source=Source(provider=c.provider_id, channel=cast(Channel, c.channel)),
            )
            for o, c in rows
        ],
        page=f.page,
        page_size=f.page_size,
        total=total or 0,
    )


async def realized_gains(
    session: AsyncSession, user_id: str, f: ListFilters, now: datetime | None = None
) -> RealizedGainPage:
    """Realized gains by FIFO over the stored orders, newest sale first, with totals per year."""
    sort = f.sort or "-date"
    if sort.lstrip("-") not in ("date", "gain"):
        raise ApiError(400, "invalid-filter", "Unknown sort field", detail=sort)
    now = now or datetime.now(UTC)
    rows = (
        await session.execute(
            select(BrokerOrder, ConnectionRow)
            .join(ConnectionRow, ConnectionRow.id == BrokerOrder.connection_id)
            .where(ConnectionRow.enabled, ConnectionRow.user_id == user_id)
        )
    ).all()
    connections = {c.id: c for _, c in rows}
    # shortcut: totals add amounts as they are, so only EUR sales count; no provider sells in
    # another currency yet.
    sales = [
        s
        for s in fifo(o for o, _ in rows)
        if s.order.currency == EUR
        and (not f.provider or connections[s.order.connection_id].provider_id == f.provider)
        and (not f.from_ or s.day >= f.from_)
        and (not f.to or s.day <= f.to)
        and (not f.q or f.q.lower() in f"{s.order.name} {s.order.isin}".lower())
    ]
    sales.sort(
        key=lambda s: s.gain if sort.lstrip("-") == "gain" else s.day, reverse=sort[0] == "-"
    )
    year_gain: dict[int, Decimal] = defaultdict(Decimal)
    year_incomplete: dict[int, bool] = defaultdict(bool)
    for s_ in sales:
        year_gain[s_.day.year] += s_.gain
        year_incomplete[s_.day.year] |= s_.incomplete
    page = sales[(f.page - 1) * f.page_size : f.page * f.page_size]
    return RealizedGainPage(
        items=[
            RealizedGain(
                id=s.order.id,
                provider_id=connections[s.order.connection_id].provider_id,
                instrument=InstrumentRef(isin=s.order.isin, symbol=None, name=s.order.name),
                sell_order_id=s.order.id,
                date=s.day,
                lots=[
                    GainLot(
                        buy_order_id=u.buy_order_id,
                        quantity=u.quantity,
                        cost=Money(amount=cents(u.cost), currency=EUR),
                        proceeds=Money(amount=cents(u.proceeds), currency=EUR),
                    )
                    for u in s.lots
                ],
                gain=Money(amount=cents(s.gain), currency=EUR),
                method="computed-fifo",
                computed_at=now,
                incomplete=s.incomplete,
            )
            for s in page
        ],
        page=f.page,
        page_size=f.page_size,
        total=len(sales),
        totals_by_year=[
            GainYearTotal(year=y, gain=eur(year_gain[y]), incomplete=year_incomplete[y])
            for y in sorted(year_gain, reverse=True)
        ],
    )


async def notifications(session: AsyncSession, user_id: str, f: ListFilters) -> NotificationList:
    """Alerts derived from the connections, filtered by provider and paged."""
    rows = derive(await ConnectionRepository(session).owned_by(user_id), datetime.now(UTC))
    by_account: dict[str, list[Movement]] = defaultdict(list)
    context: dict[str, tuple[AccountRow, ConnectionRow]] = {}
    for movement, account, connection in await PortfolioRepository(session).latest_psd2_movements(
        user_id
    ):
        by_account[account.id].append(movement)
        context[account.id] = (account, connection)
    for account_id, movements in by_account.items():
        account, connection = context[account_id]
        if note := balance_mismatch(account, connection, movements):
            rows.append(note)
    rows = sorted(
        (n for n in rows if not f.provider or n.provider_id == f.provider),
        key=lambda n: n.created_at,
        reverse=True,
    )
    start = (f.page - 1) * f.page_size
    return NotificationList(
        items=rows[start : start + f.page_size], page=f.page, page_size=f.page_size, total=len(rows)
    )


async def connections(
    session: AsyncSession, user_id: str, registry: Registry, f: ListFilters
) -> ConnectionList:
    """Every connection with its state; accepted file formats come from the adapter manifest."""
    rows = [
        c
        for c in await ConnectionRepository(session).owned_by(user_id)
        if not f.provider or c.provider_id == f.provider
    ]
    start = (f.page - 1) * f.page_size
    items: list[Connection] = []
    for c in rows[start : start + f.page_size]:
        manifest = next(
            (
                m
                for m in registry.manifests()
                if (m.provider_id, m.channel) == (c.provider_id, c.channel)
            ),
            None,
        )
        items.append(
            Connection(
                id=c.id,
                provider_id=c.provider_id,
                provider_name=manifest.provider_name if manifest else c.provider_id,
                channel=cast(Channel, c.channel),
                status=c.status,
                reason=c.reason,
                status_since=c.status_since,
                last_success_at=c.last_success_at,
                consent_expires_at=c.consent_expires_at,
                file_formats=(
                    [f.format_id for f in FORMATS]
                    if c.channel in FILE_CHANNELS
                    else (sorted(manifest.file_formats) if manifest else [])
                ),
            )
        )
    return ConnectionList(items=items, page=f.page, page_size=f.page_size, total=len(rows))
