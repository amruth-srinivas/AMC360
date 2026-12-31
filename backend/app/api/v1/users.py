from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.api.v1.auth import avatar_file_response
from app.core.db import get_db
from app.models.entities import RoleEnum, User
from app.schemas.common import MessageResponse, UserCreate, UserRead, UserUpdate
from app.services.crud import create_user, delete_user, get_required, list_rows, update_user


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
    return [UserRead.model_validate(item) for item in await list_rows(db, User)]


@router.get("/directory", response_model=list[UserRead])
async def list_user_directory(
    _: User = Depends(require_roles(RoleEnum.ADMIN, RoleEnum.TEAM_LEAD)),
    db: AsyncSession = Depends(get_db),
) -> list[UserRead]:
    """Lightweight user list for assigning members when creating projects."""
    rows = await list_rows(db, User)
    return [UserRead.model_validate(item) for item in rows if item.is_active]


@router.post("", response_model=UserRead)
async def add_user(
    payload: UserCreate,
    _: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    _check_birthday(payload.birthday)
    return UserRead.model_validate(await create_user(db, payload))


@router.get("/{user_id}", response_model=UserRead)
async def get_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    if current_user.role != RoleEnum.ADMIN and current_user.id != user_id:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return UserRead.model_validate(await get_required(db, User, user_id))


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
    return UserRead.model_validate(await update_user(db, user, payload))


@router.delete("/{user_id}", response_model=MessageResponse)
async def remove_user(
    user_id: int,
    current_user: User = Depends(require_roles(RoleEnum.ADMIN)),
    db: AsyncSession = Depends(get_db),
) -> MessageResponse:
    if current_user.id == user_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account")
    user = await get_required(db, User, user_id)
    await delete_user(db, user)
    return MessageResponse(message="User deleted")
