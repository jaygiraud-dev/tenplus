import { parseNotes } from "./taskList.js";
import { dueDay } from "./subtaskDue.js";

const DAY = 86400000;
const startOfDay = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

export const runNo = (t) => (t && Number.isInteger(t.run) && t.run > 0 ? t.run : null);
export const runName = (n) => `Run ${n}`;
export const isClosed = (t) => !!t && t.s === "done";

export function runProjects(tasks) {
  const seen = new Set(), out = [];
  for (const t of tasks || []) {
    const n = runNo(t);
    if (n == null || seen.has(n)) continue;
    seen.add(n);
    out.push(t);
  }
  return out.sort((a, b) => a.run - b.run);
}

export function areaOrder(runs) {
  const open = runs.filter((t) => !isClosed(t)).sort((a, b) => a.run - b.run);
  const shut = runs.filter(isClosed).sort((a, b) => b.run - a.run);
  return [...open, ...shut];
}

export function nextRun(runs) {
  const list = [...(runs || [])].sort((a, b) => a.run - b.run);
  if (!list.length) return { can: true, no: 1, why: "" };
  const last = list[list.length - 1];
  const no = last.run + 1;
  if (isClosed(last)) return { can: true, no, why: "" };
  return { can: false, no, why: `${runName(last.run)} isn't closed yet` };
}

export function newRunProject({ no, now = Date.now(), owner = "hendra", note = "" }) {
  const start = startOfDay(now);
  return {
    id: `run${no}_inbound`, ws: "product", name: runName(no),
    start, end: start + 45 * DAY, backlog: false,
    deps: [], crit: false, s: "todo", o: owner, run: no, ...(no === 1 ? { inbound: true } : {}),
    n: note || `Everything to do with ${runName(no)}: orders, freight, appointments, receiving, production. Add tasks below.`,
    src: "claude",
  };
}

export const RUN_PARENT = "run_parent";
export const isRunTask = (t) => !!t && typeof t[RUN_PARENT] === "string" && !!t[RUN_PARENT];

export function runTasks(tasks, run) {
  const mine = (tasks || []).filter((t) => isRunTask(t) && run && t[RUN_PARENT] === run.id);
  const due = (t) => (Number.isFinite(t.end) ? t.end : Infinity);
  const open = mine.filter((t) => t.s !== "done").sort((a, b) => due(a) - due(b) || String(a.name).localeCompare(String(b.name)));
  return [...open, ...mine.filter((t) => t.s === "done")];
}

export function progressOf(tasks, run) {
  const mine = runTasks(tasks, run);
  return { done: mine.filter((t) => t.s === "done").length, total: mine.length };
}

export function newRunTask({ id, run, text, due = null, owner = null, now = Date.now() }) {
  const name = String(text || "").trim();
  if (!name || !run) return null;
  const today = startOfDay(now);
  const dueMs = due ? dueDay(due) : null;
  const end = dueMs != null ? dueMs : today + 7 * DAY;
  return {
    id, ws: run.ws || "product", name, start: Math.min(today, end), end, backlog: false,
    deps: [], crit: false, s: "todo", o: owner || run.o || "hendra", n: "", src: "claude", [RUN_PARENT]: run.id,
  };
}

export function taskLaneRows(tasks, run, now = Date.now()) {
  const today = startOfDay(now);
  return runTasks(tasks, run).filter((t) => Number.isFinite(t.end)).map((t) => {
    const a = dayNo(Number.isFinite(t.start) ? Math.min(t.start, t.end) : t.end), b = dayNo(t.end);
    const done = t.s === "done", late = !done && t.end < today;
    return { id: t.id, name: t.name, a, b: Math.max(a, b), done, owner: t.o || null, task: true, badge: taskBadge(t, today, done, late) };
  });
}
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayNo = (ms) => { const x = new Date(ms); return Math.round(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / DAY); };
const short = (ms) => { const d = new Date(ms); return `${MONTH[d.getMonth()]} ${d.getDate()}`; };
function taskBadge(t, today, done, late) {
  const who = t.o === "hendra" ? "Hendra" : t.o === "dylan" ? "Dylan" : "";
  if (done) return { text: "Done", st: "prog" };
  if (late) return { text: `${Math.round((today - t.end) / DAY)} d late`, st: "late" };
  return { text: [who, `due ${short(t.end)}`].filter(Boolean).join(" · "), st: t.s === "in_progress" ? "prog" : "wait" };
}

export function noteLines(run) {
  return parseNotes(run?.n).subtasks;
}
export function linesToTasks(run, { now = Date.now(), newId }) {
  const subs = noteLines(run);
  if (!subs.length) return { tasks: [], n: run?.n || "" };
  const kept = String(run.n || "").split("\n").filter((l) => !/^\s*[□☑✓✅]\s/.test(l)).join("\n").trim();
  const tasks = subs.map((s) => ({ ...newRunTask({ id: newId(), run, text: s.text, due: s.due, owner: s.assignee, now }), ...(s.done ? { s: "done", done_at: now } : {}) })).filter((t) => t && t.id);
  return { tasks, n: kept };
}
