"""Connection state and notifications."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.config import get_settings
from assets_and_funds.errors import PRIVATE_RESPONSES, ApiError
from assets_and_funds.models import Connection
from assets_and_funds.queries import ListQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.connections import (
    ConnectionList,
    NotificationList,
    SessionToken,
    SessionUpdate,
)
from assets_and_funds.services import views
from assets_and_funds.services.sync import sync_connection
from assets_and_funds.vault import load_box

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


@router.post("/connections/{connection_id}/session", operation_id="post_connection_session")
async def post_connection_session(
    connection_id: str, body: SessionToken, user: CurrentUser, request: Request
) -> SessionUpdate:
    """Store a fresh web token of a private-API connection and read it at once.

    The only write in the API and it never reaches a provider: the token is the user's own,
    kept encrypted. The bank's login needs a browser reCAPTCHA, so the user brings the token.
    """
    box = load_box(get_settings())
    engine = request.app.state.engine
    async with AsyncSession(engine) as session, session.begin():  # committed before the read
        connection = await session.get(Connection, connection_id)
        if connection is None or connection.user_id != user or connection.channel != "private-api":
            raise ApiError(404, "not-found", "No private-API connection with that id")
        connection.secret = box.seal({"token": body.token})
        connection.set_state("ok", None, datetime.now(UTC))
        connection.enabled = True
    outcome = await sync_connection(
        engine,
        request.app.state.registry,
        lambda: box,
        connection_id,
        datetime.now(UTC),
    )
    return SessionUpdate(outcome=outcome)
