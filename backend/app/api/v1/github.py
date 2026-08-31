"""GitHub App installation and repository management."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_roles
from app.core.db import get_db
from app.models.entities import GitHubInstallation, GitHubRepository, RoleEnum, User
from app.schemas.common import (
    GitHubBranchListRead,
    GitHubCommitListRead,
    GitHubInstallationRead,
    GitHubRepositoryEnableUpdate,
    GitHubRepositoryRead,
    GitHubStatusRead,
)
from app.services.github import github_status, list_branches, list_commits, refresh_installations

router = APIRouter(prefix="/github", tags=["github"])

_manage = require_roles(RoleEnum.ADMIN, RoleEnum.TEAM_LEAD)


def _repo_read(repo: GitHubRepository) -> GitHubRepositoryRead:
    return GitHubRepositoryRead.model_validate(repo)


def _installation_read(
    installation: GitHubInstallation,
    repositories: list[GitHubRepository],
) -> GitHubInstallationRead:
    return GitHubInstallationRead(
        id=installation.id,
        github_installation_id=installation.github_installation_id,
        account_login=installation.account_login,
        account_id=installation.account_id,
        account_type=installation.account_type,
        repository_selection=installation.repository_selection,
        html_url=installation.html_url,
        synced_at=installation.synced_at,
        repository_count=len(repositories),
        repositories=[_repo_read(repo) for repo in repositories],
        created_at=installation.created_at,
        updated_at=installation.updated_at,
    )


@router.get("/status", response_model=GitHubStatusRead)
async def get_github_status(
    _: User = Depends(_manage),
    db: AsyncSession = Depends(get_db),
) -> GitHubStatusRead:
    return await github_status(db)


@router.post("/refresh", response_model=GitHubStatusRead)
async def post_github_refresh(
    _: User = Depends(_manage),
    db: AsyncSession = Depends(get_db),
) -> GitHubStatusRead:
    return await refresh_installations(db)


@router.get("/installations", response_model=list[GitHubInstallationRead])
async def get_installations(
    _: User = Depends(_manage),
    db: AsyncSession = Depends(get_db),
) -> list[GitHubInstallationRead]:
    installations = list(
        (await db.execute(select(GitHubInstallation).order_by(GitHubInstallation.account_login))).scalars().all()
    )
    repos = list((await db.execute(select(GitHubRepository).order_by(GitHubRepository.full_name))).scalars().all())
    by_install: dict[int, list[GitHubRepository]] = {row.id: [] for row in installations}
    for repo in repos:
        by_install.setdefault(repo.installation_id, []).append(repo)
    return [_installation_read(row, by_install.get(row.id, [])) for row in installations]


@router.get("/installations/{installation_id}/repositories", response_model=list[GitHubRepositoryRead])
async def get_installation_repositories(
    installation_id: int,
    _: User = Depends(_manage),
    db: AsyncSession = Depends(get_db),
) -> list[GitHubRepositoryRead]:
    installation = await db.get(GitHubInstallation, installation_id)
    if not installation:
        raise HTTPException(status_code=404, detail="Installation not found")
    repos = list(
        (
            await db.execute(
                select(GitHubRepository)
                .where(GitHubRepository.installation_id == installation_id)
                .order_by(GitHubRepository.full_name)
            )
        ).scalars().all()
    )
    return [_repo_read(repo) for repo in repos]


@router.get("/repositories", response_model=list[GitHubRepositoryRead])
async def get_repositories(
    enabled: bool | None = Query(None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[GitHubRepositoryRead]:
    stmt = select(GitHubRepository).order_by(GitHubRepository.full_name)
    if enabled is not None:
        stmt = stmt.where(GitHubRepository.enabled.is_(enabled))
    repos = list((await db.execute(stmt)).scalars().all())
    return [_repo_read(repo) for repo in repos]


@router.patch("/repositories/{repository_id}", response_model=GitHubRepositoryRead)
async def patch_repository(
    repository_id: int,
    payload: GitHubRepositoryEnableUpdate,
    _: User = Depends(_manage),
    db: AsyncSession = Depends(get_db),
) -> GitHubRepositoryRead:
    repo = await db.get(GitHubRepository, repository_id)
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")
    repo.enabled = payload.enabled
    await db.commit()
    await db.refresh(repo)
    return _repo_read(repo)


@router.get("/repositories/{repository_id}/branches", response_model=GitHubBranchListRead)
async def get_repository_branches(
    repository_id: int,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GitHubBranchListRead:
    items, default_branch = await list_branches(db, repository_id)
    return GitHubBranchListRead(items=items, default_branch=default_branch)


@router.get("/repositories/{repository_id}/commits", response_model=GitHubCommitListRead)
async def get_repository_commits(
    repository_id: int,
    page: int = Query(1, ge=1),
    per_page: int = Query(30, ge=1, le=100),
    ref: str | None = Query(None, max_length=255),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> GitHubCommitListRead:
    items, has_more, selected_ref = await list_commits(
        db, repository_id, page=page, per_page=per_page, ref=ref
    )
    return GitHubCommitListRead(
        items=items, page=page, per_page=per_page, has_more=has_more, ref=selected_ref
    )
