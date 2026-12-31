from datetime import date, datetime

from pydantic import BaseModel, Field


class TrackerAssignedItem(BaseModel):
    kind: str
    id: int
    key: str
    title: str
    status: str
    priority: str | None = None
    project_id: int
    project_name: str
    due_date: str | None = None
    on_today: bool = False
    tracker_item_id: int | None = None


class TrackerItemRead(BaseModel):
    id: int
    parent_id: int | None = None
    title: str
    notes: str | None = None
    status: str
    issue_id: int | None = None
    ticket_id: int | None = None
    source_kind: str | None = None
    source_key: str | None = None
    project_id: int | None = None
    planned_on: date | None = None
    position: int
    created_at: datetime
    completed_at: datetime | None = None
    subtasks: list["TrackerItemRead"] = []


class TrackerBoard(BaseModel):
    on: date
    assigned: list[TrackerAssignedItem]
    today: list[TrackerItemRead]
    anytime: list[TrackerItemRead]


class TrackerItemCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    notes: str | None = None
    parent_id: int | None = None
    planned_on: date | None = None
    issue_id: int | None = None
    ticket_id: int | None = None


TrackerItemRead.model_rebuild()


class TrackerItemUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    notes: str | None = None
    status: str | None = Field(default=None, pattern="^(todo|done)$")
    planned_on: date | None = None
    clear_planned_on: bool = False


class TrackerAssignBody(BaseModel):
    issue_id: int | None = None
    ticket_id: int | None = None
    planned_on: date | None = None


class TrackerReorderBody(BaseModel):
    planned_on: date
    item_ids: list[int]
