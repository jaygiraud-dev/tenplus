import { eventBudgetMode } from "./eventBudget.js";
import { subtasksOf } from "./subtaskDue.js";
import { stepLine } from "./campaignParent.js";

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const startOfDay = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const dayMs = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
};
const addDays = (ms, n) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

export const EVENT_STEPS = [
  { key: "register", name: "Confirm registration, booth or space, and what's included", before: 42, owner: "hendra" },
  { key: "travel",   name: "Book travel and lodging", before: 35, owner: "hendra" },
  { key: "goal",     name: "Set the goal: who to meet, what to show, what counts as a win", before: 28, owner: "hendra" },
  { key: "promo",    name: "Order or check swag, print and POS", before: 28, owner: "dylan" },
  { key: "cans",     name: "Plan the cans and samples: how many, and how they get there", before: 21, owner: "hendra" },
  { key: "content",  name: "Plan the content: what to film and post before, during and after", before: 14, owner: "dylan" },
  { key: "ship",     name: "Ship supplies and confirm they arrive", before: 10, owner: "hendra" },
  { key: "pack",     name: "Confirm travel details and the packing list", before: 2, owner: "hendra" },
  { key: "leads",    name: "Log leads, contacts and receipts", after: 2, owner: "hendra" },
  { key: "follow",   name: "Follow up with everyone we met", after: 5, owner: "hendra" },
  { key: "recap",    name: "Recap: results against the goal, and update the event's costs", after: 7, owner: "hendra" },
];

export const projectId = (eventId) => `evp_${eventId}`;
export const projectName = (event) => `${String(event?.name || "Event").trim()} — prep`;
export const eventPage = (eventId) => ({ kind: "event", event_id: eventId });
export const isEventProject = (t) => !!t && !!t.event_parent;
export const pageEventId = (t) => (t?.page?.kind === "event" && t.page.event_id ? String(t.page.event_id) : null);

export function findEventProject(tasks, eventId) {
  if (!Array.isArray(tasks) || eventId == null) return null;
  return tasks.find((t) => t && String(t.event_parent) === String(eventId)) || null;
}
export const projectIdsFor = (tasks, eventId) =>
  (Array.isArray(tasks) ? tasks : []).filter((t) => t && String(t.event_parent) === String(eventId)).map((t) => t.id);

export const isApproved = (event) => eventBudgetMode(event || {}) === "forecast";
export const justApproved = (prevStatus, event) => !isApproved({ status: prevStatus || "consideration" }) && isApproved(event);

export const PROJECT_STATUSES = ["planning", "planned", "scheduled", "confirmed"];
export const hasProjectStatus = (event) => PROJECT_STATUSES.includes(String(event?.status || "").trim().toLowerCase()) || isApproved(event);
export const startsProject = (prevStatus, event) => !hasProjectStatus({ status: prevStatus || "consideration" }) && hasProjectStatus(event);

export function stepDates(event, { today = Date.now() } = {}) {
  const first = dayMs(event?.event_date);
  if (first == null) return [];
  const last = Math.max(first, dayMs(event?.end_date) ?? first);
  const t0 = startOfDay(today);
  const started = first <= t0;
  const out = [];
  for (const s of EVENT_STEPS) {
    let ms;
    if (s.before != null) { if (started) continue; ms = Math.max(t0, addDays(first, -s.before)); }
    else ms = Math.max(t0, addDays(last, s.after));
    out.push({ key: s.key, name: s.name, owner: s.owner, due: ymd(ms), ms });
  }
  return out.sort((a, b) => a.ms - b.ms);
}

const whenText = (event) => {
  const a = String(event?.event_date || "").slice(0, 10), b = String(event?.end_date || "").slice(0, 10);
  return b && b !== a ? `${a} to ${b}` : a;
};

export function newEventProject(event, { today = Date.now(), owner = "both" } = {}) {
  const steps = stepDates(event, { today });
  if (!steps.length || event?.id == null) return null;
  const head = [
    `Event: ${String(event.name || "").trim()} (${[whenText(event), event.location].filter(Boolean).join(" · ")})`,
    "Made when the event moved to Planning, from the standard event steps. Costs and status stay on the event — Open event › goes there.",
  ];
  return {
    id: projectId(event.id), ws: "events", name: projectName(event),
    start: Math.min(startOfDay(today), steps[0].ms), end: steps[steps.length - 1].ms, backlog: false,
    deps: [], crit: false, s: "todo", o: owner, size: "M",
    n: [...head, ...steps.map((s) => stepLine(s.name, s.due, s.owner))].join("\n"),
    src: "event", event_parent: String(event.id), page: eventPage(event.id),
  };
}

export function addEventProject(tasks, event, opts = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const have = findEventProject(list, event?.id);
  if (have) return { tasks: list, created: false, id: have.id };
  const p = newEventProject(event, opts);
  return p ? { tasks: [...list, p], created: true, id: p.id } : { tasks: list, created: false, id: null };
}

export function addEventProjectToDoc(raw, event, opts = {}) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  const list = Array.isArray(doc) ? doc : doc?.tasks;
  if (!Array.isArray(list)) return null;
  const r = addEventProject(list, event, opts);
  if (!r.created) return null;
  return JSON.stringify(Array.isArray(doc) ? r.tasks : { ...doc, tasks: r.tasks });
}

export const stepsHeld = (project) => {
  const have = new Set(subtasksOf(project?.n).map((s) => norm(s.text)));
  return EVENT_STEPS.filter((s) => have.has(norm(s.name))).map((s) => s.key);
};
