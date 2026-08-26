"""Project release coordination — versions, epic links, Reports folder join."""

from __future__ import annotations

import re
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    Issue,
    IssueStatus,
    IssueType,
    Project,
    ProjectReportDocument,
    ProjectReportType,
    Release,
    ReleaseEpic,
    ReleaseStatus,
    User,
)
from app.schemas.common import (
    ReleaseCreate,
    ReleaseDetailRead,
    ReleaseDocumentRead,
    ReleaseEpicRead,
    ReleaseIssueRollupRead,
    ReleaseListItemRead,
    ReleaseUpdate,
)
from app.services.issues import EXECUTABLE_TYPES, compute_progress_metrics
from app.services.storage import upload_project_report_file

FORWARD_TRANSITIONS: dict[ReleaseStatus, set[ReleaseStatus]] = {
    ReleaseStatus.PLANNED: {ReleaseStatus.IN_PROGRESS},
    ReleaseStatus.IN_PROGRESS: {ReleaseStatus.RELEASED},
    ReleaseStatus.RELEASED: {ReleaseStatus.ARCHIVED, ReleaseStatus.IN_PROGRESS},
    ReleaseStatus.ARCHIVED: set(),
}

_STATUS_SORT = {
    ReleaseStatus.IN_PROGRESS: 0,
    ReleaseStatus.PLANNED: 1,
    ReleaseStatus.RELEASED: 2,
    ReleaseStatus.ARCHIVED: 3,
}

_FEATURE_LABELS = {"feature", "feat", "enhancement"}
_FIX_LABELS = {"fix", "bug", "bugfix", "hotfix"}
_CHORE_LABELS = {"chore", "maintenance", "deps"}


def _norm_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.strip().lower())


def folder_matches_version(folder_name: str, version: str) -> bool:
    name = _norm_name(folder_name)
    version_key = _norm_name(version)
    bare = version_key[1:] if version_key.startswith("v") and len(version_key) > 1 else version_key
    return name in {version_key, bare, f"release{version_key}", f"release{bare}"}


def _is_release_root_folder(name: str) -> bool:
    return _norm_name(name) == "release"


async def assert_managed_project(project: Project) -> None:
    if not project.is_managed_project:
        raise HTTPException(status_code=400, detail="Releases are only available on managed projects")


async def _get_release_for_project(db: AsyncSession, project_id: int, release_id: int) -> Release:
    row = await db.get(Release, release_id)
    if not row or row.project_id != project_id:
        raise HTTPException(status_code=404, detail="Release not found")
    return row


async def _load_project_issues(db: AsyncSession, project_id: int) -> list[Issue]:
    result = await db.execute(
        select(Issue).where(Issue.project_id == project_id, Issue.deleted_at.is_(None))
    )
    return list(result.scalars().all())


async def _load_links(db: AsyncSession, release_ids: list[int]) -> dict[int, list[int]]:
    if not release_ids:
        return {}
    result = await db.execute(select(ReleaseEpic).where(ReleaseEpic.release_id.in_(release_ids)))
    linked: dict[int, list[int]] = {rid: [] for rid in release_ids}
    for row in result.scalars().all():
        linked.setdefault(row.release_id, []).append(row.epic_id)
    return linked


async def _load_report_types(
    db: AsyncSession, project_id: int
) -> tuple[list[ProjectReportType], dict[int, list[ProjectReportDocument]]]:
    types_result = await db.execute(
        select(ProjectReportType).where(ProjectReportType.project_id == project_id)
    )
    types = list(types_result.scalars().all())
    if not types:
        return [], {}
    docs_result = await db.execute(
        select(ProjectReportDocument)
        .where(ProjectReportDocument.report_type_id.in_([item.id for item in types]))
        .order_by(ProjectReportDocument.created_at.desc())
    )
    by_type: dict[int, list[ProjectReportDocument]] = {item.id: [] for item in types}
    for doc in docs_result.scalars().all():
        by_type.setdefault(doc.report_type_id, []).append(doc)
    return types, by_type


def _match_folder(
    types: list[ProjectReportType], version: str
) -> ProjectReportType | None:
    by_id = {item.id: item for item in types}
    matches = [item for item in types if folder_matches_version(item.name, version)]
    if not matches:
        return None

    def score(item: ProjectReportType) -> tuple[int, int]:
        parent = by_id.get(item.parent_id) if item.parent_id else None
        under_release = 0 if parent and _is_release_root_folder(parent.name) else 1
        return (under_release, item.id)

    return min(matches, key=score)


def _epic_summaries(
    epic_ids: list[int],
    issues_by_id: dict[int, Issue],
    metrics: dict[int, tuple[int, int, int]],
) -> list[ReleaseEpicRead]:
    rows: list[ReleaseEpicRead] = []
    for epic_id in epic_ids:
        epic = issues_by_id.get(epic_id)
        if not epic or epic.type != IssueType.EPIC:
            continue
        total, done, pct = metrics.get(epic.id, (0, 0, 0))
        rows.append(
            ReleaseEpicRead(
                id=epic.id,
                key=epic.key,
                title=epic.title,
                status=epic.status,
                epic_color=epic.epic_color,
                child_count=total,
                child_done_count=done,
                progress_percent=pct,
            )
        )
    return rows


def _rollup_progress(epics: list[ReleaseEpicRead]) -> tuple[int, int, int]:
    total = sum(item.child_count for item in epics)
    done = sum(item.child_done_count for item in epics)
    pct = round((done / total) * 100) if total else 0
    return total, done, pct


def _descendant_issues(
    epic: Issue,
    all_issues: list[Issue],
) -> list[Issue]:
    by_parent: dict[int | None, list[Issue]] = {}
    for row in all_issues:
        by_parent.setdefault(row.parent_id, []).append(row)
    descendants: list[Issue] = []
    for child in by_parent.get(epic.id, []):
        if child.type == IssueType.EPIC:
            continue
        descendants.append(child)
        if child.type == IssueType.STORY:
            descendants.extend(
                grandchild
                for grandchild in by_parent.get(child.id, [])
                if grandchild.type in EXECUTABLE_TYPES
            )
    return descendants


def _issue_bucket(issue: Issue) -> str:
    labels = [str(label).strip().lower() for label in (issue.labels or [])]
    if issue.type == IssueType.BUG or any(
        label in _FIX_LABELS or "fix" in label or "bug" in label for label in labels
    ):
        return "Fix"
    if any(label in _CHORE_LABELS or "chore" in label for label in labels):
        return "Chore"
    if any(label in _FEATURE_LABELS or "feature" in label for label in labels):
        return "Feature"
    return "Feature"


def generate_notes_markdown(version: str, issues: list[Issue]) -> str:
    grouped: dict[str, list[Issue]] = {"Feature": [], "Fix": [], "Chore": []}
    for issue in issues:
        grouped[_issue_bucket(issue)].append(issue)

    lines = [f"# Release {version}", ""]
    any_items = False
    for heading in ("Feature", "Fix", "Chore"):
        items = grouped[heading]
        if not items:
            continue
        any_items = True
        lines.append(f"## {heading}")
        lines.append("")
        for issue in items:
            lines.append(f"- **{issue.key}**: {issue.title}")
        lines.append("")
    if not any_items:
        lines.append("No linked issues yet.")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def _to_list_item(
    row: Release,
    epics: list[ReleaseEpicRead],
    folder: ProjectReportType | None,
    documents: list[ProjectReportDocument],
) -> ReleaseListItemRead:
    total, done, pct = _rollup_progress(epics)
    return ReleaseListItemRead(
        id=row.id,
        project_id=row.project_id,
        version=row.version,
        status=row.status,
        target_date=row.target_date,
        released_at=row.released_at,
        description=row.description,
        created_by=row.created_by,
        created_at=row.created_at,
        updated_at=row.updated_at,
        progress_percent=pct,
        child_count=total,
        child_done_count=done,
        issue_count=total,
        document_count=len(documents),
        report_folder_id=folder.id if folder else None,
        report_folder_name=folder.name if folder else None,
        epics=epics,
    )


def _append_history(
    row: Release,
    *,
    from_status: ReleaseStatus,
    to_status: ReleaseStatus,
    user_id: int,
    note: str | None = None,
) -> None:
    history = list(row.status_history or [])
    history.append(
        {
            "from": from_status.value,
            "to": to_status.value,
            "at": datetime.now(UTC).isoformat(),
            "by": user_id,
            "note": note,
        }
    )
    row.status_history = history


def apply_status_transition(
    row: Release,
    new_status: ReleaseStatus,
    user_id: int,
) -> None:
    if new_status == row.status:
        return
    allowed = FORWARD_TRANSITIONS.get(row.status, set())
    if new_status not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot move a {row.status.value} release to {new_status.value}",
        )
    note = None
    if row.status == ReleaseStatus.RELEASED and new_status == ReleaseStatus.IN_PROGRESS:
        note = "reopen"
    _append_history(row, from_status=row.status, to_status=new_status, user_id=user_id, note=note)
    row.status = new_status
    if new_status == ReleaseStatus.RELEASED:
        row.released_at = datetime.now(UTC)
    row.updated_at = datetime.now(UTC)


async def _assert_unique_version(
    db: AsyncSession,
    project_id: int,
    version: str,
    exclude_id: int | None = None,
) -> None:
    stmt = select(Release).where(Release.project_id == project_id, Release.version == version)
    if exclude_id is not None:
        stmt = stmt.where(Release.id != exclude_id)
    existing = await db.execute(stmt)
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="A release with this version already exists")


async def _resolve_epic(db: AsyncSession, project_id: int, epic_id: int) -> Issue:
    epic = await db.get(Issue, epic_id)
    if (
        not epic
        or epic.project_id != project_id
        or epic.deleted_at is not None
        or epic.type != IssueType.EPIC
    ):
        raise HTTPException(status_code=400, detail="Epic not found in this project")
    return epic


async def list_releases(db: AsyncSession, project_id: int) -> list[ReleaseListItemRead]:
    result = await db.execute(
        select(Release).where(Release.project_id == project_id).order_by(Release.id.desc())
    )
    rows = list(result.scalars().all())
    if not rows:
        return []

    all_issues = await _load_project_issues(db, project_id)
    issues_by_id = {item.id: item for item in all_issues}
    metrics = compute_progress_metrics(all_issues)
    links = await _load_links(db, [row.id for row in rows])
    types, docs_by_type = await _load_report_types(db, project_id)

    items: list[ReleaseListItemRead] = []
    for row in rows:
        epics = _epic_summaries(links.get(row.id, []), issues_by_id, metrics)
        folder = _match_folder(types, row.version)
        documents = docs_by_type.get(folder.id, []) if folder else []
        items.append(_to_list_item(row, epics, folder, documents))

    items.sort(
        key=lambda item: (
            _STATUS_SORT.get(item.status, 9),
            -(item.target_date.toordinal() if item.target_date else 0),
            -(int(item.released_at.timestamp()) if item.released_at else 0),
            -item.id,
        )
    )
    return items


async def get_release_detail(
    db: AsyncSession, project_id: int, release_id: int
) -> ReleaseDetailRead:
    row = await _get_release_for_project(db, project_id, release_id)
    all_issues = await _load_project_issues(db, project_id)
    issues_by_id = {item.id: item for item in all_issues}
    metrics = compute_progress_metrics(all_issues)
    links = await _load_links(db, [row.id])
    epic_ids = links.get(row.id, [])
    epics = _epic_summaries(epic_ids, issues_by_id, metrics)
    types, docs_by_type = await _load_report_types(db, project_id)
    folder = _match_folder(types, row.version)
    documents = docs_by_type.get(folder.id, []) if folder else []

    rolled: list[ReleaseIssueRollupRead] = []
    seen: set[int] = set()
    for epic_id in epic_ids:
        epic = issues_by_id.get(epic_id)
        if not epic:
            continue
        for issue in _descendant_issues(epic, all_issues):
            if issue.id in seen:
                continue
            seen.add(issue.id)
            rolled.append(
                ReleaseIssueRollupRead(
                    id=issue.id,
                    key=issue.key,
                    title=issue.title,
                    type=issue.type,
                    status=issue.status,
                    labels=list(issue.labels or []),
                    epic_id=epic.id,
                    epic_title=epic.title,
                    epic_key=epic.key,
                )
            )

    summary = _to_list_item(row, epics, folder, documents)
    return ReleaseDetailRead(
        **summary.model_dump(),
        release_notes=row.release_notes,
        status_history=list(row.status_history or []),
        issues=rolled,
        documents=[
            ReleaseDocumentRead(
                id=doc.id,
                title=doc.title,
                filename=doc.filename,
                content_type=doc.content_type,
                created_at=doc.created_at,
            )
            for doc in documents
        ],
    )


async def create_release(
    db: AsyncSession,
    project: Project,
    payload: ReleaseCreate,
    current_user: User,
) -> ReleaseDetailRead:
    version = payload.version.strip()
    if not version:
        raise HTTPException(status_code=400, detail="Version is required")
    await _assert_unique_version(db, project.id, version)

    row = Release(
        project_id=project.id,
        version=version,
        status=ReleaseStatus.PLANNED,
        target_date=payload.target_date,
        description=(payload.description.strip() if payload.description else None),
        release_notes=(payload.release_notes.strip() if payload.release_notes else None),
        status_history=[],
        created_by=current_user.id,
    )
    db.add(row)
    await db.flush()

    for epic_id in payload.epic_ids:
        await _resolve_epic(db, project.id, epic_id)
        db.add(ReleaseEpic(release_id=row.id, epic_id=epic_id))

    await db.commit()
    return await get_release_detail(db, project.id, row.id)


async def update_release(
    db: AsyncSession,
    project: Project,
    release_id: int,
    payload: ReleaseUpdate,
    current_user: User,
) -> ReleaseDetailRead:
    row = await _get_release_for_project(db, project.id, release_id)
    data = payload.model_dump(exclude_unset=True)

    if "version" in data and data["version"] is not None:
        version = data["version"].strip()
        if not version:
            raise HTTPException(status_code=400, detail="Version is required")
        await _assert_unique_version(db, project.id, version, exclude_id=row.id)
        row.version = version

    if payload.clear_target_date:
        row.target_date = None
    elif "target_date" in data:
        row.target_date = data["target_date"]

    if "description" in data:
        value = data["description"]
        row.description = value.strip() if isinstance(value, str) and value.strip() else None

    if "release_notes" in data:
        value = data["release_notes"]
        row.release_notes = value if isinstance(value, str) else None

    if "status" in data and data["status"] is not None:
        apply_status_transition(row, data["status"], current_user.id)

    row.updated_at = datetime.now(UTC)
    await db.commit()
    return await get_release_detail(db, project.id, row.id)


async def delete_release(db: AsyncSession, project_id: int, release_id: int) -> None:
    row = await _get_release_for_project(db, project_id, release_id)
    await db.delete(row)
    await db.commit()


async def link_epic(
    db: AsyncSession, project: Project, release_id: int, epic_id: int
) -> ReleaseDetailRead:
    row = await _get_release_for_project(db, project.id, release_id)
    await _resolve_epic(db, project.id, epic_id)
    existing = await db.execute(
        select(ReleaseEpic).where(
            ReleaseEpic.release_id == row.id, ReleaseEpic.epic_id == epic_id
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Epic is already linked to this release")
    db.add(ReleaseEpic(release_id=row.id, epic_id=epic_id))
    row.updated_at = datetime.now(UTC)
    await db.commit()
    return await get_release_detail(db, project.id, row.id)


async def unlink_epic(
    db: AsyncSession, project_id: int, release_id: int, epic_id: int
) -> ReleaseDetailRead:
    row = await _get_release_for_project(db, project_id, release_id)
    result = await db.execute(
        select(ReleaseEpic).where(
            ReleaseEpic.release_id == row.id, ReleaseEpic.epic_id == epic_id
        )
    )
    link = result.scalar_one_or_none()
    if not link:
        raise HTTPException(status_code=404, detail="Epic is not linked to this release")
    await db.delete(link)
    row.updated_at = datetime.now(UTC)
    await db.commit()
    return await get_release_detail(db, project_id, row.id)


async def draft_release_notes(
    db: AsyncSession, project_id: int, release_id: int
) -> tuple[str, str | None]:
    detail = await get_release_detail(db, project_id, release_id)
    all_issues = await _load_project_issues(db, project_id)
    issues_by_id = {item.id: item for item in all_issues}
    issues = [issues_by_id[item.id] for item in detail.issues if item.id in issues_by_id]
    return generate_notes_markdown(detail.version, issues), detail.release_notes


async def _find_or_create_release_folder(
    db: AsyncSession,
    project: Project,
    version: str,
    current_user: User,
) -> ProjectReportType:
    types, _ = await _load_report_types(db, project.id)
    existing = _match_folder(types, version)
    if existing:
        return existing

    roots = [item for item in types if item.parent_id is None]
    release_root = next((item for item in roots if _is_release_root_folder(item.name)), None)
    if release_root is None:
        release_root = ProjectReportType(
            project_id=project.id,
            parent_id=None,
            name="Release",
            description="Software release artifacts",
            created_by=current_user.id,
        )
        db.add(release_root)
        await db.flush()

    folder = ProjectReportType(
        project_id=project.id,
        parent_id=release_root.id,
        name=version,
        description=f"Artifacts for release {version}",
        created_by=current_user.id,
    )
    db.add(folder)
    await db.flush()
    return folder


async def _write_notes_document(
    db: AsyncSession,
    project: Project,
    release: Release,
    folder: ProjectReportType,
    current_user: User,
) -> ProjectReportDocument:
    body = (release.release_notes or "").strip() or f"# Release {release.version}\n"
    filename = f"Release notes {release.version}.md"
    object_key = upload_project_report_file(
        project_no=project.project_no,
        report_type_slug=folder.name,
        kind="completed",
        filename=filename,
        data=body.encode("utf-8"),
        content_type="text/markdown",
    )
    document = ProjectReportDocument(
        project_id=project.id,
        report_type_id=folder.id,
        title=f"Release notes {release.version}",
        filename=filename,
        object_key=object_key,
        content_type="text/markdown",
        uploaded_by=current_user.id,
    )
    db.add(document)
    await db.flush()
    return document


async def publish_release(
    db: AsyncSession,
    project: Project,
    release_id: int,
    current_user: User,
    *,
    generate_notes_doc: bool = True,
) -> ReleaseDetailRead:
    row = await _get_release_for_project(db, project.id, release_id)
    if row.status == ReleaseStatus.RELEASED:
        raise HTTPException(status_code=400, detail="Release is already published")
    if row.status == ReleaseStatus.ARCHIVED:
        raise HTTPException(status_code=400, detail="Archived releases cannot be published")
    if row.status != ReleaseStatus.IN_PROGRESS:
        raise HTTPException(
            status_code=400,
            detail="Move the release to in progress before publishing",
        )

    apply_status_transition(row, ReleaseStatus.RELEASED, current_user.id)

    if generate_notes_doc:
        folder = await _find_or_create_release_folder(db, project, row.version, current_user)
        await _write_notes_document(db, project, row, folder, current_user)

    await db.commit()
    return await get_release_detail(db, project.id, row.id)
