"""Connection state and notifications."""

from fastapi import APIRouter

from assets_and_funds.errors import PROBLEM_RESPONSES
from assets_and_funds.queries import ListQuery
from assets_and_funds.schemas.connections import ConnectionList, NotificationList

router = APIRouter(tags=["connections"], responses=PROBLEM_RESPONSES)


@router.get("/connections", operation_id="get_connections")
async def get_connections(filters: ListQuery) -> ConnectionList:
    """Status, last read, consent expiry and accepted file formats of each connection."""
    return ConnectionList(items=[], page=filters.page, page_size=filters.page_size, total=0)


@router.get("/notifications", operation_id="get_notifications")
async def get_notifications(filters: ListQuery) -> NotificationList:
    """Alerts computed from state (reauthenticate, old data, mismatch)."""
    return NotificationList(items=[], page=filters.page, page_size=filters.page_size, total=0)
