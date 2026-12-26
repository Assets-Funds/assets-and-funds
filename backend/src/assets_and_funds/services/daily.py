"""The daily job: refresh rates, read every connection, take the snapshot."""

from collections.abc import Awaitable, Callable
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.exceptions import AafError
from assets_and_funds.models import Connection
from assets_and_funds.reference import ecb
from assets_and_funds.reference.prices import Quote, load_quotes
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.services.income_profile import INCOME_KEYS, refresh_income
from assets_and_funds.services.snapshot import ensure_snapshot
from assets_and_funds.services.sync import Outcome, sync_connection
from assets_and_funds.telemetry import get_logger
from assets_and_funds.vault import SecretBox

RateLoader = Callable[[date], Awaitable[list[tuple[date, str, Decimal]]]]
PriceLoader = Callable[[list[str]], Awaitable[dict[str, Quote]]]


async def load_ecb_rates(since: date) -> list[tuple[date, str, Decimal]]:
    """Download the ECB rates from ``since`` on."""
    api = ReadOnlyClient(ecb.BASE_URL, ecb.LIMITS)
    try:
        return await ecb.fetch_rates(api, since)
    finally:
        await api.aclose()


async def refresh_rates(engine: AsyncEngine, load: RateLoader, now: datetime) -> None:
    """Fetch the days missing since the last stored rate; a failure only logs."""
    async with AsyncSession(engine) as session, session.begin():
        repo = FxRepository(session)
        latest = await repo.latest_day()
        try:
            rows = await load(
                latest + timedelta(days=1) if latest else now.date() - timedelta(days=30)
            )
        except AafError as exc:
            get_logger().warning(f"Rates not refreshed: {type(exc).__name__}")
            return
        await repo.upsert(rows)


async def refresh_prices(engine: AsyncEngine, load: PriceLoader) -> int:
    """Reprice the file and manual positions that have a mapped symbol; return how many changed.

    Yahoo's last close wins over the file's price: it is never older than a day or two.
    """
    async with AsyncSession(engine) as session, session.begin():
        repo = PriceRepository(session)
        sources = await repo.sources()
        if not sources:
            return 0
        quotes = await load(sorted(set(sources.values())))
        return sum([await repo.apply(i, quotes[s]) for i, s in sources.items() if s in quotes])


async def refresh_suggestions(engine: AsyncEngine, owners: list[str | None], now: datetime) -> None:
    """Refresh the income suggestions of each owner in its own transaction; a failure only logs."""
    for user_id in owners:
        if user_id is None:
            continue
        try:
            async with AsyncSession(engine) as session, session.begin():
                await refresh_income(session, user_id, now)
        except Exception as exc:  # one owner must not stop the others; the text may hold data
            get_logger().warning(f"Income not refreshed: {type(exc).__name__}")


async def run_daily(  # noqa: PLR0913
    engine: AsyncEngine,
    registry: Registry,
    box: Callable[[], SecretBox],
    now: datetime,
    load_rates: RateLoader = load_ecb_rates,
    load_prices: PriceLoader = load_quotes,
    only: str | None = None,
) -> dict[str, Outcome]:
    """Run the whole daily cycle and return each connection's outcome.

    At startup the same function is the catch-up: if the machine was off at 00:00 UTC the
    snapshot is taken now, with the real time in ``captured_at``.
    """
    await refresh_rates(engine, load_rates, now)
    async with AsyncSession(engine) as session:
        query = select(Connection.id).where(Connection.enabled)
        if only:
            query = query.where(Connection.id == only)
        ids = list(await session.scalars(query))
    outcomes = {cid: await sync_connection(engine, registry, box, cid, now) for cid in ids}
    await refresh_prices(engine, load_prices)
    async with AsyncSession(engine) as session, session.begin():
        owners = list(await session.scalars(select(Connection.user_id).distinct()))
        for user_id in owners:  # one photo per owner; None is the unclaimed data
            await ensure_snapshot(session, user_id, now)
        # A user without connections left still has to lose the old suggestions.
        suggested = await ProfileRepository(session).list_users_with_suggestions(INCOME_KEYS)
    await refresh_suggestions(engine, list(dict.fromkeys([*owners, *suggested])), now)
    return outcomes
