import { NativeInput } from "./ui/controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, GitCommitHorizontal, Loader2, Plus, Unlink, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "./ui/toast";

import type {
  DevelopmentActivity,
  GitHubBranchList,
  GitHubCommit,
  GitHubCommitList,
  GitHubRepository,
} from "./github-types";
import { Button } from "./ui/button";
import { Select } from "./ui/input";
import { api } from "../lib/api";
import { githubDisplayLabel } from "../lib/project-form";
import { cn } from "../lib/utils";

export type { DevelopmentActivity, GitHubCommit, GitHubCommitList, GitHubRepository };

function shortSha(sha: string) {
  return sha.slice(0, 7);
}

function isShaLinked(sha: string, linked: Set<string>) {
  const lower = sha.toLowerCase();
  for (const existing of linked) {
    if (existing === lower || existing.startsWith(lower) || lower.startsWith(existing)) return true;
  }
  return false;
}

type ProjectGitLink = {
  id: number;
  github_repository_id?: number | null;
  github_url?: string | null;
  github_repository_full_name?: string | null;
};

function matchProjectRepository(
  repos: GitHubRepository[],
  project: ProjectGitLink | undefined,
): GitHubRepository | undefined {
  if (!project) return undefined;
  if (project.github_repository_id) {
    const byId = repos.find((repo) => repo.id === project.github_repository_id);
    if (byId) return byId;
  }
  const fullName = (project.github_repository_full_name || "").trim().toLowerCase();
  if (fullName) {
    const byName = repos.find((repo) => repo.full_name.toLowerCase() === fullName);
    if (byName) return byName;
  }
  const url = (project.github_url || "").trim().toLowerCase().replace(/\/+$/, "");
  if (!url) return undefined;
  return repos.find((repo) => {
    const html = repo.html_url.toLowerCase().replace(/\/+$/, "");
    return html === url || url.endsWith(`/${repo.full_name.toLowerCase()}`) || url.endsWith(repo.full_name.toLowerCase());
  });
}

export function IssueDevelopmentActivity({
  projectId,
  issueId,
  canLink,
  canUnlink,
  issueStatus,
  onSendToReview,
  onMarkDone,
}: {
  projectId: number;
  issueId: number;
  canLink: boolean;
  canUnlink: boolean;
  issueStatus?: string;
  onSendToReview?: () => void;
  onMarkDone?: () => void;
}) {
  const queryClient = useQueryClient();
  const [linkOpen, setLinkOpen] = useState(false);

  const activities = useQuery({
    queryKey: ["issue-dev-activity", projectId, issueId],
    queryFn: () =>
      api.get<DevelopmentActivity[]>(`/projects/${projectId}/issues/${issueId}/development-activities`),
  });

  const unlinkMutation = useMutation({
    mutationFn: (activityId: number) =>
      api.delete(`/projects/${projectId}/issues/${issueId}/development-activities/${activityId}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["issue-dev-activity", projectId, issueId] });
      await queryClient.invalidateQueries({ queryKey: ["project-issues", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["issue", projectId, issueId] });
      await queryClient.invalidateQueries({ queryKey: ["project-board", projectId] });
      toast.success("Commit unlinked");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const items = activities.data ?? [];
  const inReview = issueStatus === "in_review";
  const isDone = issueStatus === "done";
  const canOfferReview = Boolean(onSendToReview) && items.length > 0 && !inReview && !isDone;
  const canOfferClose = Boolean(onMarkDone) && items.length > 0 && inReview;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
          Development Activity
        </h3>
        {canLink ? (
          <Button size="sm" variant="outline" onClick={() => setLinkOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Link activity
          </Button>
        ) : null}
      </div>

      {activities.isLoading ? (
        <p className="text-sm text-gray-500">Loading development activity…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-500">
          {canLink
            ? "No GitHub commits linked yet. Link the commits you pushed, then send this to In review."
            : "No GitHub commits linked yet."}
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.id} className="rounded-lg border border-gray-100 px-3 py-2">
              <div className="flex items-start gap-2">
                <GitCommitHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-900">{item.title}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    <span className="font-mono">{shortSha(item.external_id)}</span>
                    {item.author_login || item.author_name ? ` · ${item.author_login || item.author_name}` : ""}
                    {item.repository_full_name ? ` · ${item.repository_full_name}` : ""}
                    {typeof item.metadata?.ref === "string" && item.metadata.ref
                      ? ` · ${item.metadata.ref}`
                      : ""}
                    {item.occurred_at ? ` · ${new Date(item.occurred_at).toLocaleString()}` : ""}
                  </p>
                </div>
                {item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md p-1 text-gray-400 hover:bg-gray-50 hover:text-primary"
                    aria-label="Open commit on GitHub"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
                {canUnlink ? (
                  <button
                    type="button"
                    className="rounded-md p-1 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Unlink commit"
                    disabled={unlinkMutation.isPending}
                    onClick={() => unlinkMutation.mutate(item.id)}
                  >
                    <Unlink className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {canOfferReview ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-xs text-amber-900">
            Commits are linked. Send this to In review so the team lead can close it.
          </p>
          <Button size="sm" onClick={onSendToReview}>
            Send to In review
          </Button>
        </div>
      ) : null}

      {canOfferClose ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
          <p className="text-xs text-emerald-900">
            Review the linked commits, then close this issue.
          </p>
          <Button size="sm" onClick={onMarkDone}>
            Mark done
          </Button>
        </div>
      ) : null}

      {linkOpen ? (
        <LinkActivityModal
          projectId={projectId}
          issueId={issueId}
          linkedShas={new Set(items.map((item) => item.external_id.toLowerCase()))}
          defaultMoveToReview={Boolean(onSendToReview) && !inReview && !isDone}
          onSendToReview={!inReview && !isDone ? onSendToReview : undefined}
          onClose={() => setLinkOpen(false)}
        />
      ) : null}
    </section>
  );
}

function LinkActivityModal({
  projectId,
  issueId,
  linkedShas,
  defaultMoveToReview,
  onSendToReview,
  onClose,
}: {
  projectId: number;
  issueId: number;
  linkedShas: Set<string>;
  defaultMoveToReview: boolean;
  onSendToReview?: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [repositoryId, setRepositoryId] = useState<number | "">("");
  const [branch, setBranch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [commitItems, setCommitItems] = useState<GitHubCommit[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [moveToReview, setMoveToReview] = useState(defaultMoveToReview);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const projectQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<ProjectGitLink[]>("/projects"),
  });
  const project = (projectQuery.data ?? []).find((item) => item.id === projectId);

  const repos = useQuery({
    queryKey: ["github-repositories", "enabled"],
    queryFn: () => api.get<GitHubRepository[]>("/github/repositories?enabled=true"),
  });

  const projectRepo = matchProjectRepository(repos.data ?? [], project);
  const projectHasGitLink = Boolean(
    project?.github_repository_id || project?.github_url || project?.github_repository_full_name,
  );

  useEffect(() => {
    if (typeof repositoryId === "number" || !projectRepo) return;
    setRepositoryId(projectRepo.id);
  }, [projectRepo, repositoryId]);

  const selectedRepo = (repos.data ?? []).find((repo) => repo.id === repositoryId);
  const branches = useQuery({
    queryKey: ["github-branches", repositoryId],
    queryFn: () => api.get<GitHubBranchList>(`/github/repositories/${repositoryId}/branches`),
    enabled: typeof repositoryId === "number",
  });

  useEffect(() => {
    if (!branches.data) return;
    setBranch((current) => {
      if (current && branches.data.items.some((item) => item.name === current)) return current;
      return branches.data.default_branch || branches.data.items[0]?.name || "";
    });
  }, [repositoryId, branches.data]);

  const commits = useQuery({
    queryKey: ["github-commits", repositoryId, branch, page],
    queryFn: () =>
      api.get<GitHubCommitList>(
        `/github/repositories/${repositoryId}/commits?page=${page}&per_page=30&ref=${encodeURIComponent(branch)}`,
      ),
    enabled: typeof repositoryId === "number" && Boolean(branch),
  });

  useEffect(() => {
    if (!commits.data) return;
    setHasMore(commits.data.has_more);
    setCommitItems((current) => {
      const incoming = commits.data.items;
      if (page === 1) return incoming;
      const seen = new Set(current.map((item) => item.sha));
      return [...current, ...incoming.filter((item) => !seen.has(item.sha))];
    });
  }, [commits.data, page]);

  const linkMutation = useMutation({
    mutationFn: () =>
      api.post(`/projects/${projectId}/issues/${issueId}/development-activities`, {
        repository_id: repositoryId,
        shas: [...selected],
        ref: branch || undefined,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["issue-dev-activity", projectId, issueId] });
      await queryClient.invalidateQueries({ queryKey: ["project-issues", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["issue", projectId, issueId] });
      await queryClient.invalidateQueries({ queryKey: ["project-board", projectId] });
      if (moveToReview && onSendToReview) onSendToReview();
      toast.success("Commits linked");
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const available = useMemo(
    () => commitItems.filter((item) => !isShaLinked(item.sha, linkedShas)),
    [commitItems, linkedShas],
  );

  function resetRepo(nextId: number | "") {
    setRepositoryId(nextId);
    setBranch("");
    setSelected(new Set());
    setCommitItems([]);
    setPage(1);
    setHasMore(false);
  }

  function toggle(sha: string, disabled: boolean) {
    if (disabled) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(sha)) next.delete(sha);
      else next.add(sha);
      return next;
    });
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
        <div
          className="max-h-[min(90vh,720px)] w-full max-w-lg overflow-y-auto rounded-xl border border-gray-200 bg-white p-5 shadow-xl outline-none"
          role="dialog"
          aria-modal="true"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-gray-900">Link development activity</h2>
              <p className="mt-0.5 text-xs text-gray-500">
                {projectRepo
                  ? "Using this project's GitHub repository. Select a branch, then pick commits."
                  : "Choose a repository and branch, then select commits. Duplicate SHAs for this issue are blocked."}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {(repos.data ?? []).length === 0 && !repos.isLoading ? (
            <p className="text-sm text-gray-500">
              No GitHub repositories are enabled. An admin can enable them under Integrations.
            </p>
          ) : (
            <div className="space-y-3">
              {projectRepo ? (
                <div>
                  <p className="text-xs font-medium text-gray-600">Repository</p>
                  <p className="mt-1 text-sm font-medium text-gray-900">
                    {projectRepo.full_name}
                    {projectRepo.private ? " (private)" : ""}
                  </p>
                  <p className="mt-0.5 text-[11px] text-gray-400">Linked on the project page</p>
                </div>
              ) : (
                <label className="block text-xs font-medium text-gray-600">
                  Repository
                  <Select
                    className="mt-1"
                    value={repositoryId === "" ? "" : String(repositoryId)}
                    onChange={(event) => {
                      const value = event.target.value;
                      resetRepo(value ? Number(value) : "");
                    }}
                  >
                    <option value="">Select a repository</option>
                    {(repos.data ?? []).map((repo) => (
                      <option key={repo.id} value={repo.id}>
                        {repo.full_name}
                        {repo.private ? " (private)" : ""}
                      </option>
                    ))}
                  </Select>
                  <span className="mt-1 block text-[11px] font-normal text-gray-400">
                    {projectHasGitLink
                      ? `This project's GitHub link (${githubDisplayLabel(project?.github_url) || project?.github_repository_full_name || "configured"}) is not in the enabled repositories.`
                      : "Link a GitHub repository on the project page to skip this step."}
                  </span>
                </label>
              )}

              {typeof repositoryId === "number" ? (
                <label className="block text-xs font-medium text-gray-600">
                  Branch
                  <Select
                    className="mt-1"
                    value={branch}
                    disabled={branches.isLoading || (branches.data?.items.length ?? 0) === 0}
                    onChange={(event) => {
                      setBranch(event.target.value);
                      setSelected(new Set());
                      setCommitItems([]);
                      setPage(1);
                      setHasMore(false);
                    }}
                  >
                    {branches.isLoading ? <option value="">Loading branches…</option> : null}
                    {!branches.isLoading && (branches.data?.items.length ?? 0) === 0 ? (
                      <option value="">No branches found</option>
                    ) : null}
                    {(branches.data?.items ?? []).map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name}
                        {item.is_default ? " (default)" : ""}
                        {item.protected ? " · protected" : ""}
                      </option>
                    ))}
                  </Select>
                </label>
              ) : null}

              {branches.isError ? (
                <p className="text-sm text-danger">Could not load branches for this repository.</p>
              ) : null}
              {commits.isError ? (
                <p className="text-sm text-danger">Could not load commits for {branch || "this branch"}.</p>
              ) : null}

              {typeof repositoryId !== "number" ? (
                <p className="text-sm text-gray-500">Select a repository to load branches and commits.</p>
              ) : !branch || (commits.isLoading && page === 1) ? (
                <p className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {branches.isLoading ? "Loading branches…" : "Loading commits…"}
                </p>
              ) : commitItems.length === 0 ? (
                <p className="text-sm text-gray-500">
                  No commits found on {branch || selectedRepo?.default_branch || "this branch"}.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-gray-100 p-1">
                    {commitItems.map((item) => {
                      const linked = isShaLinked(item.sha, linkedShas);
                      const checked = selected.has(item.sha);
                      return (
                        <label
                          key={item.sha}
                          className={cn(
                            "flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 text-sm",
                            linked ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50",
                          )}
                        >
                          <NativeInput
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            disabled={linked}
                            onChange={() => toggle(item.sha, linked)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-gray-900">{item.title}</span>
                            <span className="mt-0.5 block text-xs text-gray-500">
                              <span className="font-mono">{shortSha(item.sha)}</span>
                              {item.author_login || item.author_name
                                ? ` · ${item.author_login || item.author_name}`
                                : ""}
                              {item.occurred_at ? ` · ${new Date(item.occurred_at).toLocaleString()}` : ""}
                              {linked ? " · already linked" : ""}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {hasMore ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={commits.isFetching}
                      onClick={() => setPage((current) => current + 1)}
                    >
                      {commits.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Load more commits
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {onSendToReview ? (
            <label className="mt-4 flex items-start gap-2 text-sm text-gray-700">
              <NativeInput
                type="checkbox"
                className="mt-0.5"
                checked={moveToReview}
                onChange={(event) => setMoveToReview(event.target.checked)}
              />
              <span>Also send this issue to In review after linking</span>
            </label>
          ) : null}

          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={selected.size === 0 || linkMutation.isPending || typeof repositoryId !== "number"}
              onClick={() => linkMutation.mutate()}
            >
              {linkMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Link {selected.size || ""} {selected.size === 1 ? "commit" : "commits"}
            </Button>
          </div>
          {available.length === 0 && commitItems.length > 0 ? (
            <p className="mt-2 text-xs text-gray-400">All listed commits are already linked to this issue.</p>
          ) : null}
        </div>
    </div>,
    document.body,
  );
}
