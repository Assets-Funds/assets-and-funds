"""Cartera screen."""

from fastapi import APIRouter

from assets_and_funds.errors import PROBLEM_RESPONSES
from assets_and_funds.queries import ListQuery, PositionQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.portfolio import AccountList, PositionPage
from assets_and_funds.services import views

router = APIRouter(tags=["portfolio"], responses=PROBLEM_RESPONSES)


@router.get("/positions", operation_id="get_positions")
async def get_positions(filters: PositionQuery, session: Session) -> PositionPage:
    """Positions with value, gain and weight, plus subtotals per asset class over the filter."""
    return await views.positions(session, filters)


@router.get("/accounts", operation_id="get_accounts")
async def get_accounts(filters: ListQuery, session: Session) -> AccountList:
    """Cash accounts with balance and remuneration (configured and effective)."""
    return await views.accounts(session, filters)
