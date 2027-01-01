from __future__ import annotations

from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.db import get_db
from app.models.entities import (
    ChatAttachment,
    ChatConversation,
    ChatConversationMemberPref,
    ChatGroup,
    ChatGroupAttachment,
    ChatGroupMember,
    ChatGroupMessage,
    ChatGroupReaction,
    ChatMessage,
    ChatMessageRead as ChatMessageReadRow,
    ChatReaction,
    ChatRequest,
    ChatRequestStatus,
    RoleEnum,
    User,
)
from app.schemas.chat import (
    ChatActivityItem,
    ChatAttachmentRead,
    ChatConversationPrefs,
    ChatConversationRead,
    ChatForwardBody,
    ChatGroupCreate,
    ChatGroupRead,
    ChatMessageEdit,
    ChatMessageLocation,
    ChatMessagePreview,
    ChatMessageRead,
    ChatNotificationCount,
    ChatPerson,
    ChatProfile,
    ChatReactionGroup,
    ChatReactionToggle,
    ChatRequestAction,
    ChatRequestCreate,
    ChatRequestRead,
    ChatUserSearchItem,
)
from app.services.storage import delete_object, get_object_bytes, upload_chat_file

router = APIRouter(prefix="/chat", tags=["chat"])


def _deny_intern_delete(user: User) -> None:
    if user.role == RoleEnum.INTERN:
        raise HTTPException(status_code=403, detail="Interns cannot delete or clear chats or messages")

MAX_FILE_BYTES = 20 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/svg+xml"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


def _person(user: User) -> ChatPerson:
    return ChatPerson(
        id=user.id,
        name=user.name,
        employee_id=user.employee_id,
        designation=user.designation,
        email=user.email,
        has_avatar=bool(user.avatar_object_key),
    )


def _is_image(mime: str | None, filename: str) -> bool:
    if mime and mime.lower() in IMAGE_TYPES:
        return True
    lower = filename.lower()
    return lower.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"))


def _preview_text(body: str | None, deleted: bool, attachments: list) -> str | None:
    if deleted:
        return "This message has been deleted"
    if body and body.strip():
        return body.strip()
    if attachments:
        name = attachments[0].filename
        return name
    return None


def _disposition(filename: str) -> str:
    safe = filename.replace('"', "")
    return f"attachment; filename=\"{safe}\"; filename*=UTF-8''{quote(filename)}"


async def _users_by_id(db: AsyncSession, ids: set[int]) -> dict[int, User]:
    if not ids:
        return {}
    result = await db.execute(select(User).where(User.id.in_(ids)))
    return {user.id: user for user in result.scalars().all()}


async def _conversation_for(db: AsyncSession, conversation_id: int, user_id: int) -> ChatConversation:
    conversation = await db.get(ChatConversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if user_id not in (conversation.participant_low_id, conversation.participant_high_id):
        raise HTTPException(status_code=403, detail="You are not in this conversation")
    return conversation


async def _group_for(db: AsyncSession, group_id: int, user_id: int) -> ChatGroup:
    group = await db.get(ChatGroup, group_id)
    if group is None:
        raise HTTPException(status_code=404, detail="Group not found")
    member = await db.execute(
        select(ChatGroupMember.id).where(ChatGroupMember.group_id == group_id, ChatGroupMember.user_id == user_id)
    )
    if member.scalar_one_or_none() is None:
        raise HTTPException(status_code=403, detail="You are not in this group")
    return group


async def _approved_friendship(db: AsyncSession, a: int, b: int) -> ChatRequest | None:
    result = await db.execute(
        select(ChatRequest).where(
            ChatRequest.status == ChatRequestStatus.APPROVED,
            or_(
                and_(ChatRequest.requester_id == a, ChatRequest.recipient_id == b),
                and_(ChatRequest.requester_id == b, ChatRequest.recipient_id == a),
            ),
        )
    )
    return result.scalars().first()


async def _ensure_friend_conversation(db: AsyncSession, current_user: User, other_id: int) -> ChatConversation:
    conversation = await _find_conversation(db, current_user.id, other_id)
    if conversation:
        return conversation
    friendship = await _approved_friendship(db, current_user.id, other_id)
    if friendship is None:
        raise HTTPException(status_code=403, detail="You can open a chat after the request is approved")
    low, high = _pair(current_user.id, other_id)
    conversation = ChatConversation(
        participant_low_id=low,
        participant_high_id=high,
        approved_by=friendship.recipient_id,
        approved_at=friendship.responded_at or _now(),
    )
    db.add(conversation)
    await db.commit()
    await db.refresh(conversation)
    return conversation


async def _find_conversation(db: AsyncSession, a: int, b: int) -> ChatConversation | None:
    low, high = _pair(a, b)
    result = await db.execute(
        select(ChatConversation).where(
            ChatConversation.participant_low_id == low,
            ChatConversation.participant_high_id == high,
        )
    )
    return result.scalar_one_or_none()


async def _read_uploads(files: list[UploadFile] | None) -> list[tuple[str, bytes, str | None]]:
    stored: list[tuple[str, bytes, str | None]] = []
    for item in files or []:
        if not item.filename:
            continue
        data = await item.read()
        if not data:
            continue
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(status_code=400, detail=f"{item.filename} is larger than 20 MB")
        stored.append((item.filename[:255], data, item.content_type))
    return stored


async def _direct_attachments(db: AsyncSession, message_ids: list[int]) -> dict[int, list[ChatAttachment]]:
    grouped: dict[int, list[ChatAttachment]] = {mid: [] for mid in message_ids}
    if not message_ids:
        return grouped
    result = await db.execute(select(ChatAttachment).where(ChatAttachment.message_id.in_(message_ids)))
    for row in result.scalars().all():
        grouped.setdefault(row.message_id, []).append(row)
    return grouped


async def _group_attachments(db: AsyncSession, message_ids: list[int]) -> dict[int, list[ChatGroupAttachment]]:
    grouped: dict[int, list[ChatGroupAttachment]] = {mid: [] for mid in message_ids}
    if not message_ids:
        return grouped
    result = await db.execute(select(ChatGroupAttachment).where(ChatGroupAttachment.message_id.in_(message_ids)))
    for row in result.scalars().all():
        grouped.setdefault(row.message_id, []).append(row)
    return grouped


def _group_reactions(
    rows: list,
    users: dict[int, User],
    current_user_id: int,
) -> dict[int, list[ChatReactionGroup]]:
    buckets: dict[int, dict[str, list]] = {}
    for row in rows:
        buckets.setdefault(row.message_id, {}).setdefault(row.emoji, []).append(row)
    grouped: dict[int, list[ChatReactionGroup]] = {}
    for message_id, emojis in buckets.items():
        grouped[message_id] = [
            ChatReactionGroup(
                emoji=emoji,
                count=len(items),
                reacted_by_me=any(item.user_id == current_user_id for item in items),
                reacted_by_names=[users[item.user_id].name for item in items if item.user_id in users],
            )
            for emoji, items in emojis.items()
        ]
    return grouped


async def _direct_message_payloads(
    db: AsyncSession,
    messages: list[ChatMessage],
    current_user_id: int,
    other_user_id: int,
) -> list[ChatMessageRead]:
    ids = [message.id for message in messages]
    related_ids = {
        mid
        for message in messages
        for mid in (message.reply_to_message_id, message.forwarded_from_message_id)
        if mid
    }
    related: dict[int, ChatMessage] = {}
    if related_ids:
        result = await db.execute(select(ChatMessage).where(ChatMessage.id.in_(related_ids)))
        related = {row.id: row for row in result.scalars().all()}
    user_ids = {message.sender_id for message in messages} | {row.sender_id for row in related.values()}
    users = await _users_by_id(db, user_ids)
    attachments = await _direct_attachments(db, ids)
    reaction_rows = []
    if ids:
        reaction_rows = list(
            (await db.execute(select(ChatReaction).where(ChatReaction.message_id.in_(ids)))).scalars().all()
        )
        users.update(await _users_by_id(db, {row.user_id for row in reaction_rows}))
    reactions = _group_reactions(reaction_rows, users, current_user_id)
    reads: set[int] = set()
    if ids:
        read_rows = await db.execute(
            select(ChatMessageReadRow.message_id).where(
                ChatMessageReadRow.message_id.in_(ids),
                ChatMessageReadRow.user_id == other_user_id,
            )
        )
        reads = set(read_rows.scalars().all())

    payloads: list[ChatMessageRead] = []
    for message in messages:
        sender = users.get(message.sender_id)
        deleted = message.deleted_at is not None
        files = [] if deleted else attachments.get(message.id, [])
        reply = related.get(message.reply_to_message_id) if message.reply_to_message_id else None
        forwarded = related.get(message.forwarded_from_message_id) if message.forwarded_from_message_id else None
        payloads.append(
            ChatMessageRead(
                id=message.id,
                conversation_id=message.conversation_id,
                sender_id=message.sender_id,
                sender_name=sender.name if sender else "Unknown",
                sender_has_avatar=bool(sender and sender.avatar_object_key),
                body=None if deleted else message.body,
                reply_to=_preview(reply, users) if reply else None,
                forwarded_from=_preview(forwarded, users) if forwarded else None,
                attachments=[
                    ChatAttachmentRead(
                        id=item.id,
                        filename=item.filename,
                        file_size_bytes=item.file_size_bytes,
                        mime_type=item.mime_type,
                        is_image=_is_image(item.mime_type, item.filename),
                    )
                    for item in files
                ],
                reactions=[] if deleted else reactions.get(message.id, []),
                is_read_by_other=message.sender_id == current_user_id and message.id in reads,
                created_at=message.created_at,
                edited_at=message.edited_at,
                deleted_at=message.deleted_at,
            )
        )
    return payloads


async def _group_message_payloads(
    db: AsyncSession,
    messages: list[ChatGroupMessage],
    current_user_id: int,
) -> list[ChatMessageRead]:
    ids = [message.id for message in messages]
    related_ids = {
        mid
        for message in messages
        for mid in (message.reply_to_message_id, message.forwarded_from_message_id)
        if mid
    }
    related: dict[int, ChatGroupMessage] = {}
    if related_ids:
        result = await db.execute(select(ChatGroupMessage).where(ChatGroupMessage.id.in_(related_ids)))
        related = {row.id: row for row in result.scalars().all()}
    user_ids = {message.sender_id for message in messages} | {row.sender_id for row in related.values()}
    users = await _users_by_id(db, user_ids)
    attachments = await _group_attachments(db, ids)
    reaction_rows = []
    if ids:
        reaction_rows = list(
            (await db.execute(select(ChatGroupReaction).where(ChatGroupReaction.message_id.in_(ids)))).scalars().all()
        )
        users.update(await _users_by_id(db, {row.user_id for row in reaction_rows}))
    reactions = _group_reactions(reaction_rows, users, current_user_id)

    payloads: list[ChatMessageRead] = []
    for message in messages:
        sender = users.get(message.sender_id)
        deleted = message.deleted_at is not None
        files = [] if deleted else attachments.get(message.id, [])
        reply = related.get(message.reply_to_message_id) if message.reply_to_message_id else None
        forwarded = related.get(message.forwarded_from_message_id) if message.forwarded_from_message_id else None
        payloads.append(
            ChatMessageRead(
                id=message.id,
                group_id=message.group_id,
                sender_id=message.sender_id,
                sender_name=sender.name if sender else "Unknown",
                sender_has_avatar=bool(sender and sender.avatar_object_key),
                body=None if deleted else message.body,
                reply_to=_preview(reply, users) if reply else None,
                forwarded_from=_preview(forwarded, users) if forwarded else None,
                attachments=[
                    ChatAttachmentRead(
                        id=item.id,
                        filename=item.filename,
                        file_size_bytes=item.file_size_bytes,
                        mime_type=item.mime_type,
                        is_image=_is_image(item.mime_type, item.filename),
                    )
                    for item in files
                ],
                reactions=[] if deleted else reactions.get(message.id, []),
                is_read_by_other=False,
                created_at=message.created_at,
                edited_at=message.edited_at,
                deleted_at=message.deleted_at,
            )
        )
    return payloads


def _preview(message: ChatMessage | ChatGroupMessage, users: dict[int, User]) -> ChatMessagePreview:
    sender = users.get(message.sender_id)
    deleted = message.deleted_at is not None
    return ChatMessagePreview(
        id=message.id,
        sender_name=sender.name if sender else "Unknown",
        body=None if deleted else message.body,
        deleted=deleted,
    )


async def _save_direct_files(db: AsyncSession, message: ChatMessage, files: list[tuple[str, bytes, str | None]]) -> None:
    for filename, data, mime in files:
        key = upload_chat_file(folder=str(message.id), filename=filename, data=data, content_type=mime)
        db.add(
            ChatAttachment(
                message_id=message.id,
                filename=filename,
                file_path=key,
                file_size_bytes=len(data),
                mime_type=mime,
            )
        )


async def _save_group_files(
    db: AsyncSession, message: ChatGroupMessage, files: list[tuple[str, bytes, str | None]]
) -> None:
    for filename, data, mime in files:
        key = upload_chat_file(folder=f"group_{message.id}", filename=filename, data=data, content_type=mime)
        db.add(
            ChatGroupAttachment(
                message_id=message.id,
                filename=filename,
                file_path=key,
                file_size_bytes=len(data),
                mime_type=mime,
            )
        )


async def _delete_unreferenced(db: AsyncSession, paths: list[str], group: bool) -> None:
    model = ChatGroupAttachment if group else ChatAttachment
    for path in set(paths):
        remaining = await db.execute(select(func.count()).select_from(model).where(model.file_path == path))
        if remaining.scalar_one() == 0:
            delete_object(path)


async def _wipe_direct_messages(db: AsyncSession, conversation_id: int) -> None:
    messages = list(
        (await db.execute(select(ChatMessage).where(ChatMessage.conversation_id == conversation_id))).scalars().all()
    )
    ids = [message.id for message in messages]
    paths: list[str] = []
    if ids:
        attachments = list(
            (await db.execute(select(ChatAttachment).where(ChatAttachment.message_id.in_(ids)))).scalars().all()
        )
        paths = [item.file_path for item in attachments]
        await db.execute(ChatReaction.__table__.delete().where(ChatReaction.message_id.in_(ids)))
        await db.execute(ChatMessageReadRow.__table__.delete().where(ChatMessageReadRow.message_id.in_(ids)))
        await db.execute(ChatAttachment.__table__.delete().where(ChatAttachment.message_id.in_(ids)))
        for message in messages:
            message.reply_to_message_id = None
            message.forwarded_from_message_id = None
        await db.flush()
        await db.execute(ChatMessage.__table__.delete().where(ChatMessage.conversation_id == conversation_id))
    await db.flush()
    await _delete_unreferenced(db, paths, group=False)


async def _eligible_member_ids(db: AsyncSession, user_id: int) -> set[int]:
    ids: set[int] = set()
    conversations = await db.execute(
        select(ChatConversation).where(
            or_(ChatConversation.participant_low_id == user_id, ChatConversation.participant_high_id == user_id)
        )
    )
    for conversation in conversations.scalars().all():
        other = (
            conversation.participant_high_id
            if conversation.participant_low_id == user_id
            else conversation.participant_low_id
        )
        ids.add(other)
    group_ids = list(
        (
            await db.execute(select(ChatGroupMember.group_id).where(ChatGroupMember.user_id == user_id))
        ).scalars().all()
    )
    if group_ids:
        members = await db.execute(select(ChatGroupMember.user_id).where(ChatGroupMember.group_id.in_(group_ids)))
        ids.update(members.scalars().all())
    ids.discard(user_id)
    return ids


@router.get("/users/search", response_model=list[ChatUserSearchItem])
async def search_users(
    query: str = Query("", max_length=100),
    limit: int = Query(20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatUserSearchItem]:
    stmt = select(User).where(User.is_active.is_(True), User.id != current_user.id)
    term = query.strip()
    if term:
        like = f"%{term}%"
        stmt = stmt.where(or_(User.name.ilike(like), User.employee_id.ilike(like)))
    stmt = stmt.order_by(User.name).limit(limit)
    users = list((await db.execute(stmt)).scalars().all())
    items: list[ChatUserSearchItem] = []
    for user in users:
        conversation = await _find_conversation(db, current_user.id, user.id)
        outgoing = (
            await db.execute(
                select(ChatRequest).where(
                    ChatRequest.requester_id == current_user.id, ChatRequest.recipient_id == user.id
                )
            )
        ).scalar_one_or_none()
        incoming = (
            await db.execute(
                select(ChatRequest).where(
                    ChatRequest.requester_id == user.id, ChatRequest.recipient_id == current_user.id
                )
            )
        ).scalar_one_or_none()
        action = "request"
        request = None
        direction = None
        friendship = None
        if not conversation:
            friendship = await _approved_friendship(db, current_user.id, user.id)
        if conversation or friendship:
            action = "open"
        elif incoming and incoming.status == ChatRequestStatus.PENDING:
            action = "approve"
            request = incoming
            direction = "incoming"
        elif outgoing and outgoing.status == ChatRequestStatus.PENDING:
            action = "pending"
            request = outgoing
            direction = "outgoing"
        elif outgoing:
            request = outgoing
            direction = "outgoing"
        elif incoming:
            request = incoming
            direction = "incoming"
        items.append(
            ChatUserSearchItem(
                id=user.id,
                name=user.name,
                employee_id=user.employee_id,
                designation=user.designation,
                email=user.email,
                has_avatar=bool(user.avatar_object_key),
                conversation_id=conversation.id if conversation else None,
                request_id=request.id if request else None,
                request_status=request.status.value if request else None,
                request_direction=direction,
                action=action,
            )
        )
    return items


@router.post("/requests", response_model=ChatRequestRead)
async def create_request(
    payload: ChatRequestCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatRequestRead:
    if payload.recipient_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot chat with yourself")
    recipient = await db.get(User, payload.recipient_id)
    if recipient is None or not recipient.is_active:
        raise HTTPException(status_code=404, detail="User not found")
    if await _find_conversation(db, current_user.id, recipient.id) or await _approved_friendship(
        db, current_user.id, recipient.id
    ):
        raise HTTPException(status_code=400, detail="You are already friends with this person")
    reverse = (
        await db.execute(
            select(ChatRequest).where(
                ChatRequest.requester_id == recipient.id,
                ChatRequest.recipient_id == current_user.id,
                ChatRequest.status == ChatRequestStatus.PENDING,
            )
        )
    ).scalar_one_or_none()
    if reverse:
        raise HTTPException(status_code=400, detail="This person already sent you a request")
    existing = (
        await db.execute(
            select(ChatRequest).where(
                ChatRequest.requester_id == current_user.id, ChatRequest.recipient_id == recipient.id
            )
        )
    ).scalar_one_or_none()
    if existing:
        if existing.status == ChatRequestStatus.PENDING:
            request = existing
        elif existing.status in (ChatRequestStatus.REJECTED, ChatRequestStatus.CANCELLED):
            existing.status = ChatRequestStatus.PENDING
            existing.responded_at = None
            existing.created_at = _now()
            request = existing
        else:
            raise HTTPException(status_code=400, detail="You are already friends with this person")
    else:
        request = ChatRequest(
            requester_id=current_user.id,
            recipient_id=recipient.id,
            status=ChatRequestStatus.PENDING,
        )
        db.add(request)
    await db.commit()
    await db.refresh(request)
    return ChatRequestRead(
        id=request.id,
        requester=_person(current_user),
        recipient=_person(recipient),
        status=request.status.value,
        created_at=request.created_at,
        responded_at=request.responded_at,
        direction="outgoing",
    )


@router.get("/requests", response_model=list[ChatRequestRead])
async def list_requests(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatRequestRead]:
    rows = list(
        (
            await db.execute(
                select(ChatRequest)
                .where(or_(ChatRequest.requester_id == current_user.id, ChatRequest.recipient_id == current_user.id))
                .order_by(ChatRequest.created_at.desc())
            )
        ).scalars().all()
    )
    users = await _users_by_id(db, {row.requester_id for row in rows} | {row.recipient_id for row in rows})
    items: list[ChatRequestRead] = []
    for row in rows:
        requester = users.get(row.requester_id)
        recipient = users.get(row.recipient_id)
        if not requester or not recipient:
            continue
        items.append(
            ChatRequestRead(
                id=row.id,
                requester=_person(requester),
                recipient=_person(recipient),
                status=row.status.value,
                created_at=row.created_at,
                responded_at=row.responded_at,
                direction="outgoing" if row.requester_id == current_user.id else "incoming",
            )
        )
    return items


@router.patch("/requests/{request_id}", response_model=ChatRequestRead)
async def act_on_request(
    request_id: int,
    payload: ChatRequestAction,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatRequestRead:
    request = await db.get(ChatRequest, request_id)
    if request is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if request.status != ChatRequestStatus.PENDING:
        raise HTTPException(status_code=400, detail="This request is no longer pending")
    if payload.action == "approve":
        if request.recipient_id != current_user.id:
            raise HTTPException(status_code=403, detail="Only the recipient can approve")
        request.status = ChatRequestStatus.APPROVED
        request.responded_at = _now()
        if not await _find_conversation(db, request.requester_id, request.recipient_id):
            low, high = _pair(request.requester_id, request.recipient_id)
            db.add(
                ChatConversation(
                    participant_low_id=low,
                    participant_high_id=high,
                    approved_by=current_user.id,
                    approved_at=_now(),
                )
            )
    elif payload.action == "reject":
        if request.recipient_id != current_user.id:
            raise HTTPException(status_code=403, detail="Only the recipient can reject")
        request.status = ChatRequestStatus.REJECTED
        request.responded_at = _now()
    else:
        if request.requester_id != current_user.id:
            raise HTTPException(status_code=403, detail="Only the requester can cancel")
        request.status = ChatRequestStatus.CANCELLED
        request.responded_at = _now()
    await db.commit()
    await db.refresh(request)
    users = await _users_by_id(db, {request.requester_id, request.recipient_id})
    return ChatRequestRead(
        id=request.id,
        requester=_person(users[request.requester_id]),
        recipient=_person(users[request.recipient_id]),
        status=request.status.value,
        created_at=request.created_at,
        responded_at=request.responded_at,
        direction="outgoing" if request.requester_id == current_user.id else "incoming",
    )


@router.get("/conversations", response_model=list[ChatConversationRead])
async def list_conversations(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatConversationRead]:
    conversations = list(
        (
            await db.execute(
                select(ChatConversation).where(
                    or_(
                        ChatConversation.participant_low_id == current_user.id,
                        ChatConversation.participant_high_id == current_user.id,
                    )
                )
            )
        ).scalars().all()
    )
    items: list[ChatConversationRead] = []
    for conversation in conversations:
        other_id = (
            conversation.participant_high_id
            if conversation.participant_low_id == current_user.id
            else conversation.participant_low_id
        )
        other = await db.get(User, other_id)
        if other is None:
            continue
        pref = await db.get(ChatConversationMemberPref, (conversation.id, current_user.id))
        last = (
            await db.execute(
                select(ChatMessage)
                .where(ChatMessage.conversation_id == conversation.id)
                .order_by(ChatMessage.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        attachments = []
        if last and last.deleted_at is None:
            attachments = list(
                (await db.execute(select(ChatAttachment).where(ChatAttachment.message_id == last.id))).scalars().all()
            )
        unread = (
            await db.execute(
                select(func.count())
                .select_from(ChatMessage)
                .where(
                    ChatMessage.conversation_id == conversation.id,
                    ChatMessage.sender_id != current_user.id,
                    ChatMessage.deleted_at.is_(None),
                    ~ChatMessage.id.in_(
                        select(ChatMessageReadRow.message_id).where(ChatMessageReadRow.user_id == current_user.id)
                    ),
                )
            )
        ).scalar_one()
        items.append(
            ChatConversationRead(
                id=conversation.id,
                other_user=_person(other),
                last_message=_preview_text(last.body if last else None, bool(last and last.deleted_at), attachments),
                last_message_at=conversation.last_message_at or (last.created_at if last else conversation.created_at),
                unread_count=int(unread or 0),
                is_pinned=bool(pref and pref.is_pinned),
                is_muted=bool(pref and pref.is_muted),
            )
        )
    items.sort(key=lambda item: (not item.is_pinned, -(item.last_message_at.timestamp() if item.last_message_at else 0)))
    return items


@router.get("/friends", response_model=list[ChatPerson])
async def list_friends(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatPerson]:
    rows = list(
        (
            await db.execute(
                select(ChatRequest).where(
                    ChatRequest.status == ChatRequestStatus.APPROVED,
                    or_(ChatRequest.requester_id == current_user.id, ChatRequest.recipient_id == current_user.id),
                )
            )
        ).scalars().all()
    )
    ids = {
        row.recipient_id if row.requester_id == current_user.id else row.requester_id
        for row in rows
    }
    users = await _users_by_id(db, ids)
    people = [_person(user) for user in users.values() if user.is_active]
    people.sort(key=lambda item: item.name.lower())
    return people


@router.post("/friends/{user_id}/open", response_model=ChatConversationRead)
async def open_friend_chat(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatConversationRead:
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot chat with yourself")
    other = await db.get(User, user_id)
    if other is None or not other.is_active:
        raise HTTPException(status_code=404, detail="User not found")
    conversation = await _ensure_friend_conversation(db, current_user, user_id)
    items = await list_conversations(current_user, db)
    for item in items:
        if item.id == conversation.id:
            return item
    raise HTTPException(status_code=500, detail="Chat was opened but could not be loaded")


@router.get("/users/{user_id}", response_model=ChatProfile)
async def chat_user_profile(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatProfile:
    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found")
    conversation = await _find_conversation(db, current_user.id, user.id)
    friendship = await _approved_friendship(db, current_user.id, user.id)
    return ChatProfile(
        id=user.id,
        name=user.name,
        employee_id=user.employee_id,
        designation=user.designation,
        email=user.email,
        has_avatar=bool(user.avatar_object_key),
        phone=user.phone,
        birthday=user.birthday.isoformat() if user.birthday else None,
        bio=user.bio,
        status_presence=user.status_presence.value if user.status_presence else None,
        status_message=user.status_message,
        linkedin_url=user.linkedin_url,
        github_url=user.github_url,
        website_url=user.website_url,
        is_friend=bool(conversation or friendship or user.id == current_user.id),
        conversation_id=conversation.id if conversation else None,
    )


@router.get("/conversations/{conversation_id}/messages", response_model=list[ChatMessageRead])
async def list_direct_messages(
    conversation_id: int,
    before: datetime | None = None,
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatMessageRead]:
    conversation = await _conversation_for(db, conversation_id, current_user.id)
    stmt = select(ChatMessage).where(ChatMessage.conversation_id == conversation.id)
    if before:
        stmt = stmt.where(ChatMessage.created_at < before)
    stmt = stmt.order_by(ChatMessage.created_at.desc()).limit(limit)
    messages = list((await db.execute(stmt)).scalars().all())
    messages.reverse()
    other_id = (
        conversation.participant_high_id
        if conversation.participant_low_id == current_user.id
        else conversation.participant_low_id
    )
    return await _direct_message_payloads(db, messages, current_user.id, other_id)


@router.post("/conversations/{conversation_id}/messages", response_model=ChatMessageRead)
async def send_direct_message(
    conversation_id: int,
    body: str | None = Form(None),
    reply_to_message_id: int | None = Form(None),
    forwarded_from_message_id: int | None = Form(None),
    attachments: list[UploadFile] | None = File(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    conversation = await _conversation_for(db, conversation_id, current_user.id)
    files = await _read_uploads(attachments)
    text = (body or "").strip() or None
    if not text and not files and not reply_to_message_id and not forwarded_from_message_id:
        raise HTTPException(status_code=400, detail="A message needs text, a file, or a reply")
    if reply_to_message_id:
        reply = await db.get(ChatMessage, reply_to_message_id)
        if reply is None or reply.conversation_id != conversation.id:
            raise HTTPException(status_code=400, detail="Reply target is not in this chat")
    message = ChatMessage(
        conversation_id=conversation.id,
        sender_id=current_user.id,
        body=text,
        reply_to_message_id=reply_to_message_id,
        forwarded_from_message_id=forwarded_from_message_id,
    )
    db.add(message)
    await db.flush()
    await _save_direct_files(db, message, files)
    conversation.last_message_at = _now()
    await db.commit()
    await db.refresh(message)
    other_id = (
        conversation.participant_high_id
        if conversation.participant_low_id == current_user.id
        else conversation.participant_low_id
    )
    return (await _direct_message_payloads(db, [message], current_user.id, other_id))[0]


@router.post("/conversations/{conversation_id}/read")
async def mark_conversation_read(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    conversation = await _conversation_for(db, conversation_id, current_user.id)
    messages = list(
        (
            await db.execute(
                select(ChatMessage).where(
                    ChatMessage.conversation_id == conversation.id,
                    ChatMessage.sender_id != current_user.id,
                )
            )
        ).scalars().all()
    )
    existing = set()
    if messages:
        existing = set(
            (
                await db.execute(
                    select(ChatMessageReadRow.message_id).where(
                        ChatMessageReadRow.user_id == current_user.id,
                        ChatMessageReadRow.message_id.in_([message.id for message in messages]),
                    )
                )
            ).scalars().all()
        )
    added = 0
    for message in messages:
        if message.id not in existing:
            db.add(ChatMessageReadRow(message_id=message.id, user_id=current_user.id, read_at=_now()))
            added += 1
    await db.commit()
    return {"marked": added}


@router.patch("/conversations/{conversation_id}/preferences", response_model=ChatConversationRead)
async def update_preferences(
    conversation_id: int,
    payload: ChatConversationPrefs,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatConversationRead:
    await _conversation_for(db, conversation_id, current_user.id)
    pref = await db.get(ChatConversationMemberPref, (conversation_id, current_user.id))
    if pref is None:
        pref = ChatConversationMemberPref(conversation_id=conversation_id, user_id=current_user.id)
        db.add(pref)
    if payload.is_pinned is not None:
        pref.is_pinned = payload.is_pinned
    if payload.is_muted is not None:
        pref.is_muted = payload.is_muted
    await db.commit()
    items = await list_conversations(current_user, db)
    for item in items:
        if item.id == conversation_id:
            return item
    raise HTTPException(status_code=404, detail="Conversation not found")


@router.delete("/conversations/{conversation_id}/messages")
async def clear_conversation(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _deny_intern_delete(current_user)
    conversation = await _conversation_for(db, conversation_id, current_user.id)
    await _wipe_direct_messages(db, conversation.id)
    conversation.last_message_at = None
    await db.commit()
    return {"status": "cleared"}


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _deny_intern_delete(current_user)
    conversation = await _conversation_for(db, conversation_id, current_user.id)
    await _wipe_direct_messages(db, conversation.id)
    await db.execute(
        ChatConversationMemberPref.__table__.delete().where(
            ChatConversationMemberPref.conversation_id == conversation.id
        )
    )
    await db.delete(conversation)
    await db.commit()
    return {"status": "deleted"}


@router.patch("/messages/{message_id}", response_model=ChatMessageRead)
async def edit_direct_message(
    message_id: int,
    payload: ChatMessageEdit,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    message = await db.get(ChatMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    conversation = await _conversation_for(db, message.conversation_id, current_user.id)
    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")
    if message.deleted_at:
        raise HTTPException(status_code=400, detail="Deleted messages cannot be edited")
    text = payload.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    message.body = text
    message.edited_at = _now()
    await db.commit()
    await db.refresh(message)
    other_id = (
        conversation.participant_high_id
        if conversation.participant_low_id == current_user.id
        else conversation.participant_low_id
    )
    return (await _direct_message_payloads(db, [message], current_user.id, other_id))[0]


@router.delete("/messages/{message_id}", response_model=ChatMessageRead)
async def delete_direct_message(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    _deny_intern_delete(current_user)
    message = await db.get(ChatMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    conversation = await _conversation_for(db, message.conversation_id, current_user.id)
    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own messages")
    message.deleted_at = _now()
    message.body = None
    await db.commit()
    await db.refresh(message)
    other_id = (
        conversation.participant_high_id
        if conversation.participant_low_id == current_user.id
        else conversation.participant_low_id
    )
    return (await _direct_message_payloads(db, [message], current_user.id, other_id))[0]


@router.post("/messages/{message_id}/reactions", response_model=ChatMessageRead)
async def react_direct_message(
    message_id: int,
    payload: ChatReactionToggle,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    message = await db.get(ChatMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    conversation = await _conversation_for(db, message.conversation_id, current_user.id)
    if message.deleted_at:
        raise HTTPException(status_code=400, detail="Cannot react to a deleted message")
    existing = (
        await db.execute(
            select(ChatReaction).where(
                ChatReaction.message_id == message.id,
                ChatReaction.user_id == current_user.id,
                ChatReaction.emoji == payload.emoji,
            )
        )
    ).scalar_one_or_none()
    if existing:
        await db.delete(existing)
    else:
        db.add(ChatReaction(message_id=message.id, user_id=current_user.id, emoji=payload.emoji))
    await db.commit()
    other_id = (
        conversation.participant_high_id
        if conversation.participant_low_id == current_user.id
        else conversation.participant_low_id
    )
    return (await _direct_message_payloads(db, [message], current_user.id, other_id))[0]


@router.post("/messages/{message_id}/forward", response_model=ChatMessageRead)
async def forward_direct_message(
    message_id: int,
    payload: ChatForwardBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    if not payload.target_conversation_id:
        raise HTTPException(status_code=400, detail="target_conversation_id is required")
    source = await db.get(ChatMessage, message_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Message not found")
    await _conversation_for(db, source.conversation_id, current_user.id)
    if source.deleted_at:
        raise HTTPException(status_code=400, detail="Cannot forward a deleted message")
    target = await _conversation_for(db, payload.target_conversation_id, current_user.id)
    copied = ChatMessage(
        conversation_id=target.id,
        sender_id=current_user.id,
        body=source.body,
        forwarded_from_message_id=source.id,
    )
    db.add(copied)
    await db.flush()
    attachments = list(
        (await db.execute(select(ChatAttachment).where(ChatAttachment.message_id == source.id))).scalars().all()
    )
    for item in attachments:
        db.add(
            ChatAttachment(
                message_id=copied.id,
                filename=item.filename,
                file_path=item.file_path,
                file_size_bytes=item.file_size_bytes,
                mime_type=item.mime_type,
            )
        )
    target.last_message_at = _now()
    await db.commit()
    await db.refresh(copied)
    other_id = (
        target.participant_high_id if target.participant_low_id == current_user.id else target.participant_low_id
    )
    return (await _direct_message_payloads(db, [copied], current_user.id, other_id))[0]


@router.get("/messages/{message_id}/location", response_model=ChatMessageLocation)
async def locate_message(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageLocation:
    direct = await db.get(ChatMessage, message_id)
    if direct:
        await _conversation_for(db, direct.conversation_id, current_user.id)
        return ChatMessageLocation(kind="direct", conversation_id=direct.conversation_id, message_id=direct.id)
    group_message = await db.get(ChatGroupMessage, message_id)
    if group_message:
        await _group_for(db, group_message.group_id, current_user.id)
        return ChatMessageLocation(kind="group", group_id=group_message.group_id, message_id=group_message.id)
    raise HTTPException(status_code=404, detail="Message not found")


@router.get("/attachments/{attachment_id}/file")
async def download_direct_attachment(
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    attachment = await db.get(ChatAttachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    message = await db.get(ChatMessage, attachment.message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await _conversation_for(db, message.conversation_id, current_user.id)
    data, stored_type = get_object_bytes(attachment.file_path)
    return Response(
        content=data,
        media_type=attachment.mime_type or stored_type or "application/octet-stream",
        headers={"Content-Disposition": _disposition(attachment.filename)},
    )


@router.get("/groups/eligible-members", response_model=list[ChatPerson])
async def eligible_group_members(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatPerson]:
    ids = await _eligible_member_ids(db, current_user.id)
    users = await _users_by_id(db, ids)
    people = [_person(user) for user in users.values() if user.is_active]
    people.sort(key=lambda item: item.name.lower())
    return people


@router.post("/groups", response_model=ChatGroupRead)
async def create_group(
    payload: ChatGroupCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatGroupRead:
    name = payload.name.strip()
    if len(name) < 2 or len(name) > 200:
        raise HTTPException(status_code=400, detail="Group name must be 2 to 200 characters")
    eligible = await _eligible_member_ids(db, current_user.id)
    member_ids = {current_user.id}
    for member_id in payload.member_ids:
        if member_id == current_user.id:
            continue
        if member_id not in eligible:
            raise HTTPException(status_code=400, detail="You can only add people you already chat with")
        user = await db.get(User, member_id)
        if user is None or not user.is_active:
            raise HTTPException(status_code=400, detail="Every member must be an active user")
        member_ids.add(member_id)
    if len(member_ids) < 2:
        raise HTTPException(status_code=400, detail="A group needs at least two active members")
    group = ChatGroup(name=name, created_by=current_user.id)
    db.add(group)
    await db.flush()
    for member_id in member_ids:
        db.add(ChatGroupMember(group_id=group.id, user_id=member_id))
    await db.commit()
    groups = await list_groups(current_user, db)
    for item in groups:
        if item.id == group.id:
            return item
    raise HTTPException(status_code=500, detail="Group was created but could not be loaded")


@router.get("/groups", response_model=list[ChatGroupRead])
async def list_groups(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatGroupRead]:
    group_ids = list(
        (await db.execute(select(ChatGroupMember.group_id).where(ChatGroupMember.user_id == current_user.id))).scalars().all()
    )
    if not group_ids:
        return []
    groups = list((await db.execute(select(ChatGroup).where(ChatGroup.id.in_(group_ids)))).scalars().all())
    items: list[ChatGroupRead] = []
    for group in groups:
        member_rows = list(
            (await db.execute(select(ChatGroupMember).where(ChatGroupMember.group_id == group.id))).scalars().all()
        )
        users = await _users_by_id(db, {row.user_id for row in member_rows})
        last = (
            await db.execute(
                select(ChatGroupMessage)
                .where(ChatGroupMessage.group_id == group.id)
                .order_by(ChatGroupMessage.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        attachments = []
        if last and last.deleted_at is None:
            attachments = list(
                (
                    await db.execute(select(ChatGroupAttachment).where(ChatGroupAttachment.message_id == last.id))
                ).scalars().all()
            )
        items.append(
            ChatGroupRead(
                id=group.id,
                name=group.name,
                created_by=group.created_by,
                member_count=len(member_rows),
                members=[_person(users[row.user_id]) for row in member_rows if row.user_id in users],
                last_message=_preview_text(last.body if last else None, bool(last and last.deleted_at), attachments),
                last_message_at=group.last_message_at or (last.created_at if last else group.created_at),
                unread_count=0,
            )
        )
    items.sort(key=lambda item: -(item.last_message_at.timestamp() if item.last_message_at else 0))
    return items


@router.get("/groups/{group_id}/messages", response_model=list[ChatMessageRead])
async def list_group_messages(
    group_id: int,
    before: datetime | None = None,
    limit: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatMessageRead]:
    group = await _group_for(db, group_id, current_user.id)
    stmt = select(ChatGroupMessage).where(ChatGroupMessage.group_id == group.id)
    if before:
        stmt = stmt.where(ChatGroupMessage.created_at < before)
    stmt = stmt.order_by(ChatGroupMessage.created_at.desc()).limit(limit)
    messages = list((await db.execute(stmt)).scalars().all())
    messages.reverse()
    return await _group_message_payloads(db, messages, current_user.id)


@router.post("/groups/{group_id}/messages", response_model=ChatMessageRead)
async def send_group_message(
    group_id: int,
    body: str | None = Form(None),
    reply_to_message_id: int | None = Form(None),
    forwarded_from_message_id: int | None = Form(None),
    attachments: list[UploadFile] | None = File(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    group = await _group_for(db, group_id, current_user.id)
    files = await _read_uploads(attachments)
    text = (body or "").strip() or None
    if not text and not files and not reply_to_message_id and not forwarded_from_message_id:
        raise HTTPException(status_code=400, detail="A message needs text, a file, or a reply")
    if reply_to_message_id:
        reply = await db.get(ChatGroupMessage, reply_to_message_id)
        if reply is None or reply.group_id != group.id:
            raise HTTPException(status_code=400, detail="Reply target is not in this group")
    message = ChatGroupMessage(
        group_id=group.id,
        sender_id=current_user.id,
        body=text,
        reply_to_message_id=reply_to_message_id,
        forwarded_from_message_id=forwarded_from_message_id,
    )
    db.add(message)
    await db.flush()
    await _save_group_files(db, message, files)
    group.last_message_at = _now()
    await db.commit()
    await db.refresh(message)
    return (await _group_message_payloads(db, [message], current_user.id))[0]


@router.patch("/groups/messages/{message_id}", response_model=ChatMessageRead)
async def edit_group_message(
    message_id: int,
    payload: ChatMessageEdit,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    message = await db.get(ChatGroupMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    await _group_for(db, message.group_id, current_user.id)
    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")
    if message.deleted_at:
        raise HTTPException(status_code=400, detail="Deleted messages cannot be edited")
    text = payload.body.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    message.body = text
    message.edited_at = _now()
    await db.commit()
    await db.refresh(message)
    return (await _group_message_payloads(db, [message], current_user.id))[0]


@router.delete("/groups/messages/{message_id}", response_model=ChatMessageRead)
async def delete_group_message(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    _deny_intern_delete(current_user)
    message = await db.get(ChatGroupMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    await _group_for(db, message.group_id, current_user.id)
    if message.sender_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own messages")
    message.deleted_at = _now()
    message.body = None
    await db.commit()
    await db.refresh(message)
    return (await _group_message_payloads(db, [message], current_user.id))[0]


@router.post("/groups/messages/{message_id}/reactions", response_model=ChatMessageRead)
async def react_group_message(
    message_id: int,
    payload: ChatReactionToggle,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    message = await db.get(ChatGroupMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    await _group_for(db, message.group_id, current_user.id)
    if message.deleted_at:
        raise HTTPException(status_code=400, detail="Cannot react to a deleted message")
    existing = (
        await db.execute(
            select(ChatGroupReaction).where(
                ChatGroupReaction.message_id == message.id,
                ChatGroupReaction.user_id == current_user.id,
                ChatGroupReaction.emoji == payload.emoji,
            )
        )
    ).scalar_one_or_none()
    if existing:
        await db.delete(existing)
    else:
        db.add(ChatGroupReaction(message_id=message.id, user_id=current_user.id, emoji=payload.emoji))
    await db.commit()
    return (await _group_message_payloads(db, [message], current_user.id))[0]


@router.post("/groups/messages/{message_id}/forward", response_model=ChatMessageRead)
async def forward_group_message(
    message_id: int,
    payload: ChatForwardBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatMessageRead:
    if not payload.target_group_id:
        raise HTTPException(status_code=400, detail="target_group_id is required")
    source = await db.get(ChatGroupMessage, message_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Message not found")
    await _group_for(db, source.group_id, current_user.id)
    if source.deleted_at:
        raise HTTPException(status_code=400, detail="Cannot forward a deleted message")
    target = await _group_for(db, payload.target_group_id, current_user.id)
    copied = ChatGroupMessage(
        group_id=target.id,
        sender_id=current_user.id,
        body=source.body,
        forwarded_from_message_id=source.id,
    )
    db.add(copied)
    await db.flush()
    attachments = list(
        (await db.execute(select(ChatGroupAttachment).where(ChatGroupAttachment.message_id == source.id))).scalars().all()
    )
    for item in attachments:
        db.add(
            ChatGroupAttachment(
                message_id=copied.id,
                filename=item.filename,
                file_path=item.file_path,
                file_size_bytes=item.file_size_bytes,
                mime_type=item.mime_type,
            )
        )
    target.last_message_at = _now()
    await db.commit()
    await db.refresh(copied)
    return (await _group_message_payloads(db, [copied], current_user.id))[0]


@router.get("/groups/attachments/{attachment_id}/download")
async def download_group_attachment(
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    attachment = await db.get(ChatGroupAttachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    message = await db.get(ChatGroupMessage, attachment.message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await _group_for(db, message.group_id, current_user.id)
    data, stored_type = get_object_bytes(attachment.file_path)
    return Response(
        content=data,
        media_type=attachment.mime_type or stored_type or "application/octet-stream",
        headers={"Content-Disposition": _disposition(attachment.filename)},
    )


def _parse_since(since: str | None) -> datetime | None:
    if not since:
        return None
    try:
        value = datetime.fromisoformat(since.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="since must be an ISO timestamp") from exc
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value


@router.get("/notifications/count", response_model=ChatNotificationCount)
async def notification_count(
    since: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ChatNotificationCount:
    since_at = _parse_since(since)
    conversation_ids = list(
        (
            await db.execute(
                select(ChatConversation.id).where(
                    or_(
                        ChatConversation.participant_low_id == current_user.id,
                        ChatConversation.participant_high_id == current_user.id,
                    )
                )
            )
        ).scalars().all()
    )
    unread = 0
    if conversation_ids:
        unread = int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(ChatMessage)
                    .where(
                        ChatMessage.conversation_id.in_(conversation_ids),
                        ChatMessage.sender_id != current_user.id,
                        ChatMessage.deleted_at.is_(None),
                        ~ChatMessage.id.in_(
                            select(ChatMessageReadRow.message_id).where(ChatMessageReadRow.user_id == current_user.id)
                        ),
                    )
                )
            ).scalar_one()
            or 0
        )
    reactions = 0
    group_messages = 0
    if since_at:
        own_ids = []
        if conversation_ids:
            own_ids = list(
                (
                    await db.execute(
                        select(ChatMessage.id).where(
                            ChatMessage.conversation_id.in_(conversation_ids),
                            ChatMessage.sender_id == current_user.id,
                        )
                    )
                ).scalars().all()
            )
        if own_ids:
            reactions = int(
                (
                    await db.execute(
                        select(func.count())
                        .select_from(ChatReaction)
                        .where(
                            ChatReaction.message_id.in_(own_ids),
                            ChatReaction.user_id != current_user.id,
                            ChatReaction.created_at >= since_at,
                        )
                    )
                ).scalar_one()
                or 0
            )
        group_ids = list(
            (
                await db.execute(select(ChatGroupMember.group_id).where(ChatGroupMember.user_id == current_user.id))
            ).scalars().all()
        )
        if group_ids:
            group_messages = int(
                (
                    await db.execute(
                        select(func.count())
                        .select_from(ChatGroupMessage)
                        .where(
                            ChatGroupMessage.group_id.in_(group_ids),
                            ChatGroupMessage.sender_id != current_user.id,
                            ChatGroupMessage.deleted_at.is_(None),
                            ChatGroupMessage.created_at >= since_at,
                        )
                    )
                ).scalar_one()
                or 0
            )
            own_group_ids = list(
                (
                    await db.execute(
                        select(ChatGroupMessage.id).where(
                            ChatGroupMessage.group_id.in_(group_ids),
                            ChatGroupMessage.sender_id == current_user.id,
                        )
                    )
                ).scalars().all()
            )
            if own_group_ids:
                reactions += int(
                    (
                        await db.execute(
                            select(func.count())
                            .select_from(ChatGroupReaction)
                            .where(
                                ChatGroupReaction.message_id.in_(own_group_ids),
                                ChatGroupReaction.user_id != current_user.id,
                                ChatGroupReaction.created_at >= since_at,
                            )
                        )
                    ).scalar_one()
                    or 0
                )
    return ChatNotificationCount(count=unread + reactions + group_messages)


@router.get("/notifications/activity", response_model=list[ChatActivityItem])
async def notification_activity(
    since: str | None = None,
    limit: int = Query(30, ge=1, le=30),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ChatActivityItem]:
    since_at = _parse_since(since)
    items: list[ChatActivityItem] = []
    conversation_ids = list(
        (
            await db.execute(
                select(ChatConversation.id).where(
                    or_(
                        ChatConversation.participant_low_id == current_user.id,
                        ChatConversation.participant_high_id == current_user.id,
                    )
                )
            )
        ).scalars().all()
    )
    if conversation_ids:
        stmt = select(ChatMessage).where(
            ChatMessage.conversation_id.in_(conversation_ids),
            ChatMessage.sender_id != current_user.id,
            ChatMessage.deleted_at.is_(None),
        )
        if since_at:
            stmt = stmt.where(ChatMessage.created_at >= since_at)
        messages = list((await db.execute(stmt.order_by(ChatMessage.created_at.desc()).limit(limit))).scalars().all())
        users = await _users_by_id(db, {message.sender_id for message in messages})
        mention = f"@{current_user.name}"
        for message in messages:
            sender = users.get(message.sender_id)
            mentioned = bool(message.body and mention in message.body)
            items.append(
                ChatActivityItem(
                    kind="mention" if mentioned else "message",
                    title="Mentioned you" if mentioned else "New message",
                    body=f"{sender.name if sender else 'Someone'}: {message.body or 'Attachment'}",
                    created_at=message.created_at,
                    conversation_id=message.conversation_id,
                    message_id=message.id,
                )
            )
        own_ids = list(
            (
                await db.execute(
                    select(ChatMessage.id).where(
                        ChatMessage.conversation_id.in_(conversation_ids),
                        ChatMessage.sender_id == current_user.id,
                    )
                )
            ).scalars().all()
        )
        if own_ids:
            reaction_stmt = select(ChatReaction).where(
                ChatReaction.message_id.in_(own_ids), ChatReaction.user_id != current_user.id
            )
            if since_at:
                reaction_stmt = reaction_stmt.where(ChatReaction.created_at >= since_at)
            reactions = list(
                (await db.execute(reaction_stmt.order_by(ChatReaction.created_at.desc()).limit(limit))).scalars().all()
            )
            reactors = await _users_by_id(db, {row.user_id for row in reactions})
            messages_by_id = {
                row.id: row
                for row in (
                    await db.execute(select(ChatMessage).where(ChatMessage.id.in_({item.message_id for item in reactions})))
                ).scalars().all()
            } if reactions else {}
            for reaction in reactions:
                source = messages_by_id.get(reaction.message_id)
                reactor = reactors.get(reaction.user_id)
                items.append(
                    ChatActivityItem(
                        kind="reaction",
                        title="Reacted to your message",
                        body=f"{reactor.name if reactor else 'Someone'} {reaction.emoji}",
                        created_at=reaction.created_at,
                        conversation_id=source.conversation_id if source else None,
                        message_id=reaction.message_id,
                    )
                )
    group_ids = list(
        (await db.execute(select(ChatGroupMember.group_id).where(ChatGroupMember.user_id == current_user.id))).scalars().all()
    )
    if group_ids:
        stmt = select(ChatGroupMessage).where(
            ChatGroupMessage.group_id.in_(group_ids),
            ChatGroupMessage.sender_id != current_user.id,
            ChatGroupMessage.deleted_at.is_(None),
        )
        if since_at:
            stmt = stmt.where(ChatGroupMessage.created_at >= since_at)
        messages = list((await db.execute(stmt.order_by(ChatGroupMessage.created_at.desc()).limit(limit))).scalars().all())
        users = await _users_by_id(db, {message.sender_id for message in messages})
        mention = f"@{current_user.name}"
        for message in messages:
            sender = users.get(message.sender_id)
            mentioned = bool(message.body and mention in message.body)
            items.append(
                ChatActivityItem(
                    kind="mention" if mentioned else "group",
                    title="Mentioned you" if mentioned else "New message",
                    body=f"{sender.name if sender else 'Someone'}: {message.body or 'Attachment'}",
                    created_at=message.created_at,
                    group_id=message.group_id,
                    message_id=message.id,
                )
            )
    items.sort(key=lambda item: item.created_at, reverse=True)
    return items[:limit]
