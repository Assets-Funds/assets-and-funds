"""Cartera screen."""

from fastapi import APIRouter, Depends

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.queries import ListQuery, PositionQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.portfolio import AccountList, PositionPage
from assets_and_funds.services import views

router = APIRouter(
    tags=["portfolio"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/positions", operation_id="get_positions")
async def get_positions(
    filters: PositionQuery, session: Session, user: CurrentUser
) -> PositionPage:
    """Positions with value, gain and weight, plus subtotals per asset class over the filter."""
    return await views.positions(session, user, filters)


@router.get("/accounts", operation_id="get_accounts")
async def get_accounts(filters: ListQuery, session: Session, user: CurrentUser) -> AccountList:
    """Cash accounts with balance and remuneration (configured and effective)."""
    return await views.accounts(session, user, filters)
