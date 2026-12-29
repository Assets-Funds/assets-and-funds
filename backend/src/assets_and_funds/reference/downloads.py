"""Cache and rate limit of the history downloads, in memory and shared by the whole process.

Only public market data goes through here, so every user shares it.
"""

import asyncio
import time
from collections import deque
from collections.abc import Awaitable, Callable, Hashable
from typing import cast

CACHE_SECONDS = 15 * 60
MAX_REQUESTS = 50  # outbound requests in any window, retries included
WINDOW_SECONDS = 60


class Downloads:
    """Remember successful downloads for a while and space out the requests."""

    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        """Start empty.

        Args:
            clock: Replaces ``time.monotonic`` in tests.
            sleep: Replaces ``asyncio.sleep`` in tests.
        """
        self._clock = clock
        self._sleep = sleep
        self._cache: dict[Hashable, tuple[float, object]] = {}
        self._pending: dict[Hashable, asyncio.Future[object]] = {}
        self._sent: deque[float] = deque()

    async def wait_for_slot(self) -> None:
        """Wait until one more request fits in the window, and count it."""
        while True:
            now = self._clock()
            while self._sent and now - self._sent[0] >= WINDOW_SECONDS:
                self._sent.popleft()
            # Nothing is awaited between the check and the count, so no lock is needed, and a
            # waiter cancelled while it sleeps holds nothing.
            if len(self._sent) < MAX_REQUESTS:
                self._sent.append(now)
                return
            await self._sleep(WINDOW_SECONDS - (now - self._sent[0]))

    async def cached[T](self, key: Hashable, download: Callable[[], Awaitable[T]]) -> T:
        """Give the value of ``key``, downloading it only if no one has or is doing so.

        Args:
            key: Everything that changes the answer.
            download: Reads the value; what it raises reaches every caller waiting for it and
                is not remembered.

        Returns:
            The value, downloaded at most ``CACHE_SECONDS`` ago.
        """
        while True:
            entry = self._cache.get(key)
            if entry is not None and self._clock() < entry[0]:
                return cast("T", entry[1])  # a key always holds what its download returns
            pending = self._pending.get(key)
            if pending is None:
                return await self._download(key, download)
            # ``wait`` does not cancel the download when this caller is cancelled.
            await asyncio.wait([pending])
            if not pending.cancelled():  # if its caller gave up, one of the waiters takes over
                return cast("T", pending.result())

    async def _download[T](self, key: Hashable, download: Callable[[], Awaitable[T]]) -> T:
        pending: asyncio.Future[object] = asyncio.get_running_loop().create_future()
        self._pending[key] = pending
        try:
            value = await download()
        except Exception as exc:
            pending.set_exception(exc)
            pending.exception()  # marked as read: there may be no one waiting
            raise
        except BaseException:
            pending.cancel()
            raise
        else:
            now = self._clock()
            # Expired entries go on every write; the request limit bounds the live ones.
            self._cache = {k: v for k, v in self._cache.items() if now < v[0]}
            self._cache[key] = (now + CACHE_SECONDS, value)
            pending.set_result(value)
            return value
        finally:
            del self._pending[key]


shared = Downloads()
