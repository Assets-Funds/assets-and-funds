"""Application settings, read from ``AAF_*`` environment variables."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Secrets never live here: they arrive as Compose secrets."""

    model_config = SettingsConfigDict(env_prefix="AAF_")

    log_level: str = "INFO"
    # Only the Next.js server calls the API, so the Host header is a closed list.
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "backend"]


@lru_cache
def get_settings() -> Settings:
    """Return the settings, built once per process."""
    return Settings()
