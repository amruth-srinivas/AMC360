import { DateInput, NativeInput } from "../components/ui/controls";
import { Column } from "primereact/column";
import { ProjectFormFields, reportInvalid } from "../components/project-form";
import { Drawer } from "../components/ui/dialog";
import { FormSection } from "../components/ui/form-field";
import { SelectButton } from "primereact/selectbutton";
import { SearchInput } from "../components/ui/input";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { TabMenu } from "primereact/tabmenu";
import { FormatChatMessage } from "../components/format-chat-message";
import { FormattedTextarea } from "../components/formatted-textarea";
import { ConfirmDialog, FormDialog } from "../components/ui/dialog";
import { EmptyState, PageHeader as BasePageHeader, Section } from "../components/ui/card";
import { BarChart, CHART_COLORS, type Slice } from "../components/ui/charts";
import { projectStatus } from "../lib/project-status";
import { stripFormatting } from "../lib/rich-text";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { useForm, useFieldArray, Controller, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ClipboardList,
  FolderKanban,
  ShieldCheck,
  Ticket,
  UserPlus,
  Pencil,
  Trash2,
  User,
  IdCard,
  Mail,
  Phone,
  Briefcase,
  Shield,
  Lock,
  Building2,
  Hash,
  MapPin,
  FileText,
  Github,
  Plus,
  X,
  Eye,
  Download,
  Upload,
  ArrowRight,
  ArrowLeft,
  Users,
} from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "../components/ui/toast";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "../components/ui/dialog";

import { Badge } from "../components/ui/badge";
import { UserAvatar } from "../components/ui/avatar";
import { Button, IconButton } from "../components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { FormField, IconInput } from "../components/ui/form-field";
import { Input, PasswordInput, Select, Textarea } from "../components/ui/input";
import { Backdrop } from "../components/ui/dialog";
import { BrandCrest, BrandWordmark } from "../components/brand-mark";
import { Dither } from "../components/ui/dither";
import {
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Table,
  TableActions,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableIconButton,
  TableRow,
} from "../components/ui/table";
import { api } from "../lib/api";
import { cn, formatDate, formatDay } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { ProjectCalendarPanel } from "../components/project-calendar";
import { ProjectReportLibrary } from "../components/project-report-library";
import type { ReportType } from "../components/project-report-library";
import {
  DocxPreviewPane,
  isDocxDocument,
  isImageDocument,
  isLegacyDocDocument,
  isPptxDocument,
  isPreviewableDocument,
  isTextDocument,
  needsArrayBufferPreview,
  PptxPreviewPane,
  TextPreviewPane,
} from "../components/pptx-preview-pane";
import { TicketDetailPanel, type MaintenanceTicket } from "../components/ticket-detail-panel";
import { TICKET_ISSUE_TYPES, issueTypeLabelFromValue } from "../components/ticket-issue-types";
import { ProjectTicketsPanel } from "../components/project-tickets-panel";
import { ProjectIssuesPanel } from "../components/project-issues-panel";
import { ProjectReleasesPanel } from "../components/project-releases-panel";

import { ProjectEditDrawer } from "../components/project-edit-drawer";
import {
  githubDisplayLabel,
  isProjectLead,
  projectLeadIds,
  projectLeads,
} from "../lib/project-form";

type ContactPerson = {
  name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
};

type ProjectDocument = {
  id: number;
  project_id: number;
  category: ProjectDocumentCategory;
  title: string | null;
  filename: string;
  object_key: string;
  content_type: string | null;
  url: string | null;
  created_at: string;
};

type ProjectDocumentCategory =
  | "amc_terms"
  | "sow"
  | "contract"
  | "technical"
  | "invoice"
  | "other";

type PendingProjectDocument = {
  localId: string;
  category: ProjectDocumentCategory;
  title: string;
  file: File;
};

type ProjectUserSummary = {
  id: number;
  name: string;
  email: string;
  designation: string | null;
  role: string;
  has_avatar?: boolean;
};

type Project = {
  id: number;
  project_no: string;
  name: string;
  client_name: string;
  customer_name: string | null;
  details: string | null;
  contact_persons: ContactPerson[];
  company_address: string | null;
  status: "active" | "on_hold" | "completed" | "cancelled";
  amc_terms_object_key: string | null;
  amc_terms_filename: string | null;
  amc_terms_url: string | null;
  team_lead_id: number | null;
  team_lead?: ProjectUserSummary | null;
  team_lead_ids?: number[];
  team_leads?: ProjectUserSummary[];
  is_managed_project?: boolean;
  member_ids: number[];
  members?: ProjectUserSummary[];
  documents?: ProjectDocument[];
  github_url?: string | null;
  github_repository_id?: number | null;
  github_repository_full_name?: string | null;
};

const DOCUMENT_CATEGORIES: Array<{ value: ProjectDocumentCategory; label: string }> = [
  { value: "amc_terms", label: "AMC Terms" },
  { value: "sow", label: "Scope of Work" },
  { value: "contract", label: "Contract" },
  { value: "technical", label: "Technical" },
  { value: "invoice", label: "Invoice" },
  { value: "other", label: "Other" },
];

function documentCategoryLabel(category: string) {
  return DOCUMENT_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

type TicketRow = MaintenanceTicket;

type ReportRow = {
  id: number;
  project_id: number;
  period: string;
  template_id: number;
  status: string;
  created_at: string;
  comments?: string | null;
};

type ApprovalRow = {
  id: number;
  entity_type: string;
  entity_id: number;
  status: string;
  comment?: string | null;
};

type EventRow = {
  id: number;
  title: string;
  description?: string | null;
  start_at?: string;
  end_at?: string;
  due_date: string;
  status: string;
  type: string;
  event_type_id?: number | null;
  project_id?: number | null;
  color?: string | null;
  meeting_link?: string | null;
  is_milestone?: boolean;
  milestones?: Array<{ id: string; title: string; done: boolean; created_at?: string }>;
  owner_id?: number;
  created_at?: string;
  updated_at?: string;
};

const loginSchema = z.object({
  identifier: z.string().min(1, "Email or Employee ID is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const userSchema = z.object({
  name: z.string().min(2, "Name is required"),
  employee_id: z.string().min(1, "Employee ID is required"),
  email: z.string().email("Enter a valid email"),
  phone: z.string().min(10, "Phone must be at least 10 digits"),
  designation: z.string().optional().or(z.literal("")),
      birthday: z.string().optional().or(z.literal("")),
  role: z.enum(["admin", "team_lead", "team_member", "intern"]),
  mentor_id: z.string().optional(),
  project_ids: z.array(z.number()).optional(),
  password: z
    .string()
    .refine((value) => value.length === 0 || value.length >= 8, {
      message: "Password must be at least 8 characters",
    }),
}).superRefine((values, ctx) => {
  if (values.role === "intern") {
    if (!values.mentor_id) {
      ctx.addIssue({ code: "custom", path: ["mentor_id"], message: "Choose a mentor" });
    }
    if (!values.project_ids?.length) {
      ctx.addIssue({ code: "custom", path: ["project_ids"], message: "Assign at least one project" });
    }
    return;
  }
  if ((values.designation ?? "").trim().length < 2) {
    ctx.addIssue({ code: "custom", path: ["designation"], message: "Designation is required" });
  }
});

const contactPersonSchema = z.object({
  name: z.string().optional(),
  designation: z.string().optional(),
  email: z.union([z.literal(""), z.string().email("Invalid email")]).optional(),
  phone: z.string().optional(),
});

const projectSchema = z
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
  })
  .superRefine((data, ctx) => {
    const filledContacts = data.contact_persons.filter((person) => person.name?.trim());
    if (filledContacts.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Add at least one point of contact",
        path: ["contact_persons"],
      });
    }
  });

const templateSchema = z.object({
  name: z.string().min(2),
  type: z.enum(["uptime", "patches", "health_check", "log_monitoring", "performance"]),
});

const reportSchema = z.object({
  template_id: z.coerce.number(),
  project_id: z.coerce.number(),
  period: z.string().min(2),
  data_json: z.string().min(2),
});

const ticketSchema = z.object({
  project_id: z.coerce.number(),
  issue_type: z.enum([
    "application_crash",
    "service_interruption",
    "el_image_retrieval_failure",
    "slow_image_loading",
    "database_issue",
    "integration_issue",
    "access_functional_issue",
    "authentication_authorization_issue",
    "ui_functionality_error",
    "data_corruption",
    "db_indexing_problem",
    "file_storage_issue",
    "network_related_issue",
  ]),
  priority: z.enum(["P1", "P2", "P3"]),
  title: z.string().min(2),
  description: z.string().min(2),
  details: z.string().optional(),
  source: z.enum(["email", "manual"]),
  reported_on: z.string().optional(),
});

/** Adapts react-hook-form `register` output for the shared inputs, which forward native events when uncontrolled. */
function bind<T extends { onChange: unknown }>(field: T) {
  return field as unknown as Omit<T, "onChange"> & { onChange: (value: string) => void };
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <FormField label={label} error={error}>
      {children}
    </FormField>
  );
}

function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  index?: number;
}) {
  return <BasePageHeader title={title} description={description} actions={action} />;
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="ui-card-title mb-3">{children}</h2>;
}

function FormPanel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden p-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function DataPanel({
  title,
  description,
  count,
  children,
}: {
  title: string;
  description?: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden p-0">
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>{title}</CardTitle>
            {count !== undefined ? <span className="ui-count">{count}</span> : null}
          </div>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
      </CardHeader>
      <div>{children}</div>
    </Card>
  );
}

function formatLabel(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function ListItem({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded border border-gray-200 bg-[var(--ui-subtle)] px-4 py-3 ${className ?? ""}`}>
      {children}
    </div>
  );
}

function ticketStatusVariant(status: TicketRow["status"]): "danger" | "info" | "success" | "neutral" | "warning" {
  if (status === "open") return "danger";
  if (status === "in_progress") return "info";
  if (status === "in_review") return "warning";
  if (status === "resolved") return "success";
  return "neutral";
}

function priorityVariant(priority: TicketRow["priority"]): "danger" | "warning" | "neutral" {
  if (priority === "P1") return "danger";
  if (priority === "P2") return "warning";
  return "neutral";
}

function approvalVariant(status: string): "warning" | "success" | "neutral" | "danger" {
  if (status === "pending") return "warning";
  if (status === "approved") return "success";
  if (status === "rejected") return "danger";
  return "neutral";
}

function ApprovalsTable({
  rows,
  pending,
  loading,
  allowRevise,
  empty,
  onDecide,
}: {
  rows: ApprovalRow[];
  pending: boolean;
  loading?: boolean;
  allowRevise?: boolean;
  empty: string;
  onDecide: (decision: { id: number; approved: boolean }) => void;
}) {
  return (
    <DataTable
      value={rows}
      dataKey="id"
      rowHover
      loading={loading}
      paginator={rows.length > 20}
      rows={20}
      emptyMessage={loading ? " " : <EmptyState icon="pi pi-verified" text={empty} />}
    >
      <Column field="entity_type" header="Request" sortable body={(item: ApprovalRow) => <span className="font-medium text-gray-900">{formatLabel(item.entity_type)}</span>} />
      <Column field="entity_id" header="Reference" sortable body={(item: ApprovalRow) => <span className="font-mono text-xs text-gray-600">#{item.entity_id}</span>} />
      <Column field="status" header="Status" sortable body={(item: ApprovalRow) => <Badge variant={approvalVariant(item.status)} format>{item.status}</Badge>} />
      <Column
        header="Decision"
        align="right"
        body={(item: ApprovalRow) =>
          item.status === "pending" || allowRevise ? (
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" disabled={pending} onClick={() => onDecide({ id: item.id, approved: false })}>
                Reject
              </Button>
              <Button size="sm" icon="pi pi-check" disabled={pending} onClick={() => onDecide({ id: item.id, approved: true })}>
                Approve
              </Button>
            </div>
          ) : (
            <span className="text-gray-400">—</span>
          )
        }
      />
    </DataTable>
  );
}

function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<Project[]>("/projects"),
  });
}

function useTickets(enabled = true) {
  return useQuery({
    queryKey: ["tickets"],
    queryFn: () => api.get<TicketRow[]>("/tickets"),
    enabled,
  });
}

function useReports(enabled = true) {
  return useQuery({
    queryKey: ["reports"],
    queryFn: () => api.get<ReportRow[]>("/reports"),
    enabled,
  });
}

function useApprovals(enabled = true) {
  return useQuery({
    queryKey: ["approvals"],
    queryFn: () => api.get<ApprovalRow[]>("/approvals"),
    enabled,
  });
}

export function LoginPage() {
  const { login } = useAuth();
  const [authError, setAuthError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: "", password: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setAuthError(null);
    try {
      await login(values.identifier.trim(), values.password);
      toast.success("Signed in successfully");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to sign in. Check your credentials.";
      setAuthError(
        message.includes("401") || message.toLowerCase().includes("invalid")
          ? "Invalid email / employee ID or password"
          : message,
      );
    }
  });

  return (
    <div className="flex min-h-screen w-full bg-[#f7f8fa]">
      <aside className="login-aside relative isolate hidden min-h-screen flex-col items-center overflow-hidden px-12 py-10 text-center lg:flex lg:w-[60%] xl:px-16">
        <div className="login-backdrop absolute inset-0" aria-hidden>
          <Dither
            pattern="horizon"
            colors={["#1d4ed8", "#60a5fa", "#eff6ff"]}
            intensity={1.15}
            speed={0.4}
            dotSize={2}
            fps={30}
            interactive
          />
        </div>
        <div className="login-veil pointer-events-none absolute inset-0" aria-hidden />

        <div className="relative flex max-w-xl flex-1 flex-col items-center justify-center py-10">
          <BrandCrest className="w-[min(300px,78%,44vh)] mix-blend-screen" />
          <p className="mt-10 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#bfdbfe]">
            Project and AMC management
          </p>
          <h1 className="mt-3 max-w-md text-[32px] font-semibold leading-[1.2] tracking-tight text-white">
            One system of record for delivery and maintenance.
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#d5deea]">
            Manage projects, annual maintenance contracts, service schedules, reports and approvals from a single workspace.
          </p>
        </div>

        <p className="relative text-xs text-[#8ea0b8]">© {new Date().getFullYear()} Chronos</p>
      </aside>

      <main className="login-form flex min-h-screen w-full flex-col lg:w-[40%]">
        <div className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="w-full max-w-[380px] rounded-md border border-[#e6e8ee] bg-white px-8 py-9 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-8 lg:hidden">
              <BrandWordmark size="md" />
            </div>
            <h2 className="text-[22px] font-semibold tracking-tight text-gray-900">Sign in</h2>
            <p className="mt-1.5 text-sm text-gray-500">Use your work email or employee ID.</p>

            <form className="mt-7 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
              {authError ? <Message severity="error" text={authError} className="w-full" /> : null}
              <FormField label="Email or employee ID" error={form.formState.errors.identifier?.message}>
                <Controller
                  control={form.control}
                  name="identifier"
                  render={({ field }) => <Input placeholder="name@company.com or EMP-001" autoComplete="username" autoFocus {...field} />}
                />
              </FormField>
              <FormField label="Password" error={form.formState.errors.password?.message}>
                <Controller
                  control={form.control}
                  name="password"
                  render={({ field }) => <PasswordInput placeholder="Enter your password" autoComplete="current-password" {...field} />}
                />
              </FormField>
              <Button type="submit" size="lg" className="mt-2 w-full" loading={form.formState.isSubmitting}>
                Sign in
              </Button>
            </form>
          </div>
        </div>
        <p className="flex items-center justify-center gap-2 px-6 py-5 text-xs text-gray-400">
          <i className="pi pi-lock text-[11px]" aria-hidden />
          Access is restricted to authorised personnel.
        </p>
      </main>
    </div>
  );
}

export { ProjectsPage } from "../components/projects-page";

export function ProjectDetailPage() {
  const { id } = useParams();
  const projectId = Number(id);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const projects = useProjects();
  const isIntern = user?.role === "intern";
  const reports = useReports(!isIntern);
  const tickets = useTickets(!isIntern);
  const approvals = useApprovals(!isIntern);
  const projectEventsQuery = useQuery({
    queryKey: ["calendar", projectId],
    queryFn: () => api.get<EventRow[]>(`/calendar?project_id=${projectId}`),
    enabled: !isIntern && Number.isFinite(projectId) && projectId > 0,
  });
  const reportTypesQuery = useQuery({
    queryKey: ["project-report-types", projectId],
    queryFn: () => api.get<ReportType[]>(`/projects/${projectId}/report-types`),
    enabled: !isIntern && Number.isFinite(projectId) && projectId > 0,
  });

  type ProjectTab = "details" | "tickets" | "reports" | "calendar" | "approvals" | "issues" | "releases";
  const [activeTab, setActiveTab] = useState<ProjectTab>(() => {
    const tab = new URLSearchParams(location.search).get("tab");
    if (user?.role === "intern") return tab === "issues" ? "issues" : "details";
    if (location.pathname.includes("/releases")) return "releases";
    if (
      tab === "tickets" ||
      tab === "reports" ||
      tab === "calendar" ||
      tab === "approvals" ||
      tab === "issues" ||
      tab === "releases"
    ) {
      return tab;
    }
    return "details";
  });
  const [issuesFocusId, setIssuesFocusId] = useState<number | null>(() => {
    const issue = Number(new URLSearchParams(location.search).get("issue"));
    return Number.isFinite(issue) && issue > 0 ? issue : null;
  });
  const [reportsFocusFolderId, setReportsFocusFolderId] = useState<number | null>(null);
  const [managedConfirmOpen, setManagedConfirmOpen] = useState(false);
  const [managedPassword, setManagedPassword] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    filename: string;
    contentType: string | null;
    blobUrl: string;
    arrayBuffer?: ArrayBuffer;
  } | null>(null);

  const project = (projects.data ?? []).find((item) => item.id === projectId);
  const teamLeads = project ? projectLeads(project) : [];
  const leadIdSet = new Set(project ? projectLeadIds(project) : []);
  const members = (project?.members ?? []).filter((member) => !leadIdSet.has(member.id));
  const contacts = (project?.contact_persons ?? []).filter((person) => person.name?.trim());
  const documents = project?.documents ?? [];

  const projectTickets = (tickets.data ?? []).filter((item) => item.project_id === projectId);
  const projectReports = (reports.data ?? []).filter((item) => item.project_id === projectId);
  const projectEvents = projectEventsQuery.data ?? [];
  const reportLibraryTypes = reportTypesQuery.data ?? [];
  const reportLibraryDocs = reportLibraryTypes.reduce(
    (sum, item) => sum + (item.documents?.length ?? 0),
    0,
  );
  const canManageReports =
    user?.role === "admin" || Boolean(project && isProjectLead(project, user?.id));
  const reportIds = new Set(projectReports.map((item) => item.id));
  const ticketIds = new Set(projectTickets.map((item) => item.id));
  const projectApprovals = (approvals.data ?? []).filter((item) => {
    if (item.entity_type === "report_submission") return reportIds.has(item.entity_id);
    if (item.entity_type === "rca_document" || item.entity_type === "ticket") {
      return ticketIds.has(item.entity_id);
    }
    return false;
  });

  const approvalMutation = useMutation({
    mutationFn: ({ id: approvalId, approved }: { id: number; approved: boolean }) =>
      api.post(`/approvals/${approvalId}/decision`, { approved }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["approvals"] });
      toast.success("Decision saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const canEnableProjectManagement = user?.role === "admin" && !project?.is_managed_project;
  const canEditProject =
    user?.role === "admin" ||
    (user?.role === "team_lead" && Boolean(project && isProjectLead(project, user.id)));
  const hasProjectManagement =
    Boolean(project?.is_managed_project) || project?.status === "active";
  const showReleasesTab = Boolean(project?.is_managed_project);

  useEffect(() => {
    if (activeTab === "approvals" && !canManageReports) {
      setActiveTab("details");
    }
  }, [activeTab, canManageReports]);

  useEffect(() => {
    const tab = searchParams.get("tab");
    const issue = Number(searchParams.get("issue"));
    if (location.pathname.includes("/releases")) return;
    if (isIntern) {
      setActiveTab(tab === "issues" && hasProjectManagement ? "issues" : "details");
      if (Number.isFinite(issue) && issue > 0) setIssuesFocusId(issue);
      return;
    }
    if (tab === "issues" && hasProjectManagement) setActiveTab("issues");
    if (tab === "tickets" || tab === "reports" || tab === "calendar") setActiveTab(tab);
    if (tab === "approvals" && canManageReports) setActiveTab("approvals");
    if (tab === "releases" && showReleasesTab) setActiveTab("releases");
    if (Number.isFinite(issue) && issue > 0) setIssuesFocusId(issue);
  }, [searchParams, location.pathname, hasProjectManagement, canManageReports, showReleasesTab, isIntern]);

  useEffect(() => {
    if (!location.pathname.includes("/releases")) return;
    if (project && !project.is_managed_project) {
      navigate(`/projects/${projectId}`, { replace: true });
      setActiveTab("details");
      return;
    }
    setActiveTab("releases");
  }, [location.pathname, project, projectId, navigate]);

  function goToProjectTab(tab: ProjectTab) {
    setActiveTab(tab);
    if (tab === "releases") {
      if (!location.pathname.includes("/releases") || location.pathname.match(/\/releases\/\d+/)) {
        navigate(`/projects/${projectId}/releases`);
      }
      return;
    }
    if (location.pathname.includes("/releases")) {
      navigate(`/projects/${projectId}`);
    }
  }

  const managedMutation = useMutation({
    mutationFn: (password: string) =>
      api.patch<Project>(`/projects/${projectId}/managed`, { password }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setManagedConfirmOpen(false);
      setManagedPassword("");
      toast.success("Project management enabled");
    },
    onError: (error: Error) => {
      let message = error.message;
      try {
        const parsed = JSON.parse(error.message) as { detail?: string };
        if (parsed?.detail) message = parsed.detail;
      } catch {
        /* keep raw */
      }
      toast.error(message);
    },
  });

  const tabs = isIntern
    ? [
        { id: "details" as const, label: "Details" },
        ...(hasProjectManagement ? [{ id: "issues" as const, label: "Issues" }] : []),
      ]
    : [
        { id: "details" as const, label: "Details" },
        { id: "tickets" as const, label: "Tickets", count: projectTickets.length },
        {
          id: "reports" as const,
          label: "Reports",
          count: reportLibraryDocs || reportLibraryTypes.length || projectReports.length,
        },
        { id: "calendar" as const, label: "Calendar", count: projectEvents.length },
        ...(canManageReports
          ? [{ id: "approvals" as const, label: "Approvals", count: projectApprovals.length }]
          : []),
        ...(hasProjectManagement ? [{ id: "issues" as const, label: "Issues" }] : []),
        ...(showReleasesTab ? [{ id: "releases" as const, label: "Releases" }] : []),
      ];

  async function openDocumentPreview(document: ProjectDocument) {
    try {
      const blob = await api.getBlob(`/projects/${projectId}/documents/${document.id}/content`);
      const resolvedType = document.content_type || blob.type;
      const blobUrl = URL.createObjectURL(blob);
      const arrayBuffer = needsArrayBufferPreview(resolvedType, document.filename)
        ? await blob.arrayBuffer()
        : undefined;
      setPreviewDoc({
        title: document.title || documentCategoryLabel(document.category),
        filename: document.filename,
        contentType: resolvedType,
        blobUrl,
        arrayBuffer,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to open document");
    }
  }

  function closeDocumentPreview() {
    setPreviewDoc((current) => {
      if (current?.blobUrl) URL.revokeObjectURL(current.blobUrl);
      return null;
    });
  }

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) URL.revokeObjectURL(previewDoc.blobUrl);
    };
  }, [previewDoc?.blobUrl]);

  const ticketSlices = useMemo<Slice[]>(() => {
    const tones: Array<[TicketRow["status"], string]> = [
      ["open", CHART_COLORS.red],
      ["in_progress", CHART_COLORS.blue],
      ["in_review", CHART_COLORS.amber],
      ["resolved", CHART_COLORS.green],
      ["closed", CHART_COLORS.slate],
    ];
    const own = (tickets.data ?? []).filter((item) => item.project_id === projectId);
    return tones.map(([status, color]) => ({
      label: formatLabel(status),
      color,
      value: own.filter((item) => item.status === status).length,
    }));
  }, [tickets.data, projectId]);

  if (!projects.isLoading && !project) {
    return (
      <div className="p-6">
        <PageHeader title="Project not found" description="This project may have been removed." />
        <Button variant="outline" icon="pi pi-arrow-left" onClick={() => navigate("/projects")}>
          Back to projects
        </Button>
      </div>
    );
  }

  const status = project ? projectStatus(project.status) : null;
  const repoLabel = project?.github_repository_full_name || githubDisplayLabel(project?.github_url);
  const openTickets = projectTickets.filter((item) => item.status !== "resolved" && item.status !== "closed");
  const upcoming = projectEvents.filter((item) => item.status === "scheduled" || item.status === "in_progress").length;
  const closeManaged = () => {
    setManagedConfirmOpen(false);
    setManagedPassword("");
  };

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-1 flex-col">
      <div className="shrink-0 border-b border-[var(--ui-border)] bg-white px-4 pt-4 lg:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            {project ? (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="ui-page-title">{project.name}</h1>
                  {status ? <Badge variant={status.tone}>{status.label}</Badge> : null}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-gray-500">
                  <span className="font-mono text-xs text-gray-600">{project.project_no}</span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="pi pi-building text-xs text-gray-400" aria-hidden />
                    {project.client_name}
                  </span>
                  {project.customer_name ? (
                    <span className="inline-flex items-center gap-1.5">
                      <i className="pi pi-user text-xs text-gray-400" aria-hidden />
                      {project.customer_name}
                    </span>
                  ) : null}
                  {project.github_url ? (
                    <a href={project.github_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-[#1d4ed8]">
                      <i className="pi pi-github text-xs" aria-hidden />
                      {repoLabel}
                    </a>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Skeleton width="260px" height="26px" />
                <Skeleton width="340px" height="16px" />
              </div>
            )}
          </div>
          {canEditProject && project ? (
            <div className="shrink-0">
              <Button variant="outline" icon="pi pi-pencil" onClick={() => setEditOpen(true)}>
                Edit project
              </Button>
            </div>
          ) : null}
        </div>

        <nav className="-mx-3 mt-2 overflow-x-auto" aria-label="Project sections">
          <TabMenu
            model={tabs.map((tab) => ({
              label: tab.label,
              template: (_item, options) => (
                <a className={options.className} onClick={options.onClick} role="tab" aria-selected={activeTab === tab.id}>
                  <span className="whitespace-nowrap">{tab.label}</span>
                  {"count" in tab && tab.count !== undefined ? <span className="ui-count">{tab.count}</span> : null}
                </a>
              ),
            }))}
            activeIndex={Math.max(0, tabs.findIndex((tab) => tab.id === activeTab))}
            onTabChange={(event) => goToProjectTab(tabs[event.index].id)}
          />
        </nav>
      </div>

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col px-4 py-5 lg:px-6",
          activeTab === "issues" ? "overflow-hidden" : "overflow-y-auto",
          (activeTab === "issues" || activeTab === "calendar" || activeTab === "reports" || activeTab === "releases") && "bg-white",
        )}
      >
        {activeTab === "details" && !project ? (
          <div className="space-y-4">
            <Skeleton height="96px" />
            <Skeleton height="320px" />
          </div>
        ) : null}
        {activeTab === "details" && project ? (
          <div className="mx-auto w-full max-w-[1600px] space-y-4">
            <div className="ui-metrics">
              {(isIntern
                ? [
                    { label: "Team size", value: teamLeads.length + members.length, note: `${teamLeads.length} ${teamLeads.length === 1 ? "lead" : "leads"}, ${members.length} ${members.length === 1 ? "member" : "members"}` },
                    { label: "Documents", value: documents.length, note: "Files shared on this project" },
                    { label: "Point of contact", value: contacts.length, note: "People listed for this client" },
                    { label: "Status", value: status?.label ?? "—", note: project.project_no },
                  ]
                : [
                    { label: "Open tickets", value: openTickets.length, note: `${openTickets.filter((t) => t.priority === "P1").length} at P1 priority` },
                    { label: "Resolved tickets", value: projectTickets.length - openTickets.length, note: `${projectTickets.length} raised in total` },
                    { label: "Scheduled events", value: upcoming, note: `${projectEvents.length} on the calendar` },
                    { label: "Team size", value: teamLeads.length + members.length, note: `${teamLeads.length} ${teamLeads.length === 1 ? "lead" : "leads"}, ${members.length} ${members.length === 1 ? "member" : "members"}` },
                  ]
              ).map((metric) => (
                <div key={metric.label} className="ui-metric">
                  <p className="ui-overline">{metric.label}</p>
                  <p className="ui-metric-value mt-1.5">{metric.value}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-500">{metric.note}</p>
                </div>
              ))}
            </div>

            <div className="grid items-start gap-4 xl:grid-cols-3">
              <div className="min-w-0 space-y-4 xl:col-span-2">
                <Section title="Overview" flush>
                  <dl className="ui-dl">
                    {[
                      { label: "Project number", value: project?.project_no, mono: true },
                      { label: "Status", value: status?.label },
                      { label: "Project name", value: project?.name },
                      { label: "Client company", value: project?.client_name },
                      { label: "Customer name", value: project?.customer_name },
                      { label: "Repository", value: repoLabel, href: project?.github_url },
                    ].map((item) => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd className={item.mono ? "font-mono" : undefined}>
                          {item.href && item.value?.trim() ? (
                            <a href={item.href} target="_blank" rel="noreferrer" className="ui-link">{item.value}</a>
                          ) : (
                            item.value?.trim() || "—"
                          )}
                        </dd>
                      </div>
                    ))}
                    <div className="md:col-span-2">
                      <dt>Company address</dt>
                      <dd className="whitespace-pre-wrap">{project?.company_address?.trim() || "—"}</dd>
                    </div>
                  </dl>
                </Section>

                <Section title="Description">
                  {project?.details?.trim() ? (
                    <div className="max-w-[80ch] text-[13px] text-gray-700">
                      <FormatChatMessage text={project.details} />
                    </div>
                  ) : (
                    <p className="text-[13px] text-gray-400">No description has been added.</p>
                  )}
                </Section>

                <Section title="Point of contact" meta={contacts.length} flush>
                  <DataTable value={contacts} emptyMessage={<EmptyState icon="pi pi-address-book" text="No point of contact added." />}>
                    <Column field="name" header="Name" bodyClassName="font-medium" />
                    <Column header="Designation" body={(c: ContactPerson) => c.designation || "—"} />
                    <Column header="Email" body={(c: ContactPerson) => (c.email ? <a className="ui-link" href={`mailto:${c.email}`}>{c.email}</a> : "—")} />
                    <Column header="Phone" body={(c: ContactPerson) => c.phone || "—"} />
                  </DataTable>
                </Section>

                <Section title="Documents" meta={documents.length} flush>
                  <DataTable
                    value={documents}
                    dataKey="id"
                    rowHover
                    className="ui-table-clickable"
                    onRowClick={(event) => void openDocumentPreview(event.data as ProjectDocument)}
                    emptyMessage={<EmptyState icon="pi pi-folder-open" text="No documents uploaded." />}
                  >
                    <Column
                      header="Document"
                      body={(doc: ProjectDocument) => (
                        <span className="flex items-center gap-2.5">
                          <i className="pi pi-file text-gray-400" aria-hidden />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-gray-900">{doc.title || doc.filename}</span>
                            {doc.title ? <span className="block truncate text-xs text-gray-500">{doc.filename}</span> : null}
                          </span>
                        </span>
                      )}
                    />
                    <Column header="Category" body={(doc: ProjectDocument) => documentCategoryLabel(doc.category)} />
                    <Column header="Uploaded" body={(doc: ProjectDocument) => (doc.created_at ? formatDate(doc.created_at) : "—")} />
                    <Column
                      align="right"
                      style={{ width: 56 }}
                      body={(doc: ProjectDocument) => (
                        <IconButton
                          icon="pi pi-eye"
                          label={`Preview ${doc.filename}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            void openDocumentPreview(doc);
                          }}
                        />
                      )}
                    />
                  </DataTable>
                </Section>
              </div>

              <div className="min-w-0 space-y-4">
                <Section title="Team" meta={teamLeads.length + members.length} flush>
                  {teamLeads.length + members.length === 0 ? (
                    <EmptyState icon="pi pi-users" text="No team assigned." />
                  ) : (
                    <div className="max-h-[420px] overflow-y-auto">
                      {[...teamLeads.map((p) => ({ p, lead: true })), ...members.map((p) => ({ p, lead: false }))].map(({ p, lead }) => (
                        <div key={p.id} className="ui-row">
                          <UserAvatar name={p.name} userId={p.id} hasAvatar={p.has_avatar} size="md" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-medium text-gray-900">{p.name}</p>
                            <p className="truncate text-xs text-gray-500">{p.designation || p.email}</p>
                          </div>
                          {lead ? <Badge variant="info">Lead</Badge> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </Section>

                {isIntern ? null : (
                <Section
                  title="Tickets by status"
                  action={<button type="button" className="ui-link" onClick={() => goToProjectTab("tickets")}>View tickets</button>}
                >
                  <BarChart slices={ticketSlices} horizontal />
                </Section>
                )}

                {!isIntern && (hasProjectManagement || user?.role === "admin") && project ? (
                  <Section
                    title="Project management"
                    action={
                      project.is_managed_project ? (
                        <Badge variant="success">Enabled</Badge>
                      ) : project.status === "active" ? (
                        <Badge variant="info">Included</Badge>
                      ) : (
                        <Badge>Disabled</Badge>
                      )
                    }
                  >
                    <p className="text-[13px] leading-5 text-gray-600">
                      {project.is_managed_project
                        ? "Epics, stories, sprints and the Issues tab are enabled for delivery work."
                        : project.status === "active"
                          ? "Active projects include project management. Save the project or run the latest migration to activate Issues."
                          : "Set the status to Active to unlock epics, stories, sprints and the Issues tab."}
                    </p>
                    {!hasProjectManagement && canEnableProjectManagement ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-3"
                        disabled={managedMutation.isPending}
                        onClick={() => {
                          setManagedPassword("");
                          setManagedConfirmOpen(true);
                        }}
                      >
                        Enable early
                      </Button>
                    ) : null}
                  </Section>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {!isIntern && activeTab === "tickets" ? (
          <ProjectTicketsPanel projectId={projectId} canManage={canManageReports} />
        ) : null}

        {activeTab === "issues" && hasProjectManagement && project ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <ProjectIssuesPanel
              projectId={projectId}
              canManage={canManageReports}
              openIssueId={issuesFocusId}
              hasGithub={Boolean(project.github_repository_id || project.github_url)}
              githubRepoName={project.github_repository_full_name}
              members={[
                ...projectLeads(project),
                ...((project.members ?? []).filter((m) => !projectLeadIds(project).includes(m.id))),
              ]}
            />
          </div>
        ) : null}

        {!isIntern && activeTab === "releases" && showReleasesTab ? (
          <ProjectReleasesPanel
            projectId={projectId}
            canPublish={canManageReports}
            onOpenEpic={(issueId) => {
              setIssuesFocusId(issueId);
              goToProjectTab("issues");
            }}
            onOpenReportsFolder={(folderId) => {
              setReportsFocusFolderId(folderId);
              goToProjectTab("reports");
            }}
          />
        ) : null}

        {!isIntern && activeTab === "reports" ? (
          <ProjectReportLibrary
            projectId={projectId}
            canManage={canManageReports}
            initialFolderId={reportsFocusFolderId}
          />
        ) : null}

        {!isIntern && activeTab === "calendar" ? (
          <ProjectCalendarPanel
            projectId={projectId}
            canManage={canManageReports}
            members={[
              ...(project ? projectLeads(project) : []),
              ...((project?.members ?? []).filter((m) => !(project && projectLeadIds(project).includes(m.id)))),
            ]}
          />
        ) : null}

        {!isIntern && activeTab === "approvals" ? (
          <Section title="Approvals" meta={projectApprovals.length} flush>
            <ApprovalsTable
              rows={projectApprovals}
              pending={approvalMutation.isPending}
              empty="No approvals linked to this project."
              onDecide={(decision) => approvalMutation.mutate(decision)}
            />
          </Section>
        ) : null}
        </div>

      <Backdrop
        isOpen={Boolean(previewDoc)}
        onOpenChange={(open) => (!open ? closeDocumentPreview() : null)}
      >
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 flex h-[min(90vh,880px)] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl outline-none max-sm:max-w-[calc(100%-1.5rem)]"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-gray-900">{previewDoc?.title}</h2>
                <p className="truncate text-xs text-gray-500">{previewDoc?.filename}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {previewDoc ? (
                  <a
                    href={previewDoc.blobUrl}
                    download={previewDoc.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                ) : null}
                <IconButton icon="pi pi-times" label="Close preview" onClick={closeDocumentPreview} />
              </div>
            </div>
            <div className="min-h-0 flex-1 bg-gray-100 p-3">
              {previewDoc && isPreviewableDocument(previewDoc.contentType, previewDoc.filename) ? (
                isImageDocument(previewDoc.contentType, previewDoc.filename) ? (
                  <div className="flex h-full items-center justify-center overflow-auto rounded-lg bg-white p-4">
                    <img
                      src={previewDoc.blobUrl}
                      alt={previewDoc.filename}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : isDocxDocument(previewDoc.contentType, previewDoc.filename) &&
                  previewDoc.arrayBuffer ? (
                  <DocxPreviewPane arrayBuffer={previewDoc.arrayBuffer} />
                ) : isPptxDocument(previewDoc.contentType, previewDoc.filename) &&
                  previewDoc.arrayBuffer ? (
                  <PptxPreviewPane arrayBuffer={previewDoc.arrayBuffer} />
                ) : isTextDocument(previewDoc.contentType, previewDoc.filename) ? (
                  <TextPreviewPane blobUrl={previewDoc.blobUrl} />
                ) : (
                  <iframe
                    title={previewDoc.filename}
                    src={previewDoc.blobUrl}
                    className="h-full w-full rounded-lg border border-gray-200 bg-white"
                  />
                )
              ) : previewDoc ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg bg-white p-8 text-center">
                  <FileText className="h-10 w-10 text-primary" />
                  <p className="text-sm text-gray-700">
                    {isLegacyDocDocument(previewDoc.contentType, previewDoc.filename)
                      ? "Legacy .doc files can’t be previewed in the browser. Re-save as .docx, or download to open locally."
                      : "Preview is not available for this file type. Download it to open locally."}
                  </p>
                  <a
                    href={previewDoc.blobUrl}
                    download={previewDoc.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download {previewDoc.filename}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </Modal>
      </Backdrop>

      <FormDialog
        open={managedConfirmOpen}
        title="Enable project management"
        width={460}
        onHide={closeManaged}
        footer={
          <>
            <Button variant="outline" disabled={managedMutation.isPending} onClick={closeManaged}>
              Cancel
            </Button>
            <Button disabled={!managedPassword.trim()} loading={managedMutation.isPending} onClick={() => managedMutation.mutate(managedPassword)}>
              Enable
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Message severity="warn" className="w-full" text="This permanently unlocks Issues (epics, stories, sprints) for this project and cannot be reversed." />
          <FormField label="Admin password">
            <PasswordInput
              value={managedPassword}
              onChange={setManagedPassword}
              autoComplete="current-password"
              placeholder="Confirm with your password"
              onKeyDown={(e) => {
                if (e.key === "Enter" && managedPassword.trim()) {
                  e.preventDefault();
                  managedMutation.mutate(managedPassword);
                }
              }}
            />
          </FormField>
        </div>
      </FormDialog>

      {project && editOpen ? (
        <ProjectEditDrawer project={project} open={editOpen} onClose={() => setEditOpen(false)} />
      ) : null}
    </div>
  );
}

function reportVariant(status: string): "success" | "warning" | "danger" | "info" | "neutral" {
  if (status === "approved") return "success";
  if (status === "rejected") return "danger";
  if (status === "submitted") return "info";
  return "neutral";
}

export function ReportsPage() {
  const reports = useReports();
  const projects = useProjects();
  const navigate = useNavigate();
  const rows = reports.data ?? [];
  const projectName = (id: number) => projects.data?.find((p) => p.id === id)?.name ?? `Project #${id}`;
  return (
    <div>
      <PageHeader
        title="Reports"
        description="Track report submission status across all active projects."
        action={<Button icon="pi pi-plus" onClick={() => navigate("/reports/new")}>New submission</Button>}
      />
      <Section title="All reports" meta={rows.length} flush>
        <DataTable value={rows} dataKey="id" rowHover loading={reports.isLoading} paginator={rows.length > 20} rows={20} emptyMessage={reports.isLoading ? " " : <EmptyState icon="pi pi-file" text="No reports submitted yet." />}>
          <Column field="id" header="ID" sortable body={(item: ReportRow) => <span className="font-mono text-xs text-gray-500">#{item.id}</span>} />
          <Column field="project_id" header="Project" sortable body={(item: ReportRow) => <Link className="ui-link" to={`/projects/${item.project_id}?tab=reports`}>{projectName(item.project_id)}</Link>} />
          <Column field="period" header="Period" sortable />
          <Column field="status" header="Status" sortable body={(item: ReportRow) => <Badge variant={reportVariant(item.status)} format>{item.status}</Badge>} />
          <Column field="created_at" header="Created" sortable body={(item: ReportRow) => formatDate(item.created_at)} />
        </DataTable>
      </Section>
    </div>
  );
}

export function NewReportPage() {
  const queryClient = useQueryClient();
  const projects = useProjects();
  const templates = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.get<Array<{ id: number; name: string }>>("/templates"),
  });
  const form = useForm<z.infer<typeof reportSchema>>({
    resolver: zodResolver(reportSchema),
    defaultValues: { data_json: "{\"summary\":\"\"}" },
  });

  const mutation = useMutation({
    mutationFn: async (values: z.infer<typeof reportSchema>) =>
      api.post("/reports", { ...values, data_json: JSON.parse(values.data_json) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reports"] });
      form.reset({ data_json: "{\"summary\":\"\"}" });
      toast.success("Report draft saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="max-w-3xl">
      <PageHeader title="New report" description="Capture and submit a recurring support report." />
      <FormPanel title="Report details">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
          <Field label="Template" error={form.formState.errors.template_id?.message}>
            <Select {...form.register("template_id")}>
              <option value="" disabled>Select a template</option>
              {(templates.data ?? []).map((template) => (
                <option key={template.id} value={template.id}>{template.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Project" error={form.formState.errors.project_id?.message}>
            <Select {...form.register("project_id")}>
              <option value="" disabled>Select a project</option>
              {(projects.data ?? []).map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Period" error={form.formState.errors.period?.message}>
            <Input placeholder="Jul-2026" {...bind(form.register("period"))} />
          </Field>
          <FormField label="Report data (JSON)" error={form.formState.errors.data_json?.message} className="sm:col-span-2">
            <Textarea rows={10} className="font-mono" {...bind(form.register("data_json"))} />
          </FormField>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" loading={mutation.isPending}>Save draft</Button>
          </div>
        </form>
      </FormPanel>
    </div>
  );
}

export function AdminTemplatesPage() {
  const queryClient = useQueryClient();
  const templates = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.get<Array<{ id: number; name: string; type: string }>>("/templates"),
  });
  const form = useForm<z.infer<typeof templateSchema>>({
    resolver: zodResolver(templateSchema),
    defaultValues: { type: "uptime" },
  });

  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof templateSchema>) =>
      api.post("/templates", { ...values, schema_json: { fields: [] } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["templates"] });
      form.reset({ type: "uptime", name: "" });
      toast.success("Template created");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div>
      <PageHeader title="Templates" description="Define report templates for recurring operational reporting." />
      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <FormPanel title="New template" description="Create a reusable report structure.">
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
            <Field label="Template name" error={form.formState.errors.name?.message}>
              <Input placeholder="e.g. Monthly uptime" {...bind(form.register("name"))} />
            </Field>
            <Field label="Type" error={form.formState.errors.type?.message}>
              <Select {...form.register("type")}>
                <option value="uptime">Uptime</option>
                <option value="patches">Patches</option>
                <option value="health_check">Health Check</option>
                <option value="log_monitoring">Log Monitoring</option>
                <option value="performance">Performance</option>
              </Select>
            </Field>
            <Button type="submit" icon="pi pi-plus" loading={mutation.isPending}>Create template</Button>
          </form>
        </FormPanel>
        <Section title="All templates" meta={(templates.data ?? []).length} flush>
          <DataTable value={templates.data ?? []} dataKey="id" rowHover loading={templates.isLoading} emptyMessage={templates.isLoading ? " " : <EmptyState icon="pi pi-file" text="No templates created yet." />}>
            <Column field="name" header="Name" sortable bodyClassName="font-medium" />
            <Column field="type" header="Type" sortable body={(item: { type: string }) => <Badge variant="info" format>{item.type}</Badge>} />
          </DataTable>
        </Section>
      </div>
    </div>
  );
}

export function TicketsPage() {
  const { user } = useAuth();
  const canRaise = user?.role === "admin" || user?.role === "team_lead";
  const queryClient = useQueryClient();
  const tickets = useTickets();
  const projects = useProjects();
  const [deleteTarget, setDeleteTarget] = useState<TicketRow | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [view, setView] = useState<"table" | "board">("table");
  const navigate = useNavigate();
  const form = useForm<z.infer<typeof ticketSchema>>({
    resolver: zodResolver(ticketSchema),
    defaultValues: {
      issue_type: "application_crash",
      priority: "P2",
      source: "manual",
    },
  });

  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof ticketSchema>) =>
      api.post("/tickets", {
        ...values,
        category: "incident",
        reported_on: values.reported_on ? new Date(values.reported_on).toISOString() : undefined,
        details: values.details?.trim() || undefined,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      form.reset({
        issue_type: "application_crash",
        priority: "P2",
        source: "manual",
        title: "",
        description: "",
        details: "",
        reported_on: "",
      });
      setCreateOpen(false);
      toast.success("Ticket raised");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (ticketId: number) => api.delete(`/tickets/${ticketId}`),
    onSuccess: async () => {
      const number = deleteTarget?.ticket_number ?? deleteTarget?.id;
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      setDeleteTarget(null);
      toast.success(number != null ? `Ticket #${number} deleted` : "Ticket deleted");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const columns: Array<TicketRow["status"]> = [
    "open",
    "in_progress",
    "in_review",
    "resolved",
    "closed",
  ];

  const rows = tickets.data ?? [];

  return (
    <>
    <div>
      <PageHeader
        title="Tickets"
        description={canRaise ? "Maintenance requests across all projects." : "Tickets assigned to you."}
        action={
          <>
            <SelectButton
              className="ui-segmented"
              value={view}
              allowEmpty={false}
              options={[{ label: "Table", value: "table" }, { label: "Board", value: "board" }]}
              onChange={(event) => event.value && setView(event.value)}
            />
            {canRaise ? <Button icon="pi pi-plus" onClick={() => setCreateOpen(true)}>Raise ticket</Button> : null}
          </>
        }
      />
      <FormDialog
        open={canRaise && createOpen}
        title="Raise ticket"
        width={720}
        onHide={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" form="raise-ticket" loading={mutation.isPending}>Raise ticket</Button>
          </>
        }
      >
          <form id="raise-ticket" className="grid gap-4 sm:grid-cols-2" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}>
            <FormField label="Project" required error={form.formState.errors.project_id?.message} className="sm:col-span-2">
              <Select {...form.register("project_id")}>
                <option value="" disabled>Select a project</option>
                {(projects.data ?? []).map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Title" required error={form.formState.errors.title?.message} className="sm:col-span-2">
              <Input {...bind(form.register("title"))} placeholder="Short issue title" />
            </FormField>
            <Field label="Issue type" error={form.formState.errors.issue_type?.message}>
              <Select {...form.register("issue_type")}>
                {TICKET_ISSUE_TYPES.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Priority" error={form.formState.errors.priority?.message}>
              <Select {...form.register("priority")}>
                <option value="P1">P1</option>
                <option value="P2">P2</option>
                <option value="P3">P3</option>
              </Select>
            </Field>
            <Field label="Source" error={form.formState.errors.source?.message}>
              <Select {...form.register("source")}>
                <option value="manual">Manual entry</option>
                <option value="email">Email complaint</option>
              </Select>
            </Field>
            <Field label="Reported on" error={form.formState.errors.reported_on?.message}>
              <Input type="datetime-local" {...bind(form.register("reported_on"))} />
            </Field>
            <FormField label="Description" required error={form.formState.errors.description?.message} className="sm:col-span-2">
              <Controller control={form.control} name="description" render={({ field }) => (
                <FormattedTextarea compact emoji={false} rows={4} value={field.value ?? ""} onChange={field.onChange} placeholder="What happened?" />
              )} />
            </FormField>
            <FormField label="Additional details" error={form.formState.errors.details?.message} className="sm:col-span-2">
              <Controller control={form.control} name="details" render={({ field }) => (
                <FormattedTextarea compact emoji={false} rows={3} value={field.value ?? ""} onChange={field.onChange} placeholder="Environment, URLs, error messages" />
              )} />
            </FormField>
          </form>
      </FormDialog>
      {view === "table" ? (
          <Section title={canRaise ? "All tickets" : "Assigned tickets"} meta={rows.length} flush>
            <DataTable
              value={rows}
              dataKey="id"
              rowHover
              className="ui-table-clickable"
              loading={tickets.isLoading}
              paginator={rows.length > 20}
              rows={20}
              onRowClick={(event) => navigate(`/tickets/${(event.data as TicketRow).id}`)}
              emptyMessage={tickets.isLoading ? " " : <EmptyState icon="pi pi-ticket" text="No tickets to show." />}
            >
              <Column field="title" header="Ticket" sortable body={(item: TicketRow) => (
                <Link className="font-medium text-gray-900 hover:text-[#1d4ed8]" to={`/tickets/${item.id}`} onClick={(e) => e.stopPropagation()}>
                  <span className="mr-2 font-mono text-xs text-gray-500">#{item.ticket_number ?? item.id}</span>{item.title}
                </Link>
              )} />
              <Column field="issue_type" header="Type" sortable body={(item: TicketRow) => issueTypeLabelFromValue(item.issue_type)} />
              <Column field="priority" header="Priority" sortable body={(item: TicketRow) => <Badge variant={priorityVariant(item.priority)}>{item.priority}</Badge>} />
              <Column field="status" header="Status" sortable body={(item: TicketRow) => <Badge variant={ticketStatusVariant(item.status)} format>{item.status}</Badge>} />
              <Column field="created_at" header="Reported" sortable body={(item: TicketRow) => <span className="whitespace-nowrap">{formatDate(item.reported_on ?? item.created_at)}</span>} />
              {canRaise ? (
                <Column align="right" style={{ width: 56 }} body={(item: TicketRow) => (
                  <IconButton icon="pi pi-trash" label={`Delete ticket #${item.ticket_number ?? item.id}`} onClick={(event) => { event.stopPropagation(); setDeleteTarget(item); }} />
                )} />
              ) : null}
            </DataTable>
          </Section>
      ) : (
          <div className="grid items-start gap-3 md:grid-cols-3 xl:grid-cols-5">
            {columns.map((column) => {
              const items = rows.filter((ticket) => ticket.status === column);
              return (
              <div key={column} className="rounded border border-gray-200 bg-[#eceef2] p-2">
                <div className="mb-2 flex items-center justify-between px-1 pt-1">
                  <h3 className="ui-overline">{formatLabel(column)}</h3>
                  <span className="text-xs tabular-nums text-gray-500">{items.length}</span>
                </div>
                <div className="grid gap-2">
                  {items.map((item) => (
                      <Link key={item.id} to={`/tickets/${item.id}`} className="block rounded border border-gray-200 bg-white p-3 hover:border-[#9fb4d6]">
                        <p className="text-[13px] font-medium text-gray-900">{item.title}</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-gray-500">#{item.ticket_number ?? item.id}</span>
                          <Badge variant={priorityVariant(item.priority)}>{item.priority}</Badge>
                        </div>
                      </Link>
                    ))}
                  {items.length === 0 ? <p className="py-4 text-center text-xs text-gray-400">No tickets</p> : null}
                </div>
              </div>
              );
            })}
          </div>
      )}
    </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete ticket"
        confirmLabel="Delete ticket"
        pending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      >
        Delete <strong className="text-gray-900">#{deleteTarget?.ticket_number ?? deleteTarget?.id} · {deleteTarget?.title}</strong>? The ticket, its comments and attachments will be permanently removed.
      </ConfirmDialog>
    </>
  );
}

export function TicketDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const ticketId = Number(id);
  const canDelete = user?.role === "admin" || user?.role === "team_lead";
  const ticket = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => api.get<TicketRow>(`/tickets/${ticketId}`),
  });

  function closeTicketPage() {
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    if (ticket.data?.project_id) {
      navigate(`/projects/${ticket.data.project_id}`);
      return;
    }
    navigate("/tickets");
  }

  return (
    <div>
      <PageHeader
        title={ticket.data ? `Ticket #${ticket.data.ticket_number ?? ticket.data.id}` : "Ticket detail"}
        description={ticket.data?.title ?? "Maintenance issue tracking."}
        action={
          <>
            {ticket.data?.project_id ? (
              <Button variant="outline" icon="pi pi-briefcase" onClick={() => navigate(`/projects/${ticket.data!.project_id}?tab=tickets`)}>
                Open project
              </Button>
            ) : null}
            <Button variant="outline" icon="pi pi-times" onClick={closeTicketPage} aria-label="Close ticket">
              Close
            </Button>
          </>
        }
      />
      <TicketDetailPanel
        ticketId={ticketId}
        canDelete={canDelete}
        onDeleted={() => navigate("/tickets")}
      />
    </div>
  );
}

export { CalendarPage } from "../components/calendar-page";

export function ApprovalsPage() {
  const queryClient = useQueryClient();
  const approvals = useApprovals();

  const mutation = useMutation({
    mutationFn: ({ id, approved }: { id: number; approved: boolean }) =>
      api.post(`/approvals/${id}/decision`, { approved }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["approvals"] });
      toast.success("Decision saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div>
      <PageHeader title="Approvals" description="Decide pending reports, RCA documents, and ticket closure requests." />
      <Section title="Approval queue" meta={(approvals.data ?? []).length} flush>
        <ApprovalsTable
          rows={approvals.data ?? []}
          loading={approvals.isLoading}
          allowRevise
          pending={mutation.isPending}
          empty="No approval requests."
          onDecide={(decision) => mutation.mutate(decision)}
        />
      </Section>
    </div>
  );
}

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<{
    id: number;
    name: string;
    employee_id: string | null;
    email: string;
    phone: string | null;
    designation: string | null;
    birthday: string | null;
    role: string;
    mentor_id?: number | null;
    project_ids?: number[];
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const [userQuery, setUserQuery] = useState("");

  const users = useQuery({
    queryKey: ["users"],
    queryFn: () =>
      api.get<
        Array<{
          id: number;
          name: string;
          employee_id: string | null;
          email: string;
          phone: string | null;
          designation: string | null;
          birthday: string | null;
          role: string;
          is_active: boolean;
          has_avatar?: boolean;
          mentor_id?: number | null;
          project_ids?: number[];
        }>
      >("/users"),
  });
  const form = useForm<z.infer<typeof userSchema>>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      role: "team_member",
      name: "",
      employee_id: "",
      email: "",
      phone: "",
      designation: "",
      birthday: "",
      mentor_id: "",
      project_ids: [],
      password: "",
    },
  });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<Array<{ id: number; name: string }>>("/projects"),
    enabled: formOpen,
  });
  const selectedRole = form.watch("role");
  const selectedProjects = form.watch("project_ids") ?? [];

  const createMutation = useMutation({
    mutationFn: (values: z.infer<typeof userSchema>) =>
      api.post("/users", {
        ...values,
        birthday: values.birthday || null,
        designation: values.role === "intern" ? null : values.designation,
        mentor_id: values.role === "intern" && values.mentor_id ? Number(values.mentor_id) : null,
        project_ids: values.role === "intern" ? values.project_ids ?? [] : [],
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User created");
      closeForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: number; values: Partial<z.infer<typeof userSchema>> }) =>
      api.put(`/users/${id}`, {
        ...values,
        birthday: values.birthday || null,
        designation: values.role === "intern" ? null : values.designation,
        mentor_id: values.role === "intern" && values.mentor_id ? Number(values.mentor_id) : null,
        project_ids: values.role === "intern" ? values.project_ids ?? [] : undefined,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User updated");
      closeForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/users/${id}`),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["users"] }),
        queryClient.invalidateQueries({ queryKey: ["interns"] }),
      ]);
      toast.success("User deleted");
      setDeleteTarget(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function openCreateForm() {
    setEditingUser(null);
    form.reset({
      role: "team_member",
      name: "",
      employee_id: "",
      email: "",
      phone: "",
      designation: "",
      birthday: "",
      mentor_id: "",
      project_ids: [],
      password: "",
    });
    setFormOpen(true);
  }

  function openEditForm(user: NonNullable<typeof editingUser>) {
    setEditingUser(user);
    form.reset({
      name: user.name,
      employee_id: user.employee_id ?? "",
      email: user.email,
      phone: user.phone ?? "",
      designation: user.designation ?? "",
      birthday: user.birthday ?? "",
      role: user.role as z.infer<typeof userSchema>["role"],
      mentor_id: user.mentor_id ? String(user.mentor_id) : "",
      project_ids: user.project_ids ?? [],
      password: "",
    });
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingUser(null);
    form.reset({
      role: "team_member",
      name: "",
      employee_id: "",
      email: "",
      phone: "",
      designation: "",
      birthday: "",
      mentor_id: "",
      project_ids: [],
      password: "",
    });
  }

  function onSubmit(values: z.infer<typeof userSchema>) {
    if (editingUser) {
      const { password, ...rest } = values;
      const payload: Partial<z.infer<typeof userSchema>> = password ? values : rest;
      updateMutation.mutate({ id: editingUser.id, values: payload });
      return;
    }

    if (!values.password) {
      form.setError("password", { message: "Password is required" });
      return;
    }

    createMutation.mutate(values);
  }

  const isSaving = createMutation.isPending || updateMutation.isPending;
  type UserRow = NonNullable<typeof users.data>[number];
  const needle = userQuery.trim().toLowerCase();
  const userRows = (users.data ?? []).filter((item) =>
    !needle || [item.name, item.employee_id, item.email, item.designation, item.role].filter(Boolean).join(" ").toLowerCase().includes(needle),
  );
  const userFields = [
    { name: "name", label: "Full name", placeholder: "Full name", type: "text" },
    { name: "employee_id", label: "Employee ID", placeholder: "EMP-001", type: "text" },
    { name: "email", label: "Email", placeholder: "name@company.com", type: "email" },
    { name: "phone", label: "Phone", placeholder: "+91 98765 43210", type: "tel" },
    { name: "designation", label: "Designation", placeholder: "Support Engineer", type: "text" },
  ] as const;

  return (
    <div>
      <PageHeader
        title="Users"
        description="Manage accounts and access for the internal team."
        action={<Button icon="pi pi-user-plus" onClick={openCreateForm}>Create user</Button>}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 p-3">
          <SearchInput value={userQuery} onChange={setUserQuery} placeholder="Search users" className="w-full sm:w-72" />
          <span className="text-xs tabular-nums text-gray-500">{userRows.length} of {(users.data ?? []).length}</span>
        </div>
        <DataTable
          value={userRows}
          dataKey="id"
          rowHover
          loading={users.isLoading}
          paginator={userRows.length > 20}
          rows={20}
          tableStyle={{ minWidth: 860 }}
          emptyMessage={users.isLoading ? " " : <EmptyState icon="pi pi-users" text="No users found." />}
        >
          <Column field="name" header="Name" sortable body={(item: UserRow) => (
            <div className="flex items-center gap-2.5 font-medium text-gray-900">
              <UserAvatar name={item.name} userId={item.id} hasAvatar={item.has_avatar} />
              <span>{item.name}</span>
            </div>
          )} />
          <Column field="employee_id" header="Employee ID" sortable body={(item: UserRow) => <span className="font-mono text-xs">{item.employee_id ?? "—"}</span>} />
          <Column field="email" header="Email" sortable />
          <Column field="phone" header="Phone" body={(item: UserRow) => item.phone ?? "—"} />
          <Column field="designation" header="Designation" sortable body={(item: UserRow) => (item.role === "intern" ? "—" : item.designation ?? "—")} />
          <Column field="birthday" header="Birthday" sortable body={(item: UserRow) => formatDay(item.birthday)} />
          <Column field="role" header="Role" sortable body={(item: UserRow) => <Badge variant={item.role === "admin" ? "info" : "neutral"} format>{item.role}</Badge>} />
          <Column align="right" style={{ width: 96 }} body={(item: UserRow) => (
            <div className="flex justify-end gap-1">
              <IconButton icon="pi pi-pencil" label={`Edit ${item.name}`} onClick={() => openEditForm(item)} />
              <IconButton icon="pi pi-trash" label={`Delete ${item.name}`} onClick={() => setDeleteTarget({ id: item.id, name: item.name })} />
            </div>
          )} />
        </DataTable>
      </Card>

      <FormDialog
        open={formOpen}
        title={editingUser ? "Edit user" : "Create user"}
        onHide={closeForm}
        footer={
          <>
            <Button variant="outline" onClick={closeForm}>Cancel</Button>
            <Button type="submit" form="user-form" loading={isSaving}>{editingUser ? "Save changes" : "Create user"}</Button>
          </>
        }
      >
        <form
          id="user-form"
          noValidate
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={form.handleSubmit(onSubmit, (errors) => {
            const first = Object.values(errors)[0]?.message;
            toast.error(first ? String(first) : "Please fix the highlighted fields");
          })}
        >
          {userFields
            .filter((item) => item.name !== "designation" || selectedRole !== "intern")
            .map((item) => (
            <FormField key={item.name} label={item.label} required={item.name !== "designation" || selectedRole !== "intern"} error={form.formState.errors[item.name]?.message}>
              <Controller control={form.control} name={item.name} render={({ field }) => <Input type={item.type} placeholder={item.placeholder} {...field} />} />
            </FormField>
          ))}
          <FormField label="Birthday" error={form.formState.errors.birthday?.message}>
            <Controller
              control={form.control}
              name="birthday"
              render={({ field }) => <DateInput value={field.value ?? ""} onChange={field.onChange} max={new Date().toISOString().slice(0, 10)} />}
            />
          </FormField>
          <FormField label="Role" required error={form.formState.errors.role?.message}>
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <Select {...field}>
                  <option value="admin">Admin</option>
                  <option value="team_lead">Team Lead</option>
                  <option value="team_member">Team Member</option>
                  <option value="intern">Intern</option>
                </Select>
              )}
            />
          </FormField>
          {selectedRole === "intern" ? (
            <>
              <FormField label="Mentor" required error={form.formState.errors.mentor_id?.message}>
                <Controller
                  control={form.control}
                  name="mentor_id"
                  render={({ field }) => (
                    <Select {...field}>
                      <option value="">Select mentor</option>
                      {(users.data ?? [])
                        .filter((item) => item.is_active && (item.role === "admin" || item.role === "team_lead" || item.role === "team_member"))
                        .map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                    </Select>
                  )}
                />
              </FormField>
              <FormField label="Projects" required error={form.formState.errors.project_ids?.message} className="sm:col-span-2">
                <div className="grid max-h-40 gap-2 overflow-auto rounded border border-gray-200 p-3">
                  {(projects.data ?? []).map((project) => {
                    const checked = selectedProjects.includes(project.id);
                    return (
                      <label key={project.id} className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? selectedProjects.filter((id) => id !== project.id)
                              : [...selectedProjects, project.id];
                            form.setValue("project_ids", next, { shouldValidate: true });
                          }}
                        />
                        {project.name}
                      </label>
                    );
                  })}
                </div>
              </FormField>
            </>
          ) : null}
          <FormField
            label={editingUser ? "New password" : "Password"}
            required={!editingUser}
            hint={editingUser ? "Leave blank to keep the current password." : "At least 8 characters."}
            error={form.formState.errors.password?.message}
            className="sm:col-span-2"
          >
            <Controller control={form.control} name="password" render={({ field }) => <PasswordInput autoComplete="new-password" {...field} />} />
          </FormField>
        </form>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete user"
        confirmLabel="Delete user"
        pending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      >
        Delete <strong className="text-gray-900">{deleteTarget?.name}</strong>? This action cannot be undone.
      </ConfirmDialog>
    </div>
  );
}

export function AdminProjectsPage() {
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () =>
      api.get<Array<{ id: number; name: string; role: string; email: string; designation: string | null; has_avatar?: boolean }>>(
        "/users",
      ),
  });
  const projects = useProjects();
  const [formOpen, setFormOpen] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const [pendingDocs, setPendingDocs] = useState<PendingProjectDocument[]>([]);
  const [docCategory, setDocCategory] = useState<ProjectDocumentCategory>("amc_terms");
  const [docTitle, setDocTitle] = useState("");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    filename: string;
    contentType: string | null;
    blobUrl: string;
    arrayBuffer?: ArrayBuffer;
  } | null>(null);
  const [docsModal, setDocsModal] = useState<{
    projectId: number;
    projectName: string;
    documents: ProjectDocument[];
  } | null>(null);

  const form = useForm<z.infer<typeof projectSchema>>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      project_no: "",
      name: "",
      client_name: "",
      customer_name: "",
      details: "",
      company_address: "",
      status: "active",
      team_lead_id: undefined,
      team_lead_ids: [],
      member_ids: [],
      contact_persons: [{ name: "", designation: "", email: "", phone: "" }],
      github_url: "",
    },
  });

  const leadCandidates = (users.data ?? []).filter(
    (user) => user.role === "team_lead" || user.role === "admin",
  );
  const memberCandidates = (users.data ?? []).filter(
    (user) => user.role === "team_member" || user.role === "intern" || Boolean(editingProject?.member_ids?.includes(user.id)),
  );

  function resetForm() {
    form.reset({
      project_no: "",
      name: "",
      client_name: "",
      customer_name: "",
      details: "",
      company_address: "",
      status: "active",
      team_lead_id: undefined,
      team_lead_ids: [],
      member_ids: [],
      contact_persons: [{ name: "", designation: "", email: "", phone: "" }],
      github_url: "",
    });
    setPendingDocs([]);
    setDocCategory("amc_terms");
    setDocTitle("");
    setDocFile(null);
    setEditingProject(null);
  }

  function openCreateForm() {
    resetForm();
    setFormOpen(true);
  }

  function openEditForm(project: Project) {
    setEditingProject(project);
    const leadIds = projectLeadIds(project);
    const leadSet = new Set(leadIds);
    form.reset({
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
    });
    setPendingDocs([]);
    setDocCategory("amc_terms");
    setDocTitle("");
    setDocFile(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    resetForm();
  }

  function buildFormData(values: z.infer<typeof projectSchema>) {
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
    return data;
  }

  async function uploadPendingDocuments(projectId: number) {
    for (const pending of pendingDocs) {
      const data = new FormData();
      data.append("category", pending.category);
      if (pending.title.trim()) {
        data.append("title", pending.title.trim());
      }
      data.append("file", pending.file);
      await api.postForm(`/projects/${projectId}/documents`, data);
    }
  }

  const createMutation = useMutation({
    mutationFn: async (values: z.infer<typeof projectSchema>) => {
      const project = await api.postForm<Project>("/projects", buildFormData(values));
      if (pendingDocs.length > 0) {
        await uploadPendingDocuments(project.id);
      }
      return project;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project created");
      closeForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, values }: { id: number; values: z.infer<typeof projectSchema> }) => {
      const project = await api.putForm<Project>(`/projects/${id}`, buildFormData(values));
      if (pendingDocs.length > 0) {
        await uploadPendingDocuments(id);
      }
      return project;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project updated");
      closeForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project deleted");
      setDeleteTarget(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteDocumentMutation = useMutation({
    mutationFn: ({ projectId, documentId }: { projectId: number; documentId: number }) =>
      api.delete(`/projects/${projectId}/documents/${documentId}`),
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setEditingProject((current) => {
        if (!current || current.id !== variables.projectId) return current;
        return {
          ...current,
          documents: (current.documents ?? []).filter((doc) => doc.id !== variables.documentId),
        };
      });
      toast.success("Document removed");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;

  function queueDocument() {
    if (!docFile) {
      toast.error("Choose a file to upload");
      return;
    }
    setPendingDocs((current) => [
      ...current,
      {
        localId: `${Date.now()}-${docFile.name}`,
        category: docCategory,
        title: docTitle.trim() || documentCategoryLabel(docCategory),
        file: docFile,
      },
    ]);
    setDocFile(null);
    setDocTitle("");
    toast.success("Document queued — save the project to upload");
  }

  async function openDocumentPreview(projectId: number, document: ProjectDocument) {
    try {
      const blob = await api.getBlob(`/projects/${projectId}/documents/${document.id}/content`);
      const resolvedType = document.content_type || blob.type;
      const blobUrl = URL.createObjectURL(blob);
      const arrayBuffer = needsArrayBufferPreview(resolvedType, document.filename)
        ? await blob.arrayBuffer()
        : undefined;
      setPreviewDoc({
        title: document.title || documentCategoryLabel(document.category),
        filename: document.filename,
        contentType: resolvedType,
        blobUrl,
        arrayBuffer,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to open document");
    }
  }

  function closeDocumentPreview() {
    setPreviewDoc((current) => {
      if (current?.blobUrl) {
        URL.revokeObjectURL(current.blobUrl);
      }
      return null;
    });
  }

  useEffect(() => {
    return () => {
      if (previewDoc?.blobUrl) {
        URL.revokeObjectURL(previewDoc.blobUrl);
      }
    };
  }, [previewDoc?.blobUrl]);

  function onSubmit(values: z.infer<typeof projectSchema>) {
    const payload = {
      ...values,
      contact_persons: values.contact_persons.filter((person) => person.name?.trim()),
    };

    if (editingProject) {
      updateMutation.mutate({ id: editingProject.id, values: payload });
      return;
    }
    createMutation.mutate(payload);
  }

  const savedDocuments = editingProject?.documents ?? [];
  const needle = projectQuery.trim().toLowerCase();
  const projectRows = (projects.data ?? []).filter((item) =>
    !needle || [item.project_no, item.name, item.client_name, item.customer_name].filter(Boolean).join(" ").toLowerCase().includes(needle),
  );

  return (
    <div>
      <PageHeader
        title="Manage projects"
        description="Administer client projects and AMC documentation."
        action={<Button icon="pi pi-plus" onClick={openCreateForm}>Create project</Button>}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 p-3">
          <SearchInput value={projectQuery} onChange={setProjectQuery} placeholder="Search projects" className="w-full sm:w-72" />
          <span className="text-xs tabular-nums text-gray-500">{projectRows.length} of {(projects.data ?? []).length}</span>
        </div>
        <DataTable
          value={projectRows}
          dataKey="id"
          rowHover
          loading={projects.isLoading}
          paginator={projectRows.length > 20}
          rows={20}
          tableStyle={{ minWidth: 860 }}
          emptyMessage={projects.isLoading ? " " : <EmptyState icon="pi pi-folder" text="No projects found." />}
        >
          <Column field="project_no" header="Project no." sortable body={(item: Project) => <span className="whitespace-nowrap font-mono text-xs text-gray-500">{item.project_no}</span>} />
          <Column field="name" header="Name" sortable body={(item: Project) => <Link to={`/projects/${item.id}`} className="font-medium text-gray-900 hover:text-[#1d4ed8]">{item.name}</Link>} />
          <Column field="client_name" header="Client company" sortable />
          <Column field="customer_name" header="Customer" sortable body={(item: Project) => item.customer_name ?? "—"} />
          <Column field="status" header="Status" sortable body={(item: Project) => <Badge variant={projectStatus(item.status).tone}>{projectStatus(item.status).label}</Badge>} />
          <Column header="Documents" body={(item: Project) => {
            const docs = item.documents ?? [];
            return docs.length ? (
              <Button size="sm" variant="ghost" icon="pi pi-paperclip" onClick={() => setDocsModal({ projectId: item.id, projectName: item.name, documents: docs })}>
                {docs.length} {docs.length === 1 ? "file" : "files"}
              </Button>
            ) : <span className="text-gray-400">—</span>;
          }} />
          <Column align="right" style={{ width: 96 }} body={(item: Project) => (
            <div className="flex justify-end gap-1">
              <IconButton icon="pi pi-pencil" label={`Edit ${item.name}`} onClick={() => openEditForm(item)} />
              <IconButton icon="pi pi-trash" label={`Delete ${item.name}`} onClick={() => setDeleteTarget({ id: item.id, name: item.name })} />
            </div>
          )} />
        </DataTable>
      </Card>

      <Drawer
        open={formOpen}
        title={editingProject ? "Edit project" : "Create project"}
        description="Client details, team, contacts and documents."
        onHide={closeForm}
        onSubmit={form.handleSubmit(onSubmit, reportInvalid)}
        footer={
          <>
            <Button variant="outline" onClick={closeForm}>Cancel</Button>
            <Button type="submit" loading={isSaving}>{editingProject ? "Save changes" : "Create project"}</Button>
          </>
        }
      >
        <ProjectFormFields form={form} leads={leadCandidates} members={memberCandidates} loadingPeople={users.isLoading} />
        <FormSection title="Documents" description="Queued files are uploaded when the project is saved.">
          {savedDocuments.length > 0 || pendingDocs.length > 0 ? (
            <div className="rounded border border-gray-200 sm:col-span-2">
              {savedDocuments.map((doc) => (
                <div key={doc.id} className="ui-row">
                  <i className="pi pi-file text-gray-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-gray-900">{doc.title || doc.filename}</p>
                    <p className="truncate text-xs text-gray-500">{documentCategoryLabel(doc.category)} · {doc.filename}</p>
                  </div>
                  <IconButton icon="pi pi-eye" label={`Preview ${doc.filename}`} onClick={() => editingProject && openDocumentPreview(editingProject.id, doc)} />
                  <IconButton
                    icon="pi pi-trash"
                    danger
                    label={`Remove ${doc.filename}`}
                    disabled={deleteDocumentMutation.isPending}
                    onClick={() => editingProject && deleteDocumentMutation.mutate({ projectId: editingProject.id, documentId: doc.id })}
                  />
                </div>
              ))}
              {pendingDocs.map((doc) => (
                <div key={doc.localId} className="ui-row">
                  <i className="pi pi-upload text-gray-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-gray-900">{doc.title}</p>
                    <p className="truncate text-xs text-gray-500">{documentCategoryLabel(doc.category)} · {doc.file.name}</p>
                  </div>
                  <Badge variant="info">Queued</Badge>
                  <IconButton icon="pi pi-times" label={`Remove queued ${doc.file.name}`} onClick={() => setPendingDocs((current) => current.filter((item) => item.localId !== doc.localId))} />
                </div>
              ))}
            </div>
          ) : null}
          <FormField label="Category">
            <Select value={docCategory} onChange={(event) => setDocCategory(event.target.value as ProjectDocumentCategory)}>
              {DOCUMENT_CATEGORIES.map((category) => (
                <option key={category.value} value={category.value}>{category.label}</option>
              ))}
            </Select>
          </FormField>
          <FormField label="Title">
            <Input placeholder={documentCategoryLabel(docCategory)} value={docTitle} onChange={setDocTitle} />
          </FormField>
          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
            <NativeInput
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*"
              fileName={docFile?.name ?? null}
              onChange={(event) => setDocFile(event.target.files?.[0] ?? null)}
            />
            <Button variant="outline" icon="pi pi-plus" onClick={queueDocument}>Add document</Button>
          </div>
        </FormSection>
      </Drawer>

      <FormDialog open={Boolean(docsModal)} title={docsModal ? `Documents · ${docsModal.projectName}` : "Documents"} width={560} onHide={() => setDocsModal(null)}>
        <div className="rounded border border-gray-200">
          {docsModal?.documents.map((doc) => (
            <button key={doc.id} type="button" className="ui-row w-full text-left" onClick={() => openDocumentPreview(docsModal.projectId, doc)}>
              <i className="pi pi-file text-gray-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-gray-900">{doc.title || doc.filename}</span>
                <span className="block truncate text-xs text-gray-500">{documentCategoryLabel(doc.category)} · {doc.filename}</span>
              </span>
              <i className="pi pi-eye text-gray-400" aria-hidden />
            </button>
          ))}
        </div>
      </FormDialog>

      <Backdrop
        isOpen={Boolean(previewDoc)}
        onOpenChange={(open) => (!open ? closeDocumentPreview() : null)}
      >
        <Modal>
          <div
            className="fixed left-1/2 top-1/2 flex h-[min(90vh,880px)] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl outline-none max-sm:max-w-[calc(100%-1.5rem)]"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-gray-900">{previewDoc?.title}</h2>
                <p className="truncate text-xs text-gray-500">{previewDoc?.filename}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {previewDoc ? (
                  <a
                    href={previewDoc.blobUrl}
                    download={previewDoc.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                ) : null}
                <IconButton icon="pi pi-times" label="Close preview" onClick={closeDocumentPreview} />
              </div>
            </div>
            <div className="min-h-0 flex-1 bg-gray-100 p-3">
              {previewDoc &&
              isPreviewableDocument(previewDoc.contentType, previewDoc.filename) ? (
                isImageDocument(previewDoc.contentType, previewDoc.filename) ? (
                  <div className="flex h-full items-center justify-center overflow-auto rounded-lg bg-white p-4">
                    <img
                      src={previewDoc.blobUrl}
                      alt={previewDoc.filename}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : isDocxDocument(previewDoc.contentType, previewDoc.filename) &&
                  previewDoc.arrayBuffer ? (
                  <DocxPreviewPane arrayBuffer={previewDoc.arrayBuffer} />
                ) : isPptxDocument(previewDoc.contentType, previewDoc.filename) &&
                  previewDoc.arrayBuffer ? (
                  <PptxPreviewPane arrayBuffer={previewDoc.arrayBuffer} />
                ) : isTextDocument(previewDoc.contentType, previewDoc.filename) ? (
                  <TextPreviewPane blobUrl={previewDoc.blobUrl} />
                ) : (
                  <iframe
                    title={previewDoc.filename}
                    src={previewDoc.blobUrl}
                    className="h-full w-full rounded-lg border border-gray-200 bg-white"
                  />
                )
              ) : previewDoc ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg bg-white p-8 text-center">
                  <FileText className="h-10 w-10 text-primary" />
                  <p className="text-sm text-gray-700">
                    {isLegacyDocDocument(previewDoc.contentType, previewDoc.filename)
                      ? "Legacy .doc files can’t be previewed in the browser. Re-save as .docx, or download to open locally."
                      : "Preview is not available for this file type. Download it to open locally."}
                  </p>
                  <a
                    href={previewDoc.blobUrl}
                    download={previewDoc.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download {previewDoc.filename}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </Modal>
      </Backdrop>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete project"
        confirmLabel="Delete project"
        pending={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      >
        Delete <strong className="text-gray-900">{deleteTarget?.name}</strong>? This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
