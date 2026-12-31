"""Add company holidays for the shared calendar."""

import sqlalchemy as sa
from alembic import op

revision = "20261231_0032"
down_revision = "20261231_0031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "holidays",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("day", name="uq_holidays_day"),
    )
    op.create_index("ix_holidays_day", "holidays", ["day"])


def downgrade() -> None:
    op.drop_index("ix_holidays_day", table_name="holidays")
    op.drop_table("holidays")
