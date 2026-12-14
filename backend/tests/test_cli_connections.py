import os

import pytest
from sqlalchemy import text
from typer.testing import CliRunner

from assets_and_funds.cli import app
from assets_and_funds.db import make_engine
from assets_and_funds.vault import generate_key

pytestmark = pytest.mark.usefixtures("database")

runner = CliRunner()
TOKEN = "t212-token-abc"  # noqa: S105


@pytest.fixture(autouse=True)
def _master_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AAF_MASTER_KEY", generate_key())
    from assets_and_funds.config import get_settings

    get_settings.cache_clear()


def stored_secret() -> bytes | None:
    import asyncio

    async def read() -> bytes | None:
        engine = make_engine()
        async with engine.connect() as conn:
            row = (await conn.execute(text("SELECT secret FROM connection"))).scalar_one()
        await engine.dispose()
        secret: bytes | None = row
        return secret

    return asyncio.run(read())


def test_add_list_reauth_disable() -> None:
    added = runner.invoke(
        app,
        ["connections", "add", "trading212", "--channel", "official-api", "--field", "api_key"],
        input=TOKEN + "\n",
    )
    assert added.exit_code == 0, added.output
    connection_id = added.stdout.strip().splitlines()[-1]
    assert TOKEN not in added.output

    secret = stored_secret()
    assert secret is not None
    assert TOKEN.encode() not in secret

    listed = runner.invoke(app, ["connections", "list"])
    assert "trading212" in listed.stdout
    assert "enabled" in listed.stdout
    assert TOKEN not in listed.output

    assert runner.invoke(app, ["connections", "reauth", connection_id, "--field", "api_key"],
                         input="new-token\n").exit_code == 0  # fmt: skip
    assert stored_secret() != secret

    assert runner.invoke(app, ["connections", "disable", connection_id]).exit_code == 0
    assert stored_secret() is None
    assert "disabled" in runner.invoke(app, ["connections", "list"]).stdout


def test_unknown_channel_and_unknown_id_fail_cleanly() -> None:
    bad = runner.invoke(app, ["connections", "add", "x", "--channel", "scraping"])
    assert bad.exit_code != 0
    missing = runner.invoke(app, ["connections", "disable", "nope"])
    assert missing.exit_code == 1
    assert "Traceback" not in missing.output


def test_missing_master_key_is_a_clear_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AAF_MASTER_KEY")
    from assets_and_funds.config import get_settings

    get_settings.cache_clear()
    result = runner.invoke(
        app, ["connections", "add", "x", "--channel", "manual", "--field", "k"], input="v\n"
    )
    assert result.exit_code == 1
    assert "No master key" in result.output
    assert os.environ.get("AAF_MASTER_KEY") is None


def test_myinvestor_refresh_creates_once_and_keeps_the_account(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("assets_and_funds.cli.sync", lambda connection: None)  # no network
    first = runner.invoke(app, ["myinvestor", "refresh"], input="42\ntoken-one\n")
    second = runner.invoke(app, ["myinvestor", "refresh"], input="token-two\n")  # no id asked
    assert first.exit_code == second.exit_code == 0, second.output
    listed = runner.invoke(app, ["connections", "list"]).output
    assert listed.count("myinvestor") == 1
    assert "token-one" not in first.output + second.output
