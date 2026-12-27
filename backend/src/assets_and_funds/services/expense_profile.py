"""Turn the booked movements of a user into expense suggestions."""

from datetime import date, datetime, timedelta
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.repositories.portfolio import PortfolioRepository
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import REPEATABLE_KINDS, SuggestedValue, Treatment
from assets_and_funds.services.expenses import (
    HISTORY_MONTHS,
    ExpenseEstimate,
    estimate_expenses,
)
from assets_and_funds.services.income_profile import load_movements, refresh_income
from assets_and_funds.services.movements import MATCH_DAYS, CashMovement
from assets_and_funds.services.spending import Purchase, purchase_of, reconcile_outflows
from assets_and_funds.services.valuation import cents
from assets_and_funds.telemetry import get_logger

EXPENSE_KINDS = REPEATABLE_KINDS | {"other-spending"}
RESIDUAL_KEY = "other-spending"
LABEL_LENGTH = 100  # of profile_value.label


async def _purchases(
    session: AsyncSession, user_id: str, movements: list[CashMovement]
) -> list[Purchase]:
    if not movements:
        return []
    since = min(m.day for m in movements) - timedelta(days=MATCH_DAYS)
    rows = await PortfolioRepository(session).buy_orders(user_id, since)
    found = (
        purchase_of(
            provider_id=connection.provider_id,
            ordered_on=order.ordered_on,
            quantity=order.quantity,
            price=order.price,
            cash=order.cash,
            currency=order.currency,
        )
        for order, connection in rows
    )
    return [p for p in found if p]


async def _estimate(
    session: AsyncSession, user_id: str, today: date, treatments: dict[str, Treatment]
) -> ExpenseEstimate:
    movements, name = await load_movements(session, user_id, today, HISTORY_MONTHS)
    purchases = await _purchases(session, user_id, movements)
    reconciliation = reconcile_outflows(movements, purchases, name, today)
    return estimate_expenses(reconciliation, user_id, treatments)


def _suggestions(estimate: ExpenseEstimate) -> dict[str, SuggestedValue]:
    """Return what is sure enough to suggest: recurring expenses and the rest of the spending."""
    values = {
        item.key: SuggestedValue(
            kind=item.purpose,
            label=item.label[:LABEL_LENGTH],
            amount=cents(item.amount),
            currency="EUR",
            frequency=item.cadence,
            coverage_start=item.first_payment,
            coverage_end=item.last_payment,
            confidence=item.confidence,
        )
        for item in estimate.items
        if item.status == "active" and item.confidence != "low" and item.purpose and item.cadence
    }
    window, residual = estimate.window, estimate.residual
    # Without any spending the rest is unknown, not zero.
    if window and residual:
        spent = residual.observed + estimate.observed("active", "cancelled", "ignored")
        if spent:
            values[RESIDUAL_KEY] = SuggestedValue(
                kind="other-spending",
                amount=residual.annual,
                currency="EUR",
                frequency="annual",
                coverage_start=window.start,
                coverage_end=window.end,
                confidence=residual.confidence,
            )
    return values


async def refresh_expenses(session: AsyncSession, user_id: str, now: datetime) -> None:
    """Store the expense suggestions of a user; a manual value is never touched.

    A suggestion that no longer appears is removed, and an unchanged one is not written again.
    """
    repository = ProfileRepository(session)
    rows = await repository.list_values(user_id)
    treatments = {
        row.key: cast("Treatment", row.treatment)
        for row in rows
        if row.origin == "manual" and row.kind in REPEATABLE_KINDS
    }
    stored = {
        row.key: row for row in rows if row.origin == "inferred" and row.kind in EXPENSE_KINDS
    }
    values = _suggestions(await _estimate(session, user_id, now.date(), treatments))
    # Key order, so that two refreshes of one user cannot deadlock.
    for key in sorted(stored.keys() | values.keys()):
        value, row = values.get(key), stored.get(key)
        if value is None:
            await repository.delete_inferred_value(user_id, key)
        elif row is None or value.model_dump() != {
            name: getattr(row, name) for name in SuggestedValue.model_fields
        }:
            await repository.save_value(user_id, key, value)


async def refresh_estimates(session: AsyncSession, user_id: str, now: datetime) -> None:
    """Refresh the income and expense suggestions; the failure of one only logs.

    The caller owns the transaction and each estimate has its own savepoint.
    """
    for name, refresh in (("Income", refresh_income), ("Expenses", refresh_expenses)):
        try:
            async with session.begin_nested():
                await refresh(session, user_id, now)
        except Exception as exc:  # the daily job retries; the text may hold data
            get_logger().warning(f"{name} not refreshed: {type(exc).__name__}")
