from datetime import UTC, datetime
from decimal import Decimal

import httpx
import pytest
from pydantic import SecretStr

from assets_and_funds.adapters.myinvestor import (
    MyInvestorAdapter,
    _Investment,
    _kind,
)
from assets_and_funds.exceptions import ParseError, ReauthRequired

NOW = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)
CREDS = {"token": SecretStr("Bearer abc")}
PDF = b"%PDF-1.7 synthetic"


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
    "/cperf-server/api/v2/cash-accounts/41/remuneration": {
        "remunerationDate": "2026-11-01T00:00:00.000Z",
        "remunerationPercentage": 0.3,
        "calculateTaeAverage": 0,
    },
    "/cperf-server/api/v2/securities-accounts/self-basic": [{"accountId": "42"}],
    "/cperf-server/api/v2/customers/self/documents/fiscal": [
        {"documentUuid": "u-1", "name": "INFORMACION FISCAL 2024"}
    ],
    "/cperf-server/api/v2/cash-accounts/self/documents": [
        {"documentUuid": "u-2", "name": "Informe de costes y gastos MIFID 2025.pdf"},
        {"documentUuid": "u-3", "name": "Costes y gastos 2025.pdf"},
        {"documentUuid": "u-4", "name": "Contrato 2025.pdf"},
    ],
    "/cperf-server/api/v3/securities-accounts/42/orders": [
        {
            "reference": "R1",
            "isin": "IE0000000001",
            "fundName": "Fund",
            "currency": "EUR",
            "operationType": "INVESTMENT_FUNDS_SUBSCRIPTION",
            "status": "COMPLETE",
            "cash": 150,
            "shares": 13.797,
            "amountBuyVL": 10.8719,
            "orderDate": "2026-12-10T00:00:00.000+0000",
        },
        {
            "reference": "R2",
            "isin": "IE0000000001",
            "fundName": "Fund",
            "currency": "EUR",
            "operationType": "INTERNAL_TRANSFER_REIMBURSEMENT",
            "status": "IN_PROGRESS",
            "cash": 250,
            "shares": 0,
            "amountBuyVL": None,
            "orderDate": "2026-12-11T00:00:00.000+0000",
        },
        {
            "reference": "R3",
            "isin": "IE0000000001",
            "fundName": "Fund",
            "currency": "EUR",
            "operationType": "INVESTMENT_FUND_REIMBURSEMENT",
            "status": "COMPLETE",
            "cash": 60,
            "shares": 5,
            "amountBuyVL": 12,
            "orderDate": "2026-12-12T00:00:00.000+0000",
        },
    ],  # fmt: skip
    "/broker/v2/stock-orders": [
        {
            "id": "S1",
            "toolName": "NVIDIA",
            "operation": "VENTA RV CONTADO",
            "status": "REJECTED",
            "shares": 1,
            "amount": 125,
            "currency": "EUR",
            "orderDate": "2026-11-15T00:00:00.000Z",
        },
        {
            "id": "S2",
            "toolName": "NVIDIA",
            "operation": "COMPRA RV CONTADO",
            "status": "COMPLETE",
            "shares": 2,
            "amount": 0,
            "currency": "EUR",
            "orderDate": "2026-11-13T00:00:00.000Z",
        },
        {
            "id": "S3",
            "toolName": "NVIDIA",
            "operation": "CANCELACION EJERCICIO DERECHOS SUSCRIP.",
            "status": "COMPLETE",
            "shares": 1,
            "amount": 0,
            "currency": "EUR",
            "orderDate": "2026-11-13T00:00:00.000Z",
        },
    ],  # fmt: skip
    "/cperf-server/api/v2/securities-accounts/42/investment-summary/funds/IE0000000001/added-values": {  # noqa: E501
        "investmentAddedValue": 3000,  # 308.949 shares that cost 3000 with the switches
    },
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


@pytest.fixture(autouse=True)
def _no_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("assets_and_funds.adapters.myinvestor.INTERVAL", 0.0)


def adapter(seen: list[httpx.Request] | None = None, status: int = 200) -> MyInvestorAdapter:
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        if request.url.path.endswith("/x-ray") or "/signedes/" in request.url.path:
            return httpx.Response(status, content=PDF, headers={"content-type": "application/pdf"})
        body = ANSWERS[request.url.path]
        return httpx.Response(status, json={"payload": {"data": body}})

    return MyInvestorAdapter(transport=httpx.MockTransport(handler), now=lambda: NOW)


async def test_cash_is_the_available_balance_and_sends_the_bearer() -> None:
    seen: list[httpx.Request] = []
    [cash] = await adapter(seen).get_cash(CREDS)
    assert (cash.balance, cash.iban_masked) == (Decimal("493.18"), "…1234")
    assert seen[0].headers["authorization"] == "Bearer abc"
    assert {r.method for r in seen} == {"GET"}


async def test_cash_reads_the_remuneration_as_a_fraction() -> None:
    [cash] = await adapter().get_cash(CREDS)
    assert (cash.interest_configured, cash.interest_effective) == (Decimal("0.003"), None)


@pytest.mark.parametrize(
    ("group", "product"), [("MANAGED_FUND", None), ("MANAGED_FUND", "RV"), ("BROKER", None)]
)
def test_kind_of_unconfirmed_share_is_not_stock(group: str, product: str | None) -> None:
    investment = _Investment.model_validate(
        _inv("IE0000000004", "1", "10", brokerProductType=product)
    )
    assert _kind(group, investment) == "other"


async def test_positions_map_funds_shares_and_etfs() -> None:
    positions = await adapter().get_positions(CREDS)
    assert [p.kind for p in positions] == ["fund", "stock", "etf"]
    fund = positions[0]
    assert (fund.quantity, fund.price, fund.price_date.day) == (
        Decimal("308.949"),
        Decimal("10.8717"),
        11,
    )
    assert fund.average_cost == Decimal(3000) / Decimal("308.949")
    assert [p.average_cost for p in positions[1:]] == [Decimal(10), Decimal(10)]  # not funds


async def test_the_xray_the_tax_and_the_cost_reports_are_downloaded_untouched() -> None:
    seen: list[httpx.Request] = []
    xray, tax, mifid, costs = await adapter(seen).get_documents(CREDS)
    assert (xray.kind, xray.period, xray.media_type, xray.content) == (
        "morningstar-xray", "2026-12-14", "application/pdf", PDF,
    )  # fmt: skip
    assert (tax.kind, tax.period, tax.content) == ("tax-report", "2024", PDF)
    assert [(d.kind, d.period) for d in (mifid, costs)] == [
        ("mifid-report", "2025"), ("cost-report", "2025"),
    ]  # fmt: skip
    signed = [r.url.path.rsplit("/", 1)[-1] for r in seen if "/signedes/" in r.url.path]
    assert signed == ["u-1", "u-2", "u-3"]  # the contract is neither of them: never downloaded


async def test_orders_map_side_kind_and_status_and_leave_open_ones_without_a_price() -> None:
    bought, switched, *_ = await adapter().get_orders(CREDS)
    assert (bought.side, bought.kind, bought.status, bought.quantity, bought.price) == (
        "buy", "market", "completed", Decimal("13.797"), Decimal("10.8719"),
    )  # fmt: skip
    assert (switched.side, switched.kind, switched.status) == ("sell", "fund-switch", "in-progress")
    assert (switched.quantity, switched.price) == (None, None)


async def test_stock_orders_are_asked_per_held_isin_and_rights_operations_are_left_out() -> None:
    seen: list[httpx.Request] = []
    orders = await adapter(seen).get_orders(CREDS)
    stocks = [o for o in orders if o.key.startswith("S")]
    assert [(o.key, o.side, o.status, o.quantity) for o in stocks] == [
        ("S1", "sell", "cancelled", Decimal(1)), ("S2", "buy", "completed", Decimal(2)),
    ]  # fmt: skip
    asked = [r.url.params["isin"] for r in seen if r.url.path == "/broker/v2/stock-orders"]
    assert asked == ["NL0000000002", "IE0000000003"]  # the fund is not asked for


async def test_an_expired_token_asks_for_reauth() -> None:
    with pytest.raises(ReauthRequired):
        await adapter(status=401).get_cash(CREDS)


async def test_a_changed_format_is_a_parse_error() -> None:
    ANSWERS_BAD = httpx.MockTransport(lambda r: httpx.Response(200, json={"nope": 1}))
    with pytest.raises(ParseError):
        await MyInvestorAdapter(transport=ANSWERS_BAD).get_cash(CREDS)


@pytest.mark.usefixtures("database")
async def test_the_session_endpoint_stores_the_token_and_reads(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from fastapi.testclient import TestClient
    from sqlalchemy import event
    from sqlalchemy.ext.asyncio import AsyncSession

    from assets_and_funds.adapters.registry import Registry
    from assets_and_funds.config import get_settings
    from assets_and_funds.db import make_engine
    from assets_and_funds.main import create_app
    from assets_and_funds.repositories.connections import ConnectionRepository
    from assets_and_funds.vault import generate_key
    from tests.test_views import _no_job, add_user

    monkeypatch.setenv("AAF_MASTER_KEY", generate_key())
    get_settings.cache_clear()
    owner, stranger = await add_user("mi@example.test"), await add_user("other@example.test")
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        row = await ConnectionRepository(session).add(
            "myinvestor", "MyInvestor", "private-api", None
        )
        row.user_id = "id-mi@example.test"
        row_id = row.id
    registry = Registry()
    registry.register(adapter())
    app = create_app()
    app.state.registry = registry
    app.router.lifespan_context = _no_job
    held: list[int] = []  # connections out of the pool at each checkout
    event.listen(
        app.state.engine.sync_engine,
        "checkout",
        lambda *_: held.append(app.state.engine.pool.checkedout()),
    )
    url = f"/connections/{row_id}/session"
    with TestClient(app, base_url="http://localhost") as client:
        denied = client.post(
            url, json={"token": "t"}, headers={"Authorization": f"Bearer {stranger}"}
        )
        assert denied.status_code == 404
        ok = client.post(url, json={"token": "t"}, headers={"Authorization": f"Bearer {owner}"})
        assert ok.json() == {"outcome": "ok"}
        again = client.post(url, json={"token": "t"}, headers={"Authorization": f"Bearer {owner}"})
        assert again.json() == {"outcome": "ok"}  # the same day replaces the X-Ray, never doubles
        assert max(held) == 1  # a request never waits on the pool while holding a connection
        mine = {"Authorization": f"Bearer {owner}"}
        listed = client.get("/documents?kind=morningstar-xray", headers=mine).json()
        assert (listed["total"], listed["items"][0]["size_bytes"]) == (1, len(PDF))
        assert client.get("/documents?kind=tax-report", headers=mine).json()["total"] == 1
        doc_id = listed["items"][0]["id"]
        assert client.get(f"/documents/{doc_id}/file", headers=mine).content == PDF
        orders = client.get("/orders", headers=mine).json()
        assert orders["total"] == 5  # re-reading updates the known orders, never doubles them
        assert orders["items"][0]["instrument"]["isin"] and orders["items"][0]["source"] == {
            "provider": "myinvestor", "channel": "private-api",
        }  # fmt: skip
        open_ = client.get("/orders?status=in-progress", headers=mine).json()
        assert [o["side"] for o in open_["items"]] == ["sell"] and open_["items"][0][
            "price"
        ] is None
        assert (
            client.get("/orders", headers={"Authorization": f"Bearer {stranger}"}).json()["total"]
            == 0
        )
        theirs = {"Authorization": f"Bearer {stranger}"}
        gains = client.get("/realized-gains", headers=mine).json()
        [sale] = gains["items"]
        # 5 of the 13.797 shares bought for 150 are sold for 60
        assert (sale["gain"]["amount"], sale["method"], sale["incomplete"]) == (
            "5.64", "computed-fifo", False,
        )  # fmt: skip
        assert [(t["year"], t["gain"]["amount"]) for t in gains["totals_by_year"]] == [
            (2026, "5.64")
        ]
        assert client.get("/realized-gains", headers=theirs).json()["total"] == 0
        assert client.get("/documents", headers=theirs).json()["total"] == 0
        assert client.get(f"/documents/{doc_id}/file", headers=theirs).status_code == 404
    await engine.dispose()
