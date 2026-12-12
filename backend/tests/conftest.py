import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config

from assets_and_funds.config import get_settings

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """A freshly migrated PostgreSQL, from ``AAF_TEST_DATABASE_URL``; skipped when unset."""
    url = os.environ.get("AAF_TEST_DATABASE_URL")
    if not url:
        pytest.skip("AAF_TEST_DATABASE_URL is not set")
    monkeypatch.setenv("AAF_DATABASE_URL", url)
    monkeypatch.delenv("AAF_DB_PASSWORD_FILE", raising=False)
    get_settings.cache_clear()
    config = Config(str(BACKEND / "alembic.ini"))
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    yield
    get_settings.cache_clear()
