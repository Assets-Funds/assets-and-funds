"""Store the treatment and loan terms of a manual expense.

Revision ID: 0017
Revises: 0016
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the treatment and the loan terms to the profile values."""
    op.add_column(
        "profile_value",
        sa.Column("treatment", sa.String(8), nullable=False, server_default="count"),
    )
    op.add_column("profile_value", sa.Column("remaining_principal", sa.Numeric(14, 2)))
    op.add_column("profile_value", sa.Column("principal_as_of", sa.Date()))
    op.add_column("profile_value", sa.Column("interest_rate", sa.Numeric(6, 5)))
    op.add_column("profile_value", sa.Column("end_date", sa.Date()))


def downgrade() -> None:
    """Remove the treatment and the loan terms."""
    for column in (
        "end_date",
        "interest_rate",
        "principal_as_of",
        "remaining_principal",
        "treatment",
    ):
        op.drop_column("profile_value", column)
