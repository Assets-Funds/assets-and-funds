"""The only HTTP client adapters may use: GET, on an allowlist of paths, with limits and retries."""

import asyncio
import time
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx

from assets_and_funds.exceptions import ProviderUnavailable, ReauthRequired


class PathNotAllowedError(Exception):
    """The adapter tried to read a path it did not declare."""


class ReadOnlyClient:
    """GET-only client. There is no method that could send a write request.

    Every path must be declared with its minimum interval between calls, which is the
    provider's rate limit; the client waits instead of provoking a ``429``.
    """

    def __init__(  # noqa: PLR0913
        self,
        base_url: str,
        allowed: Mapping[str, float],
        *,
        headers: Mapping[str, str] | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout: float = 10.0,
        retries: int = 3,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        before_request: Callable[[], Awaitable[None]] | None = None,
        retry_timeouts: bool = True,
    ) -> None:
        """Create the client.

        Args:
            base_url: Provider API root.
            allowed: Readable paths mapped to their minimum seconds between calls.
            headers: Default headers, usually the authorization.
            transport: Replaces the network in tests.
            timeout: Seconds before a call fails.
            retries: Extra attempts after a ``429``, a ``5xx`` or a network error.
            sleep: Replaces ``asyncio.sleep`` in tests.
            before_request: Awaited before every attempt, for a limit shared between clients.
            retry_timeouts: ``False`` gives up on the first call that times out, so a hung
                provider costs one ``timeout`` only.
        """
        self._allowed = dict(allowed)
        self._retries = retries
        self._sleep = sleep
        self._before_request = before_request
        self._retry_timeouts = retry_timeouts
        self._last_call: dict[str, float] = {}
        self._http = httpx.AsyncClient(
            base_url=base_url, headers=dict(headers or {}), transport=transport, timeout=timeout
        )

    async def get(self, path: str, **params: str) -> Any:  # noqa: ANN401 - provider JSON
        """Read ``path`` and return its JSON.

        Raises:
            PathNotAllowedError: If ``path`` is not on the allowlist.
            ReauthRequired: On ``401`` or ``403``.
            ProviderUnavailable: On any other failure, after the retries.
        """
        return (await self._fetch(path, params)).json()

    async def get_text(self, path: str, **params: str) -> str:
        """Read ``path`` and return its body as text (CSV and the like). Same errors as ``get``."""
        return (await self._fetch(path, params)).text

    async def get_bytes(self, path: str, **params: str) -> bytes:
        """Read ``path`` and return its body untouched (PDFs). Same errors as ``get``."""
        return (await self._fetch(path, params)).content

    async def _fetch(self, path: str, params: dict[str, str]) -> httpx.Response:
        """Send the GET with the allowlist, rate limit and retries.

        Raises:
            PathNotAllowedError: If ``path`` is not on the allowlist.
            ReauthRequired: On ``401`` or ``403``.
            ProviderUnavailable: On any other failure, after the retries.
        """
        if path not in self._allowed:
            raise PathNotAllowedError(path)
        for attempt in range(self._retries + 1):
            await self._wait_turn(path)
            if self._before_request is not None:
                await self._before_request()
            try:
                response = await self._http.get(path, params=params)
            except httpx.TimeoutException:
                if not self._retry_timeouts:
                    break
                response = None
            except httpx.TransportError:
                response = None
            if response is not None:
                if response.status_code in (401, 403):
                    raise ReauthRequired(f"{path} refused the credentials ({response.status_code})")
                if response.status_code == httpx.codes.OK:
                    return response
                if (
                    response.status_code != httpx.codes.TOO_MANY_REQUESTS
                    and response.status_code < 500
                ):
                    raise ProviderUnavailable(f"{path} answered {response.status_code}")
            if attempt < self._retries:
                await self._sleep(0.5 * 2**attempt)
        raise ProviderUnavailable(f"{path} did not answer")

    async def _wait_turn(self, path: str) -> None:
        last = self._last_call.get(path)
        if last is not None:
            wait = self._allowed[path] - (time.monotonic() - last)
            if wait > 0:
                await self._sleep(wait)
        self._last_call[path] = time.monotonic()

    async def aclose(self) -> None:
        """Close the connection pool."""
        await self._http.aclose()
