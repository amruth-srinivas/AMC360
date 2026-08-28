"""GitHub App installations, repositories, and development activity links."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20260828_0020"
down_revision = "20260826_0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    postgresql.ENUM("commit", name="developmentactivitytype").create(bind, checkfirst=True)
    activity_type = postgresql.ENUM("commit", name="developmentactivitytype", create_type=False)

    op.create_table(
        "github_installations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("github_installation_id", sa.BigInteger(), nullable=False),
        sa.Column("account_login", sa.String(255), nullable=False),
        sa.Column("account_id", sa.BigInteger(), nullable=False),
        sa.Column("account_type", sa.String(50), nullable=False),
        sa.Column("repository_selection", sa.String(32), nullable=False, server_default="selected"),
        sa.Column("html_url", sa.String(500), nullable=True),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("github_installation_id", name="uq_github_installations_github_id"),
    )
    op.create_index(
        "ix_github_installations_github_installation_id",
        "github_installations",
        ["github_installation_id"],
    )

    op.create_table(
        "github_repositories",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("github_repo_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "installation_id",
            sa.Integer(),
            sa.ForeignKey("github_installations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("owner_login", sa.String(255), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("full_name", sa.String(512), nullable=False),
        sa.Column("private", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("html_url", sa.String(500), nullable=False),
        sa.Column("default_branch", sa.String(255), nullable=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("github_repo_id", name="uq_github_repositories_github_id"),
    )
    op.create_index("ix_github_repositories_github_repo_id", "github_repositories", ["github_repo_id"])
    op.create_index("ix_github_repositories_installation_id", "github_repositories", ["installation_id"])

    op.create_table(
        "development_activities",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "issue_id",
            sa.Integer(),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("type", activity_type, nullable=False),
        sa.Column(
            "github_repository_id",
            sa.Integer(),
            sa.ForeignKey("github_repositories.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("external_id", sa.String(64), nullable=False),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("author_name", sa.String(255), nullable=True),
        sa.Column("author_email", sa.String(255), nullable=True),
        sa.Column("author_login", sa.String(255), nullable=True),
        sa.Column("url", sa.String(500), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata", sa.JSON(), nullable=False, server_default=sa.text("'{}'::json")),
        sa.Column("linked_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("issue_id", "type", "external_id", name="uq_dev_activity_issue_type_external"),
    )
    op.create_index("ix_development_activities_issue_id", "development_activities", ["issue_id"])
    op.create_index(
        "ix_development_activities_github_repository_id",
        "development_activities",
        ["github_repository_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_development_activities_github_repository_id", table_name="development_activities")
    op.drop_index("ix_development_activities_issue_id", table_name="development_activities")
    op.drop_table("development_activities")
    op.drop_index("ix_github_repositories_installation_id", table_name="github_repositories")
    op.drop_index("ix_github_repositories_github_repo_id", table_name="github_repositories")
    op.drop_table("github_repositories")
    op.drop_index("ix_github_installations_github_installation_id", table_name="github_installations")
    op.drop_table("github_installations")
    postgresql.ENUM(name="developmentactivitytype").drop(op.get_bind(), checkfirst=True)
