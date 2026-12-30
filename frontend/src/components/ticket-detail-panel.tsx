import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { TabMenu } from "primereact/tabmenu";
import { Timeline } from "primereact/timeline";
import { useEffect, useState, type ReactNode } from "react";

import { api } from "../lib/api";
import { stripFormatting } from "../lib/rich-text";
import { cn, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { ChatAttachmentPreview, isInlineAttachmentPreview } from "./chat-attachment-preview";
import { ConversationReplyBox } from "./conversation-reply-box";
import { FormatChatMessage } from "./format-chat-message";
import { FormattedTextarea } from "./formatted-textarea";
import { issueTypeLabelFromValue, type TicketIssueType } from "./ticket-issue-types";
import { UserAvatar } from "./ui/avatar";
import { Badge, type BadgeVariant } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, EmptyState } from "./ui/card";
import { NativeInput } from "./ui/controls";
import { ConfirmDialog } from "./ui/dialog";
import { FormField } from "./ui/form-field";
import { Select, Textarea } from "./ui/input";
import { toast } from "./ui/toast";

export type MaintenanceTicket = {
  id: number;
  ticket_number: string | null;
  project_id: number;
  category: string;
  issue_type: TicketIssueType | null;
  priority: "P1" | "P2" | "P3";
  status: "open" | "in_progress" | "in_review" | "resolved" | "closed";
  title: string;
  description: string;
  details: string | null;
  source: "email" | "manual";
  reported_on: string | null;
  assignee_id: number | null;
  raised_by: number;
  resolution_summary: string | null;
  resolution_root_cause: string | null;
  resolution_steps: string | null;
  created_at: string;
  resolved_at: string | null;
  closed_at: string | null;
};

type TicketComment = {
  id: number;
  author_id: number;
  author_name?: string | null;
  comment: string;
  created_at: string;
};

type TicketAttachment = {
  id: number;
  filename: string;
  content_type?: string | null;
  size_bytes?: number | null;
  uploaded_by: number;
  uploader_name?: string | null;
  created_at: string;
};

type TicketHistoryEntry = {
  id: number;
  actor_id: number | null;
  actor_name?: string | null;
  action: string;
  detail: string | null;
  created_at: string;
};

const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "in_review", label: "In review" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
] as const;

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const PRIORITY_TONE: Record<MaintenanceTicket["priority"], BadgeVariant> = { P1: "danger", P2: "warning", P3: "neutral" };
const STATUS_TONE: Record<MaintenanceTicket["status"], BadgeVariant> = {
  open: "danger",
  in_progress: "info",
  in_review: "warning",
  resolved: "success",
  closed: "neutral",
};

function ChatBubble({
  isMine,
  name,
  time,
  children,
  variant = "default",
  media = false,
}: {
  isMine: boolean;
  name: string;
  time: string;
  children: ReactNode;
  variant?: "default" | "report" | "internal";
  media?: boolean;
}) {
  return (
    <div className="flex gap-3">
      {variant === "report" ? (
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0f1c2e] text-white">
          <i className="pi pi-ticket text-xs" aria-hidden />
        </span>
      ) : (
        <UserAvatar name={name} size="md" />
      )}
      <div
        className={cn(
          "min-w-0 flex-1 overflow-hidden rounded border",
          variant === "internal" ? "border-[#f1e0b8] bg-[#fffbf2]" : "border-gray-200 bg-white",
        )}
      >
        <div className={cn("flex flex-wrap items-center gap-2 border-b px-3 py-2 text-[13px]", variant === "internal" ? "border-[#f1e0b8] bg-[#fdf6e7]" : "border-gray-200 bg-[var(--ui-subtle)]")}>
          <span className="font-semibold text-gray-900">{name}</span>
          {isMine ? <span className="text-xs text-gray-500">(you)</span> : null}
          <span className="text-xs text-gray-500">{time}</span>
          {variant === "internal" ? (
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-[#8a5a00]">
              <i className="pi pi-lock text-[11px]" aria-hidden />
              Internal note
            </span>
          ) : null}
        </div>
        <div className={cn("p-3 text-[13px] text-gray-800", media && "max-w-md")}>{children}</div>
      </div>
    </div>
  );
}

type TabKey = "conversation" | "resolution" | "attachments" | "history";

export function TicketDetailPanel({
  ticketId,
  canDelete = false,
  onDeleted,
}: {
  ticketId: number;
  canDelete?: boolean;
  onDeleted?: () => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>("conversation");
  const [comment, setComment] = useState("");
  const [conversationPosting, setConversationPosting] = useState(false);
  const [statusComment, setStatusComment] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [resolution, setResolution] = useState({
    resolution_summary: "",
    resolution_root_cause: "",
    resolution_steps: "",
  });

  const ticketQuery = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => api.get<MaintenanceTicket>(`/tickets/${ticketId}`),
  });

  const commentsQuery = useQuery({
    queryKey: ["ticket-comments", ticketId],
    queryFn: () => api.get<TicketComment[]>(`/tickets/${ticketId}/comments`),
  });

  const attachmentsQuery = useQuery({
    queryKey: ["ticket-attachments", ticketId],
    queryFn: () => api.get<TicketAttachment[]>(`/tickets/${ticketId}/attachments`),
  });

  const historyQuery = useQuery({
    queryKey: ["ticket-history", ticketId],
    queryFn: () => api.get<TicketHistoryEntry[]>(`/tickets/${ticketId}/history`),
  });

  const ticket = ticketQuery.data;
  const isClosed = ticket?.status === "closed";
  const canDownloadReport = user?.role === "admin" || user?.role === "team_lead";

  useEffect(() => {
    if (ticket) {
      setResolution({
        resolution_summary: ticket.resolution_summary ?? "",
        resolution_root_cause: ticket.resolution_root_cause ?? "",
        resolution_steps: ticket.resolution_steps ?? "",
      });
    }
  }, [
    ticket?.id,
    ticket?.resolution_summary,
    ticket?.resolution_root_cause,
    ticket?.resolution_steps,
  ]);

  const invalidateTicket = async () => {
    await queryClient.invalidateQueries({ queryKey: ["ticket", ticketId] });
    await queryClient.invalidateQueries({ queryKey: ["tickets"] });
    await queryClient.invalidateQueries({ queryKey: ["ticket-history", ticketId] });
  };

  const statusMutation = useMutation({
    mutationFn: (status: MaintenanceTicket["status"]) =>
      api.put<MaintenanceTicket>(`/tickets/${ticketId}`, {
        status,
        status_comment: statusComment.trim() || undefined,
      }),
    onSuccess: async () => {
      setStatusComment("");
      await invalidateTicket();
      toast.success("Status updated");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/tickets/${ticketId}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tickets"] });
      await queryClient.removeQueries({ queryKey: ["ticket", ticketId] });
      setConfirmDelete(false);
      toast.success(
        ticket?.ticket_number != null ? `Ticket #${ticket.ticket_number} deleted` : "Ticket deleted",
      );
      onDeleted?.();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const handleConversationPost = async (
    text: string,
    options: { internal: boolean; files: File[] },
  ) => {
    setConversationPosting(true);
    try {
      for (const file of options.files) {
        const form = new FormData();
        form.append("file", file);
        await api.postForm(`/tickets/${ticketId}/attachments`, form);
      }

      if (text) {
        const body = options.internal ? `[Internal] ${text}` : text;
        await api.post(`/tickets/${ticketId}/comments`, { comment: body });
      }

      setComment("");
      await queryClient.invalidateQueries({ queryKey: ["ticket-comments", ticketId] });
      await queryClient.invalidateQueries({ queryKey: ["ticket-attachments", ticketId] });
      await queryClient.invalidateQueries({ queryKey: ["ticket-history", ticketId] });

      if (options.files.length > 0) {
        toast.success(
          text
            ? "Reply posted with attachments"
            : `${options.files.length} attachment(s) uploaded`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to post reply");
    } finally {
      setConversationPosting(false);
    }
  };

  const downloadAttachment = async (attachmentId: number, filename: string) => {
    try {
      const blob = await api.getBlob(`/tickets/${ticketId}/attachments/${attachmentId}/content`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed");
    }
  };

  const resolutionMutation = useMutation({
    mutationFn: () =>
      api.put<MaintenanceTicket>(`/tickets/${ticketId}/resolution`, resolution),
    onSuccess: async () => {
      await invalidateTicket();
      toast.success("Resolution saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api.postForm<TicketAttachment>(`/tickets/${ticketId}/attachments`, form);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["ticket-attachments", ticketId] });
      await queryClient.invalidateQueries({ queryKey: ["ticket-history", ticketId] });
      toast.success("Attachment uploaded");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (ticketQuery.isLoading) {
    return <Skeleton height="420px" />;
  }

  if (!ticket) {
    return (
      <Card>
        <EmptyState icon="pi pi-ticket" text="Ticket not found." />
      </Card>
    );
  }

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: "conversation", label: "Conversation", count: commentsQuery.data?.length },
    { key: "resolution", label: "Resolution" },
    { key: "attachments", label: "Attachments", count: attachmentsQuery.data?.length },
    { key: "history", label: "History", count: historyQuery.data?.length },
  ];

  const downloadReport = () =>
    api
      .getBlob(`/tickets/${ticketId}/issue-report`)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `ticket-${ticket.ticket_number ?? ticket.id}-report.txt`;
        anchor.click();
        URL.revokeObjectURL(url);
      })
      .catch((error: Error) => toast.error(error.message));

  const facts: Array<[string, ReactNode]> = [
    ["Ticket ID", <span className="font-mono">#{ticket.ticket_number ?? ticket.id}</span>],
    ["Priority", <Badge variant={PRIORITY_TONE[ticket.priority]}>{ticket.priority}</Badge>],
    ["Issue type", issueTypeLabelFromValue(ticket.issue_type)],
    ["Source", formatLabel(ticket.source)],
    ["Reported on", formatDateTime(ticket.reported_on ?? ticket.created_at)],
    ["Opened", formatDateTime(ticket.created_at)],
    ...(ticket.resolved_at ? ([["Resolved", formatDateTime(ticket.resolved_at)]] as Array<[string, ReactNode]>) : []),
    ...(ticket.closed_at ? ([["Closed", formatDateTime(ticket.closed_at)]] as Array<[string, ReactNode]>) : []),
  ];

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="font-mono text-xs text-gray-500">#{ticket.ticket_number ?? ticket.id}</span>
            <Badge variant={STATUS_TONE[ticket.status]} format>{ticket.status}</Badge>
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-gray-900">{ticket.title}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDownloadReport ? (
            <Button variant="outline" icon="pi pi-download" onClick={() => void downloadReport()}>
              Issue report
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="ghost" icon="pi pi-trash" className="text-rose-600" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-[420px] flex-col lg:flex-row-reverse">
        <aside className="w-full shrink-0 space-y-5 border-b border-gray-200 bg-[var(--ui-subtle)] p-5 lg:w-[300px] lg:border-b-0 lg:border-l">
          <div className="space-y-3">
            <FormField label="Status">
              <Select
                value={ticket.status}
                disabled={statusMutation.isPending}
                onChange={(event) => statusMutation.mutate(event.target.value as MaintenanceTicket["status"])}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Status note" hint="Optional. Saved with the next status change.">
              <Textarea rows={3} value={statusComment} onChange={setStatusComment} placeholder="Reason for the change" />
            </FormField>
          </div>
          <div className="border-t border-gray-200 pt-4">
            <p className="ui-overline mb-3">Details</p>
            <dl className="space-y-2.5 text-[13px]">
              {facts.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
                  <dt className="text-gray-500">{label}</dt>
                  <dd className="font-medium text-gray-900">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="overflow-x-auto border-b border-gray-200 px-2">
            <TabMenu
              model={tabs.map((item) => ({
                label: item.label,
                template: (_item, options) => (
                  <a className={options.className} onClick={options.onClick} role="tab" aria-selected={tab === item.key}>
                    <span className="whitespace-nowrap">{item.label}</span>
                    {item.count ? <span className="ui-count">{item.count}</span> : null}
                  </a>
                ),
              }))}
              activeIndex={tabs.findIndex((item) => item.key === tab)}
              onTabChange={(event) => setTab(tabs[event.index].key)}
            />
          </div>

          <div className="min-h-[360px] flex-1 p-5">
        {tab === "conversation" ? (
          <div className="space-y-4">
            <ChatBubble
              isMine={false}
              name="Original report"
              time={formatDateTime(ticket.reported_on ?? ticket.created_at)}
              variant="report"
            >
              <FormatChatMessage text={ticket.description} />
              {ticket.details ? (
                <div className="mt-2 border-t border-gray-200 pt-2">
                  <FormatChatMessage text={ticket.details} />
                </div>
              ) : null}
            </ChatBubble>

            {[
              ...(commentsQuery.data ?? []).map((item) => ({
                kind: "comment" as const,
                at: item.created_at,
                item,
              })),
              ...(attachmentsQuery.data ?? []).map((item) => ({
                kind: "attachment" as const,
                at: item.created_at,
                item,
              })),
            ]
              .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
              .map((entry) => {
                if (entry.kind === "comment") {
                  const item = entry.item;
                  const isMine = item.author_id === user?.id;
                  const isInternal = item.comment.startsWith("[Internal]");
                  const body = isInternal
                    ? item.comment.replace(/^\[Internal\]\s*/, "")
                    : item.comment;

                  return (
                    <ChatBubble
                      key={`comment-${item.id}`}
                      isMine={isMine}
                      name={item.author_name ?? `User #${item.author_id}`}
                      time={formatDateTime(item.created_at)}
                      variant={isInternal ? "internal" : "default"}
                    >
                      <FormatChatMessage text={body} />
                    </ChatBubble>
                  );
                }

                const item = entry.item;
                const isMine = item.uploaded_by === user?.id;
                const inlinePreview = isInlineAttachmentPreview(item.content_type, item.filename);

                return (
                  <ChatBubble
                    key={`attachment-${item.id}`}
                    isMine={isMine}
                    name={item.uploader_name ?? `User #${item.uploaded_by}`}
                    time={formatDateTime(item.created_at)}
                    media={inlinePreview}
                  >
                    <ChatAttachmentPreview
                      contentPath={`/tickets/${ticketId}/attachments/${item.id}/content`}
                      filename={item.filename}
                      contentType={item.content_type}
                      onDownload={() => downloadAttachment(item.id, item.filename)}
                    />
                  </ChatBubble>
                );
              })}

            <div className="pt-2">
              <ConversationReplyBox
                value={comment}
                onChange={setComment}
                disabled={isClosed}
                posting={conversationPosting}
                onPost={(text, options) => handleConversationPost(text, options)}
              />
            </div>
          </div>
        ) : null}

        {tab === "resolution" ? (
          <div className="space-y-5">
            {isClosed ? <Message severity="warn" className="w-full" text="This ticket is closed. Resolution fields are read-only." /> : null}
            {[
              { key: "resolution_summary" as const, label: "Summary", rows: 3 },
              { key: "resolution_root_cause" as const, label: "Root cause", rows: 4 },
              { key: "resolution_steps" as const, label: "Steps taken", rows: 4 },
            ].map((field) => (
              <FormField key={field.key} label={field.label}>
                <FormattedTextarea
                  compact
                  emoji={false}
                  rows={field.rows}
                  disabled={isClosed}
                  value={resolution[field.key]}
                  onChange={(next) => setResolution((current) => ({ ...current, [field.key]: next }))}
                  placeholder={`Enter ${field.label.toLowerCase()}`}
                />
              </FormField>
            ))}
            <div className="flex justify-end">
              <Button disabled={isClosed} loading={resolutionMutation.isPending} onClick={() => resolutionMutation.mutate()}>
                Save resolution
              </Button>
            </div>
          </div>
        ) : null}

        {tab === "attachments" ? (
          <div className="space-y-4">
            <NativeInput
              type="file"
              disabled={uploadMutation.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) uploadMutation.mutate(file);
              }}
            />
            <div className="overflow-hidden rounded border border-gray-200">
              <DataTable value={attachmentsQuery.data ?? []} dataKey="id" emptyMessage={<EmptyState icon="pi pi-paperclip" text="No attachments yet." />}>
                <Column header="File" body={(item: TicketAttachment) => <span className="font-medium text-gray-900">{item.filename}</span>} />
                <Column header="Uploaded by" body={(item: TicketAttachment) => item.uploader_name ?? `User #${item.uploaded_by}`} />
                <Column header="Date" body={(item: TicketAttachment) => formatDateTime(item.created_at)} />
                <Column header="Size" body={(item: TicketAttachment) => (item.size_bytes ? `${(item.size_bytes / 1024).toFixed(1)} KB` : "—")} />
                <Column
                  align="right"
                  body={(item: TicketAttachment) => (
                    <Button size="sm" variant="outline" icon="pi pi-download" onClick={() => void downloadAttachment(item.id, item.filename)}>
                      Download
                    </Button>
                  )}
                />
              </DataTable>
            </div>
          </div>
        ) : null}

        {tab === "history" ? (
          <div>
            <Timeline
              className="ui-timeline"
              value={historyQuery.data ?? []}
              align="left"
              content={(item: TicketHistoryEntry) => (
                <div className="pb-5">
                  <p className="text-[13px] font-medium text-gray-900">{formatLabel(item.action)}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {item.actor_name ?? "System"} · {formatDateTime(item.created_at)}
                  </p>
                  {item.detail ? <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-gray-600">{stripFormatting(item.detail)}</p> : null}
                </div>
              )}
            />
            {historyQuery.data?.length === 0 ? <EmptyState icon="pi pi-history" text="No history yet." /> : null}
          </div>
        ) : null}
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete ticket"
        confirmLabel="Delete ticket"
        pending={deleteMutation.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
      >
        Delete <strong className="text-gray-900">#{ticket.ticket_number ?? ticket.id} · {ticket.title}</strong>? The ticket, its comments and attachments will be permanently removed.
      </ConfirmDialog>
    </Card>
  );
}
