"""Issue APIs for managed delivery projects (Epics / Stories / Tasks / Bugs)."""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    assert_can_manage_project,
    assert_project_access,
    get_current_user,
    is_project_manager,
)
from app.core.db import get_db
from app.models.entities import Issue, IssueStatus, IssueType, Project, User
from app.schemas.common import (
    BoardColumnRead,
    BoardRead,
    DevelopmentActivityLinkRequest,
    DevelopmentActivityRead,
    GitHubIssueListRead,
    IssueAttachmentRead,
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
    EXECUTABLE_TYPES,
    add_issue_attachment,
    add_issue_comment,
    board_for_sprint,
    compute_progress_metrics,
    create_issue,
    delete_issue_attachment,
    expand_issue_ancestors,
    get_issue_attachment,
    get_issue_for_project,
    issue_assignee_map,
    issue_commit_count_map,
    list_issue_attachments,
    list_issues,
    member_forbidden_status_change,
    rank_issue,
    soft_delete_issue,
    timeline_for_project,
    to_issue_attachment_read,
    to_issue_read,
    update_issue,
    user_is_issue_assignee,
    user_names,
)
from app.services.github import list_github_issues, resolve_project_repository
from app.services.storage import delete_object, get_object_bytes, upload_issue_attachment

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


@router.get("/from-github", response_model=GitHubIssueListRead)
async def get_github_issues_for_project(
    project_id: int,
    page: int = Query(1, ge=1),
    per_page: int = Query(30, ge=1, le=50),
    state: str = Query("all", pattern="^(open|closed|all)$"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GitHubIssueListRead:
    await assert_project_access(project_id, current_user, db)
    project = await get_required(db, Project, project_id)
    repo = await resolve_project_repository(db, project)
    items, has_more, full_name = await list_github_issues(
        db, repo.id, page=page, per_page=per_page, state=state
    )
    numbers = [item.number for item in items]
    imported: set[int] = set()
    if numbers:
        found = await db.execute(
            select(Issue.github_issue_number).where(
                Issue.project_id == project_id,
                Issue.github_issue_number.in_(numbers),
                Issue.deleted_at.is_(None),
            )
        )
        imported = {int(n) for n in found.scalars().all() if n}
    return GitHubIssueListRead(
        items=[item.model_copy(update={"imported": item.number in imported}) for item in items],
        repository_full_name=full_name,
        page=page,
        per_page=per_page,
        has_more=has_more,
    )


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


_MAX_ISSUE_ATTACHMENT_BYTES = 15 * 1024 * 1024


def _content_disposition(filename: str, *, inline: bool) -> str:
    safe = filename.replace('"', "").replace("\r", " ").replace("\n", " ").strip() or "attachment"
    kind = "inline" if inline else "attachment"
    return f'{kind}; filename="{safe}"'


def _is_inline_preview(content_type: str | None, filename: str) -> bool:
    lower = (content_type or "").lower()
    name = filename.lower()
    return lower.startswith("image/") or name.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"))


@router.get("/{issue_id}/attachments", response_model=list[IssueAttachmentRead])
async def get_attachments(
    project_id: int,
    issue_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[IssueAttachmentRead]:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    items = await list_issue_attachments(db, issue.id)
    names = await user_names(db, {item.uploaded_by for item in items})
    return [to_issue_attachment_read(item, names.get(item.uploaded_by)) for item in items]


@router.post("/{issue_id}/attachments", response_model=IssueAttachmentRead)
async def upload_attachment(
    project_id: int,
    issue_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> IssueAttachmentRead:
    await assert_project_access(project_id, current_user, db)
    issue = await get_issue_for_project(db, project_id, issue_id)
    if issue.type not in EXECUTABLE_TYPES:
        raise HTTPException(status_code=400, detail="Attachments can only be added to tasks and bugs")
    project = await get_required(db, Project, project_id)
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > _MAX_ISSUE_ATTACHMENT_BYTES:
        raise HTTPException(status_code=400, detail="File is larger than 15 MB")
    filename = (file.filename or "attachment").strip() or "attachment"
    object_key = upload_issue_attachment(
        project_no=project.project_no,
        issue_key=issue.key,
        filename=filename,
        data=data,
        content_type=file.content_type,
    )
    item = await add_issue_attachment(
        db,
        issue,
        filename=filename,
        object_key=object_key,
        content_type=file.content_type,
        size_bytes=len(data),
        user_id=current_user.id,
    )
    return to_issue_attachment_read(item, current_user.name)


@router.get("/{issue_id}/attachments/{attachment_id}/content")
async def download_attachment(
    project_id: int,
    issue_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await assert_project_access(project_id, current_user, db)
    await get_issue_for_project(db, project_id, issue_id)
    item = await get_issue_attachment(db, issue_id, attachment_id)
    data, stored_type = get_object_bytes(item.object_key)
    media_type = item.content_type or stored_type or "application/octet-stream"
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": _content_disposition(
                item.filename,
                inline=_is_inline_preview(media_type, item.filename),
            )
        },
    )


@router.delete("/{issue_id}/attachments/{attachment_id}", response_model=MessageResponse)
async def remove_attachment(
    project_id: int,
    issue_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await assert_project_access(project_id, current_user, db)
    await get_issue_for_project(db, project_id, issue_id)
    item = await get_issue_attachment(db, issue_id, attachment_id)
    if item.uploaded_by != current_user.id and not await is_project_manager(project_id, current_user, db):
        raise HTTPException(status_code=403, detail="You can only remove attachments you uploaded")
    object_key = item.object_key
    await delete_issue_attachment(db, item)
    delete_object(object_key)
    return MessageResponse(message="Attachment removed")
