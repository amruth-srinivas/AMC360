import type { BadgeVariant } from "../components/ui/badge";

export type ProjectStatus = "active" | "on_hold" | "completed" | "cancelled";

export const PROJECT_STATUS: Record<ProjectStatus, { label: string; tone: BadgeVariant; color: string }> = {
  active: { label: "Active", tone: "success", color: "#2f8f5b" },
  on_hold: { label: "At risk", tone: "warning", color: "#d99a1e" },
  completed: { label: "Completed", tone: "neutral", color: "#94a3b8" },
  cancelled: { label: "Overdue", tone: "danger", color: "#c8453b" },
};

export function projectStatus(status: string | undefined) {
  return PROJECT_STATUS[status as ProjectStatus] ?? { label: status ?? "—", tone: "neutral" as const, color: "#94a3b8" };
}
