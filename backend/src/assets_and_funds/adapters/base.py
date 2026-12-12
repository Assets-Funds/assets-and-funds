"""What every adapter declares and returns (fase 1, §8)."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Literal, Protocol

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


class ProviderAdapter(Protocol):
    """Read methods only: an adapter exposes no way to write to a provider."""

    manifest: ProviderAdapterManifest

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        """Read the cash accounts."""
        ...

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        """Read the open positions."""
        ...
