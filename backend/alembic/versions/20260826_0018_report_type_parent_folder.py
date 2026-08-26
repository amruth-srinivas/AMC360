"""Allow nested report library folders via parent_id."""

import sqlalchemy as sa
from alembic import op

revision = "20260826_0018"
down_revision = "20260807_0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "project_report_types",
        sa.Column("parent_id", sa.Integer(), nullable=True),
    )
    op.create_foreign_key(
        "fk_project_report_types_parent_id",
        "project_report_types",
        "project_report_types",
        ["parent_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_project_report_types_parent_id",
        "project_report_types",
        ["parent_id"],
    )
    op.drop_constraint("uq_project_report_type_name", "project_report_types", type_="unique")
    op.create_index(
        "uq_project_report_type_root_name",
        "project_report_types",
        ["project_id", "name"],
        unique=True,
        postgresql_where=sa.text("parent_id IS NULL"),
    )
    op.create_index(
        "uq_project_report_type_child_name",
        "project_report_types",
        ["project_id", "parent_id", "name"],
        unique=True,
        postgresql_where=sa.text("parent_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_project_report_type_child_name", table_name="project_report_types")
    op.drop_index("uq_project_report_type_root_name", table_name="project_report_types")
    op.create_unique_constraint(
        "uq_project_report_type_name",
        "project_report_types",
        ["project_id", "name"],
    )
    op.drop_index("ix_project_report_types_parent_id", table_name="project_report_types")
    op.drop_constraint("fk_project_report_types_parent_id", "project_report_types", type_="foreignkey")
    op.drop_column("project_report_types", "parent_id")
