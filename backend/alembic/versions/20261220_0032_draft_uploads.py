"""Uploads a member's draft holds: kept until this time even though nothing published uses them yet.

Only adds a nullable column, so the code already running keeps working while this runs.

Revision ID: 0032_draft_uploads
Revises: 0031_saved_products
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0032_draft_uploads"
down_revision: Union[str, None] = "0031_saved_products"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("media_assets", sa.Column("draft_until", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("media_assets", "draft_until")
