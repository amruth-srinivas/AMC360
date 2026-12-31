"""Add optional birthday on user accounts."""

import sqlalchemy as sa
from alembic import op

revision = "20261231_0031"
down_revision = "20261231_0030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("birthday", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "birthday")
