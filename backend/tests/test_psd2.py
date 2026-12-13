import base64
import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from assets_and_funds.adapters import psd2
from assets_and_funds.exceptions import ParseError, SecretsError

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
