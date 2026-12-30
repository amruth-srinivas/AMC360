"""Link Chronos issues to a GitHub issue number."""

import sqlalchemy as sa
from alembic import op

revision = "20261015_0028"
down_revision = "20260910_0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("issues", sa.Column("github_issue_number", sa.Integer(), nullable=True))
    op.add_column("issues", sa.Column("github_issue_url", sa.String(500), nullable=True))
    op.create_index(
        "uq_issues_project_github_number",
        "issues",
        ["project_id", "github_issue_number"],
        unique=True,
        postgresql_where=sa.text("github_issue_number IS NOT NULL AND deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_issues_project_github_number", table_name="issues")
    op.drop_column("issues", "github_issue_url")
    op.drop_column("issues", "github_issue_number")
