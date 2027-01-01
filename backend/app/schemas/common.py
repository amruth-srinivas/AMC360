from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, computed_field

from app.models.entities import (
    ApprovalStatus,
    BackupStatus,
    BugSeverity,
    CalendarEventStatus,
    DevelopmentActivityType,
    DrillOutcome,
    IssuePriority,
    IssueStatus,
    IssueType,
    ProjectStatus,
    RCAStatus,
    ReleaseStatus,
    ReportTemplateType,
    InternReportKind,
    RoleEnum,
    SprintStatus,
    SubmissionStatus,
    TicketCategory,
    TicketIssueType,
    TicketPriority,
    TicketSource,
    TicketStatus,
    UserPresenceStatus,
)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class MessageResponse(BaseModel):
    message: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserRead"


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, description="Email or employee ID")
    password: str


class UserBase(BaseModel):
    name: str
    employee_id: str | None = None
    email: EmailStr
    phone: str | None = None
    designation: str | None = None
    role: RoleEnum
    is_active: bool = True
    status_presence: UserPresenceStatus = UserPresenceStatus.AVAILABLE
    status_message: str | None = None
    linkedin_url: str | None = None
    github_url: str | None = None
    website_url: str | None = None
    bio: str | None = None
    birthday: date | None = None
    mentor_id: int | None = None
    college_name: str | None = None
    course: str | None = None
    internship_start: date | None = None
    internship_end: date | None = None
    intern_profile_completed: bool = False
    has_seen_issues_tour: bool = False


class UserCreate(UserBase):
    password: str
    project_ids: list[int] = []


class UserUpdate(BaseModel):
    name: str | None = None
    employee_id: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    designation: str | None = None
    role: RoleEnum | None = None
    password: str | None = None
    is_active: bool | None = None
    status_presence: UserPresenceStatus | None = None
    status_message: str | None = None
    linkedin_url: str | None = None
    github_url: str | None = None
    website_url: str | None = None
    bio: str | None = None
    birthday: date | None = None
    mentor_id: int | None = None
    project_ids: list[int] | None = None
    college_name: str | None = None
    course: str | None = None
    internship_start: date | None = None
    internship_end: date | None = None
    intern_profile_completed: bool | None = None
    avatar_object_key: str | None = None
    avatar_content_type: str | None = None
    has_seen_issues_tour: bool | None = None


class UserSelfUpdate(BaseModel):
    """Profile fields a signed-in user may change for themselves (no role/active)."""

    name: str | None = None
    employee_id: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    designation: str | None = None
    password: str | None = None
    status_presence: UserPresenceStatus | None = None
    status_message: str | None = Field(default=None, max_length=280)
    linkedin_url: str | None = Field(default=None, max_length=500)
    github_url: str | None = Field(default=None, max_length=500)
    website_url: str | None = Field(default=None, max_length=500)
    bio: str | None = Field(default=None, max_length=500)
    birthday: date | None = None


class InternProfileUpdate(BaseModel):
    college_name: str = Field(..., min_length=2, max_length=255)
    course: str = Field(..., min_length=2, max_length=255)
    internship_start: date
    internship_end: date
    birthday: date | None = None


class InternReportReview(BaseModel):
    review_note: str | None = Field(default=None, max_length=500)


class InternReportRead(BaseModel):
    id: int
    intern_id: int
    intern_name: str
    kind: InternReportKind
    title: str
    period_start: date | None = None
    period_end: date | None = None
    notes: str | None = None
    filename: str
    content_type: str | None = None
    file_size: int
    reviewed_by: int | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None
    review_note: str | None = None
    created_at: datetime


class InternSummary(BaseModel):
    id: int
    name: str
    email: str
    employee_id: str | None = None
    designation: str | None = None
    mentor_id: int | None = None
    mentor_name: str | None = None
    college_name: str | None = None
    course: str | None = None
    internship_start: date | None = None
    internship_end: date | None = None
    intern_profile_completed: bool = False
    project_ids: list[int] = []
    project_names: list[str] = []
    report_count: int = 0
    pending_reports: int = 0
    is_active: bool = True


class UserRead(UserBase, ORMModel):
    id: int
    created_at: datetime
    avatar_object_key: str | None = Field(default=None, exclude=True)
    mentor_name: str | None = None
    project_ids: list[int] = []
    project_names: list[str] = []

    @computed_field  # type: ignore[prop-decorator]
    @property
    def has_avatar(self) -> bool:
        return bool(self.avatar_object_key)


class ContactPerson(BaseModel):
    name: str = Field(..., min_length=1)
    designation: str | None = None
    email: str | None = None
    phone: str | None = None


class ProjectUserSummary(ORMModel):
    id: int
    name: str
    email: str
    designation: str | None = None
    role: RoleEnum
    avatar_object_key: str | None = Field(default=None, exclude=True)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def has_avatar(self) -> bool:
        return bool(self.avatar_object_key)


class ProjectBase(BaseModel):
    project_no: str
    name: str
    client_name: str
    customer_name: str | None = None
    details: str | None = None
    contact_persons: list[ContactPerson] = []
    company_address: str | None = None
    status: ProjectStatus = ProjectStatus.ACTIVE
    team_lead_id: int | None = None
    team_lead_ids: list[int] = []
    backup_policy_json: dict[str, Any] = {}
    rto_target: str | None = None
    rpo_target: str | None = None
    is_managed_project: bool = False
    member_ids: list[int] = []
    github_url: str | None = None
    github_repository_id: int | None = None


class ProjectCreate(ProjectBase):
    pass


class ProjectUpdate(BaseModel):
    project_no: str | None = None
    name: str | None = None
    client_name: str | None = None
    customer_name: str | None = None
    details: str | None = None
    contact_persons: list[ContactPerson] | None = None
    company_address: str | None = None
    status: ProjectStatus | None = None
    team_lead_id: int | None = None
    team_lead_ids: list[int] | None = None
    backup_policy_json: dict[str, Any] | None = None
    rto_target: str | None = None
    rpo_target: str | None = None
    is_managed_project: bool | None = None
    member_ids: list[int] | None = None
    github_url: str | None = None
    github_repository_id: int | None = None
    clear_github: bool = False
    amc_terms_object_key: str | None = None
    amc_terms_filename: str | None = None


class ProjectDocumentRead(ORMModel):
    id: int
    project_id: int
    category: str
    title: str | None = None
    filename: str
    object_key: str
    content_type: str | None = None
    url: str | None = None
    created_at: datetime


class ProjectRead(ORMModel):
    id: int
    project_no: str
    name: str
    client_name: str
    customer_name: str | None = None
    details: str | None = None
    contact_persons: list[ContactPerson] = []
    company_address: str | None = None
    status: ProjectStatus
    amc_terms_object_key: str | None = None
    amc_terms_filename: str | None = None
    amc_terms_url: str | None = None
    team_lead_id: int | None
    team_lead: ProjectUserSummary | None = None
    team_lead_ids: list[int] = []
    team_leads: list[ProjectUserSummary] = []
    backup_policy_json: dict[str, Any]
    rto_target: str | None
    rpo_target: str | None
    is_managed_project: bool = False
    github_url: str | None = None
    github_repository_id: int | None = None
    github_repository_full_name: str | None = None
    created_at: datetime
    member_ids: list[int] = []
    members: list[ProjectUserSummary] = []
    documents: list[ProjectDocumentRead] = []


class TemplateBase(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    type: ReportTemplateType
    schema_definition: dict[str, Any] | None = Field(default=None, alias="schema_json")
    uploaded_file_path: str | None = None


class TemplateCreate(TemplateBase):
    pass


class TemplateUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str | None = None
    type: ReportTemplateType | None = None
    schema_definition: dict[str, Any] | None = Field(default=None, alias="schema_json")
    uploaded_file_path: str | None = None


class TemplateRead(TemplateBase, ORMModel):
    id: int
    created_by: int
    created_at: datetime


class ReportSubmissionBase(BaseModel):
    template_id: int
    project_id: int
    period: str
    data_json: dict[str, Any] | None = None
    file_path: str | None = None


class ReportSubmissionCreate(ReportSubmissionBase):
    status: SubmissionStatus = SubmissionStatus.DRAFT


class ReportSubmissionRead(ReportSubmissionBase, ORMModel):
    id: int
    submitted_by: int
    status: SubmissionStatus
    reviewed_by: int | None
    reviewed_at: datetime | None
    comments: str | None
    created_at: datetime


class ApprovalDecision(BaseModel):
    approved: bool
    comment: str | None = None


class HealthCheckBase(BaseModel):
    project_id: int
    period: str
    uptime_status: str
    patches_applied: str
    observations: str | None = None


class HealthCheckCreate(HealthCheckBase):
    pass


class HealthCheckRead(HealthCheckBase, ORMModel):
    id: int
    logged_by: int
    logged_at: datetime


class DbMetricBase(BaseModel):
    project_id: int
    period: str
    cpu_pct: float
    memory_pct: float
    disk_io_notes: str | None = None


class DbMetricCreate(DbMetricBase):
    pass


class DbMetricRead(DbMetricBase, ORMModel):
    id: int
    logged_by: int
    logged_at: datetime


class BackupRunBase(BaseModel):
    project_id: int
    run_date: date
    status: BackupStatus
    storage_location: str | None = None
    notes: str | None = None


class BackupRunCreate(BackupRunBase):
    pass


class BackupRunRead(BackupRunBase, ORMModel):
    id: int
    logged_by: int


class RestorationDrillBase(BaseModel):
    project_id: int
    quarter: str
    outcome: DrillOutcome
    time_taken_mins: int
    notes: str | None = None


class RestorationDrillCreate(RestorationDrillBase):
    pass


class RestorationDrillRead(RestorationDrillBase, ORMModel):
    id: int
    performed_by: int
    performed_at: datetime


class TicketBase(BaseModel):
    project_id: int
    category: TicketCategory = TicketCategory.INCIDENT
    issue_type: TicketIssueType
    priority: TicketPriority
    title: str = Field(min_length=2, max_length=255)
    description: str = Field(min_length=2)
    details: str | None = None
    source: TicketSource = TicketSource.MANUAL
    reported_on: datetime | None = None
    assignee_id: int | None = None
    due_date: datetime | None = None


class TicketCreate(TicketBase):
    status: TicketStatus = TicketStatus.OPEN


class TicketUpdate(BaseModel):
    category: TicketCategory | None = None
    issue_type: TicketIssueType | None = None
    priority: TicketPriority | None = None
    status: TicketStatus | None = None
    title: str | None = None
    description: str | None = None
    details: str | None = None
    source: TicketSource | None = None
    reported_on: datetime | None = None
    assignee_id: int | None = None
    due_date: datetime | None = None
    status_comment: str | None = None


class TicketResolutionUpdate(BaseModel):
    resolution_summary: str | None = None
    resolution_root_cause: str | None = None
    resolution_steps: str | None = None


class TicketRead(TicketBase, ORMModel):
    id: int
    ticket_number: str | None = None
    status: TicketStatus
    raised_by: int
    resolution_summary: str | None = None
    resolution_root_cause: str | None = None
    resolution_steps: str | None = None
    created_at: datetime
    resolved_at: datetime | None
    closed_at: datetime | None


class TicketCommentCreate(BaseModel):
    comment: str = Field(min_length=1)


class TicketCommentRead(ORMModel):
    id: int
    ticket_id: int
    author_id: int
    author_name: str | None = None
    comment: str
    created_at: datetime


class TicketAttachmentRead(ORMModel):
    id: int
    ticket_id: int
    filename: str
    content_type: str | None = None
    size_bytes: int | None = None
    uploaded_by: int
    uploader_name: str | None = None
    created_at: datetime


class TicketHistoryRead(ORMModel):
    id: int
    ticket_id: int
    actor_id: int | None = None
    actor_name: str | None = None
    action: str
    detail: str | None = None
    created_at: datetime


class RCABase(BaseModel):
    ticket_id: int
    content: str | None = None
    file_path: str | None = None


class RCACreate(RCABase):
    pass


class RCARead(RCABase, ORMModel):
    id: int
    submitted_by: int
    status: RCAStatus
    reviewed_by: int | None
    reviewed_at: datetime | None


class CalendarEventTypeConfigBase(BaseModel):
    project_id: int
    name: str = Field(..., min_length=1, max_length=100)
    color: str = Field(default="#3758F9", max_length=32)
    frequency_interval: int | None = Field(default=None, ge=1)
    frequency_unit: str | None = Field(default=None, pattern="^(day|week|month|year)$")


class CalendarEventTypeConfigCreate(CalendarEventTypeConfigBase):
    pass


class CalendarEventTypeConfigUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    color: str | None = Field(default=None, max_length=32)
    frequency_interval: int | None = Field(default=None, ge=1)
    frequency_unit: str | None = Field(default=None, pattern="^(day|week|month|year)$")


class CalendarEventTypeConfigRead(CalendarEventTypeConfigBase, ORMModel):
    id: int
    created_at: datetime | None = None


class MeetingMinutePoint(BaseModel):
    id: str
    text: str = ""


class MeetingActionItem(BaseModel):
    id: str
    text: str = ""
    owner_id: int | None = None
    owner_name: str | None = None
    owner_ids: list[int] = []
    owner_names: list[str] = []
    due: str | None = None


class EventMinutes(BaseModel):
    discussion: list[MeetingMinutePoint] = []
    decisions: list[MeetingMinutePoint] = []
    actions: list[MeetingActionItem] = []
    attendees: list[str] = []
    notes: str = ""
    updated_at: datetime | None = None
    updated_by_id: int | None = None
    updated_by_name: str | None = None


class CalendarEventBase(BaseModel):
    project_id: int | None = None
    type: str = Field(..., min_length=1, max_length=100)
    event_type_id: int | None = None
    title: str
    description: str | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    due_date: datetime | None = None
    owner_id: int
    status: CalendarEventStatus = CalendarEventStatus.SCHEDULED
    color: str | None = None
    meeting_link: str | None = None
    minutes: EventMinutes = Field(default_factory=EventMinutes)
    is_milestone: bool = False
    updates: list[dict[str, Any]] = []
    milestones: list[dict[str, Any]] = []
    final_reports: list[dict[str, Any]] = []
    recurrence_rule: str | None = None


class CalendarEventCreate(CalendarEventBase):
    attendee_ids: list[int] = []


class CalendarEventUpdate(BaseModel):
    project_id: int | None = None
    type: str | None = Field(default=None, min_length=1, max_length=100)
    event_type_id: int | None = None
    title: str | None = None
    description: str | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    due_date: datetime | None = None
    owner_id: int | None = None
    status: CalendarEventStatus | None = None
    color: str | None = None
    meeting_link: str | None = None
    minutes: EventMinutes | None = None
    is_milestone: bool | None = None
    updates: list[dict[str, Any]] | None = None
    milestones: list[dict[str, Any]] | None = None
    final_reports: list[dict[str, Any]] | None = None
    recurrence_rule: str | None = None
    attendee_ids: list[int] | None = None


class CalendarEventAttendeeRead(BaseModel):
    user_id: int
    name: str
    accepted_at: datetime | None = None


class CalendarEventRead(ORMModel):
    id: int
    project_id: int | None = None
    type: str
    event_type_id: int | None = None
    title: str
    description: str | None = None
    start_at: datetime
    end_at: datetime
    due_date: datetime
    owner_id: int
    status: CalendarEventStatus
    color: str | None = None
    meeting_link: str | None = None
    minutes: EventMinutes = Field(default_factory=EventMinutes)
    is_milestone: bool = False
    updates: list[dict[str, Any]] = []
    milestones: list[dict[str, Any]] = []
    final_reports: list[dict[str, Any]] = []
    recurrence_rule: str | None = None
    attendees: list[CalendarEventAttendeeRead] = []
    project_name: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class HolidayCreate(BaseModel):
    day: date
    name: str = Field(..., min_length=1, max_length=120)


class HolidayRead(ORMModel):
    id: int
    day: date
    name: str


class CalendarDueItem(BaseModel):
    kind: str
    id: int
    key: str
    title: str
    project_id: int
    project_name: str
    due_date: str
    href: str


class CalendarOverview(BaseModel):
    events: list[CalendarEventRead] = []
    holidays: list[HolidayRead] = []
    dues: list[CalendarDueItem] = []


class ApprovalRead(ORMModel):
    id: int
    entity_type: str
    entity_id: int
    requested_by: int
    approver_id: int
    status: ApprovalStatus
    comment: str | None
    decided_at: datetime | None
    created_at: datetime


class NotificationLogRead(ORMModel):
    id: int
    user_id: int | None
    type: str
    subject: str
    sent_at: datetime
    related_entity: str | None


class ProjectReportDocumentRead(ORMModel):
    id: int
    project_id: int
    report_type_id: int
    title: str
    period_label: str | None = None
    filename: str
    content_type: str | None = None
    notes: str | None = None
    uploaded_by: int
    created_at: datetime


class ProjectReportDocumentUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    filename: str | None = Field(default=None, min_length=1, max_length=255)
    period_label: str | None = Field(default=None, max_length=120)
    notes: str | None = None


class ProjectReportPeriodRename(BaseModel):
    from_label: str = Field(..., min_length=1, max_length=120)
    to_label: str = Field(..., min_length=1, max_length=120)


class ProjectReportTypeBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    description: str | None = None
    frequency_interval: int | None = Field(default=None, ge=1)
    frequency_unit: str | None = Field(default=None, pattern="^(day|week|month|year)$")


class ProjectReportTypeCreate(ProjectReportTypeBase):
    parent_id: int | None = None


class ProjectReportTypeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    description: str | None = None
    frequency_interval: int | None = Field(default=None, ge=1)
    frequency_unit: str | None = Field(default=None, pattern="^(day|week|month|year)$")


class ProjectReportTypeRead(ProjectReportTypeBase, ORMModel):
    id: int
    project_id: int
    parent_id: int | None = None
    template_filename: str | None = None
    template_content_type: str | None = None
    has_template: bool = False
    created_by: int
    created_at: datetime
    updated_at: datetime | None = None
    documents: list[ProjectReportDocumentRead] = []


# --- Delivery issues (Jira-style workspace) ---


class SprintCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    goal: str | None = None
    start_date: date | None = None
    end_date: date | None = None


class SprintUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    goal: str | None = None
    status: SprintStatus | None = None
    start_date: date | None = None
    end_date: date | None = None


class SprintRead(ORMModel):
    id: int
    project_id: int
    name: str
    goal: str | None = None
    status: SprintStatus
    start_date: date | None = None
    end_date: date | None = None
    created_at: datetime
    updated_at: datetime
    issue_count: int = 0
    executable_total: int = 0
    executable_done: int = 0
    progress_percent: int = 0
    status_counts: dict[str, int] = {}


class SprintCompleteRequest(BaseModel):
    incomplete_destination: str = Field(
        default="backlog",
        pattern="^(backlog|next_sprint)$",
    )
    next_sprint_id: int | None = None


class IssueCreate(BaseModel):
    title: str = Field(..., min_length=1)
    type: IssueType = IssueType.TASK
    description: str | None = None
    parent_id: int | None = None
    sprint_id: int | None = None
    status: IssueStatus = IssueStatus.TODO
    priority: IssuePriority = IssuePriority.P2
    assignee_id: int | None = None
    assignee_ids: list[int] = []
    story_points: int | None = Field(default=None, ge=0, le=100)
    estimate_days: float | None = Field(default=None, ge=0, le=365)
    severity: BugSeverity | None = None
    environment: str | None = None
    steps_to_reproduce: str | None = None
    expected_result: str | None = None
    actual_result: str | None = None
    depends_on_ids: list[int] = []
    labels: list[str] = []
    epic_color: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    github_issue_number: int | None = Field(default=None, ge=1)
    github_issue_url: str | None = Field(default=None, max_length=500)


class IssueUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1)
    type: IssueType | None = None
    description: str | None = None
    parent_id: int | None = None
    sprint_id: int | None = None
    status: IssueStatus | None = None
    priority: IssuePriority | None = None
    assignee_id: int | None = None
    assignee_ids: list[int] | None = None
    story_points: int | None = Field(default=None, ge=0, le=100)
    estimate_days: float | None = Field(default=None, ge=0, le=365)
    severity: BugSeverity | None = None
    environment: str | None = None
    steps_to_reproduce: str | None = None
    expected_result: str | None = None
    actual_result: str | None = None
    depends_on_ids: list[int] | None = None
    labels: list[str] | None = None
    epic_color: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    rank: float | None = None
    clear_parent: bool = False
    clear_sprint: bool = False
    clear_assignee: bool = False


class IssueRankUpdate(BaseModel):
    before_id: int | None = None
    after_id: int | None = None
    sprint_id: int | None = None
    clear_sprint: bool = False
    status: IssueStatus | None = None


class IssueCommentCreate(BaseModel):
    body: str = Field(..., min_length=1)


class IssueCommentRead(ORMModel):
    id: int
    issue_id: int
    author_id: int
    author_name: str | None = None
    body: str
    created_at: datetime


class IssueAttachmentRead(ORMModel):
    id: int
    issue_id: int
    filename: str
    content_type: str | None = None
    size_bytes: int | None = None
    uploaded_by: int
    uploader_name: str | None = None
    created_at: datetime


class IssueRead(ORMModel):
    id: int
    project_id: int
    key: str
    type: IssueType
    parent_id: int | None = None
    sprint_id: int | None = None
    title: str
    description: str | None = None
    status: IssueStatus
    priority: IssuePriority
    assignee_id: int | None = None
    assignee_name: str | None = None
    assignee_ids: list[int] = []
    assignee_names: list[str] = []
    reporter_id: int
    reporter_name: str | None = None
    story_points: int | None = None
    estimate_days: float | None = None
    severity: BugSeverity | None = None
    environment: str | None = None
    steps_to_reproduce: str | None = None
    expected_result: str | None = None
    actual_result: str | None = None
    depends_on_ids: list[int] = []
    labels: list[str] = []
    epic_color: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    rank: float
    created_at: datetime
    updated_at: datetime
    children: list["IssueRead"] = []
    comments: list[IssueCommentRead] = []
    child_count: int = 0
    child_done_count: int = 0
    progress_percent: int = 0
    commit_count: int = 0
    github_issue_number: int | None = None
    github_issue_url: str | None = None


class BoardColumnRead(BaseModel):
    status: IssueStatus
    issues: list[IssueRead]


class BoardRead(BaseModel):
    sprint_id: int | None = None
    columns: list[BoardColumnRead]


class TimelineIssueRead(BaseModel):
    id: int
    key: str
    type: IssueType
    title: str
    parent_id: int | None = None
    start_date: date | None = None
    due_date: date | None = None
    epic_color: str | None = None
    status: IssueStatus
    estimate_days: float | None = None
    severity: BugSeverity | None = None
    children: list["TimelineIssueRead"] = []


class TimelineSprintMarker(BaseModel):
    id: int
    name: str
    start_date: date | None = None
    end_date: date | None = None
    status: SprintStatus


class TimelineRead(BaseModel):
    issues: list[TimelineIssueRead]
    sprints: list[TimelineSprintMarker]


class ReleaseEpicLink(BaseModel):
    epic_id: int


class ReleaseCreate(BaseModel):
    version: str = Field(..., min_length=1, max_length=50)
    target_date: date | None = None
    description: str | None = None
    release_notes: str | None = None
    epic_ids: list[int] = []


class ReleaseUpdate(BaseModel):
    version: str | None = Field(default=None, min_length=1, max_length=50)
    target_date: date | None = None
    clear_target_date: bool = False
    description: str | None = None
    release_notes: str | None = None
    status: ReleaseStatus | None = None
    github_repository_id: int | None = None
    git_ref: str | None = Field(default=None, max_length=255)
    clear_github_repository: bool = False


class ReleaseFolderBind(BaseModel):
    report_folder_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=150)
    parent_id: int | None = None


class ReleaseEpicRead(BaseModel):
    id: int
    key: str
    title: str
    status: IssueStatus
    epic_color: str | None = None
    child_count: int = 0
    child_done_count: int = 0
    progress_percent: int = 0


class ReleaseIssueRollupRead(BaseModel):
    id: int
    key: str
    title: str
    type: IssueType
    status: IssueStatus
    labels: list[str] = []
    parent_id: int | None = None
    epic_id: int
    epic_title: str
    epic_key: str


class ReleaseHierarchyNode(BaseModel):
    id: int
    key: str
    title: str
    type: IssueType
    status: IssueStatus
    labels: list[str] = []
    parent_id: int | None = None
    epic_color: str | None = None
    child_count: int = 0
    child_done_count: int = 0
    progress_percent: int = 0
    children: list["ReleaseHierarchyNode"] = Field(default_factory=list)


class ReleaseGitRepositoryOption(BaseModel):
    id: int
    full_name: str
    html_url: str
    default_branch: str | None = None


class ReleaseGitRead(BaseModel):
    repository_id: int | None = None
    repository_full_name: str | None = None
    repository_html_url: str | None = None
    ref: str | None = None
    sha: str | None = None
    title: str | None = None
    author_name: str | None = None
    html_url: str | None = None
    tag: str | None = None
    tag_url: str | None = None
    tagged: bool = False
    message: str | None = None
    branches: list["GitHubBranchRead"] = Field(default_factory=list)
    repositories: list[ReleaseGitRepositoryOption] = Field(default_factory=list)


class ReleaseDocumentRead(BaseModel):
    id: int
    title: str
    filename: str
    content_type: str | None = None
    created_at: datetime


class ReleaseListItemRead(ORMModel):
    id: int
    project_id: int
    version: str
    status: ReleaseStatus
    target_date: date | None = None
    released_at: datetime | None = None
    description: str | None = None
    created_by: int
    created_at: datetime
    updated_at: datetime
    progress_percent: int = 0
    child_count: int = 0
    child_done_count: int = 0
    issue_count: int = 0
    document_count: int = 0
    report_folder_id: int | None = None
    report_folder_name: str | None = None
    github_repository_id: int | None = None
    git_repository_full_name: str | None = None
    git_ref: str | None = None
    git_tag: str | None = None
    git_sha: str | None = None
    git_commit_title: str | None = None
    git_commit_url: str | None = None
    git_tag_url: str | None = None
    epics: list[ReleaseEpicRead] = []


class ReleaseDetailRead(ReleaseListItemRead):
    release_notes: str | None = None
    status_history: list[dict[str, Any]] = []
    issues: list[ReleaseIssueRollupRead] = []
    hierarchy: list[ReleaseHierarchyNode] = []
    git: ReleaseGitRead | None = None
    documents: list[ReleaseDocumentRead] = []


class ReleaseNotesDraftRead(BaseModel):
    markdown: str
    existing_notes: str | None = None


class ReleasePublishRequest(BaseModel):
    generate_notes_doc: bool = True


class GitHubRepositoryRead(ORMModel):
    id: int
    github_repo_id: int
    installation_id: int
    owner_login: str
    name: str
    full_name: str
    private: bool
    html_url: str
    default_branch: str | None = None
    enabled: bool
    created_at: datetime
    updated_at: datetime


class GitHubInstallationRead(ORMModel):
    id: int
    github_installation_id: int
    account_login: str
    account_id: int
    account_type: str
    repository_selection: str
    html_url: str | None = None
    synced_at: datetime | None = None
    repository_count: int = 0
    repositories: list[GitHubRepositoryRead] = []
    created_at: datetime
    updated_at: datetime


class GitHubStatusRead(BaseModel):
    configured: bool
    app_id: str | None = None
    installation_count: int = 0
    repository_count: int = 0
    last_synced_at: datetime | None = None
    message: str | None = None


class GitHubRepositoryEnableUpdate(BaseModel):
    enabled: bool


class GitHubBranchRead(BaseModel):
    name: str
    sha: str | None = None
    protected: bool = False
    is_default: bool = False


class GitHubBranchListRead(BaseModel):
    items: list[GitHubBranchRead]
    default_branch: str | None = None


class GitHubCommitRead(BaseModel):
    sha: str
    title: str
    message: str
    author_name: str | None = None
    author_email: str | None = None
    author_login: str | None = None
    occurred_at: datetime | None = None
    html_url: str | None = None
    repository_id: int
    repository_full_name: str
    ref: str | None = None


class GitHubCommitListRead(BaseModel):
    items: list[GitHubCommitRead]
    page: int
    per_page: int
    has_more: bool
    ref: str | None = None


class GitHubIssueRead(BaseModel):
    number: int
    title: str
    body: str | None = None
    state: str
    html_url: str
    labels: list[str] = []
    author_login: str | None = None
    created_at: datetime | None = None
    imported: bool = False


class GitHubIssueListRead(BaseModel):
    items: list[GitHubIssueRead]
    repository_full_name: str
    page: int
    per_page: int
    has_more: bool


class DevelopmentActivityRead(ORMModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: int
    issue_id: int
    type: DevelopmentActivityType
    github_repository_id: int | None = None
    repository_full_name: str | None = None
    repository_html_url: str | None = None
    external_id: str
    title: str
    description: str | None = None
    author_name: str | None = None
    author_email: str | None = None
    author_login: str | None = None
    url: str | None = None
    occurred_at: datetime | None = None
    metadata: dict[str, Any] = Field(default_factory=dict, validation_alias="extra_metadata")
    linked_by: int
    created_at: datetime


class DevelopmentActivityLinkRequest(BaseModel):
    repository_id: int
    shas: list[str] = Field(..., min_length=1)
    ref: str | None = None


class DashboardWorkItem(BaseModel):
    kind: str
    id: int
    project_id: int
    project_name: str
    project_no: str
    key: str
    title: str
    status: str
    type: str
    priority: str | None = None
    due_date: date | None = None
    due_bucket: str
    assignee_name: str | None = None
    story_key: str | None = None
    story_title: str | None = None


class DashboardEventItem(BaseModel):
    id: int
    project_id: int | None = None
    project_name: str | None = None
    title: str
    type: str
    status: str
    start_at: datetime
    color: str | None = None


class DashboardApprovalItem(BaseModel):
    id: int
    entity_type: str
    entity_id: int
    status: ApprovalStatus
    created_at: datetime


class DashboardProjectItem(BaseModel):
    id: int
    project_no: str
    name: str
    client_name: str
    status: ProjectStatus
    is_lead: bool
    missing_amc: bool


class DashboardReportItem(BaseModel):
    id: int
    project_id: int
    project_name: str
    period: str
    status: SubmissionStatus


class DashboardCounts(BaseModel):
    due_today: int = 0
    overdue: int = 0
    my_open_work: int = 0
    pending_approvals: int = 0
    upcoming_events: int = 0
    my_projects: int = 0
    unassigned: int = 0
    active_projects: int = 0
    completed_projects: int = 0
    amcs_missing_terms: int = 0
    reports_waiting: int = 0
    issues_closed: int = 0
    issues_open: int = 0


class DashboardIssueSlice(BaseModel):
    key: str
    count: int = 0


class DashboardIssueActivity(BaseModel):
    labels: list[str] = []
    created: list[int] = []
    closed: list[int] = []


class DashboardRead(BaseModel):
    display_name: str
    role: RoleEnum
    is_lead: bool
    counts: DashboardCounts
    my_work: list[DashboardWorkItem] = []
    due_soon: list[DashboardWorkItem] = []
    week_events: list[DashboardEventItem] = []
    pending_approvals: list[DashboardApprovalItem] = []
    my_projects: list[DashboardProjectItem] = []
    unassigned: list[DashboardWorkItem] = []
    reports: list[DashboardReportItem] = []
    amc_alerts: list[DashboardProjectItem] = []
    issue_activity: DashboardIssueActivity = DashboardIssueActivity()
    issues_by_status: list[DashboardIssueSlice] = []
    open_issues_by_priority: list[DashboardIssueSlice] = []


class ProfileProjectItem(BaseModel):
    id: int
    project_no: str
    name: str
    client_name: str
    status: ProjectStatus
    role: str


class ProfileIssueItem(BaseModel):
    id: int
    project_id: int
    project_name: str
    key: str
    title: str
    status: IssueStatus
    priority: IssuePriority
    updated_at: datetime


class ProfileRead(BaseModel):
    user: UserRead
    projects: list[ProfileProjectItem] = []
    issues_assigned: int = 0
    issues_open: int = 0
    issues_closed: int = 0
    recent_closed: list[ProfileIssueItem] = []


TokenResponse.model_rebuild()
IssueRead.model_rebuild()
TimelineIssueRead.model_rebuild()
DevelopmentActivityRead.model_rebuild()
ReleaseHierarchyNode.model_rebuild()
ReleaseGitRead.model_rebuild()
ReleaseDetailRead.model_rebuild()
