from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.api.v1.auth import avatar_file_response
from app.core.db import get_db
from app.models.entities import InternReport, RoleEnum, User
from app.schemas.common import MessageResponse, UserCreate, UserRead, UserUpdate
from app.services.crud import create_user, delete_user, get_required, list_rows, update_user
from app.services.interns import project_memberships, serialize_user, sync_intern_assignment, validate_intern_assignment
from app.services.storage import delete_object


router = APIRouter(prefix="/users", tags=["users"])


def _check_birthday(value: date | None) -> None:
    if value is None:
        return
    if value > date.today():
        raise HTTPException(status_code=400, detail="Birthday cannot be in the future")
    if value.year < 1920:
        raise HTTPException(status_code=400, detail="Enter a valid birthday")


@router.get("", response_model=list[UserRead])
async def list_users(
    _: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> list[UserRead]:
    return [await serialize_user(db, item) for item in await list_rows(db, User)]


@router.get("/directory", response_model=list[UserRead])
async def list_user_directory(
    _: User = Depends(require_roles(RoleEnum.ADMIN, RoleEnum.TEAM_LEAD)),
    db: AsyncSession = Depends(get_db),
) -> list[UserRead]:
    """Lightweight user list for assigning members when creating projects."""
    rows = await list_rows(db, User)
    return [await serialize_user(db, item) for item in rows if item.is_active]


@router.post("", response_model=UserRead)
async def add_user(
    payload: UserCreate,
    _: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    _check_birthday(payload.birthday)
    if payload.role == RoleEnum.INTERN:
        await validate_intern_assignment(db, mentor_id=payload.mentor_id, project_ids=payload.project_ids)
    user = await create_user(db, payload)
    if user.role == RoleEnum.INTERN:
        user.designation = None
        await db.commit()
        await db.refresh(user)
        await sync_intern_assignment(
            db,
            user,
            mentor_id=payload.mentor_id,
            project_ids=payload.project_ids,
            replace_projects=True,
        )
    return await serialize_user(db, user)


@router.get("/{user_id}", response_model=UserRead)
async def get_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    if current_user.role != RoleEnum.ADMIN and current_user.id != user_id:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return await serialize_user(db, await get_required(db, User, user_id))


@router.get("/{user_id}/avatar")
async def get_user_avatar(
    user_id: int,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    user = await get_required(db, User, user_id)
    return avatar_file_response(user)


@router.put("/{user_id}", response_model=UserRead)
async def edit_user(
    user_id: int,
    payload: UserUpdate,
    _: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    user = await get_required(db, User, user_id)
    if "birthday" in payload.model_fields_set:
        _check_birthday(payload.birthday)
    next_role = payload.role or user.role
    if next_role == RoleEnum.INTERN:
        mentor_id = payload.mentor_id if "mentor_id" in payload.model_fields_set else user.mentor_id
        if "project_ids" in payload.model_fields_set:
            await validate_intern_assignment(
                db,
                mentor_id=mentor_id,
                project_ids=payload.project_ids,
                intern_id=user.id,
            )
        else:
            await validate_intern_assignment(
                db,
                mentor_id=mentor_id,
                project_ids=(await project_memberships(db, user.id))[0],
                intern_id=user.id,
            )
    user = await update_user(db, user, payload)
    if user.role == RoleEnum.INTERN and user.designation:
        user.designation = None
        await db.commit()
        await db.refresh(user)
    if user.role == RoleEnum.INTERN or "mentor_id" in payload.model_fields_set or "project_ids" in payload.model_fields_set:
        await sync_intern_assignment(
            db,
            user,
            mentor_id=payload.mentor_id if "mentor_id" in payload.model_fields_set else user.mentor_id,
            project_ids=payload.project_ids,
            replace_projects="project_ids" in payload.model_fields_set,
        )
    return await serialize_user(db, user)


@router.delete("/{user_id}", response_model=MessageResponse)
async def remove_user(
    user_id: int,
    current_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    user = await get_required(db, User, user_id)
    reports = await db.execute(select(InternReport.object_key).where(InternReport.intern_id == user.id))
    keys = list(reports.scalars().all())
    try:
        await delete_user(db, user, current_user.id)
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="This user still has records that cannot be removed") from exc
    for key in keys:
        delete_object(key)
    return MessageResponse(message="User deleted")
