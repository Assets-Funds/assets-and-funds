"""Resumen screen."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.db import get_session
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.queries import HistoryQuery
from assets_and_funds.schemas.portfolio import NetWorthHistory, Summary
from assets_and_funds.services import views

router = APIRouter(
    tags=["summary"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)
# One session per request, shared with ``current_user``; it commits before the response is sent.
Session = Annotated[AsyncSession, Depends(get_session, scope="function")]


@router.get("/summary", operation_id="get_summary")
async def get_summary(session: Session, user: CurrentUser) -> Summary:
    """Net worth, unrealized gain, change in the year and breakdown by class and provider."""
    return await views.summary(session, user)


@router.get("/net-worth/history", operation_id="get_net_worth_history")
async def get_net_worth_history(
    filters: HistoryQuery, session: Session, user: CurrentUser
) -> NetWorthHistory:
    """Net worth series between ``from`` and ``to``. Days without a snapshot are absent."""
    return await views.history(session, user, filters)
