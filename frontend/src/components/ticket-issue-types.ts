export const TICKET_ISSUE_TYPES = [
  { value: "application_crash", label: "Application crashes" },
  { value: "service_interruption", label: "Service interruptions" },
  { value: "el_image_retrieval_failure", label: "EL image retrieval failures" },
  { value: "slow_image_loading", label: "Slow image loading" },
  { value: "database_issue", label: "Database issues" },
  { value: "integration_issue", label: "Integration issues" },
  { value: "access_functional_issue", label: "Access and functional issues" },
  { value: "authentication_authorization_issue", label: "Authentication and Authorization issues" },
  { value: "ui_functionality_error", label: "UI functionality errors" },
  { value: "data_corruption", label: "Data corruption" },
  { value: "db_indexing_problem", label: "DB indexing problems" },
  { value: "file_storage_issue", label: "File Storage issues" },
  { value: "network_related_issue", label: "Network related issues" },
] as const;

export type TicketIssueType = (typeof TICKET_ISSUE_TYPES)[number]["value"];

function formatLabel(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function issueTypeLabelFromValue(value?: string | null) {
  const match = TICKET_ISSUE_TYPES.find((item) => item.value === value);
  return match?.label ?? formatLabel(value ?? "other");
}
