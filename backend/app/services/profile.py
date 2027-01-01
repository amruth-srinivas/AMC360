"""Signed-in profile: account details, projects worked in, and issue totals."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    Issue,
    IssueAssignee,
    IssueStatus,
    IssueType,
    Project,
    ProjectMember,
    ProjectTeamLead,
    User,
)
from app.schemas.common import ProfileIssueItem, ProfileProjectItem, ProfileRead, UserRead
from app.services.interns import serialize_user

WORK_TYPES = {IssueType.TASK, IssueType.BUG, IssueType.STORY}
OPEN_STATUSES = {
    IssueStatus.BACKLOG,
    IssueStatus.TODO,
    IssueStatus.IN_PROGRESS,
    IssueStatus.BLOCKED,
    IssueStatus.IN_REVIEW,
}
RECENT_CLOSED = 5


async def build_profile(db: AsyncSession, user: User) -> ProfileRead:
    member_ids = set(
        (await db.execute(select(ProjectMember.project_id).where(ProjectMember.user_id == user.id))).scalars().all()
    )
    lead_ids = set(
        (await db.execute(select(ProjectTeamLead.project_id).where(ProjectTeamLead.user_id == user.id))).scalars().all()
    )
    legacy_leads = set(
        (await db.execute(select(Project.id).where(Project.team_lead_id == user.id))).scalars().all()
    )
    lead_ids |= legacy_leads

    assigned_issue_ids = select(IssueAssignee.issue_id).where(IssueAssignee.user_id == user.id)
    issue_result = await db.execute(
        select(Issue).where(
            Issue.deleted_at.is_(None),
            Issue.type.in_(WORK_TYPES),
            or_(
                Issue.assignee_id == user.id,
                Issue.reporter_id == user.id,
                Issue.id.in_(assigned_issue_ids),
            ),
        )
    )
    issues = list(issue_result.scalars().all())
    assigned_ids = set(
        (await db.execute(select(IssueAssignee.issue_id).where(IssueAssignee.user_id == user.id))).scalars().all()
    )
    assigned = [issue for issue in issues if issue.assignee_id == user.id or issue.id in assigned_ids]

    worked_ids = member_ids | lead_ids | {issue.project_id for issue in issues}
    projects: list[ProfileProjectItem] = []
    projects_by_id: dict[int, Project] = {}
    if worked_ids:
        project_rows = await db.execute(select(Project).where(Project.id.in_(worked_ids)))
        projects_by_id = {row.id: row for row in project_rows.scalars().all()}
        for project in sorted(projects_by_id.values(), key=lambda row: row.name.lower()):
            projects.append(
                ProfileProjectItem(
                    id=project.id,
                    project_no=project.project_no,
                    name=project.name,
                    client_name=project.client_name,
                    status=project.status,
                    role="Team lead" if project.id in lead_ids else "Team member",
                )
            )

    closed = [issue for issue in assigned if issue.status == IssueStatus.DONE]
    closed.sort(key=lambda issue: issue.updated_at, reverse=True)
    recent: list[ProfileIssueItem] = []
    for issue in closed[:RECENT_CLOSED]:
        project = projects_by_id.get(issue.project_id)
        if project is None:
            project = await db.get(Project, issue.project_id)
        if project is None:
            continue
        recent.append(
            ProfileIssueItem(
                id=issue.id,
                project_id=issue.project_id,
                project_name=project.name,
                key=issue.key,
                title=issue.title,
                status=issue.status,
                priority=issue.priority,
                updated_at=issue.updated_at,
            )
        )

    return ProfileRead(
        user=await serialize_user(db, user),
        projects=projects,
        issues_assigned=len(assigned),
        issues_open=sum(1 for issue in assigned if issue.status in OPEN_STATUSES),
        issues_closed=len(closed),
        recent_closed=recent,
    )
