"""Store a GitHub repository link on each project."""

import sqlalchemy as sa
from alembic import op

revision = "20260831_0022"
down_revision = "20260831_0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("github_url", sa.String(500), nullable=True))
    op.add_column(
        "projects",
        sa.Column(
            "github_repository_id",
            sa.Integer(),
            sa.ForeignKey("github_repositories.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_projects_github_repository_id", "projects", ["github_repository_id"])


def downgrade() -> None:
    op.drop_index("ix_projects_github_repository_id", table_name="projects")
    op.drop_column("projects", "github_repository_id")
    op.drop_column("projects", "github_url")
