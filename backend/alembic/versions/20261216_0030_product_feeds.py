"""Synced shops: a business's products copied hourly from its own website's public catalogue.

Only adds new tables and nullable or defaulted columns, so the code already running keeps working while this runs.

Revision ID: 0030_product_feeds
Revises: 0029_vehicle_passport
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0030_product_feeds"
down_revision: Union[str, None] = "0029_vehicle_passport"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB()
NOW = sa.text("now()")


def upgrade() -> None:
    # Hidden by the sync because the item is not available on the seller's site (not by staff).
    op.add_column("products", sa.Column("stock_hidden", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    # The price is the lowest of several options: shown as "from".
    op.add_column("products", sa.Column("price_from", sa.Boolean(), nullable=False, server_default=sa.text("false")))

    op.create_table(
        "product_feeds",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("source", sa.String(40), nullable=False, unique=True),
        sa.Column("business_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("lock_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.String(60), nullable=True),
        sa.Column("waiting", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("failed", JSONB, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
    )
    op.create_table(
        "feed_products",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("feed_id", UUID, sa.ForeignKey("product_feeds.id", ondelete="CASCADE"), nullable=False),
        sa.Column("external_id", sa.String(64), nullable=False),
        # NULL after the seller deleted the product: it is not imported again.
        sa.Column("product_id", UUID, sa.ForeignKey("products.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("status", sa.String(12), nullable=False),  # "linked" or "failed"
        sa.Column("source_hash", sa.String(64), nullable=True),
        sa.Column("images", JSONB, nullable=True),  # [{"src": url, "key": storage key}]
        sa.Column("variants", JSONB, nullable=True),
        sa.Column("variants_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("failure", sa.String(40), nullable=True),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.UniqueConstraint("feed_id", "external_id", name="uq_feed_products_feed_external"),
    )


def downgrade() -> None:
    op.drop_table("feed_products")
    op.drop_table("product_feeds")
    op.drop_column("products", "price_from")
    op.drop_column("products", "stock_hidden")
