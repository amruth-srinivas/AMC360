"""Assign project members to calendar events so they can confirm acceptance."""

import sqlalchemy as sa
from alembic import op

revision = "20260831_0024"
down_revision = "20260831_0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "calendar_event_attendees",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "event_id",
            sa.Integer(),
            sa.ForeignKey("calendar_events.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("event_id", "user_id", name="uq_calendar_event_attendees_event_user"),
    )
    op.create_index("ix_calendar_event_attendees_event_id", "calendar_event_attendees", ["event_id"])
    op.create_index("ix_calendar_event_attendees_user_id", "calendar_event_attendees", ["user_id"])
    op.execute(
        """
        INSERT INTO calendar_event_attendees (event_id, user_id)
        SELECT e.id, pm.user_id
        FROM calendar_events e
        JOIN project_members pm ON pm.project_id = e.project_id
        ON CONFLICT DO NOTHING
        """
    )
    op.execute(
        """
        INSERT INTO calendar_event_attendees (event_id, user_id)
        SELECT e.id, p.team_lead_id
        FROM calendar_events e
        JOIN projects p ON p.id = e.project_id
        WHERE p.team_lead_id IS NOT NULL
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_calendar_event_attendees_user_id", table_name="calendar_event_attendees")
    op.drop_index("ix_calendar_event_attendees_event_id", table_name="calendar_event_attendees")
    op.drop_table("calendar_event_attendees")
