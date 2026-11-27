import { priorityOf, blockGraph, startOfDay, DAY } from "./taskAgenda.js";
import { subtasksOf, dueDay, isHardLine } from "./subtaskDue.js";

export const SIZES = {
  S: { hours: 1, label: "S · about an hour" },
  M: { hours: 4, label: "M · half a day" },
  L: { hours: 16, label: "L · about 2 days" },
  XL: { hours: 40, label: "XL · about a week" },
};
export const DEFAULT_SIZE = "M";
export const DEFAULT_CAPACITY = 20;
export const LEARN_WEEKS = 3;
export const PEOPLE = ["dylan", "hendra"];
export const CAPACITY_SETTING = "task_capacity";

const isDone = (t) => (t?.s || "todo") === "done";
export const sizeOf = (t) => (SIZES[t?.size] ? t.size : DEFAULT_SIZE);
export const sizeHours = (t) => SIZES[sizeOf(t)].hours;

export function weekStart(ms) {
  const d = new Date(startOfDay(ms));
  const dow = (d.getDay() + 6) % 7;
  return startOfDay(d.getTime() - dow * DAY + 3 * 3600000);
}
const addDays = (ms, n) => startOfDay(ms + n * DAY + 3 * 3600000);
export const weekKey = (ms) => {
  const w = new Date(weekStart(ms));
  return `${w.getFullYear()}-${String(w.getMonth() + 1).padStart(2, "0")}-${String(w.getDate()).padStart(2, "0")}`;
};

export function workDays(from, to) {
  let n = 0;
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) { const w = new Date(d).getDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

export function remainingHours(t) {
  const subs = subtasksOf(t?.n);
  const open = subs.filter((s) => !s.done).length;
  return sizeHours(t) * (subs.length ? open / subs.length : 1);
}

const shareFor = (t, person) => (t.o === person ? 1 : t.o === "both" ? 0.5 : 0);

export function workNow(now = Date.now()) {
  const dow = new Date(now).getDay();
  if (dow !== 0 && dow !== 6) return now;
  return addDays(startOfDay(now), dow === 6 ? 2 : 1);
}

function spread(hours, s, e, ws, we) {
  const total = workDays(s, e);
  if (!total) return s < we && e > ws ? hours : 0;
  return hours * (workDays(Math.max(s, ws), Math.min(e, we)) / total);
}

export function hoursIn(t, ws, we, now = Date.now()) {
  if (isDone(t) || t.end == null) return 0;
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  let s = Math.max(startOfDay(t.start ?? t.end), today);
  let e = addDays(startOfDay(t.end), 1);
  if (e <= today) { s = today; e = tomorrow; }
  const subs = subtasksOf(t.n);
  if (!subs.length) return t.backlog ? 0 : spread(sizeHours(t), s, e, ws, we);
  const per = sizeHours(t) / subs.length;
  let hours = 0, undated = 0;
  for (const x of subs) {
    if (x.done) continue;
    const day = x.due ? dueDay(x.due) : null;
    if (day == null) { undated++; continue; }
    const at = Math.max(day, today);
    if (at >= ws && at < we) hours += per;
  }
  if (undated && !t.backlog) hours += spread(undated * per, s, e, ws, we);
  return hours;
}

export function personLoad(tasks, person, ws, now = Date.now()) {
  const we = addDays(ws, 7);
  return tasks.reduce((sum, t) => sum + shareFor(t, person) * hoursIn(t, ws, we, now), 0);
}

export function learnedCapacity(tasks, person, now = Date.now()) {
  const thisWk = weekStart(now);
  const from = addDays(thisWk, -7 * LEARN_WEEKS);
  const stamped = tasks.filter((t) => isDone(t) && t.done_at);
  const oldest = stamped.reduce((m, t) => Math.min(m, t.done_at), Infinity);
  if (!(oldest < addDays(from, 7))) return null;
  const hours = stamped.filter((t) => t.done_at >= from && t.done_at < thisWk)
    .reduce((s, t) => s + shareFor(t, person) * sizeHours(t), 0);
  return Math.round(Math.min(50, Math.max(6, hours / LEARN_WEEKS)));
}

export function capacityOf(tasks, person, override = {}, now = Date.now()) {
  const set = Number(override?.[person]);
  if (Number.isFinite(set) && set > 0) return { hours: set, how: "set" };
  const learned = learnedCapacity(tasks, person, now);
  if (learned != null) return { hours: learned, how: "learned" };
  return { hours: DEFAULT_CAPACITY, how: "default" };
}

export function movable(t, graph, wk, now = Date.now()) {
  if (isDone(t) || t.backlog) return false;
  if (priorityOf(t) === "high") return false;
  if ((graph.unblocks.get(t.id) || 0) > 0) return false;
  if (t.campaign || t.ws === "events" || t.ms) return false;
  if (t.rep) return false;
  if (t.keep_wk === wk) return false;
  if (subtasksOf(t.n).some((s) => s.hard && !s.done && s.due && dueDay(s.due) < addDays(weekStart(now), 7))) return false;
  return true;
}

export function suggestMoves(tasks, person, capacity, now = Date.now()) {
  const ws = weekStart(now), we = addDays(ws, 7), wk = weekKey(now);
  const load = personLoad(tasks, person, ws, now);
  const over = load - capacity;
  if (over < 1) return { load, over: Math.max(0, over), moves: [] };
  const graph = blockGraph(tasks);
  const cands = tasks
    .filter((t) => shareFor(t, person) > 0 && movable(t, graph, wk, now))
    .map((t) => ({ task: t, hours: shareFor(t, person) * hoursIn(t, ws, we, now) }))
    .filter((c) => c.hours >= 0.5)
    .sort((a, b) => (priorityOf(a.task) === "low" ? 0 : 1) - (priorityOf(b.task) === "low" ? 0 : 1) || b.hours - a.hours);
  const moves = [];
  let left = over;
  for (const c of cands) { if (left <= 0 || moves.length >= 3) break; moves.push(c); left -= c.hours; }
  return { load, over, moves, covered: left <= 0 };
}

export function moveToNextWeek(t, now = Date.now()) {
  const nm = addDays(weekStart(now), 7);
  const fri = addDays(nm, 4);
  const start = Math.max(t.start ?? nm, nm);
  const end = Math.max(t.end ?? fri, fri);
  const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const n = String(t.n || "").split("\n").map((line) => {
    if (!/^\s*□/.test(line) || isHardLine(line)) return line;
    return line.replace(/📅\s*(\d{4})-(\d{2})-(\d{2})/, (m, y, mo, d) => {
      const day = new Date(+y, +mo - 1, +d).getTime();
      return day < nm ? "📅 " + iso(addDays(day, 7) < nm ? nm : addDays(day, 7)) : m;
    });
  }).join("\n");
  return { start, end, n, keep_wk: null };
}
