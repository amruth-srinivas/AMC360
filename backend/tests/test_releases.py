"""Release hierarchy and git-tag helpers — no live GitHub or database calls."""

from types import SimpleNamespace

from app.models.entities import IssueStatus, IssueType
from app.schemas.common import ReleaseGitRead
from app.services.releases import (
    build_release_hierarchy,
    folder_matches_version,
    generate_notes_markdown,
    resolve_release_folder,
)


def _issue(**kwargs):
    defaults = {
        "labels": [],
        "epic_color": None,
        "rank": 0.0,
        "status": IssueStatus.TODO,
        "parent_id": None,
        "key": "KEY",
        "title": "Title",
    }
    defaults.update(kwargs)
    return SimpleNamespace(**defaults)


def _sample_tree():
    epic = _issue(id=1, type=IssueType.EPIC, title="Fourth Deployment", key="QMSNMTC-27", epic_color="#6366F1")
    story = _issue(id=2, type=IssueType.STORY, parent_id=1, title="Report Fixes", key="QMSNMTC-28", rank=1)
    bug = _issue(id=3, type=IssueType.BUG, parent_id=2, title="Unit data missing", key="QMSNMTC-30", rank=1)
    task = _issue(id=4, type=IssueType.TASK, parent_id=2, title="Decimal actuals", key="QMSNMTC-32", rank=2)
    direct = _issue(id=5, type=IssueType.TASK, parent_id=1, title="Direct task", key="QMSNMTC-40", rank=9)
    nested_epic = _issue(id=6, type=IssueType.EPIC, parent_id=1, title="Should skip", key="QMSNMTC-99")
    return build_release_hierarchy(
        [epic.id],
        [epic, story, bug, task, direct, nested_epic],
        {1: (3, 1, 33), 2: (2, 1, 50)},
    )


def test_release_hierarchy_nests_story_then_tasks():
    tree = _sample_tree()
    assert len(tree) == 1
    root = tree[0]
    assert root.type == IssueType.EPIC
    assert root.key == "QMSNMTC-27"
    assert [child.key for child in root.children] == ["QMSNMTC-28", "QMSNMTC-40"]
    story_node = root.children[0]
    assert story_node.type == IssueType.STORY
    assert [child.key for child in story_node.children] == ["QMSNMTC-30", "QMSNMTC-32"]
    assert story_node.children[0].type == IssueType.BUG
    assert root.children[1].type == IssueType.TASK
    assert root.children[1].parent_id == 1


def test_generate_notes_follows_epic_story_task_hierarchy():
    markdown = generate_notes_markdown(
        "v4",
        _sample_tree(),
        github_url="https://github.com/acme/demo",
        git=ReleaseGitRead(
            sha="abcdef1234567",
            title="Ship planner",
            tag="v4",
            tagged=False,
            repository_full_name="acme/demo",
            ref="main",
        ),
    )
    assert markdown.startswith("# Release v4\n")
    assert "## Epic QMSNMTC-27: Fourth Deployment" in markdown
    assert "### Story QMSNMTC-28: Report Fixes" in markdown
    assert "**QMSNMTC-30** (Bug, todo)" in markdown
    assert "**QMSNMTC-32** (Task, todo)" in markdown
    assert "### Other work" in markdown
    assert "QMSNMTC-40" in markdown
    assert "QMSNMTC-99" not in markdown
    assert "## Feature" not in markdown
    assert "### Fix" not in markdown
    assert "## Fix" not in markdown
    assert "Repository: https://github.com/acme/demo" in markdown
    assert "`abcdef1`" in markdown
    assert "`v4`" in markdown
    assert "Branch: `main`" in markdown
    assert "will tag" not in markdown.lower()
    assert "tagged" not in markdown.lower()


def test_generate_notes_empty_hierarchy():
    markdown = generate_notes_markdown("v4", [])
    assert "No linked issues yet." in markdown
    assert markdown.startswith("# Release v4\n")


def test_folder_matches_version_aliases():
    assert folder_matches_version("v4", "v4")
    assert folder_matches_version("4", "v4")
    assert folder_matches_version("Release v4", "v4")
    assert not folder_matches_version("v5", "v4")


def test_resolve_release_folder_prefers_stored_id():
    stored = SimpleNamespace(id=9, name="Deployment pack", parent_id=1)
    named = SimpleNamespace(id=3, name="v4", parent_id=1)
    root = SimpleNamespace(id=1, name="Release", parent_id=None)
    row = SimpleNamespace(report_folder_id=9, version="v4")
    assert resolve_release_folder(row, [root, named, stored]) is stored
    row.report_folder_id = None
    assert resolve_release_folder(row, [root, named, stored]) is named
    row.version = "v9"
    assert resolve_release_folder(row, [root, named, stored]) is None

