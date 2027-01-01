"""Release APIs — project-scoped software versions linked to epics and Reports."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    assert_can_manage_project,
    assert_can_manage_report_library,
    assert_project_access,
    deny_intern,
    get_current_user,
)
from app.core.db import get_db
from app.models.entities import Project, User
from app.schemas.common import (
    MessageResponse,
    ReleaseCreate,
    ReleaseDetailRead,
    ReleaseEpicLink,
    ReleaseFolderBind,
    ReleaseListItemRead,
    ReleaseNotesDraftRead,
    ReleasePublishRequest,
    ReleaseUpdate,
)
from app.services.crud import get_required
from app.services.releases import (
    assert_managed_project,
    bind_release_folder,
    create_release,
    delete_release,
    draft_release_notes,
    get_release_detail,
    link_epic,
    list_releases,
    publish_release,
    unbind_release_folder,
    unlink_epic,
    update_release,
)

router = APIRouter(
    prefix="/projects/{project_id}/releases",
    tags=["releases"],
    dependencies=[Depends(deny_intern)],
)


async def _load_managed_project(
    project_id: int,
    current_user: User,
    db: AsyncSession,
) -> Project:
    await assert_project_access(project_id, current_user, db)
    project = await get_required(db, Project, project_id)
    await assert_managed_project(project)
    return project


@router.get("", response_model=list[ReleaseListItemRead])
async def get_releases(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReleaseListItemRead]:
    await _load_managed_project(project_id, current_user, db)
    return await list_releases(db, project_id)


@router.post("", response_model=ReleaseDetailRead)
async def post_release(
    project_id: int,
    payload: ReleaseCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can create releases",
    )
    return await create_release(db, project, payload, current_user)


@router.get("/{release_id}", response_model=ReleaseDetailRead)
async def get_release(
    project_id: int,
    release_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    await _load_managed_project(project_id, current_user, db)
    return await get_release_detail(db, project_id, release_id)


@router.patch("/{release_id}", response_model=ReleaseDetailRead)
async def patch_release(
    project_id: int,
    release_id: int,
    payload: ReleaseUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can update releases",
    )
    return await update_release(db, project, release_id, payload, current_user)


@router.delete("/{release_id}", response_model=MessageResponse)
async def remove_release(
    project_id: int,
    release_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can delete releases",
    )
    await delete_release(db, project_id, release_id)
    return MessageResponse(message="Release deleted")


@router.post("/{release_id}/epics", response_model=ReleaseDetailRead)
async def post_release_epic(
    project_id: int,
    release_id: int,
    payload: ReleaseEpicLink,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can link release epics",
    )
    return await link_epic(db, project, release_id, payload.epic_id)


@router.delete("/{release_id}/epics/{epic_id}", response_model=ReleaseDetailRead)
async def remove_release_epic(
    project_id: int,
    release_id: int,
    epic_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can unlink release epics",
    )
    return await unlink_epic(db, project_id, release_id, epic_id)


@router.post("/{release_id}/folder", response_model=ReleaseDetailRead)
async def post_release_folder(
    project_id: int,
    release_id: int,
    payload: ReleaseFolderBind,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    try:
        await assert_can_manage_report_library(project_id, current_user, db)
    except HTTPException:
        raise HTTPException(
            status_code=403,
            detail="Only the project team lead or an admin can link a Reports folder",
        ) from None
    return await bind_release_folder(db, project, release_id, payload, current_user)


@router.delete("/{release_id}/folder", response_model=ReleaseDetailRead)
async def remove_release_folder(
    project_id: int,
    release_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    try:
        await assert_can_manage_report_library(project_id, current_user, db)
    except HTTPException:
        raise HTTPException(
            status_code=403,
            detail="Only the project team lead or an admin can unlink a Reports folder",
        ) from None
    return await unbind_release_folder(db, project.id, release_id)


@router.post("/{release_id}/notes/generate", response_model=ReleaseNotesDraftRead)
async def generate_release_notes(
    project_id: int,
    release_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseNotesDraftRead:
    await _load_managed_project(project_id, current_user, db)
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can generate release notes",
    )
    markdown, existing = await draft_release_notes(db, project_id, release_id)
    return ReleaseNotesDraftRead(markdown=markdown, existing_notes=existing)


@router.post("/{release_id}/publish", response_model=ReleaseDetailRead)
async def post_publish_release(
    project_id: int,
    release_id: int,
    payload: ReleasePublishRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReleaseDetailRead:
    project = await _load_managed_project(project_id, current_user, db)
    try:
        await assert_can_manage_report_library(project_id, current_user, db)
    except HTTPException:
        raise HTTPException(
            status_code=403,
            detail="Only the project team lead or an admin can publish a release",
        ) from None
    body = payload or ReleasePublishRequest()
    return await publish_release(
        db,
        project,
        release_id,
        current_user,
        generate_notes_doc=body.generate_notes_doc,
    )
