"""Add intern accounts, mentors, and internship reports."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20270101_0033"
down_revision = "20261231_0032"
branch_labels = None
depends_on = None

intern_report_kind = postgresql.ENUM(
    "weekly",
    "internship",
    "other",
    name="internreportkind",
    create_type=False,
)


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE roleenum ADD VALUE IF NOT EXISTS 'intern'")

    intern_report_kind.create(op.get_bind(), checkfirst=True)
    op.add_column("users", sa.Column("mentor_id", sa.Integer(), nullable=True))
    op.add_column("users", sa.Column("college_name", sa.String(length=255), nullable=True))
    op.add_column("users", sa.Column("course", sa.String(length=255), nullable=True))
    op.add_column("users", sa.Column("internship_start", sa.Date(), nullable=True))
    op.add_column("users", sa.Column("internship_end", sa.Date(), nullable=True))
    op.add_column(
        "users",
        sa.Column("intern_profile_completed", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_foreign_key("fk_users_mentor_id", "users", "users", ["mentor_id"], ["id"])
    op.create_index("ix_users_mentor_id", "users", ["mentor_id"])

    op.create_table(
        "intern_reports",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intern_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", intern_report_kind, nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("object_key", sa.String(length=500), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=120), nullable=True),
        sa.Column("file_size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reviewed_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_note", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_intern_reports_intern_id", "intern_reports", ["intern_id"])


def downgrade() -> None:
    op.drop_index("ix_intern_reports_intern_id", table_name="intern_reports")
    op.drop_table("intern_reports")
    intern_report_kind.drop(op.get_bind(), checkfirst=True)
    op.drop_index("ix_users_mentor_id", table_name="users")
    op.drop_constraint("fk_users_mentor_id", "users", type_="foreignkey")
    op.drop_column("users", "intern_profile_completed")
    op.drop_column("users", "internship_end")
    op.drop_column("users", "internship_start")
    op.drop_column("users", "course")
    op.drop_column("users", "college_name")
    op.drop_column("users", "mentor_id")
