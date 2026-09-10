import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type CollisionDetection,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
  type AnimateLayoutChanges,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  Bug,
  CalendarRange,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  GitCommitHorizontal,
  GripVertical,
  LayoutList,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Modal } from "react-aria-components";
import { toast } from "sonner";

import {
  IssuesHelpButton,
  IssuesHelpSheet,
  IssuesWalkthrough,
  type CreateIssueTourDemo,
  type IssuePriorityDemo,
  type IssueTypeDemo,
  type IssuesTourApi,
} from "./issues-onboarding";
import { typeTextLive } from "./type-text-live";
import { ProjectIssuesGanttTimeline } from "./project-issues-gantt-timeline";
import { IssueDevelopmentActivity } from "./issue-development-activity";
import {
  IssueAttachmentsSection,
  PendingAttachmentPicker,
  uploadIssueAttachments,
} from "./issue-attachments";
import { Backdrop } from "./tailgrids/core/overlay";
import { UserAvatar } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { api } from "../lib/api";
import { useAuth } from "../store/use-auth";
import { cn } from "../lib/utils";

export type IssueType = "epic" | "story" | "task" | "bug";
export type IssueStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "blocked"
  | "in_review"
  | "done";
export type IssuePriority = "P0" | "P1" | "P2" | "P3";
export type BugSeverity = "critical" | "high" | "medium" | "low";
export type SprintStatus = "planned" | "active" | "completed";

export type Sprint = {
  id: number;
  project_id: number;
  name: string;
  goal: string | null;
  status: SprintStatus;
  start_date: string | null;
  end_date: string | null;
  issue_count: number;
  executable_total?: number;
  executable_done?: number;
  progress_percent?: number;
  status_counts?: Record<string, number>;
};

export type Issue = {
  id: number;
  project_id: number;
  key: string;
  type: IssueType;
  parent_id: number | null;
  sprint_id: number | null;
  title: string;
  description: string | null;
  status: IssueStatus;
  priority: IssuePriority;
  assignee_id: number | null;
  assignee_name: string | null;
  assignee_ids?: number[];
  assignee_names?: string[];
  reporter_id: number;
  reporter_name: string | null;
  story_points: number | null;
  estimate_days: number | null;
  severity: BugSeverity | null;
  environment: string | null;
  steps_to_reproduce: string | null;
  expected_result: string | null;
  actual_result: string | null;
  depends_on_ids?: number[];
  labels: string[];
  epic_color: string | null;
  start_date: string | null;
  due_date: string | null;
  rank: number;
  child_count: number;
  child_done_count: number;
  progress_percent?: number;
  commit_count?: number;
  created_at?: string;
  updated_at?: string;
  children?: Issue[];
  comments?: IssueComment[];
};

export type IssueComment = {
  id: number;
  issue_id: number;
  author_id: number;
  author_name: string | null;
  body: string;
  created_at: string;
};

type BoardRead = {
  sprint_id: number | null;
  columns: Array<{ status: IssueStatus; issues: Issue[] }>;
};

type ProjectMember = {
  id: number;
  name: string;
  email: string;
  has_avatar?: boolean;
};

const BOARD_COLUMNS: Array<{ status: IssueStatus; label: string; className: string }> = [
  { status: "backlog", label: "Backlog", className: "bg-gray-100 text-gray-700" },
  { status: "todo", label: "To Do", className: "bg-slate-100 text-slate-700" },
  { status: "in_progress", label: "In Progress", className: "bg-indigo-100 text-indigo-700" },
  { status: "blocked", label: "Blocked", className: "bg-rose-100 text-rose-800" },
  { status: "in_review", label: "In Review", className: "bg-amber-100 text-amber-800" },
  { status: "done", label: "Done", className: "bg-emerald-100 text-emerald-800" },
];

const STATUS_OPTIONS: Array<{ value: IssueStatus; label: string }> = BOARD_COLUMNS.map((c) => ({
  value: c.status,
  label: c.label,
}));

const BOARD_COLUMN_ACCENT: Record<IssueStatus, string> = {
  backlog: "border-t-gray-400",
  todo: "border-t-slate-400",
  in_progress: "border-t-indigo-500",
  blocked: "border-t-rose-500",
  in_review: "border-t-amber-500",
  done: "border-t-emerald-500",
};

const boardCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) return pointerCollisions;
  return closestCorners(args);
};

const neverAnimateLayout: AnimateLayoutChanges = () => false;

function applyBoardMove(
  board: BoardRead,
  moving: Issue,
  toStatus: IssueStatus,
  beforeId: number | null,
  afterId: number | null,
): BoardRead {
  const columns = board.columns.map((col) => ({
    ...col,
    issues: col.issues.filter((item) => item.id !== moving.id),
  }));
  const dest = columns.find((col) => col.status === toStatus);
  if (!dest) return board;
  const list = [...dest.issues];
  const moved = { ...moving, status: toStatus };
  let at = list.length;
  if (beforeId != null) {
    const index = list.findIndex((item) => item.id === beforeId);
    if (index >= 0) at = index + 1;
  } else if (afterId != null) {
    const index = list.findIndex((item) => item.id === afterId);
    if (index >= 0) at = index;
  }
  list.splice(at, 0, moved);
  return {
    ...board,
    columns: columns.map((col) => (col.status === toStatus ? { ...col, issues: list } : col)),
  };
}

const SEVERITY_OPTIONS: Array<{ value: BugSeverity; label: string }> = [
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const EPIC_COLORS = [
  "#6366F1",
  "#8B5CF6",
  "#EC4899",
  "#F59E0B",
  "#10B981",
  "#0EA5E9",
  "#EF4444",
  "#64748B",
];

type SprintListField =
  | "type"
  | "status"
  | "priority"
  | "assignee"
  | "storyPoints"
  | "estimate"
  | "labels"
  | "dates"
  | "parent"
  | "severity"
  | "description";

type SprintListDisplayConfig = Record<SprintListField, boolean>;

const SPRINT_LIST_FIELD_META: Array<{ key: SprintListField; label: string }> = [
  { key: "type", label: "Type" },
  { key: "status", label: "Status" },
  { key: "priority", label: "Priority" },
  { key: "assignee", label: "Assignee" },
  { key: "storyPoints", label: "Story points" },
  { key: "estimate", label: "Estimate (days)" },
  { key: "labels", label: "Labels" },
  { key: "dates", label: "Start / due dates" },
  { key: "parent", label: "Story & epic" },
  { key: "severity", label: "Bug severity" },
  { key: "description", label: "Description" },
];

const SPRINT_DISPLAY_PRESETS: Record<"detailed" | "balanced" | "compact", SprintListDisplayConfig> = {
  detailed: {
    type: true,
    status: true,
    priority: true,
    assignee: true,
    storyPoints: true,
    estimate: true,
    labels: true,
    dates: true,
    parent: true,
    severity: true,
    description: true,
  },
  balanced: {
    type: true,
    status: true,
    priority: true,
    assignee: true,
    storyPoints: true,
    estimate: false,
    labels: false,
    dates: true,
    parent: true,
    severity: false,
    description: false,
  },
  compact: {
    type: false,
    status: false,
    priority: true,
    assignee: true,
    storyPoints: false,
    estimate: false,
    labels: false,
    dates: false,
    parent: true,
    severity: false,
    description: false,
  },
};

const DEFAULT_SPRINT_LIST_DISPLAY = SPRINT_DISPLAY_PRESETS.detailed;

const SPRINT_DISPLAY_STORAGE_PREFIX = "chronos-sprint-list-display";

function loadSprintDisplayStore(projectId: number): Record<string, SprintListDisplayConfig> {
  try {
    const raw = localStorage.getItem(`${SPRINT_DISPLAY_STORAGE_PREFIX}-${projectId}`);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, SprintListDisplayConfig>;
  } catch {
    return {};
  }
}

function saveSprintDisplayStore(
  projectId: number,
  store: Record<string, SprintListDisplayConfig>,
) {
  try {
    localStorage.setItem(`${SPRINT_DISPLAY_STORAGE_PREFIX}-${projectId}`, JSON.stringify(store));
  } catch {
    /* ignore quota errors */
  }
}

const TYPE_META: Array<{
  type: IssueType;
  label: string;
  className: string;
  activeClass: string;
}> = [
  {
    type: "epic",
    label: "Epic",
    className: "text-violet-700",
    activeClass: "border-violet-300 bg-violet-50 text-violet-800",
  },
  {
    type: "story",
    label: "Story",
    className: "text-emerald-700",
    activeClass: "border-emerald-300 bg-emerald-50 text-emerald-800",
  },
  {
    type: "task",
    label: "Task",
    className: "text-sky-700",
    activeClass: "border-sky-300 bg-sky-50 text-sky-800",
  },
  {
    type: "bug",
    label: "Bug",
    className: "text-rose-700",
    activeClass: "border-rose-300 bg-rose-50 text-rose-800",
  },
];

const PRIORITY_META: Record<IssuePriority, { hint: string }> = {
  P0: { hint: "Critical" },
  P1: { hint: "High" },
  P2: { hint: "Normal" },
  P3: { hint: "Low" },
};

function PriorityBadge({ priority, large = false }: { priority: IssuePriority; large?: boolean }) {
  return (
    <Badge
      variant={priorityVariant(priority)}
      className={cn(large && "px-3 py-1 text-sm font-bold tracking-wide")}
    >
      {priority}
    </Badge>
  );
}

function priorityVariant(priority: IssuePriority) {
  if (priority === "P0" || priority === "P1") return "danger" as const;
  if (priority === "P2") return "warning" as const;
  return "neutral" as const;
}

function statusMeta(status: IssueStatus) {
  return BOARD_COLUMNS.find((c) => c.status === status) ?? BOARD_COLUMNS[0];
}

function IssueStatusPill({ status }: { status: IssueStatus }) {
  const meta = statusMeta(status);
  return (
    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", meta.className)}>
      {meta.label}
    </span>
  );
}

function GitLinkBadge({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700"
      title={`${count} linked GitHub ${count === 1 ? "commit" : "commits"}`}
    >
      <GitCommitHorizontal className="h-3 w-3" />
      {count}
    </span>
  );
}

function TypeIcon({ type, className }: { type: IssueType; className?: string }) {
  if (type === "epic") return <Zap className={cn("h-3.5 w-3.5 text-violet-600", className)} />;
  if (type === "story") return <Bookmark className={cn("h-3.5 w-3.5 text-emerald-600", className)} />;
  if (type === "bug") return <Bug className={cn("h-3.5 w-3.5 text-rose-600", className)} />;
  return <CheckSquare className={cn("h-3.5 w-3.5 text-sky-600", className)} />;
}

function SprintBadge({ status }: { status: SprintStatus }) {
  if (status === "active") {
    return (
      <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        Active
      </span>
    );
  }
  if (status === "completed") {
    return (
      <span className="rounded bg-gray-400 px-1.5 py-0.5 text-[10px] font-semibold text-white">
        Done
      </span>
    );
  }
  return (
    <span className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
      Planned
    </span>
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) return null;
  try {
    return new Date(value.includes("T") ? value : `${value}T12:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50/50 px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400">
        <LayoutList className="h-5 w-5" />
      </div>
      <p className="max-w-sm text-sm text-gray-500">{children}</p>
    </div>
  );
}

function IssuesLoadingSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-11 rounded-xl border border-gray-200 bg-white" />
      <div className="h-64 rounded-xl border border-gray-200 bg-white" />
    </div>
  );
}

function severityVariant(severity: BugSeverity | null | undefined) {
  if (severity === "critical" || severity === "high") return "danger" as const;
  if (severity === "medium") return "warning" as const;
  return "neutral" as const;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value.includes("T") ? value : `${value}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function buildMonthGrid(viewMonth: Date) {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();
  const cells: { date: Date; inMonth: boolean }[] = [];

  for (let i = firstDow - 1; i >= 0; i -= 1) {
    cells.push({ date: new Date(year, month - 1, daysInPrev - i), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: new Date(year, month, day), inMonth: true });
  }
  let nextDay = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ date: new Date(year, month + 1, nextDay), inMonth: false });
    nextDay += 1;
  }
  return cells;
}

/** Inline month grid — calendar is always visible (no popover / native date input). */
function DateField({
  label,
  value,
  onChange,
  allowClear = true,
}: {
  label?: string;
  value: string | null;
  onChange: (next: string | null) => void;
  allowClear?: boolean;
}) {
  const selected = parseIsoDate(value);
  const [viewMonth, setViewMonth] = useState(() => {
    const base = selected ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  useEffect(() => {
    const parsed = parseIsoDate(value);
    if (!parsed) return;
    setViewMonth((prev) => {
      if (prev.getFullYear() === parsed.getFullYear() && prev.getMonth() === parsed.getMonth()) {
        return prev;
      }
      return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
    });
  }, [value]);

  const cells = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);
  const weekDays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const todayIso = toIsoDate(new Date());

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      {label ? (
        <span className="mb-2 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
          {label}
        </span>
      ) : null}

      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() =>
            setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))
          }
          className="rounded-md p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-semibold text-gray-900">
          {viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </span>
        <button
          type="button"
          aria-label="Next month"
          onClick={() =>
            setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))
          }
          className="rounded-md p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center">
        {weekDays.map((day) => (
          <div key={day} className="py-1 text-[10px] font-semibold uppercase text-gray-400">
            {day}
          </div>
        ))}
        {cells.map((cell) => {
          const iso = toIsoDate(cell.date);
          const isSelected = value === iso;
          const isToday = todayIso === iso;
          return (
            <button
              key={`${iso}-${cell.inMonth ? "in" : "out"}`}
              type="button"
              onClick={() => onChange(isSelected && allowClear ? null : iso)}
              className={cn(
                "mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition",
                !cell.inMonth && "text-gray-300 hover:bg-gray-50",
                cell.inMonth && !isSelected && "text-gray-800 hover:bg-primary/10",
                isSelected && "bg-primary text-white shadow-sm hover:bg-primary",
                isToday && !isSelected && "ring-2 ring-primary/30 ring-offset-1",
              )}
            >
              {cell.date.getDate()}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2">
        <span className={cn("text-xs", value ? "font-medium text-gray-700" : "text-gray-400")}>
          {value ? formatDate(value) : "No date selected"}
        </span>
        {allowClear && value ? (
          <button
            type="button"
            className="text-xs font-medium text-gray-500 transition hover:text-rose-600"
            onClick={() => onChange(null)}
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

function LabelsInput({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function addTag(raw: string) {
    const tag = raw.trim();
    if (!tag || value.includes(tag)) return;
    onChange([...value, tag]);
    setDraft("");
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 focus-within:border-primary/50">
      <div className="flex flex-wrap gap-1.5">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary"
          >
            {tag}
            <button
              type="button"
              className="text-primary/70 hover:text-primary"
              onClick={() => onChange(value.filter((t) => t !== tag))}
              aria-label={`Remove ${tag}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTag(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          placeholder={value.length ? "Add label…" : "Type a label and press Enter"}
          className="min-w-[8rem] flex-1 border-0 bg-transparent py-1 text-sm outline-none placeholder:text-gray-400"
        />
      </div>
    </div>
  );
}

function issueAssigneeIds(issue: Issue): number[] {
  if (issue.assignee_ids && issue.assignee_ids.length > 0) return issue.assignee_ids;
  return issue.assignee_id != null ? [issue.assignee_id] : [];
}

function issueAssigneeNames(issue: Issue): string[] {
  if (issue.assignee_names && issue.assignee_names.length > 0) return issue.assignee_names;
  return issue.assignee_name ? [issue.assignee_name] : [];
}

function AssigneeAvatar({ issue }: { issue: Issue }) {
  const ids = issueAssigneeIds(issue);
  const names = issueAssigneeNames(issue);
  if (names.length === 0 && ids.length === 0) {
    return (
      <span
        className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-gray-300 text-gray-300"
        title="Unassigned"
      >
        <Plus className="h-3 w-3" />
      </span>
    );
  }
  const extra = Math.max(ids.length, names.length) - 3;
  const count = Math.max(ids.length, names.length);
  return (
    <span className="inline-flex items-center" title={names.join(", ")}>
      {Array.from({ length: Math.min(count, 3) }).map((_, index) => {
        const id = ids[index];
        const name = names[index] || "User";
        return (
          <span key={`${id ?? name}-${index}`} className={cn(index > 0 && "-ml-1.5")}>
            <UserAvatar name={name} userId={id} size="sm" />
          </span>
        );
      })}
      {extra > 0 ? (
        <span className="-ml-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-white bg-gray-100 px-1 text-[10px] font-medium text-gray-600">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function ProgressBar({ done, total, percent }: { done: number; total: number; percent?: number }) {
  const pct = percent ?? (total ? Math.round((done / total) * 100) : 0);
  return (
    <div className="flex min-w-[120px] flex-col gap-1">
      <div className="flex items-center justify-between text-[10px] text-gray-500">
        <span>
          {done}/{total} done
        </span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function MemberSelect({
  members,
  value,
  onChange,
  placeholder = "Unassigned",
}: {
  members: ProjectMember[];
  value: number[];
  onChange: (ids: number[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const selected = members.filter((m) => value.includes(m.id));
  const filtered = members.filter(
    (m) =>
      !q.trim() ||
      m.name.toLowerCase().includes(q.toLowerCase()) ||
      m.email.toLowerCase().includes(q.toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function toggle(id: number) {
    if (value.includes(id)) {
      onChange(value.filter((item) => item !== id));
      return;
    }
    onChange([...value, id]);
  }

  const extra = selected.length - 2;
  const summary =
    selected.length === 0
      ? null
      : extra > 0
        ? `${selected[0].name} +${extra + 1}`
        : selected.map((m) => m.name).join(", ");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-left text-sm hover:border-gray-300"
      >
        {selected.length > 0 ? (
          <>
            <span className="inline-flex items-center">
              {selected.slice(0, 3).map((m, index) => (
                <span key={m.id} className={cn(index > 0 && "-ml-1.5")}>
                  <UserAvatar name={m.name} userId={m.id} hasAvatar={m.has_avatar} size="sm" />
                </span>
              ))}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium text-gray-800">{summary}</span>
          </>
        ) : (
          <>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-gray-300 text-gray-400">
              <Plus className="h-3 w-3" />
            </span>
            <span className="text-gray-400">{placeholder}</span>
          </>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
      </button>
      {open ? (
        <div className="absolute left-0 top-[calc(100%+6px)] z-[80] w-full min-w-[220px] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="border-b border-gray-100 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search members…"
                className="w-full rounded-md border border-gray-200 py-1.5 pl-7 pr-2 text-sm outline-none hover:border-gray-300 focus:border-gray-400"
                autoFocus
              />
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto py-1">
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-500 hover:bg-gray-50"
              onClick={() => {
                onChange([]);
                setQ("");
              }}
            >
              <span className="h-6 w-6 rounded-full border border-dashed border-gray-300" />
              Unassigned
            </button>
            {filtered.map((m) => {
              const checked = value.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-primary/[0.04]"
                  onClick={() => toggle(m.id)}
                >
                  <UserAvatar name={m.name} userId={m.id} hasAvatar={m.has_avatar} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-gray-900">{m.name}</span>
                    <span className="block truncate text-[11px] text-gray-400">{m.email}</span>
                  </span>
                  {checked ? <Check className="h-4 w-4 text-primary" /> : null}
                </button>
              );
            })}
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-center text-xs text-gray-400">No matches</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EpicSelect({
  epics,
  value,
  onChange,
  emptyLabel = "No parent epic",
  searchPlaceholder = "Search epics…",
}: {
  epics: Issue[];
  value: number | null;
  onChange: (id: number | null) => void;
  emptyLabel?: string;
  searchPlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const selected = epics.find((e) => e.id === value) ?? null;
  const filtered = epics.filter(
    (e) =>
      !q.trim() ||
      e.title.toLowerCase().includes(q.toLowerCase()) ||
      e.key.toLowerCase().includes(q.toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 text-left text-sm hover:border-gray-300"
      >
        {selected ? (
          <>
            <TypeIcon type="epic" />
            <span className="min-w-0 flex-1 truncate text-gray-800">{selected.title}</span>
          </>
        ) : (
          <span className="text-gray-400">{emptyLabel}</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
      </button>
      {open ? (
        <div className="absolute left-0 top-[calc(100%+6px)] z-[80] max-h-56 w-full min-w-[240px] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="border-b border-gray-100 p-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none hover:border-gray-300 focus:border-gray-400"
              autoFocus
            />
          </div>
          <div className="max-h-40 overflow-y-auto py-1">
            <button
              type="button"
              className="flex w-full px-3 py-2 text-left text-sm text-gray-500 hover:bg-gray-50"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {emptyLabel}
            </button>
            {filtered.map((e) => (
              <button
                key={e.id}
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-primary/[0.04]"
                onClick={() => {
                  onChange(e.id);
                  setOpen(false);
                }}
              >
                <TypeIcon type="epic" />
                <span className="truncate">{e.title}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StorySelect({
  stories,
  epics,
  value,
  onChange,
  emptyLabel = "No parent story",
}: {
  stories: Issue[];
  epics: Issue[];
  value: number | null;
  onChange: (id: number | null) => void;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const epicById = useMemo(() => new Map(epics.map((epic) => [epic.id, epic])), [epics]);
  const selected = stories.find((s) => s.id === value) ?? null;
  const selectedEpic = selected?.parent_id ? epicById.get(selected.parent_id) ?? null : null;

  const filtered = stories.filter((s) => {
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    const epic = s.parent_id ? epicById.get(s.parent_id) : null;
    return (
      s.title.toLowerCase().includes(needle) ||
      s.key.toLowerCase().includes(needle) ||
      Boolean(epic?.title.toLowerCase().includes(needle)) ||
      Boolean(epic?.key.toLowerCase().includes(needle))
    );
  });

  const grouped = useMemo(() => {
    const byEpic = new Map<number | "none", Issue[]>();
    for (const story of filtered) {
      const key =
        story.parent_id && epicById.has(story.parent_id) ? story.parent_id : "none";
      const list = byEpic.get(key) ?? [];
      list.push(story);
      byEpic.set(key, list);
    }
    const groups: Array<{ epic: Issue | null; stories: Issue[] }> = [];
    for (const epic of epics) {
      const list = byEpic.get(epic.id);
      if (list?.length) groups.push({ epic, stories: list });
    }
    const orphans = byEpic.get("none");
    if (orphans?.length) groups.push({ epic: null, stories: orphans });
    return groups;
  }, [filtered, epics, epicById]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-left text-sm hover:border-emerald-400/50"
      >
        {selected ? (
          <>
            <TypeIcon type="story" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-gray-800">{selected.title}</span>
              <span className="block truncate text-[11px] text-gray-400">
                {selectedEpic ? `Epic · ${selectedEpic.title}` : "No epic"}
              </span>
            </span>
          </>
        ) : (
          <span className="text-gray-400">{emptyLabel}</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" />
      </button>
      {open ? (
        <div className="absolute left-0 top-[calc(100%+6px)] z-[80] max-h-72 w-full min-w-[240px] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg">
          <div className="border-b border-gray-100 p-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search stories…"
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none hover:border-gray-300 focus:border-gray-400"
              autoFocus
            />
          </div>
          <div className="max-h-56 overflow-y-auto py-1">
            <button
              type="button"
              className="flex w-full px-3 py-2 text-left text-sm text-gray-500 hover:bg-gray-50"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {emptyLabel}
            </button>
            {filtered.length === 0 ? (
              <p className="px-3 py-2 text-xs text-gray-400">No stories yet — create one under an epic first</p>
            ) : (
              grouped.map((group) => (
                <div key={group.epic?.id ?? "none"}>
                  <div className="flex items-center gap-1.5 px-3 pb-1 pt-2">
                    {group.epic ? (
                      <>
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: group.epic.epic_color || "#8B5CF6" }}
                        />
                        <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-violet-700">
                          {group.epic.title}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                        No epic
                      </span>
                    )}
                  </div>
                  {group.stories.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-emerald-50/80"
                      onClick={() => {
                        onChange(s.id);
                        setOpen(false);
                      }}
                    >
                      <TypeIcon type="story" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{s.title}</span>
                        {group.epic ? (
                          <span className="block truncate text-[11px] text-gray-400">
                            {group.epic.title}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PillSelect<T extends string>({
  value,
  options,
  onChange,
  renderValue,
  block = false,
}: {
  value: T;
  options: Array<{ value: T; label: string; className?: string; hint?: string }>;
  onChange: (v: T) => void;
  renderValue: (v: T) => ReactNode;
  block?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", block && "w-full")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-2 text-left transition",
          block
            ? "h-11 w-full justify-between rounded-lg border border-gray-200 bg-white px-3 py-2 hover:border-gray-300"
            : "rounded-md border border-transparent hover:border-gray-200",
        )}
      >
        <span className="flex min-w-0 flex-1 items-center">{renderValue(value)}</span>
        <ChevronDown className={cn("shrink-0 text-gray-400", block ? "h-4 w-4" : "h-3 w-3")} />
      </button>
      {open ? (
        <div
          className={cn(
            "absolute left-0 top-[calc(100%+6px)] z-[80] overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg",
            block ? "w-full min-w-[220px]" : "min-w-[160px]",
          )}
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={cn(
                "flex w-full items-center gap-3 text-left hover:bg-primary/[0.04]",
                block ? "px-3 py-2.5" : "px-3 py-1.5 text-sm",
                value === opt.value && "bg-primary/[0.03]",
              )}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">{renderValue(opt.value)}</span>
              {value === opt.value ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function resolveEpic(issue: Issue, byId: Map<number, Issue>): Issue | null {
  if (issue.type === "epic") return null;
  if (!issue.parent_id) return null;
  const parent = byId.get(issue.parent_id);
  if (!parent) return null;
  if (parent.type === "epic") return parent;
  if (parent.type === "story" && parent.parent_id) {
    const g = byId.get(parent.parent_id);
    if (g?.type === "epic") return g;
  }
  return null;
}

/** For tasks/bugs: direct parent when it is a story. */
function resolveStory(issue: Issue, byId: Map<number, Issue>): Issue | null {
  if (issue.type !== "task" && issue.type !== "bug") return null;
  if (!issue.parent_id) return null;
  const parent = byId.get(issue.parent_id);
  return parent?.type === "story" ? parent : null;
}

function IssueContextBadges({
  issue,
  epic,
  story,
  onOpen,
  className,
  chipClassName,
}: {
  issue: Issue;
  epic?: Issue | null;
  story?: Issue | null;
  onOpen?: (id: number) => void;
  className?: string;
  chipClassName?: string;
}) {
  const chips: ReactNode[] = [];

  if (story) {
    chips.push(
      <button
        key={`story-${story.id}`}
        type="button"
        title={`Story: ${story.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.(story.id);
        }}
        className={cn(
          "inline-flex min-w-0 max-w-full flex-1 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
          "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80 hover:bg-emerald-100",
          onOpen && "cursor-pointer",
          chipClassName,
        )}
      >
        <Bookmark className="h-2.5 w-2.5 shrink-0" />
        <span className="truncate">{story.title}</span>
      </button>,
    );
  }

  if (epic) {
    chips.push(
      <button
        key={`epic-${epic.id}`}
        type="button"
        title={`Epic: ${epic.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.(epic.id);
        }}
        className={cn(
          "inline-flex min-w-0 max-w-full flex-1 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
          onOpen && "cursor-pointer",
          chipClassName,
        )}
        style={{
          backgroundColor: `${epic.epic_color || "#6366F1"}18`,
          color: epic.epic_color || "#6366F1",
        }}
      >
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: epic.epic_color || "#6366F1" }}
        />
        <span className="truncate">{epic.title}</span>
      </button>,
    );
  }

  if (issue.type === "task" && !story && issue.parent_id && epic) {
    /* task linked directly to epic — epic chip already shown */
  }

  if (chips.length === 0) return null;

  return <span className={cn("flex min-w-0 max-w-full items-center gap-1", className)}>{chips}</span>;
}

function storiesUnderEpic(issues: Issue[], epicId: number) {
  return issues
    .filter((i) => i.type === "story" && i.parent_id === epicId)
    .sort((a, b) => a.rank - b.rank || a.id - b.id);
}

function tasksUnderStory(issues: Issue[], storyId: number) {
  return issues
    .filter((i) => (i.type === "task" || i.type === "bug") && i.parent_id === storyId)
    .sort((a, b) => a.rank - b.rank || a.id - b.id);
}

function directEpicChildren(issues: Issue[], epicId: number) {
  return issues
    .filter((i) => i.type !== "epic" && i.type !== "story" && i.parent_id === epicId)
    .sort((a, b) => a.rank - b.rank || a.id - b.id);
}

function resolveHierarchyParentId(
  moving: Issue,
  over: Issue,
  byId: Map<number, Issue>,
): { parentId: number } | { error: string; silent?: boolean } {
  if (moving.id === over.id) return { error: "Can't drop onto itself", silent: true };
  if (moving.type === "epic") return { error: "Epics can't be nested" };

  const overParent = over.parent_id ? byId.get(over.parent_id) : null;
  let parentId: number | null = null;

  if (moving.type === "story") {
    if (over.type === "epic") parentId = over.id;
    else if (over.type === "story") parentId = over.parent_id;
    else if (overParent?.type === "epic") parentId = overParent.id;
    else if (overParent?.type === "story") parentId = overParent.parent_id;
    if (parentId == null) return { error: "Stories must be dropped onto an epic" };
    if (parentId === moving.id) return { error: "Can't drop a story onto its own work" };
  } else if (moving.type === "task") {
    if (over.type === "story") parentId = over.id;
    else if ((over.type === "task" || over.type === "bug") && overParent?.type === "story") {
      parentId = overParent.id;
    } else if (over.type === "epic") {
      return { error: "Tasks must be dropped onto a story" };
    }
    if (parentId == null) return { error: "Tasks must be dropped onto a story" };
  } else if (moving.type === "bug") {
    if (over.type === "story" || over.type === "epic") parentId = over.id;
    else if (over.type === "task" || over.type === "bug") parentId = over.parent_id;
    if (parentId == null) return { error: "Bugs must be dropped onto a story or epic" };
  } else {
    return { error: "This item can't be moved in the epic tree" };
  }

  if (parentId === moving.parent_id) return { error: "already", silent: true };
  return { parentId };
}

function HierarchyDroppable({
  issue,
  id,
  className,
  style,
  children,
}: {
  issue: Issue;
  id?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: id ?? `tree-drop-${issue.id}`,
    data: { kind: "hierarchy-drop", issue },
  });
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(className, isOver && "rounded-md bg-sky-50 ring-1 ring-inset ring-sky-300")}
    >
      {children}
    </div>
  );
}

function hierarchyRefLabel(type: Issue["type"], index: number): string {
  const prefix =
    type === "epic"
      ? "EPIC"
      : type === "story"
        ? "STORY"
        : type === "bug"
          ? "BUG"
          : "TASK";
  return `${prefix}${index}`;
}

function hierarchyRefStyles(type: Issue["type"]) {
  switch (type) {
    case "epic":
      return "bg-violet-100 text-violet-800 ring-violet-200/80";
    case "story":
      return "bg-emerald-100 text-emerald-800 ring-emerald-200/80";
    case "bug":
      return "bg-rose-100 text-rose-800 ring-rose-200/80";
    default:
      return "bg-sky-100 text-sky-800 ring-sky-200/80";
  }
}

function HierarchyRefBadge({
  label,
  type,
}: {
  label: string;
  type: Issue["type"];
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ring-1",
        hierarchyRefStyles(type),
      )}
    >
      {label}
    </span>
  );
}

function HierarchyLevelPill({ type }: { type: Issue["type"] }) {
  const label =
    type === "epic" ? "Epic" : type === "story" ? "Story" : type === "bug" ? "Bug" : "Task";
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
        hierarchyRefStyles(type),
      )}
    >
      {label}
    </span>
  );
}

function HierarchyFlowLegend() {
  const steps: { type: Issue["type"]; label: string }[] = [
    { type: "epic", label: "Epic" },
    { type: "story", label: "Story" },
    { type: "task", label: "Task" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-gradient-to-r from-violet-50/90 via-emerald-50/60 to-sky-50/80 px-4 py-2.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
        Flow
      </span>
      {steps.map((step, index) => (
        <span key={step.type} className="inline-flex items-center gap-1.5">
          {index > 0 ? <ChevronRight className="h-3 w-3 text-gray-300" aria-hidden /> : null}
          <span className="inline-flex items-center gap-1 rounded-md bg-white/80 px-2 py-0.5 shadow-sm ring-1 ring-gray-200/80">
            <TypeIcon type={step.type} />
            <span className="text-[11px] font-medium text-gray-700">{step.label}</span>
          </span>
        </span>
      ))}
      <span className="ml-auto text-[10px] text-gray-400">Epics contain stories · Stories contain tasks</span>
    </div>
  );
}

function TreeRowConnector({ color }: { color: string }) {
  return (
    <span
      className="pointer-events-none absolute -left-5 top-1/2 h-0.5 w-5 -translate-y-1/2"
      style={{ backgroundColor: `${color}55` }}
      aria-hidden
    />
  );
}

function EpicTreeIssueRow({
  issue,
  tier,
  hierarchyRef,
  parentRef,
  epicColor,
  onOpen,
  onDelete,
  leading,
}: {
  issue: Issue;
  tier: "story" | "task" | "bug";
  hierarchyRef: string;
  parentRef?: string;
  epicColor: string;
  onOpen: (id: number) => void;
  onDelete?: (issue: Issue) => void;
  leading?: ReactNode;
}) {
  const showProgress = tier === "story" && (issue.child_count ?? 0) > 0;
  const pct = issue.progress_percent ?? 0;
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `tree-drag-${issue.id}`,
    data: { kind: "hierarchy", issue },
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `tree-drop-${issue.id}`,
    data: { kind: "hierarchy-drop", issue },
  });

  function setNodeRef(node: HTMLElement | null) {
    setDragRef(node);
    setDropRef(node);
  }

  return (
    <div className="relative">
      <TreeRowConnector color={epicColor} />
      <div
        ref={setNodeRef}
        className={cn(
          "group flex w-full items-center gap-1.5 rounded-md border border-transparent py-2 pr-3 transition",
          tier === "story" ? "pl-0 hover:bg-white hover:shadow-sm" : "pl-0 hover:bg-white/90",
          issue.type === "bug" && "hover:bg-rose-50/40",
          isOver && "bg-sky-50 ring-1 ring-inset ring-sky-300",
          isDragging && "opacity-40",
        )}
      >
        {leading ?? <span className="w-5 shrink-0" aria-hidden />}
        <button
          type="button"
          className="shrink-0 cursor-grab touch-none text-gray-300 hover:text-gray-500"
          {...attributes}
          {...listeners}
          aria-label="Drag to another epic or story"
        >
          <GripVertical className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => onOpen(issue.id)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <TypeIcon type={issue.type} />
          <HierarchyLevelPill type={issue.type} />
          <HierarchyRefBadge label={hierarchyRef} type={issue.type} />
          {tier === "task" && parentRef ? (
            <span className="hidden shrink-0 text-[10px] text-gray-400 sm:inline">
              under {parentRef}
            </span>
          ) : null}
          <span
            className={cn(
              "min-w-0 flex-1 truncate",
              tier === "story" ? "font-medium text-gray-900" : "text-gray-800",
              issue.status === "done" && "text-gray-400",
            )}
          >
            {issue.title}
          </span>
          {tier !== "story" ? (
            <span className="shrink-0">
              <IssueStatusPill status={issue.status} />
            </span>
          ) : null}
          {tier !== "story" ? <GitLinkBadge count={issue.commit_count} /> : null}
          {showProgress ? (
            <span className="hidden shrink-0 sm:block">
              <ProgressBar
                done={issue.child_done_count ?? 0}
                total={issue.child_count ?? 0}
                percent={pct}
              />
            </span>
          ) : null}
          {issue.type === "bug" && issue.severity ? (
            <Badge variant={severityVariant(issue.severity)}>
              {issue.severity.charAt(0).toUpperCase() + issue.severity.slice(1)}
            </Badge>
          ) : null}
          <Badge variant={priorityVariant(issue.priority)}>{issue.priority}</Badge>
          <AssigneeAvatar issue={issue} />
        </button>
        {onDelete ? (
          <button
            type="button"
            title="Delete"
            className="rounded-md p-1.5 text-gray-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(issue);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function backlogCollisionDetection(args: Parameters<CollisionDetection>[0]) {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) {
    const treeRows = pointerHits.filter((hit) => {
      const id = String(hit.id);
      return id.startsWith("tree-drop-") && !id.startsWith("tree-drop-zone-");
    });
    if (treeRows.length > 0) return treeRows;
    return pointerHits;
  }
  return closestCorners(args);
}

function destinationLabel(targetSprintId: number | null, sprints: Sprint[]): string {
  if (targetSprintId == null) return "Backlog";
  return sprints.find((s) => s.id === targetSprintId)?.name ?? "Sprint";
}

async function rankIssueBatch(
  projectId: number,
  issueIds: number[],
  targetSprintId: number | null,
  anchorAfterId: number | null = null,
) {
  let chainAfterId = anchorAfterId;
  for (const issueId of issueIds) {
    await api.patch(`/projects/${projectId}/issues/${issueId}/rank`, {
      sprint_id: targetSprintId,
      clear_sprint: targetSprintId == null,
      before_id: null,
      after_id: chainAfterId,
    });
    chainAfterId = issueId;
  }
}

function orderedIssueIds(issues: Issue[], ids: Iterable<number>): number[] {
  const idSet = ids instanceof Set ? ids : new Set(ids);
  return issues
    .filter((issue) => idSet.has(issue.id))
    .sort((a, b) => a.rank - b.rank || a.id - b.id)
    .map((issue) => issue.id);
}

function applySprintMove(
  issues: Issue[],
  issueIds: number[],
  targetSprintId: number | null,
): Issue[] {
  const idSet = new Set(issueIds);
  return issues.map((item) =>
    idSet.has(item.id) ? { ...item, sprint_id: targetSprintId } : item,
  );
}

function applyParentMove(issues: Issue[], issueId: number, newParentId: number): Issue[] {
  const moving = issues.find((item) => item.id === issueId);
  if (!moving || moving.parent_id === newParentId) return issues;
  const oldParentId = moving.parent_id;
  const isDone = moving.status === "done";
  return issues.map((item) => {
    if (item.id === issueId) return { ...item, parent_id: newParentId };
    if (oldParentId != null && item.id === oldParentId) {
      const nextCount = Math.max(0, (item.child_count ?? 1) - 1);
      const nextDone = Math.max(0, (item.child_done_count ?? 0) - (isDone ? 1 : 0));
      return {
        ...item,
        child_count: nextCount,
        child_done_count: nextDone,
        progress_percent: nextCount ? Math.round((nextDone / nextCount) * 100) : 0,
      };
    }
    if (item.id === newParentId) {
      const nextCount = (item.child_count ?? 0) + 1;
      const nextDone = (item.child_done_count ?? 0) + (isDone ? 1 : 0);
      return {
        ...item,
        child_count: nextCount,
        child_done_count: nextDone,
        progress_percent: nextCount ? Math.round((nextDone / nextCount) * 100) : 0,
      };
    }
    return item;
  });
}

function IssueDropSection({
  sectionId,
  children,
  className,
  minHeight = false,
}: {
  sectionId: string;
  children: ReactNode;
  className?: string;
  minHeight?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `section-${sectionId}` });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        className,
        minHeight && "min-h-[4rem]",
        isOver && "bg-primary/[0.04] ring-2 ring-inset ring-primary/25",
      )}
    >
      {children}
    </div>
  );
}

function BoardColumnDropZone({
  status,
  children,
  className,
}: {
  status: IssueStatus;
  children: ReactNode;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col-${status}` });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        className,
        isOver && "bg-primary/[0.06] ring-2 ring-inset ring-primary/25",
      )}
    >
      {children}
    </div>
  );
}

function SprintListDisplayMenu({
  config,
  onChange,
}: {
  config: SprintListDisplayConfig;
  onChange: (config: SprintListDisplayConfig) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
        title="Customize visible fields"
        aria-label="Customize visible fields"
      >
        <Columns3 className="h-4 w-4" />
      </button>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+4px)] z-40 w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          <div className="border-b border-gray-100 px-3 py-2">
            <p className="text-xs font-semibold text-gray-900">Show fields</p>
            <p className="text-[10px] text-gray-400">Saved for this list only</p>
          </div>
          <div className="flex flex-wrap gap-1 border-b border-gray-100 px-2 py-2">
            {(
              [
                ["detailed", "Detailed"],
                ["balanced", "Balanced"],
                ["compact", "Compact"],
              ] as const
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                className="rounded-md border border-gray-200 px-2 py-0.5 text-[10px] font-medium text-gray-600 hover:border-primary/30 hover:bg-primary/[0.04] hover:text-primary"
                onClick={() => onChange(SPRINT_DISPLAY_PRESETS[preset])}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {SPRINT_LIST_FIELD_META.map(({ key, label }) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-gray-50"
              >
                <input
                  type="checkbox"
                  checked={config[key]}
                  onChange={(e) => onChange({ ...config, [key]: e.target.checked })}
                  className="rounded border-gray-300 text-primary focus:ring-primary/30"
                />
                <span className="text-gray-700">{label}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SortableIssueRow({
  issue,
  onOpen,
  epic,
  story,
  onDelete,
  selected = false,
  onToggleSelect,
  display = DEFAULT_SPRINT_LIST_DISPLAY,
  readOnly = false,
}: {
  issue: Issue;
  onOpen: (id: number) => void;
  epic?: Issue | null;
  story?: Issue | null;
  onDelete?: (issue: Issue) => void;
  selected?: boolean;
  onToggleSelect?: (issueId: number) => void;
  display?: SprintListDisplayConfig;
  readOnly?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `issue-${issue.id}`,
    data: { issue },
    disabled: readOnly,
  });
  const isDone = issue.status === "done";
  const dateRange = [formatDate(issue.start_date), formatDate(issue.due_date)].filter(Boolean);

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group flex items-center gap-2 border-b border-gray-100 bg-white px-3 py-2.5 text-sm last:border-0 hover:bg-primary/[0.03]",
        isDragging && "opacity-40",
        selected && "bg-primary/[0.06] ring-1 ring-inset ring-primary/20",
        isDone && "bg-emerald-50/30",
      )}
    >
      {onToggleSelect ? (
        <button
          type="button"
          aria-label={selected ? "Deselect issue" : "Select issue"}
          aria-pressed={selected}
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded border transition",
            selected
              ? "border-primary bg-primary text-white"
              : "border-gray-300 bg-white text-transparent hover:border-primary/50 group-hover:text-gray-300",
            isDone && !selected && "border-emerald-300 bg-emerald-50 text-emerald-600",
          )}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(issue.id);
          }}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </button>
      ) : null}
      {readOnly ? null : (
        <button
          type="button"
          className="shrink-0 cursor-grab touch-none text-gray-300 hover:text-gray-500"
          {...attributes}
          {...listeners}
          aria-label="Drag to reorder"
        >
          <GripVertical className="h-4 w-4" aria-hidden />
        </button>
      )}
      {display.type ? (
        <span className="shrink-0">
          <HierarchyLevelPill type={issue.type} />
        </span>
      ) : (
        <span className="shrink-0">
          <TypeIcon type={issue.type} />
        </span>
      )}
      <button
        type="button"
        onClick={() => onOpen(issue.id)}
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-left"
      >
        <span
          className={cn(
            "min-w-[4rem] shrink truncate font-medium text-gray-900 group-hover:text-primary",
            isDone && "text-gray-400 line-through decoration-gray-300",
          )}
        >
          {issue.title}
        </span>
        {display.status ? (
          <span className="shrink-0">
            <IssueStatusPill status={issue.status} />
          </span>
        ) : null}
        <GitLinkBadge count={issue.commit_count} />
        {display.parent ? (
          <IssueContextBadges issue={issue} epic={epic} story={story} onOpen={onOpen} />
        ) : null}
        {display.labels && issue.labels.length > 0
          ? issue.labels.map((label) => (
              <span
                key={label}
                className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
              >
                {label}
              </span>
            ))
          : null}
        {display.dates && dateRange.length > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-gray-500">
            <CalendarRange className="h-3 w-3 shrink-0" />
            <span className="whitespace-nowrap">{dateRange.join(" – ")}</span>
          </span>
        ) : null}
        {display.description && issue.description?.trim() ? (
          <span
            className="min-w-0 shrink truncate text-xs text-gray-400"
            title={issue.description.trim()}
          >
            · {issue.description.trim()}
          </span>
        ) : null}
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        {display.storyPoints && issue.story_points != null ? (
          <span
            className="whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600"
            title="Story points"
          >
            {issue.story_points} pt
          </span>
        ) : null}
        {display.estimate && issue.estimate_days != null ? (
          <span
            className="whitespace-nowrap rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600"
            title="Estimate"
          >
            {issue.estimate_days}d
          </span>
        ) : null}
        {display.severity && issue.type === "bug" && issue.severity ? (
          <Badge variant={severityVariant(issue.severity)} className="shrink-0 text-[10px] capitalize">
            {issue.severity}
          </Badge>
        ) : null}
        {display.priority ? (
          <Badge variant={priorityVariant(issue.priority)} className="shrink-0">
            {issue.priority}
          </Badge>
        ) : null}
        {display.assignee ? (
          <span className="inline-flex shrink-0 items-center gap-1.5">
            <AssigneeAvatar issue={issue} />
            {issueAssigneeNames(issue).length > 0 ? (
              <span className="hidden max-w-[8rem] truncate text-xs text-gray-500 lg:inline">
                {issueAssigneeNames(issue).length === 1
                  ? issueAssigneeNames(issue)[0]
                  : `${issueAssigneeNames(issue)[0]} +${issueAssigneeNames(issue).length - 1}`}
              </span>
            ) : (
              <span className="hidden text-xs text-gray-300 lg:inline">Unassigned</span>
            )}
          </span>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            title="Delete"
            className="rounded-md p-1.5 text-gray-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(issue);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TagEpicReleaseDialog({
  epic,
  projectId,
  canManage,
  onClose,
}: {
  epic: Issue | null;
  projectId: number;
  canManage: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [version, setVersion] = useState("");
  const releasesQuery = useQuery({
    queryKey: ["project-releases", projectId],
    queryFn: () =>
      api.get<Array<{ id: number; version: string; status: string; epics: Array<{ id: number }> }>>(
        `/projects/${projectId}/releases`,
      ),
    enabled: Boolean(epic),
  });

  useEffect(() => {
    setVersion("");
  }, [epic?.id]);

  const releases = releasesQuery.data ?? [];
  const linked = epic
    ? releases.filter((item) => item.epics.some((linkedEpic) => linkedEpic.id === epic.id))
    : [];
  const candidates = epic
    ? releases.filter(
        (item) =>
          item.status !== "released" &&
          item.status !== "archived" &&
          !item.epics.some((linkedEpic) => linkedEpic.id === epic.id),
      )
    : [];

  const linkMutation = useMutation({
    mutationFn: (releaseId: number) => {
      if (!epic) throw new Error("No epic");
      return api.post(`/projects/${projectId}/releases/${releaseId}/epics`, { epic_id: epic.id });
    },
    onSuccess: async (_data, releaseId) => {
      await queryClient.invalidateQueries({ queryKey: ["project-releases", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["project-release", projectId, releaseId] });
      toast.success("Epic tagged to the release");
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!epic) throw new Error("No epic");
      return api.post(`/projects/${projectId}/releases`, {
        version: version.trim(),
        epic_ids: [epic.id],
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["project-releases", projectId] });
      toast.success(`Release ${version.trim()} created and tagged`);
      setVersion("");
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const unlinkMutation = useMutation({
    mutationFn: (releaseId: number) => {
      if (!epic) throw new Error("No epic");
      return api.delete(`/projects/${projectId}/releases/${releaseId}/epics/${epic.id}`);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["project-releases", projectId] });
      toast.success("Epic removed from the release");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!epic) return null;

  const busy = linkMutation.isPending || createMutation.isPending || unlinkMutation.isPending;

  return (
    <Backdrop isOpen={Boolean(epic)} onOpenChange={(open) => (!open ? onClose() : null)}>
      <Modal>
        <div className="fixed left-1/2 top-1/2 w-full max-w-none -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl outline-none sm:w-1/2 max-sm:max-w-[calc(100%-1.5rem)]">
          <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
            <div>
              <h3 className="text-base font-semibold text-gray-900">Tag release</h3>
              <p className="mt-0.5 text-xs text-gray-500">
                Link this epic to a software version. Stories and tasks under it come along.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4 px-5 py-4">
            <div className="rounded-lg border border-violet-100 bg-violet-50/60 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-500">Epic</p>
              <p className="mt-0.5 text-sm font-medium text-gray-900">{epic.title}</p>
              <p className="font-mono text-[11px] text-gray-400">{epic.key}</p>
            </div>

            {releasesQuery.isLoading ? (
              <p className="text-xs text-gray-400">Loading releases…</p>
            ) : (
              <>
                {linked.length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                      Tagged on
                    </p>
                    <ul className="space-y-1">
                      {linked.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 px-3 py-2 text-sm"
                        >
                          <span>
                            <span className="font-medium text-gray-900">{item.version}</span>
                            <span className="ml-2 text-[11px] capitalize text-gray-400">
                              {item.status.replace(/_/g, " ")}
                            </span>
                          </span>
                          {canManage ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => unlinkMutation.mutate(item.id)}
                              className="text-xs font-medium text-rose-600 hover:underline disabled:opacity-50"
                            >
                              Remove
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">This epic is not tagged to a release yet.</p>
                )}

                {canManage ? (
                  <>
                    {candidates.length > 0 ? (
                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                          Tag onto an existing release
                        </p>
                        <ul className="space-y-1">
                          {candidates.map((item) => (
                            <li key={item.id}>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => linkMutation.mutate(item.id)}
                                className="flex w-full items-center justify-between rounded-lg border border-gray-100 px-3 py-2 text-left text-sm hover:border-primary/30 hover:bg-primary/[0.03] disabled:opacity-50"
                              >
                                <span className="font-medium text-gray-900">{item.version}</span>
                                <span className="text-[11px] capitalize text-gray-400">
                                  {item.status.replace(/_/g, " ")}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <form
                      className="space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!version.trim()) return;
                        createMutation.mutate();
                      }}
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        Or create a new release
                      </p>
                      <div className="flex gap-2">
                        <input
                          value={version}
                          onChange={(event) => setVersion(event.target.value)}
                          placeholder="v4"
                          className="h-10 min-w-0 flex-1 rounded-lg border border-gray-200 px-3 text-sm outline-none focus:border-gray-400 focus:ring-2 focus:ring-gray-200"
                        />
                        <Button type="submit" disabled={busy || !version.trim()}>
                          {createMutation.isPending ? "Creating…" : "Create and tag"}
                        </Button>
                      </div>
                    </form>
                  </>
                ) : null}
              </>
            )}
          </div>
        </div>
      </Modal>
    </Backdrop>
  );
}

function DeleteIssueDialog({
  issue,
  projectId,
  onClose,
  onDeleted,
}: {
  issue: Issue | null;
  projectId: number;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!issue) throw new Error("No issue");
      // reparent=true so epics with children can be deleted (children stay, unlinked)
      return api.delete(`/projects/${projectId}/issues/${issue.id}?reparent=true`);
    },
    onSuccess: () => {
      toast.success(`${issue?.type === "epic" ? "Epic" : "Issue"} deleted`);
      onDeleted();
      onClose();
    },
    onError: (error: Error) => {
      let message = error.message;
      try {
        const parsed = JSON.parse(error.message) as { detail?: string };
        if (parsed?.detail) message = parsed.detail;
      } catch {
        /* keep */
      }
      toast.error(message);
    },
  });

  if (!issue) return null;

  const hasChildren = (issue.child_count ?? 0) > 0 || (issue.children?.length ?? 0) > 0;

  return (
    <Backdrop isOpen={Boolean(issue)} onOpenChange={(v) => (!v ? onClose() : null)}>
      <Modal>
        <div className="fixed left-1/2 top-1/2 w-full max-w-none -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none sm:w-1/2 max-sm:max-w-[calc(100%-1.5rem)]">
          <h3 className="text-base font-semibold text-gray-900">
            Delete {issue.type === "epic" ? "epic" : "issue"}?
          </h3>
          <p className="mt-2 text-sm text-gray-600">
            Delete <strong>{issue.title}</strong>? This cannot be undone.
          </p>
          {hasChildren || issue.type === "epic" ? (
            <p className="mt-2 text-xs text-amber-700">
              Any child issues will remain in the project but will no longer be linked under this{" "}
              {issue.type === "epic" ? "epic" : "issue"}.
            </p>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={deleteMutation.isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Modal>
    </Backdrop>
  );
}

type CreateDefaults = {
  sprintId: number | null;
  type?: IssueType;
  parentId?: number | null;
};

function CreateIssueDialog({
  open,
  onClose,
  projectId,
  members,
  sprints,
  epics,
  stories,
  defaults,
  onCreated,
  nonModal = false,
  tourDemoRef,
}: {
  open: boolean;
  onClose: () => void;
  projectId: number;
  members: ProjectMember[];
  sprints: Sprint[];
  epics: Issue[];
  stories: Issue[];
  defaults: CreateDefaults;
  onCreated: () => void;
  /** When true, skip focus/pointer trap so external UI (e.g. tour tooltips) stays clickable. */
  nonModal?: boolean;
  tourDemoRef?: MutableRefObject<CreateIssueTourDemo | null>;
}) {
  const [type, setType] = useState<IssueType>(defaults.type ?? "task");
  const [title, setTitle] = useState("");
  const [parentId, setParentId] = useState<number | null>(defaults.parentId ?? null);
  const [parentStoryId, setParentStoryId] = useState<number | null>(null);
  const [parentEpicId, setParentEpicId] = useState<number | null>(null);
  const [sprintId, setSprintId] = useState<number | null>(defaults.sprintId);
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);
  const [priority, setPriority] = useState<IssuePriority>("P2");
  const [storyPoints, setStoryPoints] = useState<string>("");
  const [estimateDays, setEstimateDays] = useState<string>("");
  const [severity, setSeverity] = useState<BugSeverity>("medium");
  const [environment, setEnvironment] = useState("");
  const [stepsToReproduce, setStepsToReproduce] = useState("");
  const [expectedResult, setExpectedResult] = useState("");
  const [actualResult, setActualResult] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [epicColor, setEpicColor] = useState(EPIC_COLORS[0]);
  const [demoTyping, setDemoTyping] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const typeGen = useRef(0);
  const membersRef = useRef(members);
  membersRef.current = members;

  useEffect(() => {
    if (!open) return;
    const nextType = defaults.type ?? "task";
    setType(nextType);
    setTitle("");
    const rawParent = defaults.parentId ?? null;
    setParentId(rawParent);
    if (rawParent != null) {
      const p = [...epics, ...stories].find((i) => i.id === rawParent);
      if (p?.type === "story") {
        setParentStoryId(rawParent);
        setParentEpicId(null);
      } else if (p?.type === "epic") {
        setParentEpicId(rawParent);
        setParentStoryId(null);
      } else {
        setParentStoryId(null);
        setParentEpicId(null);
      }
    } else {
      setParentStoryId(null);
      setParentEpicId(null);
    }
    setSprintId(defaults.sprintId);
    setAssigneeIds([]);
    setPriority("P2");
    setStoryPoints("");
    setEstimateDays("");
    setSeverity("medium");
    setEnvironment("");
    setStepsToReproduce("");
    setExpectedResult("");
    setActualResult("");
    setLabels([]);
    setStartDate(null);
    setDueDate(null);
    setDescription("");
    setAttachments([]);
    setEpicColor(EPIC_COLORS[0]);
    setDemoTyping(false);
    if (!nonModal) {
      const t = window.setTimeout(() => titleRef.current?.focus(), 50);
      return () => window.clearTimeout(t);
    }
  }, [open, defaults, nonModal, epics, stories]);

  // Keep parentId in sync for API (story preferred for tasks)
  useEffect(() => {
    if (type === "epic") {
      setParentId(null);
      return;
    }
    if (type === "story") {
      setParentId(parentEpicId);
      return;
    }
    if (type === "task") {
      setParentId(parentStoryId);
      return;
    }
    setParentId(parentStoryId ?? parentEpicId);
  }, [type, parentStoryId, parentEpicId]);

  useEffect(() => {
    if (type === "epic") {
      setParentStoryId(null);
      setParentEpicId(null);
      setSprintId(null);
    }
    if (type === "story") {
      setSprintId(null);
    }
    if (type !== "task" && type !== "bug") {
      setAttachments([]);
    }
  }, [type]);

  const createMutation = useMutation({
    mutationFn: async (payload?: {
      title: string;
      type: IssueType;
      description: string | null;
      parent_id: number | null;
      sprint_id: number | null;
      priority: IssuePriority;
      assignee_ids: number[];
      story_points: number | null;
      estimate_days: number | null;
      severity: BugSeverity | null;
      environment: string | null;
      steps_to_reproduce: string | null;
      expected_result: string | null;
      actual_result: string | null;
      labels: string[];
      epic_color: string | null;
      start_date: string | null;
      due_date: string | null;
    }) => {
      const body = payload ?? {
        title: title.trim(),
        type,
        description: description.trim() || null,
        parent_id: type === "epic" ? null : parentId,
        sprint_id: type === "task" || type === "bug" ? sprintId : null,
        priority,
        assignee_ids: assigneeIds,
        story_points:
          type === "story"
            ? storyPoints === ""
              ? null
              : Number(storyPoints)
            : null,
        estimate_days:
          type === "task"
            ? estimateDays === ""
              ? null
              : Number(estimateDays)
            : null,
        severity: type === "bug" ? severity : null,
        environment: type === "bug" ? environment.trim() || null : null,
        steps_to_reproduce: type === "bug" ? stepsToReproduce.trim() || null : null,
        expected_result: type === "bug" ? expectedResult.trim() || null : null,
        actual_result: type === "bug" ? actualResult.trim() || null : null,
        labels,
        epic_color: type === "epic" ? epicColor : null,
        start_date: startDate,
        due_date: dueDate,
      };
      const issue = await api.post<Issue>(`/projects/${projectId}/issues`, body);
      const pending = body.type === "task" || body.type === "bug" ? attachments : [];
      if (pending.length === 0) {
        return { attached: 0 };
      }
      try {
        await uploadIssueAttachments(projectId, issue.id, pending);
        return { attached: pending.length };
      } catch (error) {
        return {
          attached: 0,
          attachError:
            error instanceof Error
              ? error.message
              : "Some attachments failed to upload",
        };
      }
    },
    onSuccess: (result) => {
      if (result.attachError) {
        toast.error(`Issue created, but attachments failed: ${result.attachError}`);
      } else {
        toast.success(result.attached ? "Issue created with attachments" : "Issue created");
      }
      onCreated();
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const createMutationRef = useRef(createMutation);
  createMutationRef.current = createMutation;

  // Snapshot form state for reliable tour create (avoids stale closures)
  const formSnapRef = useRef({
    title: "",
    type: "task" as IssueType,
    description: "",
    parentId: null as number | null,
    sprintId: null as number | null,
    priority: "P2" as IssuePriority,
    assigneeIds: [] as number[],
    storyPoints: "",
    estimateDays: "",
    severity: "medium" as BugSeverity,
    labels: [] as string[],
    epicColor: EPIC_COLORS[0],
    startDate: null as string | null,
    dueDate: null as string | null,
  });
  formSnapRef.current = {
    title,
    type,
    description,
    parentId,
    sprintId,
    priority,
    assigneeIds,
    storyPoints,
    estimateDays,
    severity,
    labels,
    epicColor,
    startDate,
    dueDate,
  };

  useEffect(() => {
    if (!open || !tourDemoRef) return;

    const flashField = async (selector: string) => {
      const el = document.querySelector(selector) as HTMLElement | null;
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      el?.classList.add("tour-demo-field-active");
      await new Promise((r) => window.setTimeout(r, 350));
      el?.classList.remove("tour-demo-field-active");
    };

    tourDemoRef.current = {
      selectType: async (next: IssueTypeDemo) => {
        const gen = ++typeGen.current;
        const btn = document.querySelector(
          `[data-tour-type="${next}"]`,
        ) as HTMLElement | null;
        btn?.classList.add("tour-demo-click");
        setType(next);
        await new Promise((r) => window.setTimeout(r, 280));
        if (gen === typeGen.current) btn?.classList.remove("tour-demo-click");
      },
      typeTitle: async (text: string) => {
        setDemoTyping(true);
        titleRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        await typeTextLive(setTitle, text, { baseMs: 40 });
        setDemoTyping(false);
      },
      typeDescription: async (text: string) => {
        setDemoTyping(true);
        descRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        await typeTextLive(setDescription, text, { baseMs: 28 });
        setDemoTyping(false);
      },
      setEpicColor: async (color: string) => {
        setEpicColor(color);
        await flashField(`[data-tour-color="${color}"]`);
      },
      setPriority: async (p: IssuePriorityDemo) => {
        setPriority(p as IssuePriority);
        await flashField('[data-tour="issues-create-priority"]');
      },
      setAssigneeIndex: async (index: number) => {
        const team = membersRef.current;
        if (team[index]) {
          setAssigneeIds([team[index].id]);
        }
        await flashField('[data-tour="issues-create-assignee"]');
      },
      setLabels: async (next: string[]) => {
        setLabels([]);
        await new Promise((r) => window.setTimeout(r, 120));
        for (let i = 0; i < next.length; i++) {
          setLabels(next.slice(0, i + 1));
          await new Promise((r) => window.setTimeout(r, 280));
        }
        await flashField('[data-tour="issues-create-labels"]');
      },
      setStartDate: async (iso: string) => {
        setStartDate(iso);
        await flashField('[data-tour="issues-create-start"]');
      },
      setDueDate: async (iso: string) => {
        setDueDate(iso);
        await flashField('[data-tour="issues-create-due"]');
      },
      setStoryPoints: async (value: string) => {
        setStoryPoints(value);
        await flashField('[data-tour="issues-create-points"]');
      },
      simulateCreate: async () => {
        const snap = formSnapRef.current;
        const titleText = snap.title.trim() || "Auto-Ballooning Module";
        const btn = document.querySelector(
          '[data-tour="issues-create-submit"]',
        ) as HTMLElement | null;
        btn?.classList.add("tour-demo-click");
        await new Promise((r) => window.setTimeout(r, 400));
        try {
          await createMutationRef.current.mutateAsync({
            title: titleText,
            type: snap.type,
            description: snap.description.trim() || null,
            parent_id: snap.type === "epic" ? null : snap.parentId,
            sprint_id: snap.type === "task" || snap.type === "bug" ? snap.sprintId : null,
            priority: snap.priority,
            assignee_ids: snap.assigneeIds,
            story_points:
              snap.type === "story"
                ? snap.storyPoints === ""
                  ? null
                  : Number(snap.storyPoints)
                : null,
            estimate_days:
              snap.type === "task"
                ? snap.estimateDays === ""
                  ? null
                  : Number(snap.estimateDays)
                : null,
            severity: snap.type === "bug" ? snap.severity : null,
            environment: snap.type === "bug" ? null : null,
            steps_to_reproduce: snap.type === "bug" ? null : null,
            expected_result: snap.type === "bug" ? null : null,
            actual_result: snap.type === "bug" ? null : null,
            labels: snap.labels,
            epic_color: snap.type === "epic" ? snap.epicColor : null,
            start_date: snap.startDate,
            due_date: snap.dueDate,
          });
        } catch {
          toast.message("Create requires the filled form — try again when ready.");
        } finally {
          btn?.classList.remove("tour-demo-click");
        }
      },
    };

    return () => {
      if (tourDemoRef.current) tourDemoRef.current = null;
    };
  }, [open, tourDemoRef]);

  if (!open) return null;

  const typeAccent =
    type === "epic"
      ? epicColor
      : type === "story"
        ? "#10B981"
        : type === "bug"
          ? "#F43F5E"
          : "#0EA5E9";

  const form = (
        <div
          className={cn(
            "flex max-h-[min(92vh,820px)] w-full max-w-none flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl outline-none sm:w-1/2 max-sm:max-w-[calc(100%-1.5rem)]",
            nonModal
              ? "fixed left-1/2 top-1/2 z-[60] -translate-x-1/2 -translate-y-1/2"
              : "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          )}
          role="dialog"
          aria-modal={!nonModal}
          data-tour-dialog="create-issue"
        >
          <div className="h-1 shrink-0" style={{ backgroundColor: typeAccent }} />
          <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3.5">
            <div>
              <h2 className="text-base font-semibold text-gray-900">Create issue</h2>
              <p className="text-xs text-gray-400">
                {TYPE_META.find((t) => t.type === type)?.label} ·{" "}
                {type === "epic"
                  ? "Define a large outcome"
                  : type === "story"
                    ? "Link to an epic"
                    : type === "task"
                      ? "Requires story & assignee"
                      : "Defect under story or epic"}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div data-tour="issues-create-type">
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Type
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {TYPE_META.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    data-tour-type={item.type}
                    onClick={() => setType(item.type)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition",
                      type === item.type
                        ? item.activeClass
                        : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
                    )}
                  >
                    <TypeIcon type={item.type} />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div data-tour="issues-create-title">
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Title <span className="text-rose-500">*</span>
              </label>
              <input
                ref={titleRef}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="What needs to be done?"
                className={cn(
                  "h-10 w-full rounded-lg border border-gray-200 px-3 text-sm outline-none hover:border-gray-300 focus:border-gray-400",
                  demoTyping && "tour-demo-typing border-primary ring-2 ring-primary/25",
                )}
                readOnly={demoTyping}
              />
            </div>

            {type === "epic" ? (
              <div data-tour="issues-create-color">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Epic color
                </p>
                <div className="flex flex-wrap gap-2">
                  {EPIC_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      data-tour-color={color}
                      onClick={() => setEpicColor(color)}
                      className={cn(
                        "h-7 w-7 rounded-full ring-offset-2 transition",
                        epicColor === color ? "ring-2 ring-primary" : "hover:scale-105",
                      )}
                      style={{ backgroundColor: color }}
                      aria-label={`Color ${color}`}
                    />
                  ))}
                </div>
              </div>
            ) : type === "story" ? (
              <div data-tour="issues-create-parent" data-has-epics={epics.length > 0 ? "true" : "false"}>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Parent epic
                </p>
                {epics.length > 0 ? (
                  <EpicSelect
                    epics={epics}
                    value={parentEpicId}
                    onChange={setParentEpicId}
                  />
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-violet-200 bg-violet-50/50 px-3 py-2.5 text-sm">
                    <TypeIcon type="epic" />
                    <span className="min-w-0 flex-1 truncate text-gray-700">
                      Auto-Ballooning Module
                    </span>
                    <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                      example
                    </span>
                  </div>
                )}
              </div>
            ) : type === "task" ? (
              <div data-tour="issues-create-parent">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Parent story <span className="text-rose-500">*</span>
                </p>
                {stories.length > 0 ? (
                  <StorySelect
                    stories={stories}
                    epics={epics}
                    value={parentStoryId}
                    onChange={setParentStoryId}
                  />
                ) : (
                  <p className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 px-3 py-2.5 text-xs text-emerald-800">
                    Create a story under an epic first.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3" data-tour="issues-create-parent">
                <div>
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    Parent story
                  </p>
                  {stories.length > 0 ? (
                    <StorySelect
                      stories={stories}
                      epics={epics}
                      value={parentStoryId}
                      onChange={(id) => {
                        setParentStoryId(id);
                        if (id != null) setParentEpicId(null);
                      }}
                    />
                  ) : (
                    <p className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 px-3 py-2.5 text-xs text-emerald-800">
                      No stories yet — link this bug directly to an epic below.
                    </p>
                  )}
                </div>
                {!parentStoryId ? (
                  <div>
                    <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                      Or parent epic <span className="text-rose-500">*</span>
                    </p>
                    {epics.length > 0 ? (
                      <EpicSelect epics={epics} value={parentEpicId} onChange={setParentEpicId} />
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-dashed border-violet-200 bg-violet-50/50 px-3 py-2.5 text-sm">
                        <TypeIcon type="epic" />
                        <span className="text-gray-600">Create an epic first</span>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {type === "task" || type === "bug" ? (
              <div data-tour="issues-create-sprint">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Sprint
                </p>
                <select
                  value={sprintId ?? ""}
                  onChange={(e) => setSprintId(e.target.value ? Number(e.target.value) : null)}
                  className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm"
                >
                  <option value="">Backlog</option>
                  {sprints
                    .filter((s) => s.status !== "completed")
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div data-tour="issues-create-assignee">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  {type === "task" || type === "bug" ? (
                    <>
                      Assignees <span className="text-rose-500">*</span>
                    </>
                  ) : (
                    "Owners"
                  )}
                </p>
                <MemberSelect members={members} value={assigneeIds} onChange={setAssigneeIds} />
              </div>
              <div data-tour="issues-create-priority">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Priority
                </p>
                <PillSelect
                  block
                  value={priority}
                  options={(["P0", "P1", "P2", "P3"] as const).map((p) => ({
                    value: p,
                    label: p,
                    hint: PRIORITY_META[p].hint,
                  }))}
                  onChange={setPriority}
                  renderValue={(p) => (
                    <span className="inline-flex items-center gap-2.5">
                      <PriorityBadge priority={p} large />
                      <span className="text-sm font-medium text-gray-700">{PRIORITY_META[p].hint}</span>
                    </span>
                  )}
                />
              </div>
            </div>

            {type === "story" ? (
              <div data-tour="issues-create-points">
                <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Story points
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={storyPoints}
                  onChange={(e) => setStoryPoints(e.target.value)}
                  className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                  placeholder="e.g. 5"
                />
              </div>
            ) : null}

            {type === "task" ? (
              <div>
                <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Estimate (days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  step={0.5}
                  value={estimateDays}
                  onChange={(e) => setEstimateDays(e.target.value)}
                  className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                  placeholder="e.g. 2"
                />
              </div>
            ) : null}

            {type === "bug" ? (
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Severity
                </p>
                <PillSelect
                  value={severity}
                  options={SEVERITY_OPTIONS}
                  onChange={setSeverity}
                  renderValue={(s) => (
                    <Badge variant={s === "critical" || s === "high" ? "danger" : "warning"}>
                      {SEVERITY_OPTIONS.find((o) => o.value === s)?.label ?? s}
                    </Badge>
                  )}
                />
              </div>
            ) : null}

            {type === "bug" ? (
              <>
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    Environment
                  </label>
                  <input
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                    placeholder="e.g. Production, Chrome 120"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    Steps to reproduce
                  </label>
                  <textarea
                    value={stepsToReproduce}
                    onChange={(e) => setStepsToReproduce(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                      Expected result
                    </label>
                    <textarea
                      value={expectedResult}
                      onChange={(e) => setExpectedResult(e.target.value)}
                      rows={3}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                      Actual result
                    </label>
                    <textarea
                      value={actualResult}
                      onChange={(e) => setActualResult(e.target.value)}
                      rows={3}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </>
            ) : null}

            <div data-tour="issues-create-labels">
              <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Labels
              </p>
              <LabelsInput value={labels} onChange={setLabels} />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div data-tour="issues-create-start">
                <DateField label="Start date" value={startDate} onChange={setStartDate} />
              </div>
              <div data-tour="issues-create-due">
                <DateField label="Due date" value={dueDate} onChange={setDueDate} />
              </div>
            </div>

            {type === "task" || type === "bug" ? (
              <PendingAttachmentPicker files={attachments} onChange={setAttachments} />
            ) : null}

            <div data-tour="issues-create-description">
              <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Description
              </label>
              <textarea
                ref={descRef}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className={cn(
                  "w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none hover:border-gray-300 focus:border-gray-400",
                  demoTyping && "tour-demo-typing border-primary ring-2 ring-primary/25",
                )}
                placeholder="Optional details…"
                readOnly={demoTyping}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              data-tour="issues-create-submit"
              disabled={
                !title.trim() ||
                createMutation.isPending ||
                ((type === "task" || type === "bug") && assigneeIds.length === 0) ||
                (type === "story" && parentEpicId == null) ||
                (type === "task" && parentStoryId == null) ||
                (type === "bug" && parentStoryId == null && parentEpicId == null)
              }
              onClick={() => createMutation.mutate(undefined)}
            >
              {createMutation.isPending ? "Creating…" : "Create"}
            </Button>
          </div>
        </div>
  );

  if (nonModal) {
    return (
      <>
        <div className="fixed inset-0 z-[55] bg-black/40" aria-hidden />
        {form}
      </>
    );
  }

  return (
    <Backdrop isOpen={open} onOpenChange={(v) => (!v ? onClose() : null)}>
      <Modal>{form}</Modal>
    </Backdrop>
  );
}

function CreateIssueTrigger({
  label = "Create issue…",
  onClick,
  tourId,
  className,
  visible = true,
}: {
  label?: string;
  onClick: () => void;
  tourId?: string;
  className?: string;
  visible?: boolean;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      data-tour={tourId}
      className={cn(
        "flex w-full items-center gap-2 border-t border-dashed border-gray-200 bg-gray-50/70 px-3 py-2.5 text-left text-sm text-gray-500 transition hover:bg-primary/[0.04] hover:text-primary",
        className,
      )}
    >
      <Plus className="h-4 w-4" />
      {label}
    </button>
  );
}

function IssueDetailDrawer({
  projectId,
  issueId,
  members,
  sprints,
  epics,
  stories,
  canManage = true,
  onClose,
  onTagEpic,
  onOpenIssue,
  onChanged,
  onDeleted,
}: {
  projectId: number;
  issueId: number;
  members: ProjectMember[];
  sprints: Sprint[];
  epics: Issue[];
  stories: Issue[];
  canManage?: boolean;
  onClose: () => void;
  onTagEpic?: (epic: Issue) => void;
  onOpenIssue?: (id: number) => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const query = useQuery({
    queryKey: ["issue", projectId, issueId],
    queryFn: () => api.get<Issue>(`/projects/${projectId}/issues/${issueId}`),
  });
  const { user } = useAuth();
  const issue = query.data;
  const contextById = useMemo(() => {
    if (!issue) return new Map<number, Issue>();
    return new Map([...epics, ...stories, issue].map((i) => [i.id, i]));
  }, [epics, stories, issue]);
  const [comment, setComment] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (issue) setLabels(issue.labels ?? []);
  }, [issue?.id, issue?.labels]);

  const saveMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.patch<Issue>(`/projects/${projectId}/issues/${issueId}`, body),
    onSuccess: (_data, body) => {
      toast.success(
        body.status === "in_review"
          ? "Sent to In review"
          : body.status === "done"
            ? "Issue closed"
            : "Issue updated",
      );
      query.refetch();
      onChanged();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const isAssignee = Boolean(user && issue && issueAssigneeIds(issue).includes(user.id));
  const canWork = canManage || isAssignee;

  function saveField(body: Record<string, unknown>) {
    if (canManage) {
      saveMutation.mutate(body);
      return;
    }
    if (!canWork) return;
    const keys = Object.keys(body);
    if (!keys.every((key) => key === "status")) return;
    if (body.status === "done" || issue?.status === "done") {
      toast.error("Only the team lead can close or reopen this issue");
      return;
    }
    saveMutation.mutate(body);
  }

  const commentMutation = useMutation({
    mutationFn: () =>
      api.post(`/projects/${projectId}/issues/${issueId}/comments`, { body: comment.trim() }),
    onSuccess: () => {
      setComment("");
      query.refetch();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
      <section className="space-y-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{title}</h3>
        {children}
      </section>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-none flex-col bg-white shadow-2xl sm:w-1/2"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-gray-500">
            {issue ? <TypeIcon type={issue.type} /> : null}
            {issue && issue.type !== "epic" ? (
              <IssueContextBadges
                issue={issue}
                epic={resolveEpic(issue, contextById)}
                story={resolveStory(issue, contextById)}
                onOpen={onOpenIssue}
              />
            ) : null}
          </div>
          <div className="flex items-center gap-1">
            {issue && issue.type === "epic" && onTagEpic ? (
              <button
                type="button"
                title="Tag release"
                onClick={() => onTagEpic(issue)}
                className="rounded-md p-1.5 text-gray-400 hover:bg-violet-50 hover:text-violet-700"
              >
                <Tag className="h-4 w-4" />
              </button>
            ) : null}
            {issue && canManage ? (
              <button
                type="button"
                title="Delete"
                onClick={() => setConfirmDelete(true)}
                className="rounded-md p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-gray-400 hover:bg-gray-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {query.isLoading || !issue ? (
          <p className="p-5 text-sm text-gray-400">Loading…</p>
        ) : (
          <>
          <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
            <input
              defaultValue={issue.title}
              key={`title-${issue.id}-${issue.updated_at ?? issue.id}`}
              className="w-full border-0 text-lg font-semibold text-gray-900 outline-none focus:ring-0"
              onBlur={(e) => {
                const value = e.target.value.trim();
                if (value && value !== issue.title) saveField({ title: value });
              }}
            />

            <Section title="Classification">
              <div className="rounded-lg border border-gray-100 bg-gray-50/80 px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                  Reference ID
                </p>
                <p className="font-mono text-xs text-gray-600">{issue.key}</p>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <p className="mb-1 text-[11px] text-gray-400">Type</p>
                  <PillSelect
                    value={issue.type}
                    options={TYPE_META.map((t) => ({ value: t.type, label: t.label }))}
                    onChange={(type) => saveField({ type })}
                    renderValue={(t) => (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold",
                          TYPE_META.find((m) => m.type === t)?.activeClass,
                        )}
                      >
                        <TypeIcon type={t} />
                        {TYPE_META.find((m) => m.type === t)?.label}
                      </span>
                    )}
                  />
                </div>
                <div>
                  <p className="mb-1 text-[11px] text-gray-400">Status</p>
                  <PillSelect
                    value={issue.status}
                    options={BOARD_COLUMNS.filter((c) => {
                      if (canManage) return true;
                      if (issue.status === "done") return c.status === "done";
                      return c.status !== "done";
                    }).map((c) => ({ value: c.status, label: c.label }))}
                    onChange={(status) => saveField({ status })}
                    renderValue={(s) => (
                      <span
                        className={cn(
                          "inline-flex rounded-md px-2 py-1 text-xs font-semibold",
                          statusMeta(s).className,
                        )}
                      >
                        {statusMeta(s).label}
                      </span>
                    )}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                    Priority
                  </p>
                  <PillSelect
                    block
                    value={issue.priority}
                    options={(["P0", "P1", "P2", "P3"] as const).map((p) => ({
                      value: p,
                      label: p,
                      hint: PRIORITY_META[p].hint,
                    }))}
                    onChange={(p) => saveField({ priority: p })}
                    renderValue={(p) => (
                      <span className="inline-flex items-center gap-2.5">
                        <PriorityBadge priority={p} large />
                        <span className="text-sm font-medium text-gray-700">{PRIORITY_META[p].hint}</span>
                      </span>
                    )}
                  />
                </div>
              </div>
              {issue.type === "bug" ? (
                <div>
                  <p className="mb-1.5 text-[11px] text-gray-400">Severity</p>
                  <PillSelect
                    block
                    value={issue.severity ?? "medium"}
                    options={SEVERITY_OPTIONS}
                    onChange={(s) => saveField({ severity: s })}
                    renderValue={(s) => (
                      <Badge variant={s === "critical" || s === "high" ? "danger" : "warning"}>
                        {SEVERITY_OPTIONS.find((o) => o.value === s)?.label ?? s}
                      </Badge>
                    )}
                  />
                </div>
              ) : null}
              {issue.type === "epic" ? (
                <div>
                  <p className="mb-1.5 text-[11px] text-gray-400">Epic color</p>
                  <div className="flex flex-wrap gap-2">
                    {EPIC_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() => saveField({ epic_color: color })}
                        className={cn(
                          "h-7 w-7 rounded-full ring-offset-2",
                          (issue.epic_color || EPIC_COLORS[0]) === color
                            ? "ring-2 ring-primary"
                            : "",
                        )}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </Section>

            <Section title="People">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="mb-1.5 text-[11px] text-gray-400">
                    {issue.type === "task" || issue.type === "bug" ? "Assignees" : "Owners"}
                  </p>
                  <MemberSelect
                    members={members}
                    value={issueAssigneeIds(issue)}
                    onChange={(ids) => {
                      if ((issue.type === "task" || issue.type === "bug") && ids.length === 0) {
                        toast.error("Tasks and bugs need at least one assignee");
                        return;
                      }
                      if (ids.length === 0) {
                        saveField({ clear_assignee: true });
                        return;
                      }
                      saveField({ assignee_ids: ids });
                    }}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-[11px] text-gray-400">Reporter</p>
                  <div className="flex h-10 items-center gap-2 rounded-lg border border-gray-100 bg-gray-50 px-2.5 text-sm text-gray-600">
                    <UserAvatar name={issue.reporter_name || "User"} userId={issue.reporter_id} size="sm" />
                    <span className="truncate">{issue.reporter_name || "—"}</span>
                  </div>
                </div>
              </div>
            </Section>

            <Section title="Details">
              <div>
                <p className="mb-1.5 text-[11px] text-gray-400">Description</p>
                <textarea
                  defaultValue={issue.description ?? ""}
                  key={`desc-${issue.id}`}
                  rows={4}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  onBlur={(e) => {
                    if (e.target.value !== (issue.description ?? "")) {
                      saveField({ description: e.target.value });
                    }
                  }}
                />
              </div>
              {issue.type === "bug" ? (
                <>
                  <div>
                    <p className="mb-1.5 text-[11px] text-gray-400">Environment</p>
                    <input
                      defaultValue={issue.environment ?? ""}
                      key={`env-${issue.id}-${issue.environment ?? ""}`}
                      className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                      placeholder="e.g. Production, Chrome 120"
                      onBlur={(e) => {
                        const value = e.target.value.trim() || null;
                        if (value !== (issue.environment ?? null)) {
                          saveField({ environment: value });
                        }
                      }}
                    />
                  </div>
                  <div>
                    <p className="mb-1.5 text-[11px] text-gray-400">Steps to reproduce</p>
                    <textarea
                      defaultValue={issue.steps_to_reproduce ?? ""}
                      key={`repro-${issue.id}`}
                      rows={4}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                      placeholder="1. …"
                      onBlur={(e) => {
                        const value = e.target.value.trim() || null;
                        if (value !== (issue.steps_to_reproduce ?? null)) {
                          saveField({ steps_to_reproduce: value });
                        }
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-[11px] text-gray-400">Expected result</p>
                      <textarea
                        defaultValue={issue.expected_result ?? ""}
                        key={`expected-${issue.id}`}
                        rows={3}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                        onBlur={(e) => {
                          const value = e.target.value.trim() || null;
                          if (value !== (issue.expected_result ?? null)) {
                            saveField({ expected_result: value });
                          }
                        }}
                      />
                    </div>
                    <div>
                      <p className="mb-1.5 text-[11px] text-gray-400">Actual result</p>
                      <textarea
                        defaultValue={issue.actual_result ?? ""}
                        key={`actual-${issue.id}`}
                        rows={3}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                        onBlur={(e) => {
                          const value = e.target.value.trim() || null;
                          if (value !== (issue.actual_result ?? null)) {
                            saveField({ actual_result: value });
                          }
                        }}
                      />
                    </div>
                  </div>
                </>
              ) : null}
              {issue.type === "task" || issue.type === "bug" ? (
                <IssueAttachmentsSection
                  projectId={projectId}
                  issueId={issueId}
                  currentUserId={user?.id}
                  canManage={canManage}
                />
              ) : null}
              <div>
                <p className="mb-1.5 text-[11px] text-gray-400">Labels</p>
                <LabelsInput
                  value={labels}
                  onChange={(next) => {
                    setLabels(next);
                    saveField({ labels: next });
                  }}
                />
              </div>
              {issue.children && issue.children.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[11px] text-gray-400">Children</p>
                  <div className="space-y-1 rounded-lg border border-gray-100">
                    {issue.children.map((child) => (
                      <div key={child.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                        <TypeIcon type={child.type} />
                        <span className="truncate">{child.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </Section>

            <Section title="Planning">
              <div className="space-y-3">
                {issue.type !== "epic" ? (
                  <>
                    <div>
                      <p className="mb-1.5 text-[11px] text-gray-400">Sprint</p>
                      <select
                        value={issue.sprint_id ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!raw) saveField({ clear_sprint: true });
                          else saveField({ sprint_id: Number(raw) });
                        }}
                        className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm"
                      >
                        <option value="">Backlog</option>
                        {sprints
                          .filter((s) => s.status !== "completed")
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    {issue.type === "story" ? (
                      <div>
                        <p className="mb-1.5 text-[11px] text-gray-400">Parent epic</p>
                        <EpicSelect
                          epics={epics.filter((e) => e.id !== issue.id)}
                          value={
                            issue.parent_id && epics.some((e) => e.id === issue.parent_id)
                              ? issue.parent_id
                              : null
                          }
                          onChange={(id) =>
                            id == null
                              ? saveField({ clear_parent: true })
                              : saveField({ parent_id: id })
                          }
                        />
                      </div>
                    ) : issue.type === "task" || issue.type === "bug" ? (
                      <>
                        <div>
                          <p className="mb-1.5 text-[11px] text-gray-400">Parent story</p>
                          <StorySelect
                            stories={stories.filter((s) => s.id !== issue.id)}
                            epics={epics}
                            value={
                              issue.parent_id && stories.some((s) => s.id === issue.parent_id)
                                ? issue.parent_id
                                : null
                            }
                            onChange={(id) => {
                              if (id == null) {
                                const directEpic =
                                  issue.parent_id && epics.some((e) => e.id === issue.parent_id)
                                    ? issue.parent_id
                                    : null;
                                if (directEpic) {
                                  saveField({ parent_id: directEpic });
                                } else {
                                  saveField({ clear_parent: true });
                                }
                              } else {
                                saveField({ parent_id: id });
                              }
                            }}
                          />
                        </div>
                        <div>
                          <p className="mb-1.5 text-[11px] text-gray-400">
                            {issue.parent_id && stories.some((s) => s.id === issue.parent_id)
                              ? "Epic (via story)"
                              : "Or parent epic directly"}
                          </p>
                          {issue.parent_id && stories.some((s) => s.id === issue.parent_id) ? (
                            <div className="flex h-10 items-center gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 text-sm text-gray-600">
                              <TypeIcon type="epic" />
                              <span className="truncate">
                                {(() => {
                                  const story = stories.find((s) => s.id === issue.parent_id);
                                  const epic = story?.parent_id
                                    ? epics.find((e) => e.id === story.parent_id)
                                    : null;
                                  return epic ? epic.title : "—";
                                })()}
                              </span>
                            </div>
                          ) : (
                            <EpicSelect
                              epics={epics.filter((e) => e.id !== issue.id)}
                              value={
                                issue.parent_id && epics.some((e) => e.id === issue.parent_id)
                                  ? issue.parent_id
                                  : null
                              }
                              onChange={(id) =>
                                id == null
                                  ? saveField({ clear_parent: true })
                                  : saveField({ parent_id: id })
                              }
                              emptyLabel="No parent epic"
                            />
                          )}
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
                {(issue.type === "story" || issue.type === "task") && (
                  <div>
                    <p className="mb-1.5 text-[11px] text-gray-400">Story points</p>
                    <input
                      type="number"
                      defaultValue={issue.story_points ?? ""}
                      className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                      onBlur={(e) => {
                        const value = e.target.value === "" ? null : Number(e.target.value);
                        if (value !== issue.story_points) {
                          saveField({ story_points: value });
                        }
                      }}
                    />
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <DateField
                    label="Start"
                    value={issue.start_date}
                    onChange={(d) => saveField({ start_date: d })}
                  />
                  <DateField
                    label="Due"
                    value={issue.due_date}
                    onChange={(d) => saveField({ due_date: d })}
                  />
                </div>
              </div>
            </Section>

            <IssueDevelopmentActivity
              projectId={projectId}
              issueId={issueId}
              canLink={canWork}
              canUnlink={canManage}
              issueStatus={issue.status}
              onSendToReview={
                canWork && issue.status !== "in_review" && issue.status !== "done"
                  ? () => saveField({ status: "in_review" })
                  : undefined
              }
              onMarkDone={
                canManage && issue.status === "in_review"
                  ? () => saveField({ status: "done" })
                  : undefined
              }
            />

            <Section title="Activity">
              {(issue.comments ?? []).length === 0 ? (
                <p className="text-sm text-gray-400">No comments yet.</p>
              ) : (
                <div className="space-y-2">
                  {(issue.comments ?? []).map((c) => (
                    <div key={c.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
                      <p className="text-xs font-medium text-gray-700">
                        {c.author_name ?? "User"} · {new Date(c.created_at).toLocaleString()}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-gray-800">{c.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </div>
          <form
            className="flex shrink-0 gap-2 border-t border-gray-100 bg-white px-5 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!comment.trim() || commentMutation.isPending) return;
              commentMutation.mutate();
            }}
          >
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && comment.trim()) {
                  e.preventDefault();
                  commentMutation.mutate();
                }
              }}
              onPointerDown={(e) => e.stopPropagation()}
              placeholder="Add a comment…"
              rows={2}
              className="min-w-0 flex-1 resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400 focus:ring-2 focus:ring-gray-200"
            />
            <button
              type="submit"
              disabled={!comment.trim() || commentMutation.isPending}
              className="inline-flex h-9 shrink-0 self-end items-center rounded-lg bg-primary px-3 text-sm font-medium text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {commentMutation.isPending ? "Posting…" : "Post"}
            </button>
          </form>
          </>
        )}
      </aside>
      <DeleteIssueDialog
        issue={confirmDelete && issue ? issue : null}
        projectId={projectId}
        onClose={() => setConfirmDelete(false)}
        onDeleted={onDeleted}
      />
    </div>
  );
}

function SprintHeader({
  sprint,
  projectId,
  issueCount,
  collapsed,
  onToggle,
  onRefresh,
  displayConfig,
  onDisplayChange,
  canManage = true,
}: {
  sprint: Sprint;
  projectId: number;
  issueCount: number;
  collapsed: boolean;
  onToggle: () => void;
  onRefresh: () => void;
  displayConfig: SprintListDisplayConfig;
  onDisplayChange: (config: SprintListDisplayConfig) => void;
  canManage?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState(sprint.name);
  const [goal, setGoal] = useState(sprint.goal ?? "");
  const [start, setStart] = useState<string | null>(sprint.start_date);
  const [end, setEnd] = useState<string | null>(sprint.end_date);
  const menuRef = useRef<HTMLDivElement>(null);
  const hasDates = Boolean(sprint.start_date && sprint.end_date);

  useEffect(() => {
    setName(sprint.name);
    setGoal(sprint.goal ?? "");
    setStart(sprint.start_date);
    setEnd(sprint.end_date);
  }, [sprint]);

  useEffect(() => {
    if (!menuOpen) return;
    function onDoc(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [menuOpen]);

  const updateMutation = useMutation({
    mutationFn: () =>
      api.patch<Sprint>(`/projects/${projectId}/sprints/${sprint.id}`, {
        name: name.trim(),
        goal: goal.trim() || null,
        start_date: start,
        end_date: end,
      }),
    onSuccess: () => {
      toast.success("Sprint updated");
      setEditOpen(false);
      onRefresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const startMutation = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/sprints/${sprint.id}/start`),
    onSuccess: () => {
      toast.success("Sprint started");
      onRefresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      api.post(`/projects/${projectId}/sprints/${sprint.id}/complete`, {
        incomplete_destination: "backlog",
      }),
    onSuccess: () => {
      toast.success("Sprint completed");
      onRefresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}/sprints/${sprint.id}`),
    onSuccess: () => {
      toast.success("Sprint deleted — issues moved to backlog");
      setConfirmDelete(false);
      onRefresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
        <button type="button" onClick={onToggle} className="flex items-center gap-2">
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          <span className="text-sm font-semibold text-gray-900">{sprint.name}</span>
        </button>
        {canManage ? (
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-primary"
          title="Edit sprint"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        ) : null}
        <SprintBadge status={sprint.status} />
        {canManage ? (
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="text-xs text-gray-400 hover:text-primary hover:underline"
        >
          {[formatDate(sprint.start_date), formatDate(sprint.end_date)].filter(Boolean).join(" – ") ||
            "No dates — click to set"}
        </button>
        ) : (
        <span className="text-xs text-gray-400">
          {[formatDate(sprint.start_date), formatDate(sprint.end_date)].filter(Boolean).join(" – ") ||
            "No dates"}
        </span>
        )}
        <span className="text-xs text-gray-400">
          {sprint.executable_total != null && sprint.executable_total > 0
            ? `${sprint.executable_done ?? 0}/${sprint.executable_total} done (${sprint.progress_percent ?? 0}%)`
            : `${issueCount} issues`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {canManage && sprint.status === "planned" ? (
            <span className="relative group" data-tour="issues-start-sprint">
              <Button
                size="sm"
                onClick={() => startMutation.mutate()}
                disabled={!hasDates || startMutation.isPending}
                className={!hasDates ? "opacity-50" : ""}
              >
                Start sprint
              </Button>
              {!hasDates ? (
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-gray-900 px-2 py-1 text-[10px] text-white group-hover:block">
                  Set sprint dates first
                </span>
              ) : null}
            </span>
          ) : null}
          {canManage && sprint.status === "active" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => completeMutation.mutate()}
              disabled={completeMutation.isPending}
            >
              Complete sprint
            </Button>
          ) : null}
          <SprintListDisplayMenu config={displayConfig} onChange={onDisplayChange} />
          {canManage ? (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100"
              aria-label="Sprint menu"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menuOpen ? (
              <div className="absolute right-0 top-[calc(100%+4px)] z-40 min-w-[160px] rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50"
                  onClick={() => {
                    setMenuOpen(false);
                    setEditOpen(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5 text-gray-400" />
                  Edit
                </button>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmDelete(true);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete sprint
                </button>
              </div>
            ) : null}
          </div>
          ) : null}
        </div>
      </div>

      {editOpen ? (
        <Backdrop isOpen={editOpen} onOpenChange={(v) => (!v ? setEditOpen(false) : null)}>
          <Modal>
            <div className="fixed left-1/2 top-1/2 max-h-[min(92vh,820px)] w-full max-w-none -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none sm:w-1/2 max-sm:max-w-[calc(100%-1.5rem)]">
              <h3 className="text-base font-semibold text-gray-900">Edit sprint</h3>
              <div className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">Goal</label>
                  <input
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder="Sprint goal (optional)"
                    className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <DateField label="Start" value={start} onChange={setStart} />
                  <DateField label="End" value={end} onChange={setEnd} />
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEditOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={!name.trim() || updateMutation.isPending}
                  onClick={() => updateMutation.mutate()}
                >
                  Save
                </Button>
              </div>
            </div>
          </Modal>
        </Backdrop>
      ) : null}

      {confirmDelete ? (
        <Backdrop isOpen={confirmDelete} onOpenChange={(v) => (!v ? setConfirmDelete(false) : null)}>
          <Modal>
            <div className="fixed left-1/2 top-1/2 w-full max-w-none -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none sm:w-1/2 max-sm:max-w-[calc(100%-1.5rem)]">
              <h3 className="text-base font-semibold text-gray-900">Delete sprint?</h3>
              <p className="mt-2 text-sm text-gray-600">
                Issues in <strong>{sprint.name}</strong> will move back to the Backlog. This cannot be
                undone.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate()}
                >
                  {deleteMutation.isPending ? "Deleting…" : "Delete sprint"}
                </Button>
              </div>
            </div>
          </Modal>
        </Backdrop>
      ) : null}
    </>
  );
}

function BacklogView({
  projectId,
  issues,
  sprints,
  members,
  canManage = true,
  onOpen,
  onTagEpic,
  onRefresh,
  tourApiRef,
  tourActive = false,
}: {
  projectId: number;
  issues: Issue[];
  sprints: Sprint[];
  members: ProjectMember[];
  canManage?: boolean;
  onOpen: (id: number) => void;
  onTagEpic?: (epic: Issue) => void;
  onRefresh: () => void;
  tourApiRef?: MutableRefObject<IssuesTourApi | null>;
  tourActive?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({ backlog: false });
  const [backlogSubView, setBacklogSubView] = useState<"epics" | "sprints">("epics");
  const [expandedEpics, setExpandedEpics] = useState<Record<number, boolean>>({});
  const [expandedStories, setExpandedStories] = useState<Record<number, boolean>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<number>>(() => new Set());
  const [bulkMovePending, setBulkMovePending] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<CreateDefaults>({
    sprintId: null,
    type: "task",
  });
  const [deleteTarget, setDeleteTarget] = useState<Issue | null>(null);
  const [showCompletedSprints, setShowCompletedSprints] = useState(false);
  const [displayBySection, setDisplayBySection] = useState<Record<string, SprintListDisplayConfig>>(
    () => loadSprintDisplayStore(projectId),
  );
  const createDemoRef = useRef<CreateIssueTourDemo | null>(null);
  const queryClient = useQueryClient();
  const releasesQuery = useQuery({
    queryKey: ["project-releases", projectId],
    queryFn: () =>
      api.get<Array<{ id: number; version: string; status: string; epics: Array<{ id: number }> }>>(
        `/projects/${projectId}/releases`,
      ),
  });
  const epicReleaseLabels = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const release of releasesQuery.data ?? []) {
      for (const linked of release.epics ?? []) {
        const current = map.get(linked.id) ?? [];
        current.push(release.version);
        map.set(linked.id, current);
      }
    }
    return map;
  }, [releasesQuery.data]);

  useEffect(() => {
    saveSprintDisplayStore(projectId, displayBySection);
  }, [projectId, displayBySection]);

  function getSectionDisplay(section: string): SprintListDisplayConfig {
    return displayBySection[section] ?? DEFAULT_SPRINT_LIST_DISPLAY;
  }

  function setSectionDisplay(section: string, config: SprintListDisplayConfig) {
    setDisplayBySection((prev) => ({ ...prev, [section]: config }));
  }

  function openCreate(defaults: CreateDefaults) {
    setCreateDefaults(defaults);
    setCreateOpen(true);
  }

  /** Close then re-open so type/parent fields remount cleanly for the tour. */
  function openCreateFresh(defaults: CreateDefaults): Promise<void> {
    setCreateOpen(false);
    return new Promise((resolve) => {
      window.setTimeout(() => {
        setCreateDefaults(defaults);
        setCreateOpen(true);
        window.setTimeout(resolve, 120);
      }, 40);
    });
  }

  useEffect(() => {
    if (!tourApiRef) return;
    tourApiRef.current = {
      goBacklog: () => {
        setBacklogSubView("epics");
        setCollapsed((c) => ({ ...c, backlog: false }));
      },
      goSprints: () => setBacklogSubView("sprints"),
      openCreateEpic: () => openCreateFresh({ sprintId: null, type: "epic" }),
      openCreateStory: () => openCreateFresh({ sprintId: null, type: "story" }),
      closeCreate: () => setCreateOpen(false),
      selectType: (t) => createDemoRef.current?.selectType(t) ?? Promise.resolve(),
      typeTitle: (text) => createDemoRef.current?.typeTitle(text) ?? Promise.resolve(),
      typeDescription: (text) =>
        createDemoRef.current?.typeDescription(text) ?? Promise.resolve(),
      setEpicColor: (c) => createDemoRef.current?.setEpicColor(c) ?? Promise.resolve(),
      setPriority: (p) => createDemoRef.current?.setPriority(p) ?? Promise.resolve(),
      setAssigneeIndex: (i) =>
        createDemoRef.current?.setAssigneeIndex(i) ?? Promise.resolve(),
      setLabels: (l) => createDemoRef.current?.setLabels(l) ?? Promise.resolve(),
      setStartDate: (d) => createDemoRef.current?.setStartDate(d) ?? Promise.resolve(),
      setDueDate: (d) => createDemoRef.current?.setDueDate(d) ?? Promise.resolve(),
      setStoryPoints: (v) => createDemoRef.current?.setStoryPoints(v) ?? Promise.resolve(),
      simulateCreate: () => createDemoRef.current?.simulateCreate() ?? Promise.resolve(),
      isCreateReady: () => Boolean(createDemoRef.current && createOpen),
    };
    return () => {
      tourApiRef.current = null;
    };
  }, [tourApiRef, createOpen]);

  const epics = issues.filter((i) => i.type === "epic");
  const stories = issues.filter((i) => i.type === "story");
  const byId = useMemo(() => new Map(issues.map((i) => [i.id, i])), [issues]);
  const openSprints = sprints.filter((s) => s.status !== "completed");
  const completedSprints = useMemo(
    () =>
      sprints
        .filter((s) => s.status === "completed")
        .sort((a, b) => {
          const aDate = a.end_date ?? a.start_date ?? "";
          const bDate = b.end_date ?? b.start_date ?? "";
          return bDate.localeCompare(aDate) || b.id - a.id;
        }),
    [sprints],
  );

  function issuesIn(sprintId: number | null) {
    return issues.filter(
      (i) => (i.type === "task" || i.type === "bug") && (i.sprint_id ?? null) === sprintId,
    );
  }

  const sortableIssueIds = useMemo(() => {
    const ids: string[] = [];
    for (const sprint of openSprints) {
      ids.push(...issuesIn(sprint.id).map((i) => `issue-${i.id}`));
    }
    ids.push(...issuesIn(null).map((i) => `issue-${i.id}`));
    return ids;
  }, [issues, openSprints]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function sectionKey(sprintId: number | null) {
    return sprintId == null ? "backlog" : `sprint-${sprintId}`;
  }

  const createSprint = useMutation({
    mutationFn: () =>
      api.post<Sprint>(`/projects/${projectId}/sprints`, {
        name: `Sprint ${sprints.length + 1}`,
      }),
    onSuccess: () => {
      toast.success("Sprint created");
      onRefresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function toggleIssueSelection(issueId: number) {
    setSelectedIssueIds((prev) => {
      const next = new Set(prev);
      if (next.has(issueId)) next.delete(issueId);
      else next.add(issueId);
      return next;
    });
  }

  function clearIssueSelection() {
    setSelectedIssueIds(new Set());
  }

  async function moveIssuesToDestination(
    issueIds: number[],
    targetSprintId: number | null,
    anchorAfterId: number | null = null,
    singleBeforeId: number | null = null,
    singleAfterId: number | null = null,
    toastMessage?: string,
  ) {
    if (issueIds.length === 0) return;

    const previous = queryClient.getQueryData<Issue[]>(["project-issues", projectId]);
    flushSync(() => {
      queryClient.setQueryData<Issue[]>(["project-issues", projectId], (current) =>
        current ? applySprintMove(current, issueIds, targetSprintId) : current,
      );
      setActiveId(null);
    });

    try {
      if (issueIds.length === 1) {
        await api.patch(`/projects/${projectId}/issues/${issueIds[0]}/rank`, {
          sprint_id: targetSprintId,
          clear_sprint: targetSprintId == null,
          before_id: singleBeforeId,
          after_id: singleAfterId,
        });
      } else {
        await rankIssueBatch(projectId, issueIds, targetSprintId, anchorAfterId);
      }
    } catch (error) {
      if (previous) queryClient.setQueryData(["project-issues", projectId], previous);
      throw error;
    }

    const dest = destinationLabel(targetSprintId, sprints);
    toast.success(
      toastMessage ??
        (issueIds.length === 1
          ? `Moved to ${dest}`
          : `Moved ${issueIds.length} issues to ${dest}`),
    );
    clearIssueSelection();
    onRefresh();
  }

  async function bulkMoveSelected(targetSprintId: number | null) {
    const ids = orderedIssueIds(issues, selectedIssueIds);
    if (ids.length === 0) return;
    setBulkMovePending(true);
    try {
      await moveIssuesToDestination(ids, targetSprintId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Move failed");
    } finally {
      setBulkMovePending(false);
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      setActiveId(null);
      return;
    }

    const activeKind = (active.data.current as { kind?: string; issue?: Issue } | undefined)?.kind;
    if (activeKind === "hierarchy") {
      const moving = (active.data.current as { issue?: Issue }).issue;
      const overIssue = (over.data.current as { issue?: Issue } | undefined)?.issue;
      if (!moving || !overIssue) {
        setActiveId(null);
        return;
      }
      const result = resolveHierarchyParentId(moving, overIssue, byId);
      if ("error" in result) {
        setActiveId(null);
        if (!result.silent) toast.error(result.error);
        return;
      }
      const parent = byId.get(result.parentId);
      const previous = queryClient.getQueryData<Issue[]>(["project-issues", projectId]);
      flushSync(() => {
        queryClient.setQueryData<Issue[]>(["project-issues", projectId], (current) =>
          current ? applyParentMove(current, moving.id, result.parentId) : current,
        );
        if (parent?.type === "epic") {
          setExpandedEpics((current) => ({ ...current, [parent.id]: true }));
        } else if (parent?.type === "story") {
          setExpandedStories((current) => ({ ...current, [parent.id]: true }));
          if (parent.parent_id) {
            setExpandedEpics((current) => ({ ...current, [parent.parent_id as number]: true }));
          }
        }
        setActiveId(null);
      });
      try {
        await api.patch(`/projects/${projectId}/issues/${moving.id}`, {
          parent_id: result.parentId,
        });
        const dest =
          parent?.type === "epic"
            ? `epic “${parent.title}”`
            : parent?.type === "story"
              ? `story “${parent.title}”`
              : "the new parent";
        toast.success(`Moved to ${dest}`);
        onRefresh();
      } catch (error) {
        if (previous) queryClient.setQueryData(["project-issues", projectId], previous);
        toast.error(error instanceof Error ? error.message : "Move failed");
      }
      return;
    }

    const activeIssue = (active.data.current as { issue?: Issue } | undefined)?.issue;
    if (!activeIssue) {
      setActiveId(null);
      return;
    }

    const movingIds =
      selectedIssueIds.has(activeIssue.id) && selectedIssueIds.size > 1
        ? orderedIssueIds(issues, selectedIssueIds)
        : [activeIssue.id];

    const overId = String(over.id);
    let targetSprintId: number | null = activeIssue.sprint_id ?? null;
    let beforeId: number | null = null;
    let afterId: number | null = null;

    if (overId.startsWith("section-")) {
      const key = overId.replace("section-", "");
      targetSprintId = key === "backlog" ? null : Number(key.replace("sprint-", ""));
    } else if (overId.startsWith("issue-")) {
      const overIssueId = Number(overId.replace("issue-", ""));
      const overIssue = issues.find((i) => i.id === overIssueId);
      if (!overIssue) {
        setActiveId(null);
        return;
      }
      targetSprintId = overIssue.sprint_id ?? null;
      if (movingIds.length === 1) {
        const list = issuesIn(targetSprintId).map((i) => i.id);
        const oldIndex = list.indexOf(activeIssue.id);
        const newIndex = list.indexOf(overIssueId);
        if (
          oldIndex >= 0 &&
          newIndex >= 0 &&
          (activeIssue.sprint_id ?? null) === targetSprintId
        ) {
          const next = arrayMove(list, oldIndex, newIndex);
          const idx = next.indexOf(activeIssue.id);
          beforeId = idx > 0 ? next[idx - 1] : null;
          afterId = idx < next.length - 1 ? next[idx + 1] : null;
        } else {
          afterId = overIssueId;
        }
      } else {
        afterId = overIssueId;
      }
    } else {
      setActiveId(null);
      return;
    }

    const allSameSprint = movingIds.every((id) => {
      const issue = issues.find((i) => i.id === id);
      return issue && (issue.sprint_id ?? null) === targetSprintId;
    });
    if (movingIds.length === 1 && allSameSprint && beforeId == null && afterId == null) {
      setActiveId(null);
      return;
    }
    if (movingIds.length > 1 && allSameSprint) {
      setActiveId(null);
      return;
    }

    try {
      const reorderedOnly =
        movingIds.length === 1 &&
        allSameSprint &&
        (beforeId != null || afterId != null);
      await moveIssuesToDestination(
        movingIds,
        targetSprintId,
        afterId,
        beforeId,
        movingIds.length === 1 ? afterId : null,
        reorderedOnly ? "Issue reordered" : undefined,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Reorder failed");
    }
  }

  const activeIssue = activeId?.startsWith("issue-")
    ? issues.find((i) => i.id === Number(activeId.replace("issue-", "")))
    : activeId?.startsWith("tree-drag-")
      ? issues.find((i) => i.id === Number(activeId.replace("tree-drag-", "")))
      : null;

  const draggingIds =
    activeIssue && selectedIssueIds.has(activeIssue.id) && selectedIssueIds.size > 1
      ? orderedIssueIds(issues, selectedIssueIds)
      : activeIssue
        ? [activeIssue.id]
        : [];

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={backlogCollisionDetection}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="space-y-4">
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
            <button
              type="button"
              data-tour="issues-backlog-epics"
              onClick={() => setBacklogSubView("epics")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                backlogSubView === "epics"
                  ? "bg-white text-violet-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-800",
              )}
            >
              <Zap className="h-4 w-4" />
              Epics
              <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                {epics.length}
              </span>
            </button>
            <button
              type="button"
              data-tour="issues-backlog-sprints"
              onClick={() => setBacklogSubView("sprints")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                backlogSubView === "sprints"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-800",
              )}
            >
              <Columns3 className="h-4 w-4" />
              Sprints
              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                {openSprints.length}
              </span>
            </button>
          </div>

          {backlogSubView === "epics" ? (
          <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <div className="border-b border-gray-100 px-4 py-3">
              <h3 className="text-sm font-semibold text-gray-900">Epic hierarchy</h3>
              <p className="text-xs text-gray-400">
                Drag stories, tasks, and bugs onto another epic or story
              </p>
            </div>
              <div>
                {epics.length > 0 ? <HierarchyFlowLegend /> : null}
                {epics.length === 0 ? (
                  <EmptyState>No epics yet</EmptyState>
                ) : (
                  epics.map((epic, epicIndex) => {
                    const total = epic.child_count || 0;
                    const done = epic.child_done_count || 0;
                    const pct = epic.progress_percent ?? (total ? Math.round((done / total) * 100) : 0);
                    const color = epic.epic_color || "#6366F1";
                    const epicStories = storiesUnderEpic(issues, epic.id);
                    const directChildren = directEpicChildren(issues, epic.id);
                    const hasTree = epicStories.length > 0 || directChildren.length > 0;
                    const open = expandedEpics[epic.id] ?? false;
                    const epicRef = hierarchyRefLabel("epic", epicIndex + 1);
                    return (
                      <div key={epic.id} className="border-b border-gray-100 last:border-0">
                        <HierarchyDroppable
                          issue={epic}
                          className="group flex items-center gap-2 px-3 py-3 hover:bg-primary/[0.03]"
                          style={{ borderLeft: `4px solid ${color}` }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedEpics((e) => ({ ...e, [epic.id]: !open }))
                            }
                            className="rounded p-0.5 text-gray-400 hover:bg-gray-100"
                            aria-label={open ? "Collapse epic" : "Expand epic"}
                          >
                            {open ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpen(epic.id)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <TypeIcon type="epic" />
                            <HierarchyLevelPill type="epic" />
                            <HierarchyRefBadge label={epicRef} type="epic" />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
                              {epic.title}
                            </span>
                            {(epicReleaseLabels.get(epic.id) ?? []).map((label) => (
                              <span
                                key={label}
                                className="hidden shrink-0 rounded-md bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 sm:inline"
                                title={`Tagged to ${label}`}
                              >
                                {label}
                              </span>
                            ))}
                            <div className="hidden w-36 shrink-0 sm:block">
                              <ProgressBar done={done} total={total} percent={pct} />
                            </div>
                          </button>
                          {onTagEpic ? (
                            <button
                              type="button"
                              title="Tag release"
                              className="rounded-md p-1.5 text-gray-300 opacity-0 transition hover:bg-violet-50 hover:text-violet-700 group-hover:opacity-100 focus:opacity-100"
                              onClick={(e) => {
                                e.stopPropagation();
                                onTagEpic(epic);
                              }}
                            >
                              <Tag className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          {canManage ? (
                          <button
                            type="button"
                            title="Delete epic"
                            className="rounded-md p-1.5 text-gray-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(epic);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          ) : null}
                        </HierarchyDroppable>
                        {open ? (
                          <HierarchyDroppable
                            issue={epic}
                            id={`tree-drop-zone-${epic.id}`}
                            className="relative bg-gray-50/40 pb-1 pt-1"
                            style={{ borderLeft: `3px solid ${color}55`, marginLeft: 26 }}
                          >
                            {!hasTree ? (
                              <p className="px-4 py-3 text-xs text-gray-400">
                                No stories yet — drop a story here, or add one below
                              </p>
                            ) : (
                              <div
                                className="relative ml-5 space-y-0.5 border-l-2 pl-5"
                                style={{ borderColor: `${color}40` }}
                              >
                                {epicStories.map((story, storyIndex) => {
                                  const tasks = tasksUnderStory(issues, story.id);
                                  const storyOpen = expandedStories[story.id] ?? true;
                                  const storyRef = hierarchyRefLabel("story", storyIndex + 1);
                                  return (
                                    <div key={story.id} className="pb-1">
                                      <EpicTreeIssueRow
                                        issue={story}
                                        tier="story"
                                        hierarchyRef={storyRef}
                                        epicColor={color}
                                        onOpen={onOpen}
                                        onDelete={canManage ? setDeleteTarget : undefined}
                                        leading={
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedStories((s) => ({
                                                ...s,
                                                [story.id]: !storyOpen,
                                              }))
                                            }
                                            className="rounded p-0.5 text-gray-400 hover:bg-gray-100"
                                            aria-label={
                                              storyOpen ? "Collapse story" : "Expand story"
                                            }
                                          >
                                            {storyOpen ? (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronRight className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                        }
                                      />
                                      {storyOpen ? (
                                        <HierarchyDroppable
                                          issue={story}
                                          id={`tree-drop-zone-${story.id}`}
                                          className="relative ml-5 space-y-0.5 border-l-2 border-dashed pl-5"
                                          style={{ borderColor: `${color}28` }}
                                        >
                                          {tasks.length === 0 ? (
                                            <p className="py-2 text-[11px] text-gray-400">
                                              Drop tasks here, or create under {storyRef}
                                            </p>
                                          ) : (
                                            tasks.map((task, taskIndex) => (
                                              <EpicTreeIssueRow
                                                key={task.id}
                                                issue={task}
                                                tier={task.type === "bug" ? "bug" : "task"}
                                                hierarchyRef={hierarchyRefLabel(
                                                  task.type,
                                                  taskIndex + 1,
                                                )}
                                                parentRef={storyRef}
                                                epicColor={color}
                                                onOpen={onOpen}
                                                onDelete={canManage ? setDeleteTarget : undefined}
                                              />
                                            ))
                                          )}
                                          <CreateIssueTrigger
            visible={canManage}
                                            label={`Create task under ${storyRef}…`}
                                            className="rounded-md border-gray-200/80 bg-white/70 text-xs"
                                            onClick={() =>
                                              openCreate({
                                                sprintId: null,
                                                type: "task",
                                                parentId: story.id,
                                              })
                                            }
                                          />
                                        </HierarchyDroppable>
                                      ) : null}
                                    </div>
                                  );
                                })}
                                {directChildren.map((child, childIndex) => (
                                  <EpicTreeIssueRow
                                    key={child.id}
                                    issue={child}
                                    tier={child.type === "bug" ? "bug" : "task"}
                                    hierarchyRef={hierarchyRefLabel(
                                      child.type,
                                      childIndex + 1,
                                    )}
                                    epicColor={color}
                                    onOpen={onOpen}
                                    onDelete={canManage ? setDeleteTarget : undefined}
                                  />
                                ))}
                              </div>
                            )}
                            <CreateIssueTrigger
            visible={canManage}
                              label={`Create story under ${epicRef}…`}
                              className="ml-5 mt-1 rounded-md border-gray-200/80 bg-white/60 text-xs"
                              onClick={() =>
                                openCreate({
                                  sprintId: null,
                                  type: "story",
                                  parentId: epic.id,
                                })
                              }
                            />
                          </HierarchyDroppable>
                        ) : null}
                      </div>
                    );
                  })
                )}
                <CreateIssueTrigger
            visible={canManage}
                  label="Create epic…"
                  tourId="issues-epics-create"
                  onClick={() => openCreate({ sprintId: null, type: "epic" })}
                />
              </div>
          </section>
          ) : (
          <>
          {selectedIssueIds.size > 0 ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/25 bg-primary/[0.05] px-4 py-3">
              <span className="text-sm font-medium text-gray-800">
                {selectedIssueIds.size} selected
              </span>
              <label className="flex items-center gap-2 text-sm text-gray-600">
                Move to
                <select
                  disabled={bulkMovePending}
                  defaultValue=""
                  className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-sm"
                  onChange={(e) => {
                    const value = e.target.value;
                    e.target.value = "";
                    if (!value) return;
                    void bulkMoveSelected(value === "backlog" ? null : Number(value));
                  }}
                >
                  <option value="" disabled>
                    Choose destination…
                  </option>
                  <option value="backlog">Backlog</option>
                  {openSprints.map((sprint) => (
                    <option key={sprint.id} value={sprint.id}>
                      {sprint.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={bulkMovePending}
                onClick={clearIssueSelection}
              >
                Clear selection
              </Button>
            </div>
          ) : null}

          {canManage ? (
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              data-tour="issues-new-sprint"
              onClick={() => createSprint.mutate()}
              disabled={createSprint.isPending}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              New sprint
            </Button>
          </div>
          ) : null}

          {openSprints.length === 0 && completedSprints.length === 0 ? (
            <div
              data-tour="issues-sprint-section"
              className="rounded-xl border border-dashed border-gray-200 bg-gray-50/80 px-4 py-6 text-center text-sm text-gray-400"
            >
              No sprints yet — create one above, then drag issues into it
            </div>
          ) : null}

          <SortableContext items={sortableIssueIds} strategy={verticalListSortingStrategy}>
            {openSprints.map((sprint, sprintIndex) => {
              const key = sectionKey(sprint.id);
              const list = issuesIn(sprint.id);
              return (
                <section
                  key={sprint.id}
                  data-tour={sprintIndex === 0 ? "issues-sprint-section" : undefined}
                  className="overflow-hidden rounded-xl border border-gray-200 bg-white"
                >
                  <SprintHeader
                    sprint={sprint}
                    projectId={projectId}
                    issueCount={list.length}
                    collapsed={Boolean(collapsed[key])}
                    onToggle={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}
                    onRefresh={onRefresh}
                    displayConfig={getSectionDisplay(key)}
                    onDisplayChange={(config) => setSectionDisplay(key, config)}
                    canManage={canManage}
                  />
                  {!collapsed[key] ? (
                    <IssueDropSection sectionId={`sprint-${sprint.id}`} minHeight>
                      {list.length === 0 ? (
                        <EmptyState>Empty sprint — drag issues here</EmptyState>
                      ) : (
                        list.map((issue) => (
                          <SortableIssueRow
                            key={issue.id}
                            issue={issue}
                            onOpen={onOpen}
                            epic={resolveEpic(issue, byId)}
                            story={resolveStory(issue, byId)}
                            onDelete={canManage ? setDeleteTarget : undefined}
                            selected={selectedIssueIds.has(issue.id)}
                            onToggleSelect={toggleIssueSelection}
                            display={getSectionDisplay(key)}
                          />
                        ))
                      )}
                      <CreateIssueTrigger
            visible={canManage}
                        onClick={() => openCreate({ sprintId: sprint.id, type: "task" })}
                      />
                    </IssueDropSection>
                  ) : null}
                </section>
              );
            })}

            <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, backlog: !c.backlog }))}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {collapsed.backlog ? (
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0" />
                  )}
                  <LayoutList className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="text-sm font-semibold text-gray-900">Backlog</span>
                  <span className="text-xs text-gray-400">tasks & bugs</span>
                  <span className="text-xs text-gray-400">{issuesIn(null).length}</span>
                </button>
                <SprintListDisplayMenu
                  config={getSectionDisplay("backlog")}
                  onChange={(config) => setSectionDisplay("backlog", config)}
                />
              </div>
              {!collapsed.backlog ? (
                <IssueDropSection sectionId="backlog" minHeight>
                  {issuesIn(null).length === 0 ? (
                    <EmptyState>Backlog is empty</EmptyState>
                  ) : (
                    issuesIn(null).map((issue) => (
                      <SortableIssueRow
                        key={issue.id}
                        issue={issue}
                        onOpen={onOpen}
                        epic={resolveEpic(issue, byId)}
                        story={resolveStory(issue, byId)}
                        onDelete={canManage ? setDeleteTarget : undefined}
                        selected={selectedIssueIds.has(issue.id)}
                        onToggleSelect={toggleIssueSelection}
                        display={getSectionDisplay("backlog")}
                      />
                    ))
                  )}
                  <CreateIssueTrigger
            visible={canManage}
                    onClick={() => openCreate({ sprintId: null, type: "task" })}
                  />
                </IssueDropSection>
              ) : null}
            </section>
          </SortableContext>

          {completedSprints.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-gray-200 bg-gray-50/70">
              <button
                type="button"
                onClick={() => setShowCompletedSprints((open) => !open)}
                className="flex w-full items-center gap-2 px-4 py-3 text-left"
              >
                {showCompletedSprints ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-gray-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-500" />
                )}
                <span className="text-sm font-semibold text-gray-800">Completed sprints</span>
                <span className="rounded-full bg-gray-200/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-gray-600">
                  {completedSprints.length}
                </span>
                <span className="text-xs text-gray-400">previous sprints</span>
              </button>
              {showCompletedSprints ? (
                <div className="space-y-3 px-3 pb-3">
                  {completedSprints.map((sprint) => {
                    const key = sectionKey(sprint.id);
                    const list = issuesIn(sprint.id);
                    const sprintCollapsed = collapsed[key] ?? true;
                    return (
                      <section
                        key={sprint.id}
                        className="overflow-hidden rounded-xl border border-gray-200 bg-white"
                      >
                        <SprintHeader
                          sprint={sprint}
                          projectId={projectId}
                          issueCount={list.length}
                          collapsed={sprintCollapsed}
                          onToggle={() =>
                            setCollapsed((c) => ({ ...c, [key]: !(c[key] ?? true) }))
                          }
                          onRefresh={onRefresh}
                          displayConfig={getSectionDisplay(key)}
                          onDisplayChange={(config) => setSectionDisplay(key, config)}
                    canManage={canManage}
                        />
                        {!sprintCollapsed ? (
                          <div>
                            {list.length === 0 ? (
                              <EmptyState>No issues remaining on this sprint</EmptyState>
                            ) : (
                              list.map((issue) => (
                                <SortableIssueRow
                                  key={issue.id}
                                  issue={issue}
                                  onOpen={onOpen}
                                  epic={resolveEpic(issue, byId)}
                                  story={resolveStory(issue, byId)}
                                  onDelete={canManage ? setDeleteTarget : undefined}
                                  display={getSectionDisplay(key)}
                                  readOnly
                                />
                              ))
                            )}
                          </div>
                        ) : null}
                      </section>
                    );
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
          </>
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeIssue ? (
            <div className="rounded border border-primary/30 bg-white px-3 py-2 text-sm shadow-lg">
              <div className="flex items-center gap-2">
                {draggingIds.length > 1 ? (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white">
                    {draggingIds.length}
                  </span>
                ) : null}
                <span>{activeIssue.title}</span>
              </div>
              {draggingIds.length > 1 ? (
                <p className="mt-1 text-xs text-gray-500">
                  Moving {draggingIds.length} selected issues
                </p>
              ) : null}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <CreateIssueDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        projectId={projectId}
        members={members}
        sprints={sprints}
        epics={epics}
        stories={stories}
        defaults={createDefaults}
        onCreated={onRefresh}
        nonModal={tourActive}
        tourDemoRef={createDemoRef}
      />
      <DeleteIssueDialog
        issue={deleteTarget}
        projectId={projectId}
        onClose={() => setDeleteTarget(null)}
        onDeleted={onRefresh}
      />
    </>
  );
}

function BoardCard({
  issue,
  onOpen,
  epic,
  story,
  isActive,
}: {
  issue: Issue;
  onOpen: (id: number) => void;
  epic?: Issue | null;
  story?: Issue | null;
  isActive: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useSortable({
    id: `issue-${issue.id}`,
    data: { issue },
    animateLayoutChanges: neverAnimateLayout,
    transition: null,
  });
  const typeMeta = TYPE_META.find((t) => t.type === issue.type);
  const status = statusMeta(issue.status);
  const dragging = isActive || isDragging;

  return (
    <div
      ref={setNodeRef}
      style={{
        borderLeftWidth: 3,
        borderLeftColor:
          issue.type === "bug" ? "#F43F5E" : issue.epic_color || "#0EA5E9",
        visibility: dragging ? "hidden" : "visible",
      }}
      className={cn(
        "shrink-0 cursor-grab overflow-hidden rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition-[border-color,box-shadow] hover:border-gray-300 hover:shadow-md active:cursor-grabbing",
        issue.status === "blocked" && !dragging && "bg-rose-50/30",
      )}
      onClick={() => onOpen(issue.id)}
      {...attributes}
      {...listeners}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
              typeMeta?.activeClass,
            )}
          >
            <TypeIcon type={issue.type} />
            {typeMeta?.label}
          </span>
        </div>
        <Badge variant={priorityVariant(issue.priority)}>{issue.priority}</Badge>
      </div>
      <p className="line-clamp-2 text-sm font-medium leading-snug text-gray-900">{issue.title}</p>
      {(story || epic) && issue.type !== "epic" ? (
        <div className="mt-2 min-w-0">
          <IssueContextBadges issue={issue} epic={epic} story={story} onOpen={onOpen} />
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-2">
        <span
          className={cn(
            "inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium",
            status.className,
          )}
        >
          {status.label}
        </span>
        <GitLinkBadge count={issue.commit_count} />
        {issue.estimate_days != null ? (
          <span className="text-[10px] text-gray-500">{issue.estimate_days}d</span>
        ) : issue.story_points != null ? (
          <span className="text-[10px] text-gray-500">{issue.story_points} pts</span>
        ) : null}
        {issue.type === "bug" && issue.severity ? (
          <Badge variant={severityVariant(issue.severity)} className="text-[10px]">
            {issue.severity}
          </Badge>
        ) : null}
        {issue.labels.slice(0, 1).map((label) => (
          <span
            key={label}
            className="rounded bg-primary/5 px-1.5 py-0.5 text-[10px] text-primary"
          >
            {label}
          </span>
        ))}
        <span className="ml-auto">
          <AssigneeAvatar issue={issue} />
        </span>
      </div>
    </div>
  );
}

function BoardCardOverlay({ issue }: { issue: Issue }) {
  return (
    <div
      className="w-[min(16rem,calc(100vw-2rem))] cursor-grabbing overflow-hidden rounded-lg border border-gray-200 bg-white p-3 shadow-xl"
      style={{
        borderLeftWidth: 3,
        borderLeftColor: issue.type === "bug" ? "#F43F5E" : issue.epic_color || "#0EA5E9",
      }}
    >
      <p className="line-clamp-2 text-sm font-medium leading-snug text-gray-900">{issue.title}</p>
    </div>
  );
}

function BoardViewFixed({
  projectId,
  issues,
  sprints,
  members,
  canManage = true,
  onOpen,
  onRefresh,
}: {
  projectId: number;
  issues: Issue[];
  sprints: Sprint[];
  members: ProjectMember[];
  canManage?: boolean;
  onOpen: (id: number) => void;
  onRefresh: () => void;
}) {
  const queryClient = useQueryClient();
  const byId = useMemo(() => new Map(issues.map((i) => [i.id, i])), [issues]);
  const activeSprint = sprints.find((s) => s.status === "active");
  const [sprintId, setSprintId] = useState<number | "backlog" | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<IssueType | "">("");
  const [assigneeFilter, setAssigneeFilter] = useState<number | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<IssuePriority | "">("");
  const [activeId, setActiveId] = useState<string | null>(null);

  const resolvedSprintId =
    sprintId === "backlog"
      ? null
      : sprintId != null
        ? sprintId
        : (activeSprint?.id ?? null);

  const boardQuery = useQuery({
    queryKey: ["project-board", projectId, resolvedSprintId],
    queryFn: () => {
      const qs = resolvedSprintId == null ? "" : `?sprint_id=${resolvedSprintId}`;
      return api.get<BoardRead>(`/projects/${projectId}/issues/board${qs}`);
    },
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const columns = useMemo(() => {
    const raw = boardQuery.data?.columns ?? [];
    return raw.map((col) => ({
      ...col,
      issues: col.issues.filter((issue) => {
        if (
          search &&
          !issue.title.toLowerCase().includes(search.toLowerCase()) &&
          !issue.key.toLowerCase().includes(search.toLowerCase())
        ) {
          return false;
        }
        if (typeFilter && issue.type !== typeFilter) return false;
        if (assigneeFilter != null && !issueAssigneeIds(issue).includes(assigneeFilter)) return false;
        if (priorityFilter && issue.priority !== priorityFilter) return false;
        return true;
      }),
    }));
  }, [boardQuery.data, search, typeFilter, assigneeFilter, priorityFilter]);

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      setActiveId(null);
      return;
    }
    const activeIssue = (active.data.current as { issue?: Issue } | undefined)?.issue;
    if (!activeIssue) {
      setActiveId(null);
      return;
    }

    const overId = String(over.id);
    let status: IssueStatus = activeIssue.status;
    let beforeId: number | null = null;
    let afterId: number | null = null;

    if (overId.startsWith("col-")) {
      status = overId.replace("col-", "") as IssueStatus;
      if (status === activeIssue.status) {
        setActiveId(null);
        return;
      }
    } else if (overId.startsWith("issue-")) {
      const overIssue = columns.flatMap((c) => c.issues).find((i) => `issue-${i.id}` === overId);
      if (!overIssue) {
        setActiveId(null);
        return;
      }
      status = overIssue.status;
      const list = columns.find((c) => c.status === status)?.issues ?? [];
      const oldIndex = list.findIndex((i) => i.id === activeIssue.id);
      const newIndex = list.findIndex((i) => i.id === overIssue.id);
      if (oldIndex >= 0 && newIndex >= 0 && activeIssue.status === status) {
        const next = arrayMove(
          list.map((i) => i.id),
          oldIndex,
          newIndex,
        );
        const idx = next.indexOf(activeIssue.id);
        beforeId = idx > 0 ? next[idx - 1] : null;
        afterId = idx < next.length - 1 ? next[idx + 1] : null;
      } else {
        afterId = overIssue.id;
      }
    } else {
      setActiveId(null);
      return;
    }

    if (!canManage && (status === "done" || activeIssue.status === "done")) {
      toast.error("Only the team lead can close or reopen issues");
      setActiveId(null);
      return;
    }

    const unchanged =
      status === activeIssue.status && beforeId == null && afterId == null;
    if (unchanged) {
      setActiveId(null);
      return;
    }

    flushSync(() => {
      queryClient.setQueryData<BoardRead>(
        ["project-board", projectId, resolvedSprintId],
        (current) =>
          current ? applyBoardMove(current, activeIssue, status, beforeId, afterId) : current,
      );
      setActiveId(null);
    });

    try {
      await api.patch(`/projects/${projectId}/issues/${activeIssue.id}/rank`, {
        status,
        sprint_id: resolvedSprintId,
        clear_sprint: resolvedSprintId == null,
        before_id: beforeId,
        after_id: afterId,
      });
      toast.success(`Moved to ${statusMeta(status).label}`);
      onRefresh();
    } catch (error) {
      boardQuery.refetch();
      toast.error(error instanceof Error ? error.message : "Move failed");
    }
  }

  const activeIssue = activeId?.startsWith("issue-")
    ? columns.flatMap((c) => c.issues).find((i) => i.id === Number(activeId.replace("issue-", "")))
    : null;

  return (
    <div className="kanban-board">
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 shadow-sm">
        <select
          value={resolvedSprintId == null ? "backlog" : String(resolvedSprintId)}
          onChange={(e) => {
            const v = e.target.value;
            setSprintId(v === "backlog" ? "backlog" : Number(v));
          }}
          className="rounded-md border border-gray-200 px-2.5 py-1.5 text-sm"
        >
          <option value="backlog">Backlog board</option>
          {sprints.filter((s) => s.status !== "completed").length > 0 ? (
            <optgroup label="Sprints">
              {sprints
                .filter((s) => s.status !== "completed")
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.status === "active" ? " (active)" : ""}
                  </option>
                ))}
            </optgroup>
          ) : null}
          {sprints.some((s) => s.status === "completed") ? (
            <optgroup label="Completed sprints">
              {sprints
                .filter((s) => s.status === "completed")
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </optgroup>
          ) : null}
        </select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            className="rounded-md border border-gray-200 py-1.5 pl-7 pr-2 text-sm"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as IssueType | "")}
          className="rounded-md border border-gray-200 px-2 py-1.5 text-sm"
        >
          <option value="">All types</option>
          <option value="story">Story</option>
          <option value="task">Task</option>
          <option value="bug">Bug</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as IssuePriority | "")}
          className="rounded-md border border-gray-200 px-2 py-1.5 text-sm"
        >
          <option value="">All priorities</option>
          <option value="P0">P0</option>
          <option value="P1">P1</option>
          <option value="P2">P2</option>
          <option value="P3">P3</option>
        </select>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAssigneeFilter(null)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11px]",
              assigneeFilter == null
                ? "border-primary bg-primary/10 text-primary"
                : "border-gray-200 text-gray-500",
            )}
          >
            All
          </button>
          {members.slice(0, 8).map((m) => (
            <button
              key={m.id}
              type="button"
              title={m.name}
              onClick={() => setAssigneeFilter((cur) => (cur === m.id ? null : m.id))}
              className={cn(
                "rounded-full ring-offset-1",
                assigneeFilter === m.id ? "ring-2 ring-primary" : "",
              )}
            >
              <UserAvatar name={m.name} userId={m.id} hasAvatar={m.has_avatar} size="sm" />
            </button>
          ))}
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={boardCollisionDetection}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="kanban-board-lanes">
          {BOARD_COLUMNS.map((col) => {
            const list = columns.find((c) => c.status === col.status)?.issues ?? [];
            return (
              <div
                key={col.status}
                className="kanban-lane rounded-xl border border-gray-200 bg-gray-50/80"
              >
                <div
                  className={cn(
                    "flex shrink-0 items-center justify-between border-t-4 bg-white px-3 py-2.5",
                    BOARD_COLUMN_ACCENT[col.status],
                  )}
                >
                  <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", col.className)}>
                    {col.label}
                  </span>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium tabular-nums text-gray-500">
                    {list.length}
                  </span>
                </div>
                <BoardColumnDropZone
                  status={col.status}
                  className="kanban-col-scroll px-2 py-2"
                >
                  <SortableContext
                    items={list.map((issue) => `issue-${issue.id}`)}
                    strategy={verticalListSortingStrategy}
                  >
                    {list.length === 0 ? (
                      <div className="flex h-full min-h-[7rem] items-center justify-center rounded-lg border border-dashed border-gray-200 bg-white/60 px-3 text-center text-xs text-gray-400">
                        Drop here
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2 pb-1">
                        {list.map((issue) => (
                          <BoardCard
                            key={issue.id}
                            issue={issue}
                            onOpen={onOpen}
                            epic={resolveEpic(issue, byId)}
                            story={resolveStory(issue, byId)}
                            isActive={activeId === `issue-${issue.id}`}
                          />
                        ))}
                      </div>
                    )}
                  </SortableContext>
                </BoardColumnDropZone>
              </div>
            );
          })}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeIssue ? <BoardCardOverlay issue={activeIssue} /> : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

export function ProjectIssuesPanel({
  projectId,
  members = [],
  openIssueId = null,
  canManage = true,
}: {
  projectId: number;
  members?: ProjectMember[];
  openIssueId?: number | null;
  canManage?: boolean;
}) {
  const { user } = useAuth();
  const [view, setView] = useState<"backlog" | "board" | "timeline">("backlog");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [tagEpic, setTagEpic] = useState<Issue | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tourRun, setTourRun] = useState(false);
  const [tourSeeded, setTourSeeded] = useState(false);
  const tourApiRef = useRef<IssuesTourApi | null>(null);
  const queryClient = useQueryClient();

  const issuesQuery = useQuery({
    queryKey: ["project-issues", projectId],
    queryFn: () => api.get<Issue[]>(`/projects/${projectId}/issues`),
  });
  const sprintsQuery = useQuery({
    queryKey: ["project-sprints", projectId],
    queryFn: () => api.get<Sprint[]>(`/projects/${projectId}/sprints`),
  });

  function refresh() {
    void queryClient.refetchQueries({ queryKey: ["project-issues", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-sprints", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-board", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-timeline", projectId] });
    if (selectedId != null) {
      void queryClient.invalidateQueries({ queryKey: ["issue", projectId, selectedId] });
    }
  }

  useEffect(() => {
    if (openIssueId == null) return;
    setView("backlog");
    setSelectedId(openIssueId);
  }, [openIssueId]);

  // Auto-start walkthrough once per user (DB flag). Wait until server has populated the field.
  useEffect(() => {
    if (tourSeeded) return;
    if (issuesQuery.isLoading || sprintsQuery.isLoading) return;
    if (!user || user.has_seen_issues_tour === undefined) return;
    setTourSeeded(true);
    if (!user.has_seen_issues_tour) {
      setView("backlog");
      setTourRun(true);
    }
  }, [user, issuesQuery.isLoading, sprintsQuery.isLoading, tourSeeded]);

  const issues = issuesQuery.data ?? [];
  const sprints = sprintsQuery.data ?? [];
  const epics = issues.filter((i) => i.type === "epic");
  const stories = issues.filter((i) => i.type === "story");
  const views = [
    { id: "backlog" as const, label: "Backlog", tourId: "issues-view-backlog", icon: LayoutList },
    { id: "board" as const, label: "Board", tourId: "issues-view-board", icon: Columns3 },
    { id: "timeline" as const, label: "Timeline", tourId: "issues-view-timeline", icon: CalendarRange },
  ];

  function startTour() {
    setHelpOpen(false);
    setSelectedId(null);
    setView("backlog");
    setTourRun(false);
    window.setTimeout(() => setTourRun(true), 80);
  }

  // Compose tour API: view switching lives here; create dialog lives in BacklogView
  const composedTourApiRef = useRef<IssuesTourApi | null>(null);
  composedTourApiRef.current = {
    goBacklog: () => {
      setView("backlog");
      tourApiRef.current?.goBacklog();
    },
    goSprints: () => {
      setView("backlog");
      tourApiRef.current?.goSprints?.();
    },
    openCreateEpic: () => {
      setView("backlog");
      return new Promise<void>((resolve) => {
        window.setTimeout(() => {
          void Promise.resolve(tourApiRef.current?.openCreateEpic()).then(() => resolve());
        }, view === "backlog" ? 0 : 80);
      });
    },
    openCreateStory: () => {
      setView("backlog");
      return new Promise<void>((resolve) => {
        window.setTimeout(() => {
          void Promise.resolve(tourApiRef.current?.openCreateStory()).then(() => resolve());
        }, view === "backlog" ? 0 : 80);
      });
    },
    closeCreate: () => {
      tourApiRef.current?.closeCreate();
    },
    selectType: (t) => tourApiRef.current?.selectType?.(t) ?? Promise.resolve(),
    typeTitle: (text) => tourApiRef.current?.typeTitle?.(text) ?? Promise.resolve(),
    typeDescription: (text) =>
      tourApiRef.current?.typeDescription?.(text) ?? Promise.resolve(),
    setEpicColor: (c) => tourApiRef.current?.setEpicColor?.(c) ?? Promise.resolve(),
    setPriority: (p) => tourApiRef.current?.setPriority?.(p) ?? Promise.resolve(),
    setAssigneeIndex: (i) =>
      tourApiRef.current?.setAssigneeIndex?.(i) ?? Promise.resolve(),
    setLabels: (l) => tourApiRef.current?.setLabels?.(l) ?? Promise.resolve(),
    setStartDate: (d) => tourApiRef.current?.setStartDate?.(d) ?? Promise.resolve(),
    setDueDate: (d) => tourApiRef.current?.setDueDate?.(d) ?? Promise.resolve(),
    setStoryPoints: (v) => tourApiRef.current?.setStoryPoints?.(v) ?? Promise.resolve(),
    simulateCreate: () => tourApiRef.current?.simulateCreate?.() ?? Promise.resolve(),
    isCreateReady: () => Boolean(tourApiRef.current?.isCreateReady?.()),
  };

  return (
    <div className={cn(
      view === "timeline"
        ? "flex min-h-0 flex-1 flex-col gap-4"
        : view === "board"
          ? "flex min-h-[28rem] flex-1 flex-col gap-4 overflow-hidden"
          : "space-y-4",
    )}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
          {views.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={item.tourId}
                onClick={() => setView(item.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  view === item.id
                    ? "bg-white text-primary shadow-sm"
                    : "text-gray-500 hover:text-gray-800",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3">
          <p className="hidden text-xs text-gray-400 sm:block">
            {issues.length} issues ·{" "}
            {sprints.filter((s) => s.status === "active").length
              ? "1 active sprint"
              : "No active sprint"}
          </p>
          <IssuesHelpButton onClick={() => setHelpOpen(true)} />
        </div>
      </div>

      {issuesQuery.isLoading || sprintsQuery.isLoading ? (
        <IssuesLoadingSkeleton />
      ) : view === "backlog" ? (
        <BacklogView
          projectId={projectId}
          issues={issues}
          sprints={sprints}
          members={members}
          canManage={canManage}
          onOpen={setSelectedId}
          onTagEpic={setTagEpic}
          onRefresh={refresh}
          tourApiRef={tourApiRef}
          tourActive={tourRun}
        />
      ) : view === "board" ? (
        <BoardViewFixed
          projectId={projectId}
          issues={issues}
          sprints={sprints}
          members={members}
          canManage={canManage}
          onOpen={setSelectedId}
          onRefresh={refresh}
        />
      ) : (
        <div className="min-h-0 flex-1">
          <ProjectIssuesGanttTimeline projectId={projectId} onOpen={setSelectedId} />
        </div>
      )}

      {selectedId != null ? (
        <IssueDetailDrawer
          projectId={projectId}
          issueId={selectedId}
          members={members}
          sprints={sprints}
          epics={epics}
          stories={stories}
          canManage={canManage}
          onClose={() => setSelectedId(null)}
          onTagEpic={setTagEpic}
          onOpenIssue={setSelectedId}
          onChanged={refresh}
          onDeleted={() => {
            setSelectedId(null);
            refresh();
          }}
        />
      ) : null}

      <IssuesHelpSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onReplayTour={startTour}
      />

      <IssuesWalkthrough
        run={tourRun}
        onRunChange={setTourRun}
        tourApiRef={composedTourApiRef}
      />
      <TagEpicReleaseDialog
        epic={tagEpic}
        projectId={projectId}
        canManage={canManage}
        onClose={() => setTagEpic(null)}
      />
    </div>
  );
}
