
import { canon } from "./merge3.js";

export const DAY = 86400000;
export const WEEK = 7 * DAY;
export const GANTT_START = new Date(2026, 2, 16).getTime();

export function ganttWeek(now = Date.now()) {
  const w = Math.floor((now - GANTT_START) / WEEK);
  const weekStart = GANTT_START + w * WEEK;
  return { weekStart, weekEnd: weekStart + WEEK, weekNum: w + 1 };
}

export function toggleCheck(n, idx) {
  if (!n) return n;
  let ci = 0;
  return n.split("\n").map(l => {
    const t = l.trim();
    if (/^□\s/.test(t)) { if (ci === idx) { ci++; return l.replace("□", "☑"); } ci++; }
    else if (/^[☑✓✅]\s/.test(t)) { if (ci === idx) { ci++; return l.replace(/^(\s*)[☑✓✅]/, "$1□"); } ci++; }
    return l;
  }).join("\n");
}

export const MAX_TOMBSTONES = 1000;
const capTombs = (ids) => { const out = [...new Set(ids)]; return out.length > MAX_TOMBSTONES ? out.slice(-MAX_TOMBSTONES) : out; };
const tombsOf = (doc) => (doc && !Array.isArray(doc) && Array.isArray(doc.deleted_task_ids) ? doc.deleted_task_ids.filter((x) => typeof x === "string") : []);

const withoutU = (t) => { if (!t || typeof t !== "object") return t; const { u, ...rest } = t; return rest; };

export function stampChanged(prevTasks, nextTasks, now = Date.now(), by = null) {
  const prev = new Map();
  for (const t of prevTasks || []) if (t && t.id != null) prev.set(t.id, t);
  const who = by === "hendra" || by === "dylan" ? by : null;
  return (nextTasks || []).map((t) => {
    if (!t || typeof t !== "object" || t.id == null) return t;
    const p = prev.get(t.id);
    if (!p) return { ...t, u: now, ca: t.ca ?? now, ...(t.cb || who ? { cb: t.cb || who } : {}), ...(who ? { ub: who } : {}) };
    if (canon(withoutU(t)) !== canon(withoutU(p))) return { ...t, u: Math.max(now, (Number(p.u) || 0) + 1), ...(who ? { ub: who } : {}) };
    const keep = Math.max(Number(t.u) || 0, Number(p.u) || 0);
    return keep && keep !== t.u ? { ...t, u: keep } : t;
  });
}

export function patchTaskInDoc(raw, taskId, fn) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc) return null;
  const legacy = Array.isArray(doc);
  const tasks = legacy ? doc : doc.tasks;
  if (!Array.isArray(tasks)) return null;
  const i = tasks.findIndex(t => t && t.id === taskId);
  if (i < 0) return null;
  const next = fn(tasks[i]);
  if (!next || JSON.stringify(next) === JSON.stringify(tasks[i])) return null;
  const nextTasks = tasks.slice(); nextTasks[i] = next;
  return JSON.stringify(legacy ? nextTasks : { ...doc, tasks: nextTasks });
}

export function appendTaskToDoc(raw, task) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc) doc = { v: 2, tasks: [] };
  const legacy = Array.isArray(doc);
  const tasks = legacy ? doc : (Array.isArray(doc.tasks) ? doc.tasks : []);
  if (tasks.some(t => t && t.id === task.id)) return null;
  const nextTasks = [...tasks, task];
  if (legacy) return JSON.stringify(nextTasks);
  const next = { ...doc, tasks: nextTasks };
  if (tombsOf(doc).includes(task.id)) next.deleted_task_ids = tombsOf(doc).filter((x) => x !== task.id);
  return JSON.stringify(next);
}

export function applyTaskOps(raw, { add = [], done = [], remove = [], rename = [], close = [] } = {}) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc) doc = { v: 2, tasks: [] };
  const legacy = Array.isArray(doc);
  let tasks = legacy ? doc : (Array.isArray(doc.tasks) ? doc.tasks : []);
  const before = JSON.stringify(tasks);
  const had = new Set(tasks.map((t) => t && t.id));
  const tombBefore = tombsOf(doc);
  let tombs = tombBefore;
  const drop = new Set(remove), tick = new Set(done);
  tasks = tasks.filter((t) => !(t && drop.has(t.id))).map((t) => (t && tick.has(t.id) && t.s !== "done" ? { ...t, s: "done" } : t));
  const shut = new Map(close.filter((c) => c && c.id).map((c) => [c.id, c.line]));
  if (shut.size) tasks = tasks.map((t) => (t && shut.has(t.id) && t.s !== "done" ? { ...t, s: "done", n: [t.n, shut.get(t.id)].filter(Boolean).join("\n") } : t));
  const ren = new Map(rename.filter((r) => r && r.id).map((r) => [r.id, r]));
  if (ren.size) tasks = tasks.map((t) => { const r = t && ren.get(t.id); return r ? { ...t, name: r.name, ...(r.n != null ? { n: r.n } : {}), ...(r.mail ? { mail: r.mail } : {}) } : t; });
  if (!legacy) tombs = capTombs([...tombs, ...remove.filter((id) => had.has(id))]);
  for (const t of add) if (t && !had.has(t.id)) { had.add(t.id); tasks = [...tasks, t]; tombs = tombs.filter((x) => x !== t.id); }
  if (JSON.stringify(tasks) === before && canon(tombs) === canon(tombBefore)) return null;
  if (legacy) return JSON.stringify(tasks);
  return JSON.stringify(tombs.length || "deleted_task_ids" in doc ? { ...doc, tasks, deleted_task_ids: tombs } : { ...doc, tasks });
}

export function stampDocString(raw, next, now = Date.now(), by = null) {
  try {
    const a = typeof raw === "string" ? JSON.parse(raw) : raw;
    const b = JSON.parse(next);
    const prevTasks = Array.isArray(a) ? a : (a && a.tasks) || [];
    if (Array.isArray(b)) return JSON.stringify(stampChanged(prevTasks, b, now, by));
    if (!b || !Array.isArray(b.tasks)) return next;
    const nowIds = new Set(b.tasks.map((t) => t && t.id));
    const gone = prevTasks.filter((t) => t && t.id != null && !nowIds.has(t.id)).map((t) => t.id);
    const tombs = capTombs([...tombsOf(a), ...tombsOf(b), ...gone]).filter((x) => !nowIds.has(x));
    const out = { ...b, tasks: stampChanged(prevTasks, b.tasks, now, by) };
    if (tombs.length || "deleted_task_ids" in b) out.deleted_task_ids = tombs;
    return JSON.stringify(out);
  } catch { return next; }
}

const PEOPLE = { "hendra@mytenplus.com": "hendra", "dylan@mytenplus.com": "dylan" };
async function writerOf(supabase) {
  try { const v = typeof localStorage !== "undefined" ? localStorage.getItem("tenplus_user") : null; if (v === "hendra" || v === "dylan") return v; } catch {  }
  try { const { data } = await supabase.auth.getSession(); return PEOPLE[String(data?.session?.user?.email || "").toLowerCase()] || null; } catch { return null; }
}

async function casWrite(supabase, change, tries = 4) {
  const by = typeof window !== "undefined" ? await writerOf(supabase) : null;
  for (let i = 0; i < tries; i++) {
    const { data, error } = await supabase.from("tenplus").select("tasks, updated_at").eq("id", 2).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("The task list could not be read.");
    let next = change(data.tasks);
    if (next == null) return null;
    next = stampDocString(data.tasks, next, Date.now(), by);
    const { data: rows, error: wErr } = await supabase.from("tenplus")
      .update({ tasks: next }).eq("id", 2).eq("updated_at", data.updated_at).select("id");
    if (wErr) throw wErr;
    if (rows && rows.length) return JSON.parse(next);
  }
  throw new Error("Someone else is saving the task list. Try again in a moment.");
}

export const patchGanttTask = (supabase, taskId, fn) => casWrite(supabase, raw => patchTaskInDoc(raw, taskId, fn));
export const appendGanttTask = (supabase, task) => casWrite(supabase, raw => appendTaskToDoc(raw, task));
export const applyGanttOps = (supabase, ops) => casWrite(supabase, raw => applyTaskOps(raw, ops));
export const changeGanttDoc = (supabase, change) => casWrite(supabase, change);
