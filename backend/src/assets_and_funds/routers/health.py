"""Process and database health."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

router = APIRouter(tags=["system"])


class Health(BaseModel):
    """Process state and whether the database answers."""

    status: Literal["ok"]
    database: Literal["ok", "unavailable"]


@router.get("/health", operation_id="get_health")
async def get_health(request: Request) -> Health:
    """Report that the process runs and whether PostgreSQL answers."""
    engine: AsyncEngine = request.app.state.engine
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001 - any failure means "unavailable"
        return Health(status="ok", database="unavailable")
    return Health(status="ok", database="ok")
