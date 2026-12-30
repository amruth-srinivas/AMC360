import { stripFormatting } from "../lib/rich-text";
import { NativeInput } from "./ui/controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bookmark,
  Bug,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  GitCommitHorizontal,
  LayoutGrid,
  LayoutList,
  Loader2,
  Plus,
  Rocket,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Modal } from "./ui/dialog";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "./ui/toast";

import { FormattedTextarea } from "./formatted-textarea";
import type { ReportType } from "./project-report-library";
import { Backdrop } from "./ui/dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { FormField } from "./ui/form-field";
import { Input, Select, Textarea } from "./ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "./ui/table";
import { api } from "../lib/api";
import { cn, formatDate, formatLabel } from "../lib/utils";
import type { Issue } from "./project-issues-panel";

export type ReleaseStatus = "planned" | "in_progress" | "released" | "archived";

export type ReleaseEpicSummary = {
  id: number;
  key: string;
  title: string;
  status: string;
  epic_color?: string | null;
  child_count: number;
  child_done_count: number;
  progress_percent: number;
};

export type ReleaseIssueRollup = {
  id: number;
  key: string;
  title: string;
  type: Issue["type"] | string;
  status: string;
  labels: string[];
  parent_id: number | null;
  epic_id: number;
  epic_title: string;
  epic_key: string;
};

export type ReleaseHierarchyNode = {
  id: number;
  key: string;
  title: string;
  type: Issue["type"];
  status: string;
  labels: string[];
  parent_id: number | null;
  epic_color: string | null;
  child_count: number;
  child_done_count: number;
  progress_percent: number;
  children: ReleaseHierarchyNode[];
};

export type ReleaseGitRepositoryOption = {
  id: number;
  full_name: string;
  html_url: string;
  default_branch: string | null;
};

export type ReleaseGitBranch = {
  name: string;
  sha: string | null;
  protected: boolean;
  is_default: boolean;
};

export type ReleaseGit = {
  repository_id: number | null;
  repository_full_name: string | null;
  repository_html_url: string | null;
  ref: string | null;
  sha: string | null;
  title: string | null;
  author_name: string | null;
  html_url: string | null;
  tag: string | null;
  tag_url: string | null;
  tagged: boolean;
  message: string | null;
  branches: ReleaseGitBranch[];
  repositories: ReleaseGitRepositoryOption[];
};

export type ReleaseDocument = {
  id: number;
  title: string;
  filename: string;
  content_type?: string | null;
  created_at: string;
};

export type ReleaseListItem = {
  id: number;
  project_id: number;
  version: string;
  status: ReleaseStatus;
  target_date: string | null;
  released_at: string | null;
  description: string | null;
  created_by: number;
  created_at: string;
  updated_at: string;
  progress_percent: number;
  child_count: number;
  child_done_count: number;
  issue_count: number;
  document_count: number;
  report_folder_id: number | null;
  report_folder_name: string | null;
  github_repository_id: number | null;
  git_repository_full_name: string | null;
  git_ref: string | null;
  git_tag: string | null;
  git_sha: string | null;
  git_commit_title: string | null;
  git_commit_url: string | null;
  git_tag_url: string | null;
  epics: ReleaseEpicSummary[];
};

export type ReleaseDetail = ReleaseListItem & {
  release_notes: string | null;
  status_history: Array<{ from: string; to: string; at: string; by: number; note?: string | null }>;
  issues: ReleaseIssueRollup[];
  hierarchy: ReleaseHierarchyNode[];
  git: ReleaseGit | null;
  documents: ReleaseDocument[];
};

const RELEASES_VIEW_KEY = "chronos.releases.view";

type ReleasesViewMode = "cards" | "table";

const RELEASE_VIEWS: Array<{ id: ReleasesViewMode; label: string; icon: typeof LayoutGrid }> = [
  { id: "cards", label: "Cards", icon: LayoutGrid },
  { id: "table", label: "Table", icon: LayoutList },
];

const STATUS_META: Record<
  ReleaseStatus,
  { label: string; pill: string; dot: string }
> = {
  planned: {
    label: "Planned",
    pill: "bg-panel text-ink-dim",
    dot: "bg-ink-faint",
  },
  in_progress: {
    label: "In progress",
    pill: "bg-warning-light text-warning-dark",
    dot: "bg-warning",
  },
  released: {
    label: "Released",
    pill: "bg-active-bg text-active",
    dot: "bg-active",
  },
  archived: {
    label: "Archived",
    pill: "bg-completed-bg text-completed",
    dot: "bg-completed",
  },
};

function apiError(error: unknown) {
  if (!(error instanceof Error)) return "Request failed";
  try {
    const parsed = JSON.parse(error.message) as { detail?: unknown };
    if (typeof parsed?.detail === "string") return parsed.detail;
  } catch {
    /* keep raw */
  }
  return error.message;
}

function formatDay(value: string | null | undefined) {
  if (!value) return null;
  const date = value.length <= 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}

function shortSha(sha: string) {
  return sha.slice(0, 7);
}

function folderPathLabel(types: ReportType[], typeId: number) {
  const byId = new Map(types.map((item) => [item.id, item]));
  const parts: string[] = [];
  let current = byId.get(typeId) ?? null;
  const seen = new Set<number>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parent_id ? (byId.get(current.parent_id) ?? null) : null;
  }
  return parts.join(" / ");
}

function hierarchyRefLabel(type: Issue["type"], index: number): string {
  const prefix =
    type === "epic" ? "EPIC" : type === "story" ? "STORY" : type === "bug" ? "BUG" : "TASK";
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

function HierarchyRefBadge({ label, type }: { label: string; type: Issue["type"] }) {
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

function TypeIcon({ type }: { type: Issue["type"] }) {
  if (type === "epic") return <Zap className="h-3.5 w-3.5 text-violet-600" />;
  if (type === "story") return <Bookmark className="h-3.5 w-3.5 text-emerald-600" />;
  if (type === "bug") return <Bug className="h-3.5 w-3.5 text-rose-600" />;
  return <CheckSquare className="h-3.5 w-3.5 text-sky-600" />;
}

function filterHierarchy(nodes: ReleaseHierarchyNode[], filter: string): ReleaseHierarchyNode[] {
  if (filter === "all") return nodes;
  return nodes.flatMap((node) => {
    const kids = filterHierarchy(node.children ?? [], filter);
    if (node.status === filter) return [node];
    if (kids.length > 0) return [{ ...node, children: kids }];
    return [];
  });
}

function rollupToNode(
  issue: Pick<ReleaseIssueRollup, "id" | "key" | "title" | "type" | "status" | "labels" | "parent_id">,
  children: ReleaseHierarchyNode[] = [],
): ReleaseHierarchyNode {
  const type = (issue.type as Issue["type"]) || "task";
  return {
    id: issue.id,
    key: issue.key,
    title: issue.title,
    type,
    status: issue.status,
    labels: issue.labels ?? [],
    parent_id: issue.parent_id,
    epic_color: null,
    child_count: children.length,
    child_done_count: children.filter((child) => child.status === "done").length,
    progress_percent: 0,
    children,
  };
}

function hierarchyFromDetail(detail: ReleaseDetail): ReleaseHierarchyNode[] {
  if ((detail.hierarchy ?? []).length > 0) return detail.hierarchy;
  const issues = detail.issues ?? [];
  return (detail.epics ?? []).map((epic) => {
    const underEpic = issues.filter((item) => item.epic_id === epic.id);
    const stories = underEpic.filter((item) => item.type === "story");
    const storyIds = new Set(stories.map((story) => story.id));
    const storyNodes = stories.map((story) => {
      const tasks = underEpic.filter((item) => item.parent_id === story.id);
      return rollupToNode(story, tasks.map((task) => rollupToNode(task)));
    });
    const direct = underEpic.filter((item) => {
      if (item.type === "story") return false;
      if (item.parent_id === epic.id) return true;
      if (item.parent_id != null && storyIds.has(item.parent_id)) return false;
      return item.parent_id == null;
    });
    return {
      id: epic.id,
      key: epic.key,
      title: epic.title,
      type: "epic",
      status: epic.status,
      labels: [],
      parent_id: null,
      epic_color: epic.epic_color ?? null,
      child_count: epic.child_count,
      child_done_count: epic.child_done_count,
      progress_percent: epic.progress_percent,
      children: [...storyNodes, ...direct.map((item) => rollupToNode(item))],
    };
  });
}

function HierarchyRow({
  node,
  hierarchyRef,
  parentRef,
  onOpen,
}: {
  node: ReleaseHierarchyNode;
  hierarchyRef: string;
  parentRef?: string;
  onOpen: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-white"
      onClick={() => onOpen(node.id)}
    >
      <TypeIcon type={node.type} />
      <HierarchyLevelPill type={node.type} />
      <HierarchyRefBadge label={hierarchyRef} type={node.type} />
      {parentRef ? (
        <span className="hidden shrink-0 text-[10px] text-gray-400 sm:inline">under {parentRef}</span>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{node.title}</span>
      <span className="hidden shrink-0 font-mono text-[11px] text-gray-400 sm:inline">{node.key}</span>
      <Badge
        variant={node.status === "done" ? "success" : node.status === "blocked" ? "danger" : "neutral"}
        format
      >
        {node.status}
      </Badge>
    </button>
  );
}

function ReleaseHierarchyTree({
  nodes,
  onOpen,
}: {
  nodes: ReleaseHierarchyNode[];
  onOpen: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  function isOpen(id: number, fallback = true) {
    return expanded[id] ?? fallback;
  }

  return (
    <div>
      {nodes.map((epic, epicIndex) => {
        const color = epic.epic_color || "#6366F1";
        const open = isOpen(epic.id, true);
        const epicRef = hierarchyRefLabel("epic", epicIndex + 1);
        const stories = (epic.children ?? []).filter((child) => child.type === "story");
        const direct = (epic.children ?? []).filter((child) => child.type !== "story");
        return (
          <div key={epic.id} className="border-b border-gray-100 last:border-0">
            <div className="flex items-center gap-2 px-3 py-3" style={{ borderLeft: `4px solid ${color}` }}>
              <button
                type="button"
                onClick={() => setExpanded((current) => ({ ...current, [epic.id]: !open }))}
                className="rounded p-0.5 text-gray-400 hover:bg-gray-100"
                aria-label={open ? "Collapse epic" : "Expand epic"}
              >
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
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
                <span className="hidden font-mono text-[11px] text-gray-400 sm:inline">{epic.key}</span>
                <div className="hidden w-36 shrink-0 sm:block">
                  <ProgressBar
                    done={epic.child_done_count}
                    total={epic.child_count}
                    percent={epic.progress_percent}
                  />
                </div>
              </button>
            </div>
            {open ? (
              <div
                className="relative bg-gray-50/40 pb-2 pt-1"
                style={{ borderLeft: `3px solid ${color}55`, marginLeft: 26 }}
              >
                {stories.length === 0 && direct.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-gray-400">No stories, tasks, or bugs under this epic.</p>
                ) : (
                  <div className="relative ml-5 space-y-0.5 border-l-2 pl-5" style={{ borderColor: `${color}40` }}>
                    {stories.map((story, storyIndex) => {
                      const storyOpen = isOpen(story.id, true);
                      const storyRef = hierarchyRefLabel("story", storyIndex + 1);
                      const tasks = story.children ?? [];
                      return (
                        <div key={story.id} className="pb-1">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpanded((current) => ({ ...current, [story.id]: !storyOpen }))
                              }
                              className="rounded p-0.5 text-gray-400 hover:bg-gray-100"
                              aria-label={storyOpen ? "Collapse story" : "Expand story"}
                            >
                              {storyOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <HierarchyRow node={story} hierarchyRef={storyRef} onOpen={onOpen} />
                          </div>
                          {storyOpen ? (
                            <div
                              className="relative ml-5 space-y-0.5 border-l-2 border-dashed pl-5"
                              style={{ borderColor: `${color}28` }}
                            >
                              {tasks.length === 0 ? (
                                <p className="py-2 text-[11px] text-gray-400">No tasks or bugs under {storyRef}</p>
                              ) : (
                                tasks.map((task, taskIndex) => (
                                  <HierarchyRow
                                    key={task.id}
                                    node={task}
                                    hierarchyRef={hierarchyRefLabel(task.type, taskIndex + 1)}
                                    parentRef={storyRef}
                                    onOpen={onOpen}
                                  />
                                ))
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {direct.map((child, childIndex) => (
                      <HierarchyRow
                        key={child.id}
                        node={child}
                        hierarchyRef={hierarchyRefLabel(child.type, childIndex + 1)}
                        onOpen={onOpen}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function BusyOverlay({
  show,
  title,
  detail,
}: {
  show: boolean;
  title: string;
  detail?: string;
}) {
  if (!show) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-[2px]"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <span className="relative flex h-12 w-12 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-primary/25" />
          <Loader2 className="relative h-8 w-8 animate-spin text-primary" />
        </span>
        <p className="text-sm font-semibold text-gray-900">{title}</p>
        {detail ? <p className="max-w-xs text-xs text-gray-500">{detail}</p> : null}
      </div>
    </div>
  );
}

function ProgressBar({
  done,
  total,
  percent,
  compact = false,
}: {
  done: number;
  total: number;
  percent?: number;
  compact?: boolean;
}) {
  const pct = percent ?? (total ? Math.round((done / total) * 100) : 0);
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", compact ? "gap-0.5" : "flex-1")}>
      <div className={cn("overflow-hidden rounded-full bg-gray-100", compact ? "h-1" : "h-1.5")}>
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[11px] text-gray-500">
        {done}/{total} · {pct}%
      </p>
    </div>
  );
}

function StatusBadge({ status }: { status: ReleaseStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
        meta.pill,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

function releaseDateLabel(item: ReleaseListItem) {
  if (item.status === "released" || item.status === "archived") {
    if (item.released_at) return `Released ${formatDay(item.released_at) ?? formatDate(item.released_at)}`;
    return "Released";
  }
  if (item.target_date) return `Target ${formatDay(item.target_date)}`;
  return "No target";
}

function ReleaseCard({
  item,
  onOpen,
  onOpenEpic,
}: {
  item: ReleaseListItem;
  onOpen: () => void;
  onOpenEpic: (epicId: number) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      className="group flex aspect-square w-full max-w-[17rem] cursor-pointer flex-col border border-border-soft bg-canvas p-4 text-left transition hover:border-line hover:bg-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-mono text-[11px] font-semibold tracking-wide text-ink">{item.version}</p>
        <StatusBadge status={item.status} />
      </div>

      {item.epics[0] ? (
        <button
          type="button"
          className="mt-3 line-clamp-2 min-h-[2.5rem] text-left text-sm font-semibold leading-snug text-ink hover:text-brand"
          onClick={(event) => {
            event.stopPropagation();
            onOpenEpic(item.epics[0].id);
          }}
        >
          {item.epics[0].title}
        </button>
      ) : (
        <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-snug text-ink-dim">
          {stripFormatting(item.description) || "No epic linked"}
        </p>
      )}
      <p className="mt-0.5 text-[11px] text-ink-faint">
        {releaseDateLabel(item)}
        {item.epics.length > 1 ? ` · +${item.epics.length - 1} epic${item.epics.length === 2 ? "" : "s"}` : ""}
      </p>

      <div className="mt-4">
        <ProgressBar
          done={item.child_done_count}
          total={item.child_count}
          percent={item.progress_percent}
          compact
        />
      </div>

      <div className="mt-auto flex flex-col gap-2 border-t border-border-soft pt-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-dim">
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3 w-3" />
            {item.document_count} doc{item.document_count === 1 ? "" : "s"}
          </span>
          <span className="inline-flex items-center gap-1">
            <CheckSquare className="h-3 w-3" />
            {item.issue_count} issue{item.issue_count === 1 ? "" : "s"}
          </span>
        </div>
        {item.git_sha || item.git_tag ? (
          <span className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-ink-dim">
            <GitCommitHorizontal className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {item.git_tag || shortSha(item.git_sha!)}
              {item.git_tag && item.git_sha ? ` · ${shortSha(item.git_sha)}` : ""}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function ProjectReleasesPanel({
  projectId,
  canPublish,
  onOpenEpic,
  onOpenReportsFolder,
}: {
  projectId: number;
  canPublish: boolean;
  onOpenEpic: (epicId: number) => void;
  onOpenReportsFolder: (folderId: number) => void;
}) {
  const { releaseId: releaseIdParam } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const selectedId = releaseIdParam ? Number(releaseIdParam) : null;

  const [createOpen, setCreateOpen] = useState(false);
  const [version, setVersion] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [description, setDescription] = useState("");
  const [createEpicIds, setCreateEpicIds] = useState<number[]>([]);
  const [viewMode, setViewMode] = useState<ReleasesViewMode>(() => {
    const stored = window.localStorage.getItem(RELEASES_VIEW_KEY);
    return stored === "table" || stored === "cards" ? stored : "cards";
  });

  useEffect(() => {
    window.localStorage.setItem(RELEASES_VIEW_KEY, viewMode);
  }, [viewMode]);

  const releasesQuery = useQuery({
    queryKey: ["project-releases", projectId],
    queryFn: () => api.get<ReleaseListItem[]>(`/projects/${projectId}/releases`),
  });
  const detailQuery = useQuery({
    queryKey: ["project-release", projectId, selectedId],
    queryFn: () => api.get<ReleaseDetail>(`/projects/${projectId}/releases/${selectedId}`),
    enabled: selectedId != null && Number.isFinite(selectedId),
  });
  const epicsQuery = useQuery({
    queryKey: ["project-issues", projectId, "epics"],
    queryFn: () => api.get<Issue[]>(`/projects/${projectId}/issues?type=epic`),
  });

  const releases = releasesQuery.data ?? [];
  const epics = epicsQuery.data ?? [];
  const inProgressCount = releases.filter((item) => item.status === "in_progress").length;

  function refresh(id?: number) {
    void queryClient.invalidateQueries({ queryKey: ["project-releases", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-report-types", projectId] });
    if (id != null) {
      void queryClient.invalidateQueries({ queryKey: ["project-release", projectId, id] });
    } else if (selectedId != null) {
      void queryClient.invalidateQueries({ queryKey: ["project-release", projectId, selectedId] });
    }
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<ReleaseDetail>(`/projects/${projectId}/releases`, {
        version: version.trim(),
        target_date: targetDate || null,
        description: description.trim() || null,
        epic_ids: createEpicIds,
      }),
    onSuccess: (created) => {
      refresh(created.id);
      setCreateOpen(false);
      setVersion("");
      setTargetDate("");
      setDescription("");
      setCreateEpicIds([]);
      toast.success(`Release ${created.version} created`);
      navigate(`/projects/${projectId}/releases/${created.id}`);
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  function openList() {
    navigate(`/projects/${projectId}/releases`);
  }

  if (selectedId != null && Number.isFinite(selectedId)) {
    return (
      <ReleaseDetailView
        projectId={projectId}
        releaseId={selectedId}
        detail={detailQuery.data ?? null}
        loading={detailQuery.isLoading}
        epics={epics}
        canPublish={canPublish}
        onBack={openList}
        onOpenEpic={onOpenEpic}
        onOpenReportsFolder={onOpenReportsFolder}
        onChanged={() => refresh(selectedId)}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          {releases.length === 0
            ? "No releases yet"
            : `${releases.length} release${releases.length === 1 ? "" : "s"}${
                inProgressCount ? ` · ${inProgressCount} in progress` : ""
              }`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {releases.length > 0 ? (
            <div className="inline-flex rounded-md border border-gray-200 p-0.5" role="group" aria-label="Release views">
              {RELEASE_VIEWS.map((view) => {
                const Icon = view.icon;
                const active = viewMode === view.id;
                return (
                  <button
                    key={view.id}
                    type="button"
                    title={view.label}
                    aria-pressed={active}
                    onClick={() => setViewMode(view.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition",
                      active ? "bg-brand-soft text-brand" : "text-ink-dim hover:bg-panel hover:text-ink",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{view.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {canPublish ? (
            <Button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              New release
            </Button>
          ) : null}
        </div>
      </div>

      {releasesQuery.isLoading ? (
        <p className="py-10 text-center text-sm text-gray-400">Loading releases…</p>
      ) : releases.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-white px-6 py-16 text-center">
          <Rocket className="h-8 w-8 text-primary/70" />
          <p className="mt-3 text-sm font-semibold text-gray-900">No releases yet</p>
          <p className="mt-1 max-w-sm text-sm text-gray-500">
            Track a software version against the epics in Issues and the artifacts in Reports.
          </p>
          {canPublish ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-4 text-sm font-medium text-primary hover:underline"
            >
              Create the first release
            </button>
          ) : null}
        </div>
      ) : viewMode === "table" ? (
        <TableContainer className="rounded-xl border border-gray-200 bg-white">
          <Table>
            <TableHead>
              <TableHeaderRow>
                <TableHeaderCell>Version</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Epics</TableHeaderCell>
                <TableHeaderCell>Progress</TableHeaderCell>
                <TableHeaderCell>Docs</TableHeaderCell>
                <TableHeaderCell>Issues</TableHeaderCell>
                <TableHeaderCell>Git</TableHeaderCell>
                <TableHeaderCell>Date</TableHeaderCell>
              </TableHeaderRow>
            </TableHead>
            <TableBody>
              {releases.map((item) => (
                <TableRow
                  key={item.id}
                  className="cursor-pointer"
                  onClick={() => navigate(`/projects/${projectId}/releases/${item.id}`)}
                >
                  <TableCell>
                    <span className="font-semibold text-gray-900">{item.version}</span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={item.status} />
                  </TableCell>
                  <TableCell>
                    {item.epics.length === 0 ? (
                      <span className="text-gray-400">—</span>
                    ) : (
                      <div className="flex max-w-[18rem] flex-col gap-0.5">
                        {item.epics.slice(0, 2).map((epic) => (
                          <button
                            key={epic.id}
                            type="button"
                            className="truncate text-left text-sm font-medium text-primary hover:underline"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenEpic(epic.id);
                            }}
                          >
                            {epic.title}
                          </button>
                        ))}
                        {item.epics.length > 2 ? (
                          <span className="text-[11px] text-gray-400">+{item.epics.length - 2} more</span>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="min-w-[8rem]">
                    <ProgressBar
                      done={item.child_done_count}
                      total={item.child_count}
                      percent={item.progress_percent}
                      compact
                    />
                  </TableCell>
                  <TableCell muted>{item.document_count}</TableCell>
                  <TableCell muted>{item.issue_count}</TableCell>
                  <TableCell mono>
                    {item.git_sha || item.git_tag ? (
                      <span className="inline-flex items-center gap-1 text-ink-dim">
                        <GitCommitHorizontal className="h-3 w-3" />
                        {item.git_tag || shortSha(item.git_sha!)}
                        {item.git_tag && item.git_sha ? ` · ${shortSha(item.git_sha)}` : ""}
                      </span>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </TableCell>
                  <TableCell muted>{releaseDateLabel(item)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <div className="grid justify-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(16.5rem,16.5rem))]">
          {releases.map((item) => (
            <ReleaseCard
              key={item.id}
              item={item}
              onOpen={() => navigate(`/projects/${projectId}/releases/${item.id}`)}
              onOpenEpic={onOpenEpic}
            />
          ))}
        </div>
      )}

      <Backdrop isOpen={createOpen} onOpenChange={setCreateOpen}>
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 max-h-[min(90vh,720px)] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none"
            role="dialog"
            aria-modal="true"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-gray-900">New release</h2>
                <p className="mt-0.5 text-xs text-gray-500">Version is freeform and unique to this project.</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!version.trim()) {
                  toast.error("Version is required");
                  return;
                }
                createMutation.mutate();
              }}
            >
              <FormField label="Version">
                <Input
                  value={version}
                  onChange={setVersion}
                  placeholder="v8"
                  maxLength={50}
                  autoFocus
                />
              </FormField>
              <FormField label="Target date">
                <Input type="date" value={targetDate} onChange={setTargetDate} />
              </FormField>
              <FormField label="Description">
                <FormattedTextarea compact emoji={false}
                  value={description}
                  onChange={setDescription}
                  rows={3}
                  placeholder="Short summary of what this release covers"
                />
              </FormField>
              {epics.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-gray-700">Link epics</p>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-gray-200 p-2">
                    {epics.map((epic) => {
                      const checked = createEpicIds.includes(epic.id);
                      return (
                        <label
                          key={epic.id}
                          className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50"
                        >
                          <NativeInput
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCreateEpicIds((current) =>
                                checked
                                  ? current.filter((id) => id !== epic.id)
                                  : [...current, epic.id],
                              )
                            }
                          />
                          <span className="font-mono text-[11px] text-gray-400">{epic.key}</span>
                          <span className="truncate">{epic.title}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Creating…" : "Create release"}
                </Button>
              </div>
            </form>
          </div>
        </Modal>
      </Backdrop>
    </div>
  );
}

function ReleaseDetailView({
  projectId,
  releaseId,
  detail,
  loading,
  epics,
  canPublish,
  onBack,
  onOpenEpic,
  onOpenReportsFolder,
  onChanged,
}: {
  projectId: number;
  releaseId: number;
  detail: ReleaseDetail | null;
  loading: boolean;
  epics: Issue[];
  canPublish: boolean;
  onBack: () => void;
  onOpenEpic: (epicId: number) => void;
  onOpenReportsFolder: (folderId: number) => void;
  onChanged: () => void;
}) {
  const [version, setVersion] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [epicToAdd, setEpicToAdd] = useState("");
  const [notesBaseline, setNotesBaseline] = useState("");
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderMode, setFolderMode] = useState<"link" | "create">("link");
  const [selectedFolderId, setSelectedFolderId] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderParentId, setNewFolderParentId] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadNotes, setUploadNotes] = useState("");
  const [uploadPeriod, setUploadPeriod] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!detail) return;
    setVersion(detail.version);
    setTargetDate(detail.target_date ?? "");
    setDescription(detail.description ?? "");
    setNotes(detail.release_notes ?? "");
    setNotesBaseline(detail.release_notes ?? "");
  }, [detail]);

  const linkedIds = useMemo(() => new Set((detail?.epics ?? []).map((item) => item.id)), [detail]);
  const availableEpics = epics.filter((epic) => !linkedIds.has(epic.id));
  const filteredHierarchy = useMemo(
    () => filterHierarchy(detail ? hierarchyFromDetail(detail) : [], statusFilter),
    [detail, statusFilter],
  );
  const dirty =
    Boolean(detail) &&
    (version.trim() !== (detail?.version ?? "") ||
      (targetDate || "") !== (detail?.target_date ?? "") ||
      (description.trim() || "") !== (detail?.description ?? "") ||
      notes !== (detail?.release_notes ?? ""));

  const saveMutation = useMutation({
    mutationFn: () =>
      api.patch<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}`, {
        version: version.trim(),
        target_date: targetDate || null,
        clear_target_date: !targetDate,
        description: description.trim() || null,
        release_notes: notes,
      }),
    onSuccess: () => {
      onChanged();
      toast.success("Release saved");
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const statusMutation = useMutation({
    mutationFn: (status: ReleaseStatus) =>
      api.patch<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}`, { status }),
    onSuccess: (row) => {
      onChanged();
      toast.success(`Status → ${STATUS_META[row.status].label}`);
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      if (notes !== notesBaseline) {
        await api.patch(`/projects/${projectId}/releases/${releaseId}`, {
          release_notes: notes,
        });
      }
      return api.post<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/publish`, {
        generate_notes_doc: true,
      });
    },
    onSuccess: (row) => {
      onChanged();
      const sha = row.git?.sha || row.git_sha;
      toast.success(
        sha
          ? `Published ${row.version} · last commit ${shortSha(sha)} attached`
          : `Published ${row.version}`,
      );
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      api.post<{ markdown: string; existing_notes: string | null }>(
        `/projects/${projectId}/releases/${releaseId}/notes/generate`,
      ),
    onSuccess: (draft) => {
      const existing = notes.trim();
      if (existing && existing !== draft.markdown.trim()) {
        const ok = window.confirm("Replace the current release notes with a draft from linked issues?");
        if (!ok) return;
      }
      setNotes(draft.markdown);
      toast.success("Drafted notes from linked issues");
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const linkMutation = useMutation({
    mutationFn: (epicId: number) =>
      api.post<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/epics`, {
        epic_id: epicId,
      }),
    onSuccess: () => {
      setEpicToAdd("");
      onChanged();
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const unlinkMutation = useMutation({
    mutationFn: (epicId: number) =>
      api.delete<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/epics/${epicId}`),
    onSuccess: () => onChanged(),
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const gitMutation = useMutation({
    mutationFn: (payload: { github_repository_id?: number; git_ref?: string }) =>
      api.patch<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}`, payload),
    onSuccess: () => onChanged(),
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const reportTypesQuery = useQuery({
    queryKey: ["project-report-types", projectId],
    queryFn: () => api.get<ReportType[]>(`/projects/${projectId}/report-types`),
  });

  const folderBindMutation = useMutation({
    mutationFn: (payload: { report_folder_id?: number; name?: string; parent_id?: number | null }) =>
      api.post<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/folder`, payload),
    onSuccess: () => {
      onChanged();
      setFolderModalOpen(false);
      toast.success("Reports folder linked");
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const folderUnbindMutation = useMutation({
    mutationFn: () => api.delete<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/folder`),
    onSuccess: () => {
      onChanged();
      toast.success("Reports folder unlinked");
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (files.length === 0) throw new Error("Choose one or more files to upload");
      let folderId = detail?.report_folder_id ?? null;
      if (!folderId) {
        if (!canPublish) {
          throw new Error("Link a Reports folder before uploading");
        }
        const created = await api.post<ReleaseDetail>(
          `/projects/${projectId}/releases/${releaseId}/folder`,
          { name: (newFolderName.trim() || detail?.version || "Release").trim() },
        );
        folderId = created.report_folder_id;
        if (!folderId) throw new Error("Could not create a Reports folder");
      }
      const folder = (reportTypesQuery.data ?? []).find((item) => item.id === folderId);
      const recurring = Boolean(folder?.frequency_interval && folder?.frequency_unit);
      if (recurring && !uploadPeriod.trim()) {
        throw new Error("Period folder is required for this report type");
      }
      for (const file of files) {
        const baseName = file.name.replace(/\.[^.]+$/, "") || file.name;
        const data = new FormData();
        data.append("file", file);
        data.append(
          "title",
          files.length === 1 && uploadTitle.trim() ? uploadTitle.trim() : baseName,
        );
        if (recurring) data.append("period_label", uploadPeriod.trim());
        if (uploadNotes.trim()) data.append("notes", uploadNotes.trim());
        await api.postForm(
          `/projects/${projectId}/report-types/${folderId}/documents`,
          data,
        );
      }
      return files.length;
    },
    onSuccess: (count) => {
      onChanged();
      setUploadOpen(false);
      setUploadFiles([]);
      setUploadTitle("");
      setUploadNotes("");
      setUploadPeriod("");
      toast.success(count === 1 ? "Document uploaded" : `${count} documents uploaded`);
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/projects/${projectId}/releases/${releaseId}`),
    onSuccess: () => {
      onChanged();
      toast.success("Release deleted");
      onBack();
    },
    onError: (error: Error) => toast.error(apiError(error)),
  });

  if (loading && !detail) {
    return <p className="py-10 text-center text-sm text-gray-400">Loading release…</p>;
  }
  if (!detail) {
    return (
      <div className="py-10 text-center">
        <p className="text-sm text-gray-500">Release not found.</p>
        <button type="button" onClick={onBack} className="mt-2 text-sm font-medium text-primary">
          Back to releases
        </button>
      </div>
    );
  }

  const canStart = detail.status === "planned";
  const canPublishNow = detail.status === "in_progress";
  const canReopen = detail.status === "released";
  const canArchive = detail.status === "released";
  const generating = generateMutation.isPending;
  const publishing = publishMutation.isPending;
  const uploading = uploadMutation.isPending;
  const busy = generating || publishing || uploading;
  const reportTypes = reportTypesQuery.data ?? [];
  const folderOptions = [...reportTypes].sort((a, b) =>
    folderPathLabel(reportTypes, a.id).localeCompare(folderPathLabel(reportTypes, b.id)),
  );
  const releaseRoot = reportTypes.find(
    (item) => !item.parent_id && item.name.trim().toLowerCase() === "release",
  );
  const linkedFolder = reportTypes.find((item) => item.id === detail.report_folder_id) ?? null;
  const uploadRecurring = Boolean(
    linkedFolder?.frequency_interval && linkedFolder?.frequency_unit,
  );
  const canUpload = canPublish;

  function openFolderModal(mode: "link" | "create") {
    if (!detail) return;
    setFolderMode(mode);
    setSelectedFolderId(detail.report_folder_id ? String(detail.report_folder_id) : "");
    setNewFolderName(detail.version);
    setNewFolderParentId(releaseRoot ? String(releaseRoot.id) : "");
    setFolderModalOpen(true);
  }

  function openUpload(files: File[] = []) {
    if (!canUpload) {
      toast.error("Ask the project lead to link a Reports folder first");
      return;
    }
    setUploadFiles(files);
    setUploadTitle(files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") : "");
    setUploadNotes("");
    setUploadPeriod("");
    if (!detail?.report_folder_id) setNewFolderName(detail?.version ?? "");
    setUploadOpen(true);
  }

  function takeDroppedFiles(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) return;
    openUpload(uploadRecurring ? files.slice(0, 1) : files);
  }

  return (
    <div className="relative space-y-6">
      <BusyOverlay
        show={busy}
        title={uploading ? "Uploading documents" : publishing ? "Publishing release" : "Generating notes"}
        detail={
          uploading
            ? "Saving files into the linked Reports folder."
            : publishing
              ? "Saving notes and attaching the last GitHub commit. Nothing is written to GitHub."
              : "Drafting markdown from the linked issue hierarchy."
        }
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            All releases
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-gray-900">{detail.version}</h2>
            <StatusBadge status={detail.status} />
            {detail.git_tag ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-800">
                <GitCommitHorizontal className="h-3 w-3" />
                {detail.git_tag}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canStart ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={statusMutation.isPending}
              onClick={() => statusMutation.mutate("in_progress")}
            >
              Start
            </Button>
          ) : null}
          {canReopen ? (
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              disabled={statusMutation.isPending}
              onClick={() => statusMutation.mutate("in_progress")}
            >
              Reopen
            </button>
          ) : null}
          {canArchive ? (
            <button
              type="button"
              className="text-sm text-gray-500 hover:text-gray-800"
              disabled={statusMutation.isPending}
              onClick={() => statusMutation.mutate("archived")}
            >
              Archive
            </button>
          ) : null}
          <Button
            type="button"
            disabled={!dirty || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        <FormField label="Version">
          <Input value={version} onChange={setVersion} maxLength={50} />
        </FormField>
        <FormField label="Target date">
          <Input type="date" value={targetDate} onChange={setTargetDate} />
        </FormField>
        <FormField label="Description" className="sm:col-span-2">
          <FormattedTextarea compact emoji={false} value={description} onChange={setDescription} rows={3} />
        </FormField>
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Linked epics</h3>
          {availableEpics.length > 0 ? (
            <div className="flex items-center gap-2">
              <Select value={epicToAdd} onChange={(event) => setEpicToAdd(event.target.value)}>
                <option value="">Add an epic…</option>
                {availableEpics.map((epic) => (
                  <option key={epic.id} value={epic.id}>
                    {epic.key} · {epic.title}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                size="sm"
                disabled={!epicToAdd || linkMutation.isPending}
                onClick={() => linkMutation.mutate(Number(epicToAdd))}
              >
                Add
              </Button>
            </div>
          ) : null}
        </div>
        {detail.epics.length === 0 ? (
          <p className="text-sm text-gray-400">No epics linked yet.</p>
        ) : (
          <div className="space-y-3">
            {detail.epics.map((epic) => (
              <div key={epic.id} className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2">
                <Zap className="h-4 w-4 shrink-0 text-primary" />
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onOpenEpic(epic.id)}
                >
                  <p className="truncate text-sm font-medium text-primary hover:underline">{epic.title}</p>
                  <p className="font-mono text-[11px] text-gray-400">{epic.key}</p>
                </button>
                <div className="hidden w-48 sm:block">
                  <ProgressBar
                    done={epic.child_done_count}
                    total={epic.child_count}
                    percent={epic.progress_percent}
                  />
                </div>
                <button
                  type="button"
                  className="rounded-md p-1.5 text-gray-300 hover:bg-rose-50 hover:text-rose-600"
                  onClick={() => unlinkMutation.mutate(epic.id)}
                  aria-label={`Unlink ${epic.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Issue hierarchy</h3>
            <p className="text-xs text-gray-400">Epic → story → task/bug, matching Issues</p>
          </div>
          <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
            {["backlog", "todo", "in_progress", "blocked", "in_review", "done"].map((status) => (
              <option key={status} value={status}>
                {formatLabel(status)}
              </option>
            ))}
          </Select>
        </div>
        {filteredHierarchy.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-400">
            {hierarchyFromDetail(detail).length === 0
              ? "Link an epic to show its exact hierarchy here."
              : "No issues match this status."}
          </p>
        ) : (
          <ReleaseHierarchyTree nodes={filteredHierarchy} onOpen={onOpenEpic} />
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Git commit</h3>
            <p className="text-xs text-gray-400">
              {detail.git?.tagged
                ? "Last commit is locked on this release. Nothing was written to GitHub."
                : "The last commit on the selected branch is recorded here when you publish. Nothing is written to GitHub."}
            </p>
          </div>
        </div>
        {(detail.git?.repositories ?? []).length > 0 ? (
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <FormField label="Repository">
              <Select
                value={String(detail.git?.repository_id ?? "")}
                disabled={Boolean(detail.git?.tagged) || gitMutation.isPending}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (!Number.isFinite(value)) return;
                  gitMutation.mutate({ github_repository_id: value });
                }}
              >
                {(detail.git?.repositories ?? []).map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.full_name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Branch">
              <Select
                value={detail.git?.ref ?? ""}
                disabled={Boolean(detail.git?.tagged) || gitMutation.isPending || (detail.git?.branches ?? []).length === 0}
                onChange={(event) => {
                  const value = event.target.value;
                  if (!value) return;
                  gitMutation.mutate({ git_ref: value });
                }}
              >
                {(detail.git?.branches ?? []).length === 0 && detail.git?.ref ? (
                  <option value={detail.git.ref}>{detail.git.ref}</option>
                ) : null}
                {(detail.git?.branches ?? []).map((branch) => (
                  <option key={branch.name} value={branch.name}>
                    {branch.name}
                    {branch.is_default ? " (default)" : ""}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        ) : null}
        {detail.git?.sha ? (
          <div className="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-3">
            <GitCommitHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-900">{detail.git.title || "Commit"}</p>
              <p className="mt-0.5 text-xs text-gray-500">
                <span className="font-mono">{shortSha(detail.git.sha)}</span>
                {detail.git.author_name ? ` · ${detail.git.author_name}` : ""}
                {detail.git.repository_full_name ? ` · ${detail.git.repository_full_name}` : ""}
                {detail.git.ref ? ` · ${detail.git.ref}` : ""}
              </p>
              {detail.git.tag ? (
                <p className="mt-1 font-mono text-xs font-medium text-violet-800">
                  {detail.git.tagged ? "Attached to" : "Will attach to"} {detail.git.tag}
                </p>
              ) : null}
              {detail.git.message && !detail.git.tagged ? (
                <p className="mt-1 text-xs text-gray-500">{detail.git.message}</p>
              ) : null}
            </div>
            {detail.git.tag_url || detail.git.html_url ? (
              <a
                href={detail.git.tag_url || detail.git.html_url || "#"}
                target="_blank"
                rel="noreferrer"
                className="rounded-md p-1 text-gray-400 hover:bg-white hover:text-primary"
                aria-label="Open on GitHub"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-gray-400">{detail.git?.message || "No git commit attached yet."}</p>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Release notes</h3>
          <div className="flex flex-wrap items-center gap-2">
            {canPublish ? (
              <>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline disabled:opacity-50"
                  disabled={busy}
                  onClick={() => generateMutation.mutate()}
                >
                  {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {generating ? "Generating…" : "Generate from linked issues"}
                </button>
                <Button
                  type="button"
                  disabled={!canPublishNow || busy}
                  onClick={() => publishMutation.mutate()}
                >
                  {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {publishing ? "Publishing…" : "Publish release"}
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {!canPublish ? (
          <p className="mb-2 text-xs text-gray-400">Only the project lead or an admin can publish.</p>
        ) : null}
        {detail.status === "planned" ? (
          <p className="mb-2 text-xs text-amber-700">Start the release before publishing.</p>
        ) : null}
        <FormattedTextarea
          value={notes}
          onChange={setNotes}
          rows={10}
          placeholder="Write release notes"
          dialect="markdown"
          emoji={false}
          disabled={!canPublish}
        />
      </section>

      <section
        className={cn(
          "rounded-xl border bg-white p-4",
          dragOver ? "border-primary border-dashed bg-primary/5" : "border-gray-200",
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={takeDroppedFiles}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">Linked documents</h3>
            {detail.report_folder_id && detail.report_folder_name ? (
              <p className="mt-0.5 text-xs text-gray-400">
                {folderPathLabel(reportTypes, detail.report_folder_id) || detail.report_folder_name}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={uploading || !canUpload}
              onClick={() => openUpload()}
            >
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Upload
            </Button>
            {detail.report_folder_id ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                onClick={() => onOpenReportsFolder(detail.report_folder_id!)}
              >
                <FolderOpen className="h-4 w-4" />
                Open in Reports
              </button>
            ) : null}
            {canPublish ? (
              <>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                  onClick={() => openFolderModal("link")}
                >
                  {detail.report_folder_id ? "Change folder" : "Link folder"}
                </button>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                  onClick={() => openFolderModal("create")}
                >
                  <FolderPlus className="h-4 w-4" />
                  Create folder
                </button>
                {detail.report_folder_id ? (
                  <button
                    type="button"
                    className="text-sm text-gray-500 hover:underline"
                    disabled={folderUnbindMutation.isPending}
                    onClick={() => folderUnbindMutation.mutate()}
                  >
                    Unlink
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        {detail.documents.length === 0 ? (
          <button
            type="button"
            className="flex w-full flex-col items-center justify-center rounded-lg border border-dashed border-gray-200 px-4 py-8 text-center hover:border-primary/40 hover:bg-gray-50"
            onClick={() => openUpload()}
          >
            <Upload className="mb-2 h-5 w-5 text-gray-300" />
            <p className="text-sm text-gray-500">
              {detail.report_folder_id
                ? "No documents yet. Upload files or drop them here."
                : "Upload files to create a Reports folder and attach them to this release."}
            </p>
          </button>
        ) : (
          <ul className="space-y-2">
            {detail.documents.map((doc) => (
              <li key={doc.id} className="flex items-center gap-2 text-sm text-gray-700">
                <FileText className="h-4 w-4 text-primary/70" />
                <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                <span className="text-xs text-gray-400">{formatDate(doc.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Backdrop isOpen={folderModalOpen} onOpenChange={setFolderModalOpen}>
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none"
            role="dialog"
            aria-modal="true"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-gray-900">
                  {folderMode === "create" ? "Create Reports folder" : "Link Reports folder"}
                </h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  {folderMode === "create"
                    ? "Creates a folder in Reports and attaches its documents to this release."
                    : "Documents in the selected folder will show on this release."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFolderModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {folderMode === "link" ? (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const id = Number(selectedFolderId);
                  if (!Number.isFinite(id) || id <= 0) {
                    toast.error("Select a Reports folder");
                    return;
                  }
                  folderBindMutation.mutate({ report_folder_id: id });
                }}
              >
                <FormField label="Folder">
                  <Select
                    value={selectedFolderId}
                    onChange={(event) => setSelectedFolderId(event.target.value)}
                  >
                    <option value="">Select a folder</option>
                    {folderOptions.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folderPathLabel(reportTypes, folder.id)}
                        {folder.documents?.length
                          ? ` (${folder.documents.length} doc${folder.documents.length === 1 ? "" : "s"})`
                          : ""}
                      </option>
                    ))}
                  </Select>
                </FormField>
                {folderOptions.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No Reports folders yet. Create one instead.
                  </p>
                ) : null}
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => setFolderMode("create")}>
                    Create new
                  </Button>
                  <Button type="submit" disabled={folderBindMutation.isPending || !selectedFolderId}>
                    {folderBindMutation.isPending ? "Linking…" : "Link folder"}
                  </Button>
                </div>
              </form>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = newFolderName.trim();
                  if (!name) {
                    toast.error("Folder name is required");
                    return;
                  }
                  const parent = Number(newFolderParentId);
                  folderBindMutation.mutate({
                    name,
                    parent_id: Number.isFinite(parent) && parent > 0 ? parent : null,
                  });
                }}
              >
                <FormField label="Folder name">
                  <Input value={newFolderName} onChange={setNewFolderName} placeholder={detail.version} />
                </FormField>
                <FormField label="Inside">
                  <Select
                    value={newFolderParentId}
                    onChange={(event) => setNewFolderParentId(event.target.value)}
                  >
                    <option value="">Release (created if needed)</option>
                    {folderOptions.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folderPathLabel(reportTypes, folder.id)}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => setFolderMode("link")}>
                    Link existing
                  </Button>
                  <Button type="submit" disabled={folderBindMutation.isPending || !newFolderName.trim()}>
                    {folderBindMutation.isPending ? "Creating…" : "Create and link"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </Modal>
      </Backdrop>

      <Backdrop isOpen={uploadOpen} onOpenChange={setUploadOpen}>
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none"
            role="dialog"
            aria-modal="true"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-gray-900">Upload documents</h2>
                <p className="mt-0.5 text-xs text-gray-500">
                  {detail.report_folder_id
                    ? `Files are saved in ${folderPathLabel(reportTypes, detail.report_folder_id) || "the linked Reports folder"}.`
                    : `A Reports folder named ${newFolderName.trim() || detail.version} will be created and linked.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (uploadFiles.length === 0) {
                  toast.error("Choose one or more files");
                  return;
                }
                if (uploadRecurring && !uploadPeriod.trim()) {
                  toast.error("Period folder is required");
                  return;
                }
                uploadMutation.mutate(uploadFiles);
              }}
            >
              {!detail.report_folder_id ? (
                <FormField label="Folder name">
                  <Input value={newFolderName} onChange={setNewFolderName} placeholder={detail.version} />
                </FormField>
              ) : null}
              {uploadRecurring ? (
                <FormField label="Period folder">
                  <Input
                    value={uploadPeriod}
                    onChange={setUploadPeriod}
                    placeholder="e.g. Jul–Sep 2026"
                  />
                </FormField>
              ) : null}
              <FormField label={uploadFiles.length <= 1 ? "Document name" : "Document name (optional)"}>
                <Input
                  value={uploadTitle}
                  onChange={setUploadTitle}
                  placeholder={uploadFiles[0]?.name.replace(/\.[^.]+$/, "") || "Uses the filename"}
                />
              </FormField>
              <FormField label="Notes">
                <Textarea
                  value={uploadNotes}
                  onChange={setUploadNotes}
                  rows={2}
                  placeholder="Optional"
                />
              </FormField>
              <input
                ref={uploadInputRef}
                type="file"
                multiple={!uploadRecurring}
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length === 0) return;
                  const next = uploadRecurring ? files.slice(0, 1) : files;
                  setUploadFiles(next);
                  if (next.length === 1 && !uploadTitle.trim()) {
                    setUploadTitle(next[0].name.replace(/\.[^.]+$/, ""));
                  }
                }}
              />
              <button
                type="button"
                className="flex w-full flex-col items-center rounded-lg border border-dashed border-gray-300 px-3 py-5 text-center hover:border-primary/50 hover:bg-gray-50"
                onClick={() => uploadInputRef.current?.click()}
              >
                <Upload className="mb-1.5 h-4 w-4 text-gray-400" />
                <p className="text-sm font-medium text-gray-700">
                  {uploadFiles.length === 0
                    ? "Choose files"
                    : `${uploadFiles.length} file${uploadFiles.length === 1 ? "" : "s"} selected`}
                </p>
                <p className="mt-0.5 text-xs text-gray-400">
                  {uploadRecurring ? "One file for this period" : "Multiple files allowed"}
                </p>
              </button>
              {uploadFiles.length > 0 ? (
                <ul className="max-h-28 space-y-1 overflow-y-auto text-xs text-gray-600">
                  {uploadFiles.map((file) => (
                    <li key={`${file.name}-${file.size}`} className="truncate">
                      {file.name}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setUploadOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={uploading || uploadFiles.length === 0}>
                  {uploading ? "Uploading…" : "Upload"}
                </Button>
              </div>
            </form>
          </div>
        </Modal>
      </Backdrop>

      <div className="flex items-center justify-between border-t border-gray-100 pt-4">
        <p className="inline-flex items-center gap-1.5 text-xs text-gray-400">
          <Calendar className="h-3.5 w-3.5" />
          Created {formatDate(detail.created_at)}
        </p>
        <button
          type="button"
          className="text-sm text-rose-600 hover:underline"
          disabled={deleteMutation.isPending}
          onClick={() => {
            if (window.confirm(`Delete release ${detail.version}?`)) deleteMutation.mutate();
          }}
        >
          Delete release
        </button>
      </div>
    </div>
  );
}
