import { z } from "zod";

export const contactPersonSchema = z.object({
  name: z.string().optional(),
  designation: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
});

export const projectSchema = z
  .object({
    project_no: z.string().min(1, "Project No is required"),
    name: z.string().min(2, "Name is required"),
    client_name: z.string().min(2, "Client company is required"),
    customer_name: z.string().min(1, "Customer name is required"),
    details: z.string().optional().or(z.literal("")),
    company_address: z.string().min(1, "Company address is required"),
    status: z.enum(["active", "on_hold", "completed", "cancelled"]),
    team_lead_id: z.number().optional(),
    team_lead_ids: z.array(z.number()),
    member_ids: z.array(z.number()),
    contact_persons: z.array(contactPersonSchema),
    github_url: z.string().max(500).optional().or(z.literal("")),
    github_repository_id: z.number().optional(),
  })
  .superRefine((data, ctx) => {
    const filledContacts = data.contact_persons.filter((person) => person.name?.trim());
    if (filledContacts.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Add at least one contact person",
        path: ["contact_persons"],
      });
    }
  });

export type ProjectFormValues = z.infer<typeof projectSchema>;

export type ProjectLeadSummary = {
  id: number;
  name: string;
  email?: string | null;
  designation?: string | null;
};

export type ProjectFormRecord = {
  id: number;
  project_no: string;
  name: string;
  client_name: string;
  customer_name: string | null;
  details: string | null;
  company_address: string | null;
  status: ProjectFormValues["status"];
  team_lead_id: number | null;
  team_lead?: ProjectLeadSummary | null;
  team_lead_ids?: number[];
  team_leads?: ProjectLeadSummary[];
  member_ids: number[];
  contact_persons: Array<{
    name: string;
    designation?: string | null;
    email?: string | null;
    phone?: string | null;
  }>;
  github_url?: string | null;
  github_repository_id?: number | null;
};

export function projectLeadIds(project: {
  team_lead_id?: number | null;
  team_lead_ids?: number[] | null;
}): number[] {
  if (project.team_lead_ids && project.team_lead_ids.length > 0) {
    return project.team_lead_ids;
  }
  return project.team_lead_id != null ? [project.team_lead_id] : [];
}

export function projectLeads<T extends ProjectLeadSummary>(project: {
  team_lead?: T | null;
  team_leads?: T[] | null;
}): T[] {
  if (project.team_leads && project.team_leads.length > 0) return project.team_leads;
  return project.team_lead ? [project.team_lead] : [];
}

export function isProjectLead(
  project: { team_lead_id?: number | null; team_lead_ids?: number[] | null },
  userId: number | null | undefined,
): boolean {
  if (userId == null) return false;
  return projectLeadIds(project).includes(userId);
}

export function formatTeamLeadNames(project: {
  team_lead?: { name: string } | null;
  team_leads?: Array<{ name: string }> | null;
}): string {
  const names = projectLeads(project).map((lead) => lead.name);
  return names.length ? names.join(", ") : "Unassigned";
}

export function projectToFormValues(project: ProjectFormRecord): ProjectFormValues {
  const leadIds = projectLeadIds(project);
  const leadSet = new Set(leadIds);
  return {
    project_no: project.project_no,
    name: project.name,
    client_name: project.client_name,
    customer_name: project.customer_name ?? "",
    details: project.details ?? "",
    company_address: project.company_address ?? "",
    status: project.status,
    team_lead_id: leadIds[0],
    team_lead_ids: leadIds,
    member_ids: (project.member_ids ?? []).filter((id) => !leadSet.has(id)),
    contact_persons:
      project.contact_persons?.length > 0
        ? project.contact_persons.map((person) => ({
            name: person.name,
            designation: person.designation ?? "",
            email: person.email ?? "",
            phone: person.phone ?? "",
          }))
        : [{ name: "", designation: "", email: "", phone: "" }],
    github_url: project.github_url ?? "",
    github_repository_id: project.github_repository_id ?? undefined,
  };
}

export function buildProjectFormData(values: ProjectFormValues) {
  const data = new FormData();
  const contactPersons = values.contact_persons
    .filter((person) => person.name?.trim())
    .map((person) => ({
      name: person.name!.trim(),
      designation: person.designation || null,
      email: person.email || null,
      phone: person.phone || null,
    }));

  data.append("project_no", values.project_no);
  data.append("name", values.name);
  data.append("client_name", values.client_name);
  data.append("customer_name", values.customer_name);
  data.append("details", values.details ?? "");
  data.append("company_address", values.company_address);
  data.append("status", values.status);

  const leadIds = Array.from(
    new Set([
      ...(values.team_lead_ids ?? []),
      ...(values.team_lead_id ? [values.team_lead_id] : []),
    ]),
  );
  const memberIds = Array.from(new Set([...(values.member_ids ?? []), ...leadIds]));

  if (leadIds[0]) {
    data.append("team_lead_id", String(leadIds[0]));
  } else {
    data.append("team_lead_id", "");
  }
  data.append("team_lead_ids", JSON.stringify(leadIds));
  data.append("member_ids", JSON.stringify(memberIds));
  data.append("contact_persons", JSON.stringify(contactPersons));
  data.append("github_url", values.github_url?.trim() ?? "");
  if (values.github_repository_id) {
    data.append("github_repository_id", String(values.github_repository_id));
  }
  return data;
}

export function githubDisplayLabel(url: string | null | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    const path = parsed.pathname.replace(/^\/+|\/+$/g, "");
    return path || parsed.host;
  } catch {
    return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  }
}
