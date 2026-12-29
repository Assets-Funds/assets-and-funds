import asyncio
from datetime import date

import httpx
import pytest

from assets_and_funds.exceptions import ProviderUnavailable
from assets_and_funds.reference import downloads
from assets_and_funds.reference.downloads import CACHE_SECONDS, MAX_REQUESTS, Downloads
from assets_and_funds.reference.ecb import load_rate_histories
from assets_and_funds.reference.prices import load_histories

SINCE, UNTIL = date(2026, 12, 1), date(2026, 12, 2)


class Clock:
    """Time that moves only when told to, or when someone sleeps."""

    def __init__(self) -> None:
        self.now = 0.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


class Download:
    """A download that finishes when released."""

    def __init__(self, error: Exception | None = None) -> None:
        self.calls = 0
        self.error = error
        self.release = asyncio.Event()

    async def __call__(self) -> int:
        self.calls += 1
        await self.release.wait()
        if self.error:
            raise self.error
        return self.calls


def ready(error: Exception | None = None) -> Download:
    download = Download(error)
    download.release.set()
    return download


async def settle() -> None:
    for _ in range(5):
        await asyncio.sleep(0)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    fake = Clock()
    monkeypatch.setattr(downloads, "shared", Downloads(fake, fake.sleep))
    return fake


@pytest.fixture
def requests(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Answer in place of the network, keeping the path of every request."""
    seen: list[str] = []

    async def answer(_: httpx.AsyncHTTPTransport, request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        if "chart" not in request.url.path:
            return httpx.Response(200, text="CURRENCY,TIME_PERIOD,OBS_VALUE\nUSD,2026-12-01,1.06\n")
        bar = {
            "meta": {
                "currency": "EUR",
                "dataGranularity": "1d",
                "exchangeTimezoneName": "Europe/Madrid",
            },
            "timestamp": [1796115600],
            "indicators": {"adjclose": [{"adjclose": [10.0]}]},
        }
        return httpx.Response(200, json={"chart": {"result": [bar]}})

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", answer)
    return seen


async def test_loaders_second_run_is_served_from_the_cache(
    clock: Clock, requests: list[str]
) -> None:
    first = await load_histories(["X"], SINCE, UNTIL), await load_rate_histories(["USD"], SINCE)
    second = await load_histories(["X"], SINCE, UNTIL), await load_rate_histories(["USD"], SINCE)

    assert second == first
    assert list(first[0]) == ["X"] and list(first[1]) == ["USD"]
    assert len(requests) == 2


async def test_loaders_another_period_downloads_again(clock: Clock, requests: list[str]) -> None:
    await load_histories(["X"], SINCE, UNTIL)
    await load_histories(["X"], SINCE, date(2026, 12, 3))
    await load_rate_histories(["USD"], SINCE)
    await load_rate_histories(["USD"], UNTIL)

    assert len(requests) == 4


async def test_cached_entry_expires_after_the_ttl(clock: Clock, requests: list[str]) -> None:
    await load_rate_histories(["USD"], SINCE)
    clock.now = CACHE_SECONDS - 1
    await load_rate_histories(["USD"], SINCE)
    before = len(requests)
    clock.now = CACHE_SECONDS
    await load_rate_histories(["USD"], SINCE)

    assert (before, len(requests)) == (1, 2)


async def test_cached_failure_is_not_remembered() -> None:
    with pytest.raises(ProviderUnavailable):
        await downloads.shared.cached("key", ready(ProviderUnavailable("down")))

    assert await downloads.shared.cached("key", ready()) == 1


@pytest.mark.parametrize("loader", ["prices", "rates"])
async def test_loaders_request_over_the_limit_waits_for_the_window(
    clock: Clock, requests: list[str], loader: str
) -> None:
    for _ in range(MAX_REQUESTS):
        await downloads.shared.wait_for_slot()
    clock.now = 10

    if loader == "prices":
        await load_histories(["X"], SINCE, UNTIL)
    else:
        await load_rate_histories(["USD"], SINCE)

    assert clock.slept == [50]
    assert len(requests) == 1


async def test_wait_for_slot_allows_the_limit_without_waiting(clock: Clock) -> None:
    for _ in range(MAX_REQUESTS):
        await downloads.shared.wait_for_slot()

    assert clock.slept == []


async def test_loaders_every_retry_takes_a_slot(
    clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def refuse(_: httpx.AsyncHTTPTransport, __: httpx.Request) -> httpx.Response:
        return httpx.Response(500)

    async def no_wait(_: float) -> None:
        return None

    for _ in range(MAX_REQUESTS - 2):
        await downloads.shared.wait_for_slot()
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", refuse)
    monkeypatch.setattr(asyncio, "sleep", no_wait)  # the backoff of the client

    assert await load_rate_histories(["USD"], SINCE) == {}
    assert clock.slept == [60]  # the third of the four attempts did not fit


async def test_cached_concurrent_callers_of_a_key_download_once() -> None:
    download = Download()
    callers = [asyncio.create_task(downloads.shared.cached("key", download)) for _ in range(3)]
    await settle()
    download.release.set()

    assert await asyncio.gather(*callers) == [1, 1, 1]
    assert download.calls == 1


async def test_cached_concurrent_callers_share_a_failure() -> None:
    download = Download(ProviderUnavailable("down"))
    callers = [asyncio.create_task(downloads.shared.cached("key", download)) for _ in range(2)]
    await settle()
    download.release.set()

    results = await asyncio.gather(*callers, return_exceptions=True)

    assert [type(r) for r in results] == [ProviderUnavailable] * 2
    assert download.calls == 1


async def test_cached_cancelled_downloader_hands_over_to_a_waiter() -> None:
    download = Download()
    first = asyncio.create_task(downloads.shared.cached("key", download))
    second = asyncio.create_task(downloads.shared.cached("key", download))
    await settle()
    first.cancel()
    await settle()
    download.release.set()

    assert await second == 2
    assert first.cancelled()


async def test_cached_cancelled_waiter_leaves_the_download_running() -> None:
    download = Download()
    first = asyncio.create_task(downloads.shared.cached("key", download))
    second = asyncio.create_task(downloads.shared.cached("key", download))
    await settle()
    second.cancel()
    await settle()
    download.release.set()

    assert await first == 1
    assert second.cancelled()


async def test_wait_for_slot_cancelled_waiter_takes_no_slot() -> None:
    clock = Clock()

    async def forever(_: float) -> None:
        await asyncio.Event().wait()

    limited = Downloads(clock, forever)
    for _ in range(MAX_REQUESTS):
        await limited.wait_for_slot()
    waiter = asyncio.create_task(limited.wait_for_slot())
    await settle()
    waiter.cancel()
    await settle()
    clock.now = 60

    async with asyncio.timeout(1):
        for _ in range(MAX_REQUESTS):
            await limited.wait_for_slot()

    assert waiter.cancelled()
