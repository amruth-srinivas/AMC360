import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, { type DateClickArg } from "@fullcalendar/interaction";
import timeGridPlugin from "@fullcalendar/timegrid";
import type { DatesSetArg, EventClickArg } from "@fullcalendar/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../lib/api";
import { formatDate, formatDay, formatLabel } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState, PageHeader, Section } from "./ui/card";
import { DateInput } from "./ui/controls";
import { FormDialog } from "./ui/dialog";
import { FormField } from "./ui/form-field";
import { Input, Select } from "./ui/input";
import { toast } from "./ui/toast";

type CalendarEvent = {
  id: number;
  title: string;
  description?: string | null;
  start_at: string;
  end_at: string;
  due_date: string;
  status: string;
  type: string;
  project_id?: number | null;
  project_name?: string | null;
  color?: string | null;
  meeting_link?: string | null;
};

type Holiday = {
  id: number;
  day: string;
  name: string;
};

type CalendarDue = {
  kind: "issue" | "ticket";
  id: number;
  key: string;
  title: string;
  project_id: number;
  project_name: string;
  due_date: string;
  href: string;
};

type CalendarOverview = {
  events: CalendarEvent[];
  holidays: Holiday[];
  dues: CalendarDue[];
};

type ProjectOption = {
  id: number;
  name: string;
};

function localDay(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function eventDay(event: CalendarEvent) {
  return localDay(event.start_at || event.due_date);
}

function eventColor(event: CalendarEvent) {
  if (event.color) return event.color;
  if (event.status === "overdue") return "#c8453b";
  return "#2563eb";
}

function dueDay(item: CalendarDue) {
  return item.due_date.slice(0, 10);
}

export function CalendarPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === "admin";
  const canSchedule = user?.role === "admin" || user?.role === "team_lead";
  const today = localDay(new Date());
  const [selectedDay, setSelectedDay] = useState(today);
  const [view, setView] = useState("dayGridMonth");
  const [projectFilter, setProjectFilter] = useState("");
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [holidayName, setHolidayName] = useState("Holiday");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [eventType, setEventType] = useState("meeting");
  const [dueDate, setDueDate] = useState("");
  const [activeEvent, setActiveEvent] = useState<CalendarEvent | null>(null);

  const overview = useQuery({
    queryKey: ["calendar", "overview"],
    queryFn: () => api.get<CalendarOverview>("/calendar/overview"),
  });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<ProjectOption[]>("/projects"),
  });

  const holidays = overview.data?.holidays ?? [];
  const events = useMemo(() => {
    const rows = overview.data?.events ?? [];
    if (!projectFilter) return rows;
    return rows.filter((event) => String(event.project_id ?? "") === projectFilter);
  }, [overview.data?.events, projectFilter]);
  const dues = useMemo(() => {
    const rows = overview.data?.dues ?? [];
    if (!projectFilter) return rows;
    return rows.filter((item) => String(item.project_id) === projectFilter);
  }, [overview.data?.dues, projectFilter]);

  const holidayByDay = useMemo(() => new Map(holidays.map((item) => [item.day.slice(0, 10), item])), [holidays]);
  const selectedHoliday = holidayByDay.get(selectedDay) ?? null;
  const dayEvents = events.filter((event) => eventDay(event) === selectedDay);
  const dayDues = dues.filter((item) => dueDay(item) === selectedDay);
  const monthHolidays = holidays.filter((item) => item.day.slice(0, 7) === selectedDay.slice(0, 7));

  const upcoming = useMemo(() => {
    const rows = [
      ...events
        .filter((event) => eventDay(event) >= today)
        .map((event) => ({
          key: `event-${event.id}`,
          day: eventDay(event),
          title: event.title,
          meta: event.project_name || formatLabel(event.type),
          color: eventColor(event),
          event,
        })),
      ...dues
        .filter((item) => dueDay(item) >= today)
        .map((item) => ({
          key: `due-${item.kind}-${item.id}`,
          day: dueDay(item),
          title: item.title,
          meta: item.project_name,
          color: item.kind === "ticket" ? "#b7791f" : "#4b5563",
          href: item.href,
        })),
    ];
    return rows.sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title)).slice(0, 6);
  }, [dues, events, today]);

  const calendarEvents = useMemo(
    () => [
      ...events.map((event) => ({
        id: `event-${event.id}`,
        title: event.project_name ? `${event.title} · ${event.project_name}` : event.title,
        start: event.start_at || event.due_date,
        end: event.end_at || event.due_date,
        backgroundColor: eventColor(event),
        borderColor: eventColor(event),
        extendedProps: { kind: "event", event },
      })),
      ...dues.map((item) => ({
        id: `due-${item.kind}-${item.id}`,
        title: item.title,
        start: dueDay(item),
        allDay: true,
        backgroundColor: item.kind === "ticket" ? "#b7791f" : "#4b5563",
        borderColor: item.kind === "ticket" ? "#b7791f" : "#4b5563",
        extendedProps: { kind: "due", due: item },
      })),
    ],
    [dues, events],
  );

  const saveHoliday = useMutation({
    mutationFn: () => api.post<Holiday>("/calendar/holidays", { day: selectedDay, name: holidayName.trim() || "Holiday" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      setHolidayOpen(false);
      toast.success("Holiday saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeHoliday = useMutation({
    mutationFn: (id: number) => api.delete(`/calendar/holidays/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      toast.success("Holiday removed");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const schedule = useMutation({
    mutationFn: () =>
      api.post("/calendar", {
        title: title.trim(),
        project_id: projectId ? Number(projectId) : null,
        type: eventType,
        due_date: new Date(dueDate).toISOString(),
        owner_id: user?.id,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      setScheduleOpen(false);
      setTitle("");
      setDueDate("");
      toast.success("Event scheduled");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const openHoliday = () => {
    setHolidayName(selectedHoliday?.name || "Holiday");
    setHolidayOpen(true);
  };

  const openSchedule = () => {
    setDueDate(`${selectedDay}T09:00`);
    setScheduleOpen(true);
  };

  const onDateClick = (info: DateClickArg) => {
    setSelectedDay(info.dateStr.slice(0, 10));
  };

  const onEventClick = (info: EventClickArg) => {
    const kind = info.event.extendedProps.kind as string | undefined;
    if (kind === "due") {
      const due = info.event.extendedProps.due as CalendarDue;
      navigate(due.href);
      return;
    }
    if (kind === "event") {
      const event = info.event.extendedProps.event as CalendarEvent;
      setSelectedDay(eventDay(event));
      setActiveEvent(event);
    }
  };

  return (
    <div>
      <PageHeader
        title="Calendar"
        description="Company holidays, project events, and your assigned due dates across every project."
        actions={
          <>
            {isAdmin ? (
              <Button variant="outline" icon="pi pi-flag" onClick={openHoliday}>
                {selectedHoliday ? "Edit holiday" : "Mark holiday"}
              </Button>
            ) : null}
            {canSchedule ? (
              <Button icon="pi pi-plus" onClick={openSchedule}>
                Schedule event
              </Button>
            ) : null}
          </>
        }
      />

      {overview.isError ? (
        <p className="mb-4 text-[13px] text-red-700">Unable to load the calendar. Refresh and try again.</p>
      ) : null}

      <div className="mb-4 flex flex-col gap-3 rounded border border-[var(--ui-border)] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4 text-[12px] text-gray-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            Project event
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-gray-600" />
            Issue due
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />
            Ticket due
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-100 ring-1 ring-amber-200" />
            Holiday
          </span>
        </div>
        <label className="flex min-w-[220px] items-center gap-2 text-[12px] text-gray-500">
          Project
          <Select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
            <option value="">All projects</option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="company-calendar min-w-0 overflow-hidden rounded border border-[var(--ui-border)] bg-white p-3">
          <FullCalendar
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "dayGridMonth,timeGridWeek,timeGridDay",
            }}
            buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day" }}
            height={view === "dayGridMonth" ? "auto" : "calc(100vh - 240px)"}
            dayMaxEvents={3}
            nowIndicator
            displayEventTime={false}
            events={calendarEvents}
            dateClick={onDateClick}
            eventClick={onEventClick}
            datesSet={(info: DatesSetArg) => setView(info.view.type)}
            titleFormat={(arg) => {
              if (view === "dayGridMonth" || !arg.end) {
                return arg.date.marker.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
              }
              const start = formatDay(arg.start.marker);
              const end = formatDay(new Date(arg.end.marker.getTime() - 86400000));
              return start === end ? start : `${start} – ${end}`;
            }}
            dayHeaderContent={(arg) => {
              if (arg.view.type === "dayGridMonth") return arg.text;
              return `${arg.date.toLocaleDateString("en-IN", { weekday: "short" })} ${formatDay(arg.date)}`;
            }}
            dayCellClassNames={(arg) => {
              const day = localDay(arg.date);
              const classes: string[] = [];
              if (holidayByDay.has(day)) classes.push("company-holiday");
              if (day === selectedDay) classes.push("company-day-selected");
              return classes;
            }}
            dayCellContent={(arg) => {
              const holiday = holidayByDay.get(localDay(arg.date));
              return (
                <div className="flex items-start justify-between gap-1 px-1 pt-0.5">
                  {holiday ? (
                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-amber-800">{holiday.name}</span>
                  ) : (
                    <span />
                  )}
                  <span>{arg.dayNumberText}</span>
                </div>
              );
            }}
          />
        </div>

        <div className="space-y-4">
          <Section title={formatDay(selectedDay)}>
            {selectedHoliday ? (
              <div className="mb-3 flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Holiday</p>
                  <p className="text-[13px] font-medium text-gray-900">{selectedHoliday.name}</p>
                </div>
                {isAdmin ? (
                  <Button variant="ghost" size="sm" onClick={() => removeHoliday.mutate(selectedHoliday.id)} loading={removeHoliday.isPending}>
                    Remove
                  </Button>
                ) : null}
              </div>
            ) : isAdmin ? (
              <p className="mb-3 text-[12px] text-gray-500">Select a day, then mark it as a company holiday.</p>
            ) : null}

            {dayEvents.length === 0 && dayDues.length === 0 ? (
              <EmptyState icon="pi pi-calendar" text="Nothing scheduled on this day." />
            ) : (
              <div className="space-y-2">
                {dayEvents.map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    className="block w-full rounded border border-gray-100 px-3 py-2 text-left hover:bg-gray-50"
                    onClick={() => setActiveEvent(event)}
                  >
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: eventColor(event) }} />
                      <span className="truncate text-[13px] font-medium text-gray-900">{event.title}</span>
                    </span>
                    <span className="mt-1 block text-xs text-gray-500">
                      {formatDate(event.start_at || event.due_date)}
                      {event.project_name ? ` · ${event.project_name}` : ""}
                    </span>
                  </button>
                ))}
                {dayDues.map((item) => (
                  <Link key={`${item.kind}-${item.id}`} to={item.href} className="block rounded border border-gray-100 px-3 py-2 hover:bg-gray-50">
                    <span className="block truncate text-[13px] font-medium text-gray-900">{item.title}</span>
                    <span className="mt-1 block text-xs text-gray-500">
                      {item.project_name} · Due
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </Section>

          <Section title="Upcoming" meta={upcoming.length}>
            {upcoming.length === 0 ? (
              <p className="text-[13px] text-gray-500">No upcoming events or due dates.</p>
            ) : (
              <div className="space-y-2">
                {upcoming.map((item) =>
                  "href" in item && item.href ? (
                    <Link key={item.key} to={item.href} className="block rounded px-1 py-1 hover:bg-gray-50">
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                        <span className="truncate text-[13px] font-medium text-gray-900">{item.title}</span>
                      </span>
                      <span className="mt-0.5 block pl-4 text-xs text-gray-500">
                        {formatDay(item.day)} · {item.meta}
                      </span>
                    </Link>
                  ) : (
                    <button
                      key={item.key}
                      type="button"
                      className="block w-full rounded px-1 py-1 text-left hover:bg-gray-50"
                      onClick={() => {
                        setSelectedDay(item.day);
                        if ("event" in item && item.event) setActiveEvent(item.event);
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                        <span className="truncate text-[13px] font-medium text-gray-900">{item.title}</span>
                      </span>
                      <span className="mt-0.5 block pl-4 text-xs text-gray-500">
                        {formatDay(item.day)} · {item.meta}
                      </span>
                    </button>
                  ),
                )}
              </div>
            )}
          </Section>

          <Section title="Holidays this month" meta={monthHolidays.length}>
            {monthHolidays.length === 0 ? (
              <p className="text-[13px] text-gray-500">No holidays marked this month.</p>
            ) : (
              <div className="space-y-2">
                {monthHolidays.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 text-left"
                    onClick={() => setSelectedDay(item.day.slice(0, 10))}
                  >
                    <span className="text-[13px] text-gray-900">{item.name}</span>
                    <span className="text-xs text-gray-500">{formatDay(item.day)}</span>
                  </button>
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>

      <FormDialog
        open={holidayOpen}
        title={selectedHoliday ? "Edit holiday" : "Mark holiday"}
        onHide={() => setHolidayOpen(false)}
        width={420}
        footer={
          <>
            <Button variant="outline" onClick={() => setHolidayOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveHoliday.mutate()} loading={saveHoliday.isPending} disabled={!holidayName.trim()}>
              Save holiday
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <FormField label="Date">
            <Input value={formatDay(selectedDay)} readOnly />
          </FormField>
          <FormField label="Holiday name" required>
            <Input value={holidayName} onChange={setHolidayName} placeholder="Republic Day" />
          </FormField>
        </div>
      </FormDialog>

      <FormDialog
        open={scheduleOpen}
        title="Schedule event"
        onHide={() => setScheduleOpen(false)}
        width={480}
        footer={
          <>
            <Button variant="outline" onClick={() => setScheduleOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => schedule.mutate()}
              loading={schedule.isPending}
              disabled={title.trim().length < 2 || !dueDate}
            >
              Schedule event
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <FormField label="Title" required>
            <Input value={title} onChange={setTitle} />
          </FormField>
          <FormField label="Project">
            <Select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="">No project</option>
              {(projects.data ?? []).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Type">
            <Select value={eventType} onChange={(event) => setEventType(event.target.value)}>
              <option value="meeting">Meeting</option>
              <option value="milestone">Milestone</option>
              <option value="deadline">Deadline</option>
              <option value="custom">Custom</option>
            </Select>
          </FormField>
          <FormField label="Date and time" required>
            <DateInput value={dueDate} onChange={setDueDate} withTime />
          </FormField>
        </div>
      </FormDialog>

      <FormDialog
        open={Boolean(activeEvent)}
        title={activeEvent?.title ?? "Event"}
        onHide={() => setActiveEvent(null)}
        width={460}
        footer={
          <>
            <Button variant="outline" onClick={() => setActiveEvent(null)}>
              Close
            </Button>
            {activeEvent?.project_id ? (
              <Button onClick={() => navigate(`/projects/${activeEvent.project_id}?tab=calendar`)}>Open project calendar</Button>
            ) : null}
          </>
        }
      >
        {activeEvent ? (
          <div className="space-y-3 text-[13px] text-gray-700">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">{formatLabel(activeEvent.type)}</Badge>
              <Badge variant={activeEvent.status === "overdue" ? "danger" : "info"} format>
                {activeEvent.status}
              </Badge>
            </div>
            <p>{formatDate(activeEvent.start_at || activeEvent.due_date)}</p>
            {activeEvent.project_name ? <p>{activeEvent.project_name}</p> : null}
            {activeEvent.description ? <p className="text-gray-600">{activeEvent.description}</p> : null}
            {activeEvent.meeting_link ? (
              <a className="ui-link" href={activeEvent.meeting_link} target="_blank" rel="noreferrer">
                Meeting link
              </a>
            ) : null}
          </div>
        ) : null}
      </FormDialog>
    </div>
  );
}
