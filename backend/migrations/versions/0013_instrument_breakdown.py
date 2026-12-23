"""Store user-owned instrument breakdowns.

Revision ID: 0013
Revises: 0012
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the per-user breakdown table."""
    op.create_table(
        "instrument_breakdown",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "user_id", sa.Text(), sa.ForeignKey("auth.user.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "instrument_id",
            sa.String(36),
            sa.ForeignKey("instrument.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("dimension", sa.String(20), nullable=False),
        sa.Column("as_of", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(), nullable=False),
        sa.Column("buckets", sa.JSON(), nullable=False),
        sa.UniqueConstraint("user_id", "instrument_id", "dimension"),
    )


def downgrade() -> None:
    """Remove the per-user breakdown table."""
    op.drop_table("instrument_breakdown")
