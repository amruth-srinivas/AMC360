import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { SelectButton } from "primereact/selectbutton";
import { useState } from "react";
import { Link } from "react-router-dom";

import { api } from "../lib/api";
import { formatDate } from "../lib/utils";
import { FormattedTextarea } from "./formatted-textarea";
import { TicketDetailPanel, type MaintenanceTicket } from "./ticket-detail-panel";
import { TICKET_ISSUE_TYPES, issueTypeLabelFromValue, type TicketIssueType } from "./ticket-issue-types";
import { Badge } from "./ui/badge";
import { Button, IconButton } from "./ui/button";
import { EmptyState, Section } from "./ui/card";
import { ConfirmDialog, Drawer } from "./ui/dialog";
import { FormField, FormSection } from "./ui/form-field";
import { Input, SearchInput, Select } from "./ui/input";
import { toast } from "./ui/toast";

type RaiseTicketDraft = {
  issue_type: TicketIssueType;
  priority: "P1" | "P2" | "P3";
  source: "email" | "manual";
  title: string;
  description: string;
  details: string;
  reported_on: string;
};

function emptyDraft(): RaiseTicketDraft {
  return {
    issue_type: "application_crash",
    priority: "P2",
    source: "manual",
    title: "",
    description: "",
    details: "",
    reported_on: "",
  };
}

function priorityVariant(priority: MaintenanceTicket["priority"]) {
  if (priority === "P1") return "danger" as const;
  if (priority === "P2") return "warning" as const;
  return "neutral" as const;
}

function ticketStatusVariant(status: MaintenanceTicket["status"]) {
  if (status === "open") return "danger" as const;
  if (status === "in_progress") return "info" as const;
  if (status === "in_review") return "warning" as const;
  if (status === "resolved") return "success" as const;
  return "neutral" as const;
}

const PRIORITIES = ["P1", "P2", "P3"];
const SOURCES = [
  { label: "Manual", value: "manual" },
  { label: "Email", value: "email" },
];
const STATUS_FILTERS = [
  { label: "All", value: "all" },
  { label: "Open", value: "open" },
  { label: "Done", value: "done" },
];
const isDone = (ticket: MaintenanceTicket) => ticket.status === "resolved" || ticket.status === "closed";
export function ProjectTicketsPanel({
  projectId,
  canManage = true,
}: {
  projectId: number;
  canManage?: boolean;
}) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState<RaiseTicketDraft>(emptyDraft);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceTicket | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const update = <K extends keyof RaiseTicketDraft>(key: K, value: RaiseTicketDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const ticketsQuery = useQuery({
    queryKey: ["tickets", projectId],
    queryFn: () => api.get<MaintenanceTicket[]>(`/tickets?project_id=${projectId}`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<MaintenanceTicket>("/tickets", {
        project_id: projectId,
        category: "incident",
        issue_type: draft.issue_type,
        priority: draft.priority,
        source: draft.source,
        title: draft.title.trim(),
        description: draft.description.trim(),
        details: draft.details.trim() || undefined,
        reported_on: draft.reported_on
          ? new Date(draft.reported_on).toISOString()
          : undefined,
      }),
    onSuccess: async (ticket) => {
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      await queryClient.invalidateQueries({ queryKey: ["tickets", projectId] });
      closeCreate();
      setSelectedTicketId(ticket.id);
      toast.success(`Ticket #${ticket.ticket_number ?? ticket.id} raised`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (ticketId: number) => api.delete(`/tickets/${ticketId}`),
    onSuccess: async () => {
      const number = deleteTarget?.ticket_number ?? deleteTarget?.id;
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      await queryClient.invalidateQueries({ queryKey: ["tickets", projectId] });
      setDeleteTarget(null);
      if (deleteTarget && selectedTicketId === deleteTarget.id) {
        setSelectedTicketId(null);
      }
      toast.success(number != null ? `Ticket #${number} deleted` : "Ticket deleted");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const tickets = ticketsQuery.data ?? [];
  const canSubmit =
    draft.title.trim().length >= 2 &&
    draft.description.trim().length >= 2 &&
    !createMutation.isPending;

  function openCreate() {
    setDraft(emptyDraft());
    setCreateOpen(true);
  }

  function closeCreate() {
    setCreateOpen(false);
    setDraft(emptyDraft());
  }

  const needle = query.trim().toLowerCase();
  const rows = tickets.filter((ticket) => {
    if (filter === "open" && isDone(ticket)) return false;
    if (filter === "done" && !isDone(ticket)) return false;
    return !needle || `${ticket.ticket_number ?? ticket.id} ${ticket.title} ${issueTypeLabelFromValue(ticket.issue_type)}`.toLowerCase().includes(needle);
  });

  if (selectedTicketId) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="outline" icon="pi pi-arrow-left" onClick={() => setSelectedTicketId(null)}>
            All tickets
          </Button>
          <Link to={`/tickets/${selectedTicketId}`} className="ui-link inline-flex items-center gap-1.5 text-[13px]">
            Open in full page <i className="pi pi-external-link text-[11px]" aria-hidden />
          </Link>
        </div>
        <TicketDetailPanel ticketId={selectedTicketId} canDelete={canManage} onDeleted={() => setSelectedTicketId(null)} />
      </div>
    );
  }

  return (
    <>
      <Section
        title={canManage ? "Maintenance tickets" : "Tickets assigned to you"}
        meta={tickets.length}
        flush
        className="overflow-hidden"
        action={canManage ? <Button size="sm" icon="pi pi-plus" onClick={openCreate}>Raise ticket</Button> : null}
      >
        {tickets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 p-3">
            <SearchInput value={query} onChange={setQuery} placeholder="Search tickets" className="w-full sm:w-72" />
            <SelectButton className="ui-segmented" value={filter} options={STATUS_FILTERS} allowEmpty={false} onChange={(e) => e.value && setFilter(e.value)} />
          </div>
        ) : null}
        <DataTable
          value={rows}
          dataKey="id"
          rowHover
          className="ui-table-clickable"
          loading={ticketsQuery.isLoading}
          paginator={rows.length > 20}
          rows={20}
          tableStyle={{ minWidth: 820 }}
          onRowClick={(event) => setSelectedTicketId((event.data as MaintenanceTicket).id)}
          emptyMessage={
            ticketsQuery.isLoading ? " " : (
              <EmptyState
                icon="pi pi-ticket"
                text={tickets.length ? "No tickets match your filters." : canManage ? "No tickets have been raised for this project." : "No tickets are assigned to you."}
              />
            )
          }
        >
          <Column field="id" header="Ticket" sortable style={{ width: 110 }} body={(t: MaintenanceTicket) => <span className="whitespace-nowrap font-mono text-xs text-gray-500">#{t.ticket_number ?? t.id}</span>} />
          <Column field="title" header="Issue" sortable body={(t: MaintenanceTicket) => <button type="button" className="text-left font-medium text-gray-900 hover:text-[#1d4ed8]" onClick={() => setSelectedTicketId(t.id)}>{t.title}</button>} />
          <Column field="issue_type" header="Type" sortable body={(t: MaintenanceTicket) => <span className="text-gray-600">{issueTypeLabelFromValue(t.issue_type)}</span>} />
          <Column field="priority" header="Priority" sortable body={(t: MaintenanceTicket) => <Badge variant={priorityVariant(t.priority)}>{t.priority}</Badge>} />
          <Column field="status" header="Status" sortable body={(t: MaintenanceTicket) => <Badge variant={ticketStatusVariant(t.status)} format>{t.status}</Badge>} />
          <Column field="created_at" header="Reported" sortable body={(t: MaintenanceTicket) => <span className="whitespace-nowrap text-gray-600">{formatDate(t.reported_on ?? t.created_at)}</span>} />
          {canManage ? (
            <Column
              align="right"
              style={{ width: 56 }}
              body={(t: MaintenanceTicket) => (
                <IconButton
                  icon="pi pi-trash"
                  label={`Delete ticket #${t.ticket_number ?? t.id}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setDeleteTarget(t);
                  }}
                />
              )}
            />
          ) : null}
        </DataTable>
      </Section>

      <Drawer
        open={createOpen}
        title="New maintenance ticket"
        description="A unique 4-digit ticket number is assigned on submit."
        onHide={closeCreate}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) createMutation.mutate();
        }}
        footer={
          <>
            <Button variant="outline" onClick={closeCreate}>Cancel</Button>
            <Button type="submit" disabled={!canSubmit} loading={createMutation.isPending}>Raise ticket</Button>
          </>
        }
      >
        <FormSection title="Issue">
          <FormField label="Title" required className="sm:col-span-2">
            <Input value={draft.title} onChange={(v) => update("title", v)} placeholder="e.g. RFID endpoint mismatch" autoFocus />
          </FormField>
          <FormField label="Issue type" className="sm:col-span-2">
            <Select value={draft.issue_type} onChange={(e) => update("issue_type", e.target.value as TicketIssueType)}>
              {TICKET_ISSUE_TYPES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </FormField>
          <FormField label="Priority">
            <SelectButton className="ui-segmented ui-segmented-block" value={draft.priority} options={PRIORITIES} allowEmpty={false} onChange={(e) => e.value && update("priority", e.value)} />
          </FormField>
          <FormField label="Source">
            <SelectButton className="ui-segmented ui-segmented-block" value={draft.source} options={SOURCES} allowEmpty={false} onChange={(e) => e.value && update("source", e.value)} />
          </FormField>
          <FormField label="Reported on" hint="Leave blank to use the current time." className="sm:col-span-2">
            <Input type="datetime-local" value={draft.reported_on} onChange={(v) => update("reported_on", v)} />
          </FormField>
        </FormSection>
        <FormSection title="Details">
          <FormField label="Description" required className="sm:col-span-2">
            <FormattedTextarea rows={6} emoji={false} value={draft.description} onChange={(v) => update("description", v)} placeholder="What happened? Include user impact, error messages and when it started." />
          </FormField>
          <FormField label="Additional details" className="sm:col-span-2">
            <FormattedTextarea rows={4} compact emoji={false} value={draft.details} onChange={(v) => update("details", v)} placeholder="Environment, URLs, endpoints, steps to reproduce" />
          </FormField>
        </FormSection>
      </Drawer>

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
