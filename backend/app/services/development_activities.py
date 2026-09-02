"""Persist GitHub development activity links on Issues."""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    DevelopmentActivity,
    DevelopmentActivityType,
    GitHubInstallation,
    GitHubRepository,
    Issue,
)
from app.schemas.common import DevelopmentActivityRead
from app.services.github import fetch_commit, normalize_shas, require_configured, validate_git_ref


def to_activity_read(row: DevelopmentActivity, repo: GitHubRepository | None = None) -> DevelopmentActivityRead:
    return DevelopmentActivityRead(
        id=row.id,
        issue_id=row.issue_id,
        type=row.type,
        github_repository_id=row.github_repository_id,
        repository_full_name=repo.full_name if repo else None,
        repository_html_url=repo.html_url if repo else None,
        external_id=row.external_id,
        title=row.title,
        description=row.description,
        author_name=row.author_name,
        author_email=row.author_email,
        author_login=row.author_login,
        url=row.url,
        occurred_at=row.occurred_at,
        metadata=row.extra_metadata or {},
        linked_by=row.linked_by,
        created_at=row.created_at,
    )


async def list_activities(db: AsyncSession, issue: Issue) -> list[DevelopmentActivityRead]:
    rows = list(
        (
            await db.execute(
                select(DevelopmentActivity)
                .where(DevelopmentActivity.issue_id == issue.id)
                .order_by(DevelopmentActivity.occurred_at.desc().nullslast(), DevelopmentActivity.id.desc())
            )
        ).scalars().all()
    )
    repo_ids = {row.github_repository_id for row in rows if row.github_repository_id}
    repos: dict[int, GitHubRepository] = {}
    if repo_ids:
        for repo in (
            await db.execute(select(GitHubRepository).where(GitHubRepository.id.in_(repo_ids)))
        ).scalars().all():
            repos[repo.id] = repo
    return [to_activity_read(row, repos.get(row.github_repository_id) if row.github_repository_id else None) for row in rows]


def existing_commit_shas(values: list[str]) -> set[str]:
    return {sha.lower() for sha in values if sha}


async def link_commits(
    db: AsyncSession,
    issue: Issue,
    *,
    repository_id: int,
    shas: list[str],
    linked_by: int,
    ref: str | None = None,
) -> list[DevelopmentActivityRead]:
    require_configured()
    repo = await db.get(GitHubRepository, repository_id)
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")
    if not repo.enabled:
        raise HTTPException(status_code=400, detail="This repository is not enabled for CHRONOS")
    installation = await db.get(GitHubInstallation, repo.installation_id)
    if not installation:
        raise HTTPException(status_code=404, detail="GitHub installation not found")

    ordered = normalize_shas(shas)
    selected_ref = validate_git_ref(ref) if ref else repo.default_branch
    existing = existing_commit_shas(
        list(
            (
                await db.execute(
                    select(DevelopmentActivity.external_id).where(
                        DevelopmentActivity.issue_id == issue.id,
                        DevelopmentActivity.type == DevelopmentActivityType.COMMIT,
                    )
                )
            ).scalars().all()
        )
    )

    created: list[DevelopmentActivity] = []
    for sha in ordered:
        commit = await fetch_commit(repo, installation, sha, ref=selected_ref)
        if commit.sha.lower() in existing or any(item.external_id.lower() == commit.sha.lower() for item in created):
            raise HTTPException(
                status_code=400,
                detail=f"Commit {commit.sha[:12]} is already linked to this issue",
            )
        row = DevelopmentActivity(
            issue_id=issue.id,
            type=DevelopmentActivityType.COMMIT,
            github_repository_id=repo.id,
            external_id=commit.sha,
            title=commit.title[:500],
            description=commit.message or None,
            author_name=commit.author_name,
            author_email=commit.author_email,
            author_login=commit.author_login,
            url=commit.html_url,
            occurred_at=commit.occurred_at,
            extra_metadata={
                "sha": commit.sha,
                "repository_full_name": repo.full_name,
                "ref": selected_ref,
                "default_branch": repo.default_branch,
            },
            linked_by=linked_by,
        )
        db.add(row)
        created.append(row)
        existing.add(commit.sha.lower())

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=400,
            detail="One of the selected commits is already linked to this issue",
        ) from exc

    for row in created:
        await db.refresh(row)
    return [to_activity_read(row, repo) for row in created]


async def unlink_activity(db: AsyncSession, issue: Issue, activity_id: int) -> None:
    row = await db.get(DevelopmentActivity, activity_id)
    if not row or row.issue_id != issue.id:
        raise HTTPException(status_code=404, detail="Development activity not found")
    await db.delete(row)
    await db.commit()
