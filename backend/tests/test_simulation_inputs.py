from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.base import CashBalance, MovementRead
from assets_and_funds.db import make_engine
from assets_and_funds.imports.manual import set_account, set_position
from assets_and_funds.models import Connection
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.services.simulation_inputs import (
    SimulationInputs,
    build_portfolio,
    load_portfolio,
)
from assets_and_funds.services.valuation import Valuation
from assets_and_funds.services.views import summary
from tests.test_views import add_user

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
TODAY = "2026-12-11"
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
