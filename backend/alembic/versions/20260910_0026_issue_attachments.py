"""Reference attachments for tasks and bugs."""

import sqlalchemy as sa
from alembic import op

revision = "20260910_0026"
down_revision = "20260902_0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "issue_attachments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "issue_id",
            sa.Integer(),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("object_key", sa.String(length=500), nullable=False),
        sa.Column("content_type", sa.String(length=120), nullable=True),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.Column("uploaded_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_issue_attachments_issue_id", "issue_attachments", ["issue_id"])


def downgrade() -> None:
    op.drop_index("ix_issue_attachments_issue_id", table_name="issue_attachments")
    op.drop_table("issue_attachments")
