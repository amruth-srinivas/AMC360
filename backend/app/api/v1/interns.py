from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.db import get_db
from app.models.entities import InternReport, InternReportKind, RoleEnum, User
from app.schemas.common import (
    InternProfileUpdate,
    InternReportRead,
    InternReportReview,
    InternSummary,
    MessageResponse,
    UserRead,
)
from app.services.interns import can_view_intern, list_interns, mark_reviewed, report_read, serialize_user
from app.services.storage import delete_object, get_object_bytes, upload_intern_report

router = APIRouter(prefix="/interns", tags=["interns"])

ALLOWED_REPORT_TYPES = {
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "image/jpeg",
    "image/png",
    "image/webp",
}
ALLOWED_REPORT_SUFFIXES = {".pdf", ".doc", ".docx", ".txt", ".jpg", ".jpeg", ".png", ".webp"}
MAX_REPORT_BYTES = 15 * 1024 * 1024


def _suffix(filename: str) -> str:
    if "." not in filename:
        return ""
    return "." + filename.rsplit(".", 1)[-1].lower()


async def _intern_or_404(db: AsyncSession, intern_id: int) -> User:
    intern = await db.get(User, intern_id)
    if not intern or intern.role != RoleEnum.INTERN:
        raise HTTPException(status_code=404, detail="Intern not found")
    return intern


@router.get("", response_model=list[InternSummary])
async def get_interns(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[InternSummary]:
    if current_user.role == RoleEnum.INTERN:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return await list_interns(db, current_user)


@router.put("/me/profile", response_model=UserRead)
async def complete_intern_profile(
    payload: InternProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    if current_user.role != RoleEnum.INTERN:
        raise HTTPException(status_code=403, detail="Only an intern can complete this profile")
    if payload.internship_end < payload.internship_start:
        raise HTTPException(status_code=400, detail="Internship end date must be on or after the start date")
    if payload.birthday:
        if payload.birthday > date.today():
            raise HTTPException(status_code=400, detail="Birthday cannot be in the future")
        if payload.birthday.year < 1920:
            raise HTTPException(status_code=400, detail="Enter a valid birthday")
        current_user.birthday = payload.birthday
    elif not current_user.birthday:
        raise HTTPException(status_code=400, detail="Add your birthday")

    current_user.college_name = payload.college_name.strip()
    current_user.course = payload.course.strip()
    current_user.internship_start = payload.internship_start
    current_user.internship_end = payload.internship_end
    current_user.intern_profile_completed = True
    await db.commit()
    await db.refresh(current_user)
    return await serialize_user(db, current_user)


@router.get("/reports", response_model=list[InternReportRead])
async def list_reports(
    intern_id: int | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[InternReportRead]:
    if current_user.role == RoleEnum.INTERN:
        target_id = current_user.id
    elif intern_id:
        intern = await _intern_or_404(db, intern_id)
        if not await can_view_intern(db, current_user, intern):
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        target_id = intern.id
    elif current_user.role == RoleEnum.ADMIN:
        target_id = None
    else:
        mentees = await list_interns(db, current_user)
        ids = [item.id for item in mentees]
        if not ids:
            return []
        rows = await db.execute(
            select(InternReport).where(InternReport.intern_id.in_(ids)).order_by(InternReport.created_at.desc())
        )
        return [await report_read(db, item) for item in rows.scalars().all()]

    query = select(InternReport).order_by(InternReport.created_at.desc())
    if target_id:
        query = query.where(InternReport.intern_id == target_id)
    rows = await db.execute(query)
    return [await report_read(db, item) for item in rows.scalars().all()]


@router.post("/reports", response_model=InternReportRead)
async def upload_report(
    kind: InternReportKind = Form(...),
    title: str = Form(...),
    period_start: date | None = Form(None),
    period_end: date | None = Form(None),
    notes: str | None = Form(None),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> InternReportRead:
    if current_user.role != RoleEnum.INTERN:
        raise HTTPException(status_code=403, detail="Only an intern can upload a report")
    if not current_user.intern_profile_completed:
        raise HTTPException(status_code=400, detail="Complete your internship profile before uploading reports")
    cleaned_title = title.strip()
    if len(cleaned_title) < 2:
        raise HTTPException(status_code=400, detail="Enter a report title")
    if period_start and period_end and period_end < period_start:
        raise HTTPException(status_code=400, detail="Report end date must be on or after the start date")

    filename = (file.filename or "report").strip() or "report"
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_REPORT_TYPES and _suffix(filename) not in ALLOWED_REPORT_SUFFIXES:
        raise HTTPException(status_code=400, detail="Upload a PDF, Word, text, or image file")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_REPORT_BYTES:
        raise HTTPException(status_code=400, detail="File is larger than 15 MB")

    object_key = upload_intern_report(
        intern_id=current_user.id,
        filename=filename,
        data=data,
        content_type=file.content_type,
    )
    report = InternReport(
        intern_id=current_user.id,
        kind=kind,
        title=cleaned_title,
        period_start=period_start,
        period_end=period_end,
        notes=notes.strip() if notes and notes.strip() else None,
        object_key=object_key,
        filename=filename,
        content_type=file.content_type,
        file_size=len(data),
    )
    db.add(report)
    await db.commit()
    await db.refresh(report)
    return await report_read(db, report)


@router.get("/reports/{report_id}/file")
async def download_report(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    report = await db.get(InternReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    intern = await _intern_or_404(db, report.intern_id)
    if not await can_view_intern(db, current_user, intern):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    data, stored_type = get_object_bytes(report.object_key)
    media_type = report.content_type or stored_type or "application/octet-stream"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{report.filename}"'},
    )


@router.put("/reports/{report_id}/review", response_model=InternReportRead)
async def review_report(
    report_id: int,
    payload: InternReportReview,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> InternReportRead:
    report = await db.get(InternReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    intern = await _intern_or_404(db, report.intern_id)
    if current_user.role != RoleEnum.ADMIN and intern.mentor_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the mentor or an admin can review this report")
    mark_reviewed(report, current_user, payload.review_note)
    await db.commit()
    await db.refresh(report)
    return await report_read(db, report)


@router.delete("/reports/{report_id}", response_model=MessageResponse)
async def delete_report(
    report_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    report = await db.get(InternReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if current_user.role != RoleEnum.ADMIN and report.intern_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only remove your own reports")
    object_key = report.object_key
    await db.delete(report)
    await db.commit()
    delete_object(object_key)
    return MessageResponse(message="Report deleted")
