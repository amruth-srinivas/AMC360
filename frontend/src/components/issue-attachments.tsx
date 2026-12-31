import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Paperclip, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "./ui/toast";

import { api } from "../lib/api";
import { formatDate } from "../lib/utils";
import { ChatAttachmentPreview } from "./chat-attachment-preview";
import { isImageDocument } from "./pptx-preview-pane";
import { Button } from "./ui/button";

export type IssueAttachment = {
  id: number;
  issue_id: number;
  filename: string;
  content_type: string | null;
  size_bytes: number | null;
  uploaded_by: number;
  uploader_name: string | null;
  created_at: string;
};

const MAX_PENDING_FILES = 8;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ACCEPT = "image/*,.png,.jpg,.jpeg,.gif,.webp,.bmp,.pdf";

function formatSize(bytes: number | null | undefined) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function filterAttachmentFiles(incoming: File[], existing: File[]) {
  const next = [...existing];
  for (const file of incoming) {
    if (next.length >= MAX_PENDING_FILES) {
      toast.error(`You can attach up to ${MAX_PENDING_FILES} files`);
      break;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error(`${file.name} is larger than 15 MB`);
      continue;
    }
    next.push(file);
  }
  return next;
}

export async function uploadIssueAttachments(
  projectId: number,
  issueId: number,
  files: File[],
) {
  for (const file of files) {
    const form = new FormData();
    form.append("file", file);
    await api.postForm<IssueAttachment>(
      `/projects/${projectId}/issues/${issueId}/attachments`,
      form,
    );
  }
}

export function PendingAttachmentPicker({
  files,
  onChange,
}: {
  files: File[];
  onChange: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previews = useMemo(
    () =>
      files.map((file) => ({
        file,
        url: isImageDocument(file.type, file.name) ? URL.createObjectURL(file) : null,
      })),
    [files],
  );

  useEffect(() => {
    return () => {
      for (const item of previews) {
        if (item.url) URL.revokeObjectURL(item.url);
      }
    };
  }, [previews]);

  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">
        Attachments
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          if (selected.length) onChange(filterAttachmentFiles(selected, files));
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 bg-gray-50/70 px-3 py-3 text-sm text-gray-600 hover:border-gray-300 hover:bg-gray-50"
      >
        <ImagePlus className="h-4 w-4 text-gray-400" />
        Add screenshots or reference images
      </button>
      {previews.length > 0 ? (
        <ul className="mt-2 grid grid-cols-2 gap-2">
          {previews.map(({ file, url }, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="relative overflow-hidden rounded-lg border border-gray-200 bg-white"
            >
              {url ? (
                <img src={url} alt={file.name} className="h-24 w-full object-cover" />
              ) : (
                <div className="flex h-24 items-center gap-2 px-3 text-xs text-gray-600">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <span className="truncate">{file.name}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => onChange(files.filter((_, i) => i !== index))}
                className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1 text-gray-500 shadow-sm hover:bg-white hover:text-gray-800"
                aria-label={`Remove ${file.name}`}
              >
                <X className="h-3 w-3" />
              </button>
              <p className="truncate px-2 py-1 text-[11px] text-gray-500">
                {file.name}
                {file.size ? ` · ${formatSize(file.size)}` : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function IssueAttachmentsSection({
  projectId,
  issueId,
  currentUserId,
  canManage,
}: {
  projectId: number;
  issueId: number;
  currentUserId?: number;
  canManage?: boolean;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const query = useQuery({
    queryKey: ["issue-attachments", projectId, issueId],
    queryFn: () =>
      api.get<IssueAttachment[]>(`/projects/${projectId}/issues/${issueId}/attachments`),
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadIssueAttachments(projectId, issueId, files),
    onSuccess: () => {
      toast.success("Attachment added");
      void queryClient.invalidateQueries({ queryKey: ["issue-attachments", projectId, issueId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: number) =>
      api.delete(`/projects/${projectId}/issues/${issueId}/attachments/${attachmentId}`),
    onSuccess: () => {
      toast.success("Attachment removed");
      void queryClient.invalidateQueries({ queryKey: ["issue-attachments", projectId, issueId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const items = query.data ?? [];

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
          Attachments
        </h3>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(event) => {
            const selected = Array.from(event.target.files ?? []);
            if (selected.length) {
              const accepted = filterAttachmentFiles(selected, []);
              if (accepted.length) uploadMutation.mutate(accepted);
            }
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1.5"
          disabled={uploadMutation.isPending}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          {uploadMutation.isPending ? "Uploading…" : "Add images"}
        </Button>
      </div>

      {query.isLoading ? (
        <p className="text-sm text-gray-400">Loading attachments…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-center text-sm text-gray-400">
          No reference images yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const contentPath = `/projects/${projectId}/issues/${issueId}/attachments/${item.id}/content`;
            const canDelete = canManage || item.uploaded_by === currentUserId;
            return (
              <li key={item.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <ChatAttachmentPreview
                  contentPath={contentPath}
                  filename={item.filename}
                  contentType={item.content_type}
                  onDownload={() => {
                    void api
                      .getBlob(contentPath)
                      .then((blob) => {
                        const url = URL.createObjectURL(blob);
                        const anchor = document.createElement("a");
                        anchor.href = url;
                        anchor.download = item.filename;
                        anchor.click();
                        URL.revokeObjectURL(url);
                      })
                      .catch((error: Error) => toast.error(error.message));
                  }}
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] text-gray-400">
                    {item.uploader_name ?? "User"} · {formatDate(item.created_at)}
                    {item.size_bytes ? ` · ${formatSize(item.size_bytes)}` : ""}
                  </p>
                  {canDelete ? (
                    <button
                      type="button"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(item.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
