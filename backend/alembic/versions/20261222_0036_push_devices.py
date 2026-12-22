"""Phones that receive pushes, and the member's push switches.

Only adds a table and columns with defaults, so the code already running keeps working while this runs.

Revision ID: 0036_push_devices
Revises: 0035_app_sign_in_codes
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0036_push_devices"
down_revision: Union[str, None] = "0035_app_sign_in_codes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SWITCHES = ("push_messages", "push_comments", "push_follows", "push_vehicle_reminders")


def upgrade() -> None:
    op.create_table(
        "push_devices",
        sa.Column("token", sa.String(200), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("platform", sa.String(10), nullable=False, server_default="ios"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_push_devices_user_id", "push_devices", ["user_id"])
    for name in SWITCHES:
        op.add_column("profile_settings", sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    for name in SWITCHES:
        op.drop_column("profile_settings", name)
    op.drop_table("push_devices")
