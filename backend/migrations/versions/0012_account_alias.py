"""Add an optional user-defined account alias.

Revision ID: 0012
Revises: 0011
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the alias without replacing the provider's name."""
    op.add_column("account", sa.Column("alias", sa.String(), nullable=True))
    op.add_column(
        "movement",
        sa.Column("booking_date_known", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("movement", sa.Column("balance_after", sa.Numeric(), nullable=True))
    op.add_column("movement", sa.Column("balance_after_currency", sa.String(3), nullable=True))


def downgrade() -> None:
    """Remove the alias."""
    op.drop_column("movement", "balance_after_currency")
    op.drop_column("movement", "balance_after")
    op.drop_column("movement", "booking_date_known")
    op.drop_column("account", "alias")
