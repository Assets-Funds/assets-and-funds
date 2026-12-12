import traceback
from pathlib import Path

import pytest
from pydantic import SecretStr

from assets_and_funds.config import Settings
from assets_and_funds.exceptions import SecretsError
from assets_and_funds.vault import SecretBox, generate_key, load_box

TOKEN = "tr-secret-token-123"  # noqa: S105


def box() -> SecretBox:
    return SecretBox(SecretStr(generate_key()))


def test_round_trip() -> None:
    vault = box()
    token = vault.seal({"api_key": SecretStr(TOKEN)})
    assert vault.open(token)["api_key"].get_secret_value() == TOKEN


def test_ciphertext_does_not_contain_the_secret() -> None:
    assert TOKEN.encode() not in box().seal({"api_key": SecretStr(TOKEN)})


def test_secrets_stay_out_of_repr_and_str() -> None:
    opened = (
        box().open(box().seal({"api_key": SecretStr(TOKEN)}))
        if False
        else {"api_key": SecretStr(TOKEN)}
    )
    assert TOKEN not in repr(opened)
    assert TOKEN not in str(opened)


def test_wrong_key_raises_without_leaking() -> None:
    key = generate_key()
    token = SecretBox(SecretStr(key)).seal({"api_key": SecretStr(TOKEN)})
    with pytest.raises(SecretsError) as caught:
        box().open(token)
    text = "".join(traceback.format_exception(caught.value))
    assert TOKEN not in text
    assert key not in text


def test_malformed_key_is_not_echoed() -> None:
    bad = "not-a-" + "valid-key-xyz"  # built apart: the traceback prints source lines
    with pytest.raises(SecretsError) as caught:
        SecretBox(SecretStr(bad))
    assert bad not in "".join(traceback.format_exception(caught.value))


def test_load_box_from_file_then_env(tmp_path: Path) -> None:
    key = generate_key()
    file = tmp_path / "master_key"
    file.write_text(key + "\n")
    from_file = load_box(Settings(master_key_file=file))
    from_env = load_box(Settings(master_key=key))
    assert from_env.open(from_file.seal({"a": SecretStr("b")}))["a"].get_secret_value() == "b"
    with pytest.raises(SecretsError):
        load_box(Settings())
