"""Project software releases and epic linkage."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20260826_0019"
down_revision = "20260826_0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    postgresql.ENUM(
        "planned",
        "in_progress",
        "released",
        "archived",
        name="releasestatus",
    ).create(bind, checkfirst=True)
    release_status = postgresql.ENUM(
        "planned",
        "in_progress",
        "released",
        "archived",
        name="releasestatus",
        create_type=False,
    )

    op.create_table(
        "releases",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.String(50), nullable=False),
        sa.Column("status", release_status, nullable=False, server_default="planned"),
        sa.Column("target_date", sa.Date(), nullable=True),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("release_notes", sa.Text(), nullable=True),
        sa.Column("status_history", sa.JSON(), nullable=False, server_default=sa.text("'[]'::json")),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("project_id", "version", name="uq_releases_project_version"),
    )
    op.create_index("ix_releases_project_id", "releases", ["project_id"])

    op.create_table(
        "release_epics",
        sa.Column(
            "release_id",
            sa.Integer(),
            sa.ForeignKey("releases.id", ondelete="CASCADE"),
            nullable=False,
            primary_key=True,
        ),
        sa.Column(
            "epic_id",
            sa.Integer(),
            sa.ForeignKey("issues.id", ondelete="CASCADE"),
            nullable=False,
            primary_key=True,
        ),
        sa.UniqueConstraint("release_id", "epic_id", name="uq_release_epic"),
    )
    op.create_index("ix_release_epics_epic_id", "release_epics", ["epic_id"])


def downgrade() -> None:
    op.drop_index("ix_release_epics_epic_id", table_name="release_epics")
    op.drop_table("release_epics")
    op.drop_index("ix_releases_project_id", table_name="releases")
    op.drop_table("releases")
    postgresql.ENUM(name="releasestatus").drop(op.get_bind(), checkfirst=True)
