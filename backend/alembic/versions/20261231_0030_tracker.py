"""Add personal tracker items for daily todos and subtasks."""

import sqlalchemy as sa
from alembic import op

revision = "20261231_0030"
down_revision = "20261231_0029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tracker_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("parent_id", sa.Integer(), sa.ForeignKey("tracker_items.id", ondelete="CASCADE"), nullable=True),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="todo"),
        sa.Column("issue_id", sa.Integer(), sa.ForeignKey("issues.id", ondelete="SET NULL"), nullable=True),
        sa.Column("ticket_id", sa.Integer(), sa.ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("planned_on", sa.Date(), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_tracker_items_user_id", "tracker_items", ["user_id"])
    op.create_index("ix_tracker_items_parent_id", "tracker_items", ["parent_id"])
    op.create_index("ix_tracker_items_issue_id", "tracker_items", ["issue_id"])
    op.create_index("ix_tracker_items_ticket_id", "tracker_items", ["ticket_id"])
    op.create_index("ix_tracker_items_planned_on", "tracker_items", ["planned_on"])


def downgrade() -> None:
    op.drop_table("tracker_items")
