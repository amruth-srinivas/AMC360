"""Issue workflow upgrade: statuses, bug fields, estimates, dependencies."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20260807_0017"
down_revision = "20260807_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    op.execute("ALTER TYPE issuestatus ADD VALUE IF NOT EXISTS 'backlog'")
    op.execute("ALTER TYPE issuestatus ADD VALUE IF NOT EXISTS 'blocked'")

    postgresql.ENUM(
        "critical", "high", "medium", "low", name="bugseverity"
    ).create(bind, checkfirst=True)
    bug_severity = postgresql.ENUM(
        "critical", "high", "medium", "low", name="bugseverity", create_type=False
    )

    op.add_column("issues", sa.Column("estimate_days", sa.Float(), nullable=True))
    op.add_column("issues", sa.Column("severity", bug_severity, nullable=True))
    op.add_column("issues", sa.Column("environment", sa.Text(), nullable=True))
    op.add_column("issues", sa.Column("steps_to_reproduce", sa.Text(), nullable=True))
    op.add_column("issues", sa.Column("expected_result", sa.Text(), nullable=True))
    op.add_column("issues", sa.Column("actual_result", sa.Text(), nullable=True))

    op.create_table(
        "issue_dependencies",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("issue_id", sa.Integer(), sa.ForeignKey("issues.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "depends_on_issue_id",
            sa.Integer(),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("issue_id", "depends_on_issue_id", name="uq_issue_dependencies_pair"),
    )
    op.create_index("ix_issue_dependencies_issue_id", "issue_dependencies", ["issue_id"])
    op.create_index(
        "ix_issue_dependencies_depends_on_issue_id",
        "issue_dependencies",
        ["depends_on_issue_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_issue_dependencies_depends_on_issue_id", table_name="issue_dependencies")
    op.drop_index("ix_issue_dependencies_issue_id", table_name="issue_dependencies")
    op.drop_table("issue_dependencies")
    op.drop_column("issues", "actual_result")
    op.drop_column("issues", "expected_result")
    op.drop_column("issues", "steps_to_reproduce")
    op.drop_column("issues", "environment")
    op.drop_column("issues", "severity")
    op.drop_column("issues", "estimate_days")
    op.execute("DROP TYPE IF EXISTS bugseverity")
