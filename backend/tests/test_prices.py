from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.service import import_file
from assets_and_funds.models import Position
from assets_and_funds.reference.prices import Quote, parse_quote, parse_series
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.repositories.prices import PriceRepository

NOW = datetime(2026, 12, 13, 10, 0, tzinfo=UTC)
DAY = int(datetime(2026, 12, 11, 8, tzinfo=UTC).timestamp())


def chart(closes: list[float | None], currency: str = "EUR") -> dict[str, object]:
    stamps = [DAY - 86400 * (len(closes) - 1 - i) for i in range(len(closes))]
    return {
        "chart": {
            "result": [
                {
                    "meta": {"currency": currency},
                    "timestamp": stamps,
                    "indicators": {"quote": [{"close": closes}]},
                }
            ]
        }
    }


def test_quote_is_the_last_close_with_float_noise_removed() -> None:
    q = parse_quote("X", chart([55.0, 117.69999694824219, None]))
    assert (q.price, q.day, q.currency) == (Decimal("117.7000"), date(2026, 12, 10), "EUR")


def test_an_answer_without_closes_is_a_parse_error() -> None:
    with pytest.raises(ParseError, match="no price for X"):
        parse_quote("X", chart([None]))
    with pytest.raises(ParseError, match="no price for X"):
        parse_quote("X", {"chart": {"result": None}})


@pytest.mark.usefixtures("database")
async def test_apply_reprices_only_matching_currency() -> None:
    csv = (
        "isin,symbol,name,kind,asset_class,currency,quantity,market_value,unrealized_gain,value_date\n"
        "IE000N4ZYX28,,Fund,fund,equity,EUR,10,100,0,2026-12-10\n"
    )
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add("myinvestor", "MyInvestor", "file-import", None)
        await import_file(session, c.id, "p.csv", csv.encode(), NOW)
        repo = PriceRepository(session)
        assert (
            await repo.apply("IE000N4ZYX28", Quote("F", "USD", date(2026, 12, 11), Decimal(9))) == 0
        )
        assert (
            await repo.apply("IE000N4ZYX28", Quote("F", "EUR", date(2026, 12, 11), Decimal(12)))
            == 1
        )
        [p] = (await session.scalars(select(Position))).all()
        assert p.price == Decimal(12)
    await engine.dispose()


def test_series_keeps_every_close_in_order() -> None:
    currency, points = parse_series("X", chart([55.0, None, 56.5]))
    assert currency == "EUR"
    assert [p.close for p in points] == [Decimal("55.0000"), Decimal("56.5000")]
    assert points[0].at < points[1].at


def test_series_without_closes_is_a_parse_error() -> None:
    with pytest.raises(ParseError, match="no series for X"):
        parse_series("X", chart([None]))
