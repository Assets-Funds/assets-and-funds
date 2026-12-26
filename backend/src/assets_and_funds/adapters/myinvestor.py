"""MyInvestor private web API: cash, positions, orders and documents, with a pasted bearer token.

Unofficial and read-only (``GET`` only, exact-path allowlist). The token is the one the bank's
own web app uses: it expires in minutes to hours and is never refreshed here, so a read after
it expires fails with ``needs-reauth`` until ``aaf connections reauth`` stores a fresh one.
The user's password is never asked for or stored.
"""

import re
from collections.abc import Callable, Mapping
from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

import httpx
from pydantic import BaseModel, SecretStr, TypeAdapter, ValidationError

from assets_and_funds.adapters.base import (
    CashBalance,
    DocumentRead,
    OrderRead,
    PositionRead,
    ProviderAdapterManifest,
)
from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import ParseError, ReauthRequired
from assets_and_funds.schemas.common import InstrumentKind
from assets_and_funds.schemas.xray import DocumentKind

BASE_URL = "https://api.myinvestor.es"
CASH = "/cperf-server/api/v2/cash-accounts/self"
REMUNERATION = "/cperf-server/api/v2/cash-accounts/{}/remuneration"
SECURITIES = "/cperf-server/api/v2/securities-accounts/"
SECURITIES_LIST = SECURITIES + "self-basic"
XRAY = "/cperf-server/api/v2/documents/securities/{}/x-ray"
FISCAL = "/cperf-server/api/v2/customers/self/documents/fiscal"
REPORTS = "/cperf-server/api/v2/cash-accounts/self/documents"
ORDERS = "/cperf-server/api/v3/securities-accounts/{}/orders"
STOCK_ORDERS = "/broker/v2/stock-orders"
ADDED_VALUES = SECURITIES + "{}/investment-summary/funds/{}/added-values"
SIGNED = "/cperf-server/api/v2/customers/self/documents/signedes/{}"
INTERVAL = 5.0  # seconds between calls: two reads per sync, nothing to hurry for
# shortcut: headers copied from the web app; upgrade if the bank starts refusing this version.
WEB_HEADERS = {
    "Accept": "application/json",
    "Origin": "https://newapp.myinvestor.es",
    "x-myinvestor-app": "version=3.139.0,platform=web",
}


class _Cash(BaseModel):
    accountId: str  # noqa: N815 - provider field names
    alias: str | None = None
    enabledBalance: Decimal  # noqa: N815 - available: the bank's total minus what is withheld
    currency: str
    iban: str | None = None


class _Investment(BaseModel):
    isin: str
    investmentName: str  # noqa: N815
    shares: Decimal
    averageCost: Decimal  # noqa: N815
    liquidationValue: Decimal  # noqa: N815 - price per share or fund unit
    liquidationValueDate: datetime  # noqa: N815
    liquidationValueCurrency: str  # noqa: N815
    brokerProductType: str | None = None  # noqa: N815 - "ETF" for ETFs, "RV" for shares


class _Remuneration(BaseModel):
    remunerationPercentage: Decimal  # noqa: N815 - percent per year: 0.3 is 0.3 %
    calculateTaeAverage: Decimal  # noqa: N815 - percent, 0 while the account holds no balance


class _AddedValues(BaseModel):
    investmentAddedValue: Decimal  # noqa: N815 - what the held shares cost, switches included


class _Account(BaseModel):
    accountId: str  # noqa: N815


class _Fiscal(BaseModel):
    documentUuid: str  # noqa: N815
    name: str  # e.g. "INFORMACION FISCAL 2024": the year closes the name


class _Report(BaseModel):
    documentUuid: str  # noqa: N815
    name: str  # "Informe de costes y gastos MIFID 2024.pdf" or "Costes y gastos 2024"


class _Order(BaseModel):
    reference: str
    isin: str
    fundName: str  # noqa: N815
    operationType: str  # noqa: N815 - INVESTMENT_FUNDS_* or INTERNAL_TRANSFER_*, then _SUBSCRIPTION/_REIMBURSEMENT
    status: Literal["COMPLETE", "IN_PROGRESS", "CANCEL"]
    cash: Decimal
    shares: Decimal
    amountBuyVL: Decimal | None  # noqa: N815 - unit value of the execution
    currency: str
    orderDate: datetime  # noqa: N815


class _StockOrder(BaseModel):
    id: str
    toolName: str  # noqa: N815
    operation: str  # "COMPRA RV CONTADO", "VENTA RV CONTADO", or a rights operation
    status: str
    shares: Decimal
    amount: Decimal  # not reliable: 0 on executed purchases
    currency: str
    orderDate: datetime  # noqa: N815


class _Group(BaseModel):
    investmentList: list[_Investment]  # noqa: N815


class _Securities(BaseModel):
    securitiesAccountInvestments: dict[str, _Group]  # noqa: N815


def _parse[T](model: type[T], payload: object) -> T:
    """Validate the ``payload.data`` of an answer; a changed format becomes ``ParseError``."""
    try:
        data = payload["payload"]["data"]  # type: ignore[index]
        return TypeAdapter(model).validate_python(data)
    except ValidationError as exc:
        fields = ", ".join(".".join(map(str, e["loc"])) for e in exc.errors())
        raise ParseError(f"MyInvestor response changed: {fields}") from None
    except KeyError, TypeError:
        raise ParseError("MyInvestor response changed: payload.data") from None


_STOCK_STATUS: dict[str, Literal["completed", "cancelled"]] = {
    "COMPLETE": "completed",
    "CANCEL": "cancelled",
    "REJECTED": "cancelled",
}
_STATUS: dict[str, Literal["completed", "in-progress", "cancelled"]] = {
    "COMPLETE": "completed",
    "IN_PROGRESS": "in-progress",
    "CANCEL": "cancelled",
}


def _report(report: _Report) -> tuple[DocumentKind, str] | None:
    """Kind and year of a costs report, or ``None`` for any other document of that list."""
    year = re.search(r"\b(20\d{2})\b", report.name)
    name = report.name.lower()
    if not year or "costes y gastos" not in name:
        return None
    kind: DocumentKind = "mifid-report" if "mifid" in name else "cost-report"
    return kind, year[1]


def _broker_isins(securities: _Securities) -> list[str]:
    group = securities.securitiesAccountInvestments.get("BROKER")
    return [i.isin for i in group.investmentList] if group else []


def _stock_orders(raws: list[tuple[str, object]]) -> list[OrderRead]:
    """Buys and sells of shares and ETFs; rights operations are not orders and are left out.

    shortcut: the list can only be asked per ISIN, so a position already sold out is not asked for.
    """
    orders: dict[str, OrderRead] = {}
    for isin, raw in raws:
        for o in _parse(list[_StockOrder], raw):
            if o.operation not in ("COMPRA RV CONTADO", "VENTA RV CONTADO"):
                continue
            try:
                status = _STOCK_STATUS[o.status]
            except KeyError:
                raise ParseError(
                    f"MyInvestor response changed: stock order status {o.status}"
                ) from None
            orders[o.id] = OrderRead(
                key=o.id,
                isin=isin,
                name=o.toolName,
                side="buy" if o.operation.startswith("COMPRA") else "sell",
                kind="market",
                status=status,
                quantity=o.shares,
                price=None,
                cash=o.amount,
                currency=o.currency,
                ordered_on=o.orderDate.date(),
            )
    return list(orders.values())


def _kind(group: str, investment: _Investment) -> InstrumentKind:
    if group == "INDEXED_FUND":
        return "fund"
    if investment.brokerProductType == "ETF":
        return "etf"
    # Only a confirmed share is a stock: the X-ray counts every stock as equity.
    return "stock" if group == "BROKER" and investment.brokerProductType == "RV" else "other"


class MyInvestorAdapter:
    """Reads MyInvestor through the web app's own API."""

    manifest = ProviderAdapterManifest(
        provider_id="myinvestor",
        provider_name="MyInvestor",
        channel="private-api",
        capabilities=frozenset({"cash", "cash_interest", "funds", "etfs", "stocks"}),
        auth="session_with_2fa",
        credential_fields=("token",),
        realtime=False,
    )

    def __init__(
        self,
        base_url: str = BASE_URL,
        transport: httpx.AsyncBaseTransport | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        """Create the adapter. ``transport`` and ``now`` are replaced in tests."""
        self._base_url, self._transport, self._now = base_url, transport, now

    def _client(self, credentials: Mapping[str, SecretStr], *paths: str) -> ReadOnlyClient:
        try:
            token = credentials["token"].get_secret_value().removeprefix("Bearer ").strip()
        except KeyError:
            raise ReauthRequired("MyInvestor needs a token") from None
        return ReadOnlyClient(
            self._base_url,
            {p: INTERVAL for p in paths},
            headers={**WEB_HEADERS, "Authorization": f"Bearer {token}"},
            transport=self._transport,
        )

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        """Read the cash accounts; the balance is the available one, retentions already out."""
        api = self._client(credentials, CASH)
        try:
            accounts = _parse(list[_Cash], await api.get(CASH))
        finally:
            await api.aclose()
        paths = [REMUNERATION.format(a.accountId) for a in accounts]
        api = self._client(credentials, *paths)
        try:
            rates = [_parse(_Remuneration, await api.get(path)) for path in paths]
        finally:
            await api.aclose()
        now = self._now()
        return [
            CashBalance(
                a.accountId,
                a.alias or "Mi Cuenta MyInvestor",
                a.currency,
                a.enabledBalance,
                now,
                f"…{a.iban[-4:]}" if a.iban else None,
                interest_configured=r.remunerationPercentage / 100,
                # shortcut: an average of 0 means no balance was remunerated, so there is no rate.
                interest_effective=r.calculateTaeAverage / 100 or None,
            )
            for a, r in zip(accounts, rates, strict=True)
        ]

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        """Read funds, shares and ETFs of the securities account with the bank's own prices."""
        api = self._client(credentials, SECURITIES_LIST)
        try:
            ids = [a.accountId for a in _parse(list[_Account], await api.get(SECURITIES_LIST))]
        finally:
            await api.aclose()
        paths = [SECURITIES + i for i in ids]
        api = self._client(credentials, *paths)
        try:
            raws = [await api.get(path) for path in paths]
        finally:
            await api.aclose()
        now = self._now()
        positions: list[PositionRead] = []
        for account, raw in zip(ids, raws, strict=True):
            for group, g in _parse(_Securities, raw).securitiesAccountInvestments.items():
                for i in g.investmentList:
                    kind = _kind(group, i)
                    positions.append(
                        PositionRead(
                            isin=i.isin,
                            symbol=None,
                            name=i.investmentName,
                            kind=kind,
                            # shortcut: everything counts as equity; refine with X-ray (H9).
                            asset_class="equity",
                            currency=i.liquidationValueCurrency,
                            quantity=i.shares,
                            average_cost=i.averageCost,
                            price=i.liquidationValue,
                            price_date=i.liquidationValueDate,
                            as_of=now,
                            account=account if kind == "fund" else None,
                        )
                    )
        return await self._with_real_cost(credentials, positions)

    async def _with_real_cost(
        self, credentials: Mapping[str, SecretStr], positions: list[PositionRead]
    ) -> list[PositionRead]:
        """Replace the cost of each fund by what its shares really cost, switches included.

        The summary cost forgets what a switch carried over; the added values list each lot with
        its original cost, and their sum is the return MyInvestor shows.
        """
        funds = [p for p in positions if p.account and p.isin and p.quantity]
        paths = [ADDED_VALUES.format(p.account, p.isin) for p in funds]
        if not paths:
            return positions
        api = self._client(credentials, *paths)
        try:
            costs = {
                p.isin: _parse(_AddedValues, await api.get(path)).investmentAddedValue
                for p, path in zip(funds, paths, strict=True)
            }
        finally:
            await api.aclose()
        return [
            replace(p, average_cost=costs[p.isin] / p.quantity) if p.isin in costs else p
            for p in positions
        ]

    async def get_orders(self, credentials: Mapping[str, SecretStr]) -> list[OrderRead]:
        """Read the fund, share and ETF orders, completed, in progress and cancelled."""
        api = self._client(credentials, SECURITIES_LIST)
        try:
            ids = [a.accountId for a in _parse(list[_Account], await api.get(SECURITIES_LIST))]
        finally:
            await api.aclose()
        paths = [ORDERS.format(i) for i in ids]
        api = self._client(credentials, *paths)
        try:
            raws: list[object] = [await api.get(path) for path in paths]
        finally:
            await api.aclose()
        shares = [SECURITIES + i for i in ids]
        stocks = [STOCK_ORDERS] * len(shares)
        api = self._client(credentials, *shares, *stocks)
        try:
            held = [
                (i, held_isin)
                for i, path in zip(ids, shares, strict=True)
                for held_isin in _broker_isins(_parse(_Securities, await api.get(path)))
            ]
            stock_raws = [
                (isin, await api.get(STOCK_ORDERS, isin=isin, stockAccountId=i, type="ALL"))
                for i, isin in held
            ]
        finally:
            await api.aclose()
        return [*self._fund_orders(raws), *_stock_orders(stock_raws)]

    @staticmethod
    def _fund_orders(raws: list[object]) -> list[OrderRead]:
        return [
            OrderRead(
                key=o.reference,
                isin=o.isin,
                name=o.fundName,
                side="sell" if o.operationType.endswith("REIMBURSEMENT") else "buy",
                kind="fund-switch" if o.operationType.startswith("INTERNAL_TRANSFER") else "market",
                status=_STATUS[o.status],
                quantity=o.shares or None,
                price=o.amountBuyVL,
                cash=o.cash,
                currency=o.currency,
                ordered_on=o.orderDate.date(),
            )
            for raw in raws
            for o in _parse(list[_Order], raw)
        ]

    async def get_documents(self, credentials: Mapping[str, SecretStr]) -> list[DocumentRead]:
        """Download the X-Ray, the yearly tax reports and the costs and charges reports."""
        api = self._client(credentials, SECURITIES_LIST, FISCAL, REPORTS)
        try:
            ids = [a.accountId for a in _parse(list[_Account], await api.get(SECURITIES_LIST))]
            fiscal = _parse(list[_Fiscal], await api.get(FISCAL))
            reports = [
                (r.documentUuid, *found)
                for r in _parse(list[_Report], await api.get(REPORTS))
                if (found := _report(r))
            ]
        finally:
            await api.aclose()
        paths = (
            [XRAY.format(i) for i in ids]
            + [SIGNED.format(f.documentUuid) for f in fiscal]
            + [SIGNED.format(uuid) for uuid, _, _ in reports]
        )
        api = self._client(credentials, *paths)
        try:
            pdfs = [await api.get_bytes(path) for path in paths]
        finally:
            await api.aclose()
        # shortcut: one X-Ray per day and connection (a second securities account would replace it).
        today = self._now().date().isoformat()
        periods = (
            [today] * len(ids) + [f.name.split()[-1] for f in fiscal] + [y for *_, y in reports]
        )
        xrays: list[DocumentKind] = ["morningstar-xray"] * len(ids)
        taxes: list[DocumentKind] = ["tax-report"] * len(fiscal)
        kinds = xrays + taxes + [k for _, k, _ in reports]
        return [
            DocumentRead(k, p, "application/pdf", pdf)
            for k, p, pdf in zip(kinds, periods, pdfs, strict=True)
        ]
