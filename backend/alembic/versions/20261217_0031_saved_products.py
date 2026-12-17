"""Saved products: a member can bookmark a product in the shop.

Only adds a new table, so the code already running keeps working while this runs.

Revision ID: 0031_saved_products
Revises: 0030_product_feeds
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0031_saved_products"
down_revision: Union[str, None] = "0030_product_feeds"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    op.create_table(
        "saved_products",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("product_id", UUID, sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("user_id", "product_id", name="uq_saved_products_pair"),
    )
    op.create_index("ix_saved_products_user_id", "saved_products", ["user_id"])
    op.create_index("ix_saved_products_product_id", "saved_products", ["product_id"])


def downgrade() -> None:
    op.drop_index("ix_saved_products_product_id", table_name="saved_products")
    op.drop_index("ix_saved_products_user_id", table_name="saved_products")
    op.drop_table("saved_products")
