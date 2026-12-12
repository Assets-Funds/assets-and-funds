"""Trading 212 public API (``v0``, beta): cash, positions and instrument metadata.

Official channel with a personal key. Create the key with the ``account``, ``portfolio`` and
``metadata`` scopes only; never an order scope. Only Invest and Stocks ISA accounts exist in it.
"""

import time
from base64 import b64encode
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from decimal import Decimal

import httpx
from pydantic import BaseModel, SecretStr, TypeAdapter, ValidationError

from assets_and_funds.adapters.base import CashBalance, PositionRead, ProviderAdapterManifest
from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import ParseError, ReauthRequired
from assets_and_funds.schemas.common import InstrumentKind

LIVE = "https://live.trading212.com/api/v0"
SUMMARY, POSITIONS, INSTRUMENTS = (
    "/equity/account/summary",
    "/equity/positions",
    "/equity/metadata/instruments",
)
# Seconds between calls, from the provider's documented per-account limits.
LIMITS = {SUMMARY: 5.0, POSITIONS: 1.0, INSTRUMENTS: 50.0}
METADATA_TTL = 600.0  # the provider refreshes it every 10 minutes


class _Cash(BaseModel):
    availableToTrade: Decimal  # noqa: N815 - provider field names
    inPies: Decimal  # noqa: N815
    reservedForOrders: Decimal  # noqa: N815


class _Summary(BaseModel):
    cash: _Cash
    currency: str
    id: int


class _InstrumentRef(BaseModel):
    currency: str
    isin: str | None = None
    name: str
    ticker: str


class _Position(BaseModel):
    averagePricePaid: Decimal  # noqa: N815
    currentPrice: Decimal  # noqa: N815
    instrument: _InstrumentRef
    quantity: Decimal


class _Metadata(BaseModel):
    ticker: str
    type: str


_KINDS: dict[str, InstrumentKind] = {"STOCK": "stock", "ETF": "etf"}


def _parse[T](model: type[T], payload: object) -> T:
    """Validate a provider payload; a changed format becomes ``ParseError``."""
    try:
        return TypeAdapter(model).validate_python(payload)
    except ValidationError as exc:
        fields = ", ".join(".".join(map(str, e["loc"])) for e in exc.errors())
        raise ParseError(f"Trading 212 response changed: {fields}") from None


class Trading212Adapter:
    """Reads Trading 212 through its official API."""

    manifest = ProviderAdapterManifest(
        provider_id="trading212",
        provider_name="Trading 212",
        channel="official-api",
        capabilities=frozenset({"cash", "etfs", "stocks"}),
        auth="api_key",
        credential_fields=("api_key", "api_secret"),
        realtime=True,
    )

    def __init__(
        self,
        base_url: str = LIVE,
        transport: httpx.AsyncBaseTransport | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        """Create the adapter. ``transport`` and ``now`` are replaced in tests."""
        self._base_url, self._transport, self._now = base_url, transport, now
        self._metadata: tuple[float, dict[str, str]] | None = None

    def _client(self, credentials: Mapping[str, SecretStr]) -> ReadOnlyClient:
        try:
            key, secret = credentials["api_key"], credentials["api_secret"]
        except KeyError:
            raise ReauthRequired("Trading 212 needs api_key and api_secret") from None
        raw = f"{key.get_secret_value()}:{secret.get_secret_value()}"
        auth = "Basic " + b64encode(raw.encode()).decode()
        return ReadOnlyClient(
            self._base_url, LIMITS, headers={"Authorization": auth}, transport=self._transport
        )

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        """Read the account cash: free, in pies and reserved for orders."""
        api = self._client(credentials)
        try:
            summary = _parse(_Summary, await api.get(SUMMARY))
        finally:
            await api.aclose()
        cash = summary.cash
        total = cash.availableToTrade + cash.inPies + cash.reservedForOrders
        return [CashBalance(str(summary.id), "Trading 212", summary.currency, total, self._now())]

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        """Read open positions and join them with the instrument type by ticker."""
        api = self._client(credentials)
        try:
            raw = await api.get(POSITIONS)
            types = await self._types(api)
        finally:
            await api.aclose()
        now = self._now()
        positions = _parse(list[_Position], raw)
        return [
            PositionRead(
                isin=p.instrument.isin,
                symbol=p.instrument.ticker,
                name=p.instrument.name,
                kind=_KINDS.get(types.get(p.instrument.ticker, ""), "other"),
                # shortcut: every stock and ETF counts as equity; refine with the X-ray data (H9).
                asset_class="equity",
                currency=p.instrument.currency,
                quantity=p.quantity,
                average_cost=p.averagePricePaid,
                price=p.currentPrice,
                price_date=now,  # the API gives no quote timestamp
                as_of=now,
            )
            for p in positions
        ]

    async def _types(self, api: ReadOnlyClient) -> dict[str, str]:
        cached = self._metadata
        if cached and time.monotonic() - cached[0] < METADATA_TTL:
            return cached[1]
        items = _parse(list[_Metadata], await api.get(INSTRUMENTS))
        types = {i.ticker: i.type for i in items}
        self._metadata = (time.monotonic(), types)
        return types
