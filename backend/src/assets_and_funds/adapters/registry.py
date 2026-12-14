"""Which adapters exist. Providers with several channels have one adapter per channel."""

from assets_and_funds.adapters.base import ProviderAdapter, ProviderAdapterManifest
from assets_and_funds.exceptions import AafError


class Registry:
    """Adapters indexed by provider and channel."""

    def __init__(self) -> None:
        """Create an empty registry."""
        self._adapters: dict[tuple[str, str], ProviderAdapter] = {}

    def register(self, adapter: ProviderAdapter) -> None:
        """Add an adapter, refusing a second one for the same provider and channel."""
        key = (adapter.manifest.provider_id, adapter.manifest.channel)
        if key in self._adapters:
            raise AafError(f"Adapter already registered for {key}")
        self._adapters[key] = adapter

    def get(self, provider_id: str, channel: str) -> ProviderAdapter:
        """Return the adapter for a connection.

        Raises:
            AafError: If none is registered.
        """
        try:
            return self._adapters[(provider_id, channel)]
        except KeyError:
            raise AafError(f"No adapter for {provider_id} via {channel}") from None

    def manifests(self) -> list[ProviderAdapterManifest]:
        """Return every manifest, in registration order."""
        return [a.manifest for a in self._adapters.values()]


def default_registry() -> Registry:
    """Return the registry with every adapter that exists."""
    from assets_and_funds.adapters.myinvestor import MyInvestorAdapter
    from assets_and_funds.adapters.psd2 import Psd2Adapter
    from assets_and_funds.adapters.trading212 import Trading212Adapter

    registry = Registry()
    registry.register(Trading212Adapter())
    registry.register(Psd2Adapter("bbva", "BBVA"))
    registry.register(Psd2Adapter("santander", "Santander"))
    registry.register(Psd2Adapter("myinvestor", "MyInvestor"))
    registry.register(MyInvestorAdapter())
    return registry
