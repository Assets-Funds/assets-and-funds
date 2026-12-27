"""Private profile inputs: validation, storage and HTTP. All data is fictitious."""

from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from sqlalchemy import delete, event
from sqlalchemy.ext.asyncio import AsyncSession
from structlog.testing import capture_logs

from assets_and_funds.db import make_engine
from assets_and_funds.main import create_app
from assets_and_funds.models import AuthSession, AuthUser, Profile, ProfileValueRow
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


LOAN = {"kind": "loan", "amount": "250", "currency": "EUR", "frequency": "monthly"}
TERMS = {
    "remaining_principal": "5000.00",
    "principal_as_of": "2026-01-01",
    "interest_rate": "0.03250",
    "end_date": "2030-01-01",
}


def test_value_defaults_to_counting_without_loan_terms() -> None:
    value = ProfileValueInput.model_validate(LOAN)

    assert value.treatment == "count"
    assert (value.remaining_principal, value.interest_rate, value.end_date) == (None, None, None)


@pytest.mark.parametrize(("principal", "rate"), [("0", "0"), ("999999999999.99", "1")])
def test_value_accepts_the_limits_of_the_loan_terms(principal: str, rate: str) -> None:
    value = ProfileValueInput.model_validate(
        {**LOAN, **TERMS, "remaining_principal": principal, "interest_rate": rate}
    )

    assert value.remaining_principal == Decimal(principal)
    assert value.interest_rate == Decimal(rate)


@pytest.mark.parametrize(
    "fields",
    [
        {"remaining_principal": "1"},
        {"principal_as_of": "2026-01-01"},
        {"remaining_principal": "-0.01", "principal_as_of": "2026-01-01"},
        {"remaining_principal": "1.001", "principal_as_of": "2026-01-01"},
        {
            "remaining_principal": "1",
            "principal_as_of": (datetime.now(UTC) + timedelta(days=2)).date(),
        },
        {"interest_rate": "-0.00001"},
        {"interest_rate": "1.00001"},
        {"interest_rate": "0.000001"},
        {"treatment": "skip"},
        {"kind": "bill", "interest_rate": "0"},
        {"kind": "bill", "end_date": "2030-01-01"},
        {"kind": "other-spending", "treatment": "ignore"},
    ],
)
def test_value_rejects_invalid_expense_corrections(fields: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        ProfileValueInput.model_validate({**LOAN, **fields})


def test_suggestion_never_states_a_debt() -> None:
    with pytest.raises(ValidationError):
        SuggestedValue.model_validate({**LOAN, **COVERAGE, "interest_rate": "0.01"})


async def test_loan_terms_round_trip_and_reset_removes_them(client: AsyncClient) -> None:
    url = f"/profile/values/{uuid4()}"

    saved = await client.put(
        url, headers=_as("u1"), json={**LOAN, **TERMS, "treatment": "residual"}
    )
    read = await client.get("/profile", headers=_as("u1"))

    assert saved.status_code == 200
    (value,) = read.json()["values"]
    assert value["override"] == {
        **LOAN,
        **TERMS,
        "amount": "250.00",
        "label": None,
        "basis": None,
        "treatment": "residual",
    }
    assert (await client.delete(url, headers=_as("u1"))).json()["values"] == []


async def test_loan_terms_of_zero_are_not_unknown(client: AsyncClient) -> None:
    body = {
        **LOAN,
        "remaining_principal": "0",
        "principal_as_of": "2026-01-01",
        "interest_rate": "0",
    }

    saved = await client.put(f"/profile/values/{uuid4()}", headers=_as("u1"), json=body)

    override = saved.json()["values"][0]["override"]
    assert override["remaining_principal"] == "0.00"
    assert Decimal(override["interest_rate"]) == 0
    assert override["end_date"] is None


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
            loan = ProfileValueInput.model_validate({**LOAN, **TERMS})
            await repository.save_value(user, str(uuid4()), loan)
    async with AsyncSession(engine) as session, session.begin():
        await session.execute(delete(AuthUser).where(AuthUser.id == "u1"))
    async with AsyncSession(engine) as session:
        repository = ProfileRepository(session)
        assert await repository.get_personal("u1") is None
        assert await repository.list_values("u1") == []
        assert await repository.get_personal("u2") is not None
        assert len(await repository.list_values("u2")) == 2
    await engine.dispose()


@pytest_asyncio.fixture
async def client(database: None) -> AsyncIterator[AsyncClient]:
    """A client on the test database with two signed-in users, tokens ``u1`` and ``u2``."""
    app = create_app()
    async with AsyncSession(app.state.engine) as session, session.begin():
        for user in ("u1", "u2"):
            session.add(
                AuthUser(id=user, name="Test", email=f"{user}@example.test", created_at=NOW)
            )
            await session.flush()
            session.add(
                AuthSession(
                    id=f"s-{user}",
                    token=user,
                    user_id=user,
                    expires_at=datetime.now(UTC) + timedelta(hours=1),
                )
            )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        yield http
    await app.state.engine.dispose()


def _as(user: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {user}"}


async def test_profile_starts_unknown(client: AsyncClient) -> None:
    response = await client.get("/profile", headers=_as("u1"))
    assert response.json() == {
        "personal": dict.fromkeys(PersonalData.model_fields),
        "values": [],
    }


async def test_users_only_read_and_change_their_own_profile(client: AsyncClient) -> None:
    value = {**SALARY, "amount": "10"}
    await client.put("/profile/personal", headers=_as("u1"), json={"community": "13"})
    await client.put("/profile/values/base-salary", headers=_as("u1"), json=value)

    other = (await client.get("/profile", headers=_as("u2"))).json()
    assert (other["personal"]["community"], other["values"]) == (None, [])
    await client.put("/profile/personal", headers=_as("u2"), json={"community": "09"})
    await client.delete("/profile/values/base-salary", headers=_as("u2"))

    own = (await client.get("/profile", headers=_as("u1"))).json()
    assert own["personal"]["community"] == "13"
    assert own["values"][0]["override"]["amount"] == "10.00"


async def test_personal_data_is_replaced(client: AsyncClient) -> None:
    full = {
        "age": 30,
        "age_as_of": "2026-01-01",
        "community": "13",
        "province": "28",
        "city": "Example",
        "deduction_rate": None,
    }
    saved = await client.put("/profile/personal", headers=_as("u1"), json=full)
    assert saved.json()["personal"] == full
    cleared = await client.put(
        "/profile/personal", headers=_as("u1"), json={"community": "13", "province": None}
    )
    assert cleared.json()["personal"] == {
        **dict.fromkeys(PersonalData.model_fields),
        "community": "13",
    }


async def test_zero_override_wins_and_reset_returns_the_suggestion(client: AsyncClient) -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        await ProfileRepository(session).save_value("u1", "base-salary", _suggestion("100"))
    await engine.dispose()

    url = "/profile/values/base-salary"
    saved = await client.put(url, headers=_as("u1"), json={**SALARY, "amount": "0"})
    (value,) = saved.json()["values"]
    assert (value["origin"], value["override"]["amount"]) == ("manual", "0.00")
    assert value["suggestion"]["amount"] == "100.00"

    for _ in range(2):  # reset is idempotent
        reset = await client.delete(url, headers=_as("u1"))
        assert reset.status_code == 200
        (value,) = reset.json()["values"]
        assert (value["origin"], value["override"]) == ("inferred", None)


async def test_fixed_expense_key_accepts_its_own_kind(client: AsyncClient) -> None:
    body = {"kind": "other-spending", "amount": "1.5", "currency": "EUR", "frequency": "weekly"}
    saved = await client.put("/profile/values/other-spending", headers=_as("u1"), json=body)
    assert saved.json()["values"][0]["override"]["amount"] == "1.50"


async def test_reset_without_suggestion_leaves_the_value_unknown(client: AsyncClient) -> None:
    url = f"/profile/values/{uuid4()}"
    body = {"kind": "bill", "amount": "0", "currency": "EUR", "frequency": "monthly"}
    saved = await client.put(url, headers=_as("u1"), json=body)
    assert saved.json()["values"][0]["override"]["amount"] == "0.00"
    assert (await client.delete(url, headers=_as("u1"))).json()["values"] == []


@pytest.mark.parametrize(
    ("url", "body"),
    [
        ("/profile/values/rent", {}),
        ("/profile/values/other-spending", {"kind": "bill", "basis": None}),
        ("/profile/values/other-income", {}),
        (f"/profile/values/{uuid4()}", {}),
        ("/profile/values/base-salary", {"amount": "987654.321"}),
        ("/profile/values/base-salary", {"currency": "XXX"}),
        ("/profile/values/base-salary", {"unknown": 1}),
        ("/profile/values/base-salary", {"treatment": "ignore"}),
        ("/profile/values/base-salary", {"interest_rate": "0.1"}),
        ("/profile/personal", {"community": "13", "city": "Secretville"}),
    ],
)
async def test_invalid_writes_do_not_echo_private_values(
    client: AsyncClient,
    caplog: pytest.LogCaptureFixture,
    url: str,
    body: dict[str, object],
) -> None:
    defaults: dict[str, object] = {**SALARY, "amount": "987654"} if "values" in url else {}
    with capture_logs() as logs:
        response = await client.put(url, headers=_as("u1"), json={**defaults, **body})
    assert (response.status_code, response.json()["code"]) == (422, "invalid-filter")
    for text in (response.text, str(logs), caplog.text):
        assert "987654" not in text
        assert "Secretville" not in text
    assert (await client.get("/profile", headers=_as("u1"))).json()["values"] == []


async def test_write_uses_a_single_database_connection(database: None) -> None:
    app = create_app()
    async with AsyncSession(app.state.engine) as session, session.begin():
        session.add(AuthUser(id="u1", name="Test", email="u1@example.test", created_at=NOW))
        await session.flush()
        expires = datetime.now(UTC) + timedelta(hours=1)
        session.add(AuthSession(id="s1", token="u1", user_id="u1", expires_at=expires))  # noqa: S106
    checkouts: list[object] = []
    event.listen(app.state.engine.sync_engine, "checkout", lambda *args: checkouts.append(args))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://localhost") as http:
        response = await http.put("/profile/personal", headers=_as("u1"), json={})
    await app.state.engine.dispose()
    assert (response.status_code, len(checkouts)) == (200, 1)


async def test_rows_that_break_newer_rules_can_be_read_and_reset(client: AsyncClient) -> None:
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        retired = {"kind": "base-salary", "currency": "XXX", "frequency": "annual"}
        session.add(
            ProfileValueRow(
                user_id="u1", key="base-salary", origin="manual", amount=Decimal(1), **retired
            )
        )
        session.add(Profile(user_id="u1", community="99"))
    await engine.dispose()

    read = await client.get("/profile", headers=_as("u1"))
    assert read.status_code == 200
    assert read.json()["personal"]["community"] == "99"
    assert read.json()["values"][0]["override"]["currency"] == "XXX"
    reset = await client.delete("/profile/values/base-salary", headers=_as("u1"))
    assert (reset.status_code, reset.json()["values"]) == (200, [])


def test_blank_label_is_unknown() -> None:
    value = ProfileValueInput.model_validate({**SALARY, "amount": "1", "label": "   "})
    assert value.label is None
