"""What every adapter declares and returns (fase 1, §8)."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, SecretStr

from assets_and_funds.schemas.common import AssetClass, Channel, InstrumentKind

Capability = Literal[
    "cash", "cash_interest", "funds", "etfs", "stocks", "transactions", "orders", "documents"
]
AuthKind = Literal["api_key", "oauth_consent", "session_with_2fa", "none"]


class ProviderAdapterManifest(BaseModel):
    """What an adapter can do, and how it authenticates."""

    model_config = ConfigDict(frozen=True)

    provider_id: str
    provider_name: str
    channel: Channel
    capabilities: frozenset[Capability]
    auth: AuthKind
    credential_fields: tuple[str, ...] = ()
    realtime: bool
    file_formats: frozenset[str] = frozenset()
    read_only: Literal[True] = True


@dataclass(frozen=True)
class CashBalance:
    """A cash account as the provider reports it."""

    external_id: str
    name: str
    currency: str
    balance: Decimal
    as_of: datetime
    iban_masked: str | None = None
    interest_configured: Decimal | None = None  # annual rate as a fraction: 0.003 is 0.3 %
    interest_effective: Decimal | None = None


@dataclass(frozen=True)
class PositionRead:
    """A holding as the provider reports it. Prices are in the instrument currency."""

    isin: str | None
    symbol: str | None
    name: str
    kind: InstrumentKind
    asset_class: AssetClass
    currency: str
    quantity: Decimal
    average_cost: Decimal
    price: Decimal
    price_date: datetime
    as_of: datetime
    account: str | None = None  # provider account id, when a second read needs it


@dataclass(frozen=True)
class MovementRead:
    """A cash movement as the bank reports it. ``amount`` is negative for money going out."""

    external_account_id: str
    key: str
    booking_date: date
    value_date: date | None
    amount: Decimal
    currency: str
    concept: str
    counterparty: str | None
    kind: Literal["transfer", "card", "interest", "dividend", "fee", "tax", "other"]
    status: Literal["booked", "pending"]
    balance_after: Decimal | None = None
    balance_after_currency: str | None = None
    booking_date_known: bool = False


@runtime_checkable
class MovementSource(Protocol):
    """An adapter that can also list cash movements."""

    async def get_movements(
        self, credentials: Mapping[str, SecretStr], since: date
    ) -> list[MovementRead]:
        """Read the movements booked since ``since`` and every pending one."""
        ...


@dataclass(frozen=True)
class OrderRead:
    """An order as the provider reports it, before it is linked to cash movements.

    ``quantity`` and ``price`` are ``None`` until the order is executed; ``cash`` is the amount
    the provider quotes for the order (the one it blocks for a purchase).
    """

    key: str
    isin: str
    name: str
    side: Literal["buy", "sell"]
    kind: Literal["market", "fund-switch"]
    status: Literal["completed", "in-progress", "cancelled"]
    quantity: Decimal | None
    price: Decimal | None
    cash: Decimal
    currency: str
    ordered_on: date


@runtime_checkable
class OrderSource(Protocol):
    """An adapter that can also list the orders of the securities account."""

    async def get_orders(self, credentials: Mapping[str, SecretStr]) -> list[OrderRead]:
        """Read the orders, including those still in progress."""
        ...


@dataclass(frozen=True)
class DocumentRead:
    """A third-party file, kept byte for byte."""

    kind: str
    period: str
    media_type: str
    content: bytes


@runtime_checkable
class DocumentSource(Protocol):
    """An adapter that can also download the provider's own documents."""

    async def get_documents(self, credentials: Mapping[str, SecretStr]) -> list[DocumentRead]:
        """Download the documents the provider offers today."""
        ...


class ProviderAdapter(Protocol):
    """Read methods only: an adapter exposes no way to write to a provider."""

    manifest: ProviderAdapterManifest

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        """Read the cash accounts."""
        ...

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        """Read the open positions."""
        ...
