import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../lib/api";
import { formatDay } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState, Section } from "./ui/card";
import { DateInput } from "./ui/controls";
import { FormDialog } from "./ui/dialog";
import { FormField } from "./ui/form-field";
import { Input, Select, Textarea } from "./ui/input";
import { toast } from "./ui/toast";

export type InternReport = {
  id: number;
  intern_id: number;
  intern_name: string;
  kind: "weekly" | "internship" | "other";
  title: string;
  period_start: string | null;
  period_end: string | null;
  notes: string | null;
  filename: string;
  reviewed_at: string | null;
  reviewer_name: string | null;
  review_note: string | null;
  created_at: string;
};

const KIND_LABEL = {
  weekly: "Weekly report",
  internship: "Internship report",
  other: "Other",
};

export function InternReportsPanel({
  internId,
  canUpload = false,
  canReview = false,
}: {
  internId?: number;
  canUpload?: boolean;
  canReview?: boolean;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<InternReport["kind"]>("weekly");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [reviewId, setReviewId] = useState<number | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  const reports = useQuery({
    queryKey: ["intern-reports", internId ?? user?.id ?? "all"],
    queryFn: () => api.get<InternReport[]>(internId ? `/interns/reports?intern_id=${internId}` : "/interns/reports"),
  });

  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose a file to upload");
      const data = new FormData();
      data.append("kind", kind);
      data.append("title", title.trim());
      if (start) data.append("period_start", start);
      if (end) data.append("period_end", end);
      if (notes.trim()) data.append("notes", notes.trim());
      data.append("file", file);
      return api.postForm<InternReport>("/interns/reports", data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["intern-reports"] });
      await queryClient.invalidateQueries({ queryKey: ["interns"] });
      toast.success("Report uploaded");
      setOpen(false);
      setTitle("");
      setStart("");
      setEnd("");
      setNotes("");
      setFile(null);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const review = useMutation({
    mutationFn: () => api.put(`/interns/reports/${reviewId}/review`, { review_note: reviewNote.trim() || null }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["intern-reports"] });
      await queryClient.invalidateQueries({ queryKey: ["interns"] });
      toast.success("Report marked as reviewed");
      setReviewId(null);
      setReviewNote("");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/interns/reports/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["intern-reports"] });
      await queryClient.invalidateQueries({ queryKey: ["interns"] });
      toast.success("Report removed");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const download = async (report: InternReport) => {
    try {
      const blob = await api.getBlob(`/interns/reports/${report.id}/file`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = report.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to download report");
    }
  };

  const rows = reports.data ?? [];

  return (
    <>
      <Section
        title="Internship reports"
        meta={rows.length}
        action={
          canUpload ? (
            <Button type="button" onClick={() => setOpen(true)}>
              Upload report
            </Button>
          ) : null
        }
      >
        {rows.length ? (
          <div className="divide-y divide-gray-100">
            {rows.map((report) => (
              <div key={report.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-gray-900">{report.title}</p>
                    <Badge variant="neutral">{KIND_LABEL[report.kind]}</Badge>
                    <Badge variant={report.reviewed_at ? "success" : "warning"}>
                      {report.reviewed_at ? "Reviewed" : "Pending review"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {report.intern_name}
                    {report.period_start ? ` · ${formatDay(report.period_start)}` : ""}
                    {report.period_end ? ` – ${formatDay(report.period_end)}` : ""}
                    {` · ${formatDay(report.created_at)}`}
                  </p>
                  {report.notes ? <p className="mt-1 text-[13px] text-gray-600">{report.notes}</p> : null}
                  {report.review_note ? (
                    <p className="mt-1 text-[13px] text-gray-600">
                      {report.reviewer_name ? `${report.reviewer_name}: ` : ""}
                      {report.review_note}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button type="button" variant="outline" onClick={() => void download(report)}>
                    Download
                  </Button>
                  {canReview && !report.reviewed_at ? (
                    <Button type="button" variant="outline" onClick={() => setReviewId(report.id)}>
                      Mark reviewed
                    </Button>
                  ) : null}
                  {canUpload || user?.role === "admin" ? (
                    <Button type="button" variant="outline" onClick={() => remove.mutate(report.id)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon="pi pi-file" text="No internship reports uploaded yet." />
        )}
      </Section>

      <FormDialog
        open={open}
        title="Upload report"
        onHide={() => setOpen(false)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              loading={upload.isPending}
              onClick={() => {
                if (title.trim().length < 2) {
                  toast.error("Enter a report title");
                  return;
                }
                upload.mutate();
              }}
            >
              Upload
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Type" required>
            <Select value={kind} onChange={(event) => setKind(event.target.value as InternReport["kind"])}>
              <option value="weekly">Weekly report</option>
              <option value="internship">Internship report</option>
              <option value="other">Other</option>
            </Select>
          </FormField>
          <FormField label="Title" required>
            <Input value={title} onChange={setTitle} placeholder="Week 3 progress" />
          </FormField>
          <FormField label="Period start">
            <DateInput value={start} onChange={setStart} />
          </FormField>
          <FormField label="Period end">
            <DateInput value={end} onChange={setEnd} />
          </FormField>
          <FormField label="Notes" className="sm:col-span-2">
            <Textarea value={notes} onChange={setNotes} rows={3} />
          </FormField>
          <FormField label="File" required className="sm:col-span-2" hint="PDF, Word, text, or image up to 15 MB.">
            <input
              type="file"
              accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </FormField>
        </div>
      </FormDialog>

      <FormDialog
        open={reviewId !== null}
        title="Mark report reviewed"
        onHide={() => setReviewId(null)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setReviewId(null)}>
              Cancel
            </Button>
            <Button type="button" loading={review.isPending} onClick={() => review.mutate()}>
              Save review
            </Button>
          </>
        }
      >
        <FormField label="Note">
          <Textarea value={reviewNote} onChange={setReviewNote} rows={3} placeholder="Optional feedback" />
        </FormField>
      </FormDialog>
    </>
  );
}
