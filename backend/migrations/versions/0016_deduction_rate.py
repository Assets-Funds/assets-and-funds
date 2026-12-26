"""Store the effective deduction rate of each user.

Revision ID: 0016
Revises: 0015
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | Sequence[str] | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the deduction rate to the personal data."""
    op.add_column("profile", sa.Column("deduction_rate", sa.Numeric(5, 4)))


def downgrade() -> None:
    """Remove the deduction rate."""
    op.drop_column("profile", "deduction_rate")
