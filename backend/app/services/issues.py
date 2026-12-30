"""Business logic for project sprints and delivery issues."""

from __future__ import annotations

import re
from datetime import date, datetime, timezone

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    BugSeverity,
    DevelopmentActivity,
    DevelopmentActivityType,
    Issue,
    IssueAssignee,
    IssueAttachment,
    IssueComment,
    IssueDependency,
    IssuePriority,
    IssueStatus,
    IssueType,
    Project,
    Sprint,
    SprintStatus,
    User,
)
from app.schemas.common import (
    BoardColumnRead,
    BoardRead,
    IssueAttachmentRead,
    IssueCommentCreate,
    IssueCommentRead,
    IssueCreate,
    IssueRankUpdate,
    IssueRead,
    IssueUpdate,
    SprintCompleteRequest,
    SprintCreate,
    SprintRead,
    SprintUpdate,
    TimelineIssueRead,
    TimelineRead,
    TimelineSprintMarker,
)

DEFAULT_EPIC_COLORS = [
    "#6366F1",
    "#8B5CF6",
    "#EC4899",
    "#F59E0B",
    "#10B981",
    "#0EA5E9",
    "#EF4444",
]

BOARD_STATUS_ORDER: list[IssueStatus] = [
    IssueStatus.BACKLOG,
    IssueStatus.TODO,
    IssueStatus.IN_PROGRESS,
    IssueStatus.BLOCKED,
    IssueStatus.IN_REVIEW,
    IssueStatus.DONE,
]

EXECUTABLE_TYPES = {IssueType.TASK, IssueType.BUG}


def _active_filter():
    return Issue.deleted_at.is_(None)


def _issue_prefix(project: Project) -> str:
    raw = re.sub(r"[^A-Za-z0-9]+", "", project.project_no or "").upper()
    if not raw:
        raw = f"PRJ{project.id}"
    return raw[:12]


async def _next_rank(db: AsyncSession, project_id: int, sprint_id: int | None) -> float:
    stmt = select(func.coalesce(func.max(Issue.rank), 0.0)).where(
        Issue.project_id == project_id,
        _active_filter(),
        Issue.sprint_id.is_(None) if sprint_id is None else Issue.sprint_id == sprint_id,
    )
    result = await db.execute(stmt)
    return float(result.scalar() or 0.0) + 1000.0


def _compute_rank_between(before_rank: float | None, after_rank: float | None) -> float:
    if before_rank is None and after_rank is None:
        return 1000.0
    if before_rank is None:
        return float(after_rank) - 1000.0  # type: ignore[arg-type]
    if after_rank is None:
        return float(before_rank) + 1000.0
    mid = (float(before_rank) + float(after_rank)) / 2.0
    if mid == before_rank or mid == after_rank:
        return float(before_rank) + 0.001
    return mid


async def user_names(db: AsyncSession, user_ids: set[int]) -> dict[int, str]:
    if not user_ids:
        return {}
    result = await db.execute(select(User).where(User.id.in_(user_ids)))
    return {user.id: user.name for user in result.scalars().all()}


async def issue_assignee_map(db: AsyncSession, issue_ids: list[int]) -> dict[int, list[int]]:
    if not issue_ids:
        return {}
    result = await db.execute(
        select(IssueAssignee.issue_id, IssueAssignee.user_id)
        .where(IssueAssignee.issue_id.in_(issue_ids))
        .order_by(IssueAssignee.id.asc())
    )
    mapping: dict[int, list[int]] = {}
    for issue_id, user_id in result.all():
        mapping.setdefault(issue_id, []).append(user_id)
    return mapping


async def user_is_issue_assignee(db: AsyncSession, issue: Issue, user_id: int) -> bool:
    if issue.assignee_id == user_id:
        return True
    mapping = await issue_assignee_map(db, [issue.id])
    return user_id in (mapping.get(issue.id) or [])


def member_forbidden_status_change(current: IssueStatus, new_status: IssueStatus | None) -> bool:
    """Team members may work an issue through In review; only leads close or reopen."""
    if new_status is None:
        return False
    return current is IssueStatus.DONE or new_status is IssueStatus.DONE


async def expand_issue_ancestors(
    db: AsyncSession, project_id: int, rows: list[Issue]
) -> list[Issue]:
    """Include parent stories/epics so assigned work still has hierarchy context."""
    by_id = {row.id: row for row in rows}
    missing = {row.parent_id for row in rows if row.parent_id and row.parent_id not in by_id}
    while missing:
        result = await db.execute(
            select(Issue).where(
                Issue.project_id == project_id,
                Issue.id.in_(missing),
                _active_filter(),
            )
        )
        found = list(result.scalars().all())
        missing = set()
        for row in found:
            by_id[row.id] = row
            if row.parent_id and row.parent_id not in by_id:
                missing.add(row.parent_id)
    return list(by_id.values())


def _resolve_assignee_ids(
    *,
    assignee_ids: list[int] | None = None,
    assignee_id: int | None = None,
) -> list[int]:
    if assignee_ids:
        seen: set[int] = set()
        ordered: list[int] = []
        for uid in assignee_ids:
            if uid not in seen:
                seen.add(uid)
                ordered.append(uid)
        return ordered
    if assignee_id is not None:
        return [assignee_id]
    return []


async def set_issue_assignees(
    db: AsyncSession, issue: Issue, user_ids: list[int]
) -> None:
    await db.execute(delete(IssueAssignee).where(IssueAssignee.issue_id == issue.id))
    for uid in user_ids:
        db.add(IssueAssignee(issue_id=issue.id, user_id=uid))
    issue.assignee_id = user_ids[0] if user_ids else None


async def issue_dependency_map(db: AsyncSession, issue_ids: list[int]) -> dict[int, list[int]]:
    if not issue_ids:
        return {}
    result = await db.execute(
        select(IssueDependency.issue_id, IssueDependency.depends_on_issue_id)
        .where(IssueDependency.issue_id.in_(issue_ids))
        .order_by(IssueDependency.id.asc())
    )
    mapping: dict[int, list[int]] = {}
    for issue_id, depends_on_id in result.all():
        mapping.setdefault(issue_id, []).append(depends_on_id)
    return mapping


async def set_issue_dependencies(
    db: AsyncSession, issue: Issue, depends_on_ids: list[int], project_id: int
) -> None:
    if issue.type != IssueType.TASK:
        raise HTTPException(status_code=400, detail="Only tasks can have dependencies")
    unique_ids = list(dict.fromkeys(depends_on_ids))
    if issue.id in unique_ids:
        raise HTTPException(status_code=400, detail="A task cannot depend on itself")
    for dep_id in unique_ids:
        dep = await get_issue_for_project(db, project_id, dep_id)
        if dep.type != IssueType.TASK:
            raise HTTPException(status_code=400, detail="Dependencies must be other tasks")
    await db.execute(delete(IssueDependency).where(IssueDependency.issue_id == issue.id))
    for dep_id in unique_ids:
        db.add(IssueDependency(issue_id=issue.id, depends_on_issue_id=dep_id))


def _validate_dates(start_date: date | None, due_date: date | None) -> None:
    if start_date and due_date and due_date < start_date:
        raise HTTPException(status_code=400, detail="Due date cannot be before start date")


def _validate_sprint_dates(start_date: date | None, end_date: date | None) -> None:
    if start_date and end_date and end_date < start_date:
        raise HTTPException(status_code=400, detail="Sprint end date cannot be before start date")


async def _validate_parent_and_sprint(
    db: AsyncSession,
    project_id: int,
    issue_type: IssueType,
    parent_id: int | None,
    sprint_id: int | None,
) -> Issue | None:
    parent: Issue | None = None
    if issue_type == IssueType.EPIC:
        if parent_id is not None:
            raise HTTPException(status_code=400, detail="Epics cannot have a parent")
        if sprint_id is not None:
            raise HTTPException(status_code=400, detail="Epics cannot belong to a sprint")
        return None

    if issue_type == IssueType.STORY:
        if parent_id is None:
            raise HTTPException(status_code=400, detail="Stories must belong to an epic")
        parent = await get_issue_for_project(db, project_id, parent_id)
        if parent.type != IssueType.EPIC:
            raise HTTPException(status_code=400, detail="Story parent must be an epic")
        if sprint_id is not None:
            raise HTTPException(status_code=400, detail="Stories cannot belong to a sprint")
        return parent

    if issue_type == IssueType.TASK:
        if parent_id is None:
            raise HTTPException(status_code=400, detail="Tasks must belong to a story")
        parent = await get_issue_for_project(db, project_id, parent_id)
        if parent.type != IssueType.STORY:
            raise HTTPException(status_code=400, detail="Task parent must be a story")
        return parent

    if issue_type == IssueType.BUG:
        if parent_id is None:
            raise HTTPException(status_code=400, detail="Bugs must belong to a story or epic")
        parent = await get_issue_for_project(db, project_id, parent_id)
        if parent.type not in (IssueType.STORY, IssueType.EPIC):
            raise HTTPException(status_code=400, detail="Bug parent must be a story or epic")
        return parent

    return parent


def _validate_assignees(issue_type: IssueType, assignee_ids: list[int]) -> None:
    if issue_type in EXECUTABLE_TYPES and not assignee_ids:
        raise HTTPException(
            status_code=400,
            detail=f"{issue_type.value.title()}s require an assignee",
        )


def compute_progress_metrics(all_issues: list[Issue]) -> dict[int, tuple[int, int, int]]:
    by_parent: dict[int | None, list[Issue]] = {}
    for row in all_issues:
        by_parent.setdefault(row.parent_id, []).append(row)

    metrics: dict[int, tuple[int, int, int]] = {}

    for issue in all_issues:
        if issue.type == IssueType.STORY:
            children = [
                c for c in by_parent.get(issue.id, []) if c.type in EXECUTABLE_TYPES
            ]
            total = len(children)
            done = sum(1 for c in children if c.status == IssueStatus.DONE)
            pct = round((done / total) * 100) if total else 0
            metrics[issue.id] = (total, done, pct)
        elif issue.type == IssueType.EPIC:
            executables: list[Issue] = []
            for story in by_parent.get(issue.id, []):
                if story.type == IssueType.STORY:
                    executables.extend(
                        c
                        for c in by_parent.get(story.id, [])
                        if c.type in EXECUTABLE_TYPES
                    )
            executables.extend(
                c for c in by_parent.get(issue.id, []) if c.type in EXECUTABLE_TYPES
            )
            total = len(executables)
            done = sum(1 for c in executables if c.status == IssueStatus.DONE)
            pct = round((done / total) * 100) if total else 0
            metrics[issue.id] = (total, done, pct)

    return metrics


def _rollup_dates(
    own_start: date | None,
    own_due: date | None,
    child_starts: list[date],
    child_ends: list[date],
) -> tuple[date | None, date | None]:
    start = own_start or (min(child_starts) if child_starts else None)
    due = own_due or (max(child_ends) if child_ends else None)
    return start, due


async def issue_commit_count_map(db: AsyncSession, issue_ids: list[int]) -> dict[int, int]:
    if not issue_ids:
        return {}
    result = await db.execute(
        select(DevelopmentActivity.issue_id, func.count(DevelopmentActivity.id))
        .where(
            DevelopmentActivity.issue_id.in_(issue_ids),
            DevelopmentActivity.type == DevelopmentActivityType.COMMIT,
        )
        .group_by(DevelopmentActivity.issue_id)
    )
    return {issue_id: int(count) for issue_id, count in result.all()}


async def to_issue_read(
    db: AsyncSession,
    issue: Issue,
    *,
    include_children: bool = False,
    include_comments: bool = False,
    names: dict[int, str] | None = None,
    assignee_map: dict[int, list[int]] | None = None,
    dependency_map: dict[int, list[int]] | None = None,
    progress_map: dict[int, tuple[int, int, int]] | None = None,
    commit_count_map: dict[int, int] | None = None,
) -> IssueRead:
    if assignee_map is None:
        assignee_map = await issue_assignee_map(db, [issue.id])
    assignee_ids = list(dict.fromkeys(assignee_map.get(issue.id) or []))
    if not assignee_ids and issue.assignee_id:
        assignee_ids = [issue.assignee_id]
    assignee_id = assignee_ids[0] if assignee_ids else None

    name_ids = set(assignee_ids)
    if issue.reporter_id:
        name_ids.add(issue.reporter_id)
    names = names or {}
    missing = name_ids - set(names)
    if missing:
        names = {**names, **(await user_names(db, missing))}
    assignee_name = names.get(assignee_id) if assignee_id else None
    assignee_names = [names.get(uid) or "User" for uid in assignee_ids]

    child_count = 0
    child_done = 0
    progress_percent = 0
    if progress_map and issue.id in progress_map:
        child_count, child_done, progress_percent = progress_map[issue.id]
    else:
        kids_result = await db.execute(
            select(Issue)
            .where(Issue.parent_id == issue.id, _active_filter())
            .order_by(Issue.rank.asc(), Issue.id.asc())
        )
        kids = list(kids_result.scalars().all())
        if issue.type in (IssueType.EPIC, IssueType.STORY):
            executables = [k for k in kids if k.type in EXECUTABLE_TYPES]
            if issue.type == IssueType.EPIC:
                story_ids = [k.id for k in kids if k.type == IssueType.STORY]
                if story_ids:
                    sub = await db.execute(
                        select(Issue).where(
                            Issue.parent_id.in_(story_ids),
                            Issue.type.in_(EXECUTABLE_TYPES),
                            _active_filter(),
                        )
                    )
                    executables = list(sub.scalars().all()) + executables
            child_count = len(executables)
            child_done = sum(1 for k in executables if k.status == IssueStatus.DONE)
        else:
            child_count = len(kids)
            child_done = sum(1 for k in kids if k.status == IssueStatus.DONE)
        progress_percent = round((child_done / child_count) * 100) if child_count else 0

    children: list[IssueRead] = []
    if include_children:
        kids_result = await db.execute(
            select(Issue)
            .where(Issue.parent_id == issue.id, _active_filter())
            .order_by(Issue.rank.asc(), Issue.id.asc())
        )
        kids = list(kids_result.scalars().all())
        child_assignee_map = await issue_assignee_map(db, [kid.id for kid in kids])
        child_ids = {uid for kid in kids for uid in (kid.assignee_id, kid.reporter_id) if uid}
        for uids in child_assignee_map.values():
            child_ids.update(uids)
        child_names = {**(names or {}), **(await user_names(db, child_ids - set(names or {})))}
        child_progress = compute_progress_metrics(kids) if kids else {}
        kid_ids = [kid.id for kid in kids]
        if commit_count_map is None:
            commit_count_map = await issue_commit_count_map(db, [issue.id, *kid_ids])
        else:
            missing_ids = [iid for iid in kid_ids if iid not in commit_count_map]
            if missing_ids:
                commit_count_map = {**commit_count_map, **(await issue_commit_count_map(db, missing_ids))}
        children = [
            await to_issue_read(
                db,
                kid,
                names=child_names,
                assignee_map=child_assignee_map,
                progress_map=child_progress,
                commit_count_map=commit_count_map,
            )
            for kid in kids
        ]
    elif commit_count_map is None:
        commit_count_map = await issue_commit_count_map(db, [issue.id])

    dependency_map = dependency_map if dependency_map is not None else await issue_dependency_map(
        db, [issue.id]
    )
    depends_on_ids = dependency_map.get(issue.id, [])

    comments: list[IssueCommentRead] = []
    if include_comments:
        c_result = await db.execute(
            select(IssueComment)
            .where(IssueComment.issue_id == issue.id)
            .order_by(IssueComment.created_at.asc())
        )
        comment_rows = list(c_result.scalars().all())
        author_ids = {row.author_id for row in comment_rows}
        cnames = {**(names or {}), **(await user_names(db, author_ids - set(names or {})))}
        comments = [
            IssueCommentRead(
                id=row.id,
                issue_id=row.issue_id,
                author_id=row.author_id,
                author_name=cnames.get(row.author_id),
                body=row.body,
                created_at=row.created_at,
            )
            for row in comment_rows
        ]

    return IssueRead(
        id=issue.id,
        project_id=issue.project_id,
        key=issue.key,
        type=issue.type,
        parent_id=issue.parent_id,
        sprint_id=issue.sprint_id,
        title=issue.title,
        description=issue.description,
        status=issue.status,
        priority=issue.priority,
        assignee_id=assignee_id,
        assignee_name=assignee_name,
        assignee_ids=assignee_ids,
        assignee_names=assignee_names,
        reporter_id=issue.reporter_id,
        reporter_name=(names or {}).get(issue.reporter_id),
        story_points=issue.story_points,
        estimate_days=issue.estimate_days,
        severity=issue.severity,
        environment=issue.environment,
        steps_to_reproduce=issue.steps_to_reproduce,
        expected_result=issue.expected_result,
        actual_result=issue.actual_result,
        depends_on_ids=depends_on_ids,
        labels=list(issue.labels or []),
        epic_color=issue.epic_color,
        start_date=issue.start_date,
        due_date=issue.due_date,
        rank=issue.rank,
        created_at=issue.created_at,
        updated_at=issue.updated_at,
        children=children,
        comments=comments,
        child_count=child_count,
        child_done_count=child_done,
        progress_percent=progress_percent,
        commit_count=(commit_count_map or {}).get(issue.id, 0),
        github_issue_number=issue.github_issue_number,
        github_issue_url=issue.github_issue_url,
    )


async def to_sprint_read(db: AsyncSession, sprint: Sprint) -> SprintRead:
    issues_result = await db.execute(
        select(Issue).where(
            Issue.project_id == sprint.project_id,
            Issue.sprint_id == sprint.id,
            _active_filter(),
        )
    )
    issues = [row for row in issues_result.scalars().all() if row.type in EXECUTABLE_TYPES]
    total = len(issues)
    done = sum(1 for row in issues if row.status == IssueStatus.DONE)
    status_counts: dict[str, int] = {status.value: 0 for status in BOARD_STATUS_ORDER}
    for row in issues:
        status_counts[row.status.value] = status_counts.get(row.status.value, 0) + 1
    return SprintRead(
        id=sprint.id,
        project_id=sprint.project_id,
        name=sprint.name,
        goal=sprint.goal,
        status=sprint.status,
        start_date=sprint.start_date,
        end_date=sprint.end_date,
        created_at=sprint.created_at,
        updated_at=sprint.updated_at,
        issue_count=total,
        executable_total=total,
        executable_done=done,
        progress_percent=round((done / total) * 100) if total else 0,
        status_counts=status_counts,
    )


async def list_sprints(db: AsyncSession, project_id: int) -> list[SprintRead]:
    result = await db.execute(
        select(Sprint)
        .where(Sprint.project_id == project_id)
        .order_by(
            # active first, then planned, then completed
            Sprint.status.asc(),
            Sprint.start_date.asc().nullslast(),
            Sprint.id.asc(),
        )
    )
    return [await to_sprint_read(db, row) for row in result.scalars().all()]


async def create_sprint(db: AsyncSession, project_id: int, payload: SprintCreate) -> Sprint:
    _validate_sprint_dates(payload.start_date, payload.end_date)
    sprint = Sprint(
        project_id=project_id,
        name=payload.name.strip(),
        goal=payload.goal.strip() if payload.goal else None,
        status=SprintStatus.PLANNED,
        start_date=payload.start_date,
        end_date=payload.end_date,
    )
    db.add(sprint)
    await db.commit()
    await db.refresh(sprint)
    return sprint


async def update_sprint(db: AsyncSession, sprint: Sprint, payload: SprintUpdate) -> Sprint:
    data = payload.model_dump(exclude_unset=True)
    if "status" in data and data["status"] == SprintStatus.ACTIVE:
        await _ensure_no_other_active(db, sprint.project_id, exclude_id=sprint.id)
    for key, value in data.items():
        if key == "name" and isinstance(value, str):
            value = value.strip()
        if key == "goal" and isinstance(value, str):
            value = value.strip() or None
        setattr(sprint, key, value)
    _validate_sprint_dates(sprint.start_date, sprint.end_date)
    await db.commit()
    await db.refresh(sprint)
    return sprint


async def _ensure_no_other_active(
    db: AsyncSession, project_id: int, exclude_id: int | None = None
) -> None:
    stmt = select(Sprint).where(
        Sprint.project_id == project_id,
        Sprint.status == SprintStatus.ACTIVE,
    )
    if exclude_id is not None:
        stmt = stmt.where(Sprint.id != exclude_id)
    result = await db.execute(stmt)
    if result.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=400,
            detail="Another sprint is already active on this project",
        )


async def start_sprint(db: AsyncSession, sprint: Sprint) -> Sprint:
    if sprint.status == SprintStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Cannot start a completed sprint")
    if not sprint.start_date or not sprint.end_date:
        raise HTTPException(
            status_code=400,
            detail="Set sprint start and end dates before starting",
        )
    await _ensure_no_other_active(db, sprint.project_id, exclude_id=sprint.id)
    sprint.status = SprintStatus.ACTIVE
    await db.commit()
    await db.refresh(sprint)
    return sprint


async def delete_sprint(db: AsyncSession, sprint: Sprint) -> None:
    if sprint.status == SprintStatus.ACTIVE:
        raise HTTPException(
            status_code=400,
            detail="Complete the active sprint before deleting it",
        )
    result = await db.execute(
        select(Issue).where(Issue.sprint_id == sprint.id, _active_filter())
    )
    for issue in result.scalars().all():
        issue.sprint_id = None
    await db.delete(sprint)
    await db.commit()


async def complete_sprint(
    db: AsyncSession, sprint: Sprint, payload: SprintCompleteRequest
) -> Sprint:
    if sprint.status != SprintStatus.ACTIVE and sprint.status != SprintStatus.PLANNED:
        raise HTTPException(status_code=400, detail="Sprint is already completed")

    incomplete = await db.execute(
        select(Issue).where(
            Issue.sprint_id == sprint.id,
            Issue.status != IssueStatus.DONE,
            _active_filter(),
        )
    )
    target_sprint_id: int | None = None
    if payload.incomplete_destination == "next_sprint":
        if not payload.next_sprint_id:
            raise HTTPException(status_code=400, detail="next_sprint_id is required")
        next_sprint = await db.get(Sprint, payload.next_sprint_id)
        if not next_sprint or next_sprint.project_id != sprint.project_id:
            raise HTTPException(status_code=404, detail="Next sprint not found")
        if next_sprint.id == sprint.id:
            raise HTTPException(status_code=400, detail="Next sprint must be different")
        if next_sprint.status == SprintStatus.COMPLETED:
            raise HTTPException(status_code=400, detail="Cannot move issues into a completed sprint")
        target_sprint_id = next_sprint.id

    for issue in incomplete.scalars().all():
        issue.sprint_id = target_sprint_id
        if target_sprint_id is not None:
            issue.rank = await _next_rank(db, sprint.project_id, target_sprint_id)

    sprint.status = SprintStatus.COMPLETED
    await db.commit()
    await db.refresh(sprint)
    return sprint


async def get_issue_for_project(db: AsyncSession, project_id: int, issue_id: int) -> Issue:
    issue = await db.get(Issue, issue_id)
    if not issue or issue.project_id != project_id or issue.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Issue not found")
    return issue


async def get_sprint_for_project(db: AsyncSession, project_id: int, sprint_id: int) -> Sprint:
    sprint = await db.get(Sprint, sprint_id)
    if not sprint or sprint.project_id != project_id:
        raise HTTPException(status_code=404, detail="Sprint not found")
    return sprint


async def generate_issue_key(db: AsyncSession, project: Project) -> str:
    project.issue_seq = int(project.issue_seq or 0) + 1
    await db.flush()
    return f"{_issue_prefix(project)}-{project.issue_seq}"


async def create_issue(
    db: AsyncSession,
    project: Project,
    payload: IssueCreate,
    reporter_id: int,
) -> Issue:
    if payload.sprint_id is not None:
        await get_sprint_for_project(db, project.id, payload.sprint_id)
    await _validate_parent_and_sprint(
        db, project.id, payload.type, payload.parent_id, payload.sprint_id
    )
    _validate_dates(payload.start_date, payload.due_date)
    assignee_ids = _resolve_assignee_ids(
        assignee_ids=payload.assignee_ids,
        assignee_id=payload.assignee_id,
    )
    _validate_assignees(payload.type, assignee_ids)
    assignee_id = assignee_ids[0] if assignee_ids else None

    severity = payload.severity if payload.type == IssueType.BUG else None
    if payload.type == IssueType.BUG and severity is None:
        severity = BugSeverity.MEDIUM

    epic_color = payload.epic_color
    if payload.type == IssueType.EPIC and not epic_color:
        count = await db.execute(
            select(func.count())
            .select_from(Issue)
            .where(Issue.project_id == project.id, Issue.type == IssueType.EPIC, _active_filter())
        )
        epic_color = DEFAULT_EPIC_COLORS[int(count.scalar() or 0) % len(DEFAULT_EPIC_COLORS)]

    github_issue_number = payload.github_issue_number
    if github_issue_number is not None:
        existing = await db.execute(
            select(Issue.id).where(
                Issue.project_id == project.id,
                Issue.github_issue_number == github_issue_number,
                _active_filter(),
            )
        )
        if existing.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=409,
                detail=f"GitHub issue #{github_issue_number} is already in Chronos",
            )

    key = await generate_issue_key(db, project)
    rank = await _next_rank(db, project.id, payload.sprint_id)
    issue = Issue(
        project_id=project.id,
        key=key,
        type=payload.type,
        parent_id=payload.parent_id,
        sprint_id=payload.sprint_id if payload.type in EXECUTABLE_TYPES else None,
        title=payload.title.strip(),
        description=payload.description,
        status=payload.status,
        priority=payload.priority,
        assignee_id=assignee_id,
        reporter_id=reporter_id,
        story_points=payload.story_points if payload.type == IssueType.STORY else None,
        estimate_days=payload.estimate_days if payload.type == IssueType.TASK else None,
        severity=severity,
        environment=payload.environment if payload.type == IssueType.BUG else None,
        steps_to_reproduce=payload.steps_to_reproduce if payload.type == IssueType.BUG else None,
        expected_result=payload.expected_result if payload.type == IssueType.BUG else None,
        actual_result=payload.actual_result if payload.type == IssueType.BUG else None,
        labels=list(payload.labels or []),
        github_issue_number=github_issue_number,
        github_issue_url=(payload.github_issue_url or None),
        epic_color=epic_color if payload.type == IssueType.EPIC else None,
        start_date=payload.start_date,
        due_date=payload.due_date,
        rank=rank,
    )
    db.add(issue)
    await db.flush()
    await set_issue_assignees(db, issue, assignee_ids)
    if payload.depends_on_ids and payload.type == IssueType.TASK:
        await set_issue_dependencies(db, issue, payload.depends_on_ids, project.id)
    await db.commit()
    await db.refresh(issue)
    return issue


async def update_issue(db: AsyncSession, issue: Issue, payload: IssueUpdate) -> Issue:
    data = payload.model_dump(
        exclude_unset=True,
        exclude={
            "clear_parent",
            "clear_sprint",
            "clear_assignee",
            "assignee_ids",
            "depends_on_ids",
        },
    )
    if payload.clear_parent:
        issue.parent_id = None
    if payload.clear_sprint:
        issue.sprint_id = None

    next_type = payload.type or issue.type
    if payload.clear_parent:
        next_parent = None
    elif payload.parent_id is not None:
        next_parent = payload.parent_id
    else:
        next_parent = issue.parent_id
    next_sprint = None if payload.clear_sprint else payload.sprint_id if "sprint_id" in data else issue.sprint_id

    if payload.clear_parent or payload.parent_id is not None or payload.type is not None or payload.sprint_id is not None or payload.clear_sprint:
        parent_changed = payload.clear_parent or payload.parent_id is not None
        sprint_changed = payload.clear_sprint or payload.sprint_id is not None
        type_changed = payload.type is not None
        if parent_changed or sprint_changed or type_changed:
            await _validate_parent_and_sprint(
                db, issue.project_id, next_type, next_parent, next_sprint
            )

    assignee_ids_next: list[int] | None = None
    if payload.clear_assignee:
        assignee_ids_next = []
    elif payload.assignee_ids is not None:
        assignee_ids_next = _resolve_assignee_ids(assignee_ids=payload.assignee_ids)
    elif payload.assignee_id is not None:
        assignee_ids_next = [payload.assignee_id]
    elif "assignee_id" in data:
        uid = data.pop("assignee_id")
        assignee_ids_next = [uid] if uid is not None else []

    if "assignee_id" in data:
        data.pop("assignee_id")

    next_start = payload.start_date if "start_date" in data else issue.start_date
    next_due = payload.due_date if "due_date" in data else issue.due_date
    _validate_dates(next_start, next_due)

    if "sprint_id" in data and data["sprint_id"] is not None:
        await get_sprint_for_project(db, issue.project_id, data["sprint_id"])
    if "parent_id" in data and data["parent_id"] is not None:
        if data["parent_id"] == issue.id:
            raise HTTPException(status_code=400, detail="Issue cannot be its own parent")

    for key, value in data.items():
        if key == "title" and isinstance(value, str):
            value = value.strip()
        if key == "labels" and value is None:
            continue
        setattr(issue, key, value)

    if issue.type == IssueType.EPIC:
        issue.story_points = None
        issue.estimate_days = None
        issue.severity = None
        issue.environment = None
        issue.steps_to_reproduce = None
        issue.expected_result = None
        issue.actual_result = None
        issue.sprint_id = None
    elif issue.type == IssueType.STORY:
        issue.epic_color = None
        issue.estimate_days = None
        issue.severity = None
        issue.environment = None
        issue.steps_to_reproduce = None
        issue.expected_result = None
        issue.actual_result = None
        issue.sprint_id = None
    elif issue.type == IssueType.TASK:
        issue.epic_color = None
        issue.story_points = None
        issue.severity = None
        issue.environment = None
        issue.steps_to_reproduce = None
        issue.expected_result = None
        issue.actual_result = None
    elif issue.type == IssueType.BUG:
        issue.epic_color = None
        issue.story_points = None
        issue.estimate_days = None

    if assignee_ids_next is not None:
        _validate_assignees(issue.type, assignee_ids_next)
        await set_issue_assignees(db, issue, assignee_ids_next)

    if payload.depends_on_ids is not None:
        await set_issue_dependencies(db, issue, payload.depends_on_ids, issue.project_id)

    await db.commit()
    await db.refresh(issue)
    return issue


async def rank_issue(
    db: AsyncSession, issue: Issue, payload: IssueRankUpdate
) -> Issue:
    sprint_changed = False
    if payload.clear_sprint:
        sprint_changed = issue.sprint_id is not None
        issue.sprint_id = None
    elif payload.sprint_id is not None:
        await get_sprint_for_project(db, issue.project_id, payload.sprint_id)
        if issue.type not in EXECUTABLE_TYPES:
            raise HTTPException(
                status_code=400,
                detail="Only tasks and bugs can be assigned to a sprint or backlog queue",
            )
        sprint_changed = issue.sprint_id != payload.sprint_id
        issue.sprint_id = payload.sprint_id

    if payload.status is not None:
        issue.status = payload.status

    before_rank: float | None = None
    after_rank: float | None = None
    if payload.before_id is not None:
        before = await get_issue_for_project(db, issue.project_id, payload.before_id)
        before_rank = before.rank
    if payload.after_id is not None:
        after = await get_issue_for_project(db, issue.project_id, payload.after_id)
        after_rank = after.rank

    if payload.before_id is None and payload.after_id is None and sprint_changed:
        issue.rank = await _next_rank(db, issue.project_id, issue.sprint_id)
    else:
        issue.rank = _compute_rank_between(before_rank, after_rank)
    await db.commit()
    await db.refresh(issue)
    return issue


async def soft_delete_issue(db: AsyncSession, issue: Issue, *, reparent: bool = False) -> None:
    kids = await db.execute(
        select(Issue).where(Issue.parent_id == issue.id, _active_filter())
    )
    children = list(kids.scalars().all())
    if children and not reparent:
        raise HTTPException(
            status_code=400,
            detail=f"Issue has {len(children)} child issue(s). Reparent or delete children first.",
        )
    for child in children:
        child.parent_id = issue.parent_id
    issue.deleted_at = datetime.now(timezone.utc)
    await db.commit()


async def list_issues(
    db: AsyncSession,
    project_id: int,
    *,
    sprint_id: int | None = None,
    backlog: bool = False,
    type_: IssueType | None = None,
    status: IssueStatus | None = None,
    assignee_id: int | None = None,
    epic_id: int | None = None,
    search: str | None = None,
) -> list[Issue]:
    stmt = (
        select(Issue)
        .where(Issue.project_id == project_id, _active_filter())
        .order_by(Issue.rank.asc(), Issue.id.asc())
    )
    if backlog:
        stmt = stmt.where(Issue.sprint_id.is_(None))
    elif sprint_id is not None:
        stmt = stmt.where(Issue.sprint_id == sprint_id)
    if type_ is not None:
        stmt = stmt.where(Issue.type == type_)
    if status is not None:
        stmt = stmt.where(Issue.status == status)
    if assignee_id is not None:
        stmt = stmt.where(
            Issue.id.in_(
                select(IssueAssignee.issue_id).where(IssueAssignee.user_id == assignee_id)
            )
            | (Issue.assignee_id == assignee_id)
        )
    if epic_id is not None:
        # direct children of epic, or descendants whose parent is a story under epic
        story_ids_result = await db.execute(
            select(Issue.id).where(
                Issue.project_id == project_id,
                Issue.parent_id == epic_id,
                _active_filter(),
            )
        )
        story_ids = list(story_ids_result.scalars().all())
        if story_ids:
            stmt = stmt.where(
                (Issue.parent_id == epic_id)
                | (Issue.id == epic_id)
                | (Issue.parent_id.in_(story_ids))
            )
        else:
            stmt = stmt.where((Issue.parent_id == epic_id) | (Issue.id == epic_id))
    if search:
        q = f"%{search.strip()}%"
        stmt = stmt.where((Issue.title.ilike(q)) | (Issue.key.ilike(q)))

    result = await db.execute(stmt)
    return list(result.scalars().all())


async def board_for_sprint(
    db: AsyncSession, project_id: int, sprint_id: int | None
) -> BoardRead:
    rows = await list_issues(db, project_id, sprint_id=sprint_id, backlog=sprint_id is None)
    rows = [row for row in rows if row.type in EXECUTABLE_TYPES]
    assignee_map = await issue_assignee_map(db, [row.id for row in rows])
    name_ids = {uid for row in rows for uid in (row.assignee_id, row.reporter_id) if uid}
    for uids in assignee_map.values():
        name_ids.update(uids)
    names = await user_names(db, name_ids)
    dependency_map = await issue_dependency_map(db, [row.id for row in rows])
    commit_count_map = await issue_commit_count_map(db, [row.id for row in rows])
    buckets: dict[IssueStatus, list[IssueRead]] = {status: [] for status in BOARD_STATUS_ORDER}
    for row in rows:
        if row.type == IssueType.EPIC:
            continue
        if row.status not in buckets:
            buckets[IssueStatus.TODO].append(
                await to_issue_read(
                    db,
                    row,
                    names=names,
                    assignee_map=assignee_map,
                    dependency_map=dependency_map,
                    commit_count_map=commit_count_map,
                )
            )
            continue
        buckets[row.status].append(
            await to_issue_read(
                db,
                row,
                names=names,
                assignee_map=assignee_map,
                dependency_map=dependency_map,
                commit_count_map=commit_count_map,
            )
        )
    return BoardRead(
        sprint_id=sprint_id,
        columns=[
            BoardColumnRead(status=status, issues=buckets[status])
            for status in BOARD_STATUS_ORDER
        ],
    )


async def timeline_for_project(db: AsyncSession, project_id: int) -> TimelineRead:
    all_issues = await list_issues(db, project_id)
    epics = [i for i in all_issues if i.type == IssueType.EPIC]
    stories = [i for i in all_issues if i.type == IssueType.STORY]
    executables = [i for i in all_issues if i.type in EXECUTABLE_TYPES]

    stories_by_epic: dict[int | None, list[Issue]] = {}
    for story in stories:
        stories_by_epic.setdefault(story.parent_id, []).append(story)

    executables_by_story: dict[int | None, list[Issue]] = {}
    executables_by_epic: dict[int | None, list[Issue]] = {}
    for item in executables:
        parent = await db.get(Issue, item.parent_id) if item.parent_id else None
        if parent and parent.type == IssueType.STORY:
            executables_by_story.setdefault(parent.id, []).append(item)
        elif parent and parent.type == IssueType.EPIC:
            executables_by_epic.setdefault(parent.id, []).append(item)

    def build_executable_reads(
        items: list[Issue], epic_color: str | None
    ) -> list[TimelineIssueRead]:
        reads: list[TimelineIssueRead] = []
        for item in items:
            reads.append(
                TimelineIssueRead(
                    id=item.id,
                    key=item.key,
                    type=item.type,
                    title=item.title,
                    parent_id=item.parent_id,
                    start_date=item.start_date,
                    due_date=item.due_date,
                    epic_color=epic_color,
                    status=item.status,
                    estimate_days=item.estimate_days,
                    severity=item.severity,
                )
            )
        return reads

    items: list[TimelineIssueRead] = []
    for epic in epics:
        children_stories = stories_by_epic.get(epic.id, [])
        child_reads: list[TimelineIssueRead] = []
        epic_child_starts: list[date] = []
        epic_child_ends: list[date] = []
        if epic.start_date:
            epic_child_starts.append(epic.start_date)
        if epic.due_date:
            epic_child_ends.append(epic.due_date)

        for story in children_stories:
            story_executables = executables_by_story.get(story.id, [])
            exec_reads = build_executable_reads(story_executables, epic.epic_color)
            exec_starts = [e.start_date for e in story_executables if e.start_date]
            exec_ends = [e.due_date for e in story_executables if e.due_date]
            story_start, story_due = _rollup_dates(
                story.start_date, story.due_date, exec_starts, exec_ends
            )
            if story_start:
                epic_child_starts.append(story_start)
            if story_due:
                epic_child_ends.append(story_due)
            child_reads.append(
                TimelineIssueRead(
                    id=story.id,
                    key=story.key,
                    type=story.type,
                    title=story.title,
                    parent_id=story.parent_id,
                    start_date=story_start,
                    due_date=story_due,
                    epic_color=epic.epic_color,
                    status=story.status,
                    children=exec_reads,
                )
            )

        direct_exec = executables_by_epic.get(epic.id, [])
        if direct_exec:
            child_reads.extend(build_executable_reads(direct_exec, epic.epic_color))
            for item in direct_exec:
                if item.start_date:
                    epic_child_starts.append(item.start_date)
                if item.due_date:
                    epic_child_ends.append(item.due_date)

        start, due = _rollup_dates(
            epic.start_date, epic.due_date, epic_child_starts, epic_child_ends
        )
        items.append(
            TimelineIssueRead(
                id=epic.id,
                key=epic.key,
                type=epic.type,
                title=epic.title,
                parent_id=None,
                start_date=start,
                due_date=due,
                epic_color=epic.epic_color,
                status=epic.status,
                children=child_reads,
            )
        )

    sprints_result = await db.execute(
        select(Sprint).where(Sprint.project_id == project_id).order_by(Sprint.start_date.asc().nullslast())
    )
    sprints = list(sprints_result.scalars().all())

    return TimelineRead(
        issues=items,
        sprints=[
            TimelineSprintMarker(
                id=s.id,
                name=s.name,
                start_date=s.start_date,
                end_date=s.end_date,
                status=s.status,
            )
            for s in sprints
        ],
    )


async def add_issue_comment(
    db: AsyncSession, issue: Issue, payload: IssueCommentCreate, author_id: int
) -> IssueComment:
    comment = IssueComment(issue_id=issue.id, author_id=author_id, body=payload.body.strip())
    db.add(comment)
    await db.commit()
    await db.refresh(comment)
    return comment


async def add_issue_attachment(
    db: AsyncSession,
    issue: Issue,
    *,
    filename: str,
    object_key: str,
    content_type: str | None,
    size_bytes: int | None,
    user_id: int,
) -> IssueAttachment:
    item = IssueAttachment(
        issue_id=issue.id,
        filename=filename,
        object_key=object_key,
        content_type=content_type,
        size_bytes=size_bytes,
        uploaded_by=user_id,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


async def list_issue_attachments(db: AsyncSession, issue_id: int) -> list[IssueAttachment]:
    result = await db.execute(
        select(IssueAttachment)
        .where(IssueAttachment.issue_id == issue_id)
        .order_by(IssueAttachment.created_at.desc())
    )
    return list(result.scalars().all())


def to_issue_attachment_read(
    item: IssueAttachment,
    uploader_name: str | None,
) -> IssueAttachmentRead:
    return IssueAttachmentRead(
        id=item.id,
        issue_id=item.issue_id,
        filename=item.filename,
        content_type=item.content_type,
        size_bytes=item.size_bytes,
        uploaded_by=item.uploaded_by,
        uploader_name=uploader_name,
        created_at=item.created_at,
    )


async def get_issue_attachment(
    db: AsyncSession, issue_id: int, attachment_id: int
) -> IssueAttachment:
    item = await db.get(IssueAttachment, attachment_id)
    if item is None or item.issue_id != issue_id:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return item


async def delete_issue_attachment(db: AsyncSession, item: IssueAttachment) -> None:
    await db.delete(item)
    await db.commit()
