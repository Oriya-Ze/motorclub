"""One block per pair of members, so blocking twice at once (two taps) stores one row.

The table has existed since the first migration, but nothing wrote to it until now, so the code already running
keeps working while this runs.

Revision ID: 0033_user_blocks_pair
Revises: 0032_draft_uploads
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0033_user_blocks_pair"
down_revision: Union[str, None] = "0032_draft_uploads"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_unique_constraint("uq_user_blocks_pair", "user_blocks", ["blocker_id", "blocked_id"])


def downgrade() -> None:
    op.drop_constraint("uq_user_blocks_pair", "user_blocks", type_="unique")
