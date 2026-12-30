"""GitHub App authentication, installation discovery, and commit retrieval.

Uses App JWT + installation tokens only. Tokens stay in memory and are never
returned to the frontend. Repository lists come from each installation — nothing
is hardcoded.
"""

from __future__ import annotations

import asyncio
import logging
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from jose import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.entities import GitHubInstallation, GitHubRepository
from app.schemas.common import GitHubBranchRead, GitHubCommitRead, GitHubIssueRead, GitHubStatusRead

logger = logging.getLogger(__name__)

GITHUB_API = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"
USER_AGENT = "CHRONOS"
_SHA_RE = re.compile(r"^[0-9a-fA-F]{7,64}$")

_token_cache: dict[int, tuple[str, datetime]] = {}
_token_lock = asyncio.Lock()


class GitHubNotConfiguredError(Exception):
    pass


def is_github_configured() -> bool:
    settings = get_settings()
    if not str(settings.github_app_id or "").strip():
        return False
    path = str(settings.github_app_private_key_path or "").strip()
    if path:
        return Path(path).is_file()
    return bool(str(settings.github_app_private_key or "").strip())


def load_private_key() -> str:
    settings = get_settings()
    path = str(settings.github_app_private_key_path or "").strip()
    if path:
        key_path = Path(path)
        if not key_path.is_file():
            raise GitHubNotConfiguredError("GitHub App private key file was not found")
        return key_path.read_text(encoding="utf-8")
    raw = str(settings.github_app_private_key or "").strip()
    if not raw:
        raise GitHubNotConfiguredError("GitHub App is not configured")
    return raw.replace("\\n", "\n")


def build_app_jwt() -> str:
    require_configured()
    settings = get_settings()
    now = int(datetime.now(UTC).timestamp())
    payload = {
        "iat": now - 60,
        "exp": now + 540,
        "iss": str(settings.github_app_id).strip(),
    }
    try:
        return jwt.encode(payload, load_private_key(), algorithm="RS256")
    except HTTPException:
        raise
    except Exception:
        logger.warning("Failed to build GitHub App JWT")
        raise HTTPException(
            status_code=503,
            detail="GitHub App private key could not be used. Check the PEM on the server.",
        ) from None


def require_configured() -> None:
    if not is_github_configured():
        raise HTTPException(
            status_code=503,
            detail="GitHub App is not configured. Set GITHUB_APP_ID and the private key on the server.",
        )


def _base_headers(token: str) -> dict[str, str]:
    return {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
        "User-Agent": USER_AGENT,
        "Authorization": f"Bearer {token}",
    }


def _raise_for_github(response: httpx.Response, action: str) -> None:
    status = response.status_code
    gh_message = ""
    try:
        payload = response.json()
        if isinstance(payload, dict):
            gh_message = str(payload.get("message") or "").strip()
    except Exception:
        gh_message = ""
    logger.warning(
        "GitHub API %s failed with HTTP %s%s",
        action,
        status,
        f" ({gh_message})" if gh_message else "",
    )
    if status in {401, 403}:
        if "issues" in action:
            raise HTTPException(
                status_code=502,
                detail=(
                    "GitHub denied access to issues. On the Chronos GitHub App, set "
                    "Repository permissions → Issues → Read-only, then accept the new "
                    "permission on the installation."
                ),
            )
        raise HTTPException(
            status_code=502,
            detail="GitHub authentication failed. Confirm the App ID, private key, and installation permissions.",
        )
    if status == 404:
        raise HTTPException(status_code=404, detail="GitHub resource not found")
    if status == 422:
        raise HTTPException(status_code=400, detail="GitHub rejected the request")
    raise HTTPException(status_code=502, detail="GitHub request failed")


async def _request(
    method: str,
    path: str,
    *,
    token: str,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    action: str,
    not_found_ok: bool = False,
) -> Any:
    url = path if path.startswith("http") else f"{GITHUB_API}{path}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.request(
            method,
            url,
            headers=_base_headers(token),
            params=params,
            json=json_body,
        )
    if response.status_code == 404 and not_found_ok:
        return None
    if response.status_code >= 400:
        _raise_for_github(response, action)
    if response.status_code == 204 or not response.content:
        return None
    return response.json()


async def _installation_token(github_installation_id: int) -> str:
    async with _token_lock:
        cached = _token_cache.get(github_installation_id)
        if cached and cached[1] - timedelta(seconds=60) > datetime.now(UTC):
            return cached[0]
        data = await _request(
            "POST",
            f"/app/installations/{github_installation_id}/access_tokens",
            token=build_app_jwt(),
            action="create installation token",
        )
        token = str(data.get("token") or "")
        expires_raw = data.get("expires_at")
        if not token:
            raise HTTPException(status_code=502, detail="GitHub did not return an installation token")
        expires_at = (
            datetime.fromisoformat(str(expires_raw).replace("Z", "+00:00"))
            if expires_raw
            else datetime.now(UTC) + timedelta(minutes=50)
        )
        _token_cache[github_installation_id] = (token, expires_at)
        return token


def _forget_installation_token(github_installation_id: int) -> None:
    _token_cache.pop(github_installation_id, None)


def parse_commit_payload(
    payload: dict[str, Any],
    *,
    repository_id: int,
    repository_full_name: str,
    ref: str | None = None,
) -> GitHubCommitRead:
    commit = payload.get("commit") or {}
    message = str(commit.get("message") or "").strip()
    title = message.split("\n", 1)[0][:500] or payload.get("sha", "commit")[:7]
    author = commit.get("author") or {}
    committer = commit.get("committer") or {}
    gh_author = payload.get("author") or {}
    occurred_raw = author.get("date") or committer.get("date")
    occurred_at = None
    if occurred_raw:
        try:
            occurred_at = datetime.fromisoformat(str(occurred_raw).replace("Z", "+00:00"))
        except ValueError:
            occurred_at = None
    return GitHubCommitRead(
        sha=str(payload.get("sha") or ""),
        title=title,
        message=message,
        author_name=(author.get("name") or committer.get("name") or None),
        author_email=(author.get("email") or committer.get("email") or None),
        author_login=gh_author.get("login") if isinstance(gh_author, dict) else None,
        occurred_at=occurred_at,
        html_url=payload.get("html_url"),
        repository_id=repository_id,
        repository_full_name=repository_full_name,
        ref=ref,
    )


def parse_branch_payload(payload: dict[str, Any], *, default_branch: str | None) -> GitHubBranchRead:
    name = str(payload.get("name") or "").strip()
    commit = payload.get("commit") if isinstance(payload.get("commit"), dict) else {}
    return GitHubBranchRead(
        name=name,
        sha=commit.get("sha") if isinstance(commit, dict) else None,
        protected=bool(payload.get("protected", False)),
        is_default=bool(default_branch and name == default_branch),
    )


def validate_git_ref(ref: str) -> str:
    value = str(ref).strip()
    if not value or len(value) > 255 or "\n" in value or ".." in value:
        raise HTTPException(status_code=400, detail="Invalid branch or ref")
    return value


def release_git_tag_name(version: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", str(version or "").strip()).strip("-.")
    if not slug:
        raise HTTPException(status_code=400, detail="Version cannot be used as a release label")
    if not slug.lower().startswith("v"):
        slug = f"v{slug}"
    return slug[:100]


async def resolve_project_repository(db: AsyncSession, project: Any) -> GitHubRepository:
    repo_id = getattr(project, "github_repository_id", None)
    if repo_id:
        repo, _ = await _enabled_repo(db, int(repo_id))
        return repo
    url = getattr(project, "github_url", None)
    if url:
        matched = match_repository_for_url(str(url), await list_enabled_repositories(db))
        if matched:
            return matched
    raise HTTPException(
        status_code=400,
        detail="Link a GitHub repository on this project first",
    )


async def list_enabled_repositories(db: AsyncSession) -> list[GitHubRepository]:
    result = await db.execute(
        select(GitHubRepository)
        .where(GitHubRepository.enabled.is_(True))
        .order_by(GitHubRepository.full_name)
    )
    return list(result.scalars().all())


def normalize_github_url(value: str | None) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    if re.match(r"^https?://", raw, re.I):
        url = raw
    elif raw.lower().startswith("github.com/"):
        url = f"https://{raw}"
    elif re.match(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$", raw):
        url = f"https://github.com/{raw.strip('/')}"
    else:
        raise HTTPException(
            status_code=400,
            detail="GitHub link must be a URL or owner/repo (for example acme/app)",
        )
    url = url.rstrip("/")
    if len(url) > 500:
        raise HTTPException(status_code=400, detail="GitHub link is too long")
    return url


def match_repository_for_url(url: str, repos: list[GitHubRepository]) -> GitHubRepository | None:
    needle = url.rstrip("/").lower()
    path = needle
    try:
        parsed = needle.split("github.com/", 1)
        if len(parsed) == 2:
            path = parsed[1].strip("/")
    except Exception:
        path = needle
    for repo in repos:
        html = (repo.html_url or "").rstrip("/").lower()
        full = (repo.full_name or "").lower()
        if html and (needle == html or needle.startswith(f"{html}/")):
            return repo
        if full and (path == full or path.startswith(f"{full}/") or needle.endswith(f"/{full}")):
            return repo
    return None


async def _enabled_repo(db: AsyncSession, repository_id: int) -> tuple[GitHubRepository, GitHubInstallation]:
    require_configured()
    repo = await db.get(GitHubRepository, repository_id)
    if not repo:
        raise HTTPException(status_code=404, detail="Repository not found")
    if not repo.enabled:
        raise HTTPException(status_code=400, detail="This repository is not enabled for CHRONOS")
    installation = await db.get(GitHubInstallation, repo.installation_id)
    if not installation:
        raise HTTPException(status_code=404, detail="GitHub installation not found")
    return repo, installation


def _repo_commits_path(repo: GitHubRepository, suffix: str = "") -> str:
    base = f"/repos/{quote(repo.owner_login, safe='')}/{quote(repo.name, safe='')}"
    return f"{base}{suffix}"


def normalize_shas(shas: list[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for raw in shas:
        sha = str(raw).strip()
        if not _SHA_RE.match(sha):
            raise HTTPException(status_code=400, detail=f"Invalid commit SHA: {sha[:12]}")
        key = sha.lower()
        if key in seen:
            continue
        seen.add(key)
        ordered.append(sha)
    if not ordered:
        raise HTTPException(status_code=400, detail="Select at least one commit")
    if len(ordered) > 50:
        raise HTTPException(status_code=400, detail="You can link at most 50 commits at a time")
    return ordered


async def github_status(db: AsyncSession) -> GitHubStatusRead:
    configured = is_github_configured()
    install_count = len((await db.execute(select(GitHubInstallation.id))).scalars().all())
    repo_count = len((await db.execute(select(GitHubRepository.id))).scalars().all())
    last_synced = (
        await db.execute(select(GitHubInstallation.synced_at).order_by(GitHubInstallation.synced_at.desc()))
    ).scalars().first()
    app_id = str(get_settings().github_app_id).strip() or None if configured else None
    message = None
    if not configured:
        message = "Set GITHUB_APP_ID and the private key on the server, then refresh."
    elif install_count == 0:
        message = "App credentials are present. Refresh to discover GitHub installations."
    return GitHubStatusRead(
        configured=configured,
        app_id=app_id,
        installation_count=install_count,
        repository_count=repo_count,
        last_synced_at=last_synced,
        message=message,
    )


async def _list_app_installations() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    page = 1
    token = build_app_jwt()
    while page <= 50:
        batch = await _request(
            "GET",
            "/app/installations",
            token=token,
            params={"per_page": 100, "page": page},
            action="list installations",
        )
        if not isinstance(batch, list) or not batch:
            break
        items.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    return items


async def _list_installation_repositories(github_installation_id: int) -> list[dict[str, Any]]:
    token = await _installation_token(github_installation_id)
    items: list[dict[str, Any]] = []
    page = 1
    while page <= 50:
        payload = await _request(
            "GET",
            "/installation/repositories",
            token=token,
            params={"per_page": 100, "page": page},
            action="list installation repositories",
        )
        batch = (payload or {}).get("repositories") or []
        items.extend(batch)
        if len(batch) < 100:
            break
        page += 1
    return items


def _account(payload: dict[str, Any]) -> dict[str, Any]:
    account = payload.get("account") or {}
    return account if isinstance(account, dict) else {}


async def refresh_installations(db: AsyncSession) -> GitHubStatusRead:
    require_configured()
    now = datetime.now(UTC)
    seen_install_ids: set[int] = set()
    seen_repo_ids: set[int] = set()

    for payload in await _list_app_installations():
        github_id = int(payload["id"])
        seen_install_ids.add(github_id)
        account = _account(payload)
        row = (
            await db.execute(
                select(GitHubInstallation).where(GitHubInstallation.github_installation_id == github_id)
            )
        ).scalar_one_or_none()
        if row is None:
            row = GitHubInstallation(github_installation_id=github_id)
            db.add(row)
        row.account_login = str(account.get("login") or "unknown")
        row.account_id = int(account.get("id") or 0)
        row.account_type = str(account.get("type") or "User")
        row.repository_selection = str(payload.get("repository_selection") or "selected")
        row.html_url = payload.get("html_url")
        row.synced_at = now
        await db.flush()

        for repo_payload in await _list_installation_repositories(github_id):
            github_repo_id = int(repo_payload["id"])
            seen_repo_ids.add(github_repo_id)
            owner = repo_payload.get("owner") or {}
            repo = (
                await db.execute(
                    select(GitHubRepository).where(GitHubRepository.github_repo_id == github_repo_id)
                )
            ).scalar_one_or_none()
            if repo is None:
                repo = GitHubRepository(
                    github_repo_id=github_repo_id,
                    installation_id=row.id,
                    enabled=True,
                )
                db.add(repo)
            repo.installation_id = row.id
            repo.owner_login = str(owner.get("login") or repo_payload.get("full_name", "").split("/")[0] or "unknown")
            repo.name = str(repo_payload.get("name") or "")
            repo.full_name = str(repo_payload.get("full_name") or f"{repo.owner_login}/{repo.name}")
            repo.private = bool(repo_payload.get("private", True))
            repo.html_url = str(repo_payload.get("html_url") or "")
            repo.default_branch = repo_payload.get("default_branch")

    stale_repos = (
        await db.execute(
            select(GitHubRepository).where(GitHubRepository.github_repo_id.notin_(seen_repo_ids))
            if seen_repo_ids
            else select(GitHubRepository)
        )
    ).scalars().all()
    for repo in stale_repos:
        repo.enabled = False

    await db.commit()
    return await github_status(db)


async def list_branches(db: AsyncSession, repository_id: int) -> tuple[list[GitHubBranchRead], str | None]:
    repo, installation = await _enabled_repo(db, repository_id)
    token = await _installation_token(installation.github_installation_id)
    items: list[GitHubBranchRead] = []
    page = 1
    while page <= 50:
        payload = await _request(
            "GET",
            _repo_commits_path(repo, "/branches"),
            token=token,
            params={"per_page": 100, "page": page},
            action="list branches",
        )
        batch = payload if isinstance(payload, list) else []
        items.extend(
            parse_branch_payload(row, default_branch=repo.default_branch)
            for row in batch
            if isinstance(row, dict) and row.get("name")
        )
        if len(batch) < 100:
            break
        page += 1
    items.sort(key=lambda branch: (not branch.is_default, branch.name.lower()))
    names = {branch.name for branch in items}
    if repo.default_branch and repo.default_branch not in names:
        items.insert(
            0,
            GitHubBranchRead(name=repo.default_branch, sha=None, protected=False, is_default=True),
        )
    return items, repo.default_branch


async def list_commits(
    db: AsyncSession,
    repository_id: int,
    *,
    page: int = 1,
    per_page: int = 30,
    ref: str | None = None,
) -> tuple[list[GitHubCommitRead], bool, str | None]:
    repo, installation = await _enabled_repo(db, repository_id)
    selected_ref = validate_git_ref(ref) if ref else (repo.default_branch or None)

    page = max(1, page)
    per_page = min(max(1, per_page), 100)
    token = await _installation_token(installation.github_installation_id)
    params: dict[str, Any] = {"page": page, "per_page": per_page}
    if selected_ref:
        params["sha"] = selected_ref
    payload = await _request(
        "GET",
        _repo_commits_path(repo, "/commits"),
        token=token,
        params=params,
        action="list commits",
    )
    items = [
        parse_commit_payload(
            item,
            repository_id=repo.id,
            repository_full_name=repo.full_name,
            ref=selected_ref,
        )
        for item in (payload or [])
        if isinstance(item, dict)
    ]
    return items, len(items) == per_page, selected_ref


def parse_issue_payload(payload: dict[str, Any]) -> GitHubIssueRead | None:
    if payload.get("pull_request"):
        return None
    try:
        number = int(payload.get("number"))
    except (TypeError, ValueError):
        return None
    title = str(payload.get("title") or "").strip()
    if number < 1 or not title:
        return None
    labels: list[str] = []
    for label in payload.get("labels") or []:
        if isinstance(label, dict) and label.get("name"):
            labels.append(str(label["name"]).strip())
        elif isinstance(label, str) and label.strip():
            labels.append(label.strip())
    user = payload.get("user") if isinstance(payload.get("user"), dict) else {}
    created_raw = payload.get("created_at")
    created_at = None
    if created_raw:
        try:
            created_at = datetime.fromisoformat(str(created_raw).replace("Z", "+00:00"))
        except ValueError:
            created_at = None
    body = str(payload.get("body") or "").strip() or None
    html_url = str(payload.get("html_url") or "").strip()
    return GitHubIssueRead(
        number=number,
        title=title,
        body=body,
        state=str(payload.get("state") or "open"),
        html_url=html_url,
        labels=labels,
        author_login=str(user.get("login") or "").strip() or None,
        created_at=created_at,
    )


async def _installation_permissions(github_installation_id: int) -> dict[str, str]:
    detail = await _request(
        "GET",
        f"/app/installations/{github_installation_id}",
        token=build_app_jwt(),
        action="get installation",
    )
    raw = (detail or {}).get("permissions") if isinstance(detail, dict) else {}
    if not isinstance(raw, dict):
        return {}
    return {str(key): str(value) for key, value in raw.items()}


def _require_issues_permission(account: str | None, github_installation_id: int, permissions: dict[str, str]) -> None:
    if str(permissions.get("issues") or "").lower() in {"read", "write"}:
        return
    granted = ", ".join(f"{key}={value}" for key, value in sorted(permissions.items())) or "none"
    who = account or "this GitHub account"
    raise HTTPException(
        status_code=502,
        detail=(
            f"The GitHub installation for {who} has not accepted Issues: Read yet "
            f"(current permissions: {granted}). Open "
            f"https://github.com/settings/installations/{github_installation_id} "
            "and accept the updated permissions, then try Autoload again."
        ),
    )


async def list_github_issues(
    db: AsyncSession,
    repository_id: int,
    *,
    page: int = 1,
    per_page: int = 30,
    state: str = "open",
) -> tuple[list[GitHubIssueRead], bool, str]:
    repo, installation = await _enabled_repo(db, repository_id)
    page = max(1, page)
    per_page = min(max(1, per_page), 50)
    selected_state = state if state in {"open", "closed", "all"} else "open"
    permissions = await _installation_permissions(installation.github_installation_id)
    _require_issues_permission(
        installation.account_login,
        installation.github_installation_id,
        permissions,
    )
    _forget_installation_token(installation.github_installation_id)

    async def _fetch(token: str) -> Any:
        return await _request(
            "GET",
            _repo_commits_path(repo, "/issues"),
            token=token,
            params={"state": selected_state, "page": page, "per_page": per_page, "sort": "updated"},
            action="list issues",
        )

    token = await _installation_token(installation.github_installation_id)
    try:
        payload = await _fetch(token)
    except HTTPException as exc:
        if exc.status_code != 502:
            raise
        _forget_installation_token(installation.github_installation_id)
        payload = await _fetch(await _installation_token(installation.github_installation_id))
    raw = payload if isinstance(payload, list) else []
    items = [
        parsed
        for item in raw
        if isinstance(item, dict)
        for parsed in [parse_issue_payload(item)]
        if parsed is not None
    ]
    return items, len(raw) == per_page, repo.full_name


async def fetch_commit(
    repo: GitHubRepository,
    installation: GitHubInstallation,
    sha: str,
    *,
    ref: str | None = None,
) -> GitHubCommitRead:
    token = await _installation_token(installation.github_installation_id)
    payload = await _request(
        "GET",
        _repo_commits_path(repo, f"/commits/{quote(sha, safe='')}"),
        token=token,
        action="get commit",
    )
    if not isinstance(payload, dict) or not payload.get("sha"):
        raise HTTPException(status_code=404, detail=f"Commit {sha[:12]} was not found")
    return parse_commit_payload(
        payload,
        repository_id=repo.id,
        repository_full_name=repo.full_name,
        ref=ref,
    )


async def latest_commit(
    db: AsyncSession,
    repository_id: int,
    *,
    ref: str | None = None,
) -> GitHubCommitRead:
    items, _, selected_ref = await list_commits(db, repository_id, page=1, per_page=1, ref=ref)
    if not items:
        raise HTTPException(status_code=400, detail="No commits found on this branch")
    commit = items[0]
    if selected_ref and commit.ref != selected_ref:
        return commit.model_copy(update={"ref": selected_ref})
    return commit
