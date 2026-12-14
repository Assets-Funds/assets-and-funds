import asyncio
from collections.abc import Mapping
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from assets_and_funds.adapters.base import CashBalance, PositionRead, ProviderAdapterManifest
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ProviderUnavailable, ReauthRequired
from assets_and_funds.models import Connection, Position, Snapshot
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.services.daily import run_daily
from assets_and_funds.services.snapshot import ensure_snapshot
from assets_and_funds.services.sync import sync_connection
from assets_and_funds.services.valuation import valuate
from assets_and_funds.vault import SecretBox, generate_key

NOW = datetime(2026, 12, 12, 10, 0, tzinfo=UTC)
BOX = SecretBox(SecretStr(generate_key()))


class FakeAdapter:
    manifest = ProviderAdapterManifest(
        provider_id="fake", provider_name="Fake", channel="official-api",
        capabilities=frozenset({"cash"}), auth="api_key", realtime=True,
    )  # fmt: skip

    def __init__(self) -> None:
        self.fail: Exception | None = None
        self.held = ["AAA", "BBB"]

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        if self.fail:
            raise self.fail
        return [CashBalance("acc", "Cash", "EUR", Decimal("100.00"), NOW)]

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        return [
            PositionRead(
                f"XX000000{s}",
                s,
                s,
                "stock",
                "equity",
                "USD",
                Decimal(2),
                Decimal(10),
                Decimal("53"),
                NOW,
                NOW,
            )  # fmt: skip
            for s in self.held
        ]


async def setup() -> tuple[AsyncEngine, FakeAdapter, Registry, str]:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("fake", "Fake", "official-api", BOX.seal({}))
        await FxRepository(session).upsert([(date(2026, 12, 11), "USD", Decimal("1.06"))])
        cid = c.id
    adapter = FakeAdapter()
    registry = Registry()
    registry.register(adapter)
    return engine, adapter, registry, cid


@pytest.mark.usefixtures("database")
async def test_sync_values_everything_in_eur() -> None:
    engine, _, registry, cid = await setup()
    assert await sync_connection(engine, registry, lambda: BOX, cid, NOW) == "ok"
    async with AsyncSession(engine) as session:
        v = await valuate(session, None, NOW)
    assert v.cash_eur == Decimal("100.00")
    assert sum(p.value_eur for p in v.positions) == Decimal("200.00")  # 2 x (2 x 53 / 1.06)
    assert v.total_eur == Decimal("300.00")
    assert v.warnings == []
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_failure_keeps_last_good_data_and_warns() -> None:
    engine, adapter, registry, cid = await setup()
    await sync_connection(engine, registry, lambda: BOX, cid, NOW)
    adapter.fail = ProviderUnavailable("network down")
    later = NOW + timedelta(hours=1)
    assert await sync_connection(engine, registry, lambda: BOX, cid, later) == "failed"
    async with AsyncSession(engine) as session:
        v = await valuate(session, None, later)
        status = (await session.get(Connection, cid)).status  # type: ignore[union-attr]
    assert (v.total_eur, status) == (Decimal("300.00"), "error")
    assert [w.code for w in v.warnings] == ["error"]
    adapter.fail = ReauthRequired("refused")
    await sync_connection(engine, registry, lambda: BOX, cid, later)
    async with AsyncSession(engine) as session:
        assert (await valuate(session, None, later)).warnings[0].code == "needs-reauth"
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_positions_no_longer_held_are_removed() -> None:
    engine, adapter, registry, cid = await setup()
    await sync_connection(engine, registry, lambda: BOX, cid, NOW)
    adapter.held = ["AAA"]
    await sync_connection(engine, registry, lambda: BOX, cid, NOW)
    async with AsyncSession(engine) as session:
        assert await session.scalar(select(func.count()).select_from(Position)) == 1
    await engine.dispose()


async def no_rates(since: date) -> list[tuple[date, str, Decimal]]:
    return []


@pytest.mark.usefixtures("database")
async def test_one_snapshot_per_day_with_real_capture_time() -> None:
    engine, _, registry, _ = await setup()
    late = datetime(2026, 12, 12, 9, 17, tzinfo=UTC)  # the laptop was off at 00:00
    await run_daily(engine, registry, lambda: BOX, late, no_rates)
    await run_daily(engine, registry, lambda: BOX, late + timedelta(hours=2), no_rates)
    async with AsyncSession(engine) as session, session.begin():
        [snap] = (await session.scalars(select(Snapshot))).all()
        assert (snap.day, snap.captured_at, snap.total_value_eur) == (
            date(2026, 12, 12), late, Decimal("300.00"),
        )  # fmt: skip
        assert await ensure_snapshot(session, None, late) is None
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_sync_command_reads_one_connection(monkeypatch: pytest.MonkeyPatch) -> None:
    from typer.testing import CliRunner

    from assets_and_funds import cli

    engine, _, registry, cid = await setup()
    await engine.dispose()
    monkeypatch.setattr(cli, "default_registry", lambda: registry)
    monkeypatch.setattr(cli, "load_box", lambda _: BOX)
    monkeypatch.setattr(cli, "load_ecb_rates", no_rates)
    result = await asyncio.to_thread(CliRunner().invoke, cli.app, ["sync", "--connection", cid])
    assert result.exit_code == 0, result.output
    assert f"{cid}  ok" in result.output


@pytest.mark.usefixtures("database")
async def test_daily_cycle_skips_file_connections_and_reprices_them() -> None:
    from assets_and_funds.imports.service import import_file
    from assets_and_funds.reference.prices import Quote
    from assets_and_funds.repositories.prices import PriceRepository

    engine, _, registry, _ = await setup()
    csv = (
        "isin,symbol,name,kind,asset_class,currency,quantity,market_value,unrealized_gain,value_date\n"
        "IE000N4ZYX28,,Fund,fund,equity,EUR,10,100,0,2026-12-10\n"
    )
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        file_id = c.id
        await import_file(session, c.id, "p.csv", csv.encode(), NOW)
        await PriceRepository(session).set_source("IE000N4ZYX28", "FUND.F")

    async def prices(symbols: list[str]) -> dict[str, Quote]:
        return {"FUND.F": Quote("FUND.F", "EUR", date(2026, 12, 11), Decimal("12.5"))}

    out = await run_daily(engine, registry, lambda: BOX, NOW, no_rates, prices)
    assert out[file_id] == "skipped"  # no adapter exists and a read would wipe the file's data
    async with AsyncSession(engine) as session:
        [p] = (
            await session.scalars(select(Position).where(Position.connection_id == file_id))
        ).all()
        assert (p.price, p.price_date.date()) == (Decimal("12.5"), date(2026, 12, 11))
    await engine.dispose()
