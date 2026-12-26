import base64
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.adapters import psd2
from assets_and_funds.adapters.registry import Registry
from assets_and_funds.db import make_engine
from assets_and_funds.exceptions import ParseError, SecretsError
from assets_and_funds.repositories.connections import ConnectionRepository
from assets_and_funds.services.sync import sync_connection
from tests.test_sync import BOX

NOW = datetime(2026, 12, 13, 12, 0, tzinfo=UTC)
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PEM = KEY.private_bytes(
    serialization.Encoding.PEM,
    serialization.PrivateFormat.PKCS8,
    serialization.NoEncryption(),
)


def _decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def test_jwt_is_rs256_with_the_application_id_and_a_valid_signature() -> None:
    header, claims, signature = psd2.make_jwt("app-1", PEM, NOW).split(".")
    assert json.loads(_decode(header)) == {"typ": "JWT", "alg": "RS256", "kid": "app-1"}
    body = json.loads(_decode(claims))
    assert (body["iss"], body["aud"], body["exp"] - body["iat"]) == (
        "enablebanking.com", "api.enablebanking.com", 3600,
    )  # fmt: skip
    KEY.public_key().verify(
        _decode(signature), f"{header}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256()
    )  # raises if the signature is wrong
    with pytest.raises(SecretsError):
        psd2.make_jwt("app-1", b"not a key", NOW)


def test_redirect_must_carry_our_state_and_a_code() -> None:
    assert psd2.code_from_redirect("https://x.test/cb?code=abc&state=s1", "s1") == "abc"
    with pytest.raises(ParseError, match="state"):
        psd2.code_from_redirect("https://x.test/cb?code=abc&state=other", "s1")
    with pytest.raises(ParseError, match="refused: nope"):
        psd2.code_from_redirect("https://x.test/cb?error=denied&error_description=nope", "s1")


def _bank(request: httpx.Request) -> httpx.Response:
    body = json.loads(request.content) if request.content else {}
    match (request.method, request.url.path):
        case ("GET", "/aspsps"):
            return httpx.Response(
                200, json={"aspsps": [{"name": "BBVA", "maximum_consent_validity": 15552000}]}
            )
        case ("POST", "/auth"):
            assert body["aspsp"] == {"name": "BBVA", "country": "ES"}
            return httpx.Response(200, json={"url": "https://bank.test/login"})
        case ("POST", "/sessions"):
            assert body == {"code": "abc"}
            return httpx.Response(
                200, json={"session_id": "S1", "accounts": [{"uid": "u1", "name": None}]}
            )
    return httpx.Response(404)


async def test_link_clamps_the_consent_to_the_bank_maximum() -> None:
    sent: dict[str, str] = {}

    def capture(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/auth":
            sent["state"] = json.loads(request.content)["state"]
        return _bank(request)

    client = psd2.ConsentClient("t", transport=httpx.MockTransport(capture))
    linked = await psd2.link(
        client, "BBVA", "ES", "https://x.test/cb", NOW,
        lambda page: f"https://x.test/cb?code=abc&state={sent['state']}", days=365,
    )  # fmt: skip
    assert (linked.session_id, linked.accounts) == ("S1", [{"uid": "u1", "name": "Account"}])
    assert linked.expires_at == NOW + timedelta(seconds=15552000)  # 365 days asked, 180 allowed
    with pytest.raises(ParseError, match="not offered"):
        await psd2.link(client, "Nope", "ES", "https://x.test/cb", NOW, lambda p: "")
    await client.aclose()


def _tx(
    ref: str | None, amount: str, sign: str, status: str, day: str, text: str
) -> dict[str, Any]:
    return {
        "entry_reference": ref, "transaction_amount": {"currency": "EUR", "amount": amount},
        "credit_debit_indicator": sign, "status": status, "booking_date": day,
        "remittance_information": [text],
    }  # fmt: skip


def _accounts(request: httpx.Request) -> httpx.Response:
    assert request.headers["authorization"].startswith("Bearer ")
    if request.url.path.endswith("/transactions"):
        assert request.url.params["strategy"] == "longest"
        if request.url.params.get("continuation_key") == "k2":
            return httpx.Response(200, json={"transactions": [
                _tx(None, "5.00", "DBIT", "PDNG", "2026-12-12", "Coffee"),
                _tx(None, "5.00", "DBIT", "PDNG", "2026-12-12", "Coffee"),
                _tx("x", "1.00", "DBIT", "CNCL", "2026-12-12", "Cancelled"),
            ]})  # fmt: skip
        return httpx.Response(200, json={"continuation_key": "k2", "transactions": [
            {**_tx("e1", "100.00", "CRDT", "BOOK", "2026-12-10", "Salary"),
             "balance_after_transaction": {"amount": "825.00", "currency": "EUR"}},
        ]})  # fmt: skip
    assert request.url.path == "/accounts/u1/balances"
    return httpx.Response(
        200,
        json={
            "balances": [
                {"balance_type": "ITAV", "balance_amount": {"currency": "EUR", "amount": "900.00"}},
                {"balance_type": "CLBD", "balance_amount": {"currency": "EUR", "amount": "853.94"}},
            ]
        },
    )


def _credentials() -> dict[str, SecretStr]:
    values = {
        "app_id": "app-1",
        "private_key": PEM.decode(),
        "session_id": "S1",
        "accounts": json.dumps([{"uid": "u1", "name": "Cuenta"}]),
    }
    return {k: SecretStr(v) for k, v in values.items()}


async def test_balance_is_the_booked_one() -> None:
    adapter = psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(_accounts))
    [cash] = await adapter.get_cash(_credentials())
    assert (cash.external_id, cash.name, cash.balance, cash.currency) == (
        "u1", "Cuenta", Decimal("853.94"), "EUR",
    )  # fmt: skip
    assert await adapter.get_positions(_credentials()) == []


async def test_movements_follow_pages_sign_the_amounts_and_keep_identical_pendings() -> None:
    adapter = psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(_accounts))
    moves = await adapter.get_movements(_credentials(), NOW.date())
    assert [(m.status, m.amount) for m in moves] == [
        ("booked", Decimal("100.00")), ("pending", Decimal("-5.00")), ("pending", Decimal("-5.00")),
    ]  # fmt: skip
    assert moves[0].key == "e1"
    assert moves[0].booking_date_known
    fallback = psd2._Transaction(
        transaction_amount=psd2._Amount(currency="EUR", amount=Decimal("1")),
        credit_debit_indicator="CRDT",
        status="BOOK",
        transaction_date=NOW.date(),
    )
    fallback_movement = psd2._movement("u1", fallback, {})
    assert fallback_movement is not None and not fallback_movement.booking_date_known
    assert (moves[0].balance_after, moves[0].balance_after_currency) == (Decimal("825.00"), "EUR")
    assert moves[1].balance_after is None
    assert moves[1].key != moves[2].key  # two identical coffees are two movements, none lost


def test_positional_reference_gives_the_same_key_as_no_reference() -> None:
    def key(ref: str | None) -> str:
        tx = psd2._Transaction.model_validate(
            _tx(ref, "100.00", "CRDT", "BOOK", "2026-12-10", "Salary")
        )
        moved = psd2._movement("u1", tx, {})
        assert moved is not None
        return moved.key

    assert key("2026-12-10.3") == key(None)  # the bank sends the position sometimes, not always
    assert key("e1") == "e1"  # a stable reference stays the key


@pytest.mark.usefixtures("database")
async def test_available_balance_subtracts_pending_and_rereads_replace_them() -> None:
    from sqlalchemy import select

    from assets_and_funds.models import Movement

    engine = make_engine()
    registry = Registry()
    registry.register(psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(_accounts)))
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add(
            "bbva", "BBVA", "psd2", BOX.seal(_credentials())
        )
        cid = c.id
    for h in (0, 13):  # the second read must not duplicate anything
        await sync_connection(engine, registry, lambda: BOX, cid, NOW + timedelta(hours=h))
    async with AsyncSession(engine) as session:
        rows = (await session.scalars(select(Movement))).all()
        assert sorted(m.status for m in rows) == ["booked", "pending", "pending"]
        booked = next(m for m in rows if m.status == "booked")
        assert (booked.balance_after, booked.balance_after_currency) == (Decimal("825.00"), "EUR")
        from assets_and_funds.models import Account

        [account] = (await session.scalars(select(Account))).all()
        assert account.balance == Decimal("843.94")  # booked 853.94 minus 2 pending coffees
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_banks_are_not_read_more_than_four_times_a_day() -> None:
    engine = make_engine()
    registry = Registry()
    registry.register(psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(_accounts)))
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add(
            "bbva", "BBVA", "psd2", BOX.seal(_credentials())
        )
        cid = c.id
    outcomes = [
        await sync_connection(engine, registry, lambda: BOX, cid, NOW + timedelta(hours=h))
        for h in (0, 1, 13)
    ]
    assert outcomes == ["ok", "skipped", "ok"]
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_expired_consent_needs_reauth_and_keeps_the_last_data() -> None:
    from sqlalchemy import select

    from assets_and_funds.models import Account, Connection, Movement
    from assets_and_funds.services.notifications import derive

    expired = False

    def bank(request: httpx.Request) -> httpx.Response:
        if expired:  # shortcut: the status a lapsed session gets is assumed to be 401/403
            return httpx.Response(401, json={"message": "expired session"})
        return _accounts(request)

    engine = make_engine()
    registry = Registry()
    registry.register(psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(bank)))
    async with AsyncSession(engine) as session, session.begin():
        c = await ConnectionRepository(session).add(
            "bbva", "BBVA", "psd2", BOX.seal(_credentials())
        )
        cid = c.id
    assert await sync_connection(engine, registry, lambda: BOX, cid, NOW) == "ok"
    expired = True
    later = NOW + timedelta(hours=13)
    assert await sync_connection(engine, registry, lambda: BOX, cid, later) == "failed"
    async with AsyncSession(engine) as session:
        conn = await session.get(Connection, cid)
        assert conn is not None
        assert (conn.status, conn.last_success_at) == ("needs-reauth", NOW)
        [account] = (await session.scalars(select(Account))).all()
        assert account.balance == Decimal("843.94")  # nothing was lost
        assert len((await session.scalars(select(Movement))).all()) == 3
        assert [n.code for n in derive([conn], later)] == ["needs-reauth"]
    await engine.dispose()


@pytest.mark.usefixtures("database")
async def test_psd2_alias_is_isolated_and_survives_synchronization() -> None:
    from dataclasses import replace

    from sqlalchemy import select

    from assets_and_funds.adapters.base import CashBalance, MovementRead
    from assets_and_funds.models import Account, AuthUser, Movement
    from assets_and_funds.queries import ListFilters, MovementFilters
    from assets_and_funds.repositories.portfolio import PortfolioRepository
    from assets_and_funds.services.views import accounts, movements, notifications

    engine = make_engine()
    async with AsyncSession(engine) as session, session.begin():
        session.add_all(
            [
                AuthUser(id="u1", name="One", email="one@example.test", created_at=NOW),
                AuthUser(id="u2", name="Two", email="two@example.test", created_at=NOW),
            ]
        )
        await session.flush()
        connections = ConnectionRepository(session)
        first = await connections.add("bbva", "BBVA", "psd2", None)
        second = await connections.add("santander", "Santander", "psd2", None)
        first.user_id, second.user_id = "u1", "u2"
        portfolio = PortfolioRepository(session)
        cash = CashBalance("u1", "Bank name", "EUR", Decimal("100"), NOW)
        await portfolio.save_cash(first.id, [cash])
        await portfolio.save_cash(second.id, [cash])
        await session.flush()
        assert await portfolio.set_psd2_alias("u1", "Cuenta corriente") == 1
        await portfolio.save_cash(first.id, [cash])
        await session.flush()
        rows = (await session.scalars(select(Account).order_by(Account.alias.nulls_last()))).all()
        assert [(a.name, a.alias) for a in rows] == [
            ("Bank name", "Cuenta corriente"),
            ("Bank name", None),
        ]
        result = await accounts(session, "u1", ListFilters(q="corriente"))
        assert [a.name for a in result.items] == ["Cuenta corriente"]
        other = await accounts(session, "u2", ListFilters())
        assert [a.name for a in other.items] == ["Bank name"]
        adapter = psd2.Psd2Adapter("bbva", "BBVA", transport=httpx.MockTransport(_accounts))
        reads = await adapter.get_movements(_credentials(), NOW.date())
        await portfolio.save_movements(first.id, reads)
        await session.flush()
        movement_page = await movements(session, "u1", MovementFilters())
        booked = next(m for m in movement_page.items if m.status == "booked")
        assert booked.balance_after is not None
        assert (booked.balance_after.amount, booked.balance_after.currency) == (
            Decimal("825.00"),
            "EUR",
        )
        older = MovementRead(
            "u1",
            "older",
            NOW.date() - timedelta(days=4),
            None,
            Decimal("1.00"),
            "EUR",
            "Earlier",
            None,
            "other",
            "booked",
            Decimal("700.00"),
            "EUR",
            True,
        )
        estimated = replace(
            older, booking_date=NOW.date() - timedelta(days=5), booking_date_known=False
        )
        await portfolio.save_movements(first.id, [estimated], replace_pending=False)
        await portfolio.save_movements(first.id, [older], replace_pending=False)
        await session.flush()
        older_row = await session.scalar(select(Movement).where(Movement.key == "older"))
        assert older_row is not None
        assert older_row.booking_date_known and older_row.booking_date == older.booking_date
        alerts = await notifications(session, "u1", ListFilters())
        assert [n.code for n in alerts.items] == ["balance-mismatch"]
        assert (await notifications(session, "u2", ListFilters())).total == 0
        booked_row = await session.scalar(select(Movement).where(Movement.key == "e1"))
        assert booked_row is not None
        booked_row.balance_after = Decimal("800.00")
        await session.flush()
        assert (await notifications(session, "u1", ListFilters())).total == 0
    await engine.dispose()
