"""Alerts derived from the state of the connections; nothing is stored."""

from collections.abc import Sequence
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

from assets_and_funds.models import Account, Connection, Movement
from assets_and_funds.schemas.connections import Notification
from assets_and_funds.services.valuation import STALE_AFTER

CONSENT_WARN_DAYS = 14
CONSENT_CRITICAL_DAYS = 3


def derive(connections: Sequence[Connection], now: datetime) -> list[Notification]:
    """Return the alerts of the enabled connections, newest first.

    ``created_at`` is when the state began where we know it: ``status_since``, the consent
    window or the last good read (connections that predate ``status_since`` have none).
    """
    found: list[Notification] = []
    for c in connections:
        if not c.enabled:
            continue
        since = c.status_since or c.last_success_at or c.created_at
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


def balance_mismatch(
    account: Account, connection: Connection, movements: Sequence[Movement]
) -> Notification | None:
    """Report a difference between two unambiguously dated provider balance checkpoints."""
    if len(movements) < 2:
        return None
    latest, previous = movements[:2]
    if not latest.booking_date_known or not previous.booking_date_known:
        return None
    if latest.booking_date == previous.booking_date:
        return None
    if len(movements) > 2 and movements[2].booking_date == previous.booking_date:
        return None
    if (
        latest.balance_after is None
        or previous.balance_after is None
        or latest.balance_after_currency != account.currency
        or previous.balance_after_currency != account.currency
        or latest.currency != account.currency
    ):
        return None
    difference = latest.balance_after - previous.balance_after - latest.amount
    if abs(difference) <= Decimal("0.01"):
        return None
    return Notification(
        id=f"balance-mismatch:{account.id}",
        code="balance-mismatch",
        severity="warning",
        provider_id=connection.provider_id,
        created_at=datetime.combine(latest.booking_date, time.min, tzinfo=UTC),
        params={},
    )


def balance_mismatches(
    rows: Sequence[tuple[Movement, Account, Connection]],
) -> list[Notification]:
    """Return one alert per account whose latest balance checkpoints disagree.

    ``rows`` holds the latest movements of each account, newest first.
    """
    by_account: dict[str, list[Movement]] = {}
    context: dict[str, tuple[Account, Connection]] = {}
    for movement, account, connection in rows:
        by_account.setdefault(account.id, []).append(movement)
        context[account.id] = (account, connection)
    notes = (balance_mismatch(*context[key], movements) for key, movements in by_account.items())
    return [note for note in notes if note]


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
