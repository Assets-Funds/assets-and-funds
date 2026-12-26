"""Async engine and sessions."""

from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from assets_and_funds.config import Settings, get_settings


def database_url(settings: Settings) -> str:
    """Return the connection URL, adding the password from its Compose secret file."""
    url = make_url(settings.database_url)
    if settings.db_password_file:
        url = url.set(password=settings.db_password_file.read_text().strip())
    return url.render_as_string(hide_password=False)


def make_engine(settings: Settings | None = None) -> AsyncEngine:
    """Create the engine for the given (or default) settings."""
    # Bound values (amounts, personal data) must not reach tracebacks or logs.
    return create_async_engine(database_url(settings or get_settings()), hide_parameters=True)


async def session_scope(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield one session that commits on success and rolls back on error."""
    async with async_sessionmaker(engine, expire_on_commit=False)() as session, session.begin():
        yield session


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: one transaction per request, on the app's engine."""
    async for session in session_scope(request.app.state.engine):
        yield session
