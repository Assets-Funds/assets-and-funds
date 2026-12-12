import json
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr

from assets_and_funds.adapters.trading212 import Trading212Adapter
from assets_and_funds.exceptions import ParseError, ReauthRequired

FIXTURES = Path(__file__).parent / "fixtures" / "trading212"
NOW = datetime(2026, 12, 12, 10, 0, tzinfo=UTC)
KEY = {"api_key": SecretStr("key"), "api_secret": SecretStr("secret")}
PATHS = {
    "/api/v0/equity/account/summary": "summary.json",
    "/api/v0/equity/positions": "positions.json",
    "/api/v0/equity/metadata/instruments": "instruments.json",
}


def adapter(
    overrides: dict[str, object] | None = None, seen: list[httpx.Request] | None = None
) -> Trading212Adapter:
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        path = request.url.path
        if overrides and path in overrides:
            return httpx.Response(200, json=overrides[path])
        return httpx.Response(200, json=json.loads((FIXTURES / PATHS[path]).read_text()))

    return Trading212Adapter(transport=httpx.MockTransport(handler), now=lambda: NOW)


async def test_cash_is_the_sum_of_its_parts() -> None:
    [cash] = await adapter().get_cash(KEY)
    assert (cash.currency, cash.balance) == ("EUR", Decimal("1350.5"))
    assert cash.external_id == "1234567"


async def test_cash_plus_investments_matches_the_provider_total() -> None:
    summary = json.loads((FIXTURES / "summary.json").read_text())
    [cash] = await adapter().get_cash(KEY)
    invested = Decimal(str(summary["investments"]["currentValue"]))
    assert cash.balance + invested == Decimal(str(summary["totalValue"]))


async def test_positions_keep_instrument_currency_and_precision() -> None:
    positions = await adapter().get_positions(KEY)
    by_isin = {p.isin: p for p in positions}
    usd = by_isin["US0000000001"]
    assert (usd.currency, usd.quantity, usd.price, usd.kind) == (
        "USD", Decimal("10.5"), Decimal("112.25"), "stock",
    )  # fmt: skip
    assert by_isin["IE0000000002"].quantity == Decimal("0.123456")
    assert by_isin["IE0000000002"].average_cost == Decimal("71.123456")
    assert by_isin["IE0000000002"].kind == "etf"
    assert by_isin["ES0000000003"].kind == "other"  # a warrant is neither stock nor ETF


async def test_requests_are_gets_with_basic_auth_and_no_secret_in_the_url() -> None:
    seen: list[httpx.Request] = []
    await adapter(seen=seen).get_cash(KEY)
    [request] = seen
    assert request.method == "GET"
    assert request.headers["authorization"].startswith("Basic ")
    assert "secret" not in str(request.url)


async def test_metadata_is_fetched_once_per_ten_minutes() -> None:
    seen: list[httpx.Request] = []
    api = adapter(seen=seen)
    await api.get_positions(KEY)
    await api.get_positions(KEY)
    assert sum(r.url.path.endswith("instruments") for r in seen) == 1


async def test_changed_format_is_a_parse_error_without_values() -> None:
    broken = [{"averagePricePaid": 1, "currentPrice": 2, "quantity": 3}]  # no instrument
    api = adapter({"/api/v0/equity/positions": broken})
    with pytest.raises(ParseError) as caught:
        await api.get_positions(KEY)
    assert "instrument" in str(caught.value)


async def test_missing_credentials_need_reauth() -> None:
    with pytest.raises(ReauthRequired):
        await adapter().get_cash({})
