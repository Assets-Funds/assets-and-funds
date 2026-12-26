"""Scope file deduplication to connections and record movement provenance.

Revision ID: 0011
Revises: 0010
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Allow the same file on separate connections and preserve movement provenance."""
    op.drop_constraint("import_file_sha256_key", "import_file", type_="unique")
    op.create_unique_constraint(
        "import_file_connection_id_sha256_key", "import_file", ["connection_id", "sha256"]
    )
    op.add_column("movement", sa.Column("source_channel", sa.String(20), nullable=True))


def downgrade() -> None:
    """Restore global uniqueness if no hashes are shared between connections."""
    op.create_unique_constraint("import_file_sha256_key", "import_file", ["sha256"])
    op.drop_constraint("import_file_connection_id_sha256_key", "import_file", type_="unique")
    op.drop_column("movement", "source_channel")
