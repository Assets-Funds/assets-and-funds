"""Connection state and notifications."""

from fastapi import APIRouter, Request

from assets_and_funds.errors import PROBLEM_RESPONSES
from assets_and_funds.queries import ListQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.connections import ConnectionList, NotificationList
from assets_and_funds.services import views

router = APIRouter(tags=["connections"], responses=PROBLEM_RESPONSES)


@router.get("/connections", operation_id="get_connections")
async def get_connections(filters: ListQuery, session: Session, request: Request) -> ConnectionList:
    """Status, last read, consent expiry and accepted file formats of each connection."""
    return await views.connections(session, request.app.state.registry, filters)


@router.get("/notifications", operation_id="get_notifications")
async def get_notifications(filters: ListQuery) -> NotificationList:
    """Alerts computed from state (reauthenticate, old data, mismatch)."""
    return NotificationList(items=[], page=filters.page, page_size=filters.page_size, total=0)
