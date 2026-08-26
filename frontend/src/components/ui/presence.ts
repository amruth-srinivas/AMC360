import type { PresenceStatus } from "../../store/auth-types";

export const PRESENCE_OPTIONS: Array<{
  value: PresenceStatus;
  label: string;
  description: string;
  dotClass: string;
}> = [
  {
    value: "available",
    label: "Available",
    description: "Ready to chat",
    dotClass: "bg-emerald-500",
  },
  {
    value: "busy",
    label: "Busy",
    description: "Do not interrupt unless urgent",
    dotClass: "bg-rose-500",
  },
  {
    value: "do_not_disturb",
    label: "Do not disturb",
    description: "Notifications muted",
    dotClass: "bg-rose-700",
  },
  {
    value: "be_right_back",
    label: "Be right back",
    description: "Stepping away briefly",
    dotClass: "bg-amber-400",
  },
  {
    value: "away",
    label: "Away",
    description: "Not at desk",
    dotClass: "bg-amber-500",
  },
  {
    value: "offline",
    label: "Appear offline",
    description: "Hide availability",
    dotClass: "bg-gray-400",
  },
];

export function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return parts[0]?.charAt(0).toUpperCase() ?? "?";
}

export function presenceMeta(status?: PresenceStatus | null) {
  return PRESENCE_OPTIONS.find((item) => item.value === status) ?? PRESENCE_OPTIONS[0];
}
