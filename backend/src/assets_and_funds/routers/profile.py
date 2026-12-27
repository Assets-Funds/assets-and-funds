"""Private profile settings, the simulation inputs of the user."""

from fastapi import APIRouter, Depends

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.expenses import ExpenseBreakdown
from assets_and_funds.schemas.income import IncomeEstimate
from assets_and_funds.schemas.profile import (
    FinancialProfile,
    PersonalData,
    ProfileKey,
    ProfileValueInput,
)
from assets_and_funds.services import expense_profile, income_profile, profile

router = APIRouter(
    tags=["profile"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/profile", operation_id="get_profile")
async def get_profile(session: Session, user: CurrentUser) -> FinancialProfile:
    """Personal data, suggestions and manual values. An absent concept is unknown."""
    return await profile.read_profile(session, user)


@router.get("/profile/income", operation_id="get_profile_income")
async def get_profile_income(session: Session, user: CurrentUser) -> IncomeEstimate:
    """Estimated income with its evidence, exclusions and projected take-home pay."""
    return await income_profile.read_income(session, user)


@router.get("/profile/expenses", operation_id="get_profile_expenses")
async def get_profile_expenses(session: Session, user: CurrentUser) -> ExpenseBreakdown:
    """Recurring expenses, other spending and exclusions, with their evidence."""
    return await expense_profile.read_expenses(session, user)


@router.put("/profile/personal", operation_id="put_profile_personal")
async def put_profile_personal(
    body: PersonalData, session: Session, user: CurrentUser
) -> FinancialProfile:
    """Replace the personal data; a null or missing field clears it."""
    return await profile.save_personal(session, user, body)


@router.put("/profile/values/{key}", operation_id="put_profile_value")
async def put_profile_value(
    key: ProfileKey, body: ProfileValueInput, session: Session, user: CurrentUser
) -> FinancialProfile:
    """Set the manual value of a concept, which wins over its suggestion."""
    return await profile.save_override(session, user, key, body)


@router.delete("/profile/values/{key}", operation_id="delete_profile_value")
async def delete_profile_value(
    key: ProfileKey, session: Session, user: CurrentUser
) -> FinancialProfile:
    """Reset a concept to its latest suggestion. Safe to repeat."""
    return await profile.reset_value(session, user, key)
