"""Allow multiple team leads per project."""

import sqlalchemy as sa
from alembic import op

revision = "20260902_0025"
down_revision = "20260831_0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_team_leads",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.UniqueConstraint("project_id", "user_id", name="uq_project_team_lead"),
    )
    op.create_index("ix_project_team_leads_project_id", "project_team_leads", ["project_id"])
    op.create_index("ix_project_team_leads_user_id", "project_team_leads", ["user_id"])
    op.execute(
        """
        INSERT INTO project_team_leads (project_id, user_id)
        SELECT id, team_lead_id
        FROM projects
        WHERE team_lead_id IS NOT NULL
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_project_team_leads_user_id", table_name="project_team_leads")
    op.drop_index("ix_project_team_leads_project_id", table_name="project_team_leads")
    op.drop_table("project_team_leads")
