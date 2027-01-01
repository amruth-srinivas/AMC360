from datetime import date

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.db import get_db
from app.core.security import create_access_token, verify_password
from app.models.entities import User
from app.schemas.common import LoginRequest, ProfileRead, TokenResponse, UserRead, UserSelfUpdate, UserUpdate
from app.services.crud import update_user
from app.services.interns import serialize_user
from app.services.profile import build_profile
from app.services.storage import delete_object, get_object_bytes, upload_user_avatar


router = APIRouter(prefix="/auth", tags=["auth"])

ALLOWED_AVATAR_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
}
MAX_AVATAR_BYTES = 5 * 1024 * 1024


async def _to_user_read(db, user: User) -> UserRead:
    return await serialize_user(db, user)


AVATAR_NO_STORE = {
    "Cache-Control": "private, no-store, max-age=0, must-revalidate",
    "Pragma": "no-cache",
}


def avatar_file_response(user: User) -> Response:
    if not user.avatar_object_key:
        raise HTTPException(status_code=404, detail="No profile photo")
    data, stored_type = get_object_bytes(user.avatar_object_key)
    media_type = user.avatar_content_type or stored_type or "image/jpeg"
    return Response(content=data, media_type=media_type, headers=AVATAR_NO_STORE)


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    identifier = payload.identifier.strip()
    result = await db.execute(
        select(User).where(
            or_(User.email.ilike(identifier), User.employee_id == identifier)
        )
    )
    user = result.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_access_token(user.id)
    return TokenResponse(access_token=token, user=await _to_user_read(db, user))


@router.get("/me", response_model=UserRead)
async def me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    return await _to_user_read(db, current_user)


@router.get("/me/profile", response_model=ProfileRead)
async def my_profile(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProfileRead:
    return await build_profile(db, current_user)


@router.post("/me/issues-tour-seen", response_model=UserRead)
async def mark_issues_tour_seen(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    """Record that the user has completed or skipped the Issues walkthrough."""
    if current_user.has_seen_issues_tour:
        return await _to_user_read(db, current_user)
    user = await update_user(db, current_user, UserUpdate(has_seen_issues_tour=True))
    return await _to_user_read(db, user)


@router.put("/me", response_model=UserRead)
async def update_me(
    payload: UserSelfUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    updates = payload.model_dump(exclude_unset=True)
    if updates.get("password") in (None, ""):
        updates.pop("password", None)
    for key in (
        "status_message",
        "linkedin_url",
        "github_url",
        "website_url",
        "bio",
        "phone",
        "designation",
        "employee_id",
    ):
        if key in updates and isinstance(updates[key], str) and not updates[key].strip():
            updates[key] = None
    if current_user.role.value == "intern":
        updates.pop("designation", None)
    if "birthday" in updates and updates["birthday"] is not None:
        birthday = updates["birthday"]
        if birthday > date.today():
            raise HTTPException(status_code=400, detail="Birthday cannot be in the future")
        if birthday.year < 1920:
            raise HTTPException(status_code=400, detail="Enter a valid birthday")
    user = await update_user(db, current_user, UserUpdate(**updates))
    return await _to_user_read(db, user)


@router.put("/me/avatar", response_model=UserRead)
async def upload_my_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_AVATAR_TYPES:
        raise HTTPException(status_code=400, detail="Avatar must be a JPEG, PNG, WebP, or GIF image")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=400, detail="Avatar must be 5MB or smaller")

    old_key = current_user.avatar_object_key
    object_key = upload_user_avatar(
        user_id=current_user.id,
        filename=file.filename or "avatar.png",
        data=data,
        content_type=content_type,
    )
    user = await update_user(
        db,
        current_user,
        UserUpdate(avatar_object_key=object_key, avatar_content_type=content_type),
    )
    if old_key and old_key != object_key:
        delete_object(old_key)
    return await _to_user_read(db, user)


@router.delete("/me/avatar", response_model=UserRead)
async def delete_my_avatar(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    old_key = current_user.avatar_object_key
    user = await update_user(
        db,
        current_user,
        UserUpdate(avatar_object_key=None, avatar_content_type=None),
    )
    delete_object(old_key)
    return await _to_user_read(db, user)


@router.get("/me/avatar")
async def get_my_avatar(current_user: User = Depends(get_current_user)) -> Response:
    return avatar_file_response(current_user)
