"""Backfill: active projects get project management (Issues module)."""

from alembic import op

revision = "20260807_0015"
down_revision = "20260807_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "UPDATE projects SET is_managed_project = true WHERE status = 'active' AND is_managed_project = false"
    )


def downgrade() -> None:
    pass
