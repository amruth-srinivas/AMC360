import { useQuery } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../lib/api";
import { PROJECT_STATUS, type ProjectStatus } from "../lib/project-status";
import { cn, formatDay, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";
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
  story_key?: string | null;
  story_title?: string | null;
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
  role: "admin" | "team_lead" | "team_member" | "intern";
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
    issues_closed: number;
    issues_open: number;
  };
  my_work: DashboardWorkItem[];
  due_soon: DashboardWorkItem[];
  week_events: DashboardEventItem[];
  pending_approvals: DashboardApprovalItem[];
  my_projects: DashboardProjectItem[];
  unassigned: DashboardWorkItem[];
  reports: DashboardReportItem[];
  amc_alerts: DashboardProjectItem[];
  issue_activity: { labels: string[]; created: number[]; closed: number[] };
  issues_by_status: Array<{ key: string; count: number }>;
  open_issues_by_priority: Array<{ key: string; count: number }>;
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
  const formatted = formatDay(value);
  return formatted === "—" ? null : formatted;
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
        <span className="block whitespace-normal break-words text-[13px] font-medium text-gray-900">{item.title}</span>
        <span className="block whitespace-normal break-words text-xs text-gray-500">
          <span className="font-mono text-[11px]">{item.key}</span>
          {item.story_title ? <> · {item.story_title}</> : null}
          {" · "}
          {item.project_name}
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
  const data = dashboard.data;
  const counts = data?.counts;
  const name = (data?.display_name || user?.name || "").trim().split(/\s+/)[0];
  const showLead = Boolean(data?.is_lead || data?.role === "admin");
  const showAdmin = data?.role === "admin";
  const isIntern = user?.role === "intern" || data?.role === "intern";

  const myWork = (data?.my_work ?? []).slice(0, WORK_LIMIT);
  const events = (data?.week_events ?? []).slice(0, SIDE_LIMIT);
  const approvals = (data?.pending_approvals ?? []).slice(0, SIDE_LIMIT);
  const unassigned = (data?.unassigned ?? []).slice(0, SIDE_LIMIT);
  const reports = (data?.reports ?? []).slice(0, SIDE_LIMIT);
  const amcAlerts = (data?.amc_alerts ?? []).slice(0, SIDE_LIMIT);
  const openWork = counts?.my_open_work ?? 0;

  const priorities = useMemo<Slice[]>(() => {
    const tones: Record<string, string> = {
      P0: CHART_COLORS.red,
      P1: CHART_COLORS.red,
      P2: CHART_COLORS.amber,
      P3: CHART_COLORS.sky,
    };
    return (data?.open_issues_by_priority ?? []).map((item) => ({
      label: item.key,
      color: tones[item.key] ?? CHART_COLORS.slate,
      value: item.count,
    }));
  }, [data]);

  const portfolio = useMemo<Slice[]>(() => {
    const all = projectsQuery.data ?? data?.my_projects ?? [];
    return (Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((status) => ({
      label: PROJECT_STATUS[status].label,
      color: PROJECT_STATUS[status].color,
      value: all.filter((project) => project.status === status).length,
    }));
  }, [projectsQuery.data, data]);

  const issueTrend = useMemo(() => {
    const activity = data?.issue_activity;
    return {
      labels: activity?.labels ?? [],
      series: [
        { label: "Created", data: activity?.created ?? [], color: CHART_COLORS.blue },
        { label: "Closed", data: activity?.closed ?? [], color: CHART_COLORS.green },
      ],
    };
  }, [data]);

  const issueStatus = useMemo<Slice[]>(() => {
    const tones: Record<string, string> = {
      backlog: CHART_COLORS.slate,
      todo: CHART_COLORS.red,
      in_progress: CHART_COLORS.blue,
      blocked: CHART_COLORS.amber,
      in_review: CHART_COLORS.navy,
      done: CHART_COLORS.green,
    };
    return (data?.issues_by_status ?? []).map((item) => ({
      label: formatLabel(item.key),
      color: tones[item.key] ?? CHART_COLORS.slate,
      value: item.count,
    }));
  }, [data]);

  const today = `${new Intl.DateTimeFormat("en-IN", { weekday: "long" }).format(new Date())}, ${formatDay(new Date())}`;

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
            <Metric label="Open work" value={openWork} note={isIntern ? "Issues assigned to you" : "Issues and tickets assigned to you"} />
            <Metric label="Issues closed" value={counts?.issues_closed ?? 0} note={`${counts?.issues_open ?? 0} issues still open`} />
            <Metric label="Overdue" value={counts?.overdue ?? 0} note="Past the due date" alert />
            {showLead ? (
              <Metric label="Pending approvals" value={counts?.pending_approvals ?? 0} note={`${counts?.unassigned ?? 0} unassigned items in your projects`} />
            ) : (
              <Metric label="Due today" value={counts?.due_today ?? 0} note="Scheduled for completion today" />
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
                          <span className="block whitespace-normal break-words font-medium text-gray-900">{item.title}</span>
                          <span className="mt-0.5 block whitespace-normal break-words text-xs text-gray-500">
                            <span className="font-mono text-[11px]">{item.key}</span>
                            {item.story_title ? (
                              <>
                                {" · "}
                                <span>{item.story_key ? `${item.story_key} · ` : ""}{item.story_title}</span>
                              </>
                            ) : null}
                          </span>
                        </span>
                      </Link>
                    );
                  }}
                />
                <Column header="Project" body={(item: DashboardWorkItem) => <span className="block whitespace-normal break-words text-gray-600">{item.project_name}</span>} />
                <Column header="Status" body={(item: DashboardWorkItem) => <span className="whitespace-nowrap text-gray-600">{formatLabel(item.status)}</span>} />
                <Column header="Priority" body={(item: DashboardWorkItem) => (item.priority ? <Badge variant={priorityTone(item.priority)}>{item.priority}</Badge> : "—")} />
                <Column header="Due" body={(item: DashboardWorkItem) => <DueCell item={item} />} />
              </DataTable>
            </Section>

            {isIntern ? null : <Section title="Upcoming events" meta={counts?.upcoming_events ?? 0} flush action={<Link to="/calendar" className="ui-link">Calendar</Link>}>
              <Rows empty={!events.length} icon="pi pi-calendar" text="No events scheduled this week.">
                {events.map((event) => {
                  const start = new Date(event.start_at);
                  return (
                    <Link key={event.id} to={event.project_id ? `/projects/${event.project_id}?tab=calendar` : "/calendar"} className="ui-row">
                      <span className="flex w-10 shrink-0 flex-col items-center rounded border border-gray-200 py-0.5 leading-tight">
                        <span className="text-[10px] font-semibold uppercase text-gray-500">{String(start.getMonth() + 1).padStart(2, "0")}</span>
                        <span className="text-sm font-semibold text-gray-900">{String(start.getDate()).padStart(2, "0")}</span>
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
            </Section>}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Issue activity" action={<span className="text-gray-500">Last 6 months</span>}>
              <TrendChart labels={issueTrend.labels} series={issueTrend.series} />
            </Section>
            <Section title="Issues by status" action={<Link to="/projects" className="ui-link">View projects</Link>}>
              <BarChart slices={issueStatus} horizontal height={220} />
            </Section>
            <Section title="Open issues by priority">
              <BarChart slices={priorities} horizontal height={160} />
            </Section>
            <Section title="Project portfolio" action={showAdmin ? <Link to="/admin/projects" className="ui-link">Manage</Link> : null}>
              <div className="flex h-full items-center">
                <DoughnutChart slices={portfolio} caption="projects" />
              </div>
            </Section>
          </div>

          <div className={cn("grid gap-4 lg:grid-cols-2", showLead && "xl:grid-cols-3")}>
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
            ) : isIntern ? null : (
              reportsSection
            )}
          </div>
        </div>
      )}
    </div>
  );
}
