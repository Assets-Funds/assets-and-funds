"""Alembic environment: online only, using the app's own engine settings."""

import asyncio

from alembic import context
from sqlalchemy.engine import Connection

from assets_and_funds.db import make_engine
from assets_and_funds.models import Base


def _migrate(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


async def _run() -> None:
    engine = make_engine()
    async with engine.connect() as connection:
        await connection.run_sync(_migrate)
    await engine.dispose()


asyncio.run(_run())
