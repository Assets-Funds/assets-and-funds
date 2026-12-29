from collections.abc import AsyncIterator, Mapping, Sequence
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.base import CashBalance, MovementRead
from assets_and_funds.db import make_engine
from assets_and_funds.imports.manual import set_account, set_position
from assets_and_funds.models import Connection, Snapshot
from assets_and_funds.reference.ecb import load_rate_histories
from assets_and_funds.reference.prices import PricePoint
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.prices import PriceRepository
from assets_and_funds.services.history import month_ends
from assets_and_funds.services.simulation_inputs import (
    SimulationInputs,
    build_portfolio,
    load_portfolio,
    load_stored_inputs,
    prepare_inputs,
)
from assets_and_funds.services.valuation import Valuation
from assets_and_funds.services.views import summary
from tests.test_views import add_user

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
TODAY = "2026-12-11"
LAST_MONTH = date(2026, 11, 30)
USER, OTHER = "id-me@example.test", "id-other@example.test"
ISIN = "IE000N4ZYX28"


@pytest.fixture
async def session(database: None) -> AsyncIterator[AsyncSession]:
    await add_user("me@example.test")
    await add_user("other@example.test")
    engine = make_engine()
    async with AsyncSession(engine) as open_session, open_session.begin():
        await FxRepository(open_session).upsert([(date(2026, 12, 11), "USD", Decimal("1.25"))])
        yield open_session
    await engine.dispose()


async def connect(
    session: AsyncSession, provider: str, channel: str = "manual", user: str = USER
) -> Connection:
    connection = await ConnectionRepository(session).add(provider, provider, channel, None)
    connection.user_id = user
    connection.last_success_at = NOW
    return connection


async def hold(
    session: AsyncSession,
    connection: Connection,
    quantity: str = "10",
    currency: str = "EUR",
    isin: str = ISIN,
    price_date: str = TODAY,
) -> None:
    row = {
        "isin": isin, "symbol": "", "name": "Fund", "kind": "fund", "asset_class": "equity",
        "currency": currency, "quantity": quantity, "average_cost": "1", "price": "10",
        "price_date": price_date,
    }  # fmt: skip
    await set_position(session, connection.id, row, NOW)


async def deposit(
    session: AsyncSession, connection: Connection, balance: str, currency: str = "EUR"
) -> None:
    row = {
        "account": currency, "name": "Cash", "currency": currency,
        "balance": balance, "balance_date": TODAY,
    }  # fmt: skip
    await set_account(session, connection.id, row, NOW)


async def live_cash(
    session: AsyncSession, connection: Connection, balance: str, iban: str | None = None
) -> None:
    cash = CashBalance("live", "Cash", "EUR", Decimal(balance), NOW, iban_masked=iban)
    await PortfolioRepository(session).save_cash(connection.id, [cash])


def codes(inputs: SimulationInputs) -> list[str]:
    return [issue.code for issue in inputs.issues]


def test_build_portfolio_without_anything_held_is_blocked() -> None:
    inputs = build_portfolio(Valuation(NOW.date(), [], [], []), NOW)

    assert (inputs.total_eur, inputs.holdings, inputs.cash) == (Decimal(0), (), ())
    assert codes(inputs) == ["empty-portfolio"]
    assert not inputs.is_ready


async def test_load_portfolio_mixed_currencies_reconciles_with_the_summary(
    session: AsyncSession,
) -> None:
    broker = await connect(session, "degiro")
    await hold(session, broker, currency="USD")
    await deposit(session, broker, "20")
    await deposit(session, broker, "50", currency="USD")

    inputs = await load_portfolio(session, USER, NOW)

    shown = await summary(session, USER, NOW)
    assert inputs.total_eur == Decimal("140.00") == Decimal(shown.total_value.amount)
    assert inputs.invested_eur + inputs.cash_eur == inputs.total_eur
    assert [(c.currency, c.value_eur) for c in inputs.cash] == [
        ("EUR", Decimal(20)),
        ("USD", Decimal(40)),
    ]
    [holding] = inputs.holdings
    assert (holding.weight, holding.invested_weight) == (Decimal(80) / Decimal(140), Decimal(1))
    assert inputs.is_ready


async def test_load_portfolio_cash_only_has_no_holdings(session: AsyncSession) -> None:
    await deposit(session, await connect(session, "degiro"), "100")

    inputs = await load_portfolio(session, USER, NOW)

    assert (inputs.holdings, inputs.invested_eur, inputs.cash[0].weight) == (
        (),
        Decimal(0),
        Decimal(1),
    )
    assert inputs.is_ready


async def test_load_portfolio_negative_cash_keeps_its_sign(session: AsyncSession) -> None:
    broker = await connect(session, "degiro")
    await hold(session, broker)
    await deposit(session, broker, "-200")

    inputs = await load_portfolio(session, USER, NOW)

    assert (inputs.total_eur, inputs.cash[0].value_eur) == (Decimal(-100), Decimal(-200))
    assert (inputs.holdings[0].weight, inputs.cash[0].weight) == (Decimal(0), Decimal(0))
    assert codes(inputs) == ["non-positive-total"]


async def test_load_portfolio_zero_quantity_is_not_a_holding(session: AsyncSession) -> None:
    await hold(session, await connect(session, "degiro"), quantity="0")

    inputs = await load_portfolio(session, USER, NOW)

    assert (inputs.holdings, codes(inputs)) == ((), ["empty-portfolio"])


async def test_load_portfolio_reports_stale_data_and_skips_disabled(
    session: AsyncSession,
) -> None:
    stale = await connect(session, "degiro")
    await hold(session, stale, price_date="2026-12-06")
    stale.last_success_at = NOW - timedelta(days=3)
    disabled = await connect(session, "bank")
    await deposit(session, disabled, "500")
    disabled.enabled = False

    inputs = await load_portfolio(session, USER, NOW)

    assert inputs.total_eur == Decimal(100)
    assert codes(inputs) == ["stale-connection", "stale-price"]
    assert inputs.is_ready


async def test_load_portfolio_currency_without_rate_blocks(session: AsyncSession) -> None:
    broker = await connect(session, "degiro")
    await deposit(session, broker, "100")
    await deposit(session, broker, "100", currency="JPY")

    inputs = await load_portfolio(session, USER, NOW)

    assert inputs.total_eur == Decimal(100)
    assert [(i.code, i.blocking, i.subject) for i in inputs.issues] == [
        ("unvalued-item", True, "Cash")
    ]


async def test_load_portfolio_file_and_live_copy_blocks_until_one_is_disabled(
    session: AsyncSession,
) -> None:
    file = await connect(session, "trading212", "file-import")
    await deposit(session, file, "100")
    await live_cash(session, await connect(session, "trading212", "official-api"), "100")

    blocked = await load_portfolio(session, USER, NOW)
    file.enabled = False
    fixed = await load_portfolio(session, USER, NOW)

    assert [(i.code, i.subject) for i in blocked.issues] == [("duplicate-source", "cash:EUR")]
    assert (fixed.total_eur, fixed.issues) == (Decimal(100), ())


@pytest.mark.parametrize(("first", "second"), [("psd2", "private-api"), ("file-import", "manual")])
async def test_load_portfolio_same_provider_through_two_channels_blocks(
    session: AsyncSession, first: str, second: str
) -> None:
    for channel in (first, second):
        await live_cash(session, await connect(session, "myinvestor", channel), "100")

    inputs = await load_portfolio(session, USER, NOW)

    assert [(i.code, i.subject) for i in inputs.issues] == [("duplicate-source", "cash:EUR")]


async def test_load_portfolio_same_iban_in_two_connections_blocks(session: AsyncSession) -> None:
    for _ in range(2):
        connection = await connect(session, "myinvestor", "private-api")
        await live_cash(session, connection, "100", iban="…1234")

    inputs = await load_portfolio(session, USER, NOW)

    assert codes(inputs) == ["duplicate-source"]


async def test_load_portfolio_live_cash_and_manual_at_another_provider_is_fine(
    session: AsyncSession,
) -> None:
    await live_cash(session, await connect(session, "myinvestor", "private-api"), "100")
    await deposit(session, await connect(session, "other"), "100")

    inputs = await load_portfolio(session, USER, NOW)

    assert (inputs.total_eur, inputs.issues) == (Decimal(200), ())


async def test_load_portfolio_same_isin_at_two_providers_is_added_up(
    session: AsyncSession,
) -> None:
    await hold(session, await connect(session, "degiro"))
    await hold(session, await connect(session, "myinvestor"), quantity="5")

    inputs = await load_portfolio(session, USER, NOW)

    [holding] = inputs.holdings
    assert (holding.value_eur, len(holding.connection_ids)) == (Decimal(150), 2)
    assert inputs.issues == ()


async def test_load_portfolio_reads_nothing_of_another_user(session: AsyncSession) -> None:
    await deposit(session, await connect(session, "degiro"), "100")
    theirs = await connect(session, "trading212", "official-api", user=OTHER)
    await live_cash(session, theirs, "999")
    await hold(session, await connect(session, "bank", user=OTHER))

    inputs = await load_portfolio(session, USER, NOW)

    assert (inputs.total_eur, inputs.holdings, inputs.issues) == (Decimal(100), (), ())


async def test_load_portfolio_surfaces_a_balance_mismatch(session: AsyncSession) -> None:
    bank = await connect(session, "bank", "psd2")
    await live_cash(session, bank, "100")
    movements = [
        MovementRead(
            "live",
            str(day),
            date(2026, 12, day),
            None,
            Decimal(10),
            "EUR",
            "x",
            None,
            "transfer",
            "booked",
            Decimal(after),
            "EUR",
            True,
        )  # fmt: skip
        for day, after in ((10, "50"), (11, "100"))
    ]
    await PortfolioRepository(session).save_movements(bank.id, movements)

    inputs = await load_portfolio(session, USER, NOW)

    assert [(i.code, i.blocking, i.subject) for i in inputs.issues] == [
        ("balance-mismatch", False, "bank")
    ]


def closes(
    last: date = LAST_MONTH, months: int = 130, currency: str = "EUR", price: str = "10"
) -> tuple[str, list[PricePoint]]:
    ends = month_ends(date(2000, 1, 1), last + timedelta(days=1))[-months:]
    return currency, [PricePoint(day, Decimal(price)) for day in ends]


class FakeMarket:
    """Histories and rates in place of Yahoo and the ECB; remembers what was asked."""

    def __init__(
        self,
        histories: Mapping[str, tuple[str, list[PricePoint]]] | None = None,
        rates: Mapping[str, list[tuple[date, Decimal]]] | None = None,
    ) -> None:
        self.histories = histories or {}
        self.rates = rates or {}
        self.symbols: list[str] = []
        self.currencies: list[str] = []

    async def load_history(
        self, symbols: Sequence[str], since: date, until: date
    ) -> dict[str, tuple[str, list[PricePoint]]]:
        self.symbols += symbols
        return {s: self.histories[s] for s in symbols if s in self.histories}

    async def load_rates(
        self, currencies: Sequence[str], since: date
    ) -> dict[str, list[tuple[date, Decimal]]]:
        self.currencies += currencies
        return {c: self.rates[c] for c in currencies if c in self.rates}

    async def prepare(
        self, session: AsyncSession, proxies: Mapping[str, str] | None = None
    ) -> SimulationInputs:
        stored = await load_stored_inputs(session, USER, NOW)
        return await prepare_inputs(stored, proxies, self.load_history, self.load_rates)


async def two_holdings(session: AsyncSession) -> dict[str, str]:
    """Hold two funds of equal value, priced as ``AAA`` and ``BBB``; return ids by symbol."""
    broker = await connect(session, "degiro")
    await hold(session, broker)
    await hold(session, broker, isin="IE00B4L5Y983")
    repo = PriceRepository(session)
    await repo.set_source(ISIN, "AAA")
    await repo.set_source("IE00B4L5Y983", "BBB")
    holdings = (await load_portfolio(session, USER, NOW)).holdings
    by_isin = {h.isin: h.instrument_id for h in holdings}
    return {"AAA": by_isin[ISIN], "BBB": by_isin["IE00B4L5Y983"]}


async def test_prepare_inputs_runs_after_the_read_transaction_ends(
    session: AsyncSession,
) -> None:
    await two_holdings(session)
    market = FakeMarket({"AAA": closes(), "BBB": closes()})
    stored = await load_stored_inputs(session, USER, NOW)
    await session.commit()

    inputs = await prepare_inputs(stored, None, market.load_history, market.load_rates)

    assert inputs.is_ready
    assert not session.in_transaction()


async def test_prepare_inputs_long_histories_are_ready(session: AsyncSession) -> None:
    await two_holdings(session)
    market = FakeMarket({"AAA": closes(), "BBB": closes()})

    inputs = await market.prepare(session)

    assert inputs.is_ready
    assert (inputs.issues, len(inputs.common_months), inputs.uncovered_weight) == (
        (), 129, Decimal(0),
    )  # fmt: skip
    assert inputs.common_months[-1] == LAST_MONTH
    assert market.currencies == []


async def test_prepare_inputs_window_under_ten_years_only_warns(session: AsyncSession) -> None:
    await two_holdings(session)
    market = FakeMarket({"AAA": closes(months=37), "BBB": closes()})

    inputs = await market.prepare(session)

    assert inputs.is_ready
    assert codes(inputs) == ["limited-history"]


async def test_prepare_inputs_failed_download_keeps_the_others_and_the_weights(
    session: AsyncSession,
) -> None:
    ids = await two_holdings(session)

    inputs = await FakeMarket({"AAA": closes()}).prepare(session)

    assert [(i.code, i.subject) for i in inputs.issues] == [("missing-prices", ids["BBB"])]
    assert [s.key for s in inputs.series] == [ids["AAA"]]
    assert [h.weight for h in inputs.holdings] == [Decimal("0.5"), Decimal("0.5")]
    assert (inputs.uncovered_weight, inputs.common_months) == (Decimal("0.5"), ())
    assert not inputs.is_ready


@pytest.mark.parametrize("isin", ["IE000N4ZYX28", ""])
async def test_prepare_inputs_without_a_symbol_blocks(session: AsyncSession, isin: str) -> None:
    broker = await connect(session, "degiro")
    row = {
        "isin": isin, "symbol": "OWN", "name": "Fund", "kind": "fund", "asset_class": "equity",
        "currency": "EUR", "quantity": "1", "average_cost": "1", "price": "10",
        "price_date": TODAY,
    }  # fmt: skip
    await set_position(session, broker.id, row, NOW)
    market = FakeMarket()

    inputs = await market.prepare(session)

    assert (codes(inputs), inputs.uncovered_weight) == (["missing-source"], Decimal(1))
    assert market.symbols == []


async def test_prepare_inputs_short_series_blocks(session: AsyncSession) -> None:
    ids = await two_holdings(session)

    inputs = await FakeMarket({"AAA": closes(months=36), "BBB": closes()}).prepare(session)

    assert [(i.code, i.subject) for i in inputs.issues] == [
        ("short-series", ids["AAA"]),
        ("short-common-window", "portfolio"),
    ]
    assert inputs.uncovered_weight == Decimal("0.5")


async def test_prepare_inputs_cut_series_blocks(session: AsyncSession) -> None:
    ids = await two_holdings(session)
    market = FakeMarket({"AAA": closes(last=date(2026, 9, 30)), "BBB": closes()})

    inputs = await market.prepare(session)

    assert [(i.code, i.subject) for i in inputs.issues if i.blocking] == [
        ("stale-series", ids["AAA"])
    ]
    assert inputs.uncovered_weight == Decimal("0.5")


async def test_prepare_inputs_series_that_barely_overlap_block(session: AsyncSession) -> None:
    await two_holdings(session)
    recent = closes(months=2)[1]
    first = closes(last=date(2021, 1, 31), months=37)[1] + recent
    second = closes(last=date(2025, 1, 31), months=37)[1] + recent

    inputs = await FakeMarket({"AAA": ("EUR", first), "BBB": ("EUR", second)}).prepare(session)

    assert inputs.common_months == (LAST_MONTH,)
    assert codes(inputs) == ["short-common-window"]


async def test_prepare_inputs_aligns_closes_on_different_days(session: AsyncSession) -> None:
    await two_holdings(session)
    _, points = closes()
    earlier = [PricePoint(p.day - timedelta(days=3), p.price) for p in points]

    inputs = await FakeMarket({"AAA": ("EUR", points), "BBB": ("EUR", earlier)}).prepare(session)

    assert (len(inputs.common_months), inputs.is_ready) == (129, True)


async def test_prepare_inputs_declared_proxy_replaces_the_series(session: AsyncSession) -> None:
    ids = await two_holdings(session)
    market = FakeMarket({"AAA": closes(), "BBB": closes(), "PROXY.DE": closes()})

    inputs = await market.prepare(session, {ids["BBB"]: "PROXY.DE"})

    assert market.symbols == ["AAA", "PROXY.DE"]
    assert sorted((s.symbol or "", s.is_proxy) for s in inputs.series) == [
        ("AAA", False),
        ("PROXY.DE", True),
    ]
    assert [(i.code, i.blocking, i.subject) for i in inputs.issues] == [
        ("proxy-used", False, ids["BBB"])
    ]


@pytest.mark.parametrize(
    ("held", "symbol"), [(False, "AAA"), (True, "../search"), (True, "A?x=1"), (True, "")]
)
async def test_prepare_inputs_rejects_a_bad_proxy(
    session: AsyncSession, held: bool, symbol: str
) -> None:
    ids = await two_holdings(session)
    market = FakeMarket()

    with pytest.raises(ValueError, match="proxy"):
        await market.prepare(session, {ids["AAA"] if held else "nothing": symbol})

    assert market.symbols == []


async def test_prepare_inputs_deposits_and_snapshots_do_not_change_returns(
    session: AsyncSession,
) -> None:
    await two_holdings(session)
    market = FakeMarket({"AAA": closes(), "BBB": closes()})
    before = await market.prepare(session)

    await deposit(session, await connect(session, "bank"), "1000000")
    session.add_all(
        Snapshot(user_id=USER, day=day, total_value_eur=Decimal(total), payload={})
        for day, total in ((date(2026, 10, 31), 100), (date(2026, 11, 30), 1000100))
    )
    after = await market.prepare(session)

    assert after.series == before.series
    assert all(r == 0 for s in after.series for r in s.returns.values() if r is not None)
    assert after.total_eur == before.total_eur + Decimal(1000000)


async def test_prepare_inputs_asks_only_for_what_the_user_holds(session: AsyncSession) -> None:
    await hold(session, await connect(session, "degiro"))
    await hold(session, await connect(session, "bank", user=OTHER), isin="IE00B4L5Y983")
    await deposit(session, await connect(session, "other", user=OTHER), "1", currency="USD")
    repo = PriceRepository(session)
    await repo.set_source(ISIN, "AAA")
    await repo.set_source("IE00B4L5Y983", "THEIRS")
    market = FakeMarket({"AAA": closes()})

    await market.prepare(session)

    assert (market.symbols, market.currencies) == (["AAA"], [])


async def test_prepare_inputs_euro_cash_only_needs_no_history(session: AsyncSession) -> None:
    await deposit(session, await connect(session, "degiro"), "100")
    market = FakeMarket()

    inputs = await market.prepare(session)

    assert (inputs.holdings, inputs.series, inputs.common_months) == ((), (), ())
    assert (inputs.is_ready, market.symbols, market.currencies) == (True, [], [])


async def test_prepare_inputs_foreign_cash_moves_with_the_rate_only(
    session: AsyncSession,
) -> None:
    await deposit(session, await connect(session, "degiro"), "100", currency="USD")
    rates = [(p.day, Decimal("1.25")) for p in closes()[1]]
    rates[-1] = (LAST_MONTH, Decimal("1.00"))

    inputs = await FakeMarket(rates={"USD": rates}).prepare(session)

    [series] = inputs.series
    assert (series.key, series.returns[LAST_MONTH]) == ("cash:USD", Decimal("0.25"))
    assert inputs.is_ready


async def test_prepare_inputs_pence_listing_needs_the_pound_rate(session: AsyncSession) -> None:
    ids = await two_holdings(session)
    market = FakeMarket({"AAA": closes(currency="GBp"), "BBB": closes()})

    inputs = await market.prepare(session)

    assert market.currencies == ["GBP"]
    assert [(i.code, i.subject) for i in inputs.issues] == [("missing-fx", ids["AAA"])]
    assert inputs.uncovered_weight == Decimal("0.5")


async def test_prepare_inputs_hung_ecb_reports_missing_fx_after_one_short_attempt(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await deposit(session, await connect(session, "degiro"), "100", currency="USD")
    timeouts: list[float] = []

    async def hang(_: httpx.AsyncHTTPTransport, request: httpx.Request) -> httpx.Response:
        timeouts.append(request.extensions["timeout"]["read"])
        raise httpx.ReadTimeout("hung", request=request)

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", hang)
    stored = await load_stored_inputs(session, USER, NOW)

    inputs = await prepare_inputs(stored, None, FakeMarket().load_history, load_rate_histories)

    assert "missing-fx" in codes(inputs)
    assert timeouts == [15.0]


async def test_prepare_inputs_nothing_held_in_a_currency_without_rate_does_not_block(
    session: AsyncSession,
) -> None:
    broker = await connect(session, "degiro")
    await deposit(session, broker, "100")
    await deposit(session, broker, "0", currency="JPY")
    await hold(session, broker, quantity="0", currency="JPY")

    inputs = await FakeMarket().prepare(session)

    assert (inputs.total_eur, inputs.issues) == (Decimal(100), ())
