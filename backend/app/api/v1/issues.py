"""Issue APIs for managed delivery projects (Epics / Stories / Tasks / Bugs)."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    assert_can_manage_project,
    assert_project_access,
    get_current_user,
    is_project_manager,
)
from app.core.db import get_db
from app.models.entities import IssueStatus, IssueType, Project, User
from app.schemas.common import (
    BoardColumnRead,
    BoardRead,
    DevelopmentActivityLinkRequest,
    DevelopmentActivityRead,
    IssueCommentCreate,
    IssueCommentRead,
    IssueCreate,
    IssueRankUpdate,
    IssueRead,
    IssueUpdate,
    MessageResponse,
    TimelineRead,
)
from app.services.crud import get_required
from app.services.development_activities import link_commits, list_activities, unlink_activity
from app.services.issues import (
    add_issue_comment,
    board_for_sprint,
    compute_progress_metrics,
    create_issue,
    expand_issue_ancestors,
    get_issue_for_project,
    issue_assignee_map,
    issue_commit_count_map,
    list_issues,
    member_forbidden_status_change,
    rank_issue,
    soft_delete_issue,
    timeline_for_project,
    to_issue_read,
    update_issue,
    user_is_issue_assignee,
    user_names,
)

router = APIRouter(prefix="/projects/{project_id}/issues", tags=["issues"])

_MEMBER_ISSUE_PATCH = {"status"}


def _assigned_to(issue: IssueRead, user_id: int) -> bool:
    if issue.assignee_id == user_id:
        return True
    return user_id in (issue.assignee_ids or [])


@router.get("/board", response_model=BoardRead)
async def get_board(
    project_id: int,
    sprint_id: int | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BoardRead:
    await assert_project_access(project_id, current_user, db)
    board = await board_for_sprint(db, project_id, sprint_id)
    if await is_project_manager(project_id, current_user, db):
        return board
    uid = current_user.id
    return BoardRead(
        sprint_id=board.sprint_id,
        columns=[
            BoardColumnRead(
                status=column.status,
                issues=[issue for issue in column.issues if _assigned_to(issue, uid)],
            )
            for column in board.columns
        ],
    )


@router.get("/timeline", response_model=TimelineRead)
async def get_timeline(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimelineRead:
    await assert_project_access(project_id, current_user, db)
    timeline = await timeline_for_project(db, project_id)
    if await is_project_manager(project_id, current_user, db):
        return timeline
    assigned = await list_issues(db, project_id, assignee_id=current_user.id)
    keep = {row.id for row in await expand_issue_ancestors(db, project_id, assigned)}

    def prune(nodes: list):
        kept = []
        for node in nodes:
            children = prune(node.children)
            if node.id in keep or children:
                kept.append(node.model_copy(update={"children": children}))
        return kept

    return timeline.model_copy(update={"issues": prune(timeline.issues)})


@router.get("", response_model=list[IssueRead])
async def get_issues(
    project_id: int,
    sprint_id: int | None = None,
    backlog: bool = Query(False),
    type: IssueType | None = None,
    status: IssueStatus | None = None,
    assignee_id: int | None = None,
    epic_id: int | None = None,
    search: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[IssueRead]:
    await assert_project_access(project_id, current_user, db)
    effective_assignee = assignee_id
    manager = await is_project_manager(project_id, current_user, db)
    if not manager:
        effective_assignee = current_user.id
    rows = await list_issues(
        db,
        project_id,
        sprint_id=sprint_id,
        backlog=backlog,
        type_=type,
        status=status,
        assignee_id=effective_assignee,
        epic_id=epic_id,
        search=search,
    )
    if not manager:
        rows = await expand_issue_ancestors(db, project_id, rows)
    progress_map = compute_progress_metrics(rows)
    assignee_map = await issue_assignee_map(db, [row.id for row in rows])
    name_ids = {uid for row in rows for uid in (row.assignee_id, row.reporter_id) if uid}
    for uids in assignee_map.values():
        name_ids.update(uids)
    names = await user_names(db, name_ids)
    commit_count_map = await issue_commit_count_map(db, [row.id for row in rows])
    return [
        await to_issue_read(
            db,
            row,
            names=names,
            assignee_map=assignee_map,
            progress_map=progress_map,
            commit_count_map=commit_count_map,
        )
        for row in rows
    ]


@router.post("", response_model=IssueRead)
async def post_issue(
    project_id: int,
    payload: IssueCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueRead:
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can create issues",
    )
    project = await get_required(db, Project, project_id)
    issue = await create_issue(db, project, payload, current_user.id)
    return await to_issue_read(db, issue, include_children=True)


@router.get("/{issue_id}", response_model=IssueRead)
async def get_issue(
    project_id: int,
    issue_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueRead:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    return await to_issue_read(db, issue, include_children=True, include_comments=True)


@router.patch("/{issue_id}", response_model=IssueRead)
async def patch_issue(
    project_id: int,
    issue_id: int,
    payload: IssueUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueRead:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    if not await is_project_manager(project_id, current_user, db):
        if not await user_is_issue_assignee(db, issue, current_user.id):
            raise HTTPException(status_code=403, detail="You can only update issues assigned to you")
        extra = set(payload.model_dump(exclude_unset=True)) - _MEMBER_ISSUE_PATCH
        if extra:
            raise HTTPException(
                status_code=403,
                detail="You can only update status on issues assigned to you",
            )
        if member_forbidden_status_change(issue.status, payload.status):
            raise HTTPException(
                status_code=403,
                detail="Only the project team lead or an admin can close or reopen issues",
            )
    issue = await update_issue(db, issue, payload)
    return await to_issue_read(db, issue, include_children=True, include_comments=True)


@router.patch("/{issue_id}/rank", response_model=IssueRead)
async def patch_issue_rank(
    project_id: int,
    issue_id: int,
    payload: IssueRankUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueRead:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    if not await is_project_manager(project_id, current_user, db):
        if not await user_is_issue_assignee(db, issue, current_user.id):
            raise HTTPException(status_code=403, detail="You can only move issues assigned to you")
        if member_forbidden_status_change(issue.status, payload.status):
            raise HTTPException(
                status_code=403,
                detail="Only the project team lead or an admin can close or reopen issues",
            )
    issue = await rank_issue(db, issue, payload)
    return await to_issue_read(db, issue)


@router.delete("/{issue_id}", response_model=MessageResponse)
async def delete_issue(
    project_id: int,
    issue_id: int,
    reparent: bool = Query(False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can delete issues",
    )
    issue = await get_issue_for_project(db, project_id, issue_id)
    await soft_delete_issue(db, issue, reparent=reparent)
    return MessageResponse(message="Issue deleted")


@router.post("/{issue_id}/comments", response_model=IssueCommentRead)
async def post_comment(
    project_id: int,
    issue_id: int,
    payload: IssueCommentCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueCommentRead:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    comment = await add_issue_comment(db, issue, payload, current_user.id)
    return IssueCommentRead(
        id=comment.id,
        issue_id=comment.issue_id,
        author_id=comment.author_id,
        author_name=current_user.name,
        body=comment.body,
        created_at=comment.created_at,
    )


@router.get("/{issue_id}/development-activities", response_model=list[DevelopmentActivityRead])
async def get_development_activities(
    project_id: int,
    issue_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DevelopmentActivityRead]:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    return await list_activities(db, issue)


@router.post("/{issue_id}/development-activities", response_model=list[DevelopmentActivityRead])
async def post_development_activities(
    project_id: int,
    issue_id: int,
    payload: DevelopmentActivityLinkRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DevelopmentActivityRead]:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    if not await is_project_manager(project_id, current_user, db):
        if not await user_is_issue_assignee(db, issue, current_user.id):
            raise HTTPException(
                status_code=403,
                detail="You can only link commits on issues assigned to you",
            )
    return await link_commits(
        db,
        issue,
        repository_id=payload.repository_id,
        shas=payload.shas,
        linked_by=current_user.id,
        ref=payload.ref,
    )


@router.delete("/{issue_id}/development-activities/{activity_id}", response_model=MessageResponse)
async def delete_development_activity(
    project_id: int,
    issue_id: int,
    activity_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await assert_project_access(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can unlink commits",
    )
    issue = await get_issue_for_project(db, project_id, issue_id)
    await unlink_activity(db, issue, activity_id)
    return MessageResponse(message="Development activity unlinked")
