from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError
from assets_and_funds.imports.service import import_file
from assets_and_funds.models import Position
from assets_and_funds.reference import prices
from assets_and_funds.reference.prices import (
    BASE_URL,
    CHART,
    PricePoint,
    Quote,
    fetch_history,
    load_histories,
    parse_history,
    parse_quote,
    parse_series,
)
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


def history(
    adjusted: list[float | None],
    days: list[datetime] | None = None,
    zone: str = "Europe/Madrid",
    granularity: str = "1d",
    close: list[float | None] | None = None,
    currency: str | None = "EUR",
) -> dict[str, object]:
    days = days or [datetime(2026, 12, 1 + i, 8, tzinfo=UTC) for i in range(len(adjusted))]
    meta = {"currency": currency, "exchangeTimezoneName": zone, "dataGranularity": granularity}
    indicators = {"quote": [{"close": close or adjusted}], "adjclose": [{"adjclose": adjusted}]}
    result = {"meta": meta, "timestamp": [int(d.timestamp()) for d in days]}
    return {"chart": {"result": [{**result, "indicators": indicators}]}}


def test_parse_history_uses_the_adjusted_close() -> None:
    # A 2-for-1 split and a dividend move the raw close; the adjusted one shows no jump.
    data = history([50.0, 50.0, 50.0], close=[100.0, 50.0, 49.0])

    currency, points = parse_history("X", data)

    assert currency == "EUR"
    assert [p.price for p in points] == [Decimal(50)] * 3


def test_parse_history_dates_bars_in_the_exchange_timezone() -> None:
    late = datetime(2026, 11, 30, 23, tzinfo=UTC)  # already 1 December in Madrid

    _, points = parse_history("X", history([10.0], days=[late]))

    assert points == [PricePoint(date(2026, 12, 1), Decimal("10.0"))]


def test_parse_history_skips_days_without_a_price() -> None:
    _, points = parse_history("X", history([10.0, None, 11.0]))

    assert [p.day for p in points] == [date(2026, 12, 1), date(2026, 12, 3)]


@pytest.mark.parametrize(
    "data",
    [
        chart([10.0]),  # no adjclose
        history([10.0], granularity="1mo"),
        history([10.0, 0.0]),
        history([-1.0]),
        history([None]),
        history([10.0], zone="Nowhere/City"),
        history([10.0], currency=None),
        {"chart": {"result": None}},
    ],
)
def test_parse_history_rejects_an_unusable_answer(data: dict[str, object]) -> None:
    with pytest.raises(ParseError, match="X"):
        parse_history("X", data)


async def test_fetch_history_asks_for_daily_bars_of_an_explicit_period() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=history([10.0]))

    api = ReadOnlyClient(BASE_URL, {CHART + "X": 0.0}, transport=httpx.MockTransport(handler))

    await fetch_history(api, "X", date(2026, 1, 1), date(2026, 1, 1))

    assert dict(seen[0].url.params) == {
        "period1": "1767225600",
        "period2": "1767312000",
        "interval": "1d",
    }


async def test_load_histories_keeps_the_others_when_one_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == CHART + "BAD":
            return httpx.Response(200, text="<html>")
        return httpx.Response(200, json=history([10.0]))

    api = ReadOnlyClient(
        BASE_URL, {CHART + "BAD": 0.0, CHART + "X": 0.0}, transport=httpx.MockTransport(handler)
    )
    monkeypatch.setattr(prices, "history_client", lambda symbols: api)

    found = await load_histories(["BAD", "X"], date(2026, 12, 1), date(2026, 12, 2))

    assert list(found) == ["X"]
