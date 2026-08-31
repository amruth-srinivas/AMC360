import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, GitCommitHorizontal, Github, Loader2, RefreshCw } from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";

import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { api } from "../lib/api";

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
  return new Date(value).toLocaleString();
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
      <motion.div
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-5 flex flex-col gap-3 border-b border-gray-200 pb-4 md:flex-row md:items-end md:justify-between"
      >
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-surface-bright">
            Integrations
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Connect the CHRONOS GitHub App, then enable repositories for Issue development activity.
            Contents: Read is enough — Chronos never writes tags, releases, or commits to GitHub.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => refreshMutation.mutate()}
          disabled={refreshMutation.isPending || !data?.configured}
        >
          {refreshMutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh
        </Button>
      </motion.div>

      <Card className="mb-5 rounded-lg border border-gray-200 bg-white shadow-sm">
        <CardContent className="flex flex-wrap items-center gap-4 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
            <Github className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-gray-900">GitHub App</p>
              <Badge variant={connected ? "success" : data?.configured ? "warning" : "neutral"}>
                {connected ? "Connected" : data?.configured ? "Not synced" : "Not configured"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-gray-500">
              {data?.message
                ?? (connected
                  ? `${data?.installation_count} installation${data?.installation_count === 1 ? "" : "s"} · ${data?.repository_count} repositor${data?.repository_count === 1 ? "y" : "ies"}`
                  : "Waiting for GitHub App credentials on the server.")}
            </p>
            {data?.app_id ? (
              <p className="mt-1 text-xs text-gray-400">App ID {data.app_id}</p>
            ) : null}
          </div>
          <p className="text-xs text-gray-400">Last synced {formatSynced(data?.last_synced_at ?? null)}</p>
        </CardContent>
      </Card>

      {installations.isLoading ? (
        <p className="text-sm text-gray-500">Loading installations…</p>
      ) : (installations.data ?? []).length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-200 bg-white px-6 py-12 text-center">
          <GitCommitHorizontal className="mx-auto h-8 w-8 text-gray-300" />
          <p className="mt-3 text-sm font-medium text-gray-700">No GitHub installations yet</p>
          <p className="mt-1 text-sm text-gray-500">
            Install the CHRONOS tracker GitHub App on an account or organization, then click Refresh.
            Repositories are discovered from the installation — none are hardcoded.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {(installations.data ?? []).map((installation) => (
            <Card key={installation.id} className="gap-0 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
                <div>
                  <p className="text-sm font-semibold text-gray-900">{installation.account_login}</p>
                  <p className="text-xs text-gray-500">
                    {installation.account_type} · installation {installation.github_installation_id} ·{" "}
                    {installation.repository_selection === "all" ? "all repositories" : "selected repositories"}
                  </p>
                </div>
                <span className="text-xs text-gray-400">
                  {installation.repository_count} repositor{installation.repository_count === 1 ? "y" : "ies"}
                </span>
              </div>
              <div className="divide-y divide-gray-100">
                {installation.repositories.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-gray-500">No repositories returned for this installation.</p>
                ) : (
                  installation.repositories.map((repo) => (
                    <div key={repo.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-gray-900">{repo.full_name}</p>
                          <Badge variant={repo.private ? "neutral" : "info"}>{repo.private ? "Private" : "Public"}</Badge>
                          {!repo.enabled ? <Badge variant="warning">Disabled</Badge> : null}
                        </div>
                        <p className="mt-0.5 text-xs text-gray-500">
                          Default branch {repo.default_branch ?? "unknown"}
                        </p>
                      </div>
                      <a
                        href={repo.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-primary"
                      >
                        GitHub
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <Button
                        size="sm"
                        variant={repo.enabled ? "outline" : "default"}
                        disabled={toggleMutation.isPending}
                        onClick={() => toggleMutation.mutate({ id: repo.id, enabled: !repo.enabled })}
                      >
                        {repo.enabled ? "Disable" : "Enable"}
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
