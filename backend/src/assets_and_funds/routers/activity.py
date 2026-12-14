"""Operaciones screen."""

from fastapi import APIRouter, Depends

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.queries import ListQuery, MovementQuery, OrderQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.activity import (
    GainYearTotal,
    MovementPage,
    OrderPage,
    RealizedGainPage,
    WithholdingPage,
    WithholdingYearTotal,
)
from assets_and_funds.services import views

router = APIRouter(
    tags=["activity"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/movements", operation_id="get_movements")
async def get_movements(
    filters: MovementQuery, session: Session, user: CurrentUser
) -> MovementPage:
    """Cash movements of the accounts."""
    return await views.movements(session, user, filters)


@router.get("/orders", operation_id="get_orders")
async def get_orders(filters: OrderQuery, session: Session, user: CurrentUser) -> OrderPage:
    """Orders, including those still in progress."""
    return await views.orders(session, user, filters)


@router.get("/withholdings", operation_id="get_withholdings")
async def get_withholdings(filters: ListQuery) -> WithholdingPage:
    """Tax withholdings, with gross and withheld totals per year."""
    totals: list[WithholdingYearTotal] = []
    return WithholdingPage(
        items=[], page=filters.page, page_size=filters.page_size, total=0, totals_by_year=totals
    )


@router.get("/realized-gains", operation_id="get_realized_gains")
async def get_realized_gains(filters: ListQuery) -> RealizedGainPage:
    """Realized gains, with totals per year. ``incomplete`` marks missing purchase history."""
    totals: list[GainYearTotal] = []
    return RealizedGainPage(
        items=[], page=filters.page, page_size=filters.page_size, total=0, totals_by_year=totals
    )
