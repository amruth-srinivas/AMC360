"""Add issue_assignees for multiple participants per issue."""

import sqlalchemy as sa
from alembic import op

revision = "20260807_0016"
down_revision = "20260807_0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "issue_assignees",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("issue_id", sa.Integer(), sa.ForeignKey("issues.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("issue_id", "user_id", name="uq_issue_assignees_issue_user"),
    )
    op.create_index("ix_issue_assignees_issue_id", "issue_assignees", ["issue_id"])
    op.create_index("ix_issue_assignees_user_id", "issue_assignees", ["user_id"])

    op.execute(
        """
        INSERT INTO issue_assignees (issue_id, user_id)
        SELECT id, assignee_id FROM issues
        WHERE assignee_id IS NOT NULL AND deleted_at IS NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_issue_assignees_user_id", table_name="issue_assignees")
    op.drop_index("ix_issue_assignees_issue_id", table_name="issue_assignees")
    op.drop_table("issue_assignees")
