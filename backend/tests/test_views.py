from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.db import make_engine
from assets_and_funds.main import create_app
from assets_and_funds.models import AuthSession, AuthUser, Snapshot
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.services.sync import sync_connection
from assets_and_funds.services.valuation import ValuedPosition
from assets_and_funds.services.views import with_gain
from tests.test_sync import BOX, NOW, setup

# relative to today: the year-to-date baseline is the last snapshot of the previous year
TODAY = datetime.now(UTC).date()
YEAR_START = date(TODAY.year, 1, 1)


async def add_user(email: str, expires: timedelta = timedelta(days=1)) -> str:
    """Insert a Better Auth user with a session and return the session token."""
    token = f"token-{email}"
    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        user = AuthUser(id=f"id-{email}", name="Test", email=email, created_at=datetime.now(UTC))
        session.add(user)
        await session.flush()
        session.add(
            AuthSession(
                id=f"s-{email}",
                token=token,
                user_id=user.id,
                expires_at=datetime.now(UTC) + expires,
            )
        )
    await engine.dispose()
    return token


@pytest.mark.usefixtures("database")
async def test_api_serves_what_was_read() -> None:
    engine, _, registry, cid = await setup()
    await sync_connection(engine, registry, lambda: BOX, cid, datetime.now(UTC))
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            [
                Snapshot(
                    day=YEAR_START - timedelta(days=1),
                    captured_at=NOW,
                    total_value_eur=Decimal(240),
                    payload={},
                ),
                Snapshot(
                    day=YEAR_START,
                    captured_at=NOW,
                    total_value_eur=Decimal(290),
                    payload={},
                ),
            ]
        )
        await FxRepository(session).upsert([(TODAY, "USD", Decimal("1.06"))])
    app = create_app()
    app.state.registry = registry
    app.router.lifespan_context = _no_job  # the daily job would call the real ECB
    token = await add_user("first@example.test")  # the first user inherits the unclaimed data
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        check(client)
        stranger = await add_user("second@example.test")
        client.headers["Authorization"] = f"Bearer {stranger}"
        assert client.get("/summary").json()["total_value"]["amount"] == "0.00"
        assert client.get("/positions").json()["total"] == 0
        assert client.get("/accounts").json()["total"] == 0
        assert client.get("/connections").json()["total"] == 0
        assert client.get("/net-worth/history").json()["points"] == []
        assert client.get("/movements").json()["total"] == 0
    await engine.dispose()


@asynccontextmanager
async def _no_job(_: FastAPI) -> AsyncIterator[None]:
    yield


def check(client: TestClient) -> None:
    s = client.get("/summary").json()
    assert s["total_value"] == {"amount": "300.00", "currency": "EUR"}
    assert s["cash_weight"] == "0.3333"
    assert s["change_ytd"]["amount"]["amount"] == "60.00"  # 300 - 240, contributions included
    gain = s["unrealized_gain"]["amount"]["amount"]
    assert gain == "162.26"  # 200 EUR now minus the 40 USD cost at today's rate
    assert [a["asset_class"] for a in s["allocation"]] == ["equity", "cash"]
    assert s["warnings"] == []

    p = client.get("/positions?q=aaa").json()
    assert (p["total"], p["items"][0]["value"], p["items"][0]["weight"]) == (
        1, {"amount": "106.00", "currency": "USD"}, "0.3333",
    )  # fmt: skip
    assert client.get("/positions?sort=bogus").status_code == 400
    assert client.get("/accounts").json()["items"][0]["balance_eur"]["amount"] == "100.00"
    account = client.get("/accounts").json()["items"][0]
    assert account["balance"]["amount"] == "100.00"  # cents, not the 10 stored decimals
    assert client.get("/accounts?q=zzz").json()["total"] == 0
    assert client.get("/accounts?q=fake").json()["total"] == 1  # matches the provider too
    c = client.get("/connections").json()["items"][0]
    assert (c["provider_name"], c["status"]) == ("Fake", "ok")
    h = client.get(f"/net-worth/history?from={YEAR_START}").json()
    # the snapshot, then today as the live valuation
    assert [p["date"] for p in h["points"]][0] == YEAR_START.isoformat()
    assert h["points"][-1]["value"] == client.get("/summary").json()["total_value"]


@pytest.mark.usefixtures("database")
async def test_without_a_live_session_nothing_is_served() -> None:
    expired = await add_user("old@example.test", timedelta(seconds=-1))
    app = create_app()
    app.router.lifespan_context = _no_job
    with TestClient(app, base_url="http://localhost") as client:
        for headers in (
            {},
            {"Authorization": "Bearer nope"},
            {"Authorization": f"Bearer {expired}"},
        ):
            r = client.get("/summary", headers=headers)
            assert (r.status_code, r.json()["code"]) == (401, "unauthenticated")


def test_provider_gain_overrides_the_positions_gain() -> None:
    def pos(provider: str, value: str, cost: str) -> ValuedPosition:
        con = SimpleNamespace(provider_id=provider)
        none: Any = None
        return ValuedPosition(none, none, cast(Any, con), Decimal(0), Decimal(value), Decimal(cost))

    kept = [pos("mine", "300", "290"), pos("mine", "100", "90"), pos("other", "50", "40")]
    out = with_gain(kept, "mine", Decimal(20))  # was 20 in total; now spread by value
    assert [(p.value_eur - p.cost_eur) for p in out[:2]] == [Decimal(15), Decimal(5)]
    assert out[2] is kept[2]
    assert with_gain(kept, "mine", None) is kept
