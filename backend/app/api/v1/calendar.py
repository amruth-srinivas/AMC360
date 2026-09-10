from datetime import UTC, datetime
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.api.deps import assert_can_manage_project, assert_project_access, get_current_user
from app.core.db import get_db
from app.models.entities import (
    CalendarEvent,
    CalendarEventAttendee,
    CalendarEventStatus,
    CalendarEventTypeConfig,
    Project,
    RoleEnum,
    User,
)
from app.schemas.common import (
    CalendarEventAttendeeRead,
    CalendarEventCreate,
    CalendarEventRead,
    CalendarEventTypeConfigCreate,
    CalendarEventTypeConfigRead,
    CalendarEventTypeConfigUpdate,
    CalendarEventUpdate,
    EventMinutes,
    MessageResponse,
)
from app.services.crud import (
    _milestones_complete,
    create_calendar_event,
    create_event_type,
    delete_calendar_event,
    delete_event_type,
    get_project_member_ids,
    get_project_team_lead_ids,
    get_required,
    list_event_types,
    update_calendar_event,
    update_event_type,
)
from app.services.storage import delete_object, get_object_bytes, upload_calendar_final_report


router = APIRouter(prefix="/calendar", tags=["calendar"])


async def _attendee_reads(
    db: AsyncSession, event_ids: list[int]
) -> dict[int, list[CalendarEventAttendeeRead]]:
    if not event_ids:
        return {}
    result = await db.execute(
        select(CalendarEventAttendee, User.name)
        .join(User, User.id == CalendarEventAttendee.user_id)
        .where(CalendarEventAttendee.event_id.in_(event_ids))
        .order_by(CalendarEventAttendee.id.asc())
    )
    mapping: dict[int, list[CalendarEventAttendeeRead]] = {eid: [] for eid in event_ids}
    for row, name in result.all():
        mapping.setdefault(row.event_id, []).append(
            CalendarEventAttendeeRead(user_id=row.user_id, name=name, accepted_at=row.accepted_at)
        )
    return mapping


async def _to_event_read(
    db: AsyncSession,
    event: CalendarEvent,
    attendees: list[CalendarEventAttendeeRead] | None = None,
) -> CalendarEventRead:
    if attendees is None:
        mapping = await _attendee_reads(db, [event.id])
        attendees = mapping.get(event.id, [])
    data = CalendarEventRead.model_validate(event)
    return data.model_copy(update={"attendees": attendees})


async def _default_attendee_ids(db: AsyncSession, project_id: int | None) -> list[int]:
    if not project_id:
        return []
    ids = list(await get_project_member_ids(db, project_id))
    for lead_id in await get_project_team_lead_ids(db, project_id):
        if lead_id not in ids:
            ids.append(lead_id)
    return ids


async def _replace_attendees(
    db: AsyncSession, event_id: int, user_ids: list[int]
) -> None:
    result = await db.execute(
        select(CalendarEventAttendee).where(CalendarEventAttendee.event_id == event_id)
    )
    current = {row.user_id: row for row in result.scalars().all()}
    wanted = list(dict.fromkeys(uid for uid in user_ids if uid))
    wanted_set = set(wanted)
    for uid, row in list(current.items()):
        if uid not in wanted_set:
            await db.delete(row)
    for uid in wanted:
        if uid not in current:
            db.add(CalendarEventAttendee(event_id=event_id, user_id=uid))
    await db.commit()


async def _assert_event_project_access(
    event: CalendarEvent, current_user: User, db: AsyncSession
) -> None:
    if event.project_id:
        await assert_project_access(event.project_id, current_user, db)
        return
    if current_user.role == RoleEnum.ADMIN or event.owner_id == current_user.id:
        return
    raise HTTPException(status_code=403, detail="Event access denied")


@router.get("/event-types", response_model=list[CalendarEventTypeConfigRead])
async def get_event_types(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarEventTypeConfigRead]:
    await assert_project_access(project_id, current_user, db)
    rows = await list_event_types(db, project_id)
    return [CalendarEventTypeConfigRead.model_validate(item) for item in rows]


@router.post("/event-types", response_model=CalendarEventTypeConfigRead)
async def add_event_type(
    payload: CalendarEventTypeConfigCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventTypeConfigRead:
    await assert_can_manage_project(payload.project_id, current_user, db)
    return CalendarEventTypeConfigRead.model_validate(await create_event_type(db, payload))


@router.put("/event-types/{type_id}", response_model=CalendarEventTypeConfigRead)
async def edit_event_type(
    type_id: int,
    payload: CalendarEventTypeConfigUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventTypeConfigRead:
    row = await get_required(db, CalendarEventTypeConfig, type_id)
    await assert_can_manage_project(row.project_id, current_user, db)
    return CalendarEventTypeConfigRead.model_validate(await update_event_type(db, row, payload))


@router.delete("/event-types/{type_id}", response_model=MessageResponse)
async def remove_event_type(
    type_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    row = await get_required(db, CalendarEventTypeConfig, type_id)
    await assert_can_manage_project(row.project_id, current_user, db)
    await delete_event_type(db, row)
    return MessageResponse(message="Event type deleted")


@router.get("", response_model=list[CalendarEventRead])
async def list_events(
    project_id: int | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarEventRead]:
    stmt = select(CalendarEvent).order_by(CalendarEvent.start_at.asc())
    if project_id:
        await assert_project_access(project_id, current_user, db)
        stmt = stmt.where(CalendarEvent.project_id == project_id)
    result = await db.execute(stmt)
    rows = list(result.scalars().all())
    mapping = await _attendee_reads(db, [item.id for item in rows])
    return [await _to_event_read(db, item, mapping.get(item.id, [])) for item in rows]


@router.post("", response_model=CalendarEventRead)
async def add_event(
    payload: CalendarEventCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    data = payload.model_dump()
    if not data.get("owner_id"):
        data["owner_id"] = current_user.id
    if data.get("project_id"):
        await assert_can_manage_project(data["project_id"], current_user, db)
    if data.get("event_type_id") and not data.get("color"):
        type_row = await db.get(CalendarEventTypeConfig, data["event_type_id"])
        if type_row:
            data["color"] = type_row.color
            data["type"] = type_row.name
    attendee_ids = data.pop("attendee_ids", None) or []
    created = await create_calendar_event(db, CalendarEventCreate.model_validate({**data, "attendee_ids": []}))
    ids = attendee_ids or await _default_attendee_ids(db, created.project_id)
    if current_user.id not in ids:
        ids.append(current_user.id)
    await _replace_attendees(db, created.id, ids)
    await db.refresh(created)
    return await _to_event_read(db, created)


@router.put("/{event_id}", response_model=CalendarEventRead)
async def edit_event(
    event_id: int,
    payload: CalendarEventUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    row = await get_required(db, CalendarEvent, event_id)
    if row.project_id:
        await assert_can_manage_project(row.project_id, current_user, db)
    elif current_user.role != RoleEnum.ADMIN and row.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the project team lead or an admin can edit events")
    data = payload.model_dump(exclude_unset=True)
    attendee_ids = data.pop("attendee_ids", None)
    if data.get("event_type_id") and "color" not in data:
        type_row = await db.get(CalendarEventTypeConfig, data["event_type_id"])
        if type_row:
            data["color"] = type_row.color
            data.setdefault("type", type_row.name)
    updated = await update_calendar_event(db, row, CalendarEventUpdate.model_validate(data))
    if attendee_ids is not None:
        await _replace_attendees(db, updated.id, attendee_ids)
        await db.refresh(updated)
    return await _to_event_read(db, updated)


@router.delete("/{event_id}", response_model=MessageResponse)
async def remove_event(
    event_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    row = await get_required(db, CalendarEvent, event_id)
    if row.project_id:
        await assert_can_manage_project(row.project_id, current_user, db)
    elif current_user.role != RoleEnum.ADMIN and row.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the project team lead or an admin can delete events")
    for report in row.final_reports or []:
        delete_object(report.get("object_key"))
    await delete_calendar_event(db, row)
    return MessageResponse(message="Event deleted")


@router.post("/{event_id}/accept", response_model=CalendarEventRead)
async def accept_event(
    event_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    row = await get_required(db, CalendarEvent, event_id)
    await _assert_event_project_access(row, current_user, db)
    result = await db.execute(
        select(CalendarEventAttendee).where(
            CalendarEventAttendee.event_id == event_id,
            CalendarEventAttendee.user_id == current_user.id,
        )
    )
    attendee = result.scalar_one_or_none()
    if attendee is None:
        raise HTTPException(status_code=403, detail="You are not assigned to this event")
    if attendee.accepted_at is None:
        attendee.accepted_at = datetime.now(UTC)
        await db.commit()
        await db.refresh(row)
    return await _to_event_read(db, row)


_MAX_MINUTE_POINTS = 80


def _clean_minutes(payload: EventMinutes, user: User) -> dict:
    discussion = [
        {"id": item.id, "text": item.text.strip()}
        for item in payload.discussion
        if item.text.strip()
    ][:_MAX_MINUTE_POINTS]
    decisions = [
        {"id": item.id, "text": item.text.strip()}
        for item in payload.decisions
        if item.text.strip()
    ][:_MAX_MINUTE_POINTS]
    actions = []
    for item in payload.actions:
        if not item.text.strip():
            continue
        names = [name.strip() for name in (item.owner_names or []) if name.strip()]
        ids = list(item.owner_ids or [])
        if not names and item.owner_name and item.owner_name.strip():
            names = [item.owner_name.strip()]
        if not ids and item.owner_id:
            ids = [item.owner_id]
        actions.append(
            {
                "id": item.id,
                "text": item.text.strip(),
                "owner_id": ids[0] if ids else None,
                "owner_name": names[0] if names else None,
                "owner_ids": ids[:20],
                "owner_names": names[:20],
                "due": item.due or None,
            }
        )
        if len(actions) >= _MAX_MINUTE_POINTS:
            break
    seen: set[str] = set()
    attendees: list[str] = []
    for name in payload.attendees or []:
        cleaned = name.strip()
        key = cleaned.lower()
        if not cleaned or key in seen:
            continue
        seen.add(key)
        attendees.append(cleaned)
        if len(attendees) >= _MAX_MINUTE_POINTS:
            break
    return {
        "discussion": discussion,
        "decisions": decisions,
        "actions": actions,
        "attendees": attendees,
        "notes": (payload.notes or "").strip(),
        "updated_at": datetime.now(UTC).isoformat(),
        "updated_by_id": user.id,
        "updated_by_name": user.name,
    }


@router.put("/{event_id}/minutes", response_model=CalendarEventRead)
async def save_event_minutes(
    event_id: int,
    payload: EventMinutes,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    row = await get_required(db, CalendarEvent, event_id)
    await _assert_event_project_access(row, current_user, db)
    row.minutes = _clean_minutes(payload, current_user)
    flag_modified(row, "minutes")
    await db.commit()
    await db.refresh(row)
    return await _to_event_read(db, row)


@router.post("/{event_id}/final-reports", response_model=CalendarEventRead)
async def upload_final_report(
    event_id: int,
    title: str | None = Form(None),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    row = await get_required(db, CalendarEvent, event_id)
    if row.project_id:
        await assert_can_manage_project(row.project_id, current_user, db)
    elif current_user.role != RoleEnum.ADMIN and row.owner_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the project team lead or an admin can upload final reports",
        )
    if row.status != CalendarEventStatus.DONE:
        raise HTTPException(status_code=400, detail="Event must be Done before uploading final reports")
    if not _milestones_complete(row.milestones):
        raise HTTPException(status_code=400, detail="Complete all milestones before uploading final reports")
    if not file.filename:
        raise HTTPException(status_code=400, detail="File is required")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="File is empty")

    project_no = "unassigned"
    if row.project_id:
        project = await db.get(Project, row.project_id)
        if project:
            project_no = project.project_no

    object_key = upload_calendar_final_report(
        project_no=project_no,
        event_id=row.id,
        filename=file.filename,
        data=content,
        content_type=file.content_type,
    )
    report = {
        "id": uuid.uuid4().hex,
        "title": (title.strip() if title and title.strip() else None) or file.filename,
        "filename": file.filename,
        "object_key": object_key,
        "content_type": file.content_type,
        "uploaded_at": datetime.now(UTC).isoformat(),
        "uploaded_by": current_user.name,
    }
    reports = list(row.final_reports or [])
    reports.append(report)
    row.final_reports = reports
    flag_modified(row, "final_reports")
    await db.commit()
    await db.refresh(row)
    return await _to_event_read(db, row)


@router.get("/{event_id}/final-reports/{report_id}/content")
async def get_final_report_content(
    event_id: int,
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    row = await get_required(db, CalendarEvent, event_id)
    await _assert_event_project_access(row, current_user, db)
    report = next((item for item in (row.final_reports or []) if item.get("id") == report_id), None)
    if not report or not report.get("object_key"):
        raise HTTPException(status_code=404, detail="Final report not found")

    try:
        data, stored_type = get_object_bytes(report["object_key"])
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Final report file not found in storage") from exc

    media_type = report.get("content_type") or stored_type or "application/octet-stream"
    filename = report.get("filename") or "final-report"
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "Cache-Control": "private, max-age=60",
        },
    )


@router.delete("/{event_id}/final-reports/{report_id}", response_model=CalendarEventRead)
async def delete_final_report(
    event_id: int,
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventRead:
    row = await get_required(db, CalendarEvent, event_id)
    if row.project_id:
        await assert_can_manage_project(row.project_id, current_user, db)
    elif current_user.role != RoleEnum.ADMIN and row.owner_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the project team lead or an admin can delete final reports",
        )
    reports = list(row.final_reports or [])
    target = next((item for item in reports if item.get("id") == report_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Final report not found")
    delete_object(target.get("object_key"))
    row.final_reports = [item for item in reports if item.get("id") != report_id]
    flag_modified(row, "final_reports")
    await db.commit()
    await db.refresh(row)
    return await _to_event_read(db, row)


@router.get("/my/upcoming", response_model=list[CalendarEventRead])
async def my_upcoming(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarEventRead]:
    result = await db.execute(
        select(CalendarEvent).where(
            CalendarEvent.owner_id == current_user.id,
            CalendarEvent.start_at >= datetime.now(UTC),
        )
    )
    rows = list(result.scalars().all())
    mapping = await _attendee_reads(db, [item.id for item in rows])
    return [await _to_event_read(db, item, mapping.get(item.id, [])) for item in rows]


@router.get("/overdue", response_model=list[CalendarEventRead])
async def overdue(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarEventRead]:
    if current_user.role != RoleEnum.ADMIN:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    result = await db.execute(
        select(CalendarEvent).where(CalendarEvent.status == CalendarEventStatus.OVERDUE)
    )
    rows = list(result.scalars().all())
    mapping = await _attendee_reads(db, [item.id for item in rows])
    return [await _to_event_read(db, item, mapping.get(item.id, [])) for item in rows]
