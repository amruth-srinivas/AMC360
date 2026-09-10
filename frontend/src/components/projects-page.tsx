import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useForm, useFieldArray, Controller, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Briefcase,
  Building2,
  ChevronDown,
  FileText,
  FolderKanban,
  Github,
  Hash,
  LayoutGrid,
  LayoutList,
  Mail,
  MapPin,
  Phone,
  Plus,
  Rows3,
  Search,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "react-aria-components";

import { Button } from "./ui/button";
import { FormField, IconInput } from "./ui/form-field";
import { Select, Textarea } from "./ui/input";
import { Backdrop } from "./tailgrids/core/overlay";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./tailgrids/core/dialog";
import { api } from "../lib/api";
import {
  buildProjectFormData,
  formatTeamLeadNames,
  githubDisplayLabel,
  isProjectLead,
  projectSchema,
  type ProjectFormValues,
} from "../lib/project-form";
import { cn } from "../lib/utils";
import { useAuth } from "../store/use-auth";

const STATUS_COLORS = {
  active: "var(--color-active)",
  atRisk: "var(--color-warning)",
  overdue: "var(--color-danger)",
  completed: "var(--color-completed)",
} as const;

type ProjectStatus = "active" | "on_hold" | "completed" | "cancelled";

type ContactPerson = {
  name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
};

type ProjectUserSummary = {
  id: number;
  name: string;
  email: string;
  designation: string | null;
  role: string;
  has_avatar?: boolean;
};

type ProjectDocument = {
  id: number;
  category: string;
  filename: string;
};

type Project = {
  id: number;
  project_no: string;
  name: string;
  client_name: string;
  customer_name: string | null;
  details: string | null;
  contact_persons: ContactPerson[];
  status: ProjectStatus;
  team_lead_id: number | null;
  team_lead?: ProjectUserSummary | null;
  team_lead_ids?: number[];
  team_leads?: ProjectUserSummary[];
  is_managed_project?: boolean;
  member_ids: number[];
  members?: ProjectUserSummary[];
  documents?: ProjectDocument[];
  github_url?: string | null;
  github_repository_id?: number | null;
  github_repository_full_name?: string | null;
};

type StatusFilter = "all" | ProjectStatus;
type SortKey = "name" | "client" | "lead" | "status";
type ViewMode = "table" | "cards" | "compact";

const STATUS_META: Record<
  ProjectStatus,
  { label: string; color: string; filterLabel: string }
> = {
  active: { label: "Active", color: STATUS_COLORS.active, filterLabel: "Active" },
  on_hold: { label: "At risk", color: STATUS_COLORS.atRisk, filterLabel: "At risk" },
  completed: { label: "Completed", color: STATUS_COLORS.completed, filterLabel: "Completed" },
  cancelled: { label: "Overdue", color: STATUS_COLORS.overdue, filterLabel: "Overdue" },
};

const STATUS_PILL: Record<ProjectStatus, { wrap: string; dot: string }> = {
  active: { wrap: "bg-active-bg text-active", dot: "bg-active" },
  completed: { wrap: "bg-completed-bg text-completed", dot: "bg-completed" },
  on_hold: { wrap: "bg-warning-light text-warning-dark", dot: "bg-warning" },
  cancelled: { wrap: "bg-danger-light text-danger-dark", dot: "bg-danger" },
};

const PRIMARY_STATUS_FILTERS: StatusFilter[] = ["all", "active", "completed"];

const LIST_GRID =
  "grid grid-cols-1 items-start gap-x-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1.15fr)_minmax(0,0.95fr)_5.75rem_7.5rem_2rem]";

const SORT_COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "name", label: "Project" },
  { key: "client", label: "Client" },
  { key: "lead", label: "Lead" },
];

const VIEWS: Array<{ id: ViewMode; label: string; icon: typeof LayoutList }> = [
  { id: "table", label: "Table", icon: LayoutList },
  { id: "cards", label: "Cards", icon: LayoutGrid },
  { id: "compact", label: "Compact", icon: Rows3 },
];

function StatusPill({ status }: { status: ProjectStatus }) {
  const pill = STATUS_PILL[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
        pill.wrap,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", pill.dot)} />
      {STATUS_META[status].label}
    </span>
  );
}

function FilterRailItem({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={cn(
        "flex w-full items-start justify-between gap-2 border-l-[2.5px] px-2.5 py-1.5 text-left text-[13px] leading-snug transition",
        active
          ? "border-brand bg-brand-soft font-bold text-brand"
          : "border-transparent font-medium text-ink-dim hover:bg-panel hover:text-ink",
      )}
    >
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{label}</span>
      <span
        className={cn(
          "shrink-0 text-[11px] tabular-nums",
          active ? "font-bold text-brand" : "text-ink-faint",
        )}
      >
        {count}
      </span>
    </button>
  );
}

function SortHeader({
  label,
  column,
  sortKey,
  onSort,
}: {
  label: string;
  column: SortKey;
  sortKey: SortKey;
  onSort: (column: SortKey) => void;
}) {
  const active = sortKey === column;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className="group inline-flex items-center gap-1 text-left"
    >
      <span>{label}</span>
      <ChevronDown
        className={cn(
          "h-3 w-3 shrink-0 transition-opacity",
          active ? "text-brand opacity-100" : "text-ink-faint opacity-0 group-hover:opacity-100",
        )}
        aria-hidden
      />
    </button>
  );
}

function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<Project[]>("/projects"),
  });
}

function projectMeta(project: Project) {
  return {
    members: project.member_ids?.length ?? 0,
    contacts: project.contact_persons?.filter((person) => person.name?.trim()).length ?? 0,
    docs: project.documents?.length ?? 0,
  };
}

function ProjectRow({
  project,
  index,
  canDelete,
  onDelete,
}: {
  project: Project;
  index: number;
  canDelete?: boolean;
  onDelete?: (project: Project) => void;
}) {
  const meta = projectMeta(project);
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03 }}
      className="group relative border-b border-border-soft last:border-b-0"
    >
      <Link
        to={`/projects/${project.id}`}
        className={cn(LIST_GRID, "px-6 py-3.5 transition hover:bg-panel")}
      >
        <div className="min-w-0">
          <p className="font-mono text-[10px] leading-none tracking-wide text-ink-faint">{project.project_no}</p>
          <p className="mt-1 truncate text-[13.5px] font-bold text-ink">{project.name}</p>
          {project.github_url ? (
            <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-dim">
              <Github className="h-3 w-3 shrink-0" />
              {githubDisplayLabel(project.github_url)}
            </p>
          ) : project.details?.trim() ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-ink-dim">{project.details}</p>
          ) : null}
        </div>
        <div className="hidden min-w-0 lg:block">
          <p className="break-words text-sm leading-snug text-ink [overflow-wrap:anywhere]">{project.client_name}</p>
          {project.customer_name ? (
            <p className="mt-0.5 truncate text-xs text-ink-dim">{project.customer_name}</p>
          ) : null}
        </div>
        <p className="hidden min-w-0 truncate text-sm text-ink lg:block">
          {formatTeamLeadNames(project)}
        </p>
        <p className="hidden text-sm tabular-nums text-ink-dim lg:block">{meta.members}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 lg:mt-0">
          <StatusPill status={project.status} />
          {project.is_managed_project ? (
            <span className="rounded-full bg-panel px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-dim">
              Managed
            </span>
          ) : null}
        </div>
        <span className="hidden lg:block" aria-hidden />
      </Link>
      {canDelete ? (
        <button
          type="button"
          title="Delete project"
          className="absolute right-4 top-3.5 rounded-md p-1 text-ink-faint opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onDelete?.(project);
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </motion.div>
  );
}

function CompactRow({
  project,
  canDelete,
  onDelete,
}: {
  project: Project;
  canDelete?: boolean;
  onDelete?: (project: Project) => void;
}) {
  return (
    <div className="group relative border-b border-border-soft last:border-b-0">
      <Link
        to={`/projects/${project.id}`}
        className="flex items-center gap-4 px-6 py-2 transition hover:bg-panel"
      >
        <span className="w-28 shrink-0 truncate font-mono text-[10px] text-ink-faint">{project.project_no}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{project.name}</span>
        {project.github_url ? (
          <Github className="hidden h-3.5 w-3.5 shrink-0 text-ink-dim sm:block" aria-label="GitHub linked" />
        ) : null}
        <span className="hidden min-w-0 max-w-[16rem] truncate text-sm text-ink-dim md:block">{project.client_name}</span>
        <StatusPill status={project.status} />
        <span className="w-7 shrink-0" aria-hidden />
      </Link>
      {canDelete ? (
        <button
          type="button"
          title="Delete project"
          className="absolute right-4 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-faint opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onDelete?.(project);
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function ProjectCard({
  project,
  index,
  canDelete,
  onDelete,
}: {
  project: Project;
  index: number;
  canDelete?: boolean;
  onDelete?: (project: Project) => void;
}) {
  const meta = projectMeta(project);
  return (
    <motion.article
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.03 }}
      className="group relative flex h-full flex-col border border-border-soft bg-canvas p-4 transition hover:border-line hover:bg-panel"
    >
      <Link to={`/projects/${project.id}`} className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <p className="font-mono text-[10px] tracking-wide text-ink-faint">{project.project_no}</p>
          <StatusPill status={project.status} />
        </div>
        <h3 className="mt-2 text-[15px] font-bold leading-snug text-ink">{project.name}</h3>
        {project.github_url ? (
          <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink-dim">
            <Github className="h-3 w-3 shrink-0" />
            {githubDisplayLabel(project.github_url)}
          </p>
        ) : null}
        <p className="mt-1 break-words text-sm text-ink-dim [overflow-wrap:anywhere]">{project.client_name}</p>
        {project.customer_name ? (
          <p className="mt-0.5 truncate text-xs text-ink-faint">{project.customer_name}</p>
        ) : null}
        {project.details?.trim() ? (
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-dim">{project.details}</p>
        ) : null}
        <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 border-t border-border-soft pt-3 text-xs text-ink-dim">
          <span className="inline-flex items-center gap-1">
            <User className="h-3 w-3" />
            {formatTeamLeadNames(project)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="h-3 w-3" />
            {meta.members} {meta.members === 1 ? "member" : "members"}
          </span>
          <span className="inline-flex items-center gap-1">
            <Phone className="h-3 w-3" />
            {meta.contacts} {meta.contacts === 1 ? "contact" : "contacts"}
          </span>
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3 w-3" />
            {meta.docs} {meta.docs === 1 ? "doc" : "docs"}
          </span>
        </div>
      </Link>
      {canDelete ? (
        <button
          type="button"
          title="Delete project"
          className="absolute bottom-3 right-3 rounded-md p-1 text-ink-faint opacity-0 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100"
          onClick={() => onDelete?.(project)}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </motion.article>
  );
}

function canDeleteProject(
  project: Project,
  user: { id: number; role: string } | null | undefined,
) {
  if (!user) return false;
  if (user.role === "admin") return true;
  return user.role === "team_lead" && isProjectLead(project, user.id);
}

export function ProjectsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const projects = useProjects();
  const canCreateProject = user?.role === "admin" || user?.role === "team_lead";
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const stored = window.localStorage.getItem("chronos.projects.view");
    return stored === "cards" || stored === "compact" || stored === "table" ? stored : "table";
  });

  const directory = useQuery({
    queryKey: ["users-directory"],
    queryFn: () =>
      api.get<
        Array<{ id: number; name: string; role: string; email: string; designation: string | null }>
      >("/users/directory"),
    enabled: canCreateProject && createOpen,
  });

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      project_no: "",
      name: "",
      client_name: "",
      customer_name: "",
      details: "",
      company_address: "",
      status: "active",
      team_lead_id: user?.id,
      team_lead_ids: user?.id ? [user.id] : [],
      member_ids: [],
      contact_persons: [{ name: "", designation: "", email: "", phone: "" }],
      github_url: "",
    },
  });

  const contacts = useFieldArray({
    control: form.control,
    name: "contact_persons",
  });

  const watchedMemberIds = form.watch("member_ids") ?? [];
  const watchedLeadIds = form.watch("team_lead_ids") ?? [];
  const leadCandidates = (directory.data ?? []).filter(
    (item) => item.role === "team_lead" || item.role === "admin",
  );
  const memberCandidates = (directory.data ?? []).filter(
    (item) => item.role === "team_member" || item.role === "team_lead" || item.role === "admin",
  );

  const allProjects = projects.data ?? [];

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: allProjects.length,
      active: 0,
      on_hold: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const project of allProjects) {
      counts[project.status] += 1;
    }
    return counts;
  }, [allProjects]);

  const extraStatusFilters = (["on_hold", "cancelled"] as ProjectStatus[]).filter(
    (status) => statusCounts[status] > 0,
  );

  const clientCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const project of allProjects) {
      const name = project.client_name?.trim();
      if (!name) continue;
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [allProjects]);

  const filteredProjects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let list = allProjects;
    if (statusFilter !== "all") {
      list = list.filter((project) => project.status === statusFilter);
    }
    if (clientFilter !== "all") {
      list = list.filter((project) => project.client_name === clientFilter);
    }
    if (needle) {
      list = list.filter((project) => {
        const haystack = [
          project.project_no,
          project.name,
          project.client_name,
          project.customer_name,
          project.details,
          formatTeamLeadNames(project),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(needle);
      });
    }
    return [...list].sort((a, b) => {
      if (sortKey === "client") return a.client_name.localeCompare(b.client_name);
      if (sortKey === "lead") {
        return formatTeamLeadNames(a).localeCompare(formatTeamLeadNames(b));
      }
      if (sortKey === "status") return a.status.localeCompare(b.status);
      return a.name.localeCompare(b.name);
    });
  }, [allProjects, statusFilter, clientFilter, query, sortKey]);

  const hasActiveFilters = statusFilter !== "all" || clientFilter !== "all" || query.trim().length > 0;

  useEffect(() => {
    window.localStorage.setItem("chronos.projects.view", viewMode);
  }, [viewMode]);

  function clearFilters() {
    setStatusFilter("all");
    setClientFilter("all");
    setQuery("");
  }

  function openCreate() {
    form.reset({
      project_no: "",
      name: "",
      client_name: "",
      customer_name: "",
      details: "",
      company_address: "",
      status: "active",
      team_lead_id: user?.id,
      team_lead_ids: user?.id ? [user.id] : [],
      member_ids: [],
      contact_persons: [{ name: "", designation: "", email: "", phone: "" }],
      github_url: "",
    });
    setCreateOpen(true);
  }

  function closeCreate() {
    setCreateOpen(false);
    form.reset();
    if (searchParams.get("create") === "1") {
      const next = new URLSearchParams(searchParams);
      next.delete("create");
      setSearchParams(next, { replace: true });
    }
  }

  useEffect(() => {
    if (!canCreateProject) return;
    if (searchParams.get("create") === "1" && !createOpen) {
      openCreate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCreateProject, searchParams]);

  const createMutation = useMutation({
    mutationFn: async (values: ProjectFormValues) => {
      const leadIds = [...(values.team_lead_ids ?? [])];
      if (user?.id && (user.role === "team_lead" || leadIds.length === 0) && !leadIds.includes(user.id)) {
        leadIds.unshift(user.id);
      }
      const data = buildProjectFormData({
        ...values,
        team_lead_ids: leadIds,
        team_lead_id: leadIds[0],
      });
      return api.postForm<Project>("/projects", data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project created");
      closeCreate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project deleted");
      setDeleteTarget(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function onSubmit(values: ProjectFormValues) {
    createMutation.mutate({
      ...values,
      contact_persons: values.contact_persons.filter((person) => person.name?.trim()),
    });
  }

  function onInvalid(errors: FieldErrors<ProjectFormValues>) {
    function firstMessage(err: FieldErrors<ProjectFormValues>): string | undefined {
      for (const value of Object.values(err)) {
        if (!value) continue;
        if (typeof value === "object" && "message" in value && value.message) {
          return String(value.message);
        }
        if (typeof value === "object") {
          const nested = firstMessage(value as FieldErrors<ProjectFormValues>);
          if (nested) return nested;
        }
      }
      return undefined;
    }
    toast.error(firstMessage(errors) ?? "Please complete the required fields before saving.");
  }

  function statusLabel(status: StatusFilter) {
    return status === "all" ? "All" : STATUS_META[status].filterLabel;
  }

  return (
    <>
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-1 bg-canvas">
      <aside className="hidden w-[15.5rem] shrink-0 overflow-y-auto border-r border-line bg-panel md:block">
        <nav aria-label="Filter projects" className="space-y-6 px-3 py-5">
          <div>
            <p className="px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              Status
            </p>
            <div className="mt-2 space-y-0.5">
              {[...PRIMARY_STATUS_FILTERS, ...extraStatusFilters].map((status) => (
                <FilterRailItem
                  key={status}
                  label={statusLabel(status)}
                  count={statusCounts[status]}
                  active={statusFilter === status}
                  onClick={() => setStatusFilter(status)}
                />
              ))}
            </div>
          </div>

          {clientCounts.length > 0 ? (
            <div>
              <p className="px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                Client
              </p>
              <div className="mt-2 space-y-0.5">
                {clientCounts.map(([client, count]) => (
                  <FilterRailItem
                    key={client}
                    label={client}
                    count={count}
                    active={clientFilter === client}
                    onClick={() => setClientFilter((current) => (current === client ? "all" : client))}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="px-1 text-xs font-medium text-brand hover:text-brand/80"
            >
              Clear filters
            </button>
          ) : null}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col bg-canvas">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-6">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">Projects</h1>
            <p className="mt-0.5 text-xs text-ink-dim">
              {projects.isLoading
                ? "Loading directory…"
                : `${filteredProjects.length} of ${allProjects.length} shown`}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label className="relative min-w-[12rem] flex-1 lg:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search projects"
                className="h-9 w-full rounded-md border border-line bg-canvas pl-8 pr-3 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-brand"
              />
            </label>
            <div className="inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Project views">
              {VIEWS.map((view) => {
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
            {canCreateProject ? (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white transition hover:bg-brand/90"
              >
                <Plus className="h-4 w-4" />
                Add project
              </button>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <div className="border-b border-border-soft bg-panel px-3 py-2 md:hidden">
            <nav aria-label="Filter projects" className="flex gap-2 overflow-x-auto">
              {[...PRIMARY_STATUS_FILTERS, ...extraStatusFilters].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                    statusFilter === status ? "bg-brand-soft text-brand" : "bg-canvas text-ink-dim",
                  )}
                >
                  {statusLabel(status)}
                </button>
              ))}
            </nav>
          </div>

          {projects.isLoading ? (
            <div>
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="h-12 animate-pulse border-b border-border-soft bg-panel last:border-b-0" />
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="m-6 flex flex-col items-center justify-center border border-dashed border-line bg-panel px-6 py-16 text-center">
              <FolderKanban className="h-8 w-8 text-ink-faint" />
              <p className="mt-3 text-sm font-medium text-ink">No projects match your filters</p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-3 text-sm font-medium text-brand hover:text-brand/80"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : viewMode === "cards" ? (
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {filteredProjects.map((project, index) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  index={index}
                  canDelete={canDeleteProject(project, user)}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          ) : viewMode === "compact" ? (
            <div>
              {filteredProjects.map((project) => (
                <CompactRow
                  key={project.id}
                  project={project}
                  canDelete={canDeleteProject(project, user)}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          ) : (
            <>
              <div
                className={cn(
                  LIST_GRID,
                  "sticky top-0 z-10 hidden border-b border-border-soft bg-panel px-6 py-2 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-ink-faint lg:grid",
                )}
              >
                {SORT_COLUMNS.map((column) => (
                  <SortHeader
                    key={column.key}
                    label={column.label}
                    column={column.key}
                    sortKey={sortKey}
                    onSort={setSortKey}
                  />
                ))}
                <span>Team</span>
                <SortHeader label="Status" column="status" sortKey={sortKey} onSort={setSortKey} />
                <span className="sr-only">Actions</span>
              </div>
              {filteredProjects.map((project, index) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  index={index}
                  canDelete={canDeleteProject(project, user)}
                  onDelete={setDeleteTarget}
                />
              ))}
            </>
          )}
        </div>
      </div>
    </div>

      {createOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close panel"
            className="absolute inset-0 bg-gray-900/40 backdrop-blur-[1px]"
            onClick={closeCreate}
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="relative flex h-full w-full max-w-none flex-col bg-white shadow-2xl sm:w-1/2"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between gap-4 border-b border-primary/10 bg-primary-light px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary shadow-sm">
                  <FolderKanban className="h-4 w-4 text-white" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-gray-900">Add project</h2>
                  <p className="text-xs text-gray-600">
                    {user?.role === "team_lead"
                      ? "You’ll be a team lead and can add others."
                      : "Create a client support project and assign the team."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeCreate}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-white/70"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="flex min-h-0 flex-1 flex-col" onSubmit={form.handleSubmit(onSubmit, onInvalid)}>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Project no" error={form.formState.errors.project_no?.message} icon={Hash}>
                    <Controller
                      control={form.control}
                      name="project_no"
                      render={({ field }) => <IconInput placeholder="e.g. ISP2022503" {...field} />}
                    />
                  </FormField>
                  <FormField label="Status" error={form.formState.errors.status?.message}>
                    <Select {...form.register("status")}>
                      <option value="active">Active</option>
                      <option value="on_hold">At risk</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Overdue</option>
                    </Select>
                  </FormField>
                </div>
                <FormField label="Project name" error={form.formState.errors.name?.message} icon={FolderKanban}>
                  <Controller
                    control={form.control}
                    name="name"
                    render={({ field }) => <IconInput placeholder="Project name" {...field} />}
                  />
                </FormField>
                <FormField label="Client company" error={form.formState.errors.client_name?.message} icon={Building2}>
                  <Controller
                    control={form.control}
                    name="client_name"
                    render={({ field }) => <IconInput placeholder="Client company" {...field} />}
                  />
                </FormField>
                <FormField label="Customer name" error={form.formState.errors.customer_name?.message} icon={User}>
                  <Controller
                    control={form.control}
                    name="customer_name"
                    render={({ field }) => <IconInput placeholder="Primary customer contact" {...field} />}
                  />
                </FormField>
                <FormField label="Company address" error={form.formState.errors.company_address?.message} icon={MapPin}>
                  <Controller
                    control={form.control}
                    name="company_address"
                    render={({ field }) => <IconInput placeholder="Address" {...field} />}
                  />
                </FormField>
                <FormField label="Details" error={form.formState.errors.details?.message}>
                  <Textarea rows={3} {...form.register("details")} placeholder="Project overview" />
                </FormField>
                <FormField label="GitHub" error={form.formState.errors.github_url?.message} icon={Github}>
                  <Controller
                    control={form.control}
                    name="github_url"
                    render={({ field }) => (
                      <IconInput placeholder="https://github.com/org/repo or org/repo" {...field} />
                    )}
                  />
                </FormField>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Team leads</p>
                    <span className="text-[11px] text-gray-400">
                      {watchedLeadIds.length ? `${watchedLeadIds.length} selected` : "Optional"}
                    </span>
                  </div>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-gray-200 p-2">
                    {directory.isLoading ? (
                      <p className="px-1 py-2 text-xs text-gray-400">Loading people…</p>
                    ) : leadCandidates.length === 0 ? (
                      <p className="px-1 py-2 text-xs text-gray-400">No team leads available.</p>
                    ) : (
                      leadCandidates.map((item) => {
                        const checked = watchedLeadIds.includes(item.id);
                        const locked = user?.role === "team_lead" && item.id === user.id;
                        return (
                          <label
                            key={item.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50"
                          >
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                              checked={checked || locked}
                              disabled={locked}
                              onChange={(event) => {
                                const next = event.target.checked
                                  ? [...watchedLeadIds, item.id]
                                  : watchedLeadIds.filter((id) => id !== item.id);
                                form.setValue("team_lead_ids", next, { shouldDirty: true });
                                form.setValue("team_lead_id", next[0], { shouldDirty: true });
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate font-medium text-gray-800">
                              {item.name}
                            </span>
                            {item.id === user?.id ? (
                              <span className="text-[11px] text-gray-400">you</span>
                            ) : (
                              <span className="text-[11px] text-gray-400">{item.role.replace(/_/g, " ")}</span>
                            )}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Team members</p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-gray-200 p-2">
                    {directory.isLoading ? (
                      <p className="px-1 py-2 text-xs text-gray-400">Loading people…</p>
                    ) : memberCandidates.length === 0 ? (
                      <p className="px-1 py-2 text-xs text-gray-400">No users available to assign.</p>
                    ) : (
                      memberCandidates
                        .filter((item) => item.id !== user?.id)
                        .map((item) => {
                          const checked = watchedMemberIds.includes(item.id);
                          return (
                            <label
                              key={item.id}
                              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-gray-50"
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                checked={checked}
                                onChange={(event) => {
                                  const next = event.target.checked
                                    ? [...watchedMemberIds, item.id]
                                    : watchedMemberIds.filter((id) => id !== item.id);
                                  form.setValue("member_ids", next, { shouldDirty: true });
                                }}
                              />
                              <span className="min-w-0 flex-1 truncate font-medium text-gray-800">
                                {item.name}
                              </span>
                              <span className="text-[11px] text-gray-400">{item.role.replace(/_/g, " ")}</span>
                            </label>
                          );
                        })
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Contact persons
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => contacts.append({ name: "", designation: "", email: "", phone: "" })}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>
                  {form.formState.errors.contact_persons?.message ||
                  form.formState.errors.contact_persons?.root?.message ? (
                    <p className="text-xs text-danger">
                      {String(
                        form.formState.errors.contact_persons?.message ||
                          form.formState.errors.contact_persons?.root?.message,
                      )}
                    </p>
                  ) : null}
                  <div className="space-y-3">
                    {contacts.fields.map((field, index) => (
                      <div key={field.id} className="grid gap-2 rounded-lg border border-gray-100 p-3 sm:grid-cols-2">
                        <FormField label="Name" icon={User}>
                          <Controller
                            control={form.control}
                            name={`contact_persons.${index}.name`}
                            render={({ field: f }) => <IconInput placeholder="Name" {...f} />}
                          />
                        </FormField>
                        <FormField label="Designation" icon={Briefcase}>
                          <Controller
                            control={form.control}
                            name={`contact_persons.${index}.designation`}
                            render={({ field: f }) => <IconInput placeholder="Role" {...f} />}
                          />
                        </FormField>
                        <FormField label="Email" icon={Mail}>
                          <Controller
                            control={form.control}
                            name={`contact_persons.${index}.email`}
                            render={({ field: f }) => <IconInput type="email" placeholder="Email" {...f} />}
                          />
                        </FormField>
                        <FormField label="Phone" icon={Phone}>
                          <Controller
                            control={form.control}
                            name={`contact_persons.${index}.phone`}
                            render={({ field: f }) => <IconInput placeholder="Phone" {...f} />}
                          />
                        </FormField>
                        {contacts.fields.length > 1 ? (
                          <button
                            type="button"
                            className="text-left text-xs text-danger sm:col-span-2"
                            onClick={() => contacts.remove(index)}
                          >
                            Remove contact
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
                <Button type="button" size="sm" variant="ghost" onClick={closeCreate}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Creating…" : "Create project"}
                </Button>
              </div>
            </form>
          </motion.aside>
        </div>
      ) : null}

      <Backdrop isOpen={Boolean(deleteTarget)} onOpenChange={(open) => (!open ? setDeleteTarget(null) : null)}>
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-6 shadow-xl outline-none max-sm:max-w-[calc(100%-2rem)]"
            role="alertdialog"
            aria-modal="true"
          >
            <DialogHeader>
              <DialogTitle>Delete project</DialogTitle>
              <DialogDescription>
                Delete <strong>{deleteTarget?.name}</strong>? This removes all tickets, reports, documents, and
                issues linked to this project. This cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteMutation.isPending}
                onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              >
                {deleteMutation.isPending ? "Deleting…" : "Delete"}
              </Button>
            </DialogFooter>
          </div>
        </Modal>
      </Backdrop>
    </>
  );
}
