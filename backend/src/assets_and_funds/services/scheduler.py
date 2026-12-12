"""The in-process daily job: one run at startup (catch-up) and one every 00:00 UTC."""

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncEngine

from assets_and_funds.adapters.registry import Registry
from assets_and_funds.services.daily import run_daily
from assets_and_funds.telemetry import get_logger
from assets_and_funds.vault import SecretBox


def seconds_until_midnight(now: datetime) -> float:
    """Seconds from ``now`` to the next 00:00 UTC."""
    tomorrow = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return (tomorrow - now).total_seconds()


async def daily_loop(engine: AsyncEngine, registry: Registry, box: Callable[[], SecretBox]) -> None:
    """Run the daily cycle now and then every midnight; one failed cycle never stops the loop.

    Running first at startup is the catch-up: if the machine was off at 00:00 UTC, the day's
    snapshot is taken as soon as it is on, stamped with its real time.
    """
    while True:
        try:
            await run_daily(engine, registry, box, datetime.now(UTC))
        except Exception as exc:  # noqa: BLE001 - the loop must survive anything
            get_logger().error(f"Daily cycle failed: {type(exc).__name__}")
        await asyncio.sleep(seconds_until_midnight(datetime.now(UTC)))
