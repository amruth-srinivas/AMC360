from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import InternReport, Project, ProjectMember, RoleEnum, User
from app.schemas.common import InternReportRead, InternSummary, UserRead

MENTOR_ROLES = {RoleEnum.ADMIN, RoleEnum.TEAM_LEAD, RoleEnum.TEAM_MEMBER}


async def project_memberships(db: AsyncSession, user_id: int) -> tuple[list[int], list[str]]:
    rows = await db.execute(
        select(Project.id, Project.name)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user_id)
        .order_by(Project.name)
    )
    pairs = rows.all()
    return [project_id for project_id, _ in pairs], [name for _, name in pairs]


async def serialize_user(db: AsyncSession, user: User) -> UserRead:
    read = UserRead.model_validate(user)
    mentor_name = None
    if user.mentor_id:
        mentor = await db.get(User, user.mentor_id)
        mentor_name = mentor.name if mentor else None
    project_ids, project_names = await project_memberships(db, user.id)
    return read.model_copy(
        update={
            "mentor_name": mentor_name,
            "project_ids": project_ids,
            "project_names": project_names,
        }
    )


async def _require_mentor(db: AsyncSession, mentor_id: int | None, intern_id: int | None) -> User:
    if not mentor_id:
        raise HTTPException(status_code=400, detail="Choose a mentor for this intern")
    if intern_id and mentor_id == intern_id:
        raise HTTPException(status_code=400, detail="An intern cannot mentor themselves")
    mentor = await db.get(User, mentor_id)
    if not mentor or not mentor.is_active or mentor.role not in MENTOR_ROLES:
        raise HTTPException(status_code=400, detail="Mentor must be an active admin, team lead, or team member")
    return mentor


async def _require_projects(db: AsyncSession, project_ids: list[int] | None) -> list[int]:
    ids = list(dict.fromkeys(int(item) for item in (project_ids or []) if item))
    if not ids:
        raise HTTPException(status_code=400, detail="Assign the intern to at least one project")
    rows = await db.execute(select(Project.id).where(Project.id.in_(ids)))
    found = set(rows.scalars().all())
    missing = [project_id for project_id in ids if project_id not in found]
    if missing:
        raise HTTPException(status_code=400, detail="One of the selected projects was not found")
    return ids


async def validate_intern_assignment(
    db: AsyncSession,
    *,
    mentor_id: int | None,
    project_ids: list[int] | None,
    intern_id: int | None = None,
) -> None:
    await _require_mentor(db, mentor_id, intern_id)
    await _require_projects(db, project_ids)


async def sync_intern_assignment(
    db: AsyncSession,
    user: User,
    *,
    mentor_id: int | None,
    project_ids: list[int] | None,
    replace_projects: bool,
) -> None:
    if user.role != RoleEnum.INTERN:
        user.mentor_id = None
        await db.commit()
        await db.refresh(user)
        return

    await _require_mentor(db, mentor_id, user.id)
    user.mentor_id = mentor_id
    if replace_projects or project_ids is not None:
        ids = await _require_projects(db, project_ids)
        current = await db.execute(select(ProjectMember).where(ProjectMember.user_id == user.id))
        existing = {row.project_id: row for row in current.scalars().all()}
        for project_id, row in existing.items():
            if project_id not in ids:
                await db.delete(row)
        for project_id in ids:
            if project_id not in existing:
                db.add(ProjectMember(project_id=project_id, user_id=user.id))
    else:
        current_ids, _ = await project_memberships(db, user.id)
        if not current_ids:
            raise HTTPException(status_code=400, detail="Assign the intern to at least one project")
    await db.commit()
    await db.refresh(user)


async def list_interns(db: AsyncSession, viewer: User) -> list[InternSummary]:
    query = select(User).where(User.role == RoleEnum.INTERN).order_by(User.name)
    if viewer.role != RoleEnum.ADMIN:
        query = query.where(User.mentor_id == viewer.id)
    interns = list((await db.execute(query)).scalars().all())
    if not interns:
        return []

    intern_ids = [item.id for item in interns]
    counts = await db.execute(
        select(
            InternReport.intern_id,
            func.count(InternReport.id),
            func.count(InternReport.id).filter(InternReport.reviewed_at.is_(None)),
        )
        .where(InternReport.intern_id.in_(intern_ids))
        .group_by(InternReport.intern_id)
    )
    count_map = {intern_id: (total, pending) for intern_id, total, pending in counts.all()}
    mentor_ids = {item.mentor_id for item in interns if item.mentor_id}
    mentors = {}
    if mentor_ids:
        mentor_rows = await db.execute(select(User).where(User.id.in_(mentor_ids)))
        mentors = {row.id: row.name for row in mentor_rows.scalars().all()}

    output: list[InternSummary] = []
    for intern in interns:
        project_ids, project_names = await project_memberships(db, intern.id)
        total, pending = count_map.get(intern.id, (0, 0))
        output.append(
            InternSummary(
                id=intern.id,
                name=intern.name,
                email=intern.email,
                employee_id=intern.employee_id,
                designation=intern.designation,
                mentor_id=intern.mentor_id,
                mentor_name=mentors.get(intern.mentor_id) if intern.mentor_id else None,
                college_name=intern.college_name,
                course=intern.course,
                internship_start=intern.internship_start,
                internship_end=intern.internship_end,
                intern_profile_completed=intern.intern_profile_completed,
                project_ids=project_ids,
                project_names=project_names,
                report_count=total,
                pending_reports=pending,
                is_active=intern.is_active,
            )
        )
    return output


async def can_view_intern(db: AsyncSession, viewer: User, intern: User) -> bool:
    if intern.role != RoleEnum.INTERN:
        return False
    if viewer.role == RoleEnum.ADMIN or viewer.id == intern.id:
        return True
    return intern.mentor_id == viewer.id


async def report_read(db: AsyncSession, report: InternReport) -> InternReportRead:
    intern = await db.get(User, report.intern_id)
    reviewer_name = None
    if report.reviewed_by:
        reviewer = await db.get(User, report.reviewed_by)
        reviewer_name = reviewer.name if reviewer else None
    return InternReportRead(
        id=report.id,
        intern_id=report.intern_id,
        intern_name=intern.name if intern else "Intern",
        kind=report.kind,
        title=report.title,
        period_start=report.period_start,
        period_end=report.period_end,
        notes=report.notes,
        filename=report.filename,
        content_type=report.content_type,
        file_size=report.file_size,
        reviewed_by=report.reviewed_by,
        reviewer_name=reviewer_name,
        reviewed_at=report.reviewed_at,
        review_note=report.review_note,
        created_at=report.created_at,
    )


def mark_reviewed(report: InternReport, reviewer: User, note: str | None) -> None:
    report.reviewed_by = reviewer.id
    report.reviewed_at = datetime.now(UTC)
    report.review_note = note.strip() if note and note.strip() else None
