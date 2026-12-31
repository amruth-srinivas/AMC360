from datetime import datetime

from pydantic import BaseModel, Field


class ChatUserSearchItem(BaseModel):
    id: int
    name: str
    employee_id: str | None = None
    designation: str | None = None
    email: str
    has_avatar: bool = False
    conversation_id: int | None = None
    request_id: int | None = None
    request_status: str | None = None
    request_direction: str | None = None
    action: str


class ChatRequestCreate(BaseModel):
    recipient_id: int


class ChatRequestAction(BaseModel):
    action: str = Field(pattern="^(approve|reject|cancel)$")


class ChatPerson(BaseModel):
    id: int
    name: str
    employee_id: str | None = None
    designation: str | None = None
    email: str
    has_avatar: bool = False


class ChatProfile(ChatPerson):
    phone: str | None = None
    birthday: str | None = None
    bio: str | None = None
    status_presence: str | None = None
    status_message: str | None = None
    linkedin_url: str | None = None
    github_url: str | None = None
    website_url: str | None = None
    is_friend: bool = False
    conversation_id: int | None = None


class ChatRequestRead(BaseModel):
    id: int
    requester: ChatPerson
    recipient: ChatPerson
    status: str
    created_at: datetime
    responded_at: datetime | None = None
    direction: str


class ChatAttachmentRead(BaseModel):
    id: int
    filename: str
    file_size_bytes: int
    mime_type: str | None = None
    is_image: bool = False


class ChatReactionGroup(BaseModel):
    emoji: str
    count: int
    reacted_by_me: bool
    reacted_by_names: list[str]


class ChatMessagePreview(BaseModel):
    id: int
    sender_name: str
    body: str | None = None
    deleted: bool = False


class ChatMessageRead(BaseModel):
    id: int
    conversation_id: int | None = None
    group_id: int | None = None
    sender_id: int
    sender_name: str
    sender_has_avatar: bool = False
    body: str | None = None
    reply_to: ChatMessagePreview | None = None
    forwarded_from: ChatMessagePreview | None = None
    attachments: list[ChatAttachmentRead] = []
    reactions: list[ChatReactionGroup] = []
    is_read_by_other: bool = False
    created_at: datetime
    edited_at: datetime | None = None
    deleted_at: datetime | None = None


class ChatConversationRead(BaseModel):
    id: int
    other_user: ChatPerson
    last_message: str | None = None
    last_message_at: datetime | None = None
    unread_count: int = 0
    is_pinned: bool = False
    is_muted: bool = False


class ChatConversationPrefs(BaseModel):
    is_pinned: bool | None = None
    is_muted: bool | None = None


class ChatMessageEdit(BaseModel):
    body: str


class ChatReactionToggle(BaseModel):
    emoji: str = Field(min_length=1, max_length=32)


class ChatForwardBody(BaseModel):
    target_conversation_id: int | None = None
    target_group_id: int | None = None


class ChatGroupCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    member_ids: list[int]


class ChatGroupRead(BaseModel):
    id: int
    name: str
    created_by: int
    member_count: int
    members: list[ChatPerson] = []
    last_message: str | None = None
    last_message_at: datetime | None = None
    unread_count: int = 0


class ChatNotificationCount(BaseModel):
    count: int


class ChatActivityItem(BaseModel):
    kind: str
    title: str
    body: str | None = None
    created_at: datetime
    conversation_id: int | None = None
    group_id: int | None = None
    message_id: int | None = None


class ChatMessageLocation(BaseModel):
    kind: str
    conversation_id: int | None = None
    group_id: int | None = None
    message_id: int
