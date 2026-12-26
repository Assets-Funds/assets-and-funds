"""Delete a connection's data with the connection.

Revision ID: 0014
Revises: 0013
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0014"
down_revision: str | Sequence[str] | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLES = ("account", "import_file", "position", "sync_run")


def _recreate_connection_keys(ondelete: str | None) -> None:
    for table in _TABLES:
        name = f"{table}_connection_id_fkey"
        op.drop_constraint(name, table, type_="foreignkey")
        op.create_foreign_key(
            name, table, "connection", ["connection_id"], ["id"], ondelete=ondelete
        )


def upgrade() -> None:
    """Cascade the deletion of a connection to its data."""
    _recreate_connection_keys("CASCADE")


def downgrade() -> None:
    """Restore the foreign keys without a delete action."""
    _recreate_connection_keys(None)
