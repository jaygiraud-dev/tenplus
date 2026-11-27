
const DAY = 86400000;
export const EVENT_TASK_PREFIX = "event:";
export const isEventTaskId = (id) => String(id || "").startsWith(EVENT_TASK_PREFIX);
export const eventIdOf = (taskId) => String(taskId).slice(EVENT_TASK_PREFIX.length);

const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const fmt = (ts) => { const x = new Date(ts); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

export const isBudgeted = (e) => e?.status === "scheduled" && !!e?.event_date;

export function eventTask(e, today = Date.now()) {
  const start = parse(e.event_date);
  const lastDay = e.end_date ? Math.max(parse(e.end_date), start) : start;
  const end = lastDay + DAY;
  return {
    id: EVENT_TASK_PREFIX + e.id, name: e.name || "Event", ws: "events", o: "both",
    start, end, s: end <= today ? "done" : "todo", deps: [], n: e.location ? `📍 ${e.location}` : "", crit: false,
    event: true, eventId: e.id,
  };
}
export const eventTasks = (events = [], today = Date.now()) => events.filter(isBudgeted).map((e) => eventTask(e, today)).sort((a, b) => a.start - b.start);

export function eventDatesFromBar(start, end) {
  const s = new Date(start); s.setHours(0, 0, 0, 0);
  const lastDay = Math.max(s.getTime(), end - DAY);
  const l = new Date(lastDay); l.setHours(0, 0, 0, 0);
  const event_date = fmt(s.getTime()), end_date = fmt(l.getTime());
  return { event_date, end_date: end_date === event_date ? null : end_date };
}
