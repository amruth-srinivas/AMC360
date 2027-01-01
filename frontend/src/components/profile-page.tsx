import { useQuery } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../lib/api";
import { projectStatus } from "../lib/project-status";
import { formatDay, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import type { CurrentUser } from "../store/auth-types";
import { EditProfileDialog } from "./edit-profile-dialog";
import { InternReportsPanel } from "./intern-reports";
import { UserAvatar } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState, PageHeader, Section } from "./ui/card";
import { presenceMeta } from "./ui/presence";

type ProfileProject = {
  id: number;
  project_no: string;
  name: string;
  client_name: string;
  status: string;
  role: string;
};

type ProfileIssue = {
  id: number;
  project_id: number;
  project_name: string;
  key: string;
  title: string;
  status: string;
  priority: string;
  updated_at: string;
};

type ProfilePayload = {
  user: CurrentUser;
  projects: ProfileProject[];
  issues_assigned: number;
  issues_open: number;
  issues_closed: number;
  recent_closed: ProfileIssue[];
};

function Detail({ icon, label, value }: { icon: string; label: string; value?: string | null }) {
  return (
    <div className="flex items-start gap-3 border-b border-gray-100 py-2.5 last:border-b-0">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[var(--ui-subtle)] text-gray-500">
        <i className={`${icon} text-[12px]`} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="ui-overline">{label}</p>
        <p className="mt-0.5 break-all text-[13px] text-gray-900">{value?.trim() ? value : "—"}</p>
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [editOpen, setEditOpen] = useState(false);
  const profile = useQuery({
    queryKey: ["profile"],
    queryFn: () => api.get<ProfilePayload>("/auth/me/profile"),
  });

  const details = profile.data?.user ?? user;
  const presence = presenceMeta(details?.status_presence);
  const projects = profile.data?.projects ?? [];
  const closed = (profile.data?.recent_closed ?? []).slice(0, 5);

  return (
    <div>
      <PageHeader
        title="Profile"
        description="Your details, the projects you have worked in, and the issues you have closed."
        actions={
          <Button variant="outline" icon="pi pi-user-edit" onClick={() => setEditOpen(true)}>
            Edit profile
          </Button>
        }
      />

      {profile.isError ? (
        <div className="mb-4">
          <Message severity="error" className="w-full" text="Unable to load your profile. Refresh and try again." />
        </div>
      ) : null}

      {profile.isLoading || !details ? (
        <div className="space-y-4">
          <Skeleton height="140px" />
          <Skeleton height="280px" />
        </div>
      ) : (
        <div className="space-y-4">
          <Section title="Overview">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <UserAvatar
                name={details.name}
                userId={details.id}
                hasAvatar={details.has_avatar}
                size="lg"
                presence={details.status_presence}
                showPresence
                enlargeable
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-gray-900">{details.name}</h2>
                  <Badge variant="neutral" format>{details.role}</Badge>
                </div>
                {details.role === "intern" ? (
                  details.college_name ? <p className="mt-0.5 text-[13px] text-gray-600">{details.college_name}</p> : null
                ) : (
                  <p className="mt-0.5 text-[13px] text-gray-600">{details.designation || "No designation added"}</p>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-600">
                  <span className={`h-2 w-2 rounded-full ${presence.dotClass}`} />
                  <span>
                    {presence.label}
                    {details.status_message?.trim() ? ` · ${details.status_message}` : ""}
                  </span>
                </p>
                {details.bio?.trim() ? <p className="mt-3 max-w-[70ch] text-[13px] text-gray-700">{details.bio}</p> : null}
              </div>
            </div>
          </Section>

          <div className="ui-metrics">
            <div className="ui-metric">
              <p className="ui-overline">Projects</p>
              <p className="ui-metric-value mt-1.5">{projects.length}</p>
              <p className="mt-0.5 text-xs text-gray-500">Projects you have worked in</p>
            </div>
            <div className="ui-metric">
              <p className="ui-overline">Assigned issues</p>
              <p className="ui-metric-value mt-1.5">{profile.data?.issues_assigned ?? 0}</p>
              <p className="mt-0.5 text-xs text-gray-500">Issues assigned to you</p>
            </div>
            <div className="ui-metric">
              <p className="ui-overline">Open issues</p>
              <p className="ui-metric-value mt-1.5">{profile.data?.issues_open ?? 0}</p>
              <p className="mt-0.5 text-xs text-gray-500">Still in progress</p>
            </div>
            <div className="ui-metric">
              <p className="ui-overline">Issues closed</p>
              <p className="ui-metric-value mt-1.5">{profile.data?.issues_closed ?? 0}</p>
              <p className="mt-0.5 text-xs text-gray-500">Marked done</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
            <Section title="Details">
              <Detail icon="pi pi-id-card" label="Employee ID" value={details.employee_id} />
              <Detail icon="pi pi-envelope" label="Email" value={details.email} />
              <Detail icon="pi pi-phone" label="Phone" value={details.phone} />
              <Detail icon="pi pi-gift" label="Birthday" value={formatDay(details.birthday)} />
              {details.role === "intern" ? null : <Detail icon="pi pi-briefcase" label="Designation" value={details.designation} />}
              <Detail icon="pi pi-shield" label="Role" value={formatLabel(details.role)} />
              {details.role === "intern" ? (
                <>
                  <Detail icon="pi pi-building" label="College" value={details.college_name} />
                  <Detail icon="pi pi-book" label="Course" value={details.course} />
                  <Detail
                    icon="pi pi-calendar"
                    label="Internship"
                    value={
                      details.internship_start && details.internship_end
                        ? `${formatDay(details.internship_start)} – ${formatDay(details.internship_end)}`
                        : null
                    }
                  />
                  <Detail icon="pi pi-user" label="Mentor" value={details.mentor_name} />
                </>
              ) : null}
              <Detail icon="pi pi-calendar" label="Member since" value={formatDay(details.created_at)} />
              <Detail icon="pi pi-linkedin" label="LinkedIn" value={details.linkedin_url} />
              <Detail icon="pi pi-github" label="GitHub" value={details.github_url} />
              <Detail icon="pi pi-globe" label="Website" value={details.website_url} />
            </Section>

            <Section title="Projects worked in" meta={projects.length} flush>
              <DataTable
                value={projects}
                dataKey="id"
                rowHover
                className="ui-table-clickable"
                onRowClick={(event) => navigate(`/projects/${(event.data as ProfileProject).id}`)}
                emptyMessage={<EmptyState icon="pi pi-briefcase" text="You have not been added to a project yet." />}
              >
                <Column
                  header="Project"
                  body={(item: ProfileProject) => (
                    <Link to={`/projects/${item.id}`} className="min-w-0" onClick={(event) => event.stopPropagation()}>
                      <span className="block font-medium text-gray-900">{item.name}</span>
                      <span className="mt-0.5 block font-mono text-[11px] text-gray-500">{item.project_no}</span>
                    </Link>
                  )}
                />
                <Column header="Client" body={(item: ProfileProject) => <span className="text-gray-600">{item.client_name}</span>} />
                <Column header="Role" body={(item: ProfileProject) => item.role} />
                <Column
                  header="Status"
                  body={(item: ProfileProject) => {
                    const status = projectStatus(item.status);
                    return <Badge variant={status.tone}>{status.label}</Badge>;
                  }}
                />
              </DataTable>
            </Section>
          </div>

          {details.role === "intern" ? <InternReportsPanel canUpload /> : null}

          <Section title="Recently closed issues" meta={closed.length} flush>
            <DataTable
              value={closed}
              dataKey="id"
              rowHover
              className="ui-table-clickable"
              onRowClick={(event) => {
                const item = event.data as ProfileIssue;
                navigate(`/projects/${item.project_id}?tab=issues&issue=${item.id}`);
              }}
              emptyMessage={<EmptyState icon="pi pi-check-circle" text="No closed issues yet." />}
            >
              <Column
                header="Issue"
                body={(item: ProfileIssue) => (
                  <Link
                    to={`/projects/${item.project_id}?tab=issues&issue=${item.id}`}
                    className="min-w-0"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <span className="block font-medium text-gray-900">{item.title}</span>
                    <span className="mt-0.5 block font-mono text-[11px] text-gray-500">{item.key}</span>
                  </Link>
                )}
              />
              <Column header="Project" body={(item: ProfileIssue) => <span className="text-gray-600">{item.project_name}</span>} />
              <Column header="Priority" body={(item: ProfileIssue) => <Badge variant={item.priority === "P0" || item.priority === "P1" ? "danger" : item.priority === "P2" ? "warning" : "neutral"}>{item.priority}</Badge>} />
              <Column header="Closed" body={(item: ProfileIssue) => <span className="whitespace-nowrap text-gray-600">{formatDay(item.updated_at)}</span>} />
            </DataTable>
          </Section>
        </div>
      )}

      <EditProfileDialog open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
