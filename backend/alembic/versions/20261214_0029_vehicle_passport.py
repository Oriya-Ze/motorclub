"""Vehicle passport, phase 1: test date, open recalls, insurance dates, private documents and reminders.

Only adds nullable columns and new tables, so the code already running keeps working while this runs.

Revision ID: 0029_vehicle_passport
Revises: 0028_comment_replies
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0029_vehicle_passport"
down_revision: Union[str, None] = "0028_comment_replies"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
NOW = sa.text("now()")


def upgrade() -> None:
    op.add_column("vehicles", sa.Column("plate_encrypted", sa.Text(), nullable=True))
    op.add_column("vehicles", sa.Column("license_valid_until", sa.Date(), nullable=True))
    op.add_column("vehicles", sa.Column("license_source", sa.String(10), nullable=True))
    op.add_column("vehicles", sa.Column("last_test_on", sa.Date(), nullable=True))
    op.add_column("vehicles", sa.Column("registry_checked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("vehicles", sa.Column("insurance_mandatory_until", sa.Date(), nullable=True))
    op.add_column("vehicles", sa.Column("insurance_comprehensive_until", sa.Date(), nullable=True))
    op.add_column(
        "profile_settings",
        sa.Column("vehicle_reminder_emails", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )

    op.create_table(
        "vehicle_recalls",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("vehicle_id", UUID, sa.ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("recall_id", sa.Integer(), nullable=False),
        sa.Column("recall_type", sa.String(200), nullable=True),
        sa.Column("category", sa.String(200), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("opened_on", sa.Date(), nullable=True),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("vehicle_id", "recall_id", name="uq_vehicle_recall"),
    )
    op.create_index("ix_vehicle_recalls_vehicle_id", "vehicle_recalls", ["vehicle_id"])

    op.create_table(
        "vehicle_documents",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("vehicle_id", UUID, sa.ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.String(120), nullable=True),
        sa.Column("storage_key", sa.String(300), nullable=False),
        sa.Column("content_type", sa.String(100), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("uploaded", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
    )
    op.create_index("ix_vehicle_documents_vehicle_id", "vehicle_documents", ["vehicle_id"])
    op.create_index("ix_vehicle_documents_user_id", "vehicle_documents", ["user_id"])

    op.create_table(
        "vehicle_reminders",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("vehicle_id", UUID, sa.ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(30), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=False),
        sa.Column("stage", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=NOW, nullable=False),
        sa.Column("emailed_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("vehicle_id", "kind", "due_on", "stage", name="uq_vehicle_reminder"),
    )
    op.create_index("ix_vehicle_reminders_vehicle_id", "vehicle_reminders", ["vehicle_id"])
    op.create_index("ix_vehicle_reminders_user_id", "vehicle_reminders", ["user_id"])


def downgrade() -> None:
    op.drop_table("vehicle_reminders")
    op.drop_table("vehicle_documents")
    op.drop_table("vehicle_recalls")
    op.drop_column("profile_settings", "vehicle_reminder_emails")
    for column in (
        "insurance_comprehensive_until",
        "insurance_mandatory_until",
        "registry_checked_at",
        "last_test_on",
        "license_source",
        "license_valid_until",
        "plate_encrypted",
    ):
        op.drop_column("vehicles", column)
