"""ORM tables. Money is NUMERIC with its currency beside it; datetimes are UTC (fase 3, §5)."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

DECIMAL = Numeric(30, 10)


def _now() -> datetime:
    return datetime.now(UTC)


def _uuid() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    """Declarative base."""

    type_annotation_map = {datetime: DateTime(timezone=True), Decimal: DECIMAL}  # noqa: RUF012


class AuthUser(Base):
    """A Better Auth user. The frontend owns these rows; the backend only reads them."""

    __tablename__ = "user"
    __table_args__ = {"schema": "auth"}  # noqa: RUF012

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    email: Mapped[str] = mapped_column(Text, unique=True)
    created_at: Mapped[datetime]


class AuthSession(Base):
    """A Better Auth session. Its ``token`` is the bearer credential the frontend forwards."""

    __tablename__ = "session"
    __table_args__ = {"schema": "auth"}  # noqa: RUF012

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    token: Mapped[str] = mapped_column(Text, unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("auth.user.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime]


class Provider(Base):
    """A bank, broker or platform."""

    __tablename__ = "provider"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    name: Mapped[str]


class Connection(Base):
    """One channel of one provider. ``secret`` holds the encrypted credentials."""

    __tablename__ = "connection"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    provider_id: Mapped[str] = mapped_column(ForeignKey("provider.id"))
    channel: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="ok")
    reason: Mapped[str | None]
    status_since: Mapped[datetime | None]  # when ``status`` last changed
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_success_at: Mapped[datetime | None]
    consent_expires_at: Mapped[datetime | None]
    secret: Mapped[bytes | None] = mapped_column(LargeBinary)
    # Owner. NULL is "not claimed yet": the first user to register inherits it (see auth.py).
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("auth.user.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(default=_now)

    def set_state(self, status: str, reason: str | None, now: datetime) -> None:
        """Set the status and its reason; ``status_since`` moves only when the status changes."""
        if status != self.status or self.status_since is None:
            self.status_since = now
        self.status, self.reason = status, reason


class Account(Base):
    """A cash account of a connection."""

    __tablename__ = "account"
    __table_args__ = (UniqueConstraint("connection_id", "external_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    external_id: Mapped[str]
    name: Mapped[str]
    alias: Mapped[str | None]
    iban_masked: Mapped[str | None]
    currency: Mapped[str] = mapped_column(String(3))
    balance: Mapped[Decimal]
    balance_as_of: Mapped[datetime]
    interest_configured: Mapped[Decimal | None]
    interest_effective: Mapped[Decimal | None]


class Instrument(Base):
    """A financial instrument, shared by every provider that holds it."""

    __tablename__ = "instrument"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    isin: Mapped[str | None] = mapped_column(String(12), unique=True)
    symbol: Mapped[str | None]
    name: Mapped[str]
    kind: Mapped[str] = mapped_column(String(10))
    asset_class: Mapped[str] = mapped_column(String(20))
    sri: Mapped[int | None]
    currency: Mapped[str] = mapped_column(String(3))


class InstrumentBreakdown(Base):
    """One user's dated manual breakdown of an instrument and dimension."""

    __tablename__ = "instrument_breakdown"
    __table_args__ = (UniqueConstraint("user_id", "instrument_id", "dimension"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("auth.user.id", ondelete="CASCADE"))
    instrument_id: Mapped[str] = mapped_column(ForeignKey("instrument.id", ondelete="CASCADE"))
    dimension: Mapped[str] = mapped_column(String(20))
    as_of: Mapped[datetime]
    source: Mapped[str]
    buckets: Mapped[dict[str, str]] = mapped_column(JSON)


class Movement(Base):
    """A cash movement. ``key`` makes a re-read idempotent; pending ones are replaced each read."""

    __tablename__ = "movement"
    __table_args__ = (UniqueConstraint("account_id", "key"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    account_id: Mapped[str] = mapped_column(ForeignKey("account.id", ondelete="CASCADE"))
    key: Mapped[str]
    booking_date: Mapped[date] = mapped_column(Date)
    value_date: Mapped[date | None] = mapped_column(Date)
    amount: Mapped[Decimal]
    currency: Mapped[str] = mapped_column(String(3))
    booking_date_known: Mapped[bool] = mapped_column(default=False, server_default="false")
    balance_after: Mapped[Decimal | None]
    balance_after_currency: Mapped[str | None] = mapped_column(String(3))
    concept: Mapped[str]
    counterparty: Mapped[str | None]
    kind: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(10))
    source_channel: Mapped[str | None] = mapped_column(String(20))


class BrokerOrder(Base):
    """An order read from a provider. ``key`` makes a re-read idempotent; the status is updated."""

    __tablename__ = "broker_order"
    __table_args__ = (UniqueConstraint("connection_id", "key"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    key: Mapped[str]
    isin: Mapped[str] = mapped_column(String(12))
    name: Mapped[str]
    side: Mapped[str] = mapped_column(String(4))
    kind: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(12))
    quantity: Mapped[Decimal | None]
    price: Mapped[Decimal | None]
    cash: Mapped[Decimal]
    currency: Mapped[str] = mapped_column(String(3))
    ordered_on: Mapped[date] = mapped_column(Date)


class PriceSource(Base):
    """Which Yahoo symbol prices an ISIN: the search cannot pick the right listing by itself."""

    __tablename__ = "price_source"

    isin: Mapped[str] = mapped_column(String(12), primary_key=True)
    symbol: Mapped[str]


class ImportFile(Base):
    """A file imported by hand. The hash makes reimporting on the same connection a no-op."""

    __tablename__ = "import_file"
    __table_args__ = (UniqueConstraint("connection_id", "sha256"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    filename: Mapped[str]
    sha256: Mapped[str] = mapped_column(String(64))
    format_id: Mapped[str]
    # The original bytes live here, not on disk: no volume to permission, one backup.
    content: Mapped[bytes] = mapped_column(LargeBinary)
    imported_at: Mapped[datetime] = mapped_column(default=_now)


class Position(Base):
    """A holding of an instrument in a connection. ``source_*`` is its provenance."""

    __tablename__ = "position"
    __table_args__ = (UniqueConstraint("connection_id", "instrument_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    instrument_id: Mapped[str] = mapped_column(ForeignKey("instrument.id"))
    quantity: Mapped[Decimal]
    average_cost: Mapped[Decimal]
    price: Mapped[Decimal]
    currency: Mapped[str] = mapped_column(String(3))
    price_date: Mapped[datetime]
    as_of: Mapped[datetime]
    source_channel: Mapped[str] = mapped_column(String(20))
    import_file_id: Mapped[str | None] = mapped_column(ForeignKey("import_file.id"))


class Snapshot(Base):
    """The immutable daily photo. ``captured_at`` is the real time, which may be late."""

    __tablename__ = "snapshot"
    __table_args__ = (UniqueConstraint("user_id", "day", postgresql_nulls_not_distinct=True),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("auth.user.id", ondelete="CASCADE"), index=True
    )
    day: Mapped[date] = mapped_column(Date)
    captured_at: Mapped[datetime] = mapped_column(default=_now)
    total_value_eur: Mapped[Decimal]
    payload: Mapped[dict[str, object]] = mapped_column(JSON)


class SyncRun(Base):
    """One read of a connection, with its outcome."""

    __tablename__ = "sync_run"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    started_at: Mapped[datetime] = mapped_column(default=_now)
    finished_at: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(String(20))
    error_code: Mapped[str | None]


class FxRate(Base):
    """ECB reference rate: units of ``currency`` per 1 EUR on ``day``."""

    __tablename__ = "fx_rate"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    currency: Mapped[str] = mapped_column(String(3), primary_key=True)
    rate: Mapped[Decimal]


class Document(Base):
    """A file downloaded from a provider, kept untouched. One per connection, kind and period."""

    __tablename__ = "document"
    __table_args__ = (UniqueConstraint("connection_id", "kind", "period"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    connection_id: Mapped[str] = mapped_column(ForeignKey("connection.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(20))
    period: Mapped[str] = mapped_column(String(10))
    media_type: Mapped[str] = mapped_column(String(100))
    # shortcut: the bytes live in PostgreSQL (about 100 kB each); move to files if they grow.
    content: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(default=_now)


class Profile(Base):
    """Private personal data of a user. NULL is "unknown"."""

    __tablename__ = "profile"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("auth.user.id", ondelete="CASCADE"), primary_key=True
    )
    age: Mapped[int | None]
    age_as_of: Mapped[date | None] = mapped_column(Date)
    community: Mapped[str | None] = mapped_column(String(2))
    province: Mapped[str | None] = mapped_column(String(2))
    city: Mapped[str | None] = mapped_column(String(100))
    deduction_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 4))
    updated_at: Mapped[datetime] = mapped_column(default=_now)


class ProfileValueRow(Base):
    """A recurring income or expense, one row per origin so inference never overwrites a manual one.

    Coverage and confidence belong to inferred rows only.
    """

    __tablename__ = "profile_value"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("auth.user.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(String(36), primary_key=True)
    origin: Mapped[str] = mapped_column(String(8), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))
    label: Mapped[str | None] = mapped_column(String(100))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3))
    frequency: Mapped[str] = mapped_column(String(10))
    basis: Mapped[str | None] = mapped_column(String(5))
    treatment: Mapped[str] = mapped_column(String(8), default="count", server_default="count")
    remaining_principal: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    principal_as_of: Mapped[date | None] = mapped_column(Date)
    interest_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 5))
    end_date: Mapped[date | None] = mapped_column(Date)
    coverage_start: Mapped[date | None] = mapped_column(Date)
    coverage_end: Mapped[date | None] = mapped_column(Date)
    confidence: Mapped[str | None] = mapped_column(String(6))
    updated_at: Mapped[datetime] = mapped_column(default=_now)
