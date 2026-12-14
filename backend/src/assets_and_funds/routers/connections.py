"""Connection state and notifications."""

from fastapi import APIRouter, Depends, Request

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.queries import ListQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.connections import ConnectionList, NotificationList
from assets_and_funds.services import views

router = APIRouter(
    tags=["connections"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/connections", operation_id="get_connections")
async def get_connections(
    filters: ListQuery, session: Session, user: CurrentUser, request: Request
) -> ConnectionList:
    """Status, last read, consent expiry and accepted file formats of each connection."""
    return await views.connections(session, user, request.app.state.registry, filters)


@router.get("/notifications", operation_id="get_notifications")
async def get_notifications(
    filters: ListQuery, session: Session, user: CurrentUser
) -> NotificationList:
    """Alerts computed from state (reauthenticate, expiring consent, old data, errors)."""
    return await views.notifications(session, user, filters)
