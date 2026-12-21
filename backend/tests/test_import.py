from datetime import UTC, datetime
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.formats import detect, read_rows
from assets_and_funds.imports.service import ImportResult, import_file
from assets_and_funds.models import Account, AuthUser, ImportFile, Movement, Position
from assets_and_funds.queries import MovementFilters
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.services.valuation import valuate
from assets_and_funds.services.views import movements

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
POSITIONS = (
    "isin,symbol,name,kind,asset_class,currency,quantity,average_cost,price,price_date\n"
    "IE00B4L5Y983,,World ETF,etf,equity,EUR,10.5,70.1234,78.9,2026-12-11\n"
    ",MANUAL1,Private note,other,other,EUR,1,100,120,2026-12-11\n"
)
CASH = "account,name,currency,balance,balance_date\nES01,Cuenta,EUR,1500.25,2026-12-11\n"


async def count(session: AsyncSession, table: type) -> int:
    return await session.scalar(select(func.count()).select_from(table)) or 0


async def run(content: str, channel: str = "file-import", dry_run: bool = False) -> ImportResult:
    engine = make_engine()
    try:
        async with AsyncSession(engine) as session, session.begin():
            c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", channel, None)
            return await import_file(session, c.id, "f.csv", content.encode(), NOW, dry_run)
    finally:
        await engine.dispose()


def test_header_with_an_unexpected_column_names_it() -> None:
    header, _ = read_rows(POSITIONS.splitlines()[0] + ",extra\n")
    with pytest.raises(ParseError, match=r"unexpected \['extra'\]"):
        detect(header)


@pytest.mark.usefixtures("database")
async def test_import_twice_changes_nothing() -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        first = await import_file(session, c.id, "a.csv", POSITIONS.encode(), NOW)
        again = await import_file(session, c.id, "copy.csv", POSITIONS.encode(), NOW)
        assert (first.status, first.positions) == ("imported", 2)
        assert again.status == "duplicate"
        assert await count(session, ImportFile) == 1
        assert await count(session, Position) == 2
        position = (await session.scalars(select(Position).where(Position.quantity == 10))).first()
        assert position is None
        stored = await session.scalar(select(ImportFile.content))
        assert stored == POSITIONS.encode()
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_one_bad_row_rejects_the_whole_file() -> None:
    bad = POSITIONS + "XX,,Bad,etf,equity,EUR,not-a-number,1,1,2026-12-11\n"
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        with pytest.raises(ParseError, match="line 4: invalid value in column quantity"):
            await import_file(session, c.id, "bad.csv", bad.encode(), NOW)
        assert (await count(session, Position), await count(session, ImportFile)) == (0, 0)
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_dry_run_stores_nothing_and_cash_files_work() -> None:
    result = await run(POSITIONS, dry_run=True)
    assert (result.status, result.positions) == ("dry-run", 2)
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        await import_file(session, c.id, "cash.csv", CASH.encode(), NOW)
        account = await session.scalar(select(Account))
        assert account is not None
        assert (account.balance, account.currency) == (Decimal("1500.25"), "EUR")
        assert await count(session, ImportFile) == 1
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_a_new_positions_file_replaces_the_old_snapshot() -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        await import_file(session, c.id, "a.csv", POSITIONS.encode(), NOW)
        newer = POSITIONS.splitlines()[0] + "\n" + POSITIONS.splitlines()[1] + "\n"
        await import_file(session, c.id, "b.csv", newer.encode(), NOW)
        assert await count(session, Position) == 1
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_api_connections_do_not_accept_files() -> None:
    with pytest.raises(ParseError, match="not from files"):
        await run(POSITIONS, channel="official-api")


@pytest.mark.usefixtures("database")
async def test_manual_entry_validates_like_a_file_and_keeps_the_rest() -> None:
    from assets_and_funds.imports.manual import set_account, set_position

    engine = make_engine()
    row = {
        "isin": "", "symbol": "HOUSE", "name": "Flat share", "kind": "other",
        "asset_class": "real-estate",
        "currency": "EUR", "quantity": "1", "average_cost": "50000", "price": "52000",
        "price_date": "2026-12-01",
    }  # fmt: skip
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("manual", "Manual", "manual", None)
        await import_file(session, c.id, "a.csv", POSITIONS.encode(), NOW)
        await set_position(session, c.id, row, NOW)
        await set_position(session, c.id, {**row, "price": "53000"}, NOW)  # update, no duplicate
        assert await count(session, Position) == 3
        with pytest.raises(ParseError, match="column price"):
            await set_position(session, c.id, {**row, "price": "-1"}, NOW)
        await set_account(
            session, c.id,
            {
                "account": "a", "name": "Cash", "currency": "EUR",
                "balance": "10", "balance_date": "2026-12-01",
            },
            NOW,
        )  # fmt: skip
        assert await count(session, Account) == 1
        assert (await ConnectionRepository(session).get(c.id)).last_success_at == NOW
    await engine.dispose()


VALUED = (
    "isin,symbol,name,kind,asset_class,currency,quantity,market_value,unrealized_gain,value_date\n"
    "IE00B4L5Y983,,World fund,fund,equity,EUR,4,1000.00,-100.00,2026-12-11\n"
)


def test_valued_format_derives_price_and_cost() -> None:
    from assets_and_funds.imports.formats import ValuedCsv

    header, rows = read_rows(VALUED)
    assert isinstance(detect(header), ValuedCsv)
    [p] = ValuedCsv().parse(rows, NOW).positions
    assert (p.price, p.average_cost) == (Decimal(250), Decimal(275))  # cost 1100 / 4 units
    with pytest.raises(ParseError, match="column quantity"):
        ValuedCsv().parse([{**rows[0], "quantity": ""}], NOW)
    with pytest.raises(ParseError, match="column quantity"):
        ValuedCsv().parse([{**rows[0], "quantity": "0"}], NOW)


MOVEMENTS = (
    "Fecha de operación;Fecha de valor;Concepto;Importe;Divisa\n"
    "01/12/2026;02/12/2026;Ingreso;1.234,50;EUR\n"
    "03/12/2026;03/12/2026;Pago;-25,30;EUR\n"
)


def test_myinvestor_movements_parse_spanish_amounts_and_preserve_identical_rows() -> None:
    header, rows = read_rows(MOVEMENTS + MOVEMENTS.splitlines()[1] + "\n")
    parsed = detect(header).parse(rows, NOW)
    assert [m.amount for m in parsed.movements] == [
        Decimal("1234.50"),
        Decimal("-25.30"),
        Decimal("1234.50"),
    ]
    assert len({m.key for m in parsed.movements}) == 3
    assert parsed.movements[0].booking_date.isoformat() == "2026-12-01"
    for invalid in ("NaN", "1.5", "1,2,3"):
        with pytest.raises(ParseError, match="column Importe"):
            detect(header).parse([{**rows[0], "Importe": invalid}], NOW)


@pytest.mark.usefixtures("database")
async def test_myinvestor_movements_reimport_overlapping_rows_without_duplicates() -> None:
    from assets_and_funds.models import Movement

    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        await import_file(session, c.id, "cash.csv", CASH.encode(), NOW)
        result = await import_file(session, c.id, "movements.csv", MOVEMENTS.encode(), NOW)
        assert result.movements == 2
        overlap = MOVEMENTS + "04/12/2026;04/12/2026;Compra;-5,00;EUR\n"
        await import_file(session, c.id, "overlap.csv", overlap.encode(), NOW)
        assert await count(session, Movement) == 3
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_myinvestor_movements_require_an_existing_account() -> None:
    with pytest.raises(ParseError, match="exactly one account"):
        await run(MOVEMENTS)


@pytest.mark.usefixtures("database")
async def test_myinvestor_movements_supplement_private_api_and_keep_sync_state() -> None:
    engine = make_engine()
    # Roll back: global hash uniqueness cannot be restored after cross-connection reimports.
    async with AsyncSession(engine) as session:
        session.add(AuthUser(id="owner", name="Test", email="owner@example.test", created_at=NOW))
        await session.flush()
        connections = ConnectionRepository(session)
        fallback = await connections.add("myinvestor", "MyInvestor", "file-import", None)
        active = await connections.add("myinvestor", "MyInvestor", "private-api", None)
        fallback.user_id = active.user_id = "owner"
        fallback.enabled = False
        await import_file(session, fallback.id, "cash.csv", CASH.encode(), NOW)
        session.add(
            Account(
                connection_id=active.id,
                external_id="ES01",
                name="Cash",
                currency="EUR",
                balance=Decimal("1500.25"),
                balance_as_of=NOW,
            )
        )
        active.set_state("needs-reauth", "expired", NOW)
        active.last_success_at = NOW
        export = MOVEMENTS + "04/12/2026;04/12/2026;Intereses;5,00;EUR\n"
        await import_file(session, fallback.id, "movements.csv", export.encode(), NOW)
        result = await import_file(session, active.id, "movements.csv", export.encode(), NOW)
        again = await import_file(session, active.id, "movements.csv", export.encode(), NOW)
        assert (result.movements, again.status) == (3, "duplicate")
        assert (active.status, active.reason, active.last_success_at) == (
            "needs-reauth",
            "expired",
            NOW,
        )
        assert (await valuate(session, "owner", NOW)).cash_eur == Decimal("1500.25")
        page = await movements(session, "owner", MovementFilters(kind="interest"))
        assert page.total == 1
        assert page.items[0].source.channel == "file-import"
        assert (await movements(session, "owner", MovementFilters())).total == 3
        assert (await movements(session, "other", MovementFilters())).total == 0
        assert await count(session, Movement) == 6
        overlap = export + "05/12/2026;05/12/2026;Comisión;-1,00;EUR\n"
        await import_file(session, active.id, "overlap.csv", overlap.encode(), NOW)
        assert (await movements(session, "owner", MovementFilters())).total == 4
        assert (await movements(session, "owner", MovementFilters(kind="fee"))).total == 1
        with pytest.raises(ParseError, match="only movement files"):
            await import_file(session, active.id, "cash.csv", CASH.encode(), NOW)
        with pytest.raises(ParseError, match="matching currency"):
            await import_file(
                session, active.id, "usd.csv", export.replace("EUR", "USD").encode(), NOW, True
            )
    await engine.dispose()
