"""Store the private profile inputs of each user.

Revision ID: 0015
Revises: 0014
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _user_id() -> sa.Column[str]:
    return sa.Column(
        "user_id", sa.Text(), sa.ForeignKey("auth.user.id", ondelete="CASCADE"), primary_key=True
    )


def upgrade() -> None:
    """Create the personal data and value tables."""
    op.create_table(
        "profile",
        _user_id(),
        sa.Column("age", sa.Integer()),
        sa.Column("age_as_of", sa.Date()),
        sa.Column("community", sa.String(2)),
        sa.Column("province", sa.String(2)),
        sa.Column("city", sa.String(100)),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "profile_value",
        _user_id(),
        sa.Column("key", sa.String(36), primary_key=True),
        sa.Column("origin", sa.String(8), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("label", sa.String(100)),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("frequency", sa.String(10), nullable=False),
        sa.Column("basis", sa.String(5)),
        sa.Column("coverage_start", sa.Date()),
        sa.Column("coverage_end", sa.Date()),
        sa.Column("confidence", sa.String(6)),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    """Remove the profile tables."""
    op.drop_table("profile_value")
    op.drop_table("profile")
