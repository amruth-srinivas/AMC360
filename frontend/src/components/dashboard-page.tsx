import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Bug,
  CalendarClock,
  ClipboardList,
  FolderKanban,
  Inbox,
  ListTodo,
  ShieldCheck,
  Ticket,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { api } from "../lib/api";
import { cn, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";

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

const WORK_LIMIT = 5;
const SIDE_LIMIT = 3;
const PROJECT_LIMIT = 4;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function workHref(item: DashboardWorkItem) {
  if (item.kind === "ticket") return `/tickets/${item.id}`;
  return `/projects/${item.project_id}?tab=issues&issue=${item.id}`;
}

function formatDue(value: string | null) {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(
    new Date(year, month - 1, day),
  );
}

function formatWhen(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function roleCopy(role: DashboardPayload["role"], isLead: boolean) {
  if (role === "admin") return "A quiet view of what needs you today.";
  if (isLead || role === "team_lead") return "Your work first, then anything waiting on you.";
  return "Just what is assigned to you.";
}

function workTone(item: DashboardWorkItem) {
  if (item.kind === "ticket") return { wrap: "bg-amber-50 text-amber-700", chip: "bg-amber-50 text-amber-700" };
  if (item.type === "bug") return { wrap: "bg-rose-50 text-rose-600", chip: "bg-rose-50 text-rose-700" };
  return { wrap: "bg-sky-50 text-sky-700", chip: "bg-sky-50 text-sky-700" };
}

function dueTone(bucket: DashboardWorkItem["due_bucket"]) {
  if (bucket === "overdue") return "bg-rose-50 text-rose-700";
  if (bucket === "today") return "bg-amber-50 text-amber-700";
  if (bucket === "soon") return "bg-teal-50 text-teal-700";
  return "bg-slate-50 text-slate-500";
}

function dueLabel(bucket: DashboardWorkItem["due_bucket"], dueDate: string | null) {
  if (bucket === "overdue") return "Overdue";
  if (bucket === "today") return "Today";
  return formatDue(dueDate);
}

function statusLabel(status: string) {
  return status.replace(/_/g, " ");
}

function WorkRow({ item }: { item: DashboardWorkItem }) {
  const Icon = item.kind === "ticket" ? Ticket : item.type === "bug" ? Bug : ListTodo;
  const tone = workTone(item);
  const due = dueLabel(item.due_bucket, item.due_date);
  return (
    <Link
      to={workHref(item)}
      className="group flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
    >
      <span className={cn("inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", tone.wrap)}>
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-gray-800 group-hover:text-gray-950">
          {item.title}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-400">
          <span className="font-mono text-primary/80">{item.key}</span>
          <span>·</span>
          <span className="truncate">{item.project_name}</span>
        </span>
      </span>
      {due ? (
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", dueTone(item.due_bucket))}>
          {due}
        </span>
      ) : (
        <span className="shrink-0 rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-500">
          {statusLabel(item.status)}
        </span>
      )}
    </Link>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="px-2 py-5 text-sm text-gray-400">{text}</p>;
}

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SummaryCard({
  title,
  value,
  icon,
  iconClass,
  index = 0,
}: {
  title: string;
  value: number;
  icon: ReactNode;
  iconClass: string;
  index?: number;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }}>
      <div className="rounded-xl border border-gray-200 bg-white px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium text-gray-500">{title}</p>
            <p className="mt-0.5 text-2xl font-semibold tracking-tight text-gray-900">{value}</p>
          </div>
          <div className={cn("rounded-lg p-2", iconClass)}>{icon}</div>
        </div>
      </div>
    </motion.div>
  );
}

function MoreLink({ to, hidden, label }: { to: string; hidden: boolean; label: string }) {
  if (hidden) return null;
  return (
    <Link to={to} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary-dark">
      {label} <ArrowRight className="h-3 w-3" />
    </Link>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.get<DashboardPayload>("/dashboard"),
  });

  const data = dashboard.data;
  const counts = data?.counts;
  const name = firstName(data?.display_name || user?.name || "there");
  const dueToday = counts?.due_today ?? 0;
  const showLead = Boolean(data?.is_lead || data?.role === "admin");
  const showAdmin = data?.role === "admin";

  const myWork = (data?.my_work ?? []).slice(0, WORK_LIMIT);
  const attention = (data?.due_soon ?? [])
    .filter((item) => item.due_bucket === "overdue" || item.due_bucket === "today")
    .slice(0, SIDE_LIMIT);
  const events = (data?.week_events ?? []).slice(0, SIDE_LIMIT);
  const projects = (data?.my_projects ?? []).slice(0, PROJECT_LIMIT);
  const approvals = (data?.pending_approvals ?? []).slice(0, SIDE_LIMIT);
  const unassigned = (data?.unassigned ?? []).slice(0, SIDE_LIMIT);
  const reports = (data?.reports ?? []).slice(0, SIDE_LIMIT);
  const amcAlerts = (data?.amc_alerts ?? []).slice(0, SIDE_LIMIT);

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 border-b border-gray-200 pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
            {greeting()}, {name}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {dashboard.isLoading
              ? "Loading your workspace…"
              : dueToday > 0
                ? `${dueToday} due today — the rest can wait.`
                : data
                  ? roleCopy(data.role, data.is_lead)
                  : "Your workspace."}
          </p>
        </div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition hover:border-primary/40 hover:text-primary"
        >
          <FolderKanban className="h-4 w-4" />
          Projects
        </Link>
      </div>

      {dashboard.isError ? (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          Unable to load your dashboard. Refresh and try again.
        </p>
      ) : null}

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            title="Due today"
            value={counts?.due_today ?? 0}
            icon={<CalendarClock className="h-4 w-4" />}
            iconClass="bg-amber-50 text-amber-600"
            index={1}
          />
          <SummaryCard
            title="Overdue"
            value={counts?.overdue ?? 0}
            icon={<AlertTriangle className="h-4 w-4" />}
            iconClass="bg-rose-50 text-rose-600"
            index={2}
          />
          <SummaryCard
            title="Open work"
            value={counts?.my_open_work ?? 0}
            icon={<Inbox className="h-4 w-4" />}
            iconClass="bg-sky-50 text-sky-600"
            index={3}
          />
          <SummaryCard
            title={showLead ? "Approvals" : "This week"}
            value={showLead ? (counts?.pending_approvals ?? 0) : (counts?.upcoming_events ?? 0)}
            icon={showLead ? <ShieldCheck className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
            iconClass={showLead ? "bg-violet-50 text-violet-600" : "bg-teal-50 text-teal-600"}
            index={4}
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-[1.35fr_0.9fr]">
          <Panel
            title="My work"
            action={<span className="text-[11px] text-gray-400">{counts?.my_open_work ?? 0} open</span>}
          >
            <div className="divide-y divide-gray-100">
              {myWork.map((item) => (
                <WorkRow key={`${item.kind}-${item.id}`} item={item} />
              ))}
            </div>
            {!dashboard.isLoading && !myWork.length ? (
              <EmptyState text="Nothing assigned to you right now." />
            ) : null}
            <MoreLink
              to="/projects"
              hidden={(counts?.my_open_work ?? 0) <= WORK_LIMIT}
              label={`See all ${counts?.my_open_work ?? 0}`}
            />
          </Panel>

          <div className="grid gap-4">
            {attention.length > 0 ? (
              <Panel title="Needs you">
                <div className="divide-y divide-gray-100">
                  {attention.map((item) => (
                    <WorkRow key={`att-${item.kind}-${item.id}`} item={item} />
                  ))}
                </div>
              </Panel>
            ) : null}

            <Panel
              title="This week"
              action={
                <Link to="/calendar" className="text-[11px] font-medium text-primary hover:text-primary-dark">
                  Calendar
                </Link>
              }
            >
                <div className="space-y-1">
                  {events.map((event) => (
                    <Link
                      key={event.id}
                      to={event.project_id ? `/projects/${event.project_id}?tab=calendar` : "/calendar"}
                      className="flex items-start gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                    >
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-800">{event.title}</span>
                        <span className="block text-[11px] text-gray-400">
                          {formatWhen(event.start_at)}
                          {event.project_name ? ` · ${event.project_name}` : ""}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
                {!dashboard.isLoading && !events.length ? (
                  <EmptyState text="No visits this week." />
                ) : null}
              </Panel>
            </div>
          </div>

          <div className={cn("grid gap-4", showLead ? "xl:grid-cols-3" : "xl:grid-cols-2")}>
            <Panel
              title="Projects"
              action={
                <Link to="/projects" className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                  All <ArrowRight className="h-3 w-3" />
                </Link>
              }
            >
              <div className="space-y-1">
                {projects.map((project) => (
                  <Link
                    key={project.id}
                    to={`/projects/${project.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-gray-800">{project.name}</span>
                      <span className="block truncate text-[11px] text-gray-400">{project.client_name}</span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize",
                        project.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-white text-gray-500",
                      )}
                    >
                      {project.status.replace(/_/g, " ")}
                    </span>
                  </Link>
                ))}
              </div>
              {!dashboard.isLoading && !projects.length ? (
                <EmptyState text="You are not on any projects yet." />
              ) : null}
            </Panel>

            {showLead ? (
              <Panel
                title="Approvals"
                action={
                  <Link to="/approvals" className="text-[11px] font-medium text-primary hover:text-primary-dark">
                    Queue
                  </Link>
                }
              >
                <div className="space-y-1">
                  {approvals.map((item) => (
                    <Link
                      key={item.id}
                      to="/approvals"
                      className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-gray-800">Waiting on you</span>
                        <span className="block font-mono text-[11px] text-gray-400">
                          {formatLabel(item.entity_type)} #{item.entity_id}
                        </span>
                      </span>
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                        Pending
                      </span>
                    </Link>
                  ))}
                </div>
                {!dashboard.isLoading && !approvals.length ? (
                  <EmptyState text="Nothing waiting on you." />
                ) : null}
              </Panel>
            ) : null}

            {showLead ? (
              <Panel title="Unassigned">
                <div className="divide-y divide-slate-100">
                  {unassigned.map((item) => (
                    <WorkRow key={`u-${item.kind}-${item.id}`} item={item} />
                  ))}
                </div>
                {!dashboard.isLoading && !unassigned.length ? (
                  <EmptyState text="Everything has an owner." />
                ) : null}
                <MoreLink
                  to="/projects"
                  hidden={(counts?.unassigned ?? 0) <= SIDE_LIMIT}
                  label={`See all ${counts?.unassigned ?? 0}`}
                />
              </Panel>
            ) : (
              <Panel
                title="Reports"
                action={
                  <Link to="/reports" className="text-[11px] font-medium text-primary hover:text-primary-dark">
                    All
                  </Link>
                }
              >
                <div className="space-y-1">
                  {reports.map((item) => (
                    <Link
                      key={item.id}
                      to={`/projects/${item.project_id}?tab=reports`}
                      className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-gray-800">{item.project_name}</span>
                        <span className="block text-[11px] text-gray-400">{item.period}</span>
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-emerald-700">
                        {statusLabel(item.status)}
                      </span>
                    </Link>
                  ))}
                </div>
                {!dashboard.isLoading && !reports.length ? (
                  <EmptyState text="No reports need you." />
                ) : null}
              </Panel>
            )}
          </div>

          {showLead && (reports.length > 0 || showAdmin) ? (
            <div className={cn("grid gap-4", showAdmin ? "xl:grid-cols-2" : "")}>
              {reports.length > 0 ? (
                <Panel
                  title="Reports waiting"
                  action={
                    <Link to="/reports" className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                      <ClipboardList className="h-3.5 w-3.5" />
                      All
                    </Link>
                  }
                >
                  <div className="space-y-1">
                    {reports.map((item) => (
                      <Link
                        key={item.id}
                        to={`/projects/${item.project_id}?tab=reports`}
                        className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-gray-800">{item.project_name}</span>
                          <span className="block text-[11px] text-gray-400">{item.period}</span>
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold capitalize text-emerald-700">
                          {statusLabel(item.status)}
                        </span>
                      </Link>
                    ))}
                  </div>
                </Panel>
              ) : null}

              {showAdmin ? (
                <Panel
                  title="Portfolio"
                  action={
                    <Link to="/admin/projects" className="text-[11px] font-medium text-primary hover:text-primary-dark">
                      Admin
                    </Link>
                  }
                >
                  <div className="mb-3 grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-gray-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">Active</p>
                      <p className="mt-0.5 text-lg font-semibold text-gray-900">{counts?.active_projects ?? 0}</p>
                    </div>
                    <div className="rounded-lg bg-gray-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">Done</p>
                      <p className="mt-0.5 text-lg font-semibold text-gray-900">{counts?.completed_projects ?? 0}</p>
                    </div>
                    <div className="rounded-lg bg-gray-50 px-3 py-2">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">AMC</p>
                      <p className="mt-0.5 text-lg font-semibold text-gray-900">{counts?.amcs_missing_terms ?? 0}</p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {amcAlerts.map((project) => (
                      <Link
                        key={project.id}
                        to={`/projects/${project.id}`}
                        className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition hover:bg-gray-50"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-gray-800">{project.name}</span>
                          <span className="block text-[11px] text-gray-400">Missing AMC terms</span>
                        </span>
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                      </Link>
                    ))}
                  </div>
                  {!dashboard.isLoading && !amcAlerts.length ? (
                    <EmptyState text="AMC terms are on file." />
                  ) : null}
                </Panel>
              ) : null}
            </div>
          ) : null}
        </div>
    </div>
  );
}
