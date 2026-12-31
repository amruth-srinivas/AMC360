import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Message } from "primereact/message";
import { Skeleton } from "primereact/skeleton";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";

import { api } from "../lib/api";
import { cn, formatDay } from "../lib/utils";
import { Badge } from "./ui/badge";
import { Button, IconButton } from "./ui/button";
import { Confetti, type ConfettiRef } from "./ui/confetti";
import { EmptyState, PageHeader, Section } from "./ui/card";
import { DateInput } from "./ui/controls";
import { Input } from "./ui/input";
import { toast } from "./ui/toast";

type AssignedItem = {
  kind: "issue" | "ticket";
  id: number;
  key: string;
  title: string;
  status: string;
  priority: string | null;
  project_id: number;
  project_name: string;
  due_date: string | null;
  on_today: boolean;
  tracker_item_id: number | null;
};

type AssignedRow = AssignedItem & { rowKey: string };

type TrackerItem = {
  id: number;
  parent_id: number | null;
  title: string;
  notes: string | null;
  status: "todo" | "done";
  issue_id: number | null;
  ticket_id: number | null;
  source_kind: "issue" | "ticket" | null;
  source_key: string | null;
  project_id: number | null;
  planned_on: string | null;
  position: number;
  created_at: string;
  completed_at: string | null;
  subtasks: TrackerItem[];
};

type TrackerBoard = {
  on: string;
  assigned: AssignedItem[];
  today: TrackerItem[];
};

const ASSIGNED_DRAG = "application/x-chronos-assigned";
const TODAY_DRAG = "application/x-chronos-today";

function localIsoDate(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const next = new Date(year, month - 1, day + days);
  return localIsoDate(next);
}

function workHref(item: { kind?: string | null; source_kind?: string | null; id?: number; issue_id?: number | null; ticket_id?: number | null; project_id: number | null }) {
  const kind = item.kind ?? item.source_kind;
  const id = item.kind ? item.id : kind === "ticket" ? item.ticket_id : item.issue_id;
  if (!id || !item.project_id) return null;
  if (kind === "ticket") return `/tickets/${id}`;
  return `/projects/${item.project_id}?tab=issues&issue=${id}`;
}

function statusVariant(status: string) {
  if (status === "blocked") return "danger" as const;
  if (status === "in_progress" || status === "in_review") return "info" as const;
  if (status === "done" || status === "resolved" || status === "closed") return "success" as const;
  return "neutral" as const;
}

function countDone(items: TrackerItem[]) {
  let total = 0;
  let done = 0;
  const walk = (rows: TrackerItem[]) => {
    for (const row of rows) {
      total += 1;
      if (row.status === "done") done += 1;
      walk(row.subtasks);
    }
  };
  walk(items);
  return { total, done };
}

function moveId(ids: number[], fromId: number, toId: number) {
  const next = ids.filter((id) => id !== fromId);
  const index = next.indexOf(toId);
  next.splice(index < 0 ? next.length : index, 0, fromId);
  return next;
}

export function TrackerPage() {
  const queryClient = useQueryClient();
  const today = localIsoDate();
  const [day, setDay] = useState(today);
  const [customTitle, setCustomTitle] = useState("");
  const [subtaskFor, setSubtaskFor] = useState<number | null>(null);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [assignedSubtask, setAssignedSubtask] = useState<AssignedItem | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const confettiRef = useRef<ConfettiRef>(null);

  const board = useQuery({
    queryKey: ["tracker", day],
    queryFn: () => api.get<TrackerBoard>(`/tracker?on=${day}`),
  });

  const assignedRows = useMemo<AssignedRow[]>(
    () => (board.data?.assigned ?? []).map((item) => ({ ...item, rowKey: `${item.kind}-${item.id}` })),
    [board.data?.assigned],
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tracker"] });

  const createItem = useMutation({
    mutationFn: (body: { title: string; planned_on?: string | null; parent_id?: number }) =>
      api.post<TrackerItem>("/tracker/items", body),
    onSuccess: () => {
      void refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const assignItem = useMutation({
    mutationFn: (item: AssignedItem) =>
      api.post<TrackerItem>("/tracker/assign", {
        issue_id: item.kind === "issue" ? item.id : null,
        ticket_id: item.kind === "ticket" ? item.id : null,
        planned_on: day,
      }),
    onSuccess: () => {
      void refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateItem = useMutation({
    mutationFn: ({ id, ...body }: { id: number; status?: "todo" | "done"; title?: string }) =>
      api.patch<TrackerItem>(`/tracker/items/${id}`, body),
    onSuccess: (_item, variables) => {
      void refresh();
      if (variables.status === "done") {
        void confettiRef.current?.fire({
          particleCount: 140,
          spread: 78,
          startVelocity: 38,
          origin: { y: 0.65 },
        });
      }
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteItem = useMutation({
    mutationFn: (id: number) => api.delete(`/tracker/items/${id}`),
    onSuccess: () => {
      void refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const reorderDay = useMutation({
    mutationFn: (itemIds: number[]) => api.post("/tracker/reorder", { planned_on: day, item_ids: itemIds }),
    onSuccess: () => {
      void refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const progress = useMemo(() => countDone(board.data?.today ?? []), [board.data?.today]);

  const addCustom = () => {
    const title = customTitle.trim();
    if (!title) return;
    createItem.mutate(
      { title, planned_on: day },
      {
        onSuccess: () => setCustomTitle(""),
      },
    );
  };

  const addSubtask = async (parentId: number) => {
    const title = subtaskTitle.trim();
    if (!title) return;
    await createItem.mutateAsync({ title, parent_id: parentId });
    setSubtaskTitle("");
    setSubtaskFor(null);
  };

  const addAssignedSubtask = async () => {
    if (!assignedSubtask) return;
    const title = subtaskTitle.trim();
    if (!title) return;
    const parent = assignedSubtask.on_today && assignedSubtask.tracker_item_id
      ? { id: assignedSubtask.tracker_item_id }
      : await assignItem.mutateAsync(assignedSubtask);
    await createItem.mutateAsync({ title, parent_id: parent.id });
    setSubtaskTitle("");
    setAssignedSubtask(null);
  };

  const startAssignedDrag = (event: DragEvent, item: AssignedItem) => {
    event.dataTransfer.setData(ASSIGNED_DRAG, JSON.stringify({ kind: item.kind, id: item.id }));
    event.dataTransfer.effectAllowed = "copy";
  };

  const startTodayDrag = (event: DragEvent, item: TrackerItem) => {
    event.dataTransfer.setData(TODAY_DRAG, String(item.id));
    event.dataTransfer.effectAllowed = "move";
  };

  const onTodayDragOver = (event: DragEvent) => {
    if (event.dataTransfer.types.includes(ASSIGNED_DRAG) || event.dataTransfer.types.includes(TODAY_DRAG)) {
      event.preventDefault();
      setDropActive(true);
    }
  };

  const onTodayDrop = (event: DragEvent, targetId?: number) => {
    event.preventDefault();
    setDropActive(false);
    const assignedRaw = event.dataTransfer.getData(ASSIGNED_DRAG);
    if (assignedRaw) {
      const payload = JSON.parse(assignedRaw) as { kind: AssignedItem["kind"]; id: number };
      const item = assignedRows.find((row) => row.kind === payload.kind && row.id === payload.id);
      if (item && !item.on_today) assignItem.mutate(item);
      return;
    }
    const todayId = Number(event.dataTransfer.getData(TODAY_DRAG));
    if (!todayId || !targetId || todayId === targetId) return;
    const ids = (board.data?.today ?? []).map((item) => item.id);
    reorderDay.mutate(moveId(ids, todayId, targetId));
  };

  const renderItem = (item: TrackerItem, nested = false) => {
    const href = workHref({
      source_kind: item.source_kind,
      issue_id: item.issue_id,
      ticket_id: item.ticket_id,
      project_id: item.project_id,
    });
    return (
      <div
        key={item.id}
        className={cn("border-b border-gray-100 last:border-b-0", nested && "bg-[var(--ui-subtle)]")}
        onDragOver={!nested ? onTodayDragOver : undefined}
        onDrop={!nested ? (event) => onTodayDrop(event, item.id) : undefined}
      >
        <div className={cn("group flex items-center gap-2.5 px-3 py-2.5 hover:bg-[#f6f8fb]", nested && "pl-9")}>
          {!nested ? (
            <button
              type="button"
              draggable
              aria-label="Drag to reorder"
              className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-gray-400 hover:text-gray-600"
              onDragStart={(event) => startTodayDrag(event, item)}
            >
              <i className="pi pi-bars text-[12px]" aria-hidden />
            </button>
          ) : (
            <span className="w-5 shrink-0" aria-hidden />
          )}
          <button
            type="button"
            aria-label={item.status === "done" ? "Mark as to do" : "Mark as done"}
            onClick={() => updateItem.mutate({ id: item.id, status: item.status === "done" ? "todo" : "done" })}
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]",
              item.status === "done" ? "border-emerald-600 bg-emerald-600 text-white" : "border-[#cfd4dc] bg-white text-transparent hover:border-gray-400",
            )}
          >
            <i className="pi pi-check text-[9px]" aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <p className={cn("truncate text-[13px] font-medium leading-5 text-gray-900", item.status === "done" && "text-gray-400 line-through")}>
              {item.title}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-500">
              {item.source_key ? (
                href ? (
                  <Link to={href} className="font-mono text-[11px] text-gray-500 hover:text-blue-700 hover:underline">
                    {item.source_key}
                  </Link>
                ) : (
                  <span className="font-mono">{item.source_key}</span>
                )
              ) : (
                <span>Custom task</span>
              )}
              {item.subtasks.length ? (
                <span>
                  {item.subtasks.filter((row) => row.status === "done").length}/{item.subtasks.length} subtasks
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 items-center">
            {!nested ? (
              <IconButton
                icon="pi pi-plus"
                label="Add subtask"
                onClick={() => {
                  setAssignedSubtask(null);
                  setSubtaskFor(item.id);
                  setSubtaskTitle("");
                }}
              />
            ) : null}
            <IconButton
              icon="pi pi-trash"
              label="Remove"
              danger
              onClick={() => deleteItem.mutate(item.id)}
            />
          </div>
        </div>
        {item.subtasks.map((child) => renderItem(child, true))}
        {subtaskFor === item.id ? (
          <form
            className="flex items-center gap-2 px-3 pb-3 pl-9"
            onSubmit={(event) => {
              event.preventDefault();
              void addSubtask(item.id);
            }}
          >
            <Input
              value={subtaskTitle}
              onChange={setSubtaskTitle}
              placeholder="Subtask title"
              autoFocus
            />
            <Button type="submit" size="sm" disabled={!subtaskTitle.trim() || createItem.isPending}>
              Add
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSubtaskFor(null)}>
              Cancel
            </Button>
          </form>
        ) : null}
      </div>
    );
  };

  return (
    <div>
      <Confetti
        ref={confettiRef}
        manualstart
        className="pointer-events-none fixed inset-0 z-[80] h-full w-full"
      />
      <PageHeader
        title="Tracker"
        description="Work through what is assigned to you, plan the day, and break tasks into subtasks."
        actions={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" icon="pi pi-chevron-left" aria-label="Previous day" onClick={() => setDay(shiftDate(day, -1))} />
            <DateInput
              value={day}
              onChange={(value) => setDay(value || today)}
              className="w-[168px]"
            />
            <Button variant="outline" size="sm" icon="pi pi-chevron-right" aria-label="Next day" onClick={() => setDay(shiftDate(day, 1))} />
            {day !== today ? (
              <Button variant="outline" size="sm" onClick={() => setDay(today)}>
                Today
              </Button>
            ) : null}
          </div>
        }
      />

      {board.isError ? (
        <div className="mb-4">
          <Message severity="error" className="w-full" text="Unable to load your tracker. Refresh and try again." />
        </div>
      ) : null}

      {board.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)]">
          <Skeleton height="420px" />
          <Skeleton height="420px" />
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)]">
          <Section title="Assigned to you" meta={board.data?.assigned.length ?? 0} flush>
            <DataTable
              value={assignedRows}
              dataKey="rowKey"
              rowHover
              paginator={assignedRows.length > 8}
              rows={8}
              rowsPerPageOptions={[8, 12, 20]}
              emptyMessage={<EmptyState icon="pi pi-check-circle" text="Nothing is assigned to you right now." />}
              tableStyle={{ minWidth: 640 }}
            >
              <Column
                header=""
                style={{ width: 36 }}
                body={(item: AssignedRow) => (
                  <button
                    type="button"
                    draggable={!item.on_today}
                    aria-label={item.on_today ? "Already on this day" : "Drag to today"}
                    className={cn("text-gray-400", item.on_today ? "cursor-default opacity-40" : "cursor-grab")}
                    onDragStart={(event) => startAssignedDrag(event, item)}
                  >
                    <i className="pi pi-bars text-[12px]" aria-hidden />
                  </button>
                )}
              />
              <Column
                header="Item"
                body={(item: AssignedRow) => {
                  const href = workHref(item);
                  return (
                    <div className="min-w-0">
                      {href ? (
                        <Link to={href} className="font-medium text-gray-900 hover:underline">
                          {item.title}
                        </Link>
                      ) : (
                        <span className="font-medium text-gray-900">{item.title}</span>
                      )}
                      <span className="mt-0.5 block font-mono text-[11px] text-gray-500">{item.key}</span>
                    </div>
                  );
                }}
              />
              <Column header="Project" body={(item: AssignedRow) => <span className="text-gray-600">{item.project_name}</span>} />
              <Column
                header="Status"
                body={(item: AssignedRow) => (
                  <Badge variant={statusVariant(item.status)} format>
                    {item.status}
                  </Badge>
                )}
              />
              <Column header="Priority" body={(item: AssignedRow) => item.priority ?? "—"} />
              <Column
                header="Due"
                style={{ width: "1%", whiteSpace: "nowrap" }}
                bodyStyle={{ whiteSpace: "nowrap" }}
                body={(item: AssignedRow) => formatDay(item.due_date)}
              />
              <Column
                header=""
                style={{ width: "1%", whiteSpace: "nowrap" }}
                bodyStyle={{ whiteSpace: "nowrap" }}
                body={(item: AssignedRow) => (
                  <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                    {item.on_today ? (
                      <span className="whitespace-nowrap text-[11.5px] font-medium text-emerald-700">On this day</span>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => assignItem.mutate(item)} loading={assignItem.isPending}>
                        Add to day
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSubtaskFor(null);
                        setAssignedSubtask(item);
                        setSubtaskTitle("");
                      }}
                    >
                      Subtask
                    </Button>
                  </div>
                )}
              />
            </DataTable>
            {assignedSubtask ? (
              <form
                className="flex items-center gap-2 border-t border-gray-100 px-4 py-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void addAssignedSubtask();
                }}
              >
                <Input
                  value={subtaskTitle}
                  onChange={setSubtaskTitle}
                  placeholder={`Subtask for ${assignedSubtask.key}`}
                  autoFocus
                />
                <Button type="submit" size="sm" disabled={!subtaskTitle.trim() || createItem.isPending || assignItem.isPending}>
                  Add
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setAssignedSubtask(null)}>
                  Cancel
                </Button>
              </form>
            ) : null}
          </Section>

          <div
            className={cn(dropActive && "rounded-lg ring-2 ring-blue-300")}
            onDragOver={onTodayDragOver}
            onDragLeave={() => setDropActive(false)}
            onDrop={(event) => onTodayDrop(event)}
          >
            <Section
              title={day === today ? "Today" : formatDay(day)}
              meta={progress.total ? `${progress.done}/${progress.total}` : 0}
              flush
            >
              <form
                className="flex items-center gap-2 border-b border-gray-100 px-4 py-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  addCustom();
                }}
              >
                <Input
                  value={customTitle}
                  onChange={setCustomTitle}
                  placeholder="Add a custom task for this day"
                />
                <Button type="submit" size="sm" disabled={!customTitle.trim() || createItem.isPending}>
                  Add
                </Button>
              </form>
              <p className="border-b border-gray-100 px-4 py-2 text-[11.5px] text-gray-500">
                Drag an assigned task here to plan it for this day.
              </p>
              {board.data?.today.length ? board.data.today.map((item) => renderItem(item)) : (
                <EmptyState icon="pi pi-calendar" text="No tasks planned for this day yet. Drag assigned work here or add a custom task." />
              )}
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
