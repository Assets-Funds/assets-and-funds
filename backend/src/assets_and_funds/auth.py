"""Who is calling: the Better Auth session the frontend forwards as a bearer token."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import get_session
from assets_and_funds.errors import ApiError
from assets_and_funds.models import AuthSession, AuthUser, Connection, Snapshot

_bearer = HTTPBearer(auto_error=False, description="Better Auth session token.")


async def claim_unowned(session: AsyncSession, user_id: str) -> None:
    """Give the data without owner to the first user ever registered, when it is them.

    Everything read before users existed (or added later by the CLI) has no owner; it is the
    first user's. Nobody else ever receives it.
    """
    first = await session.scalar(
        select(AuthUser.id).order_by(AuthUser.created_at, AuthUser.id).limit(1)
    )
    if first == user_id:
        for table in (Connection, Snapshot):
            await session.execute(
                update(table).where(table.user_id.is_(None)).values(user_id=user_id)
            )


async def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> str:
    """Return the id of the user owning a live session token.

    Raises:
        ApiError: 401 ``unauthenticated`` if the token is missing, unknown or expired.
    """
    user_id = (
        await session.scalar(
            select(AuthSession.user_id).where(
                AuthSession.token == credentials.credentials,
                AuthSession.expires_at > datetime.now(UTC),
            )
        )
        if credentials
        else None
    )
    if user_id is None:
        raise ApiError(401, "unauthenticated", "A valid session is required")
    await claim_unowned(session, user_id)
    return user_id


CurrentUser = Annotated[str, Depends(current_user)]
