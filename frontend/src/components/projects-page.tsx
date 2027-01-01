import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card as PrimeCard } from "primereact/card";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Dropdown } from "primereact/dropdown";
import { SelectButton } from "primereact/selectbutton";
import { Skeleton } from "primereact/skeleton";
import { TabMenu } from "primereact/tabmenu";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { api } from "../lib/api";
import { buildProjectFormData, formatTeamLeadNames, githubDisplayLabel, isProjectLead, projectLeads, projectSchema, type ProjectFormValues } from "../lib/project-form";
import { PROJECT_STATUS, projectStatus, type ProjectStatus } from "../lib/project-status";
import { stripFormatting } from "../lib/rich-text";
import { cn } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { ProjectFormFields, reportInvalid, type DirectoryUser } from "./project-form";
import { UserAvatar } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button, IconButton } from "./ui/button";
import { EmptyState, PageHeader } from "./ui/card";
import { ConfirmDialog, Drawer } from "./ui/dialog";
import { SearchInput } from "./ui/input";
import { toast } from "./ui/toast";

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
type ViewMode = "table" | "cards" | "compact";
type ProjectRow = Project & { lead: string; team: number };

const VIEWS: Array<{ value: ViewMode; label: string; icon: string }> = [
  { value: "table", label: "Table", icon: "pi pi-table" },
  { value: "compact", label: "Compact", icon: "pi pi-bars" },
  { value: "cards", label: "Cards", icon: "pi pi-th-large" },
];

function StatusBadge({ status }: { status: ProjectStatus }) {
  const meta = projectStatus(status);
  return <Badge variant={meta.tone}>{meta.label}</Badge>;
}

function Lead({ project }: { project: ProjectRow }) {
  const first = projectLeads(project)[0];
  if (!first) return <span className="text-gray-400">Unassigned</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <UserAvatar name={first.name} userId={first.id} hasAvatar={first.has_avatar} />
      <span className="truncate">{project.lead}</span>
    </span>
  );
}

function ProjectCard({ project, onDelete }: { project: ProjectRow; onDelete?: () => void }) {
  const contacts = project.contact_persons?.filter((person) => person.name?.trim()).length ?? 0;
  const docs = project.documents?.length ?? 0;
  const summary = stripFormatting(project.details).trim();
  return (
    <PrimeCard className="ui-card ui-card-hover min-w-0" pt={{ content: { className: "ui-card-content h-full" } }}>
      <Link to={`/projects/${project.id}`} className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11.5px] text-gray-500">{project.project_no}</span>
          <StatusBadge status={project.status} />
        </div>
        <h3 className="mt-2.5 text-[14.5px] font-semibold leading-snug text-gray-900">{project.name}</h3>
        <p className="mt-0.5 text-[13px] text-gray-600">
          {project.client_name}
          {project.customer_name ? <span className="text-gray-400"> · {project.customer_name}</span> : null}
        </p>
        {summary ? <p className="mt-2 line-clamp-2 text-xs leading-5 text-gray-500">{summary}</p> : null}
        {project.github_url ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
            <i className="pi pi-github text-xs" />
            <span className="truncate">{githubDisplayLabel(project.github_url)}</span>
          </p>
        ) : null}
        <div className="mt-auto flex gap-4 pt-4 text-xs text-gray-500">
          <span><i className="pi pi-users mr-1.5 text-[11px]" />{project.team} {project.team === 1 ? "member" : "members"}</span>
          <span><i className="pi pi-phone mr-1.5 text-[11px]" />{contacts} {contacts === 1 ? "contact" : "contacts"}</span>
          <span><i className="pi pi-file mr-1.5 text-[11px]" />{docs} {docs === 1 ? "doc" : "docs"}</span>
        </div>
      </Link>
      <div className="flex h-11 items-center justify-between gap-2 border-t border-gray-200 px-4 text-[13px] text-gray-700">
        <Lead project={project} />
        {onDelete ? <IconButton icon="pi pi-trash" label={`Delete ${project.name}`} onClick={onDelete} /> : null}
      </div>
    </PrimeCard>
  );
}

function canDeleteProject(project: Project, user: { id: number; role: string } | null | undefined) {
  if (!user) return false;
  if (user.role === "admin") return true;
  return user.role === "team_lead" && isProjectLead(project, user.id);
}

function blankForm(userId?: number): ProjectFormValues {
  return {
    project_no: "",
    name: "",
    client_name: "",
    customer_name: "",
    details: "",
    company_address: "",
    status: "active",
    team_lead_id: userId,
    team_lead_ids: userId ? [userId] : [],
    member_ids: [],
    contact_persons: [{ name: "", designation: "", email: "", phone: "" }],
    github_url: "",
  };
}

export function ProjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api.get<Project[]>("/projects") });
  const canCreateProject = user?.role === "admin" || user?.role === "team_lead";
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [clientFilter, setClientFilter] = useState<string | null>(null);
  const [sortField, setSortField] = useState<string>("name");
  const [sortOrder, setSortOrder] = useState<1 | -1 | 0 | null | undefined>(1);
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const stored = window.localStorage.getItem("chronos.projects.view");
    return stored === "cards" || stored === "compact" || stored === "table" ? stored : "table";
  });

  const directory = useQuery({
    queryKey: ["users-directory"],
    queryFn: () => api.get<DirectoryUser[]>("/users/directory"),
    enabled: canCreateProject && createOpen,
  });

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: blankForm(user?.id),
  });

  const people = directory.data ?? [];
  const leadCandidates = people.filter((item) => item.role === "team_lead" || item.role === "admin");
  const memberCandidates = people.filter(
    (item) => item.id !== user?.id && (item.role === "team_member" || item.role === "team_lead" || item.role === "admin" || item.role === "intern"),
  );

  const rows = useMemo<ProjectRow[]>(
    () => (projects.data ?? []).map((project) => ({ ...project, lead: formatTeamLeadNames(project), team: project.member_ids?.length ?? 0 })),
    [projects.data],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = { all: rows.length, active: 0, on_hold: 0, completed: 0, cancelled: 0 };
    for (const project of rows) counts[project.status] += 1;
    return counts;
  }, [rows]);

  const statusFilters: StatusFilter[] = [
    "all",
    "active",
    ...(["on_hold", "cancelled"] as ProjectStatus[]).filter((status) => statusCounts[status] > 0),
    "completed",
  ];

  const clientOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const project of rows) {
      const name = project.client_name?.trim();
      if (name) map.set(name, (map.get(name) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, count, label: value }));
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((project) => {
      if (statusFilter !== "all" && project.status !== statusFilter) return false;
      if (clientFilter && project.client_name?.trim() !== clientFilter) return false;
      if (!needle) return true;
      return [project.project_no, project.name, project.client_name, project.customer_name, project.details, project.lead]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [rows, statusFilter, clientFilter, query]);

  const sortedCards = useMemo(() => {
    const key = sortField as keyof ProjectRow;
    return [...filtered].sort((a, b) => {
      const x = a[key] as string | number;
      const y = b[key] as string | number;
      const result = typeof x === "number" ? x - (y as number) : String(x).localeCompare(String(y));
      return result * (sortOrder || 1);
    });
  }, [filtered, sortField, sortOrder]);

  const hasActiveFilters = statusFilter !== "all" || Boolean(clientFilter) || query.trim().length > 0;

  useEffect(() => {
    window.localStorage.setItem("chronos.projects.view", viewMode);
  }, [viewMode]);

  function clearFilters() {
    setStatusFilter("all");
    setClientFilter(null);
    setQuery("");
  }

  function openCreate() {
    form.reset(blankForm(user?.id));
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

  const compact = viewMode === "compact";
  const showActions = rows.some((project) => canDeleteProject(project, user));
  const empty = (
    <div className="flex flex-col items-center pb-6">
      <EmptyState icon="pi pi-briefcase" text={hasActiveFilters ? "No projects match your filters." : "No projects yet."} />
      {hasActiveFilters ? (
        <Button size="sm" variant="outline" onClick={clearFilters}>
          Clear filters
        </Button>
      ) : null}
    </div>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 p-3">
      <SearchInput value={query} onChange={setQuery} placeholder="Search projects" className="w-full sm:w-72" />
      <Dropdown
        value={clientFilter}
        options={clientOptions}
        onChange={(event) => setClientFilter(event.value ?? null)}
        placeholder="All clients"
        aria-label="Filter by client"
        showClear={Boolean(clientFilter)}
        filter={clientOptions.length > 8}
        filterPlaceholder="Search clients"
        resetFilterOnHide
        className="w-full sm:w-60"
        itemTemplate={(option: { label: string; count: number }) => (
          <span className="flex items-center justify-between gap-4">
            <span className="truncate">{option.label}</span>
            <span className="text-xs tabular-nums text-gray-400">{option.count}</span>
          </span>
        )}
      />
      {hasActiveFilters ? (
        <Button variant="ghost" icon="pi pi-filter-slash" onClick={clearFilters}>
          Clear
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-3">
        <span className="hidden text-xs tabular-nums text-gray-500 sm:inline">
          {filtered.length} of {rows.length}
        </span>
        <SelectButton
          className="ui-segmented"
          value={viewMode}
          options={VIEWS}
          allowEmpty={false}
          aria-label="Project view"
          onChange={(event) => event.value && setViewMode(event.value)}
          itemTemplate={(view: (typeof VIEWS)[number]) => (
            <span title={view.label} className="flex items-center gap-1.5">
              <i className={`${view.icon} text-xs`} aria-hidden />
              <span className="sr-only md:not-sr-only">{view.label}</span>
            </span>
          )}
        />
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Projects"
        description={projects.isLoading ? "Loading projects…" : `${statusCounts.active} active of ${rows.length} ${rows.length === 1 ? "project" : "projects"}`}
        actions={
          canCreateProject ? (
            <Button icon="pi pi-plus" onClick={openCreate}>
              New project
            </Button>
          ) : null
        }
      />

      <div className="mb-4 overflow-x-auto border-b border-gray-200">
        <TabMenu
          model={statusFilters.map((status) => ({
            label: status === "all" ? "All projects" : PROJECT_STATUS[status].label,
            template: (_item, options) => (
              <a className={options.className} onClick={options.onClick} role="tab" aria-selected={statusFilter === status}>
                <span className="whitespace-nowrap">{status === "all" ? "All projects" : PROJECT_STATUS[status].label}</span>
                <span className="ui-count">{statusCounts[status]}</span>
              </a>
            ),
          }))}
          activeIndex={Math.max(0, statusFilters.indexOf(statusFilter))}
          onTabChange={(event) => setStatusFilter(statusFilters[event.index])}
        />
      </div>

      <PrimeCard className="ui-card overflow-hidden" pt={{ content: { className: "ui-card-content" } }}>
        {toolbar}
        {viewMode === "cards" ? (
          projects.isLoading ? (
            <div className="p-4"><Skeleton height="160px" /></div>
          ) : filtered.length === 0 ? (
            empty
          ) : (
            <div className="grid grid-cols-1 gap-4 bg-[var(--ui-subtle)] p-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {sortedCards.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onDelete={canDeleteProject(project, user) ? () => setDeleteTarget(project) : undefined}
                />
              ))}
            </div>
          )
        ) : (
          <DataTable
            value={filtered}
            dataKey="id"
            loading={projects.isLoading}
            rowHover
            className={cn("ui-table-clickable", compact && "ui-table-compact")}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={(event) => {
              setSortField(event.sortField);
              setSortOrder(event.sortOrder);
            }}
            paginator={filtered.length > 20}
            rows={20}
            rowsPerPageOptions={[20, 50, 100]}
            onRowClick={(event) => navigate(`/projects/${(event.data as ProjectRow).id}`)}
            emptyMessage={projects.isLoading ? " " : empty}
            tableStyle={{ minWidth: 860 }}
          >
            <Column field="project_no" header="Project no." sortable style={{ width: 140 }} body={(p: ProjectRow) => <span className="whitespace-nowrap font-mono text-xs text-gray-500">{p.project_no}</span>} />
            <Column
              field="name"
              header="Project"
              sortable
              body={(p: ProjectRow) => (
                <div className="min-w-0 max-w-[420px]">
                  <div className="flex items-center gap-2">
                    <Link to={`/projects/${p.id}`} className="truncate font-medium text-gray-900 hover:text-[#1d4ed8]" onClick={(e) => e.stopPropagation()}>
                      {p.name}
                    </Link>
                    {p.github_url ? <i className="pi pi-github text-xs text-gray-400" title={githubDisplayLabel(p.github_url)} /> : null}
                    {p.is_managed_project && !compact ? <span className="ui-count">Managed</span> : null}
                  </div>
                  {!compact && p.details?.trim() ? <p className="mt-0.5 truncate text-xs text-gray-500">{stripFormatting(p.details)}</p> : null}
                </div>
              )}
            />
            <Column
              field="client_name"
              header="Client"
              sortable
              body={(p: ProjectRow) => (
                <div className="max-w-[260px]">
                  <p className="truncate">{p.client_name}</p>
                  {!compact && p.customer_name ? <p className="mt-0.5 truncate text-xs text-gray-500">{p.customer_name}</p> : null}
                </div>
              )}
            />
            <Column field="lead" header="Lead" sortable body={(p: ProjectRow) => <div className="max-w-[220px]">{compact ? <span className="block truncate">{p.lead}</span> : <Lead project={p} />}</div>} />
            <Column field="team" header="Team" sortable align="right" style={{ width: 90 }} bodyClassName="tabular-nums" />
            <Column field="status" header="Status" sortable style={{ width: 130 }} body={(p: ProjectRow) => <StatusBadge status={p.status} />} />
            {showActions ? (
              <Column
                header={<span className="sr-only">Actions</span>}
                style={{ width: 56 }}
                align="right"
                body={(p: ProjectRow) =>
                  canDeleteProject(p, user) ? (
                    <IconButton
                      icon="pi pi-trash"
                      label={`Delete ${p.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeleteTarget(p);
                      }}
                    />
                  ) : null
                }
              />
            ) : null}
          </DataTable>
        )}
      </PrimeCard>

      <Drawer
        open={createOpen}
        title="New project"
        description={user?.role === "team_lead" ? "You will be assigned as a team lead and can add others." : "Set up a client project and assign its team."}
        onHide={closeCreate}
        onSubmit={form.handleSubmit(onSubmit, reportInvalid)}
        footer={
          <>
            <Button variant="outline" onClick={closeCreate}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create project
            </Button>
          </>
        }
      >
        <ProjectFormFields
          form={form}
          leads={leadCandidates}
          members={memberCandidates}
          loadingPeople={directory.isLoading}
          lockedLeadId={user?.role === "team_lead" ? user.id : undefined}
          currentUserId={user?.id}
        />
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete project"
        confirmLabel="Delete project"
        pending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      >
        Delete <strong className="text-gray-900">{deleteTarget?.name}</strong>? All tickets, reports, documents and issues linked to this project will be
        permanently removed.
      </ConfirmDialog>
    </div>
  );
}
