"""Process health."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(tags=["system"])


class Health(BaseModel):
    """Process state. The database check arrives with the persistence milestone."""

    status: Literal["ok"]


@router.get("/health", operation_id="get_health", response_model=Health)
async def get_health() -> Health:
    """Report that the process is running."""
    return Health(status="ok")
