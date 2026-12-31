import { NativeInput, NativeTextarea } from "./ui/controls";
import { ChevronDown, ChevronLeft, Download, FileText, FileType, NotebookPen, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Modal } from "./ui/dialog";
import { toast } from "./ui/toast";

import { Backdrop } from "./ui/dialog";
import { Button } from "./ui/button";
import {
  downloadBlob,
  downloadMinutesDocx,
  downloadMinutesPdf,
  formatMinutesText,
  minutesFilename,
} from "./minutes-export";
import { formatDate } from "../lib/utils";

export type MeetingPoint = {
  id: string;
  text: string;
};

export type MeetingAction = {
  id: string;
  text: string;
  owner_id: number | null;
  owner_name: string | null;
  owner_ids: number[];
  owner_names: string[];
  due: string | null;
};

export type EventMinutes = {
  discussion: MeetingPoint[];
  decisions: MeetingPoint[];
  actions: MeetingAction[];
  attendees: string[];
  notes: string;
  updated_at?: string | null;
  updated_by_id?: number | null;
  updated_by_name?: string | null;
};

export function emptyMinutes(): EventMinutes {
  return {
    discussion: [],
    decisions: [],
    actions: [],
    attendees: [],
    notes: "",
  };
}

function emptyAction(): MeetingAction {
  return {
    id: newPointId(),
    text: "",
    owner_id: null,
    owner_name: null,
    owner_ids: [],
    owner_names: [],
    due: null,
  };
}

export function normalizeMinutes(raw?: Partial<EventMinutes> | null): EventMinutes {
  return {
    discussion: Array.isArray(raw?.discussion) ? raw.discussion.map(clonePoint) : [],
    decisions: Array.isArray(raw?.decisions) ? raw.decisions.map(clonePoint) : [],
    actions: Array.isArray(raw?.actions) ? raw.actions.map(cloneAction) : [],
    attendees: Array.isArray(raw?.attendees)
      ? raw.attendees.map((name) => name.trim()).filter(Boolean)
      : [],
    notes: raw?.notes ?? "",
    updated_at: raw?.updated_at ?? null,
    updated_by_id: raw?.updated_by_id ?? null,
    updated_by_name: raw?.updated_by_name ?? null,
  };
}

export function compactMinutes(minutes: EventMinutes): EventMinutes {
  const next = normalizeMinutes(minutes);
  return {
    ...next,
    discussion: next.discussion.filter((item) => item.text.trim()),
    decisions: next.decisions.filter((item) => item.text.trim()),
    actions: next.actions.filter((item) => item.text.trim()),
    attendees: next.attendees.map((name) => name.trim()).filter(Boolean),
    notes: next.notes.trim(),
  };
}

export function minutesHasContent(minutes?: EventMinutes | null) {
  if (!minutes) return false;
  return (
    minutes.discussion.some((item) => item.text.trim()) ||
    minutes.decisions.some((item) => item.text.trim()) ||
    minutes.actions.some((item) => item.text.trim()) ||
    Boolean(minutes.notes.trim())
  );
}

export function minutesSummary(minutes?: EventMinutes | null) {
  if (!minutes) return "No minutes yet";
  const discussion = minutes.discussion.filter((item) => item.text.trim()).length;
  const decisions = minutes.decisions.filter((item) => item.text.trim()).length;
  const actions = minutes.actions.filter((item) => item.text.trim()).length;
  const parts: string[] = [];
  if (discussion) parts.push(`${discussion} discussion`);
  if (decisions) parts.push(`${decisions} decision${decisions === 1 ? "" : "s"}`);
  if (actions) parts.push(`${actions} action${actions === 1 ? "" : "s"}`);
  if (minutes.notes.trim() && parts.length === 0) parts.push("Notes recorded");
  return parts.length ? parts.join(" · ") : "No minutes yet";
}

function clonePoint(item: MeetingPoint): MeetingPoint {
  return { id: item.id || newPointId(), text: item.text ?? "" };
}

function cloneAction(item: MeetingAction): MeetingAction {
  const ownerNames = Array.isArray(item.owner_names)
    ? item.owner_names.map((name) => name.trim()).filter(Boolean)
    : [];
  const ownerIds = Array.isArray(item.owner_ids) ? item.owner_ids : [];
  if (!ownerNames.length && item.owner_name?.trim()) ownerNames.push(item.owner_name.trim());
  if (!ownerIds.length && item.owner_id) ownerIds.push(item.owner_id);
  return {
    id: item.id || newPointId(),
    text: item.text ?? "",
    owner_id: ownerIds[0] ?? null,
    owner_name: ownerNames[0] ?? null,
    owner_ids: ownerIds,
    owner_names: ownerNames,
    due: item.due ?? null,
  };
}

function newPointId() {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function actionOwnerLabel(item: MeetingAction) {
  if (item.owner_names?.length) return item.owner_names.join(", ");
  return item.owner_name?.trim() || "";
}

type MemberOption = { id: number; name: string };

export function EventMinutesEditor({
  open,
  onClose,
  title,
  typeLabel,
  dateLabel,
  attendees,
  members,
  value,
  canEdit,
  saving,
  persistHint,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  typeLabel: string;
  dateLabel: string;
  attendees: string[];
  members: MemberOption[];
  value: EventMinutes;
  canEdit: boolean;
  saving?: boolean;
  persistHint?: string | null;
  onSave: (minutes: EventMinutes) => void;
}) {
  const [draft, setDraft] = useState<EventMinutes>(emptyMinutes());
  const firstFieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    const next = normalizeMinutes(value);
    if (next.attendees.length === 0 && attendees.length > 0) {
      next.attendees = [...attendees];
    }
    if (canEdit) {
      if (next.discussion.length === 0) next.discussion = [{ id: newPointId(), text: "" }];
      if (next.decisions.length === 0) next.decisions = [{ id: newPointId(), text: "" }];
      if (next.actions.length === 0) next.actions = [emptyAction()];
    }
    setDraft(next);
    window.setTimeout(() => {
      firstFieldRef.current?.focus();
      document.querySelectorAll<HTMLTextAreaElement>(".mom-doc textarea").forEach((el) => {
        el.style.height = "auto";
        el.style.height = `${Math.max(el.scrollHeight, 28)}px`;
      });
    }, 60);
  }, [open, value, canEdit, attendees]);

  const readOnly = !canEdit;
  const namedAttendees = draft.attendees;

  const exportTxt = () => {
    const text = formatMinutesText(title, dateLabel, namedAttendees, draft, typeLabel);
    downloadBlob(
      minutesFilename(title, dateLabel, "txt"),
      new Blob([text], { type: "text/plain;charset=utf-8" }),
    );
    toast.success("Downloaded as text");
  };

  const exportWord = async () => {
    try {
      await downloadMinutesDocx({
        title,
        dateLabel,
        typeLabel,
        attendees: namedAttendees,
        minutes: draft,
      });
      toast.success("Downloaded Word document");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export Word");
    }
  };

  const exportPdf = () => {
    try {
      downloadMinutesPdf({
        title,
        dateLabel,
        typeLabel,
        attendees: namedAttendees,
        minutes: draft,
      });
      toast.success("Downloaded PDF");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export PDF");
    }
  };

  if (!open) return null;

  return (
    <Backdrop
      isOpen={open}
      className="z-[70] !bg-[#f3f3f3]"
      isDismissable={false}
      onOpenChange={(next) => (!next ? onClose() : null)}
    >
      <Modal>
        <div className="fixed inset-0 z-[71] flex h-[100dvh] w-screen flex-col bg-[#f3f3f3] outline-none">
          <header className="shrink-0 border-b border-gray-200 bg-white">
            <div className="flex items-center gap-3 px-4 py-2.5 lg:px-6">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                  Minutes of meeting
                </p>
                <h2 className="truncate text-sm font-semibold text-gray-900 sm:text-base">
                  {title || "Untitled event"}
                </h2>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="outline" onClick={exportTxt}>
                  <Download className="h-3.5 w-3.5" />
                  TXT
                </Button>
                <Button size="sm" variant="outline" onClick={() => void exportWord()}>
                  <FileType className="h-3.5 w-3.5" />
                  Word
                </Button>
                <Button size="sm" variant="outline" onClick={exportPdf}>
                  <FileText className="h-3.5 w-3.5" />
                  PDF
                </Button>
                {canEdit ? (
                  <Button size="sm" disabled={saving} onClick={() => onSave(draft)}>
                    {saving ? "Saving…" : "Save minutes"}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={onClose}>
                    Close
                  </Button>
                )}
              </div>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <article
              className="mom-doc mx-auto my-6 w-full max-w-[816px] bg-white px-10 py-12 shadow-[0_1px_4px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.06)] sm:px-16 sm:py-14"
              style={{ minHeight: "calc(100dvh - 7.5rem)" }}
            >
              <header className="border-b border-gray-800 pb-5 text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gray-500">
                  Minutes of meeting
                </p>
                <h1 className="mt-2 font-serif text-[22px] font-semibold leading-snug text-gray-900">
                  {title || "Untitled event"}
                </h1>
              </header>

              <table className="mt-5 w-full border-collapse text-[13px]">
                <tbody>
                  <DocMetaRow label="Type" value={typeLabel || "—"} />
                  <DocMetaRow label="Date" value={dateLabel || "—"} />
                  <tr>
                    <th className="w-28 py-1 pr-3 text-left align-top font-serif text-[13px] font-semibold text-gray-700">
                      Attendees
                    </th>
                    <td className="py-1">
                      <AttendeeEditor
                        names={draft.attendees}
                        readOnly={readOnly}
                        onChange={(names) => setDraft((current) => ({ ...current, attendees: names }))}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>

              <DocHeading>1. Discussion</DocHeading>
              <PointList
                items={draft.discussion}
                readOnly={readOnly}
                placeholder="Type a discussion point"
                firstRef={firstFieldRef}
                onChange={(discussion) => setDraft((current) => ({ ...current, discussion }))}
              />

              <DocHeading>2. Decisions</DocHeading>
              <PointList
                items={draft.decisions}
                readOnly={readOnly}
                placeholder="Type a decision"
                onChange={(decisions) => setDraft((current) => ({ ...current, decisions }))}
              />

              <DocHeading>3. Action items</DocHeading>
              <ActionList
                items={draft.actions}
                members={members}
                extraNames={draft.attendees}
                readOnly={readOnly}
                onChange={(actions) => setDraft((current) => ({ ...current, actions }))}
              />

              <DocHeading>4. Additional notes</DocHeading>
              <NativeTextarea bare
                value={draft.notes}
                readOnly={readOnly}
                rows={6}
                onInput={resizeTextarea}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, notes: event.target.value }))
                }
                placeholder="Record any other notes for the file…"
                className="mom-field min-h-[8rem] w-full resize-none border-0 bg-transparent p-0 font-serif text-[15px] leading-7 text-gray-900 outline-none placeholder:text-gray-400"
              />
            </article>
          </div>

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 bg-white px-4 py-2 lg:px-6">
            <p className="min-w-0 truncate text-xs text-gray-400">
              {persistHint
                ? persistHint
                : draft.updated_by_name && draft.updated_at
                  ? `Last saved by ${draft.updated_by_name} · ${formatDate(draft.updated_at)}`
                  : canEdit
                    ? "Saved with this event"
                    : "View only"}
            </p>
            {canEdit ? (
              <Button size="sm" variant="outline" onClick={onClose}>
                Cancel
              </Button>
            ) : null}
          </footer>
        </div>
      </Modal>
    </Backdrop>
  );
}

function resizeTextarea(event: { currentTarget: HTMLTextAreaElement }) {
  const el = event.currentTarget;
  el.style.height = "auto";
  el.style.height = `${Math.max(el.scrollHeight, 28)}px`;
}

function DocMetaRow({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <th className="w-28 py-1 pr-3 text-left align-top font-serif text-[13px] font-semibold text-gray-700">
        {label}
      </th>
      <td className="py-1 font-serif text-[13px] leading-6 text-gray-900">{value}</td>
    </tr>
  );
}

function DocHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-2 mt-8 border-b border-gray-300 pb-1 font-serif text-[15px] font-bold text-gray-900">
      {children}
    </h2>
  );
}

function AttendeeEditor({
  names,
  readOnly,
  onChange,
}: {
  names: string[];
  readOnly: boolean;
  onChange: (names: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const next = raw
      .split(/[,;\n]+/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (!next.length) return;
    const seen = new Set(names.map((name) => name.toLowerCase()));
    const merged = [...names];
    for (const name of next) {
      if (seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      merged.push(name);
    }
    onChange(merged);
    setDraft("");
  };

  if (readOnly) {
    return (
      <p className="font-serif text-[13px] leading-6 text-gray-900">
        {names.length ? names.join(", ") : "—"}
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {names.map((name) => (
          <span
            key={name}
            className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 font-serif text-[13px] text-gray-800"
          >
            {name}
            <button
              type="button"
              onClick={() => onChange(names.filter((item) => item !== name))}
              className="text-gray-400 hover:text-rose-600"
              aria-label={`Remove ${name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <NativeInput bare
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              add(draft);
            }
            if (event.key === "Backspace" && !draft && names.length) {
              onChange(names.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (draft.trim()) add(draft);
          }}
          placeholder={names.length ? "Add another name" : "Type a name and press Enter"}
          className="mom-field min-w-[12rem] flex-1 border-0 bg-transparent p-0 font-serif text-[13px] leading-6 text-gray-900 outline-none placeholder:text-gray-400"
        />
      </div>
    </div>
  );
}

function OwnerMultiSelect({
  selectedNames,
  selectedIds,
  members,
  extraNames,
  onChange,
}: {
  selectedNames: string[];
  selectedIds: number[];
  members: MemberOption[];
  extraNames: string[];
  onChange: (next: { owner_ids: number[]; owner_names: string[] }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const memberNames = new Set(members.map((item) => item.name.toLowerCase()));
  const options: Array<{ id: number | null; name: string }> = [
    ...members.map((item) => ({ id: item.id as number | null, name: item.name })),
    ...extraNames
      .filter((name) => !memberNames.has(name.toLowerCase()))
      .map((name) => ({ id: null as number | null, name })),
  ];

  const toggle = (option: { id: number | null; name: string }) => {
    const selected = new Set(selectedNames.map((name) => name.toLowerCase()));
    const has = selected.has(option.name.toLowerCase());
    let names = has
      ? selectedNames.filter((name) => name.toLowerCase() !== option.name.toLowerCase())
      : [...selectedNames, option.name];
    let ids = selectedIds.filter((id) => {
      const member = members.find((item) => item.id === id);
      return member ? names.some((name) => name.toLowerCase() === member.name.toLowerCase()) : true;
    });
    if (!has && option.id != null && !ids.includes(option.id)) ids = [...ids, option.id];
    if (has && option.id != null) ids = ids.filter((id) => id !== option.id);
    onChange({ owner_ids: ids, owner_names: names });
  };

  const addTyped = () => {
    const name = typed.trim();
    if (!name) return;
    if (!selectedNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
      const member = members.find((item) => item.name.toLowerCase() === name.toLowerCase());
      onChange({
        owner_ids: member && !selectedIds.includes(member.id) ? [...selectedIds, member.id] : selectedIds,
        owner_names: [...selectedNames, member?.name ?? name],
      });
    }
    setTyped("");
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-start justify-between gap-1 bg-transparent px-1 py-0.5 text-left font-serif text-[13px] leading-5 text-gray-800"
      >
        <span className={selectedNames.length ? "text-gray-900" : "text-gray-400"}>
          {selectedNames.length ? selectedNames.join(", ") : "Select owners"}
        </span>
        <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
          <NativeInput
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTyped();
              }
            }}
            placeholder="Search or type a name"
            className="mb-2 h-8 w-full rounded border border-gray-200 px-2 text-xs outline-none focus:border-gray-400"
          />
          <ul className="max-h-40 overflow-y-auto">
            {options
              .filter((option) => option.name.toLowerCase().includes(typed.trim().toLowerCase()))
              .map((option) => {
                const checked = selectedNames.some(
                  (name) => name.toLowerCase() === option.name.toLowerCase(),
                );
                return (
                  <li key={`${option.id ?? "t"}-${option.name}`}>
                    <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-gray-800 hover:bg-gray-50">
                      <NativeInput type="checkbox" checked={checked} onChange={() => toggle(option)} />
                      <span className="truncate">{option.name}</span>
                    </label>
                  </li>
                );
              })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function PointList({
  items,
  readOnly,
  placeholder,
  firstRef,
  onChange,
}: {
  items: MeetingPoint[];
  readOnly: boolean;
  placeholder: string;
  firstRef?: Ref<HTMLTextAreaElement>;
  onChange: (items: MeetingPoint[]) => void;
}) {
  const add = () => onChange([...items, { id: newPointId(), text: "" }]);

  if (readOnly) {
    const filled = items.filter((item) => item.text.trim());
    if (filled.length === 0) {
      return <p className="font-serif text-[15px] italic leading-7 text-gray-400">None recorded.</p>;
    }
    return (
      <ol className="m-0 list-none space-y-1 p-0">
        {filled.map((item, index) => (
          <li key={item.id} className="flex gap-3 font-serif text-[15px] leading-7 text-gray-900">
            <span className="w-6 shrink-0 text-right text-gray-500">{index + 1}.</span>
            <span className="whitespace-pre-wrap">{item.text}</span>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div>
      {items.map((item, index) => (
        <div key={item.id} className="group flex items-start gap-3">
          <span className="mt-px w-6 shrink-0 pt-0.5 text-right font-serif text-[15px] leading-7 text-gray-500">
            {index + 1}.
          </span>
          <NativeTextarea bare
            ref={index === 0 ? firstRef : undefined}
            rows={1}
            value={item.text}
            placeholder={placeholder}
            onInput={resizeTextarea}
            onChange={(event) => {
              const next = items.map((row) =>
                row.id === item.id ? { ...row, text: event.target.value } : row,
              );
              onChange(next);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                const next = [...items];
                next.splice(index + 1, 0, { id: newPointId(), text: "" });
                onChange(next);
              }
              if (event.key === "Backspace" && item.text === "" && items.length > 1) {
                event.preventDefault();
                onChange(items.filter((row) => row.id !== item.id));
              }
            }}
            className="mom-field min-h-7 flex-1 resize-none border-0 bg-transparent p-0 font-serif text-[15px] leading-7 text-gray-900 outline-none placeholder:text-gray-400"
          />
          <button
            type="button"
            onClick={() =>
              onChange(items.length === 1 ? [{ ...item, text: "" }] : items.filter((row) => row.id !== item.id))
            }
            className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-transparent group-hover:text-gray-400 hover:!text-rose-600"
            aria-label="Remove point"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      {!readOnly ? (
        <button
          type="button"
          onClick={add}
          className="ml-9 mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-gray-400 hover:text-gray-700"
        >
          <Plus className="h-3.5 w-3.5" />
          Add point
        </button>
      ) : null}
    </div>
  );
}

function ActionList({
  items,
  members,
  extraNames,
  readOnly,
  onChange,
}: {
  items: MeetingAction[];
  members: MemberOption[];
  extraNames: string[];
  readOnly: boolean;
  onChange: (items: MeetingAction[]) => void;
}) {
  const add = () => onChange([...items, emptyAction()]);

  const filled = items.filter((item) => item.text.trim());

  if (readOnly) {
    if (filled.length === 0) {
      return <p className="font-serif text-[15px] italic leading-7 text-gray-400">None recorded.</p>;
    }
    return (
      <table className="w-full border-collapse font-serif text-[13px]">
        <thead>
          <tr className="bg-gray-50">
            <th className="w-8 border border-gray-300 px-2 py-1.5 text-left font-semibold">#</th>
            <th className="border border-gray-300 px-2 py-1.5 text-left font-semibold">Action</th>
            <th className="w-44 border border-gray-300 px-2 py-1.5 text-left font-semibold">Owner</th>
            <th className="w-32 border border-gray-300 px-2 py-1.5 text-left font-semibold">Due</th>
          </tr>
        </thead>
        <tbody>
          {filled.map((item, index) => (
            <tr key={item.id}>
              <td className="border border-gray-300 px-2 py-1.5 text-gray-500">{index + 1}</td>
              <td className="border border-gray-300 px-2 py-1.5 text-gray-900">{item.text}</td>
              <td className="border border-gray-300 px-2 py-1.5 text-gray-700">
                {actionOwnerLabel(item) || "—"}
              </td>
              <td className="border border-gray-300 px-2 py-1.5 text-gray-700">{item.due || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div>
      <table className="w-full border-collapse font-serif text-[13px]">
        <thead>
          <tr className="bg-gray-50">
            <th className="w-8 border border-gray-300 px-2 py-1.5 text-left font-semibold">#</th>
            <th className="border border-gray-300 px-2 py-1.5 text-left font-semibold">Action</th>
            <th className="w-44 border border-gray-300 px-2 py-1.5 text-left font-semibold">Owner</th>
            <th className="w-32 border border-gray-300 px-2 py-1.5 text-left font-semibold">Due</th>
            <th className="w-8 border border-gray-300 px-1 py-1.5" />
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={item.id} className="group">
              <td className="border border-gray-300 px-2 py-1 align-top text-gray-500">{index + 1}</td>
              <td className="border border-gray-300 px-2 py-1 align-top">
                <NativeTextarea bare
                  rows={1}
                  value={item.text}
                  placeholder="Describe the action"
                  onInput={resizeTextarea}
                  onChange={(event) =>
                    onChange(
                      items.map((row) => (row.id === item.id ? { ...row, text: event.target.value } : row)),
                    )
                  }
                  className="mom-field min-h-7 w-full resize-none border-0 bg-transparent p-0 font-serif text-[13px] leading-6 text-gray-900 outline-none placeholder:text-gray-400"
                />
              </td>
              <td className="border border-gray-300 px-1 py-1 align-top">
                <OwnerMultiSelect
                  selectedNames={item.owner_names}
                  selectedIds={item.owner_ids}
                  members={members}
                  extraNames={extraNames}
                  onChange={({ owner_ids, owner_names }) =>
                    onChange(
                      items.map((row) =>
                        row.id === item.id
                          ? {
                              ...row,
                              owner_ids,
                              owner_names,
                              owner_id: owner_ids[0] ?? null,
                              owner_name: owner_names[0] ?? null,
                            }
                          : row,
                      ),
                    )
                  }
                />
              </td>
              <td className="border border-gray-300 px-1 py-1 align-top">
                <NativeInput bare
                  type="date"
                  value={item.due ?? ""}
                  onChange={(event) =>
                    onChange(
                      items.map((row) =>
                        row.id === item.id ? { ...row, due: event.target.value || null } : row,
                      ),
                    )
                  }
                  className="h-7 w-full border-0 bg-transparent p-0 font-serif text-[13px] text-gray-800 outline-none"
                />
              </td>
              <td className="border border-gray-300 px-0 py-1 text-center align-top">
                <button
                  type="button"
                  onClick={() =>
                    onChange(items.length === 1 ? [emptyAction()] : items.filter((row) => row.id !== item.id))
                  }
                  className="inline-flex h-7 w-7 items-center justify-center text-transparent group-hover:text-gray-400 hover:!text-rose-600"
                  aria-label="Remove action"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        onClick={add}
        className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-gray-400 hover:text-gray-700"
      >
        <Plus className="h-3.5 w-3.5" />
        Add action
      </button>
    </div>
  );
}

export function MinutesEntryCard({
  minutes,
  onOpen,
}: {
  minutes?: EventMinutes | null;
  onOpen: () => void;
}) {
  const filled = minutesHasContent(minutes);
  return (
    <div className="rounded-xl border border-gray-100 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-700">Minutes of meeting</p>
          <p className="mt-0.5 text-[11px] text-gray-400">
            {filled ? minutesSummary(minutes) : "Capture discussion, decisions, and follow-ups"}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" className="shrink-0 gap-1.5" onClick={onOpen}>
          <NotebookPen className="h-3.5 w-3.5" />
          {filled ? "Open minutes" : "Add minutes"}
        </Button>
      </div>
    </div>
  );
}
