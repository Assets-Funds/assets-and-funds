from datetime import date
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError, RateNotFoundError
from assets_and_funds.reference.ecb import BASE_URL, LIMITS, fetch_rates, parse_rates, to_eur
from assets_and_funds.repositories.fx import FxRepository

CSV = (Path(__file__).parent / "fixtures" / "ecb" / "rates.csv").read_text()


def test_parse_rates() -> None:
    rows = parse_rates(CSV)
    assert (date(2026, 12, 11), "USD", Decimal("1.0600")) in rows
    assert len(rows) == 3


def test_changed_format_is_a_parse_error() -> None:
    with pytest.raises(ParseError):
        parse_rates("a,b\n1,2\n")


def test_conversion_divides_by_units_per_eur() -> None:
    assert to_eur(Decimal("106"), "USD", {"USD": Decimal("1.06")}) == Decimal(100)
    assert to_eur(Decimal(5), "EUR", {}) == Decimal(5)
    with pytest.raises(RateNotFoundError):
        to_eur(Decimal(1), "JPY", {})


async def test_fetch_asks_for_a_start_period_only() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=CSV)

    api = ReadOnlyClient(BASE_URL, LIMITS, transport=httpx.MockTransport(handler))
    assert len(await fetch_rates(api, date(2026, 12, 1))) == 3
    assert seen[0].url.params["startPeriod"] == "2026-12-01"


@pytest.mark.usefixtures("database")
async def test_latest_rate_on_or_before_a_day() -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        repo = FxRepository(session)
        await repo.upsert(parse_rates(CSV))
        await repo.upsert([(date(2026, 12, 11), "USD", Decimal("1.07"))])  # replaces
        assert await repo.latest_day() == date(2026, 12, 11)
        saturday = await repo.rates_on(date(2026, 12, 12))
        assert saturday == {"USD": Decimal("1.07"), "GBP": Decimal("0.85")}
        assert (await repo.rates_on(date(2026, 12, 10)))["USD"] == Decimal("1.05")
    await engine.dispose()
