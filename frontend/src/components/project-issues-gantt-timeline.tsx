import { useCallback, useMemo, useRef, useState, type FC } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, getQuarter } from "date-fns";
import { CheckCircle2 } from "lucide-react";
import { Gantt, Willow, type IApi, type IColumnConfig, type IMarker, type IScaleConfig, type ITask } from "@svar-ui/react-gantt";
import type { ICellProps } from "@svar-ui/react-grid";
import "@svar-ui/react-gantt/all.css";

import { api } from "../lib/api";
import { cn } from "../lib/utils";
import "./project-issues-gantt-timeline.css";

type TimelineScale = "day" | "week" | "month" | "year";

type TimelineExecutable = {
  id: number;
  type: "task" | "bug";
  title: string;
  start_date: string | null;
  due_date: string | null;
  status: string;
};

type TimelineStory = {
  id: number;
  type: "story";
  title: string;
  start_date: string | null;
  due_date: string | null;
  status: string;
  children?: TimelineExecutable[];
};

type TimelineEpic = {
  id: number;
  type: "epic";
  title: string;
  start_date: string | null;
  due_date: string | null;
  epic_color: string | null;
  status: string;
  children: TimelineStory[];
};

type TimelineApi = {
  issues: TimelineEpic[];
  sprints: Array<{
    id: number;
    name: string;
    start_date: string | null;
    end_date: string | null;
  }>;
};

type IssueKind = "epic" | "story" | "task" | "bug";
type IssueStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "blocked"
  | "in_review"
  | "done";

type AppGanttTask = ITask & {
  issueKind?: IssueKind;
  issueStatus?: IssueStatus;
};

function isDoneStatus(status?: IssueStatus) {
  return status === "done";
}

function taskMeta(status: IssueStatus, kind: IssueKind) {
  const done = isDoneStatus(status);
  return {
    issueStatus: status,
    progress: done ? 100 : 0,
    css: done ? "gantt-bar-done" : undefined,
    issueKind: kind,
  };
}

const SCALE_OPTS: Array<{ id: TimelineScale; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "year", label: "Year" },
];

const LEGEND = [
  { label: "Epic", className: "legend-epic" },
  { label: "Story", className: "legend-story" },
  { label: "Task", className: "legend-task" },
  { label: "Bug", className: "legend-bug" },
] as const;

function buildScaleConfig(scale: TimelineScale): { scales: IScaleConfig[]; cellWidth: number } {
  switch (scale) {
    case "day":
      return {
        cellWidth: 42,
        scales: [
          {
            unit: "month",
            step: 1,
            format: (date: Date) => format(date, "MMMM yyyy"),
          },
          {
            unit: "day",
            step: 1,
            format: (date: Date) => format(date, "EEE d"),
          },
        ],
      };
    case "week":
      return {
        cellWidth: 88,
        scales: [
          {
            unit: "month",
            step: 1,
            format: (date: Date) => format(date, "MMMM yyyy"),
          },
          {
            unit: "week",
            step: 1,
            format: (date: Date, next?: Date) => {
              const end = next ? new Date(next.getTime() - 86_400_000) : date;
              return `${format(date, "d MMM")} – ${format(end, "d MMM")}`;
            },
          },
        ],
      };
    case "month":
      return {
        cellWidth: 96,
        scales: [
          {
            unit: "year",
            step: 1,
            format: (date: Date) => format(date, "yyyy"),
          },
          {
            unit: "month",
            step: 1,
            format: (date: Date) => format(date, "MMM"),
          },
        ],
      };
    case "year":
      return {
        cellWidth: 120,
        scales: [
          {
            unit: "year",
            step: 1,
            format: (date: Date) => format(date, "yyyy"),
          },
          {
            unit: "quarter",
            step: 1,
            format: (date: Date) => `Q${getQuarter(date)}`,
          },
        ],
      };
  }
}

const WorkItemCell: FC<ICellProps> = ({ row }) => {
  const task = row as AppGanttTask;
  const done = isDoneStatus(task.issueStatus);

  return (
    <div className={cn("gantt-work-item", done && "gantt-work-item--done")}>
      {done ? (
        <CheckCircle2 className="gantt-work-item__icon" aria-hidden />
      ) : (
        <span className={cn("gantt-work-item__dot", task.issueKind && `gantt-work-item__dot--${task.issueKind}`)} />
      )}
      <span className="gantt-work-item__title">{task.text}</span>
      {done ? <span className="gantt-work-item__badge">Done</span> : null}
    </div>
  );
};

const GRID_COLUMNS: IColumnConfig[] = [
  { id: "text", header: "Work item", flexgrow: 1, width: 260, cell: WorkItemCell },
  {
    id: "start",
    header: "Start",
    width: 96,
    align: "center",
  },
  {
    id: "end",
    header: "End",
    width: 96,
    align: "center",
  },
];

const TaskBarLabel: FC<{
  data: AppGanttTask;
}> = ({ data }) => {
  const done = isDoneStatus(data.issueStatus);

  return (
    <div
      className={cn(
        "gantt-task-bar-label",
        data.issueKind && `gantt-task-bar-label--${data.issueKind}`,
        done && "gantt-task-bar-label--done",
      )}
    >
      <span className="gantt-task-bar-label__text">{data.text}</span>
      {done ? <span className="gantt-task-bar-label__done">Done</span> : null}
    </div>
  );
};

function parseDate(iso: string | null | undefined) {
  if (!iso) return undefined;
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  return new Date(year, month - 1, day);
}

function normalizeRange(start: string | null, end: string | null) {
  if (!start && !end) return null;
  const dateStart = start || end!;
  const dateEnd = end || start!;
  return { dateStart, dateEnd };
}

function buildTasks(issues: TimelineEpic[]): AppGanttTask[] {
  const rows: AppGanttTask[] = [];

  for (const epic of issues ?? []) {
    const storyRows: AppGanttTask[] = [];

    for (const story of epic.children ?? []) {
      const childRows: AppGanttTask[] = [];

      for (const item of story.children ?? []) {
        const range = normalizeRange(item.start_date, item.due_date);
        if (!range) continue;
        const start = parseDate(range.dateStart);
        const end = parseDate(range.dateEnd);
        if (!start || !end) continue;

        childRows.push({
          id: item.id,
          parent: story.id,
          text: item.title,
          type: item.type === "bug" ? "bug" : "task",
          start,
          end,
          ...taskMeta(item.status as IssueStatus, item.type),
        });
      }

      const storyRange = normalizeRange(story.start_date, story.due_date);
      const storyStart = storyRange ? parseDate(storyRange.dateStart) : undefined;
      const storyEnd = storyRange ? parseDate(storyRange.dateEnd) : undefined;

      if (childRows.length > 0) {
        storyRows.push({
          id: story.id,
          parent: epic.id,
          text: story.title,
          type: "summary",
          open: true,
          ...taskMeta(story.status as IssueStatus, "story"),
          ...(storyStart && storyEnd ? { start: storyStart, end: storyEnd } : {}),
        });
        storyRows.push(...childRows);
      } else if (storyStart && storyEnd) {
        storyRows.push({
          id: story.id,
          parent: epic.id,
          text: story.title,
          type: "story",
          start: storyStart,
          end: storyEnd,
          ...taskMeta(story.status as IssueStatus, "story"),
        });
      }
    }

    const epicRange = normalizeRange(epic.start_date, epic.due_date);
    const epicStart = epicRange ? parseDate(epicRange.dateStart) : undefined;
    const epicEnd = epicRange ? parseDate(epicRange.dateEnd) : undefined;

    if (storyRows.length > 0) {
      rows.push({
        id: epic.id,
        text: epic.title,
        type: "summary",
        open: true,
        ...taskMeta(epic.status as IssueStatus, "epic"),
        ...(epicStart && epicEnd ? { start: epicStart, end: epicEnd } : {}),
      });
      rows.push(...storyRows);
    } else if (epicStart && epicEnd) {
      rows.push({
        id: epic.id,
        text: epic.title,
        type: "summary",
        open: false,
        start: epicStart,
        end: epicEnd,
        ...taskMeta(epic.status as IssueStatus, "epic"),
      });
    }
  }

  return rows;
}

function getTimelineWindow(tasks: AppGanttTask[], scale: TimelineScale) {
  let min: Date | undefined;
  let max: Date | undefined;

  for (const task of tasks) {
    if (task.start && (!min || task.start < min)) min = task.start;
    if (task.end && (!max || task.end > max)) max = task.end;
  }

  if (!min || !max) return {};

  const padDays =
    scale === "day" ? 4 : scale === "week" ? 10 : scale === "month" ? 30 : 120;

  const start = new Date(min);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - padDays);

  const end = new Date(max);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + padDays);

  return { start, end };
}

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function ProjectIssuesGanttTimeline({
  projectId,
  onOpen,
}: {
  projectId: number;
  onOpen: (id: number) => void;
}) {
  const [scale, setScale] = useState<TimelineScale>("week");
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  const query = useQuery({
    queryKey: ["project-timeline", projectId],
    queryFn: () => api.get<TimelineApi>(`/projects/${projectId}/issues/timeline`),
  });

  const tasks = useMemo(
    () => (query.data ? buildTasks(query.data.issues) : []),
    [query.data],
  );

  const timelineWindow = useMemo(() => getTimelineWindow(tasks, scale), [tasks, scale]);

  const markers = useMemo<IMarker[]>(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const sprintMarkers =
      query.data?.sprints
        ?.map((sprint) => {
          const start = parseDate(sprint.start_date);
          if (!start) return null;
          return {
            start,
            text: sprint.name,
            css: "sprint-marker",
          };
        })
        .filter(Boolean) ?? [];

    return [
      {
        start: today,
        text: "Today",
        css: "today-marker",
      },
      ...(sprintMarkers as IMarker[]),
    ];
  }, [query.data?.sprints]);

  const scaleConfig = useMemo(() => buildScaleConfig(scale), [scale]);

  const handleInit = useCallback((api: IApi) => {
    api.on("select-task", (ev) => {
      const id = Number(ev.id);
      if (Number.isFinite(id)) onOpenRef.current(id);
    });
  }, []);

  const highlightTime = useCallback((date: Date, unit: "day" | "hour") => {
    if (unit !== "day") return "";
    return isSameDay(date, new Date()) ? "today-column" : "";
  }, []);

  if (query.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-gray-200 bg-white">
        <p className="text-sm text-gray-500">Loading timeline…</p>
      </div>
    );
  }

  if (!query.data || tasks.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-gray-200 bg-white">
        <p className="text-sm text-gray-500">
          Add epics with start/due dates to build the project timeline.
        </p>
      </div>
    );
  }

  return (
    <div className="project-issues-gantt overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gradient-to-r from-gray-50 to-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
            {SCALE_OPTS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScale(opt.id)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition",
                  scale === opt.id
                    ? "bg-primary text-white shadow-sm"
                    : "text-gray-600 hover:bg-gray-100",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            {LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
                <span className={cn("gantt-legend-dot", item.className)} />
                {item.label}
              </span>
            ))}
          </div>
        </div>

        <p className="text-[11px] font-medium text-gray-500">
          {tasks.length} items · click a bar to open details
        </p>
      </div>

      <div className="project-issues-gantt-chart">
        <Willow fonts={false}>
          <Gantt
            tasks={tasks}
            links={[]}
            markers={markers}
            scales={scaleConfig.scales}
            cellWidth={scaleConfig.cellWidth}
            cellHeight={38}
            scaleHeight={46}
            columns={GRID_COLUMNS}
            gridWidth={360}
            readonly
            cellBorders="column"
            autoScale={false}
            start={timelineWindow.start}
            end={timelineWindow.end}
            highlightTime={highlightTime}
            taskTemplate={TaskBarLabel}
            taskTypes={[
              { id: "task", label: "Task" },
              { id: "bug", label: "Bug" },
              { id: "story", label: "Story" },
              { id: "summary", label: "Group" },
            ]}
            init={handleInit}
          />
        </Willow>
      </div>
    </div>
  );
}
