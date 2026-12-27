"""Persist the private profile inputs of a user."""

from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.models import AuthUser, Profile, ProfileValueRow
from assets_and_funds.schemas.profile import PersonalData, ProfileValueInput, SuggestedValue


class ProfileRepository:
    """Read and write personal data, suggestions and manual overrides of one user."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    async def get_personal(self, user_id: str) -> Profile | None:
        """Return the personal data of the user, if any was saved."""
        return await self._session.scalar(select(Profile).where(Profile.user_id == user_id))

    async def get_user_name(self, user_id: str) -> str | None:
        """Return the name the user signed up with."""
        return await self._session.scalar(select(AuthUser.name).where(AuthUser.id == user_id))

    async def list_values(self, user_id: str) -> list[ProfileValueRow]:
        """Return the inferred and manual rows of the user, ordered by key."""
        return list(
            await self._session.scalars(
                select(ProfileValueRow)
                .where(ProfileValueRow.user_id == user_id)
                .order_by(ProfileValueRow.key, ProfileValueRow.origin)
                # The writes below bypass the session, so rows it already holds are stale.
                .execution_options(populate_existing=True)
            )
        )

    async def list_users_with_suggestions(self) -> list[str]:
        """Return the users that have a suggestion for any concept."""
        return list(
            await self._session.scalars(
                select(ProfileValueRow.user_id)
                .where(ProfileValueRow.origin == "inferred")
                .distinct()
            )
        )

    async def save_personal(self, user_id: str, data: PersonalData) -> None:
        """Replace the personal data of the user."""
        fields = {**data.model_dump(), "updated_at": datetime.now(UTC)}
        stmt = insert(Profile).values(user_id=user_id, **fields)
        await self._session.execute(
            stmt.on_conflict_do_update(index_elements=["user_id"], set_=fields)
        )

    async def save_value(self, user_id: str, key: str, value: ProfileValueInput) -> None:
        """Store a value: a ``SuggestedValue`` as inferred, any other input as manual.

        Each origin has its own row, so a new suggestion never touches the manual one.
        """
        origin = "inferred" if isinstance(value, SuggestedValue) else "manual"
        fields = {**value.model_dump(), "updated_at": datetime.now(UTC)}
        stmt = insert(ProfileValueRow).values(user_id=user_id, key=key, origin=origin, **fields)
        await self._session.execute(
            stmt.on_conflict_do_update(index_elements=["user_id", "key", "origin"], set_=fields)
        )

    async def delete_manual_value(self, user_id: str, key: str) -> None:
        """Remove the manual override, leaving any suggestion in place."""
        await self._session.execute(
            delete(ProfileValueRow).where(
                ProfileValueRow.user_id == user_id,
                ProfileValueRow.key == key,
                ProfileValueRow.origin == "manual",
            )
        )

    async def delete_inferred_value(self, user_id: str, key: str) -> None:
        """Remove the suggestion of a concept, leaving any manual value in place."""
        await self._session.execute(
            delete(ProfileValueRow).where(
                ProfileValueRow.user_id == user_id,
                ProfileValueRow.key == key,
                ProfileValueRow.origin == "inferred",
            )
        )
