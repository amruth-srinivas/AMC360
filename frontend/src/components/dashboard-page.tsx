import { useQuery } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../lib/api";
import { PROJECT_STATUS, projectStatus, type ProjectStatus } from "../lib/project-status";
import { cn, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import type { MaintenanceTicket } from "./ticket-detail-panel";
import { Badge, type BadgeVariant } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState, PageHeader, Section } from "./ui/card";
import { BarChart, CHART_COLORS, DoughnutChart, TrendChart, type Slice } from "./ui/charts";

type WorkKind = "issue" | "ticket";

type DashboardWorkItem = {
  kind: WorkKind;
  id: number;
  project_id: number;
  project_name: string;
  project_no: string;
  key: string;
  title: string;
  status: string;
  type: string;
  priority: string | null;
  due_date: string | null;
  due_bucket: "overdue" | "today" | "soon" | "later" | "none";
  assignee_name: string | null;
};

type DashboardEventItem = {
  id: number;
  project_id: number | null;
  project_name: string | null;
  title: string;
  type: string;
  status: string;
  start_at: string;
  color: string | null;
};

type DashboardApprovalItem = {
  id: number;
  entity_type: string;
  entity_id: number;
  status: string;
  created_at: string;
};

type DashboardProjectItem = {
  id: number;
  project_no: string;
  name: string;
  client_name: string;
  status: string;
  is_lead: boolean;
  missing_amc: boolean;
};

type DashboardReportItem = {
  id: number;
  project_id: number;
  project_name: string;
  period: string;
  status: string;
};

type DashboardPayload = {
  display_name: string;
  role: "admin" | "team_lead" | "team_member";
  is_lead: boolean;
  counts: {
    due_today: number;
    overdue: number;
    my_open_work: number;
    pending_approvals: number;
    upcoming_events: number;
    my_projects: number;
    unassigned: number;
    active_projects: number;
    completed_projects: number;
    amcs_missing_terms: number;
    reports_waiting: number;
  };
  my_work: DashboardWorkItem[];
  due_soon: DashboardWorkItem[];
  week_events: DashboardEventItem[];
  pending_approvals: DashboardApprovalItem[];
  my_projects: DashboardProjectItem[];
  unassigned: DashboardWorkItem[];
  reports: DashboardReportItem[];
  amc_alerts: DashboardProjectItem[];
};

const WORK_LIMIT = 8;
const SIDE_LIMIT = 5;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function workHref(item: DashboardWorkItem) {
  if (item.kind === "ticket") return `/tickets/${item.id}`;
  return `/projects/${item.project_id}?tab=issues&issue=${item.id}`;
}

function formatDue(value: string | null) {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(year, month - 1, day));
}

function workIcon(item: DashboardWorkItem) {
  if (item.kind === "ticket") return { icon: "pi pi-ticket", color: "text-[#b7791f]", label: "Ticket" };
  if (item.type === "bug") return { icon: "pi pi-exclamation-circle", color: "text-[#c8453b]", label: "Bug" };
  return { icon: "pi pi-check-square", color: "text-[#2563eb]", label: formatLabel(item.type) };
}

function DueCell({ item }: { item: DashboardWorkItem }) {
  if (item.due_bucket === "overdue") return <Badge variant="danger">Overdue · {formatDue(item.due_date)}</Badge>;
  if (item.due_bucket === "today") return <Badge variant="warning">Today</Badge>;
  return <span className="whitespace-nowrap text-gray-600">{formatDue(item.due_date) ?? "—"}</span>;
}

function priorityTone(priority: string | null): BadgeVariant {
  if (priority === "P0" || priority === "P1") return "danger";
  if (priority === "P2") return "warning";
  return "neutral";
}

function reportTone(status: string): BadgeVariant {
  if (status === "approved") return "success";
  if (status === "rejected") return "danger";
  if (status === "submitted") return "info";
  return "neutral";
}

function WorkRow({ item }: { item: DashboardWorkItem }) {
  const meta = workIcon(item);
  return (
    <Link to={workHref(item)} className="ui-row">
      <i className={cn(meta.icon, meta.color, "text-[13px]")} title={meta.label} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-gray-900">{item.title}</span>
        <span className="block truncate text-xs text-gray-500">
          <span className="font-mono text-[11px]">{item.key}</span> · {item.project_name}
        </span>
      </span>
      <span className="text-xs">
        <DueCell item={item} />
      </span>
    </Link>
  );
}

function Metric({ label, value, note, alert }: { label: string; value: number; note: string; alert?: boolean }) {
  return (
    <div className="ui-metric">
      <p className="ui-overline">{label}</p>
      <p className="ui-metric-value mt-1.5" style={alert && value > 0 ? { color: "#b42318" } : undefined}>
        {value}
      </p>
      <p className="mt-0.5 truncate text-xs text-gray-500">{note}</p>
    </div>
  );
}

function Rows({ empty, icon, text, children }: { empty: boolean; icon: string; text: string; children: ReactNode }) {
  return empty ? <EmptyState icon={icon} text={text} /> : <div>{children}</div>;
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}`;
}

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.get<DashboardPayload>("/dashboard"),
  });
  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<Array<{ id: number; status: string }>>("/projects"),
  });
  const ticketsQuery = useQuery({
    queryKey: ["tickets"],
    queryFn: () => api.get<MaintenanceTicket[]>("/tickets"),
  });

  const data = dashboard.data;
  const counts = data?.counts;
  const name = (data?.display_name || user?.name || "").trim().split(/\s+/)[0];
  const showLead = Boolean(data?.is_lead || data?.role === "admin");
  const showAdmin = data?.role === "admin";

  const myWork = (data?.my_work ?? []).slice(0, WORK_LIMIT);
  const events = (data?.week_events ?? []).slice(0, SIDE_LIMIT);
  const projects = (data?.my_projects ?? []).slice(0, SIDE_LIMIT);
  const approvals = (data?.pending_approvals ?? []).slice(0, SIDE_LIMIT);
  const unassigned = (data?.unassigned ?? []).slice(0, SIDE_LIMIT);
  const reports = (data?.reports ?? []).slice(0, SIDE_LIMIT);
  const amcAlerts = (data?.amc_alerts ?? []).slice(0, SIDE_LIMIT);
  const openWork = counts?.my_open_work ?? 0;

  const priorities = useMemo<Slice[]>(() => {
    const open = (ticketsQuery.data ?? []).filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed");
    const tones: Array<[MaintenanceTicket["priority"], string]> = [
      ["P1", CHART_COLORS.red],
      ["P2", CHART_COLORS.amber],
      ["P3", CHART_COLORS.sky],
    ];
    return tones.map(([priority, color]) => ({
      label: priority,
      color,
      value: open.filter((ticket) => ticket.priority === priority).length,
    }));
  }, [ticketsQuery.data]);

  const portfolio = useMemo<Slice[]>(() => {
    const all = projectsQuery.data ?? data?.my_projects ?? [];
    return (Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((status) => ({
      label: PROJECT_STATUS[status].label,
      color: PROJECT_STATUS[status].color,
      value: all.filter((project) => project.status === status).length,
    }));
  }, [projectsQuery.data, data]);

  const ticketTrend = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1));
    const index = new Map(months.map((m, i) => [monthKey(m), i]));
    const raised = months.map(() => 0);
    const resolved = months.map(() => 0);
    const bump = (target: number[], value: string | null) => {
      if (!value) return;
      const i = index.get(monthKey(new Date(value)));
      if (i !== undefined) target[i] += 1;
    };
    for (const ticket of ticketsQuery.data ?? []) {
      bump(raised, ticket.reported_on ?? ticket.created_at);
      bump(resolved, ticket.resolved_at ?? ticket.closed_at);
    }
    return {
      labels: months.map((m) => m.toLocaleDateString("en-IN", { month: "short" })),
      series: [
        { label: "Raised", data: raised, color: CHART_COLORS.blue },
        { label: "Resolved", data: resolved, color: CHART_COLORS.green },
      ],
    };
  }, [ticketsQuery.data]);

  const ticketStatus = useMemo<Slice[]>(() => {
    const all = ticketsQuery.data ?? [];
    const tones: Array<[MaintenanceTicket["status"], string]> = [
      ["open", CHART_COLORS.red],
      ["in_progress", CHART_COLORS.blue],
      ["in_review", CHART_COLORS.amber],
      ["resolved", CHART_COLORS.green],
      ["closed", CHART_COLORS.slate],
    ];
    return tones.map(([status, color]) => ({
      label: formatLabel(status),
      color,
      value: all.filter((ticket) => ticket.status === status).length,
    }));
  }, [ticketsQuery.data]);

  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

  const reportsSection = (
    <Section title={showLead ? "Reports awaiting action" : "Reports"} meta={counts?.reports_waiting ?? 0} flush action={<Link to="/reports" className="ui-link">View all</Link>}>
      <Rows empty={!reports.length} icon="pi pi-file" text="No reports need attention.">
        {reports.map((item) => (
          <Link key={item.id} to={`/projects/${item.project_id}?tab=reports`} className="ui-row">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-gray-900">{item.project_name}</span>
              <span className="block text-xs text-gray-500">{item.period}</span>
            </span>
            <Badge variant={reportTone(item.status)} format>{item.status}</Badge>
          </Link>
        ))}
      </Rows>
    </Section>
  );

  return (
    <div>
      <PageHeader
        title={name ? `${greeting()}, ${name}` : "Dashboard"}
        description={today}
        actions={
          <>
            <Button variant="outline" icon="pi pi-refresh" loading={dashboard.isRefetching} onClick={() => {
              void dashboard.refetch();
              void projectsQuery.refetch();
              void ticketsQuery.refetch();
            }}>
              Refresh
            </Button>
            <Button variant="outline" icon="pi pi-briefcase" onClick={() => navigate("/projects")}>
              All projects
            </Button>
          </>
        }
      />

      {dashboard.isError ? (
        <div className="mb-4">
          <Message severity="error" className="w-full" text="Unable to load your dashboard. Refresh and try again." />
        </div>
      ) : null}

      {dashboard.isLoading ? (
        <div className="space-y-4">
          <Skeleton height="96px" />
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton height="280px" className="lg:col-span-2" />
            <Skeleton height="280px" />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="ui-metrics">
            <Metric label="Open work" value={openWork} note="Issues and tickets assigned to you" />
            <Metric label="Overdue" value={counts?.overdue ?? 0} note="Past the due date" alert />
            <Metric label="Due today" value={counts?.due_today ?? 0} note="Scheduled for completion today" />
            {showLead ? (
              <Metric label="Pending approvals" value={counts?.pending_approvals ?? 0} note={`${counts?.unassigned ?? 0} unassigned items in your projects`} />
            ) : (
              <Metric label="Upcoming events" value={counts?.upcoming_events ?? 0} note="Scheduled over the next 7 days" />
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Section
              className="xl:col-span-2"
              title="My work"
              meta={openWork}
              flush
              action={openWork > WORK_LIMIT ? <Link to="/projects" className="ui-link">View all {openWork}</Link> : null}
            >
              <DataTable
                value={myWork}
                
                rowHover
                className="ui-table-clickable"
                onRowClick={(event) => navigate(workHref(event.data as DashboardWorkItem))}
                emptyMessage={<EmptyState icon="pi pi-check-circle" text="Nothing is assigned to you right now." />}
                tableStyle={{ minWidth: 620 }}
              >
                <Column
                  header="Item"
                  body={(item: DashboardWorkItem) => {
                    const meta = workIcon(item);
                    return (
                      <Link to={workHref(item)} className="flex items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
                        <i className={cn(meta.icon, meta.color, "text-[13px]")} title={meta.label} />
                        <span className="min-w-0">
                          <span className="block max-w-[360px] truncate font-medium text-gray-900">{item.title}</span>
                          <span className="block font-mono text-[11px] text-gray-500">{item.key}</span>
                        </span>
                      </Link>
                    );
                  }}
                />
                <Column header="Project" body={(item: DashboardWorkItem) => <span className="block max-w-[180px] truncate text-gray-600">{item.project_name}</span>} />
                <Column header="Status" body={(item: DashboardWorkItem) => <span className="whitespace-nowrap text-gray-600">{formatLabel(item.status)}</span>} />
                <Column header="Priority" body={(item: DashboardWorkItem) => (item.priority ? <Badge variant={priorityTone(item.priority)}>{item.priority}</Badge> : "—")} />
                <Column header="Due" body={(item: DashboardWorkItem) => <DueCell item={item} />} />
              </DataTable>
            </Section>

            <Section title="Upcoming events" meta={counts?.upcoming_events ?? 0} flush action={<Link to="/calendar" className="ui-link">Calendar</Link>}>
              <Rows empty={!events.length} icon="pi pi-calendar" text="No events scheduled this week.">
                {events.map((event) => {
                  const start = new Date(event.start_at);
                  return (
                    <Link key={event.id} to={event.project_id ? `/projects/${event.project_id}?tab=calendar` : "/calendar"} className="ui-row">
                      <span className="flex w-10 shrink-0 flex-col items-center rounded border border-gray-200 py-0.5 leading-tight">
                        <span className="text-[10px] font-semibold uppercase text-gray-500">{start.toLocaleDateString("en-IN", { month: "short" })}</span>
                        <span className="text-sm font-semibold text-gray-900">{start.getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-gray-900">{event.title}</span>
                        <span className="block truncate text-xs text-gray-500">
                          {start.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
                          {event.project_name ? ` · ${event.project_name}` : ""}
                        </span>
                      </span>
                      {event.status === "overdue" ? <Badge variant="danger">Overdue</Badge> : null}
                    </Link>
                  );
                })}
              </Rows>
            </Section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Ticket activity" action={<span className="text-gray-500">Last 6 months</span>}>
              <TrendChart labels={ticketTrend.labels} series={ticketTrend.series} />
            </Section>
            <Section title="Tickets by status" action={<Link to="/tickets" className="ui-link">View all</Link>}>
              <BarChart slices={ticketStatus} horizontal height={220} />
            </Section>
            <Section title="Open tickets by priority">
              <BarChart slices={priorities} horizontal height={160} />
            </Section>
            <Section title="Project portfolio" action={showAdmin ? <Link to="/admin/projects" className="ui-link">Manage</Link> : null}>
              <div className="flex h-full items-center">
                <DoughnutChart slices={portfolio} caption="projects" />
              </div>
            </Section>
          </div>

          <div className={cn("grid gap-4 lg:grid-cols-2", showLead && "xl:grid-cols-3")}>
            <Section title="Projects" meta={counts?.my_projects ?? 0} flush action={<Link to="/projects" className="ui-link">View all</Link>}>
              <Rows empty={!projects.length} icon="pi pi-briefcase" text="You are not assigned to any projects.">
                {projects.map((project) => {
                  const status = projectStatus(project.status);
                  return (
                    <Link key={project.id} to={`/projects/${project.id}`} className="ui-row">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-gray-900">{project.name}</span>
                        <span className="block truncate text-xs text-gray-500">
                          <span className="font-mono text-[11px]">{project.project_no}</span> · {project.client_name}
                        </span>
                      </span>
                      <Badge variant={status.tone}>{status.label}</Badge>
                    </Link>
                  );
                })}
              </Rows>
            </Section>

            {showLead ? (
              <>
                <Section title="Pending approvals" meta={counts?.pending_approvals ?? 0} flush action={<Link to="/approvals" className="ui-link">Open queue</Link>}>
                  <Rows empty={!approvals.length} icon="pi pi-verified" text="No approvals are waiting on you.">
                    {approvals.map((item) => (
                      <Link key={item.id} to="/approvals" className="ui-row">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-gray-900">
                            {formatLabel(item.entity_type)} <span className="font-mono text-xs text-gray-500">#{item.entity_id}</span>
                          </span>
                          <span className="block text-xs text-gray-500">Requested {formatDue(item.created_at)}</span>
                        </span>
                        <Badge variant="warning">Pending</Badge>
                      </Link>
                    ))}
                  </Rows>
                </Section>
                <Section
                  title="Unassigned work"
                  meta={counts?.unassigned ?? 0}
                  flush
                  action={(counts?.unassigned ?? 0) > SIDE_LIMIT ? <Link to="/projects" className="ui-link">View all</Link> : null}
                >
                  <Rows empty={!unassigned.length} icon="pi pi-user" text="All open work has an owner.">
                    {unassigned.map((item) => <WorkRow key={`${item.kind}-${item.id}`} item={item} />)}
                  </Rows>
                </Section>
                {reports.length > 0 ? reportsSection : null}
                {showAdmin ? (
                  <Section title="Missing AMC terms" meta={counts?.amcs_missing_terms ?? 0} flush action={<Link to="/admin/projects" className="ui-link">Manage</Link>}>
                    <Rows empty={!amcAlerts.length} icon="pi pi-shield" text="All active projects have AMC terms on file.">
                      {amcAlerts.map((project) => (
                        <Link key={project.id} to={`/projects/${project.id}`} className="ui-row">
                          <i className="pi pi-exclamation-triangle text-[13px] text-[#b7791f]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-gray-900">{project.name}</span>
                            <span className="block truncate text-xs text-gray-500">{project.client_name}</span>
                          </span>
                          <i className="pi pi-angle-right text-gray-400" />
                        </Link>
                      ))}
                    </Rows>
                  </Section>
                ) : null}
              </>
            ) : (
              reportsSection
            )}
          </div>
        </div>
      )}
    </div>
  );
}
