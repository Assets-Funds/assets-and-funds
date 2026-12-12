"""FastAPI application factory."""

from fastapi import FastAPI
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from assets_and_funds.config import get_settings
from assets_and_funds.routers import health
from assets_and_funds.telemetry import configure_logging


def create_app() -> FastAPI:
    """Build the read-only API. CORS stays off: no web origin may read responses."""
    configure_logging(get_settings().log_level)
    app = FastAPI(title="Assets & Funds API", version="0.1.0")
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=get_settings().allowed_hosts)
    app.include_router(health.router)
    return app


app = create_app()
