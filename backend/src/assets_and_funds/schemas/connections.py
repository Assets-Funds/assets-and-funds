"""Connection state and the notifications computed from it."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, SecretStr

from assets_and_funds.schemas.common import Channel, Page, ProviderId


class Connection(BaseModel):
    """One channel of one provider. ``reason`` is a code the frontend translates."""

    id: str
    provider_id: ProviderId
    provider_name: str
    channel: Channel
    status: Literal["ok", "needs-reauth", "degraded", "error"]
    reason: str | None
    status_since: AwareDatetime | None
    last_success_at: AwareDatetime | None
    consent_expires_at: AwareDatetime | None
    file_formats: list[str]


class ConnectionList(Page[Connection]):
    """Connections."""


class Notification(BaseModel):
    """An alert computed from state. ``created_at`` is when the state changed, not when asked."""

    id: str
    code: Literal[
        "needs-reauth", "consent-expiring", "stale-data", "connection-error", "balance-mismatch"
    ]
    severity: Literal["info", "warning", "critical"]
    provider_id: ProviderId | None
    created_at: AwareDatetime
    params: dict[str, str]


class NotificationList(Page[Notification]):
    """Notifications, newest first."""


class SessionToken(BaseModel):
    """The bearer token copied from the provider's web app."""

    token: SecretStr


class SessionUpdate(BaseModel):
    """What the read after storing the token ended in."""

    outcome: Literal["ok", "skipped", "locked", "failed"]
