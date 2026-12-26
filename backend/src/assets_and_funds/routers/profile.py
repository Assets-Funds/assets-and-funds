"""Private profile settings, the simulation inputs of the user."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.db import get_session
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.profile import (
    FinancialProfile,
    PersonalData,
    ProfileKey,
    ProfileValueInput,
)
from assets_and_funds.services import profile

router = APIRouter(
    tags=["profile"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)
# Commits before the response is sent, so the next read sees the write.
WriteSession = Annotated[AsyncSession, Depends(get_session, scope="function")]


@router.get("/profile", operation_id="get_profile")
async def get_profile(session: Session, user: CurrentUser) -> FinancialProfile:
    """Personal data, suggestions and manual values. An absent concept is unknown."""
    return await profile.read_profile(session, user)


@router.put("/profile/personal", operation_id="put_profile_personal")
async def put_profile_personal(
    body: PersonalData, session: WriteSession, user: CurrentUser
) -> FinancialProfile:
    """Replace the personal data; a null or missing field clears it."""
    return await profile.save_personal(session, user, body)


@router.put("/profile/values/{key}", operation_id="put_profile_value")
async def put_profile_value(
    key: ProfileKey, body: ProfileValueInput, session: WriteSession, user: CurrentUser
) -> FinancialProfile:
    """Set the manual value of a concept, which wins over its suggestion."""
    return await profile.save_override(session, user, key, body)


@router.delete("/profile/values/{key}", operation_id="delete_profile_value")
async def delete_profile_value(
    key: ProfileKey, session: WriteSession, user: CurrentUser
) -> FinancialProfile:
    """Reset a concept to its latest suggestion. Safe to repeat."""
    return await profile.reset_value(session, user, key)
