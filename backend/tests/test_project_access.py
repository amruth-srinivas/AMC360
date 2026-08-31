from types import SimpleNamespace

from app.api.deps import is_project_manager
from app.models.entities import IssueStatus, RoleEnum
from app.services.issues import member_forbidden_status_change


class _FakeDb:
    def __init__(self, project):
        self.project = project

    async def get(self, _model, project_id):
        if self.project and self.project.id == project_id:
            return self.project
        return None


async def test_is_project_manager_roles():
    project = SimpleNamespace(id=7, team_lead_id=3)
    db = _FakeDb(project)
    admin = SimpleNamespace(id=1, role=RoleEnum.ADMIN)
    lead = SimpleNamespace(id=3, role=RoleEnum.TEAM_LEAD)
    other_lead = SimpleNamespace(id=4, role=RoleEnum.TEAM_LEAD)
    member = SimpleNamespace(id=9, role=RoleEnum.TEAM_MEMBER)

    assert await is_project_manager(7, admin, db) is True
    assert await is_project_manager(7, lead, db) is True
    assert await is_project_manager(7, other_lead, db) is False
    assert await is_project_manager(7, member, db) is False


def test_members_cannot_close_or_reopen():
    assert member_forbidden_status_change(IssueStatus.IN_PROGRESS, IssueStatus.IN_REVIEW) is False
    assert member_forbidden_status_change(IssueStatus.IN_REVIEW, IssueStatus.DONE) is True
    assert member_forbidden_status_change(IssueStatus.DONE, IssueStatus.IN_REVIEW) is True
    assert member_forbidden_status_change(IssueStatus.DONE, None) is False
