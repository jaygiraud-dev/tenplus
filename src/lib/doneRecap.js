import { subtasksOf, dueDay } from "./subtaskDue.js";
import { kindOf, projectHours, timeSplit, CONTENT_POST_HOURS, kindLabel } from "./workKind.js";

export const DAY = 86400000;
export const PERIODS = [
  { key: "week", label: "Week", days: 7, long: "the past 7 days" },
  { key: "month", label: "Month", days: 30, long: "the past 30 days" },
  { key: "quarter", label: "Quarter", days: 90, long: "the past 90 days" },
];
export const periodOf = (key) => PERIODS.find((p) => p.key === key) || PERIODS[0];

const isDone = (t) => (t?.s || "todo") === "done";
const isFolded = (t) => /^(Merged into|Closed:)/m.test(t?.n || "");
const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

export const subKey = (s) => String(s?.text || "").trim().toLowerCase();

export function stampSubDone(prev, next, now = Date.now()) {
  if (!next) return next;
  const before = new Map(subtasksOf(prev?.n).map((s) => [subKey(s), s.done]));
  const after = subtasksOf(next.n);
  const map = { ...(next.sub_done || {}) };
  let changed = false;
  for (const s of after) {
    const k = subKey(s);
    if (!k) continue;
    if (s.done && before.get(k) !== true && map[k] == null) { map[k] = now; changed = true; }
    if (!s.done && map[k] != null) { delete map[k]; changed = true; }
  }
  const live = new Set(after.map(subKey));
  for (const k of Object.keys(map)) if (!live.has(k)) { delete map[k]; changed = true; }
  if (!changed) return next;
  return { ...next, sub_done: map };
}

export function projectDoneAt(t) {
  if (!isDone(t) || isFolded(t)) return null;
  if (t.done_at) return { at: t.done_at, approx: false };
  if (t.end != null) return { at: t.end, approx: true };
  return null;
}

export function tickedSubs(t) {
  const stamps = t?.sub_done || {};
  const out = [];
  for (const s of subtasksOf(t?.n)) {
    if (!s.done) continue;
    const st = stamps[subKey(s)];
    if (st != null) { out.push({ ...s, at: st, approx: false }); continue; }
    const d = s.due ? dueDay(s.due) : null;
    if (d != null) out.push({ ...s, at: d, approx: true });
  }
  return out;
}

const ownerMatches = (o, who) => who === "everyone" || o === who || o === "both";

function projectFor(t, who) {
  if (who === "everyone") return true;
  if (ownerMatches(t.o, who)) return true;
  return subtasksOf(t.n).some((s) => s.assignee === who);
}
function subFor(s, t, who) {
  if (who === "everyone") return true;
  if (s.assignee) return s.assignee === who || s.assignee === "both";
  return ownerMatches(t.o, who);
}

export function buildRecap(tasks = [], { period = "week", now = Date.now(), who = "everyone", posts = [], perPost = CONTENT_POST_HOURS } = {}) {
  const p = periodOf(period);
  const to = now;
  const from = startOfDay(now) - (p.days - 1) * DAY;
  const prevFrom = from - p.days * DAY;
  const inWin = (at) => at >= from && at <= to;
  const inPrev = (at) => at >= prevFrom && at < from;

  const finished = [], moved = [];
  const prev = { projects: 0, tasks: 0 };
  const dayset = new Set();
  const ws = new Map();
  const bump = (k, f) => { const r = ws.get(k) || { ws: k, projects: 0, tasks: 0 }; r[f]++; ws.set(k, r); };

  for (const t of tasks) {
    if (!t || isFolded(t) || !projectFor(t, who)) continue;
    const all = subtasksOf(t.n);
    const total = all.length, doneN = all.filter((s) => s.done).length;
    const ticked = tickedSubs(t).filter((s) => subFor(s, t, who));
    const subs = ticked.filter((s) => inWin(s.at)).sort((a, b) => b.at - a.at);
    prev.tasks += ticked.filter((s) => inPrev(s.at)).length;
    const done = projectDoneAt(t);
    const projMine = ownerMatches(t.o, who);
    const kind = kindOf(t);
    const finIn = !!(done && projMine && inWin(done.at));
    const hours = projectHours(t, { subsInWindow: subs.length, ticked: doneN, total, finishedInWindow: finIn });
    if (finIn) {
      finished.push({ task: t, at: done.at, approx: done.approx, subs, total, doneN, kind, hours });
      bump(t.ws || "other", "projects");
      dayset.add(startOfDay(done.at));
    } else if (done && projMine && inPrev(done.at)) prev.projects++;
    else if (!done && subs.length) moved.push({ task: t, subs, total, doneN, kind, hours });
    for (const s of subs) { bump(t.ws || "other", "tasks"); dayset.add(startOfDay(s.at)); }
  }
  finished.sort((a, b) => b.at - a.at);
  moved.sort((a, b) => b.subs.length - a.subs.length || b.subs[0].at - a.subs[0].at);
  const taskCount = finished.reduce((n, f) => n + f.subs.length, 0) + moved.reduce((n, m) => n + m.subs.length, 0);
  const postAt = (p) => dueDay(p.on);
  const myPosts = who === "hendra" ? [] : (posts || []).filter((p) => p && postAt(p) != null);
  const postsIn = myPosts.filter((p) => inWin(postAt(p))).map((p) => ({ ...p, at: postAt(p) })).sort((a, b) => b.at - a.at);
  prev.posts = myPosts.filter((p) => inPrev(postAt(p))).length;
  for (const p of postsIn) dayset.add(startOfDay(p.at));
  const rows = [
    ...finished.map((f) => ({ kind: f.kind, hours: f.hours, projects: 1, tasks: f.subs.length })),
    ...moved.map((m) => ({ kind: m.kind, hours: m.hours, projects: 0, tasks: m.subs.length })),
  ];
  return {
    posts: postsIn,
    time: timeSplit(rows, postsIn.length, perPost),
    period: p, from, to,
    finished, moved,
    counts: { projects: finished.length, tasks: taskCount, posts: postsIn.length },
    prev,
    byWs: [...ws.values()].sort((a, b) => (b.projects * 3 + b.tasks) - (a.projects * 3 + a.tasks)),
    days: dayset.size,
  };
}

export function rangeLabel(from, to) {
  const f = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${f(from)} – ${f(to)}`;
}

export function whenLabel(at, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}


const PRI = (t) => (t?.crit || t?.pri === "high" ? "high" : t?.pri === "low" ? "low" : "normal");
const dayIso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function aheadOf(tasks, who, now) {
  const today = startOfDay(now), until = today + 8 * DAY;
  return tasks.filter((t) => t && !isDone(t) && !isFolded(t) && !t.backlog && t.end != null && t.end >= today && t.end < until && (who === "everyone" || ownerMatches(t.o, who)))
    .sort((a, b) => (PRI(a) === "high" ? 0 : 1) - (PRI(b) === "high" ? 0 : 1) || a.end - b.end)
    .slice(0, 8).map((t) => ({ name: t.name, due: dayIso(t.end), owner: t.o || null, priority: PRI(t) }));
}

export function recapDigest(R, { tasks = [], ws = {}, who = "everyone", now = Date.now() } = {}) {
  const wsName = (k) => (ws[k] && ws[k].label) || k || "Other";
  const overdue = tasks.filter((t) => t && !isDone(t) && !isFolded(t) && !t.backlog && t.end != null && t.end < startOfDay(now) && (who === "everyone" || ownerMatches(t.o, who))).length;
  return {
    company: "TenPlus — a kava-based sparkling drink, two founders (Dylan: brand, content, marketing; Hendra: product, supply, finance), pre-launch",
    whose_work: who === "everyone" ? "Dylan and Hendra" : who === "dylan" ? "Dylan" : "Hendra",
    period: R.period.label.toLowerCase(), days: R.period.days, from: dayIso(R.from), to: dayIso(R.to),
    projects_finished: R.counts.projects, tasks_ticked: R.counts.tasks, days_with_progress: R.days,
    period_before: { projects_finished: R.prev.projects, tasks_ticked: R.prev.tasks },
    by_area: R.byWs.map((x) => ({ area: wsName(x.ws), projects: x.projects, tasks: x.tasks })),
    posts_published: (R.posts || []).length, posts_period_before: R.prev.posts || 0,
    posts: (R.posts || []).slice(0, 12).map((p) => ({ title: String(p.card?.title || "").slice(0, 90), day: p.on })),
    estimated_hours_by_kind: (R.time?.kinds || []).map((k) => ({ kind: k.label, hours: k.hours, share_pct: k.share })),
    finished: R.finished.slice(0, 25).map((f) => ({
      name: f.task.name, area: wsName(f.task.ws), kind: kindLabel(f.kind), owner: f.task.o || null, priority: PRI(f.task), done: dayIso(f.at),
      date_is_estimate: !!f.approx, tasks_ticked: f.subs.slice(0, 8).map((s) => s.text),
    })),
    moved_forward: R.moved.slice(0, 15).map((m) => ({
      name: m.task.name, area: wsName(m.task.ws), kind: kindLabel(m.kind), owner: m.task.o || null, priority: PRI(m.task),
      tasks_ticked: m.subs.slice(0, 8).map((s) => s.text), progress: `${m.doneN} of ${m.total}`,
    })),
    coming_up: aheadOf(tasks, who, now),
    overdue_projects: overdue,
  };
}

export function digestKey(d) {
  const s = JSON.stringify(d);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
export const summaryKey = (period, who) => `done_summary_${period}_${who}`;

export const SUMMARY_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["headline", "highlights", "drivers", "pace", "pace_line", "watch", "next"],
  properties: {
    headline: { type: "string" },
    highlights: { type: "array", items: { type: "string" } },
    drivers: { type: "string" },
    pace: { type: "string", enum: ["more", "less", "same", "first"] },
    pace_line: { type: "string" },
    watch: { type: "string" },
    next: { type: "string" },
  },
};

export const SUMMARY_SYSTEM = `You write the short summary at the top of a startup's "What got done" page.
Readers are the two founders. They want to skim it in 20 seconds instead of reading the list.

You get JSON: what was finished and moved forward in the period, the content posts that went out, counts for the period before, work by area, estimated hours by kind of work (Content, OS improvements — work on the company's own operating system app —, Everything else), what's coming up, and how many projects are overdue.
The hours are rough estimates from task sizes and a set time per post, never tracked time: say "about" and never present them as exact.

Write in plain, warm, direct words. Short sentences. No hype, no emoji, no exclamation marks, no corporate words ("leverage", "synergy", "momentum", "landed", "lands", "crushed it", "game-changer"). Never say "dose".

Use only names and numbers that are in the JSON. Never invent a result, a customer, revenue or a date. Quote project names as they are written, without quote marks.

Fields:
- headline: one sentence, at most 22 words, saying what this period mostly was about.
- highlights: 2 to 4 items, the most important things completed (finished projects first, high priority first, then tasks that clearly move the launch). Each under 16 words, starting with the project's name or the thing done.
- drivers: one or two sentences on what pushed the company forward: which areas and which pieces of work, and how they connect to launching (supply and production, brand and content, store and email, retail, money). When content or OS improvements took a big share of the estimated hours, say so plainly.
- pace: "more" or "less" when the counts clearly differ from the period before, "same" when they're close, "first" when the period before has nothing to compare.
- pace_line: one sentence comparing with the period before, using the counts (e.g. "6 projects finished against 3 the week before"). Kind, not a score. If a date_is_estimate flag is on many items, say the comparison is rough.
- watch: one short sentence on one thing worth keeping an eye on (an area with no progress, overdue projects, a big project barely moved), or "" if nothing stands out.
- next: one short sentence on what's coming up from coming_up, or "" if it's empty.`;

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
export function normalizeSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const headline = clip(raw.headline, 220);
  if (!headline) return null;
  return {
    headline,
    highlights: (Array.isArray(raw.highlights) ? raw.highlights : []).map((h) => clip(h, 160)).filter(Boolean).slice(0, 4),
    drivers: clip(raw.drivers, 400),
    pace: ["more", "less", "same", "first"].includes(raw.pace) ? raw.pace : "same",
    pace_line: clip(raw.pace_line, 220),
    watch: clip(raw.watch, 220),
    next: clip(raw.next, 220),
  };
}
