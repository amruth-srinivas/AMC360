from collections.abc import Callable

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_db
from app.models.entities import Project, ProjectMember, ProjectTeamLead, RoleEnum, User


oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")
settings = get_settings()


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
    )

    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        subject = payload.get("sub")
        if subject is None:
            raise credentials_exception
    except JWTError as exc:
        raise credentials_exception from exc

    user = await db.get(User, int(subject))
    if not user or not user.is_active:
        raise credentials_exception
    return user


async def deny_intern(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role == RoleEnum.INTERN:
        raise HTTPException(status_code=403, detail="Interns cannot open this area")
    return current_user


def require_roles(*roles: RoleEnum) -> Callable:
    async def dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return current_user

    return dependency


async def assert_project_access(
    project_id: int,
    current_user: User,
    db: AsyncSession,
) -> None:
    if current_user.role == RoleEnum.ADMIN:
        return

    if current_user.role == RoleEnum.TEAM_LEAD:
        if await user_is_project_lead(db, project_id, current_user.id):
            return

    membership = await db.execute(
        select(ProjectMember).where(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == current_user.id,
        )
    )
    if membership.scalar_one_or_none() is None:
        raise HTTPException(status_code=403, detail="Project access denied")


async def user_is_project_lead(db: AsyncSession, project_id: int, user_id: int) -> bool:
    result = await db.execute(
        select(ProjectTeamLead.id).where(
            ProjectTeamLead.project_id == project_id,
            ProjectTeamLead.user_id == user_id,
        )
    )
    if result.scalar_one_or_none() is not None:
        return True
    project = await db.get(Project, project_id)
    return bool(project and project.team_lead_id == user_id)


async def is_project_manager(
    project_id: int,
    current_user: User,
    db: AsyncSession,
) -> bool:
    """Admin or any team lead assigned to this project."""
    if current_user.role == RoleEnum.ADMIN:
        return True
    return await user_is_project_lead(db, project_id, current_user.id)


async def assert_can_manage_project(
    project_id: int,
    current_user: User,
    db: AsyncSession,
    *,
    detail: str = "Only the project team lead or an admin can do this",
) -> None:
    if await is_project_manager(project_id, current_user, db):
        return
    raise HTTPException(status_code=403, detail=detail)


async def assert_can_manage_report_library(
    project_id: int,
    current_user: User,
    db: AsyncSession,
) -> None:
    """Admin or the project's assigned team lead can manage report types/templates."""
    await assert_can_manage_project(
        project_id,
        current_user,
        db,
        detail="Only the project team lead or an admin can manage report types",
    )


def assert_can_manage_github(current_user: User) -> None:
    if current_user.role != RoleEnum.ADMIN:
        raise HTTPException(
            status_code=403,
            detail="Only an admin can manage the GitHub integration",
        )
