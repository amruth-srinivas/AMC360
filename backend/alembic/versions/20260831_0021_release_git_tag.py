"""Persist the GitHub commit and tag attached to a software release."""

import sqlalchemy as sa
from alembic import op

revision = "20260831_0021"
down_revision = "20260828_0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "releases",
        sa.Column(
            "github_repository_id",
            sa.Integer(),
            sa.ForeignKey("github_repositories.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("releases", sa.Column("git_repository_full_name", sa.String(512), nullable=True))
    op.add_column("releases", sa.Column("git_ref", sa.String(255), nullable=True))
    op.add_column("releases", sa.Column("git_tag", sa.String(100), nullable=True))
    op.add_column("releases", sa.Column("git_sha", sa.String(64), nullable=True))
    op.add_column("releases", sa.Column("git_commit_title", sa.String(500), nullable=True))
    op.add_column("releases", sa.Column("git_commit_url", sa.String(500), nullable=True))
    op.add_column("releases", sa.Column("git_tag_url", sa.String(500), nullable=True))
    op.add_column("releases", sa.Column("git_tagged_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_releases_github_repository_id", "releases", ["github_repository_id"])


def downgrade() -> None:
    op.drop_index("ix_releases_github_repository_id", table_name="releases")
    op.drop_column("releases", "git_tagged_at")
    op.drop_column("releases", "git_tag_url")
    op.drop_column("releases", "git_commit_url")
    op.drop_column("releases", "git_commit_title")
    op.drop_column("releases", "git_sha")
    op.drop_column("releases", "git_tag")
    op.drop_column("releases", "git_ref")
    op.drop_column("releases", "git_repository_full_name")
    op.drop_column("releases", "github_repository_id")
