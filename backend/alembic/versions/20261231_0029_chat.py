"""Add 1:1 and group chat tables."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "20261231_0029"
down_revision = "20261015_0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    request_status = postgresql.ENUM(
        "pending", "approved", "rejected", "cancelled", name="chatrequeststatus"
    )
    request_status.create(op.get_bind(), checkfirst=True)
    request_status = postgresql.ENUM(
        "pending", "approved", "rejected", "cancelled", name="chatrequeststatus", create_type=False
    )

    op.create_table(
        "chat_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("requester_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recipient_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("status", request_status, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("requester_id", "recipient_id", name="uq_chat_request_pair"),
    )
    op.create_index("ix_chat_requests_requester_id", "chat_requests", ["requester_id"])
    op.create_index("ix_chat_requests_recipient_id", "chat_requests", ["recipient_id"])

    op.create_table(
        "chat_conversations",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("participant_low_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("participant_high_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("approved_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("participant_low_id", "participant_high_id", name="uq_chat_conversation_pair"),
    )
    op.create_index("ix_chat_conversations_participant_low_id", "chat_conversations", ["participant_low_id"])
    op.create_index("ix_chat_conversations_participant_high_id", "chat_conversations", ["participant_high_id"])

    op.create_table(
        "chat_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("conversation_id", sa.Integer(), sa.ForeignKey("chat_conversations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("reply_to_message_id", sa.Integer(), sa.ForeignKey("chat_messages.id", ondelete="SET NULL"), nullable=True),
        sa.Column("forwarded_from_message_id", sa.Integer(), sa.ForeignKey("chat_messages.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_chat_messages_conversation_id", "chat_messages", ["conversation_id"])
    op.create_index("ix_chat_messages_sender_id", "chat_messages", ["sender_id"])

    op.create_table(
        "chat_attachments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("chat_messages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("file_path", sa.String(500), nullable=False),
        sa.Column("file_size_bytes", sa.Integer(), nullable=False),
        sa.Column("mime_type", sa.String(128), nullable=True),
    )
    op.create_index("ix_chat_attachments_message_id", "chat_attachments", ["message_id"])

    op.create_table(
        "chat_reactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("chat_messages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("emoji", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("message_id", "user_id", "emoji", name="uq_chat_reaction"),
    )
    op.create_index("ix_chat_reactions_message_id", "chat_reactions", ["message_id"])

    op.create_table(
        "chat_message_reads",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("chat_messages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("message_id", "user_id", name="uq_chat_message_read"),
    )
    op.create_index("ix_chat_message_reads_message_id", "chat_message_reads", ["message_id"])

    op.create_table(
        "chat_conversation_member_prefs",
        sa.Column("conversation_id", sa.Integer(), sa.ForeignKey("chat_conversations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_muted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )

    op.create_table(
        "chat_groups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )

    op.create_table(
        "chat_group_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("chat_groups.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("joined_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("group_id", "user_id", name="uq_chat_group_member"),
    )
    op.create_index("ix_chat_group_members_group_id", "chat_group_members", ["group_id"])
    op.create_index("ix_chat_group_members_user_id", "chat_group_members", ["user_id"])

    op.create_table(
        "chat_group_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("group_id", sa.Integer(), sa.ForeignKey("chat_groups.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("reply_to_message_id", sa.Integer(), sa.ForeignKey("chat_group_messages.id", ondelete="SET NULL"), nullable=True),
        sa.Column("forwarded_from_message_id", sa.Integer(), sa.ForeignKey("chat_group_messages.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_chat_group_messages_group_id", "chat_group_messages", ["group_id"])
    op.create_index("ix_chat_group_messages_sender_id", "chat_group_messages", ["sender_id"])

    op.create_table(
        "chat_group_attachments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("chat_group_messages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("file_path", sa.String(500), nullable=False),
        sa.Column("file_size_bytes", sa.Integer(), nullable=False),
        sa.Column("mime_type", sa.String(128), nullable=True),
    )
    op.create_index("ix_chat_group_attachments_message_id", "chat_group_attachments", ["message_id"])

    op.create_table(
        "chat_group_reactions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("message_id", sa.Integer(), sa.ForeignKey("chat_group_messages.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("emoji", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("message_id", "user_id", "emoji", name="uq_chat_group_reaction"),
    )
    op.create_index("ix_chat_group_reactions_message_id", "chat_group_reactions", ["message_id"])


def downgrade() -> None:
    op.drop_table("chat_group_reactions")
    op.drop_table("chat_group_attachments")
    op.drop_table("chat_group_messages")
    op.drop_table("chat_group_members")
    op.drop_table("chat_groups")
    op.drop_table("chat_conversation_member_prefs")
    op.drop_table("chat_message_reads")
    op.drop_table("chat_reactions")
    op.drop_table("chat_attachments")
    op.drop_table("chat_messages")
    op.drop_table("chat_conversations")
    op.drop_table("chat_requests")
    postgresql.ENUM(name="chatrequeststatus").drop(op.get_bind(), checkfirst=True)
