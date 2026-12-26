"""Private profile inputs: validation and storage. All data is fictitious."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import ValidationError
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.models import AuthUser
from assets_and_funds.repositories.profile import ProfileRepository
from assets_and_funds.schemas.geo import COMMUNITIES, PROVINCES
from assets_and_funds.schemas.profile import PersonalData, ProfileValueInput, SuggestedValue

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
SALARY = {"kind": "base-salary", "currency": "EUR", "frequency": "annual", "basis": "gross"}
COVERAGE = {
    "coverage_start": date(2026, 1, 1),
    "coverage_end": date(2026, 11, 30),
    "confidence": "medium",
}


def _suggestion(amount: str) -> SuggestedValue:
    return SuggestedValue.model_validate({**SALARY, **COVERAGE, "amount": amount})


def test_every_province_belongs_to_one_of_the_19_communities() -> None:
    assert sorted(PROVINCES) == [f"{code:02}" for code in range(1, 53)]
    assert sorted(COMMUNITIES) == [f"{code:02}" for code in range(1, 20)]
    assert set(PROVINCES.values()) == COMMUNITIES
    assert (PROVINCES["28"], PROVINCES["08"], PROVINCES["52"]) == ("13", "09", "19")


def test_personal_data_accepts_a_consistent_place_and_trims_the_city() -> None:
    data = PersonalData(community="13", province="28", city="  Example  ")
    assert data.city == "Example"


@pytest.mark.parametrize(
    "fields",
    [
        {"age": 30},
        {"age_as_of": "2026-01-01"},
        {"age": 121, "age_as_of": "2026-01-01"},
        {"age": -1, "age_as_of": "2026-01-01"},
        {"age": 30, "age_as_of": (datetime.now(UTC) + timedelta(days=2)).date()},
        {"community": "20"},
        {"community": "13", "province": "99"},
        {"province": "28"},
        {"community": "09", "province": "28"},
        {"community": "13", "city": "Example"},
        {"community": "13", "province": "28", "city": "   "},
        {"community": "13", "province": "28", "city": "x" * 101},
        {"unknown": 1},
    ],
)
def test_personal_data_rejects_inconsistent_input(fields: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        PersonalData.model_validate(fields)


def test_value_of_zero_is_valid() -> None:
    value = ProfileValueInput.model_validate({**SALARY, "amount": "0"})
    assert value.amount == Decimal(0)


@pytest.mark.parametrize(
    "fields",
    [
        {**SALARY, "amount": "-0.01"},
        {**SALARY, "amount": "1.001"},
        {**SALARY, "amount": "1000000000000"},
        {**SALARY, "amount": "NaN"},
        {**SALARY, "amount": "1", "basis": None},
        {**SALARY, "amount": "1", "currency": "XXX"},
        {**SALARY, "amount": "1", "kind": "bill"},
        {**SALARY, "amount": "1", "label": "x" * 101},
        {**SALARY, "amount": "1", "unknown": 1},
    ],
)
def test_value_rejects_invalid_input(fields: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ProfileValueInput.model_validate(fields)


def test_suggestion_rejects_reversed_coverage() -> None:
    with pytest.raises(ValidationError):
        SuggestedValue.model_validate(
            {**SALARY, **COVERAGE, "amount": "1", "coverage_end": date(2025, 1, 1)}
        )


async def test_manual_zero_survives_reinference_and_reset_returns_latest(database: None) -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add(AuthUser(id="u1", name="Test", email="u1@example.test", created_at=NOW))
        await session.flush()
        repository = ProfileRepository(session)
        await repository.save_value("u1", "base-salary", _suggestion("100"))
        await repository.save_value(
            "u1", "base-salary", ProfileValueInput.model_validate({**SALARY, "amount": "0"})
        )
        await repository.save_value("u1", "base-salary", _suggestion("200"))
    async with AsyncSession(engine) as session, session.begin():
        repository = ProfileRepository(session)
        rows = await repository.list_values("u1")
        assert [(r.origin, r.amount) for r in rows] == [
            ("inferred", Decimal(200)),
            ("manual", Decimal(0)),
        ]
        await repository.delete_manual_value("u1", "base-salary")
    async with AsyncSession(engine) as session:
        rows = await ProfileRepository(session).list_values("u1")
        assert [(r.origin, r.amount) for r in rows] == [("inferred", Decimal(200))]
    await engine.dispose()


async def test_delete_user_removes_only_their_profile(database: None) -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            AuthUser(id=user, name="Test", email=f"{user}@example.test", created_at=NOW)
            for user in ("u1", "u2")
        )
        await session.flush()
        repository = ProfileRepository(session)
        for user in ("u1", "u2"):
            await repository.save_personal(user, PersonalData(community="13"))
            await repository.save_value(user, "base-salary", _suggestion("1"))
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(delete(AuthUser).where(AuthUser.id == "u1"))
    async with AsyncSession(engine) as session:
        repository = ProfileRepository(session)
        assert await repository.get_personal("u1") is None
        assert await repository.list_values("u1") == []
        assert await repository.get_personal("u2") is not None
        assert len(await repository.list_values("u2")) == 1
    await engine.dispose()
