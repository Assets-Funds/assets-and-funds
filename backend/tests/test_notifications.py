from datetime import UTC, datetime, timedelta

from assets_and_funds.models import Connection
from assets_and_funds.services.notifications import derive

NOW = datetime(2026, 12, 13, 12, 0, tzinfo=UTC)


def _c(**kw: object) -> Connection:
    base: dict[str, object] = {
        "id": "c1", "provider_id": "bbva", "channel": "psd2", "status": "ok", "enabled": True,
        "last_success_at": NOW - timedelta(hours=1), "consent_expires_at": None,
        "created_at": NOW - timedelta(days=30),
    }  # fmt: skip
    return Connection(**(base | kw))


def _codes(*cs: Connection) -> list[tuple[str, str]]:
    return [(n.code, n.severity) for n in derive(list(cs), NOW)]


def test_a_healthy_connection_raises_nothing() -> None:
    assert _codes(_c()) == []


def test_failures_and_old_data_are_alerts_but_disabled_connections_are_not() -> None:
    assert _codes(_c(status="needs-reauth")) == [("needs-reauth", "critical")]
    assert _codes(_c(status="error")) == [("connection-error", "warning")]
    assert _codes(_c(last_success_at=NOW - timedelta(hours=40))) == [("stale-data", "warning")]
    assert _codes(_c(status="error", enabled=False)) == []


def test_consent_warns_two_weeks_ahead_gets_critical_and_expires_into_reauth() -> None:
    assert _codes(_c(consent_expires_at=NOW + timedelta(days=30))) == []
    assert _codes(_c(consent_expires_at=NOW + timedelta(days=10))) == [
        ("consent-expiring", "warning")
    ]
    assert _codes(_c(consent_expires_at=NOW + timedelta(days=2))) == [
        ("consent-expiring", "critical")
    ]
    assert _codes(_c(consent_expires_at=NOW - timedelta(hours=1))) == [("needs-reauth", "critical")]
    # an expired consent already flagged needs-reauth is reported once
    assert _codes(_c(status="needs-reauth", consent_expires_at=NOW - timedelta(days=1))) == [
        ("needs-reauth", "critical")
    ]
