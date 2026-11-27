import { nextDue, subtasksOf, forViewer, PEOPLE_ONLY, dueDay as dueDayOf, setSubtaskDue, isHardLine, hardDeadlines } from "./subtaskDue.js";

export const DAY = 86400000;

export const PRIORITY = {
  high: { label: "High", rank: 0 },
  normal: { label: "Normal", rank: 1 },
  low: { label: "Low", rank: 2 },
};

export const REPEAT = { "": "Doesn't repeat", weekly: "Every week", monthly: "Every month" };

export function priorityOf(t) {
  if (t?.pri === "low") return "low";
  if (t?.crit || t?.pri === "high") return "high";
  return "normal";
}

export function priorityPatch(p) {
  if (p === "high") return { crit: true, pri: "high" };
  if (p === "low") return { crit: false, pri: "low" };
  return { crit: false, pri: null };
}

const isDone = (t) => (t?.s || "todo") === "done";

export function startOfDay(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function dueOf(t, who) {
  const sub = nextDue(t?.n, who);
  if (sub != null) return sub;
  if (t?.end != null && !t.backlog) return startOfDay(t.end);
  return null;
}

export function fileDayOf(t, who, now = Date.now()) {
  const today = startOfDay(now);
  const days = forViewer(subtasksOf(t?.n), who).filter((s) => !s.done && s.due).map((s) => dueDayOf(s.due)).filter((d) => d != null);
  const ahead = days.filter((d) => d >= today);
  if (ahead.length) return Math.min(...ahead);
  if (t?.end != null && !t.backlog) return startOfDay(t.end);
  return days.length ? Math.min(...days) : null;
}
export function lateTasks(t, who, now = Date.now()) {
  const today = startOfDay(now);
  return forViewer(subtasksOf(t?.n), who).filter((s) => !s.done && s.due && dueDayOf(s.due) != null && dueDayOf(s.due) < today);
}

function weekEndOf(today) {
  const d = new Date(today);
  const dow = (d.getDay() + 6) % 7;
  return startOfDay(today + (7 - dow) * DAY + 3 * 3600000);
}

export const GROUPS = [
  { key: "overdue", label: "Overdue", tone: "rose" },
  { key: "today", label: "Today", tone: "rose" },
  { key: "tomorrow", label: "Tomorrow", tone: null },
  { key: "week", label: "Later this week", tone: null },
  { key: "nextweek", label: "Next week", tone: null },
  { key: "month", label: "In the next month", tone: null },
  { key: "later", label: "Later", tone: null },
  { key: "nodate", label: "No date", tone: null },
  { key: "low", label: "Low priority", tone: null },
];

export function groupOfDue(due, now = Date.now()) {
  if (due == null) return "nodate";
  const today = startOfDay(now);
  const wkEnd = weekEndOf(today);
  if (due < today) return "overdue";
  if (due < today + DAY) return "today";
  if (due < today + 2 * DAY) return "tomorrow";
  if (due < wkEnd) return "week";
  if (due < wkEnd + 7 * DAY) return "nextweek";
  if (due < today + 31 * DAY) return "month";
  return "later";
}

export function blockGraph(tasks = []) {
  const open = new Map(tasks.filter((t) => !isDone(t)).map((t) => [t.id, t]));
  const blockedBy = new Map();
  const waiters = new Map();
  for (const t of open.values()) {
    const on = (t.deps || []).map((id) => open.get(id)).filter(Boolean);
    if (on.length) blockedBy.set(t.id, on);
    for (const b of on) { if (!waiters.has(b.id)) waiters.set(b.id, []); waiters.get(b.id).push(t.id); }
  }
  const unblocks = new Map();
  for (const id of waiters.keys()) {
    const seen = new Set();
    const stack = [...waiters.get(id)];
    while (stack.length) { const x = stack.pop(); if (seen.has(x) || x === id) continue; seen.add(x); stack.push(...(waiters.get(x) || [])); }
    unblocks.set(id, seen.size);
  }
  return { blockedBy, unblocks };
}

export const isMarkedBlocked = (t) => (t?.s || "todo") === "blocked";

export function blockPatch(t, note, tasks = []) {
  const text = String(note || "").trim();
  const was = t?.s || "todo";
  const patch = { s: "blocked", bn: text || null, s_unblock: ["blocked", "waiting", "done"].includes(was) ? (t?.s_unblock || "todo") : was };
  const key = text.toLowerCase();
  const hit = key ? tasks.find((x) => x && x.id !== t?.id && (x.s || "todo") !== "done" && String(x.name || "").trim().toLowerCase() === key) : null;
  const deps = Array.isArray(t?.deps) ? t.deps : [];
  if (hit && !deps.includes(hit.id)) patch.deps = [...deps, hit.id];
  return patch;
}

export function unblockPatch(t) {
  const back = t?.s_unblock && !["blocked", "done"].includes(t.s_unblock) ? t.s_unblock : "todo";
  return { s: back, bn: null, s_unblock: null };
}

export function blockedLine(t) {
  if (!isMarkedBlocked(t)) return null;
  const note = String(t?.bn || "").trim();
  return note ? "Blocked: " + note : "Blocked";
}

export const isStuck = (t, graph) => ["blocked", "waiting"].includes(t.s || "todo") || graph.blockedBy.has(t.id);

export function compareTasks(a, b, graph, who) {
  const pa = PRIORITY[priorityOf(a)].rank, pb = PRIORITY[priorityOf(b)].rank;
  if (pa !== pb) return pa - pb;
  const ua = graph.unblocks.get(a.id) || 0, ub = graph.unblocks.get(b.id) || 0;
  if (ua !== ub) return ub - ua;
  const sa = isStuck(a, graph) ? 1 : 0, sb = isStuck(b, graph) ? 1 : 0;
  if (sa !== sb) return sa - sb;
  const da = dueOf(a, who) ?? Infinity, db = dueOf(b, who) ?? Infinity;
  if (da !== db) return da - db;
  return String(a.name || "").localeCompare(String(b.name || ""));
}

export function inListFor(t, who) {
  if (!PEOPLE_ONLY.includes(who)) return true;
  if (!t?.o || t.o === who) return true;
  const open = subtasksOf(t.n).filter((s) => !s.done);
  if (t.o === "both") return !open.length || open.some((s) => !s.assignee || s.assignee === who);
  return open.some((s) => s.assignee === who);
}

export const subsFor = (t, who) => forViewer(subtasksOf(t?.n), who);

export function buildAgenda(tasks = [], now = Date.now(), who) {
  const today = startOfDay(now);
  const wkEnd = weekEndOf(today);
  const wkStart = wkEnd - 7 * DAY;
  if (PEOPLE_ONLY.includes(who)) tasks = tasks.filter((t) => inListFor(t, who));
  const graph = blockGraph(tasks);
  const open = tasks.filter((t) => !isDone(t));
  const by = Object.fromEntries(GROUPS.map((g) => [g.key, []]));
  const inProgress = [];
  for (const t of open) {
    const due = fileDayOf(t, who, now);
    const g = lateTasks(t, who, now).length ? "overdue" : groupOfDue(due, now);
    if (priorityOf(t) === "low" && !t.rep && g !== "overdue") { by.low.push(t); continue; }
    const started = (t.s || "todo") === "in_progress" || (t.start != null && !t.backlog && t.start <= now);
    if (started && ["nextweek", "month", "later"].includes(g)) { inProgress.push(t); continue; }
    by[g].push(t);
  }
  const cmp = (a, b) => compareTasks(a, b, graph, who);
  for (const k in by) by[k].sort(cmp);
  inProgress.sort((a, b) => (fileDayOf(a, who, now) ?? Infinity) - (fileDayOf(b, who, now) ?? Infinity));
  const unblock = open.filter((t) => (graph.unblocks.get(t.id) || 0) > 0)
    .sort((a, b) => (graph.unblocks.get(b.id) - graph.unblocks.get(a.id)) || cmp(a, b));
  const waiting = open.filter((t) => isStuck(t, graph)).sort(cmp);
  const doneWeek = tasks.filter((t) => isDone(t) && t.done_at && t.done_at >= wkStart).length;
  return {
    groups: GROUPS.map((g) => ({ ...g, tasks: by[g.key] })).filter((g) => g.tasks.length || g.key === "today" || g.key === "tomorrow"),
    inProgress, unblock, waiting, graph,
    counts: {
      overdue: by.overdue.length,
      today: by.today.length,
      week: by.today.length + by.tomorrow.length + by.week.length + by.overdue.length,
      blocked: waiting.length,
      doneWeek,
    },
  };
}

export function dueText(due, now = Date.now()) {
  if (due == null) return "";
  const days = Math.round((due - startOfDay(now)) / DAY);
  if (days < 0) return `${-days}d overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return "Due " + new Date(due).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export function nextSubtask(t, who) {
  const open = forViewer(subtasksOf(t?.n), who).filter((s) => !s.done);
  const dated = open.filter((s) => s.due).sort((a, b) => a.due.localeCompare(b.due));
  return dated[0] || open[0] || null;
}

function addMonths(ms, n) {
  const d = new Date(ms);
  const day = d.getDate();
  const out = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes());
  const last = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
  out.setDate(Math.min(day, last));
  return out.getTime();
}
const shiftMs = (ms, rep, k) => (ms == null ? ms : rep === "monthly" ? addMonths(ms, k) : ms + k * 7 * DAY);
function shiftIso(iso, rep, k) {
  const [y, m, d] = iso.split("-").map(Number);
  const out = new Date(shiftMs(new Date(y, m - 1, d, 12).getTime(), rep, k));
  return `${out.getFullYear()}-${String(out.getMonth() + 1).padStart(2, "0")}-${String(out.getDate()).padStart(2, "0")}`;
}

export function nextOccurrence(t, now = Date.now(), id) {
  if (!t?.rep || !REPEAT[t.rep]) return null;
  const today = startOfDay(now);
  let k = 1;
  const end0 = t.end ?? t.start;
  if (end0 != null) while (startOfDay(shiftMs(end0, t.rep, k)) < today && k < 600) k++;
  const n = String(t.n || "").split("\n").map((line) => line
    .replace(/^(\s*)[☑✓✅]/, "$1□")
    .replace(/📅\s*(\d{4}-\d{2}-\d{2})/, (_, iso) => "📅 " + shiftIso(iso, t.rep, k))).join("\n");
  const { done_at, rep_next, ...rest } = t;
  return { ...rest, id, s: "todo", start: shiftMs(t.start, t.rep, k), end: shiftMs(t.end, t.rep, k), n, rep_of: t.rep_of || t.id };
}

export function completeTask(tasks, id, s, { now = Date.now(), newId } = {}) {
  let spawn = null;
  const out = tasks.map((t) => {
    if (t.id !== id) return t;
    const was = isDone(t);
    if (s === "done" && !was) {
      const next = !t.rep_next && t.rep ? nextOccurrence(t, now, newId) : null;
      if (next) spawn = next;
      return { ...t, s, done_at: now, ...(next ? { rep_next: next.id } : {}) };
    }
    if (s !== "done" && was) { const { done_at, ...rest } = t; return { ...rest, s }; }
    return { ...t, s };
  });
  return spawn ? [...out, spawn] : out;
}

export function addDefaults(group, now = Date.now()) {
  const today = startOfDay(now);
  const wkEnd = weekEndOf(today);
  const friday = (weekStartMs) => weekStartMs + 4 * DAY;
  const at = (ms) => startOfDay(ms + 3 * 3600000);
  let due;
  switch (group) {
    case "nodate": return { start: null, end: null, backlog: true, pri: "normal" };
    case "tomorrow": due = today + DAY; break;
    case "week": { const f = at(friday(wkEnd - 7 * DAY)); due = f > today + DAY ? f : at(wkEnd - DAY); if (due <= today) due = today; break; }
    case "nextweek": due = at(friday(wkEnd)); break;
    case "month": due = today + 21 * DAY; break;
    case "later": due = today + 45 * DAY; break;
    case "low": return { start: today, end: at(today + 7 * DAY), backlog: false, pri: "low" };
    default: due = today;
  }
  due = at(due);
  return { start: Math.min(today, due), end: due, backlog: false, pri: "normal" };
}

export function settleDates(start, end, now = Date.now()) {
  const ok = (x) => typeof x === "number" && Number.isFinite(x);
  const today = startOfDay(now);
  if (!ok(start) && !ok(end)) return { start: null, end: null, backlog: true };
  let s = ok(start) ? start : Math.min(today, end);
  let e = ok(end) ? end : Math.max(s, today) + 7 * DAY;
  if (s > e) s = e;
  return { start: s, end: e, backlog: false };
}

export const DEFER_CHOICES = [1, 2, 4];
const isoOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const plusDays = (ms, n) => startOfDay(ms + n * DAY + 3 * 3600000) + (ms - startOfDay(ms));

export function shiftTask(t, days, now = Date.now()) {
  if (!days) return {};
  if (t.backlog || t.end == null) {
    const due = startOfDay(now) + days * DAY;
    const start = Math.min(startOfDay(now), due);
    return withFittedSubtasks(t, { start, end: due, backlog: false });
  }
  const n = String(t.n || "").split("\n").map((line) => {
    if (!/^\s*□/.test(line) || isHardLine(line)) return line;
    return line.replace(/📅\s*(\d{4})-(\d{2})-(\d{2})/, (_, y, m, d) => "📅 " + isoOf(plusDays(new Date(+y, +m - 1, +d).getTime(), days)));
  }).join("\n");
  const start = t.start != null ? plusDays(t.start, days) : t.start;
  const end = plusDays(t.end, days);
  return coverHard({ start, end, n: start != null ? fitSubtasks({ ...t, n, start, end }, start, end) : n, backlog: false });
}

export function coverHard(patch, n = patch?.n) {
  if (!patch || patch.end == null || n == null) return patch;
  let end = patch.end;
  for (const h of hardDeadlines(n)) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(h.due || "");
    if (m) end = Math.max(end, new Date(+m[1], +m[2] - 1, +m[3]).getTime());
  }
  return end === patch.end ? patch : { ...patch, end };
}

export function rescheduleTo(t, day, now = Date.now()) {
  const target = startOfDay(day);
  const due = dueOf(t);
  if (due == null) return withFittedSubtasks(t, { start: Math.min(startOfDay(now), target), end: target, backlog: false });
  return shiftTask(t, Math.round((target - due) / DAY), now);
}

export const deferTask = (t, weeks, now = Date.now()) => shiftTask(t, weeks * 7, now);

export function setTaskDate(t, which, day, now = Date.now()) {
  const d = day == null ? null : startOfDay(day);
  let start = t.backlog ? null : t.start ?? null;
  let end = t.backlog ? null : t.end ?? null;
  if (which === "start") start = d; else end = d;
  if (start != null && end != null && start > end) { if (which === "start") end = start; else start = end; }
  const s = settleDates(start, end, now);
  const patch = {};
  if (s.start !== (t.start ?? null)) patch.start = s.start;
  if (s.end !== (t.end ?? null)) patch.end = s.end;
  if (!!s.backlog !== !!t.backlog) patch.backlog = s.backlog;
  return withFittedSubtasks(t, patch);
}

export function setSubtaskDate(t, idx, day) {
  const iso = day == null ? null : (() => { const d = new Date(startOfDay(day)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const patch = { n: setSubtaskDue(t.n, idx, iso) };
  if (iso && !t.backlog && t.end != null && startOfDay(day) > t.end) patch.end = startOfDay(day);
  return patch;
}

export function fitSubtasks(t, newStart, newEnd) {
  const n = String(t?.n || "");
  if (newStart == null || newEnd == null || !/📅/.test(n)) return n;
  const ns = startOfDay(newStart), ne = Math.max(ns, startOfDay(newEnd));
  const dated = !t.backlog && t.start != null && t.end != null;
  const os = dated ? startOfDay(t.start) : null, oe = dated ? Math.max(os, startOfDay(t.end)) : null;
  return n.split("\n").map((line) => {
    if (!/^\s*□/.test(line) || isHardLine(line)) return line;
    return line.replace(/📅\s*(\d{4})-(\d{2})-(\d{2})/, (_, y, m, d) => {
      const day = new Date(+y, +m - 1, +d).getTime();
      return "📅 " + isoOf(fitDay(day, dated ? os : null, dated ? oe : null, ns, ne));
    });
  }).join("\n");
}

export function fitDay(day, os, oe, ns, ne) {
  ns = startOfDay(ns); ne = Math.max(ns, startOfDay(ne));
  const dated = os != null && oe != null;
  if (dated) { os = startOfDay(os); oe = Math.max(os, startOfDay(oe)); }
  let next;
  if (!dated) next = day;
  else if (ne - ns < oe - os && oe > os) next = ns + Math.round(((Math.min(Math.max(day, os), oe) - os) / (oe - os)) * Math.round((ne - ns) / DAY)) * DAY;
  else next = plusDays(day, Math.round((ns - os) / DAY));
  return Math.min(Math.max(startOfDay(next), ns), ne);
}

export function fitDue(iso, os, oe, ns, ne) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m || ns == null || ne == null) return iso;
  return isoOf(fitDay(new Date(+m[1], +m[2] - 1, +m[3]).getTime(), os, oe, ns, ne));
}

export function withFittedSubtasks(t, patch) {
  if (!t || !patch || patch.n !== undefined && patch.n !== t.n) return patch;
  const start = patch.start !== undefined ? patch.start : t.start;
  const end = patch.end !== undefined ? patch.end : t.end;
  const backlog = patch.backlog !== undefined ? patch.backlog : t.backlog;
  if (backlog || (start === t.start && end === t.end && !t.backlog)) return patch;
  const n = fitSubtasks(t, start, end);
  return coverHard(n === String(t.n || "") ? patch : { ...patch, n }, n);
}

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const searchWords = (q) => fold(q).split(/\s+/).filter(Boolean);
const HIT_RANK = { name: 0, task: 1, notes: 2 };

export function searchTasks(tasks = [], q, { who, now = Date.now() } = {}) {
  const words = searchWords(q);
  if (!words.length) return [];
  const hits = [];
  for (const t of tasks) {
    const name = fold(t.name);
    const subs = subtasksOf(t.n);
    const subText = subs.map((s) => fold(s.text)).join("\n");
    const notes = String(t.n || "").split("\n").filter((l) => !/^\s*[□☐☑✓✅]/.test(l)).join("\n");
    const all = name + "\n" + subText + "\n" + fold(notes);
    if (!words.every((w) => all.includes(w))) continue;
    let hit = "notes", line = null;
    const inSub = (s, all) => all ? words.every((w) => fold(s.text).includes(w)) : words.some((w) => !name.includes(w) && fold(s.text).includes(w));
    const sub = words.every((w) => name.includes(w)) ? null : (subs.find((s) => inSub(s, true)) || subs.find((s) => inSub(s, false)));
    if (words.every((w) => name.includes(w))) hit = "name";
    else if (sub) { hit = "task"; line = sub.text; }
    else if (words.some((w) => name.includes(w))) hit = "name";
    hits.push({ t, hit, line, done: isDone(t), day: fileDayOf(t, who, now) });
  }
  return hits.sort((a, b) => (a.done - b.done) || (HIT_RANK[a.hit] - HIT_RANK[b.hit]) || ((a.day ?? Infinity) - (b.day ?? Infinity)) || String(a.t.name).localeCompare(String(b.t.name)));
}

export function byWorkstream(A, workstreams = [], { who, now = Date.now(), keep = () => true } = {}) {
  const rows = [];
  for (const g of A?.groups || []) if (keep(g.key)) rows.push(...g.tasks);
  if (keep("inprogress")) rows.push(...(A?.inProgress || []));
  const known = new Set(workstreams.map((w) => w.key));
  const by = new Map([...workstreams.map((w) => [w.key, []]), ["other", []]]);
  for (const t of rows) by.get(known.has(t.ws) ? t.ws : "other").push(t);
  const day = (t) => fileDayOf(t, who, now) ?? Infinity;
  const cmp = (a, b) => (day(a) - day(b)) || (A?.graph ? compareTasks(a, b, A.graph, who) : 0);
  return [...workstreams, { key: "other", label: "Other" }]
    .map((w) => ({ key: w.key, label: w.label, tasks: by.get(w.key).sort(cmp) }))
    .filter((c) => c.tasks.length);
}
