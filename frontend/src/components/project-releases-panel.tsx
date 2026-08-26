import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  FileText,
  FolderOpen,
  Plus,
  Rocket,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "react-aria-components";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { FormattedTextarea } from "./formatted-textarea";
import { Backdrop } from "./tailgrids/core/overlay";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { FormField } from "./ui/form-field";
import { Input, Select, Textarea } from "./ui/input";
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
  type: string;
  status: string;
  labels: string[];
  epic_id: number;
  epic_title: string;
  epic_key: string;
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
  epics: ReleaseEpicSummary[];
};

export type ReleaseDetail = ReleaseListItem & {
  release_notes: string | null;
  status_history: Array<{ from: string; to: string; at: string; by: number; note?: string | null }>;
  issues: ReleaseIssueRollup[];
  documents: ReleaseDocument[];
};

const STATUS_META: Record<
  ReleaseStatus,
  { badge: "success" | "warning" | "neutral"; border: string; label: string }
> = {
  planned: { badge: "neutral", border: "border-l-gray-300", label: "Planned" },
  in_progress: { badge: "warning", border: "border-l-warning", label: "In progress" },
  released: { badge: "success", border: "border-l-success", label: "Released" },
  archived: { badge: "neutral", border: "border-l-gray-400", label: "Archived" },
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

function ProgressBar({ done, total, percent }: { done: number; total: number; percent?: number }) {
  const pct = percent ?? (total ? Math.round((done / total) * 100) : 0);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[11px] text-gray-500">
        {done}/{total} done · {pct}%
      </p>
    </div>
  );
}

function StatusBadge({ status }: { status: ReleaseStatus }) {
  const meta = STATUS_META[status];
  return (
    <Badge variant={meta.badge} format>
      {meta.label}
    </Badge>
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
        <Button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" />
          New release
        </Button>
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
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="mt-4 text-sm font-medium text-primary hover:underline"
          >
            Create the first release
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {releases.map((item) => {
            const meta = STATUS_META[item.status];
            const dateLabel =
              item.status === "released" || item.status === "archived"
                ? item.released_at
                  ? `Released ${formatDay(item.released_at) ?? formatDate(item.released_at)}`
                  : null
                : item.target_date
                  ? `Target ${formatDay(item.target_date)}`
                  : "No target date";
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/projects/${projectId}/releases/${item.id}`)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    navigate(`/projects/${projectId}/releases/${item.id}`);
                  }
                }}
                className={cn(
                  "w-full cursor-pointer rounded-xl border border-gray-200 bg-white px-4 py-4 text-left shadow-sm transition hover:border-primary/30 hover:shadow-md",
                  "border-l-4",
                  meta.border,
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h3 className="truncate text-lg font-semibold tracking-tight text-gray-900">
                      {item.version}
                    </h3>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="shrink-0 text-xs text-gray-500">{dateLabel}</p>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                  {item.epics.length === 0 ? (
                    <span className="text-sm text-gray-400">No epics linked</span>
                  ) : (
                    item.epics.map((epic) => (
                      <button
                        key={epic.id}
                        type="button"
                        className="cursor-pointer text-sm font-medium text-primary hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenEpic(epic.id);
                        }}
                      >
                        {epic.title}
                      </button>
                    ))
                  )}
                </div>

                <div className="mt-3">
                  <ProgressBar
                    done={item.child_done_count}
                    total={item.child_count}
                    percent={item.progress_percent}
                  />
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600">
                    {item.document_count} doc{item.document_count === 1 ? "" : "s"}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600">
                    {item.issue_count} issue{item.issue_count === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            );
          })}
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
                <Textarea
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
                          <input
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
  const filteredIssues = (detail?.issues ?? []).filter(
    (issue) => statusFilter === "all" || issue.status === statusFilter,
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
    mutationFn: () =>
      api.post<ReleaseDetail>(`/projects/${projectId}/releases/${releaseId}/publish`, {
        generate_notes_doc: true,
      }),
    onSuccess: (row) => {
      onChanged();
      toast.success(`Published ${row.version}`);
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
  const canPublishNow = detail.status === "in_progress" && detail.status !== "released";
  const canReopen = detail.status === "released";
  const canArchive = detail.status === "released";

  return (
    <div className="space-y-6">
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
          <Textarea value={description} onChange={setDescription} rows={3} />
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

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Issues</h3>
          <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
            {["backlog", "todo", "in_progress", "blocked", "in_review", "done"].map((status) => (
              <option key={status} value={status}>
                {formatLabel(status)}
              </option>
            ))}
          </Select>
        </div>
        {filteredIssues.length === 0 ? (
          <p className="text-sm text-gray-400">No issues in this rollup.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredIssues.map((issue) => (
              <button
                key={issue.id}
                type="button"
                className="flex w-full items-center gap-3 py-2 text-left hover:bg-gray-50"
                onClick={() => onOpenEpic(issue.id)}
              >
                <span className="w-16 shrink-0 font-mono text-[11px] text-gray-400">{issue.key}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-gray-800">{issue.title}</span>
                <Badge variant="neutral" format>
                  {issue.type}
                </Badge>
                <Badge
                  variant={issue.status === "done" ? "success" : issue.status === "blocked" ? "danger" : "neutral"}
                  format
                >
                  {issue.status}
                </Badge>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Release notes</h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              disabled={generateMutation.isPending}
              onClick={() => generateMutation.mutate()}
            >
              {generateMutation.isPending ? "Generating…" : "Generate from linked issues"}
            </button>
            <Button
              type="button"
              disabled={!canPublishNow || !canPublish || publishMutation.isPending}
              onClick={() => {
                const persistNotes = async () => {
                  if (notes !== notesBaseline) {
                    await api.patch(`/projects/${projectId}/releases/${releaseId}`, {
                      release_notes: notes,
                    });
                  }
                  publishMutation.mutate();
                };
                void persistNotes();
              }}
            >
              {publishMutation.isPending ? "Publishing…" : "Publish release"}
            </Button>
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
          placeholder="Markdown release notes"
        />
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900">Linked documents</h3>
          {detail.report_folder_id ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              onClick={() => onOpenReportsFolder(detail.report_folder_id!)}
            >
              <FolderOpen className="h-4 w-4" />
              Open in Reports
            </button>
          ) : (
            <p className="text-xs text-gray-400">No matching Reports folder yet — one is created on publish.</p>
          )}
        </div>
        {detail.documents.length === 0 ? (
          <p className="text-sm text-gray-400">No documents in the matching Reports folder.</p>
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
