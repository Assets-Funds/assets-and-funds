"""PSD2 through Enable Banking: signed requests and the consent flow (fase 4, H5).

The consent flow needs two ``POST`` calls (``/auth`` and ``/sessions``). They do not touch the
bank account: they only ask the user, in the bank's own page, to allow *reading*. They live in
``ConsentClient`` apart from ``ReadOnlyClient``, which keeps having no way to write.
"""

import base64
import hashlib
import json
import re
import secrets
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal
from urllib.parse import parse_qs, urlparse

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
from pydantic import BaseModel, SecretStr, TypeAdapter, ValidationError

from assets_and_funds.adapters.base import (
    CashBalance,
    MovementRead,
    PositionRead,
    ProviderAdapterManifest,
)
from assets_and_funds.adapters.readonly import ReadOnlyClient
from assets_and_funds.exceptions import (
    ParseError,
    ProviderUnavailable,
    ReauthRequired,
    SecretsError,
)

BASE_URL = "https://api.enablebanking.com"
JWT_TTL = 3600  # the provider accepts up to 24 hours
CONSENT_PATHS = ("/auth", "/sessions", "/aspsps")


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def make_jwt(app_id: str, pem: bytes, now: datetime) -> str:
    """Sign the token every request carries: RS256, ``kid`` is the application id.

    Raises:
        SecretsError: If ``pem`` is not an RSA private key.
    """
    try:
        key = serialization.load_pem_private_key(pem, password=None)
    except ValueError, TypeError:
        raise SecretsError("the private key is not a valid PEM") from None
    if not isinstance(key, RSAPrivateKey):
        raise SecretsError("the private key must be RSA")
    issued = int(now.timestamp())
    parts = (
        {"typ": "JWT", "alg": "RS256", "kid": app_id},
        {"iss": "enablebanking.com", "aud": "api.enablebanking.com", "iat": issued,
         "exp": issued + JWT_TTL},
    )  # fmt: skip
    signing = ".".join(_b64(json.dumps(p, separators=(",", ":")).encode()) for p in parts)
    signature = key.sign(signing.encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{signing}.{_b64(signature)}"


@dataclass(frozen=True)
class Linked:
    """A consent that was granted: what to store, and when it ends."""

    session_id: str
    accounts: list[dict[str, str]]
    expires_at: datetime


def code_from_redirect(url: str, state: str) -> str:
    """Take the authorization code out of the URL the bank redirected to.

    Raises:
        ParseError: If the bank reported an error, the ``state`` differs or there is no code.
    """
    query = {k: v[0] for k, v in parse_qs(urlparse(url.strip()).query).items()}
    if "error" in query:
        raise ParseError(f"the bank refused: {query.get('error_description', query['error'])}")
    if not secrets.compare_digest(query.get("state", ""), state):
        raise ParseError("the state does not match: paste the URL of this same attempt")
    if "code" not in query:
        raise ParseError("the URL has no code")
    return query["code"]


def _reason(response: httpx.Response) -> str:
    """The provider's own error code and message, which never carry our credentials."""
    try:
        body = response.json()
        return f": {body['code']} {body['message']}"[:200]
    except KeyError, TypeError, ValueError:
        return ""


class ConsentClient:
    """Asks the user for a read-only consent. It can only reach ``CONSENT_PATHS``."""

    def __init__(
        self,
        token: str,
        base_url: str = BASE_URL,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        """Create the client. ``transport`` replaces the network in tests."""
        self._http = httpx.AsyncClient(
            base_url=base_url,
            headers={"Authorization": f"Bearer {token}"},
            transport=transport,
            timeout=15.0,
        )

    async def _call(self, method: str, path: str, **kwargs: Any) -> Any:  # noqa: ANN401
        assert path in CONSENT_PATHS  # noqa: S101 - a programming error, not an input
        try:
            response = await self._http.request(method, path, **kwargs)
        except httpx.TransportError:
            raise ProviderUnavailable(f"{path} did not answer") from None
        if response.status_code != httpx.codes.OK:
            why = _reason(response)
            if response.status_code in (401, 403):
                raise ReauthRequired(
                    f"{path} refused the application ({response.status_code}){why}"
                )
            raise ProviderUnavailable(f"{path} answered {response.status_code}{why}")
        return response.json()

    async def banks(self, country: str) -> dict[str, int]:
        """Return the banks of ``country`` with their maximum consent in seconds."""
        data = await self._call("GET", "/aspsps", params={"country": country})
        try:
            return {b["name"]: int(b["maximum_consent_validity"]) for b in data["aspsps"]}
        except KeyError, TypeError, ValueError:
            raise ParseError("the bank list changed format") from None

    async def start(  # noqa: PLR0913
        self, bank: str, country: str, redirect_url: str, state: str, valid_until: datetime
    ) -> str:
        """Ask for a consent and return the bank's page where the user grants it."""
        data = await self._call(
            "POST",
            "/auth",
            json={
                "access": {"valid_until": valid_until.isoformat()},
                "aspsp": {"name": bank, "country": country},
                "state": state,
                "redirect_url": redirect_url,
                "psu_type": "personal",
            },
        )
        try:
            return str(data["url"])
        except KeyError, TypeError:
            raise ParseError("the authorization answer changed format") from None

    async def finish(self, code: str) -> tuple[str, list[dict[str, str]]]:
        """Turn the code into a session: its id and the accounts it can read."""
        data = await self._call("POST", "/sessions", json={"code": code})
        try:
            accounts = [
                {"uid": a["uid"], "name": a.get("name") or "Account"} for a in data["accounts"]
            ]
            return str(data["session_id"]), accounts
        except KeyError, TypeError:
            raise ParseError("the session answer changed format") from None

    async def aclose(self) -> None:
        """Close the connection pool."""
        await self._http.aclose()


async def link(  # noqa: PLR0913
    client: ConsentClient,
    bank: str,
    country: str,
    redirect_url: str,
    now: datetime,
    ask: Callable[[str], str],
    days: int | None = None,
) -> Linked:
    """Run the consent: show the bank's page, read the pasted redirect, open the session.

    Args:
        client: Signed client of the application.
        bank: The bank's exact name for ``country``.
        country: Two-letter country code.
        redirect_url: One of the URLs allowed for the application.
        now: Current time.
        ask: Shows the bank's URL and returns the URL the user was redirected to.
        days: Consent length; defaults to, and never exceeds, the bank's maximum.

    Raises:
        ParseError: If the bank is unknown for ``country`` or the redirect is wrong.
    """
    banks = await client.banks(country)
    if bank not in banks:
        raise ParseError(f"{bank!r} is not offered in {country}; try: {', '.join(sorted(banks))}")
    seconds = min(banks[bank], days * 86400) if days else banks[bank]
    expires_at = now + timedelta(seconds=seconds)
    state = secrets.token_urlsafe(24)
    page = await client.start(bank, country, redirect_url, state, expires_at)
    code = code_from_redirect(ask(page), state)
    session_id, accounts = await client.finish(code)
    return Linked(session_id, accounts, expires_at)


class _Amount(BaseModel):
    currency: str
    amount: Decimal


class _Balance(BaseModel):
    balance_type: str
    balance_amount: _Amount


class _Balances(BaseModel):
    balances: list[_Balance]


class _Party(BaseModel):
    name: str | None = None


class _Transaction(BaseModel):
    entry_reference: str | None = None
    transaction_amount: _Amount
    balance_after_transaction: _Amount | None = None
    credit_debit_indicator: Literal["CRDT", "DBIT"]
    status: str
    booking_date: date | None = None
    value_date: date | None = None
    transaction_date: date | None = None
    remittance_information: list[str] | None = None
    creditor: _Party | None = None
    debtor: _Party | None = None


class _Transactions(BaseModel):
    transactions: list[_Transaction]
    continuation_key: str | None = None


# Santander sends "<date>.<n>" sometimes: the position of the movement in its day, not an id.
_POSITIONAL_REFERENCE = re.compile(r"\d{4}-\d{2}-\d{2}\.\d+")

_STATUS: dict[str, Literal["booked", "pending"]] = {
    "BOOK": "booked",
    "PDNG": "pending",
    "HOLD": "pending",
}


# Booked balances first: an "available" one can include a credit line, which is not wealth.
# shortcut: unverified against a real bank; compare with the app and reorder if one differs.
BALANCE_ORDER = ("CLBD", "ITBD", "OPBD", "XPCD", "ITAV", "CLAV")


class Psd2Adapter:
    """Reads the balances of one bank through a consent made with ``aaf psd2 link``.

    Redsys allows one active session per user and application: linking the same bank again
    cancels the previous session, so ``link`` once per bank and keep that connection.
    """

    def __init__(
        self,
        provider_id: str,
        provider_name: str,
        base_url: str = BASE_URL,
        transport: httpx.AsyncBaseTransport | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        """Create the adapter. ``transport`` and ``now`` are replaced in tests."""
        self.manifest = ProviderAdapterManifest(
            provider_id=provider_id,
            provider_name=provider_name,
            channel="psd2",
            capabilities=frozenset({"cash", "transactions"}),
            auth="oauth_consent",
            credential_fields=("app_id", "private_key", "session_id", "accounts"),
            realtime=False,
        )
        self._base_url, self._transport, self._now = base_url, transport, now

    def _client(
        self, credentials: Mapping[str, SecretStr], suffix: str
    ) -> tuple[ReadOnlyClient, dict[str, str]]:
        """Return a client allowed to read ``/accounts/<uid>/<suffix>``, and the uid → name map."""
        try:
            token = make_jwt(
                credentials["app_id"].get_secret_value(),
                credentials["private_key"].get_secret_value().encode(),
                self._now(),
            )
            accounts = json.loads(credentials["accounts"].get_secret_value())
            uids = {a["uid"]: a["name"] for a in accounts}
        except KeyError, ValueError, TypeError:
            raise SecretsError("the PSD2 credentials are incomplete") from None
        api = ReadOnlyClient(
            self._base_url,
            {f"/accounts/{uid}/{suffix}": 1.0 for uid in uids},
            headers={"Authorization": f"Bearer {token}"},
            transport=self._transport,
        )
        return api, uids

    async def get_cash(self, credentials: Mapping[str, SecretStr]) -> list[CashBalance]:
        """Read the balance of every account the consent covers."""
        api, uids = self._client(credentials, "balances")
        try:
            return [
                self._balance(uid, name, await api.get(f"/accounts/{uid}/balances"))
                for uid, name in uids.items()
            ]
        finally:
            await api.aclose()

    def _balance(self, uid: str, name: str, payload: object) -> CashBalance:
        try:
            balances = TypeAdapter(_Balances).validate_python(payload).balances
        except ValidationError:
            raise ParseError("the balances changed format") from None
        by_type = {b.balance_type: b.balance_amount for b in balances}
        chosen = next((by_type[t] for t in BALANCE_ORDER if t in by_type), None)
        if chosen is None and balances:
            chosen = balances[0].balance_amount
        if chosen is None:
            raise ParseError("the bank returned no balance")
        return CashBalance(uid, name, chosen.currency, chosen.amount, self._now())

    async def get_positions(self, credentials: Mapping[str, SecretStr]) -> list[PositionRead]:
        """A bank account holds no positions."""
        return []

    async def get_movements(
        self, credentials: Mapping[str, SecretStr], since: date
    ) -> list[MovementRead]:
        """Read booked movements since ``since`` and the pending ones, following the pages."""
        api, uids = self._client(credentials, "transactions")
        found: list[MovementRead] = []
        try:
            for uid in uids:
                path, key = f"/accounts/{uid}/transactions", None
                seen: dict[str, int] = {}
                while True:
                    params = {"date_from": since.isoformat(), "strategy": "longest"}
                    if key:
                        params["continuation_key"] = key
                    try:
                        page = TypeAdapter(_Transactions).validate_python(
                            await api.get(path, **params)
                        )
                    except ValidationError:
                        raise ParseError("the transactions changed format") from None
                    found += [m for t in page.transactions if (m := _movement(uid, t, seen))]
                    key = page.continuation_key
                    if not key:
                        break
        finally:
            await api.aclose()
        return found


def _movement(uid: str, t: _Transaction, seen: dict[str, int]) -> MovementRead | None:
    """Normalise one transaction; cancelled, rejected and scheduled ones are not money moved."""
    status = _STATUS.get(t.status)
    day = t.booking_date or t.transaction_date or t.value_date
    if status is None or day is None:
        return None
    outgoing = t.credit_debit_indicator == "DBIT"
    party = (t.creditor if outgoing else t.debtor) or _Party()
    concept = " ".join(t.remittance_information or []) or party.name or "-"
    signed = -t.transaction_amount.amount if outgoing else t.transaction_amount.amount
    reference = t.entry_reference
    if reference and status == "booked" and not _POSITIONAL_REFERENCE.fullmatch(reference):
        key = reference
    else:
        # No stable id: hash what identifies it, counting identical ones so none is lost.
        base = f"{day}|{signed}|{concept}"
        seen[base] = seen.get(base, 0) + 1
        key = "h:" + hashlib.sha256(f"{base}|{seen[base]}".encode()).hexdigest()[:24]
    # the kind stays "other": the sync classifies it from the concept (services/classifier.py).
    return MovementRead(
        uid, key, day, t.value_date, signed, t.transaction_amount.currency, concept, party.name,
        "other", status,
        t.balance_after_transaction.amount if t.balance_after_transaction else None,
        t.balance_after_transaction.currency if t.balance_after_transaction else None,
        t.booking_date is not None,
    )  # fmt: skip
