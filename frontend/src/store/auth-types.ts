export type AppRole = "admin" | "team_lead" | "team_member";

export type PresenceStatus =
  | "available"
  | "busy"
  | "do_not_disturb"
  | "be_right_back"
  | "away"
  | "offline";

export type CurrentUser = {
  id: number;
  name: string;
  employee_id?: string | null;
  email: string;
  phone?: string | null;
  designation?: string | null;
  role: AppRole;
  is_active: boolean;
  created_at: string;
  has_avatar?: boolean;
  status_presence?: PresenceStatus;
  status_message?: string | null;
  linkedin_url?: string | null;
  github_url?: string | null;
  website_url?: string | null;
  bio?: string | null;
  birthday?: string | null;
  has_seen_issues_tour?: boolean;
};
