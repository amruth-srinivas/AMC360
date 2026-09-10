"""Minutes of meeting on calendar events."""

import sqlalchemy as sa
from alembic import op

revision = "20260910_0027"
down_revision = "20260910_0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "calendar_events",
        sa.Column(
            "minutes",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'{}'::json"),
        ),
    )


def downgrade() -> None:
    op.drop_column("calendar_events", "minutes")
