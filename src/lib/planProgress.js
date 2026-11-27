import { dueOf, startOfDay, DAY } from "./taskAgenda.js";
import { subtasksOf } from "./subtaskDue.js";
import { CAMPAIGN_DATES } from "./campaignTemplate.js";

export const PHASES = [
  { key: "prelaunch", label: "Pre-launch", from: "2026-10-22", to: "2026-11-29" },
  { key: "december", label: "December", from: "2026-11-30", to: "2026-12-31" },
  { key: "january", label: "January", from: "2027-01-01", to: "2027-01-31" },
  { key: "febmar", label: "Feb – Mar", from: "2027-02-01", to: "2027-03-31" },
];
export const LAUNCH = { label: "Launch", date: "2026-11-27" };

const day = (ymd) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const isDone = (t) => (t?.s || "todo") === "done";
const isFolded = (t) => isDone(t) && /^(Merged into|Closed:)/m.test(t.n || "");

export const isPlanTask = (t) => !!t && !t.deleted && !!(t.plan || t.ml_key || t.src === "marketing-launch" || t.campaign_parent);

export function progressOf(t) {
  if (isDone(t)) return 1;
  const subs = subtasksOf(t.n);
  return subs.length ? subs.filter((s) => s.done).length / subs.length : 0;
}

export function isOverdue(t, now = Date.now()) {
  if (isDone(t)) return false;
  const due = dueOf(t);
  return due != null && due < startOfDay(now);
}

export const daysOverdue = (t, now = Date.now()) => Math.round((startOfDay(now) - dueOf(t)) / DAY);

export const RISK_GAP = 0.2;
function statusOf({ total, done, overdue, started, progress = null, elapsed = null }) {
  if (total && done === total) return "done";
  if (!started) return "not_started";
  if (overdue > 0) return "behind";
  if (progress != null && elapsed != null && progress + RISK_GAP < elapsed) return "at_risk";
  return "on_track";
}
export const STATUS = {
  done: { label: "Done", tone: "teal" },
  on_track: { label: "On track", tone: "teal" },
  behind: { label: "Behind", tone: "rose" },
  at_risk: { label: "At risk", tone: "amber" },
  not_started: { label: "Not started", tone: null },
};

function summarise(list, now) {
  const total = list.length;
  const done = list.filter(isDone).length;
  const progress = total ? list.reduce((s, t) => s + progressOf(t), 0) / total : 0;
  const overdue = list.filter((t) => isOverdue(t, now)).length;
  return { total, done, progress, overdue };
}

export function planProgress(allTasks = [], now = Date.now()) {
  const tasks = allTasks.filter((t) => isPlanTask(t) && !isFolded(t));
  const today = startOfDay(now);
  const work = tasks.filter((t) => !t.campaign_parent);

  const phases = PHASES.map((p) => {
    const a = day(p.from), b = day(p.to) + DAY;
    const list = work.filter((t) => !t.backlog && t.end != null && t.end >= a && t.end < b);
    const s = summarise(list, now);
    const elapsed = Math.min(1, Math.max(0, (today + DAY - a) / (b - a)));
    return { ...p, ...s, elapsed, current: today >= a && today < b, status: statusOf({ ...s, started: today >= a, elapsed }), tasks: list };
  });

  const campaigns = tasks.filter((t) => t.campaign_parent).map((t) => {
    const subs = subtasksOf(t.n);
    const open = subs.filter((x) => !x.done);
    const next = open.filter((x) => x.due).sort((x, y) => x.due.localeCompare(y.due))[0] || open[0] || null;
    const launch = CAMPAIGN_DATES[t.campaign_parent]?.launch || null;
    const overdue = isOverdue(t, now) ? 1 : 0;
    const total = subs.length, doneN = subs.filter((x) => x.done).length;
    const started = t.start == null || t.start <= now;
    return {
      id: t.id, name: t.name, campaign: t.campaign_parent, launch,
      total, done: doneN, progress: progressOf(t), overdue,
      next: next ? { text: next.text, due: next.due } : null,
      status: isDone(t) ? "done" : statusOf({ total: total || 1, done: total ? doneN : 0, overdue, started }),
    };
  }).sort((x, y) => String(x.launch || "9").localeCompare(String(y.launch || "9")));

  const overdue = tasks.filter((t) => isOverdue(t, now))
    .map((t) => ({ id: t.id, name: t.name, owner: t.o || "", days: daysOverdue(t, now), campaign: !!t.campaign_parent }))
    .sort((x, y) => y.days - x.days);

  const overall = summarise(tasks, now);
  overall.status = overall.overdue ? "behind" : overall.total && overall.done === overall.total ? "done" : "on_track";
  const current = phases.find((p) => p.current) || null;
  const launchIn = Math.round((day(LAUNCH.date) - today) / DAY);
  return {
    tasks, overall, phases, campaigns, overdue, current,
    launch: { ...LAUNCH, days: launchIn },
    unscheduled: work.filter((t) => t.backlog || t.end == null).length,
  };
}

export const PLAN_FROM = PHASES[0].from;
export const PLAN_TO = PHASES[PHASES.length - 1].to;
const EVENT_SHOW = ["scheduled", "confirmed"];
const norm9 = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 9);
const ymd = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

export function planMilestones({ targets = [], tasks = [], events = [], productionDate = null, productionTentative = false } = {}, now = Date.now()) {
  const a = day(PLAN_FROM), b = day(PLAN_TO) + DAY, today = startOfDay(now);
  const inWindow = (ms) => ms != null && ms >= a && ms < b;
  const out = [];
  out.push({ key: "launch", kind: "launch", name: "Launch on Black Friday", date: day(LAUNCH.date), done: null });
  if (productionDate) out.push({ key: "production", kind: "production", name: "Run 1 made at Good Spring" + (productionTentative ? " (tentative)" : ""), date: day(productionDate), done: null, tentative: !!productionTentative });
  for (const t of targets) if (t && inWindow(startOfDay(t.date))) out.push({ key: "tgt:" + t.id, kind: "milestone", id: t.id, name: t.name, date: startOfDay(t.date), done: null, plan: t.plan || t.plan_key || null });
  for (const t of tasks) if (t && t.ms && !t.deleted && inWindow(startOfDay(t.end))) out.push({ key: "ms:" + t.id, kind: "milestone", id: t.id, task: true, name: t.name, date: startOfDay(t.end), done: isDone(t) });
  for (const e of events) {
    if (!e || !e.event_date || (!EVENT_SHOW.includes(e.status) && !e.plan_key)) continue;
    const ms = day(e.event_date);
    if (inWindow(ms)) out.push({ key: "ev:" + (e.id || e.name), kind: "event", id: e.id, name: e.name, date: ms, end: e.end_date ? day(e.end_date) : null, done: null, status: e.status });
  }
  const seen = new Set(), rank = { event: 0, production: 1, launch: 2, milestone: 3 };
  const list = out.sort((x, y) => x.date - y.date || rank[x.kind] - rank[y.kind]).filter((m) => {
    const k = ymd(m.date) + norm9(m.name);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  return list.map((m) => {
    const days = Math.round((m.date - today) / DAY);
    const status = m.done === true ? "done" : days < 0 ? (m.done === false ? "late" : "done") : "upcoming";
    return { ...m, days, status };
  });
}

export const isBuyersMilestone = (m) => /first-time buyers/i.test(m?.name || "");
