import { newGanttTask } from "./taskList.js";

const DAY = 86400000;

export const isEventChecklistTask = (t) => !!t && !t.event && !!t.eventId;

export function docTasks(raw) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return []; }
  const list = Array.isArray(doc) ? doc : doc?.tasks;
  return Array.isArray(list) ? list.filter(Boolean) : [];
}
export const tasksForEvent = (tasks = [], eventId) =>
  tasks.filter((t) => isEventChecklistTask(t) && String(t.eventId) === String(eventId))
    .sort((a, b) => ((a.s === "done") - (b.s === "done")) || ((a.end ?? Infinity) - (b.end ?? Infinity)));

export function newEventTask({ id, event, name, due = null, owner = "hendra", now = Date.now() }) {
  const day = due || event?.event_date || null;
  const t = newGanttTask({ id, name, due: day, owner, ws: "events", now });
  if (t.end != null && t.start >= t.end) t.start = t.end - DAY;
  return { ...t, eventId: event.id, src: "event" };
}

export function eventTaskDue(t) {
  if (t?.end == null) return null;
  const x = new Date(t.end);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
