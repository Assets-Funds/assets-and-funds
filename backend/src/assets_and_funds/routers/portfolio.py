"""Cartera screen."""

from fastapi import APIRouter

from assets_and_funds.errors import PROBLEM_RESPONSES
from assets_and_funds.queries import ListQuery, PositionQuery
from assets_and_funds.schemas.common import ZERO_EUR
from assets_and_funds.schemas.portfolio import AccountList, PositionPage

router = APIRouter(tags=["portfolio"], responses=PROBLEM_RESPONSES)


@router.get("/positions", operation_id="get_positions")
async def get_positions(filters: PositionQuery) -> PositionPage:
    """Positions with value, gain and weight, plus subtotals per asset class over the filter."""
    return PositionPage(
        items=[],
        page=filters.page,
        page_size=filters.page_size,
        total=0,
        total_value=ZERO_EUR,
        subtotals=[],
    )


@router.get("/accounts", operation_id="get_accounts")
async def get_accounts(filters: ListQuery) -> AccountList:
    """Cash accounts with balance and remuneration (configured and effective)."""
    return AccountList(items=[], page=filters.page, page_size=filters.page_size, total=0)
