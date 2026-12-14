"""Application settings, read from ``AAF_*`` environment variables."""

from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Secrets never live here: they arrive as Compose secrets."""

    model_config = SettingsConfigDict(env_prefix="AAF_", env_ignore_empty=True)

    log_level: str = "INFO"
    database_url: str = "postgresql+asyncpg://aaf@localhost:5432/aaf"
    # The password is a Compose secret, never part of the URL or the environment.
    db_password_file: Path | None = None
    # Fernet key: a Compose secret file in Docker, or ``AAF_MASTER_KEY`` for the CLI.
    master_key_file: Path | None = None
    master_key: str | None = None
    # Only the Next.js server calls the API, so the Host header is a closed list.
    # Gain and invested capital as MyInvestor shows them, transfers between funds included.
    # The positions alone lose the cost of transferred funds, so these replace its positions' gain.
    myinvestor_gain: Decimal | None = None
    myinvestor_invested: Decimal | None = None
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "backend"]


@lru_cache
def get_settings() -> Settings:
    """Return the settings, built once per process."""
    return Settings()
