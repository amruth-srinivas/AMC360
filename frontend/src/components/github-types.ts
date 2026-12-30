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

export type GitHubCommit = {
  sha: string;
  title: string;
  message: string;
  author_name: string | null;
  author_email: string | null;
  author_login: string | null;
  occurred_at: string | null;
  html_url: string | null;
  repository_id: number;
  repository_full_name: string;
  ref: string | null;
};

export type GitHubIssue = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  labels: string[];
  author_login: string | null;
  created_at: string | null;
  imported: boolean;
};

export type GitHubIssueList = {
  items: GitHubIssue[];
  repository_full_name: string;
  page: number;
  per_page: number;
  has_more: boolean;
};

export type GitHubCommitList = {
  items: GitHubCommit[];
  page: number;
  per_page: number;
  has_more: boolean;
  ref: string | null;
};

export type GitHubBranch = {
  name: string;
  sha: string | null;
  protected: boolean;
  is_default: boolean;
};

export type GitHubBranchList = {
  items: GitHubBranch[];
  default_branch: string | null;
};

export type DevelopmentActivity = {
  id: number;
  issue_id: number;
  type: "commit";
  github_repository_id: number | null;
  repository_full_name: string | null;
  repository_html_url: string | null;
  external_id: string;
  title: string;
  description: string | null;
  author_name: string | null;
  author_email: string | null;
  author_login: string | null;
  url: string | null;
  occurred_at: string | null;
  metadata: Record<string, unknown>;
  linked_by: number;
  created_at: string;
};
