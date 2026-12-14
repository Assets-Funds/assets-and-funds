from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.config import get_settings
from assets_and_funds.db import make_engine
from assets_and_funds.main import create_app
from assets_and_funds.models import AuthSession, AuthUser, Snapshot
from assets_and_funds.repositories.fx import FxRepository
from assets_and_funds.services.sync import sync_connection
from tests.test_sync import BOX, NOW, setup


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
async def test_api_serves_what_was_read(monkeypatch: pytest.MonkeyPatch) -> None:
    engine, _, registry, cid = await setup()
    await sync_connection(engine, registry, lambda: BOX, cid, datetime.now(UTC))
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            [
                Snapshot(
                    day=date(2025, 12, 31),
                    captured_at=NOW,
                    total_value_eur=Decimal(240),
                    payload={},
                ),
                Snapshot(
                    day=date(2026, 12, 11),
                    captured_at=NOW,
                    total_value_eur=Decimal(290),
                    payload={},
                ),
            ]
        )
        await FxRepository(session).upsert([(date.today(), "USD", Decimal("1.06"))])
    app = create_app()
    app.state.registry = registry
    app.router.lifespan_context = _no_job  # the daily job would call the real ECB
    token = await add_user("first@example.test")  # the first user inherits the unclaimed data
    with TestClient(
        app, base_url="http://localhost", headers={"Authorization": f"Bearer {token}"}
    ) as client:
        check(client, monkeypatch)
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


def check(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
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
    h = client.get("/net-worth/history?from=2026-01-01").json()
    # the snapshot, then today as the live valuation
    assert [p["date"] for p in h["points"]][0] == "2026-12-11"
    assert h["points"][-1]["value"] == client.get("/summary").json()["total_value"]
    monkeypatch.setenv("AAF_MYINVESTOR_GAIN", "100")  # MyInvestor's own gain adds to the others'
    monkeypatch.setenv("AAF_MYINVESTOR_INVESTED", "1000")
    get_settings.cache_clear()
    gain = client.get("/summary").json()["unrealized_gain"]
    get_settings.cache_clear()
    assert (gain["amount"]["amount"], gain["percent"]) == ("262.26", "0.2527")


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
