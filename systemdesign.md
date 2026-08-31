# AMC Ops — Project Management / Issues Module

System design for the **Issues** workspace inside managed delivery projects (`is_managed_project = true`). This module supports Epic → Story → Task/Bug hierarchy, sprints, Kanban board, and timeline planning.

---

## 1. Purpose

The Issues module turns active AMC projects into lightweight project-management workspaces without replacing the broader support/ticketing system. It answers:

| Question | View |
|----------|------|
| What big outcome? | **Epic** |
| What capability/requirement? | **Story** |
| What work needs doing? | **Task** |
| What is broken? | **Bug** |
| When are we doing it? | **Sprint** |
| What is current status? | **Board** |
| When is work scheduled? | **Timeline** |

---

## 2. Architecture overview

```mermaid
flowchart TB
  subgraph Frontend
    PIP[ProjectIssuesPanel]
    BV[BacklogView]
    BF[BoardViewFixed]
    TV[TimelineView]
    CID[CreateIssueDialog]
    IDD[IssueDetailDrawer]
    PIP --> BV
    PIP --> BF
    PIP --> TV
    BV --> CID
    BV --> IDD
    BF --> IDD
    TV --> IDD
  end

  subgraph API["FastAPI /api/v1"]
    ISS["/projects/{id}/issues"]
    SPR["/projects/{id}/sprints"]
  end

  subgraph Services
    IS[issues.py]
  end

  subgraph DB["PostgreSQL"]
    issues[(issues)]
    sprints[(sprints)]
    assignees[(issue_assignees)]
    deps[(issue_dependencies)]
    comments[(issue_comments)]
  end

  PIP --> ISS
  PIP --> SPR
  ISS --> IS
  SPR --> IS
  IS --> issues
  IS --> sprints
  IS --> assignees
  IS --> deps
  IS --> comments
```

**Stack**

- **Backend:** FastAPI, SQLAlchemy async, Alembic, Pydantic schemas
- **Frontend:** React 18, TypeScript, TanStack Query, `@dnd-kit`, Tailwind
- **Primary UI file:** `frontend/src/components/project-issues-panel.tsx`

---

## 3. Issue hierarchy

```
EPIC
└── STORY
    ├── TASK
    ├── TASK
    └── BUG

EPIC
└── BUG          (bug may attach directly to epic)
```

### Parent rules (enforced on create; validated on parent/type change)

| Type | Parent | Sprint | Assignee / owner |
|------|--------|--------|------------------|
| Epic | — | Not allowed | Owner optional (`assignee_id`) |
| Story | Epic required | Not allowed | Owner optional |
| Task | Story required | Optional | **Assignee required** |
| Bug | Story **or** Epic | Optional | **Assignee required** |

Invalid examples rejected by API:

- Task → Epic (direct)
- Story without Epic
- Task/Bug without assignee
- Epic/Story assigned to sprint

---

## 4. Data model

### `issues`

| Column | Purpose |
|--------|---------|
| `id`, `project_id`, `key` | Identity; key = `{PROJECT_PREFIX}-{seq}` |
| `type` | `epic`, `story`, `task`, `bug` |
| `parent_id` | Self-FK hierarchy |
| `sprint_id` | Nullable; tasks/bugs only |
| `title`, `description` | Core content |
| `status` | Workflow (see §5) |
| `priority` | P0–P3 |
| `assignee_id` | Owner (epic/story) or assignee (task/bug) |
| `reporter_id` | Creator |
| `story_points` | Stories only |
| `estimate_days` | Tasks only |
| `severity` | Bugs only: critical/high/medium/low |
| `environment`, `steps_to_reproduce`, `expected_result`, `actual_result` | Bug fields |
| `labels`, `epic_color` | Tags / epic visual |
| `start_date`, `due_date` | Planning dates |
| `rank` | Ordering within sprint/backlog |
| `deleted_at` | Soft delete |

### `issue_assignees`

Junction table (legacy multi-assignee). Current UX uses single `assignee_id`; junction syncs one row for compatibility.

### `issue_dependencies`

| Column | Purpose |
|--------|---------|
| `issue_id` | Dependent task |
| `depends_on_issue_id` | Blocker task (same project) |

Tasks only. API: `depends_on_ids` on create/update.

### `sprints`

| Column | Purpose |
|--------|---------|
| `name`, `goal` | Identity |
| `status` | `planned`, `active`, `completed` |
| `start_date`, `end_date` | Time box (required to start) |

One **active** sprint per project at a time.

### `issue_comments`

Threaded discussion on any issue (author, body, timestamp).

---

## 5. Status workflow

```
BACKLOG → TODO → IN_PROGRESS → IN_REVIEW → DONE
                    ↓
                 BLOCKED
```

- **Backlog** (status): work not yet started in workflow
- **Sprint backlog** (placement): `sprint_id IS NULL` — separate concept from status
- Board columns map 1:1 to status enum values
- Drag-and-drop on board calls `PATCH .../issues/{id}/rank` with `{ status }`

---

## 6. Progress calculation

Progress is **never manually entered** for epics/stories.

| Level | Formula |
|-------|---------|
| **Story** | `done tasks+bugs / total tasks+bugs` under story |
| **Epic** | Aggregated executable items across all stories (+ direct epic tasks/bugs) |
| **Sprint** | `done executable / total executable` in sprint |

API fields on `IssueRead`:

- `child_count`, `child_done_count`, `progress_percent`

API fields on `SprintRead`:

- `executable_total`, `executable_done`, `progress_percent`, `status_counts`

---

## 7. API surface

Base: `/api/v1/projects/{project_id}`

### Issues (`/issues`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/issues` | List with filters: sprint, backlog, type, status, assignee, epic, search |
| POST | `/issues` | Create with validation |
| GET | `/issues/{id}` | Detail + children + comments |
| PATCH | `/issues/{id}` | Update |
| PATCH | `/issues/{id}/rank` | Reorder / move sprint / set status |
| DELETE | `/issues/{id}` | Soft delete (`?reparent=true`) |
| GET | `/issues/board` | Kanban columns by status |
| GET | `/issues/timeline` | Epic → Story → Task/Bug tree with date roll-up |
| POST | `/issues/{id}/comments` | Add comment |

### Sprints (`/sprints`)

| Method | Path | Description |
|--------|------|-------------|
| GET/POST | `/sprints` | List / create |
| PATCH | `/sprints/{id}` | Edit name, dates, goal |
| POST | `/sprints/{id}/start` | Activate (requires dates) |
| POST | `/sprints/{id}/complete` | Complete; move incomplete to backlog or next sprint |
| DELETE | `/sprints/{id}` | Delete; clears `sprint_id` on issues |

---

## 8. Frontend views

### Backlog

- **Epics tree:** expand/collapse epic → story → task/bug
- **Sprint sections:** draggable executable issues
- **Backlog section:** unscheduled work (`sprint_id = null`)
- Inline create triggers per hierarchy level
- Progress bars on epic/story rows

### Board

- 6 columns: Backlog | To Do | In Progress | Blocked | In Review | Done
- Filters: sprint, search, type, priority, assignee
- Cards show type pill, key, priority, status, estimate/severity, parent context, assignee avatar
- Drag card → updates status via rank endpoint

### Timeline

- Gantt-style: Epic bars → Story bars → Task/Bug bars
- Sprint markers (vertical dashed lines)
- **Today** marker (red line)
- Display dates roll up from children when parent dates empty (display only; DB unchanged)

### Create issue dialog

Dynamic fields by type (see hierarchy table). Type-colored accent bar and contextual subtitle.

### Detail drawer

Right-side panel for edit: classification, people, planning, bug fields, comments.

---

## 9. Timeline date roll-up

Computed at read time in `timeline_for_project()`:

- **Story:** `start = min(story.start, earliest child task start)` if story.start empty
- **Story:** `due = max(story.due, latest child task due)` if story.due empty
- **Epic:** same from child stories/tasks

Manually set dates on parent issues are preserved.

---

## 10. Access & project gating

- Issues tab visible when `project.is_managed_project === true` (auto-set for **active** projects)
- All routes use `assert_project_access(project_id, user)`
- Roles: `admin`, `team_lead`, `team_member` (project membership)

---

## 11. Migrations (Issues module)

| Revision | Description |
|----------|-------------|
| `20260807_0013` | Initial sprints, issues, comments |
| `20260807_0014` | User issues tour flag |
| `20260807_0015` | Active projects → managed |
| `20260807_0016` | `issue_assignees` junction |
| `20260807_0017` | Statuses backlog/blocked, bug fields, estimates, dependencies |

Run: `alembic upgrade head` from `backend/`.

---

## 12. Key files

| Layer | Path |
|-------|------|
| Models | `backend/app/models/entities.py` |
| Schemas | `backend/app/schemas/common.py` |
| Business logic | `backend/app/services/issues.py` |
| Issue routes | `backend/app/api/v1/issues.py` |
| Sprint routes | `backend/app/api/v1/sprints.py` |
| UI | `frontend/src/components/project-issues-panel.tsx` |
| Onboarding | `frontend/src/components/issues-onboarding.tsx` |
| Project page | `frontend/src/pages/screens.tsx` |

---

## 13. Future extensions

- **Watchers / participants** separate from assignee (`issue_watchers` table)
- **Dependency UI** in task detail drawer (API ready)
- **Attachments** on bugs (reuse project document storage if added)
- **Timeline drag** to resize/move bars → PATCH dates
- **Reports** tab: burndown, velocity from sprint + status history

---

## 14. Example test hierarchy

```
EPIC: Gage Calibration Management
  STORY: Operator can perform calibration
    TASK: Create calibration form UI      (Assignee, 2d, IN_PROGRESS)
    TASK: Create calibration API          (Assignee, 3d, TODO)
    TASK: Create calibration DB tables    (Assignee, 1d, DONE)
    BUG: Certificate shows wrong date     (P1, High, TODO)

SPRINT: Calibration Sprint 01 (18 Aug – 29 Aug 2026)
  Contains sprint-assigned tasks/bugs only
```

---

*Related docs: [DESIGN.md](DESIGN.md) (visual tokens), [PROJECT_SPEC.md](PROJECT_SPEC.md) (platform scope)*
