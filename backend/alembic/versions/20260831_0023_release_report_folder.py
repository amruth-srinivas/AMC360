"""Persist the Reports folder linked to a software release."""

import sqlalchemy as sa
from alembic import op

revision = "20260831_0023"
down_revision = "20260831_0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "releases",
        sa.Column(
            "report_folder_id",
            sa.Integer(),
            sa.ForeignKey("project_report_types.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_releases_report_folder_id", "releases", ["report_folder_id"])


def downgrade() -> None:
    op.drop_index("ix_releases_report_folder_id", table_name="releases")
    op.drop_column("releases", "report_folder_id")
