"""Alerts derived from the state of the connections; nothing is stored."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from assets_and_funds.models import Connection
from assets_and_funds.schemas.connections import Notification
from assets_and_funds.services.valuation import STALE_AFTER

CONSENT_WARN_DAYS = 14
CONSENT_CRITICAL_DAYS = 3


def derive(connections: Sequence[Connection], now: datetime) -> list[Notification]:
    """Return the alerts of the enabled connections, newest first.

    ``created_at`` is when the state began where we know it (the consent window, the last good
    read). shortcut: a failure has no stored start, so it uses the last good read; add a
    ``status_since`` column if the exact time matters.
    """
    found: list[Notification] = []
    for c in connections:
        if not c.enabled:
            continue
        since = c.last_success_at or c.created_at
        code: str | None = None
        if c.status == "needs-reauth":
            code = "needs-reauth"
        elif c.status in ("error", "degraded"):
            code = "connection-error"
        elif c.last_success_at and now - c.last_success_at > STALE_AFTER:
            code = "stale-data"
        if code:
            critical = code == "needs-reauth"
            found.append(_note(c, code, "critical" if critical else "warning", since, {}))
        if c.consent_expires_at:
            left = c.consent_expires_at - now
            if left <= timedelta(0):
                if code != "needs-reauth":
                    found.append(_note(c, "needs-reauth", "critical", c.consent_expires_at, {}))
            elif left <= timedelta(days=CONSENT_WARN_DAYS):
                severity = (
                    "critical" if left <= timedelta(days=CONSENT_CRITICAL_DAYS) else "warning"
                )
                found.append(
                    _note(
                        c,
                        "consent-expiring",
                        severity,
                        c.consent_expires_at - timedelta(days=CONSENT_WARN_DAYS),
                        {"expires_at": c.consent_expires_at.astimezone(UTC).isoformat()},
                    )
                )
    return sorted(found, key=lambda n: n.created_at, reverse=True)


def _note(
    c: Connection, code: str, severity: str, at: datetime, params: dict[str, str]
) -> Notification:
    return Notification.model_validate(
        {
            "id": f"{code}:{c.id}",
            "code": code,
            "severity": severity,
            "provider_id": c.provider_id,
            "created_at": at if at.tzinfo else at.replace(tzinfo=UTC),
            "params": params,
        }
    )
