"""FastAPI application factory."""

from fastapi import FastAPI
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from assets_and_funds.config import get_settings
from assets_and_funds.db import make_engine
from assets_and_funds.errors import register_handlers
from assets_and_funds.routers import (
    activity,
    callbacks,
    connections,
    documents,
    health,
    portfolio,
    summary,
    xray,
)
from assets_and_funds.telemetry import configure_logging


def create_app() -> FastAPI:
    """Build the read-only API. CORS stays off: no web origin may read responses."""
    configure_logging(get_settings().log_level)
    app = FastAPI(title="Assets & Funds API", version="0.1.0")
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=get_settings().allowed_hosts)
    app.state.engine = make_engine()
    register_handlers(app)
    for module in (summary, portfolio, activity, xray, documents, connections, callbacks, health):
        app.include_router(module.router)
    return app


app = create_app()
