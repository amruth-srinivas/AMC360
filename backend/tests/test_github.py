"""GitHub App client and development-activity helpers — mocked, no live GitHub calls."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from jose import jwt as jose_jwt

from app.api.deps import assert_can_manage_github
from app.models.entities import RoleEnum
from app.services.development_activities import existing_commit_shas
from app.services.github import (
    _raise_for_github,
    _require_issues_permission,
    build_app_jwt,
    is_github_configured,
    normalize_shas,
    parse_branch_payload,
    parse_commit_payload,
    parse_issue_payload,
    release_git_tag_name,
    validate_git_ref,
)


def _rsa_pem() -> str:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()


def _settings(*, app_id="4749029", pem="", path=""):
    return SimpleNamespace(
        github_app_id=app_id,
        github_app_private_key=pem,
        github_app_private_key_path=path,
    )


def test_source_does_not_hardcode_repositories():
    backend = Path(__file__).resolve().parents[1]
    frontend = backend.parent / "frontend" / "src"
    hits: list[str] = []
    for root in (backend / "app", frontend):
        for path in root.rglob("*"):
            if path.suffix not in {".py", ".ts", ".tsx"}:
                continue
            text = path.read_text(encoding="utf-8")
            if "spvdataflow_final" in text:
                hits.append(str(path))
    assert hits == []


def test_not_configured_without_credentials(monkeypatch):
    monkeypatch.setattr("app.services.github.get_settings", lambda: _settings(app_id="", pem=""))
    assert is_github_configured() is False


def test_configured_with_inline_key(monkeypatch):
    monkeypatch.setattr(
        "app.services.github.get_settings",
        lambda: _settings(pem="-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----"),
    )
    assert is_github_configured() is True


def test_app_jwt_claims_and_does_not_embed_pem(monkeypatch):
    pem = _rsa_pem()
    monkeypatch.setattr("app.services.github.get_settings", lambda: _settings(pem=pem))
    token = build_app_jwt()
    assert "BEGIN" not in token
    claims = jose_jwt.get_unverified_claims(token)
    assert claims["iss"] == "4749029"
    assert claims["exp"] - claims["iat"] <= 600


def test_github_error_does_not_leak_response_body():
    response = httpx.Response(
        401,
        json={"message": "token=ghs_supersecret", "documentation_url": "https://docs.github.com"},
    )
    with pytest.raises(HTTPException) as exc:
        _raise_for_github(response, "list commits")
    assert exc.value.status_code == 502
    assert "ghs_" not in str(exc.value.detail)
    assert "supersecret" not in str(exc.value.detail)


def test_parse_commit_payload():
    payload = {
        "sha": "abcdef1234567890abcdef1234567890abcdef12",
        "html_url": "https://github.com/acme/demo/commit/abcdef1234567890abcdef1234567890abcdef12",
        "commit": {
            "message": "Fix login redirect\n\nDetails here",
            "author": {
                "name": "Ada",
                "email": "ada@example.com",
                "date": "2026-08-26T10:00:00Z",
            },
        },
        "author": {"login": "ada"},
    }
    parsed = parse_commit_payload(payload, repository_id=9, repository_full_name="acme/demo")
    assert parsed.title == "Fix login redirect"
    assert parsed.sha.startswith("abcdef")
    assert parsed.author_login == "ada"
    assert parsed.repository_id == 9
    assert parsed.occurred_at is not None
    assert parsed.occurred_at.tzinfo is not None or parsed.occurred_at.tzinfo == UTC


def test_parse_issue_payload_skips_pull_requests():
    issue = parse_issue_payload(
        {
            "number": 9,
            "title": "preview-cropping",
            "body": "Crop preview is off",
            "state": "open",
            "html_url": "https://github.com/acme/demo/issues/9",
            "labels": [{"name": "bug"}, "ui"],
            "user": {"login": "ada"},
            "created_at": "2026-10-15T10:00:00Z",
        }
    )
    assert issue is not None
    assert issue.number == 9
    assert issue.title == "preview-cropping"
    assert issue.labels == ["bug", "ui"]
    assert issue.author_login == "ada"
    assert parse_issue_payload({"number": 10, "title": "PR", "pull_request": {"url": "x"}}) is None


def test_require_issues_permission_names_the_installation():
    _require_issues_permission("acme", 99, {"issues": "read", "contents": "read"})
    with pytest.raises(HTTPException) as exc:
        _require_issues_permission("parzival67", 157231947, {"contents": "read", "metadata": "read"})
    assert exc.value.status_code == 502
    assert "parzival67" in str(exc.value.detail)
    assert "157231947" in str(exc.value.detail)


def test_github_issues_permission_error_is_explicit():
    response = httpx.Response(403, json={"message": "Resource not accessible by integration"})
    with pytest.raises(HTTPException) as exc:
        _raise_for_github(response, "list issues")
    assert exc.value.status_code == 502
    assert "Issues" in str(exc.value.detail)
    assert "Read" in str(exc.value.detail)


def test_parse_branch_payload_marks_default():
    defaulted = parse_branch_payload(
        {"name": "main", "commit": {"sha": "abc1234"}, "protected": True},
        default_branch="main",
    )
    feature = parse_branch_payload(
        {"name": "feature/login", "commit": {"sha": "def5678"}, "protected": False},
        default_branch="main",
    )
    assert defaulted.is_default is True
    assert defaulted.protected is True
    assert feature.is_default is False
    assert feature.name == "feature/login"


def test_validate_git_ref_rejects_unsafe_values():
    assert validate_git_ref("feature/login") == "feature/login"
    with pytest.raises(HTTPException):
        validate_git_ref("../etc/passwd")
    with pytest.raises(HTTPException):
        validate_git_ref("")


def test_release_git_tag_name_prefixes_version():
    assert release_git_tag_name("8") == "v8"
    assert release_git_tag_name("v8") == "v8"
    assert release_git_tag_name("1.2.3") == "v1.2.3"
    assert release_git_tag_name("Release 8") == "vRelease-8"
    with pytest.raises(HTTPException):
        release_git_tag_name("   ")


def test_normalize_github_url_accepts_owner_repo():
    from app.services.github import normalize_github_url

    assert normalize_github_url("acme/demo") == "https://github.com/acme/demo"
    assert normalize_github_url("https://github.com/acme/demo/") == "https://github.com/acme/demo"
    assert normalize_github_url("github.com/acme/demo") == "https://github.com/acme/demo"
    assert normalize_github_url("  ") is None
    with pytest.raises(HTTPException):
        normalize_github_url("not a link")


def test_normalize_shas_dedupes_and_rejects_invalid():
    assert normalize_shas(["abc1234", "ABC1234"]) == ["abc1234"]
    with pytest.raises(HTTPException) as exc:
        normalize_shas(["not a sha"])
    assert exc.value.status_code == 400
    with pytest.raises(HTTPException):
        normalize_shas([])


def test_existing_commit_shas_from_column_values():
    assert existing_commit_shas(["Abc1234", "def5678", "Abc1234", ""]) == {"abc1234", "def5678"}
    assert existing_commit_shas([]) == set()


def test_normalize_shas_caps_batch_size():
    shas = [f"{i:040x}" for i in range(51)]
    with pytest.raises(HTTPException) as exc:
        normalize_shas(shas)
    assert "50" in str(exc.value.detail)


def test_match_repository_for_url():
    from app.services.github import match_repository_for_url

    repos = [
        SimpleNamespace(id=1, html_url="https://github.com/acme/demo", full_name="acme/demo"),
        SimpleNamespace(id=2, html_url="https://github.com/acme/other", full_name="acme/other"),
    ]
    found = match_repository_for_url("https://github.com/acme/demo", repos)
    assert found is not None and found.id == 1
    found = match_repository_for_url("https://github.com/acme/demo/tree/main", repos)
    assert found is not None and found.id == 1
    assert match_repository_for_url("https://github.com/acme/missing", repos) is None


def test_github_management_roles():
    member = SimpleNamespace(role=RoleEnum.TEAM_MEMBER)
    lead = SimpleNamespace(role=RoleEnum.TEAM_LEAD)
    admin = SimpleNamespace(role=RoleEnum.ADMIN)
    with pytest.raises(HTTPException) as exc:
        assert_can_manage_github(member)
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as lead_exc:
        assert_can_manage_github(lead)
    assert lead_exc.value.status_code == 403
    assert_can_manage_github(admin)


@pytest.mark.asyncio
async def test_github_request_401_sanitized(monkeypatch):
    from app.services import github as github_service

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def request(self, method, url, headers=None, params=None, json=None):
            assert headers["Authorization"].startswith("Bearer ")
            return httpx.Response(403, json={"message": "Bearer ghs_should_not_leak"})

    monkeypatch.setattr(github_service.httpx, "AsyncClient", FakeClient)
    with pytest.raises(HTTPException) as exc:
        await github_service._request("GET", "/installation/repositories", token="ghs_should_not_leak", action="list")
    assert "ghs_should_not_leak" not in str(exc.value.detail)
