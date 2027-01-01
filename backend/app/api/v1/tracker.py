from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.db import get_db
from app.models.entities import (
    Issue,
    IssueAssignee,
    IssueStatus,
    IssueType,
    Project,
    RoleEnum,
    Ticket,
    TicketStatus,
    TrackerItem,
    User,
)
from app.schemas.tracker import (
    TrackerAssignedItem,
    TrackerAssignBody,
    TrackerBoard,
    TrackerItemCreate,
    TrackerItemRead,
    TrackerItemUpdate,
    TrackerReorderBody,
)
from app.services.dashboard import today_ist

router = APIRouter(prefix="/tracker", tags=["tracker"])

OPEN_ISSUE = {
    IssueStatus.BACKLOG,
    IssueStatus.TODO,
    IssueStatus.IN_PROGRESS,
    IssueStatus.BLOCKED,
    IssueStatus.IN_REVIEW,
}
OPEN_TICKET = {TicketStatus.OPEN, TicketStatus.IN_PROGRESS, TicketStatus.IN_REVIEW}
WORK_ISSUE_TYPES = {IssueType.TASK, IssueType.BUG, IssueType.STORY}


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def _assigned_issue_ids(db: AsyncSession, user_id: int) -> set[int]:
    rows = await db.execute(select(IssueAssignee.issue_id).where(IssueAssignee.user_id == user_id))
    return set(rows.scalars().all())


async def _can_use_issue(db: AsyncSession, user: User, issue_id: int) -> Issue:
    issue = await db.get(Issue, issue_id)
    if issue is None or issue.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Task not found")
    assigned = await _assigned_issue_ids(db, user.id)
    if issue.assignee_id != user.id and issue.id not in assigned:
        raise HTTPException(status_code=403, detail="This task is not assigned to you")
    return issue


async def _can_use_ticket(db: AsyncSession, user: User, ticket_id: int) -> Ticket:
    ticket = await db.get(Ticket, ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket not found")
    if ticket.assignee_id != user.id:
        raise HTTPException(status_code=403, detail="This ticket is not assigned to you")
    return ticket


async def _own_item(db: AsyncSession, user: User, item_id: int) -> TrackerItem:
    item = await db.get(TrackerItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="Tracker item not found")
    return item


def _read_item(item: TrackerItem, children: list[TrackerItem], sources: dict[tuple[str, int], tuple[str, int]]) -> TrackerItemRead:
    source_kind = "issue" if item.issue_id else "ticket" if item.ticket_id else None
    source_key = None
    project_id = None
    if item.issue_id and ("issue", item.issue_id) in sources:
        source_key, project_id = sources[("issue", item.issue_id)]
    elif item.ticket_id and ("ticket", item.ticket_id) in sources:
        source_key, project_id = sources[("ticket", item.ticket_id)]
    return TrackerItemRead(
        id=item.id,
        parent_id=item.parent_id,
        title=item.title,
        notes=item.notes,
        status=item.status,
        issue_id=item.issue_id,
        ticket_id=item.ticket_id,
        source_kind=source_kind,
        source_key=source_key,
        project_id=project_id,
        planned_on=item.planned_on,
        position=item.position,
        created_at=item.created_at,
        completed_at=item.completed_at,
        subtasks=[_read_item(child, [], sources) for child in children],
    )


async def _source_map(db: AsyncSession, items: list[TrackerItem]) -> dict[tuple[str, int], tuple[str, int]]:
    issue_ids = {item.issue_id for item in items if item.issue_id}
    ticket_ids = {item.ticket_id for item in items if item.ticket_id}
    sources: dict[tuple[str, int], tuple[str, int]] = {}
    if issue_ids:
        rows = await db.execute(select(Issue).where(Issue.id.in_(issue_ids)))
        for issue in rows.scalars().all():
            sources[("issue", issue.id)] = (issue.key, issue.project_id)
    if ticket_ids:
        rows = await db.execute(select(Ticket).where(Ticket.id.in_(ticket_ids)))
        for ticket in rows.scalars().all():
            sources[("ticket", ticket.id)] = (ticket.ticket_number or str(ticket.id), ticket.project_id)
    return sources


async def _tree(db: AsyncSession, items: list[TrackerItem]) -> list[TrackerItemRead]:
    sources = await _source_map(db, items)
    children: dict[int, list[TrackerItem]] = {}
    roots: list[TrackerItem] = []
    ids = {item.id for item in items}
    for item in items:
        if item.parent_id and item.parent_id in ids:
            children.setdefault(item.parent_id, []).append(item)
        elif item.parent_id is None:
            roots.append(item)
    roots.sort(key=lambda item: (item.position, item.id))
    for group in children.values():
        group.sort(key=lambda item: (item.position, item.id))
    return [_read_item(item, children.get(item.id, []), sources) for item in roots]


async def _next_position(db: AsyncSession, user_id: int, parent_id: int | None, planned_on: date | None) -> int:
    stmt = select(TrackerItem.position).where(TrackerItem.user_id == user_id, TrackerItem.parent_id == parent_id)
    if planned_on is None:
        stmt = stmt.where(TrackerItem.planned_on.is_(None))
    else:
        stmt = stmt.where(TrackerItem.planned_on == planned_on)
    rows = list((await db.execute(stmt)).scalars().all())
    return (max(rows) + 1) if rows else 0


@router.get("", response_model=TrackerBoard)
async def tracker_board(
    on: date | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TrackerBoard:
    day = on or today_ist()
    assigned_ids = await _assigned_issue_ids(db, current_user.id)
    issues = list(
        (
            await db.execute(
                select(Issue).where(
                    Issue.deleted_at.is_(None),
                    Issue.status.in_(OPEN_ISSUE),
                    Issue.type.in_(WORK_ISSUE_TYPES),
                    or_(Issue.assignee_id == current_user.id, Issue.id.in_(assigned_ids or {-1})),
                )
            )
        ).scalars().all()
    )
    tickets = []
    if current_user.role != RoleEnum.INTERN:
        tickets = list(
            (
                await db.execute(
                    select(Ticket).where(Ticket.assignee_id == current_user.id, Ticket.status.in_(OPEN_TICKET))
                )
            ).scalars().all()
        )
    project_ids = {issue.project_id for issue in issues} | {ticket.project_id for ticket in tickets}
    projects = {}
    if project_ids:
        projects = {
            project.id: project
            for project in (await db.execute(select(Project).where(Project.id.in_(project_ids)))).scalars().all()
        }
    day_items = list(
        (
            await db.execute(
                select(TrackerItem).where(TrackerItem.user_id == current_user.id, TrackerItem.planned_on == day)
            )
        ).scalars().all()
    )
    anytime_items = list(
        (
            await db.execute(
                select(TrackerItem).where(
                    TrackerItem.user_id == current_user.id,
                    TrackerItem.planned_on.is_(None),
                    TrackerItem.parent_id.is_(None),
                )
            )
        ).scalars().all()
    )
    anytime_ids = [item.id for item in anytime_items]
    if anytime_ids:
        anytime_items.extend(
            list(
                (
                    await db.execute(
                        select(TrackerItem).where(
                            TrackerItem.user_id == current_user.id, TrackerItem.parent_id.in_(anytime_ids)
                        )
                    )
                ).scalars().all()
            )
        )
    today_issue_ids = {item.issue_id for item in day_items if item.issue_id and item.parent_id is None}
    today_ticket_ids = {item.ticket_id for item in day_items if item.ticket_id and item.parent_id is None}
    today_issue_map = {
        item.issue_id: item.id for item in day_items if item.issue_id and item.parent_id is None
    }
    today_ticket_map = {
        item.ticket_id: item.id for item in day_items if item.ticket_id and item.parent_id is None
    }

    assigned: list[TrackerAssignedItem] = []
    for issue in issues:
        project = projects.get(issue.project_id)
        assigned.append(
            TrackerAssignedItem(
                kind="issue",
                id=issue.id,
                key=issue.key,
                title=issue.title,
                status=issue.status.value,
                priority=issue.priority.value if issue.priority else None,
                project_id=issue.project_id,
                project_name=project.name if project else "",
                due_date=issue.due_date.isoformat() if issue.due_date else None,
                on_today=issue.id in today_issue_ids,
                tracker_item_id=today_issue_map.get(issue.id),
            )
        )
    for ticket in tickets:
        project = projects.get(ticket.project_id)
        assigned.append(
            TrackerAssignedItem(
                kind="ticket",
                id=ticket.id,
                key=ticket.ticket_number or str(ticket.id),
                title=ticket.title,
                status=ticket.status.value,
                priority=ticket.priority.value if ticket.priority else None,
                project_id=ticket.project_id,
                project_name=project.name if project else "",
                due_date=ticket.due_date.date().isoformat() if ticket.due_date else None,
                on_today=ticket.id in today_ticket_ids,
                tracker_item_id=today_ticket_map.get(ticket.id),
            )
        )
    assigned.sort(key=lambda item: (item.due_date or "9999", item.key))
    return TrackerBoard(
        on=day,
        assigned=assigned,
        today=await _tree(db, day_items),
        anytime=await _tree(db, anytime_items),
    )


@router.post("/items", response_model=TrackerItemRead)
async def create_item(
    payload: TrackerItemCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TrackerItemRead:
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Title is required")
    parent = None
    planned_on = payload.planned_on
    if payload.parent_id:
        parent = await _own_item(db, current_user, payload.parent_id)
        if parent.parent_id is not None:
            raise HTTPException(status_code=400, detail="Subtasks can only be added to a top-level task")
        planned_on = parent.planned_on
    if payload.issue_id:
        await _can_use_issue(db, current_user, payload.issue_id)
    if payload.ticket_id:
        await _can_use_ticket(db, current_user, payload.ticket_id)
    item = TrackerItem(
        user_id=current_user.id,
        parent_id=parent.id if parent else None,
        title=title,
        notes=payload.notes,
        status="todo",
        issue_id=payload.issue_id or (parent.issue_id if parent else None),
        ticket_id=payload.ticket_id or (parent.ticket_id if parent else None),
        planned_on=planned_on,
        position=await _next_position(db, current_user.id, parent.id if parent else None, planned_on),
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    sources = await _source_map(db, [item])
    return _read_item(item, [], sources)


@router.post("/assign", response_model=TrackerItemRead)
async def add_assigned_to_day(
    payload: TrackerAssignBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TrackerItemRead:
    if bool(payload.issue_id) == bool(payload.ticket_id):
        raise HTTPException(status_code=400, detail="Choose one assigned task or ticket")
    day = payload.planned_on or today_ist()
    if payload.issue_id:
        issue = await _can_use_issue(db, current_user, payload.issue_id)
        existing = (
            await db.execute(
                select(TrackerItem).where(
                    TrackerItem.user_id == current_user.id,
                    TrackerItem.issue_id == issue.id,
                    TrackerItem.parent_id.is_(None),
                    TrackerItem.planned_on == day,
                )
            )
        ).scalar_one_or_none()
        if existing:
            return _read_item(existing, [], await _source_map(db, [existing]))
        item = TrackerItem(
            user_id=current_user.id,
            title=issue.title[:300],
            issue_id=issue.id,
            planned_on=day,
            position=await _next_position(db, current_user.id, None, day),
        )
    else:
        ticket = await _can_use_ticket(db, current_user, payload.ticket_id or 0)
        existing = (
            await db.execute(
                select(TrackerItem).where(
                    TrackerItem.user_id == current_user.id,
                    TrackerItem.ticket_id == ticket.id,
                    TrackerItem.parent_id.is_(None),
                    TrackerItem.planned_on == day,
                )
            )
        ).scalar_one_or_none()
        if existing:
            return _read_item(existing, [], await _source_map(db, [existing]))
        item = TrackerItem(
            user_id=current_user.id,
            title=ticket.title[:300],
            ticket_id=ticket.id,
            planned_on=day,
            position=await _next_position(db, current_user.id, None, day),
        )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return _read_item(item, [], await _source_map(db, [item]))


@router.post("/reorder")
async def reorder_day(
    payload: TrackerReorderBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    items = list(
        (
            await db.execute(
                select(TrackerItem).where(
                    TrackerItem.user_id == current_user.id,
                    TrackerItem.planned_on == payload.planned_on,
                    TrackerItem.parent_id.is_(None),
                )
            )
        ).scalars().all()
    )
    by_id = {item.id: item for item in items}
    if set(payload.item_ids) != set(by_id) or len(payload.item_ids) != len(by_id):
        raise HTTPException(status_code=400, detail="Reorder list does not match this day")
    for index, item_id in enumerate(payload.item_ids):
        by_id[item_id].position = index
    await db.commit()
    return {"status": "ok"}


@router.patch("/items/{item_id}", response_model=TrackerItemRead)
async def update_item(
    item_id: int,
    payload: TrackerItemUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TrackerItemRead:
    item = await _own_item(db, current_user, item_id)
    if payload.title is not None:
        item.title = payload.title.strip()
    if payload.notes is not None:
        item.notes = payload.notes
    if payload.status is not None:
        item.status = payload.status
        item.completed_at = _now() if payload.status == "done" else None
    if payload.clear_planned_on:
        item.planned_on = None
    elif payload.planned_on is not None:
        item.planned_on = payload.planned_on
    if item.parent_id is None and (payload.planned_on is not None or payload.clear_planned_on):
        children = list(
            (await db.execute(select(TrackerItem).where(TrackerItem.parent_id == item.id))).scalars().all()
        )
        for child in children:
            child.planned_on = item.planned_on
    await db.commit()
    await db.refresh(item)
    children = list((await db.execute(select(TrackerItem).where(TrackerItem.parent_id == item.id))).scalars().all())
    return _read_item(item, children, await _source_map(db, [item, *children]))


@router.delete("/items/{item_id}")
async def delete_item(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    item = await _own_item(db, current_user, item_id)
    await db.delete(item)
    await db.commit()
    return {"status": "deleted"}
