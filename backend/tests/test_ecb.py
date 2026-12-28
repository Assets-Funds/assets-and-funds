from datetime import date
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters.readonly import PathNotAllowedError, ReadOnlyClient
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError, RateNotFoundError
from assets_and_funds.reference import ecb
from assets_and_funds.reference.ecb import (
    BASE_URL,
    LIMITS,
    fetch_rate_history,
    fetch_rates,
    history_client,
    history_path,
    load_rate_histories,
    parse_rates,
    to_eur,
)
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


def history_api(text: str, seen: list[httpx.Request]) -> ReadOnlyClient:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=text)

    return ReadOnlyClient(
        BASE_URL, {history_path("USD"): 0.0}, transport=httpx.MockTransport(handler)
    )


async def test_fetch_rate_history_reads_one_currency_oldest_first() -> None:
    text = "CURRENCY,TIME_PERIOD,OBS_VALUE\n" + "".join(
        f"USD,2026-12-{day},{rate}\n"
        for day, rate in (("11", "1.06"), ("09", "1.05"), ("10", "NaN"))
    )
    seen: list[httpx.Request] = []

    rows = await fetch_rate_history(history_api(text, seen), "USD", date(2026, 12, 1))

    assert rows == [(date(2026, 12, 9), Decimal("1.05")), (date(2026, 12, 11), Decimal("1.06"))]
    assert seen[0].url.path == "/service/data/EXR/D.USD.EUR.SP00.A"
    assert seen[0].url.params["startPeriod"] == "2026-12-01"


@pytest.mark.parametrize(
    "text", ["a,b\n1,2\n", "CURRENCY,TIME_PERIOD,OBS_VALUE\nUSD,2026-12-11,0\n"]
)
async def test_fetch_rate_history_rejects_a_changed_format(text: str) -> None:
    with pytest.raises(ParseError):
        await fetch_rate_history(history_api(text, []), "USD", date(2026, 12, 1))


@pytest.mark.parametrize("currency", ["usd", "US", "USD\n", "../X"])
def test_history_path_rejects_what_is_not_a_currency_code(currency: str) -> None:
    with pytest.raises(RateNotFoundError):
        history_path(currency)


async def test_load_rate_histories_keeps_the_others_when_one_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "GBP" in request.url.path:
            return httpx.Response(404)
        return httpx.Response(200, text="CURRENCY,TIME_PERIOD,OBS_VALUE\nUSD,2026-12-11,1.06\n")

    def client(currencies: list[str]) -> ReadOnlyClient:
        allowed = {history_path(c): 0.0 for c in currencies}
        return ReadOnlyClient(BASE_URL, allowed, transport=httpx.MockTransport(handler))

    monkeypatch.setattr(ecb, "history_client", client)

    found = await load_rate_histories(["GBP", "USD"], date(2026, 12, 1))

    assert found == {"USD": [(date(2026, 12, 11), Decimal("1.06"))]}


async def test_history_client_refuses_a_currency_it_was_not_built_for() -> None:
    api = history_client(["USD"])
    with pytest.raises(PathNotAllowedError):
        await api.get_text(history_path("GBP"))
    await api.aclose()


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
