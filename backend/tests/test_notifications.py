from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from assets_and_funds.models import Account, Connection, Movement
from assets_and_funds.services.notifications import balance_mismatch, derive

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


def test_a_failure_dates_from_when_the_status_changed_not_from_the_last_good_read() -> None:
    since = NOW - timedelta(hours=3)
    [note] = derive([_c(status="error", status_since=since)], NOW)
    assert note.created_at == since


def test_the_status_since_moves_only_when_the_status_changes() -> None:
    c = _c(status="ok", status_since=None)
    c.set_state("ok", None, NOW)
    assert c.status_since == NOW  # the first time it is set
    c.set_state("error", "provider-unavailable", NOW + timedelta(hours=1))
    c.set_state("error", "provider-unavailable", NOW + timedelta(hours=2))
    assert c.status_since == NOW + timedelta(hours=1)


def test_balance_mismatch_requires_unambiguous_comparable_checkpoints() -> None:
    account = Account(id="a1", currency="EUR")
    latest = Movement(
        booking_date=date(2026, 12, 12),
        booking_date_known=True,
        amount=Decimal("20.00"),
        currency="EUR",
        balance_after=Decimal("125.00"),
        balance_after_currency="EUR",
    )
    previous = Movement(
        booking_date=date(2026, 12, 10),
        booking_date_known=True,
        amount=Decimal("1.00"),
        currency="EUR",
        balance_after=Decimal("100.00"),
        balance_after_currency="EUR",
    )
    note = balance_mismatch(account, _c(), [latest, previous])
    assert note is not None and note.id == "balance-mismatch:a1"
    latest.booking_date_known = False
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    latest.booking_date_known = True
    previous.booking_date_known = False
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    previous.booking_date_known = True
    latest.balance_after = Decimal("120.00")
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    latest.balance_after = None
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    latest.balance_after = Decimal("125.00")
    previous.balance_after_currency = "USD"
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    previous.balance_after_currency = "EUR"
    latest.booking_date = previous.booking_date
    assert balance_mismatch(account, _c(), [latest, previous]) is None
    latest.booking_date = date(2026, 12, 12)
    assert balance_mismatch(account, _c(), [latest, previous, previous]) is None
