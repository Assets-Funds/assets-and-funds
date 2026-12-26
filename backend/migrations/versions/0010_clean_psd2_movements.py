"""clean psd2 movements

Removes the duplicates left by positional references and the fees that came in with a positive
amount. A resync re-reads the kinds, so the fees are only reset to ``other`` here.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-15 10:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# A positional row goes when a row with a stable key has the same day, amount and concept.
_DROP_POSITIONAL_TWINS = """
DELETE FROM movement
WHERE status = 'booked' AND key LIKE '____-__-__.%'
  AND EXISTS (
    SELECT 1 FROM movement AS twin
    WHERE twin.account_id = movement.account_id
      AND twin.booking_date = movement.booking_date
      AND twin.amount = movement.amount
      AND twin.concept = movement.concept
      AND twin.key NOT LIKE '____-__-__.%'
  )
"""
_RESET_INCOMING_FEES = "UPDATE movement SET kind = 'other' WHERE kind = 'fee' AND amount > 0"


def upgrade() -> None:
    """Remove positional duplicates and reset incoming fees."""
    op.execute(_DROP_POSITIONAL_TWINS)
    op.execute(_RESET_INCOMING_FEES)


def downgrade() -> None:
    """Data cleanup: nothing to restore."""
