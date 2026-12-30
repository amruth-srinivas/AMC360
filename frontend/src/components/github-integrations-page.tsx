import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { InputSwitch } from "primereact/inputswitch";
import { Skeleton } from "primereact/skeleton";

import { api } from "../lib/api";
import { formatDate } from "../lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, EmptyState, PageHeader, Section } from "./ui/card";
import { toast } from "./ui/toast";

export type GitHubStatus = {
  configured: boolean;
  app_id: string | null;
  installation_count: number;
  repository_count: number;
  last_synced_at: string | null;
  message: string | null;
};

export type GitHubRepository = {
  id: number;
  github_repo_id: number;
  installation_id: number;
  owner_login: string;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  default_branch: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

export type GitHubInstallation = {
  id: number;
  github_installation_id: number;
  account_login: string;
  account_id: number;
  account_type: string;
  repository_selection: string;
  html_url: string | null;
  synced_at: string | null;
  repository_count: number;
  repositories: GitHubRepository[];
  created_at: string;
  updated_at: string;
};

function formatSynced(value: string | null) {
  if (!value) return "Never";
  return formatDate(value);
}

export function GitHubIntegrationsPage() {
  const queryClient = useQueryClient();

  const status = useQuery({
    queryKey: ["github-status"],
    queryFn: () => api.get<GitHubStatus>("/github/status"),
  });
  const installations = useQuery({
    queryKey: ["github-installations"],
    queryFn: () => api.get<GitHubInstallation[]>("/github/installations"),
  });

  const refreshMutation = useMutation({
    mutationFn: () => api.post<GitHubStatus>("/github/refresh"),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["github-status"] }),
        queryClient.invalidateQueries({ queryKey: ["github-installations"] }),
        queryClient.invalidateQueries({ queryKey: ["github-repositories"] }),
      ]);
      toast.success("GitHub installations refreshed");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      api.patch<GitHubRepository>(`/github/repositories/${id}`, { enabled }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["github-installations"] });
      toast.success("Repository updated");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const data = status.data;
  const connected = Boolean(data?.configured && (data.installation_count ?? 0) > 0);

  return (
    <div>
      <PageHeader
        title="Integrations"
        description="Enable repositories for issue development activity. Chronos only reads from GitHub and never writes tags, releases or commits."
        actions={
          <Button variant="outline" icon="pi pi-refresh" loading={refreshMutation.isPending} disabled={!data?.configured} onClick={() => refreshMutation.mutate()}>
            Sync repositories
          </Button>
        }
      />

      <div className="space-y-4">
        <Section
          title="GitHub App"
          flush
          action={
            <Badge variant={connected ? "success" : data?.configured ? "warning" : "neutral"}>
              {connected ? "Connected" : data?.configured ? "Not synced" : "Not configured"}
            </Badge>
          }
        >
          <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-4">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded bg-[#0f1c2e] text-white">
              <i className="pi pi-github text-lg" aria-hidden />
            </span>
            <p className="text-[13px] text-gray-600">
              {data?.message ??
                (connected
                  ? "The Chronos GitHub App is connected and syncing repositories."
                  : "Waiting for GitHub App credentials on the server.")}
            </p>
          </div>
          <dl className="ui-dl">
            <div><dt>App ID</dt><dd className="font-mono">{data?.app_id ?? "—"}</dd></div>
            <div><dt>Last synced</dt><dd>{formatSynced(data?.last_synced_at ?? null)}</dd></div>
            <div><dt>Installations</dt><dd>{data?.installation_count ?? 0}</dd></div>
            <div><dt>Repositories</dt><dd>{data?.repository_count ?? 0}</dd></div>
          </dl>
        </Section>

        {installations.isLoading ? (
          <Skeleton height="160px" />
        ) : (installations.data ?? []).length === 0 ? (
          <Card>
            <EmptyState icon="pi pi-github" text="No GitHub installations yet. Install the Chronos GitHub App on an account or organisation, then sync repositories." />
          </Card>
        ) : (
          (installations.data ?? []).map((installation) => (
            <Section
              key={installation.id}
              title={installation.account_login}
              meta={installation.repository_count}
              flush
              action={
                <span className="hidden text-gray-500 sm:inline">
                  {installation.account_type} · Installation {installation.github_installation_id} ·{" "}
                  {installation.repository_selection === "all" ? "All repositories" : "Selected repositories"}
                </span>
              }
            >
              <DataTable
                value={installation.repositories}
                dataKey="id"
                rowHover
                paginator={installation.repositories.length > 20}
                rows={20}
                emptyMessage={<EmptyState icon="pi pi-code" text="No repositories returned for this installation." />}
              >
                <Column
                  field="full_name"
                  header="Repository"
                  sortable
                  body={(repo: GitHubRepository) => (
                    <a href={repo.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 font-medium text-gray-900 hover:text-[#1d4ed8]">
                      {repo.full_name}
                      <i className="pi pi-external-link text-[11px] text-gray-400" aria-hidden />
                    </a>
                  )}
                />
                <Column field="private" header="Visibility" sortable body={(repo: GitHubRepository) => <Badge variant={repo.private ? "neutral" : "info"}>{repo.private ? "Private" : "Public"}</Badge>} />
                <Column field="default_branch" header="Default branch" body={(repo: GitHubRepository) => <span className="font-mono text-xs">{repo.default_branch ?? "—"}</span>} />
                <Column
                  field="enabled"
                  header="Enabled"
                  sortable
                  style={{ width: 120 }}
                  body={(repo: GitHubRepository) => (
                    <InputSwitch
                      checked={repo.enabled}
                      disabled={toggleMutation.isPending}
                      aria-label={`Enable ${repo.full_name}`}
                      onChange={(event) => toggleMutation.mutate({ id: repo.id, enabled: Boolean(event.value) })}
                    />
                  )}
                />
              </DataTable>
            </Section>
          ))
        )}
      </div>
    </div>
  );
}
