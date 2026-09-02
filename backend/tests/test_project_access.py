from types import SimpleNamespace

from app.api.deps import is_project_manager
from app.models.entities import IssueStatus, RoleEnum
from app.services.crud import normalize_team_lead_ids
from app.services.issues import member_forbidden_status_change


class _EmptyResult:
    def scalar_one_or_none(self):
        return None

    def scalars(self):
        return self

    def all(self):
        return []


class _HitResult:
    def scalar_one_or_none(self):
        return 1


class _FakeDb:
    def __init__(self, project, junction_leads=None):
        self.project = project
        self.junction_leads = set(junction_leads or [])

    async def get(self, _model, project_id):
        if self.project and self.project.id == project_id:
            return self.project
        return None

    async def execute(self, stmt):
        user_id = None
        for criterion in getattr(stmt, "_where_criteria", ()):
            left = getattr(criterion, "left", None)
            right = getattr(criterion, "right", None)
            key = getattr(left, "key", None)
            value = getattr(right, "value", None)
            if key == "user_id" and value is not None:
                user_id = value
        if user_id in self.junction_leads:
            return _HitResult()
        return _EmptyResult()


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


async def test_is_project_manager_accepts_additional_leads():
    project = SimpleNamespace(id=7, team_lead_id=3)
    db = _FakeDb(project, junction_leads={3, 4})
    extra_lead = SimpleNamespace(id=4, role=RoleEnum.TEAM_LEAD)
    member = SimpleNamespace(id=9, role=RoleEnum.TEAM_MEMBER)

    assert await is_project_manager(7, extra_lead, db) is True
    assert await is_project_manager(7, member, db) is False


def test_normalize_team_lead_ids():
    assert normalize_team_lead_ids([4, 3, 4], None) == [4, 3]
    assert normalize_team_lead_ids(None, 8) == [8]
    assert normalize_team_lead_ids([], 8) == []
    assert normalize_team_lead_ids(None, None) == []


def test_members_cannot_close_or_reopen():
    assert member_forbidden_status_change(IssueStatus.IN_PROGRESS, IssueStatus.IN_REVIEW) is False
    assert member_forbidden_status_change(IssueStatus.IN_REVIEW, IssueStatus.DONE) is True
    assert member_forbidden_status_change(IssueStatus.DONE, IssueStatus.IN_REVIEW) is True
    assert member_forbidden_status_change(IssueStatus.DONE, None) is False
