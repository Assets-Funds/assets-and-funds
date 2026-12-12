"""Resumen screen."""

from datetime import UTC, datetime
from decimal import Decimal

from fastapi import APIRouter

from assets_and_funds.errors import PROBLEM_RESPONSES
from assets_and_funds.queries import HistoryQuery
from assets_and_funds.schemas.common import ZERO_EUR, Gain
from assets_and_funds.schemas.portfolio import NetWorthHistory, Summary

router = APIRouter(tags=["summary"], responses=PROBLEM_RESPONSES)


@router.get("/summary", operation_id="get_summary")
async def get_summary() -> Summary:
    """Net worth, unrealized gain, change in the year and breakdown by class and provider."""
    zero = Gain(amount=ZERO_EUR, percent=None)
    return Summary(
        as_of=datetime.now(UTC),
        total_value=ZERO_EUR,
        cash_total=ZERO_EUR,
        cash_weight=Decimal(0),
        unrealized_gain=zero,
        change_ytd=zero,
        allocation=[],
        by_provider=[],
        warnings=[],
    )


@router.get("/net-worth/history", operation_id="get_net_worth_history")
async def get_net_worth_history(filters: HistoryQuery) -> NetWorthHistory:
    """Net worth series between ``from`` and ``to``. Days without a snapshot are absent."""
    return NetWorthHistory(points=[], change=None, warnings=[])
