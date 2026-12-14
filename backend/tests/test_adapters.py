import httpx
import pytest

from assets_and_funds.adapters.base import CashBalance, ProviderAdapterManifest
from assets_and_funds.adapters.readonly import PathNotAllowedError, ReadOnlyClient
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.exceptions import AafError, ProviderUnavailable, ReauthRequired


def client(handler: httpx.MockTransport, sleeps: list[float] | None = None) -> ReadOnlyClient:
    async def sleep(seconds: float) -> None:
        if sleeps is not None:
            sleeps.append(seconds)

    return ReadOnlyClient(
        "https://api.test", {"/ok": 0.0, "/slow": 1.0}, transport=handler, sleep=sleep
    )


async def test_reads_json_with_get_only() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.method)
        return httpx.Response(200, json={"a": 1})

    assert await client(httpx.MockTransport(handler)).get("/ok") == {"a": 1}
    assert seen == ["GET"]


def test_the_client_has_no_write_method() -> None:
    methods = {m for m in dir(ReadOnlyClient) if not m.startswith("_")}
    assert methods == {"get", "get_text", "get_bytes", "aclose"}


async def test_unlisted_path_is_refused_before_any_request() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("no request expected")

    with pytest.raises(PathNotAllowedError):
        await client(httpx.MockTransport(handler)).get("/orders/market")


@pytest.mark.parametrize("status", [401, 403])
async def test_refused_credentials_need_reauth(status: int) -> None:
    transport = httpx.MockTransport(lambda _: httpx.Response(status))
    with pytest.raises(ReauthRequired):
        await client(transport).get("/ok")


async def test_retries_then_succeeds_with_backoff() -> None:
    answers = iter([429, 503, 200])
    sleeps: list[float] = []
    transport = httpx.MockTransport(lambda _: httpx.Response(next(answers), json={}))
    assert await client(transport, sleeps).get("/ok") == {}
    assert sleeps == [0.5, 1.0]


async def test_gives_up_after_the_retries() -> None:
    transport = httpx.MockTransport(lambda _: httpx.Response(500))
    with pytest.raises(ProviderUnavailable):
        await client(transport).get("/ok")


async def test_network_error_is_provider_unavailable() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    with pytest.raises(ProviderUnavailable):
        await client(httpx.MockTransport(handler)).get("/ok")


async def test_other_client_errors_are_not_retried() -> None:
    calls: list[int] = []

    def handler(_: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(404)

    with pytest.raises(ProviderUnavailable):
        await client(httpx.MockTransport(handler)).get("/ok")
    assert len(calls) == 1


async def test_waits_the_declared_interval_between_calls() -> None:
    sleeps: list[float] = []
    transport = httpx.MockTransport(lambda _: httpx.Response(200, json={}))
    api = client(transport, sleeps)
    await api.get("/slow")
    await api.get("/slow")
    assert len(sleeps) == 1
    assert 0 < sleeps[0] <= 1.0


class Dummy:
    manifest = ProviderAdapterManifest(
        provider_id="x", provider_name="X", channel="manual", capabilities=frozenset(),
        auth="none", realtime=False,
    )  # fmt: skip

    async def get_cash(self, credentials: object) -> list[CashBalance]:
        return []

    async def get_positions(self, credentials: object) -> list[object]:
        return []


def test_registry_refuses_duplicates_and_unknown_pairs() -> None:
    registry = Registry()
    registry.register(Dummy())  # type: ignore[arg-type]  # structural stub
    with pytest.raises(AafError):
        registry.register(Dummy())  # type: ignore[arg-type]
    with pytest.raises(AafError):
        registry.get("x", "psd2")
    assert registry.get("x", "manual") is not None
    assert [m.provider_id for m in registry.manifests()] == ["x"]


def test_manifest_cannot_declare_write_access() -> None:
    with pytest.raises(ValueError, match="read_only"):
        ProviderAdapterManifest(
            provider_id="x", provider_name="X", channel="manual", capabilities=frozenset(),
            auth="none", realtime=False, read_only=False,
        )  # fmt: skip


def test_default_registry_has_trading212() -> None:
    from assets_and_funds.adapters.registry import default_registry

    adapter = default_registry().get("trading212", "official-api")
    assert adapter.manifest.credential_fields == ("api_key", "api_secret")
