"""Personal home-screen payload for the signed-in user."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import (
    Approval,
    ApprovalStatus,
    CalendarEvent,
    CalendarEventAttendee,
    CalendarEventStatus,
    Issue,
    IssueAssignee,
    IssueStatus,
    IssueType,
    Project,
    ProjectDocument,
    ProjectDocumentCategory,
    ProjectMember,
    ProjectStatus,
    ProjectTeamLead,
    ReportSubmission,
    RoleEnum,
    SubmissionStatus,
    Ticket,
    TicketStatus,
    User,
)
from app.schemas.common import (
    DashboardApprovalItem,
    DashboardCounts,
    DashboardEventItem,
    DashboardProjectItem,
    DashboardRead,
    DashboardIssueActivity,
    DashboardIssueSlice,
    DashboardReportItem,
    DashboardWorkItem,
)

IST = ZoneInfo("Asia/Kolkata")
OPEN_ISSUE = {
    IssueStatus.BACKLOG,
    IssueStatus.TODO,
    IssueStatus.IN_PROGRESS,
    IssueStatus.BLOCKED,
    IssueStatus.IN_REVIEW,
}
OPEN_TICKET = {
    TicketStatus.OPEN,
    TicketStatus.IN_PROGRESS,
    TicketStatus.IN_REVIEW,
}
WORK_ISSUE_TYPES = {IssueType.TASK, IssueType.BUG, IssueType.STORY}
ISSUE_STATUS_ORDER = [
    IssueStatus.BACKLOG,
    IssueStatus.TODO,
    IssueStatus.IN_PROGRESS,
    IssueStatus.BLOCKED,
    IssueStatus.IN_REVIEW,
    IssueStatus.DONE,
]
ISSUE_PRIORITY_ORDER = ["P0", "P1", "P2", "P3"]
PRIORITY_RANK = {"P0": 0, "P1": 1, "P2": 2, "P3": 3}
MY_WORK_LIMIT = 12
DUE_SOON_LIMIT = 8
EVENT_LIMIT = 8
APPROVAL_LIMIT = 6
PROJECT_LIMIT = 8
UNASSIGNED_LIMIT = 8
REPORT_LIMIT = 6
AMC_LIMIT = 6


def _month_starts(today: date, count: int = 6) -> list[date]:
    year = today.year
    month = today.month
    starts: list[date] = []
    for _ in range(count):
        starts.append(date(year, month, 1))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    starts.reverse()
    return starts


def _month_label(value: date) -> str:
    return value.strftime("%b")


def today_ist(now: datetime | None = None) -> date:
    stamp = now or datetime.now(IST)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=IST)
    return stamp.astimezone(IST).date()


def as_date(value: date | datetime | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=IST)
        return value.astimezone(IST).date()
    return value


def due_bucket(due: date | None, today: date) -> str:
    if due is None:
        return "none"
    if due < today:
        return "overdue"
    if due == today:
        return "today"
    if due <= today + timedelta(days=7):
        return "soon"
    return "later"


def _work_sort_key(item: DashboardWorkItem) -> tuple:
    bucket_rank = {"overdue": 0, "today": 1, "soon": 2, "later": 3, "none": 4}
    due_ord = item.due_date.toordinal() if item.due_date else 10**9
    return (
        bucket_rank.get(item.due_bucket, 9),
        due_ord,
        PRIORITY_RANK.get(item.priority or "P3", 9),
        item.title.lower(),
    )


async def _visible_project_ids(db: AsyncSession, user: User) -> set[int]:
    if user.role == RoleEnum.ADMIN:
        result = await db.execute(select(Project.id))
        return set(result.scalars().all())

    member_result = await db.execute(
        select(ProjectMember.project_id).where(ProjectMember.user_id == user.id)
    )
    lead_result = await db.execute(
        select(ProjectTeamLead.project_id).where(ProjectTeamLead.user_id == user.id)
    )
    legacy = await db.execute(select(Project.id).where(Project.team_lead_id == user.id))
    return set(member_result.scalars().all()) | set(lead_result.scalars().all()) | set(legacy.scalars().all())


async def _lead_project_ids(db: AsyncSession, user: User, visible: set[int]) -> set[int]:
    if user.role == RoleEnum.ADMIN:
        return set(visible)
    if not visible:
        return set()
    lead_result = await db.execute(
        select(ProjectTeamLead.project_id).where(
            ProjectTeamLead.user_id == user.id,
            ProjectTeamLead.project_id.in_(visible),
        )
    )
    legacy = await db.execute(
        select(Project.id).where(Project.team_lead_id == user.id, Project.id.in_(visible))
    )
    return set(lead_result.scalars().all()) | set(legacy.scalars().all())


def _issue_item(
    issue: Issue,
    project: Project,
    today: date,
    *,
    assignee_name: str | None = None,
    story: Issue | None = None,
) -> DashboardWorkItem:
    due = as_date(issue.due_date)
    return DashboardWorkItem(
        kind="issue",
        id=issue.id,
        project_id=project.id,
        project_name=project.name,
        project_no=project.project_no,
        key=issue.key,
        title=issue.title,
        status=issue.status.value,
        type=issue.type.value,
        priority=issue.priority.value if issue.priority else None,
        due_date=due,
        due_bucket=due_bucket(due, today),
        assignee_name=assignee_name,
        story_key=story.key if story else None,
        story_title=story.title if story else None,
    )


async def _stories_for(db: AsyncSession, issues: list[Issue]) -> dict[int, Issue]:
    """Map each issue to its parent story, walking one extra level when needed."""
    if not issues:
        return {}
    by_id = {issue.id: issue for issue in issues}

    async def load(ids: set[int]) -> None:
        missing = {issue_id for issue_id in ids if issue_id not in by_id}
        if not missing:
            return
        result = await db.execute(
            select(Issue).where(Issue.id.in_(missing), Issue.deleted_at.is_(None))
        )
        for row in result.scalars().all():
            by_id[row.id] = row

    await load({issue.parent_id for issue in issues if issue.parent_id})
    grandparents: set[int] = set()
    for issue in issues:
        parent = by_id.get(issue.parent_id) if issue.parent_id else None
        if parent and parent.type != IssueType.STORY and parent.parent_id:
            grandparents.add(parent.parent_id)
    await load(grandparents)

    stories: dict[int, Issue] = {}
    for issue in issues:
        parent = by_id.get(issue.parent_id) if issue.parent_id else None
        if parent is None:
            continue
        if parent.type == IssueType.STORY:
            stories[issue.id] = parent
            continue
        grand = by_id.get(parent.parent_id) if parent.parent_id else None
        if grand and grand.type == IssueType.STORY:
            stories[issue.id] = grand
    return stories


def _ticket_item(
    ticket: Ticket,
    project: Project,
    today: date,
    *,
    assignee_name: str | None = None,
) -> DashboardWorkItem:
    due = as_date(ticket.due_date)
    return DashboardWorkItem(
        kind="ticket",
        id=ticket.id,
        project_id=project.id,
        project_name=project.name,
        project_no=project.project_no,
        key=ticket.ticket_number or f"T-{ticket.id}",
        title=ticket.title,
        status=ticket.status.value,
        type=ticket.category.value if ticket.category else "ticket",
        priority=ticket.priority.value if ticket.priority else None,
        due_date=due,
        due_bucket=due_bucket(due, today),
        assignee_name=assignee_name,
    )


async def build_dashboard(db: AsyncSession, user: User, *, now: datetime | None = None) -> DashboardRead:
    today = today_ist(now)
    week_end = today + timedelta(days=7)
    visible = await _visible_project_ids(db, user)
    lead_ids = await _lead_project_ids(db, user, visible)
    is_lead = user.role == RoleEnum.ADMIN or bool(lead_ids)

    projects_by_id: dict[int, Project] = {}
    if visible:
        proj_result = await db.execute(select(Project).where(Project.id.in_(visible)))
        projects_by_id = {row.id: row for row in proj_result.scalars().all()}

    assigned_issue_ids = select(IssueAssignee.issue_id).where(IssueAssignee.user_id == user.id)
    my_issues: list[DashboardWorkItem] = []
    if visible:
        issue_result = await db.execute(
            select(Issue).where(
                Issue.deleted_at.is_(None),
                Issue.project_id.in_(visible),
                Issue.status.in_(OPEN_ISSUE),
                Issue.type.in_(WORK_ISSUE_TYPES),
                or_(Issue.assignee_id == user.id, Issue.id.in_(assigned_issue_ids)),
            )
        )
        assigned_issues = list(issue_result.scalars().all())
        stories = await _stories_for(db, assigned_issues)
        for issue in assigned_issues:
            project = projects_by_id.get(issue.project_id)
            if project:
                my_issues.append(_issue_item(issue, project, today, story=stories.get(issue.id)))

    my_tickets: list[DashboardWorkItem] = []
    if visible and user.role != RoleEnum.INTERN:
        ticket_result = await db.execute(
            select(Ticket).where(
                Ticket.project_id.in_(visible),
                Ticket.assignee_id == user.id,
                Ticket.status.in_(OPEN_TICKET),
            )
        )
        for ticket in ticket_result.scalars().all():
            project = projects_by_id.get(ticket.project_id)
            if project:
                my_tickets.append(_ticket_item(ticket, project, today))

    my_work_all = sorted([*my_issues, *my_tickets], key=_work_sort_key)
    due_soon_all = [item for item in my_work_all if item.due_bucket in {"overdue", "today", "soon"}]

    week_start = datetime.combine(today, datetime.min.time(), tzinfo=IST)
    week_end_dt = datetime.combine(week_end, datetime.max.time(), tzinfo=IST)
    attendee_event_ids = select(CalendarEventAttendee.event_id).where(
        CalendarEventAttendee.user_id == user.id
    )
    mine_or_team = [
        CalendarEvent.owner_id == user.id,
        CalendarEvent.id.in_(attendee_event_ids),
    ]
    if visible:
        mine_or_team.append(CalendarEvent.project_id.in_(visible))
    event_filters = [
        CalendarEvent.status.notin_([CalendarEventStatus.CANCELLED, CalendarEventStatus.DONE]),
        or_(*mine_or_team),
        or_(
            CalendarEvent.status == CalendarEventStatus.OVERDUE,
            CalendarEvent.start_at.between(week_start, week_end_dt),
        ),
    ]
    week_events: list[DashboardEventItem] = []
    event_result = None
    if user.role != RoleEnum.INTERN:
        event_result = await db.execute(
            select(CalendarEvent).where(*event_filters).order_by(CalendarEvent.start_at.asc())
        )
    event_rows = event_result.scalars().all() if event_result is not None else []
    seen_events: set[int] = set()
    for event in event_rows:
        if event.id in seen_events:
            continue
        seen_events.add(event.id)
        project = projects_by_id.get(event.project_id) if event.project_id else None
        week_events.append(
            DashboardEventItem(
                id=event.id,
                project_id=event.project_id,
                project_name=project.name if project else None,
                title=event.title,
                type=event.type,
                status=event.status.value,
                start_at=event.start_at,
                color=event.color,
            )
        )

    approval_result = await db.execute(
        select(Approval)
        .where(Approval.approver_id == user.id, Approval.status == ApprovalStatus.PENDING)
        .order_by(Approval.created_at.desc())
    )
    pending_approvals = [
        DashboardApprovalItem(
            id=row.id,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            status=row.status,
            created_at=row.created_at,
        )
        for row in approval_result.scalars().all()
    ]

    amc_doc_result = await db.execute(
        select(ProjectDocument.project_id).where(
            ProjectDocument.category == ProjectDocumentCategory.AMC_TERMS
        )
    )
    amc_doc_projects = set(amc_doc_result.scalars().all())

    my_projects: list[DashboardProjectItem] = []
    amc_alerts: list[DashboardProjectItem] = []
    for project in sorted(projects_by_id.values(), key=lambda row: row.name.lower()):
        missing_amc = not project.amc_terms_object_key and project.id not in amc_doc_projects
        item = DashboardProjectItem(
            id=project.id,
            project_no=project.project_no,
            name=project.name,
            client_name=project.client_name,
            status=project.status,
            is_lead=project.id in lead_ids,
            missing_amc=missing_amc,
        )
        my_projects.append(item)
        if missing_amc and project.status == ProjectStatus.ACTIVE:
            amc_alerts.append(item)

    unassigned: list[DashboardWorkItem] = []
    if is_lead and lead_ids:
        no_assignees = ~Issue.id.in_(select(IssueAssignee.issue_id))
        unassigned_issues = await db.execute(
            select(Issue).where(
                Issue.deleted_at.is_(None),
                Issue.project_id.in_(lead_ids),
                Issue.status.in_(OPEN_ISSUE),
                Issue.type.in_({IssueType.TASK, IssueType.BUG}),
                Issue.assignee_id.is_(None),
                no_assignees,
            )
        )
        open_unassigned = list(unassigned_issues.scalars().all())
        unassigned_stories = await _stories_for(db, open_unassigned)
        for issue in open_unassigned:
            project = projects_by_id.get(issue.project_id)
            if project:
                unassigned.append(
                    _issue_item(issue, project, today, story=unassigned_stories.get(issue.id))
                )

        unassigned_tickets = await db.execute(
            select(Ticket).where(
                Ticket.project_id.in_(lead_ids),
                Ticket.status.in_(OPEN_TICKET),
                Ticket.assignee_id.is_(None),
            )
        )
        for ticket in unassigned_tickets.scalars().all():
            project = projects_by_id.get(ticket.project_id)
            if project:
                unassigned.append(_ticket_item(ticket, project, today))
        unassigned = sorted(unassigned, key=_work_sort_key)

    reports: list[DashboardReportItem] = []
    if visible:
        waiting = {SubmissionStatus.DRAFT, SubmissionStatus.REJECTED, SubmissionStatus.SUBMITTED}
        report_result = await db.execute(
            select(ReportSubmission)
            .where(
                ReportSubmission.project_id.in_(visible),
                ReportSubmission.status.in_(waiting),
            )
            .order_by(ReportSubmission.created_at.desc())
        )
        for row in report_result.scalars().all():
            mine = row.submitted_by == user.id
            waiting_review = is_lead and row.status == SubmissionStatus.SUBMITTED
            if not mine and not waiting_review:
                continue
            project = projects_by_id.get(row.project_id)
            if not project:
                continue
            reports.append(
                DashboardReportItem(
                    id=row.id,
                    project_id=row.project_id,
                    project_name=project.name,
                    period=row.period,
                    status=row.status,
                )
            )

    assigned_ids = set(
        (await db.execute(select(IssueAssignee.issue_id).where(IssueAssignee.user_id == user.id))).scalars().all()
    )
    visible_issues: list[Issue] = []
    if visible:
        issue_rows = await db.execute(
            select(Issue).where(
                Issue.deleted_at.is_(None),
                Issue.project_id.in_(visible),
                Issue.type.in_(WORK_ISSUE_TYPES),
            )
        )
        for issue in issue_rows.scalars().all():
            manages = user.role == RoleEnum.ADMIN or issue.project_id in lead_ids
            assigned = issue.assignee_id == user.id or issue.id in assigned_ids
            if manages or assigned:
                visible_issues.append(issue)

    issues_closed = sum(1 for issue in visible_issues if issue.status == IssueStatus.DONE)
    issues_open = sum(1 for issue in visible_issues if issue.status in OPEN_ISSUE)
    status_counts = {status.value: 0 for status in ISSUE_STATUS_ORDER}
    priority_counts = {priority: 0 for priority in ISSUE_PRIORITY_ORDER}
    for issue in visible_issues:
        status_counts[issue.status.value] = status_counts.get(issue.status.value, 0) + 1
        if issue.status in OPEN_ISSUE:
            priority_counts[issue.priority.value] = priority_counts.get(issue.priority.value, 0) + 1

    month_starts = _month_starts(today)
    month_index = {(item.year, item.month): index for index, item in enumerate(month_starts)}
    created_series = [0] * len(month_starts)
    closed_series = [0] * len(month_starts)
    for issue in visible_issues:
        created = as_date(issue.created_at)
        if created:
            index = month_index.get((created.year, created.month))
            if index is not None:
                created_series[index] += 1
        if issue.status == IssueStatus.DONE:
            closed_on = as_date(issue.updated_at)
            if closed_on:
                index = month_index.get((closed_on.year, closed_on.month))
                if index is not None:
                    closed_series[index] += 1

    active_count = sum(1 for item in my_projects if item.status == ProjectStatus.ACTIVE)
    completed_count = sum(1 for item in my_projects if item.status == ProjectStatus.COMPLETED)

    counts = DashboardCounts(
        due_today=sum(1 for item in my_work_all if item.due_bucket == "today"),
        overdue=sum(1 for item in my_work_all if item.due_bucket == "overdue"),
        my_open_work=len(my_work_all),
        pending_approvals=len(pending_approvals),
        upcoming_events=len(week_events),
        my_projects=len(my_projects),
        unassigned=len(unassigned),
        active_projects=active_count,
        completed_projects=completed_count,
        amcs_missing_terms=len(amc_alerts),
        reports_waiting=len(reports),
        issues_closed=issues_closed,
        issues_open=issues_open,
    )

    return DashboardRead(
        display_name=user.name,
        role=user.role,
        is_lead=is_lead,
        counts=counts,
        my_work=my_work_all[:MY_WORK_LIMIT],
        due_soon=due_soon_all[:DUE_SOON_LIMIT],
        week_events=week_events[:EVENT_LIMIT],
        pending_approvals=pending_approvals[:APPROVAL_LIMIT],
        my_projects=my_projects[:PROJECT_LIMIT],
        unassigned=unassigned[:UNASSIGNED_LIMIT],
        reports=reports[:REPORT_LIMIT],
        amc_alerts=amc_alerts[:AMC_LIMIT] if is_lead else [],
        issue_activity=DashboardIssueActivity(
            labels=[_month_label(item) for item in month_starts],
            created=created_series,
            closed=closed_series,
        ),
        issues_by_status=[DashboardIssueSlice(key=status.value, count=status_counts[status.value]) for status in ISSUE_STATUS_ORDER],
        open_issues_by_priority=[DashboardIssueSlice(key=priority, count=priority_counts[priority]) for priority in ISSUE_PRIORITY_ORDER],
    )
