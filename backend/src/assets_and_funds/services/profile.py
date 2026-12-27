"""Private profile inputs: merge suggestions with manual overrides."""

from datetime import UTC, datetime
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.errors import ApiError
from assets_and_funds.models import Profile, ProfileValueRow
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.profile import (
    INCOME_KINDS,
    REPEATABLE_KINDS,
    FinancialProfile,
    PersonalData,
    ProfileValue,
    ProfileValueInput,
    SuggestedValue,
)
from assets_and_funds.services.expense_profile import refresh_expenses
from assets_and_funds.services.income_profile import refresh_income
from assets_and_funds.services.valuation import cents

UUID_LENGTH = 36  # longer than any fixed key; the route already checked the pattern


def _personal(row: Profile | None) -> PersonalData:
    if row is None:
        return PersonalData()
    # Stored rows are not validated again: a rule changed later must not block reading or reset.
    return PersonalData.model_construct(
        **{name: getattr(row, name) for name in PersonalData.model_fields}
    )


def _value[T: ProfileValueInput](schema: type[T], row: ProfileValueRow) -> T:
    fields = {name: getattr(row, name) for name in schema.model_fields}
    # A stored zero may come back as 0E-10.
    fields["amount"] = cents(row.amount)
    if row.remaining_principal is not None:
        fields["remaining_principal"] = cents(row.remaining_principal)
    return cast("T", schema.model_construct(**fields))


def _merge(rows: list[ProfileValueRow]) -> list[ProfileValue]:
    by_key: dict[str, dict[str, ProfileValueRow]] = {}
    for row in rows:
        by_key.setdefault(row.key, {})[row.origin] = row
    return [
        ProfileValue(
            key=key,
            origin="manual" if "manual" in origins else "inferred",
            suggestion=_value(SuggestedValue, origins["inferred"])
            if "inferred" in origins
            else None,
            override=_value(ProfileValueInput, origins["manual"]) if "manual" in origins else None,
        )
        for key, origins in by_key.items()
    ]


async def read_profile(session: AsyncSession, user_id: str) -> FinancialProfile:
    """Return the private inputs of the user."""
    repository = ProfileRepository(session)
    return FinancialProfile(
        personal=_personal(await repository.get_personal(user_id)),
        values=_merge(await repository.list_values(user_id)),
    )


async def save_personal(
    session: AsyncSession, user_id: str, data: PersonalData, now: datetime | None = None
) -> FinancialProfile:
    """Replace the personal data, refresh the income suggestions and return the profile."""
    await ProfileRepository(session).save_personal(user_id, data)
    await refresh_income(session, user_id, now or datetime.now(UTC))
    return await read_profile(session, user_id)


async def _refresh_after(
    session: AsyncSession, user_id: str, key: str, now: datetime | None
) -> None:
    # A decision about one expense changes what is left as other spending.
    if key not in INCOME_KINDS:
        await refresh_expenses(session, user_id, now or datetime.now(UTC))


async def save_override(
    session: AsyncSession,
    user_id: str,
    key: str,
    value: ProfileValueInput,
    now: datetime | None = None,
) -> FinancialProfile:
    """Store the manual value of a concept and return the profile.

    Raises:
        ApiError: 422 if the kind does not belong to the key.
    """
    # A fixed key is named after its kind; any other key is the UUID of a repeatable concept.
    matches = len(key) == UUID_LENGTH if value.kind in REPEATABLE_KINDS else key == value.kind
    if not matches:
        raise ApiError(422, "invalid-filter", "The kind does not match the key", "kind")
    await ProfileRepository(session).save_value(user_id, key, value)
    await _refresh_after(session, user_id, key, now)
    return await read_profile(session, user_id)


async def reset_value(
    session: AsyncSession, user_id: str, key: str, now: datetime | None = None
) -> FinancialProfile:
    """Remove the manual value of a concept, if any, and return the profile."""
    await ProfileRepository(session).delete_manual_value(user_id, key)
    await _refresh_after(session, user_id, key, now)
    return await read_profile(session, user_id)
