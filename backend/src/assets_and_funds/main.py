"""FastAPI application factory."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from assets_and_funds.adapters.registry import default_registry
from assets_and_funds.config import get_settings
from assets_and_funds.db import make_engine
from assets_and_funds.errors import register_handlers
from assets_and_funds.routers import (
    activity,
    callbacks,
    connections,
    documents,
    health,
    instruments,
    portfolio,
    profile,
    simulation,
    summary,
    xray,
)
from assets_and_funds.services.scheduler import daily_loop
from assets_and_funds.telemetry import configure_logging
from assets_and_funds.vault import load_box


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Start the daily job (with catch-up) while the app runs."""
    job = asyncio.create_task(
        daily_loop(app.state.engine, app.state.registry, lambda: load_box(get_settings()))
    )
    yield
    job.cancel()


def create_app() -> FastAPI:
    """Build the API, read-only towards providers. CORS stays off: no web origin may read it."""
    configure_logging(get_settings().log_level)
    app = FastAPI(title="Assets & Funds API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=get_settings().allowed_hosts)
    app.state.engine = make_engine()
    app.state.registry = default_registry()
    app.state.simulation_lock = asyncio.Lock()  # one projection computes at a time
    register_handlers(app)
    for module in (
        summary,
        portfolio,
        instruments,
        activity,
        xray,
        documents,
        connections,
        profile,
        simulation,
        callbacks,
        health,
    ):
        app.include_router(module.router)
    return app


app = create_app()
