from datetime import UTC, datetime
from decimal import Decimal

import httpx
import pytest
from pydantic import SecretStr

from assets_and_funds.adapters.myinvestor import MyInvestorAdapter
from assets_and_funds.exceptions import ParseError, ReauthRequired

NOW = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
CREDS = {"token": SecretStr("Bearer abc")}


def _inv(isin: str, shares: str, value: str, **extra: object) -> dict[str, object]:
    return {
        "isin": isin, "investmentName": f"Name {isin}", "shares": shares, "averageCost": "10",
        "liquidationValue": value, "liquidationValueDate": "2026-12-11T00:00:00.000Z",
        "liquidationValueCurrency": "EUR", **extra,
    }  # fmt: skip


ANSWERS: dict[str, object] = {
    "/cperf-server/api/v2/cash-accounts/self": [
        {
            "accountId": "41",
            "alias": None,
            "enabledBalance": 493.18,
            "currency": "EUR",
            "iban": "ES0000000000000000001234",
        }
    ],  # fmt: skip
    "/cperf-server/api/v2/securities-accounts/self-basic": [{"accountId": "42"}],
    "/cperf-server/api/v2/securities-accounts/42": {
        "securitiesAccountInvestments": {
            "INDEXED_FUND": {"investmentList": [_inv("IE0000000001", "308.949", "10.8717")]},
            "BROKER": {
                "investmentList": [
                    _inv("NL0000000002", "2", "56.8", brokerProductType="RV"),
                    _inv("IE0000000003", "3", "43.7", brokerProductType="ETF"),
                ]
            },
        }
    },
}


def adapter(seen: list[httpx.Request] | None = None, status: int = 200) -> MyInvestorAdapter:
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        body = ANSWERS[request.url.path]
        return httpx.Response(status, json={"payload": {"data": body}})

    return MyInvestorAdapter(transport=httpx.MockTransport(handler), now=lambda: NOW)


async def test_cash_is_the_available_balance_and_sends_the_bearer() -> None:
    seen: list[httpx.Request] = []
    [cash] = await adapter(seen).get_cash(CREDS)
    assert (cash.balance, cash.iban_masked) == (Decimal("493.18"), "…1234")
    assert seen[0].headers["authorization"] == "Bearer abc"
    assert {r.method for r in seen} == {"GET"}


async def test_positions_map_funds_shares_and_etfs() -> None:
    positions = await adapter().get_positions(CREDS)
    assert [p.kind for p in positions] == ["fund", "stock", "etf"]
    fund = positions[0]
    assert (fund.quantity, fund.price, fund.price_date.day) == (
        Decimal("308.949"),
        Decimal("10.8717"),
        11,
    )


async def test_an_expired_token_asks_for_reauth() -> None:
    with pytest.raises(ReauthRequired):
        await adapter(status=401).get_cash(CREDS)


async def test_a_changed_format_is_a_parse_error() -> None:
    ANSWERS_BAD = httpx.MockTransport(lambda r: httpx.Response(200, json={"nope": 1}))
    with pytest.raises(ParseError):
        await MyInvestorAdapter(transport=ANSWERS_BAD).get_cash(CREDS)
