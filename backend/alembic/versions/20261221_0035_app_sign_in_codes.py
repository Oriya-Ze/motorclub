"""One-time codes that carry a sign-in from the system browser to the iPhone app.

Only adds a table, so the code already running keeps working while this runs.

Revision ID: 0035_app_sign_in_codes
Revises: 0034_sign_in_links
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035_app_sign_in_codes"
down_revision: Union[str, None] = "0034_sign_in_links"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "app_sign_in_codes",
        sa.Column("code_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("challenge", sa.String(64), nullable=False),
        sa.Column("sealed_tokens", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_app_sign_in_codes_user_id", "app_sign_in_codes", ["user_id"])
    op.create_index("ix_app_sign_in_codes_expires_at", "app_sign_in_codes", ["expires_at"])


def downgrade() -> None:
    op.drop_table("app_sign_in_codes")
