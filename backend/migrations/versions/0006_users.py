"""users

Better Auth tables (schema ``auth``, snake_case) and the owner of connections and snapshots.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-14 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("CREATE SCHEMA IF NOT EXISTS auth")
    op.create_table(
        "user",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("email", sa.Text(), nullable=False, unique=True),
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("image", sa.Text()),
        sa.Column("created_at", _TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", _TZ, nullable=False, server_default=sa.func.now()),
        schema="auth",
    )
    op.create_table(
        "session",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("expires_at", _TZ, nullable=False),
        sa.Column("token", sa.Text(), nullable=False, unique=True),
        sa.Column("created_at", _TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", _TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("ip_address", sa.Text()),
        sa.Column("user_agent", sa.Text()),
        sa.Column(
            "user_id", sa.Text(), sa.ForeignKey("auth.user.id", ondelete="CASCADE"), nullable=False
        ),
        schema="auth",
    )
    op.create_index("session_user_id_idx", "session", ["user_id"], schema="auth")
    op.create_table(
        "account",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("account_id", sa.Text(), nullable=False),
        sa.Column("provider_id", sa.Text(), nullable=False),
        sa.Column(
            "user_id", sa.Text(), sa.ForeignKey("auth.user.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("access_token", sa.Text()),
        sa.Column("refresh_token", sa.Text()),
        sa.Column("id_token", sa.Text()),
        sa.Column("access_token_expires_at", _TZ),
        sa.Column("refresh_token_expires_at", _TZ),
        sa.Column("scope", sa.Text()),
        sa.Column("password", sa.Text()),
        sa.Column("created_at", _TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", _TZ, nullable=False, server_default=sa.func.now()),
        schema="auth",
    )
    op.create_index("account_user_id_idx", "account", ["user_id"], schema="auth")
    op.create_table(
        "verification",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("identifier", sa.Text(), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("expires_at", _TZ, nullable=False),
        sa.Column("created_at", _TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", _TZ, nullable=False, server_default=sa.func.now()),
        schema="auth",
    )
    op.create_index("verification_identifier_idx", "verification", ["identifier"], schema="auth")

    # Owner of the data. NULL means "not claimed yet": the first user to register inherits it.
    for table in ("connection", "snapshot"):
        op.add_column(
            table,
            sa.Column("user_id", sa.Text(), sa.ForeignKey("auth.user.id", ondelete="CASCADE")),
        )
        op.create_index(f"ix_{table}_user_id", table, ["user_id"])
    op.drop_constraint("snapshot_day_key", "snapshot", type_="unique")
    op.create_unique_constraint(
        "snapshot_user_id_day_key",
        "snapshot",
        ["user_id", "day"],
        postgresql_nulls_not_distinct=True,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("snapshot_user_id_day_key", "snapshot", type_="unique")
    op.create_unique_constraint("snapshot_day_key", "snapshot", ["day"])
    for table in ("snapshot", "connection"):
        op.drop_index(f"ix_{table}_user_id", table)
        op.drop_column(table, "user_id")
    op.drop_table("verification", schema="auth")
    op.drop_table("account", schema="auth")
    op.drop_table("session", schema="auth")
    op.drop_table("user", schema="auth")
    op.execute("DROP SCHEMA auth")
