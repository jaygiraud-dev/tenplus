
import { subtasksOf, joinSub } from "./subtaskDue.js";
import { findParent } from "./campaignParent.js";

export const CALLS = {
  big: { label: "Big push", tone: "rose" },
  light: { label: "Light", tone: "teal" },
  inside: { label: "Inside", tone: "neutral" },
  skip: { label: "Skip", tone: "neutral" },
};

export const STATUSES = {
  not_started: { label: "Not started", tone: "neutral" },
  researching: { label: "Researching", tone: "amber" },
  waiting: { label: "Waiting for your yes", tone: "rose" },
  approved: { label: "Approved", tone: "teal" },
  running: { label: "Running", tone: "teal" },
  done: { label: "Done", tone: "neutral" },
  skipped: { label: "Skipped this year", tone: "neutral" },
};
export const STATUS_KEYS = Object.keys(STATUSES);

export const LOOK_AHEAD_WEEKS = 10;
export const RESEARCH_WEEKS = 8;
export const ASK_WEEKS = 7;
export const LIGHT_IDEA_WEEKS = 2;

const DAY = 86400000;
export const ymdMs = (ymd) => {
  if (!ymd) return null;
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
export const msYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((ymdMs(b) - ymdMs(a)) / DAY);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTH_NAMES = MONTHS;

export function whenText(m) {
  if (!m?.starts) return m?.date_note || "Any time";
  const a = new Date(ymdMs(m.starts));
  const s = `${MONTHS[a.getUTCMonth()]} ${a.getUTCDate()}`;
  if (!m.ends || m.ends === m.starts) return `${DOW[a.getUTCDay()]} ${s}`;
  const b = new Date(ymdMs(m.ends));
  return b.getUTCMonth() === a.getUTCMonth() ? `${s} to ${b.getUTCDate()}` : `${s} to ${MONTHS[b.getUTCMonth()]} ${b.getUTCDate()}`;
}

const CALL_ORDER = { big: 0, inside: 1, light: 2, skip: 3 };
export function sortMoments(list) {
  return [...(list || [])].sort((x, y) => {
    const a = ymdMs(x.starts), b = ymdMs(y.starts);
    if (a == null && b != null) return 1;
    if (b == null && a != null) return -1;
    if (a !== b) return a - b;
    return (CALL_ORDER[x.call] ?? 9) - (CALL_ORDER[y.call] ?? 9) || String(x.name).localeCompare(String(y.name));
  });
}

export const visibleMoments = (list, { showSkipped = false } = {}) =>
  sortMoments(list).filter((m) => showSkipped || m.call !== "skip");

export function yearStrip(list, year) {
  const y0 = Date.UTC(year, 0, 1), y1 = Date.UTC(year + 1, 0, 1), span = y1 - y0;
  const out = [];
  for (const m of sortMoments(list)) {
    if (!m.starts || m.year !== year || m.call === "inside") continue;
    const a = Math.max(ymdMs(m.starts), y0), b = Math.min(ymdMs(m.ends || m.starts) + DAY, y1);
    const bar = m.call === "big";
    out.push({ id: m.id, call: m.call, name: m.name, left: (a - y0) / span, width: bar ? Math.max((b - a) / span, 0.004) : 0 });
  }
  return out;
}

export function byMonth(list) {
  const groups = new Map();
  for (const m of list) {
    const key = m.starts ? m.starts.slice(0, 7) : "any";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  return [...groups.entries()].map(([key, rows]) => ({
    key, rows,
    label: key === "any" ? "Any time" : `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`,
  }));
}

export function comingUp(list, today, weeks = LOOK_AHEAD_WEEKS) {
  const t = ymdMs(today), end = t + weeks * 7 * DAY;
  return sortMoments(list)
    .filter((m) => m.starts && m.call !== "skip" && m.status !== "skipped")
    .filter((m) => { const a = ymdMs(m.starts), b = ymdMs(m.ends || m.starts); return b >= t && a <= end; })
    .map((m) => ({ ...m, inDays: Math.round((ymdMs(m.starts) - t) / DAY) }));
}

export function due(list, today) {
  const t = ymdMs(today), out = [];
  for (const m of sortMoments(list)) {
    if (!m.starts || m.status === "skipped") continue;
    const days = Math.round((ymdMs(m.starts) - t) / DAY);
    const ended = Math.round((t - ymdMs(m.ends || m.starts)) / DAY);
    if (m.call === "big") {
      if (ended >= 1) { if (!m.result) out.push({ id: m.id, name: m.name, action: "result", why: `ended ${ended} days ago, no result yet` }); continue; }
      if (m.status === "not_started" && days <= RESEARCH_WEEKS * 7) out.push({ id: m.id, name: m.name, action: "research", why: `starts in ${days} days` });
      else if (m.status === "researching" && m.plan_text && days <= ASK_WEEKS * 7) out.push({ id: m.id, name: m.name, action: "ask", why: `plan written, starts in ${days} days` });
    } else if (m.call === "light" && days >= 0 && days <= LIGHT_IDEA_WEEKS * 7) {
      out.push({ id: m.id, name: m.name, action: "idea", why: `starts in ${days} days` });
    }
  }
  return out;
}

export function statusBlock(m, to, { by } = {}) {
  if (!STATUSES[to]) return `"${to}" is not a status (${STATUS_KEYS.join(", ")})`;
  if (m.call !== "big") return "Only a big push has a status";
  if ((to === "approved" || to === "skipped") && by !== "dylan") return "Only Dylan's answer moves a plan to approved or skipped";
  return null;
}

export function comingUpText(list, today, weeks = LOOK_AHEAD_WEEKS) {
  const rows = comingUp(list, today, weeks);
  if (!rows.length) return "";
  const out = [`Coming up (campaign calendar, next ${weeks} weeks · Launch plan › Calendar):`];
  for (const m of rows) {
    const when = m.inDays <= 0 ? "on now" : m.inDays === 1 ? "tomorrow" : `in ${m.inDays} days`;
    const tag = m.call === "big" ? `BIG PUSH · ${STATUSES[m.status]?.label || m.status}` : m.call === "inside" ? "inside a big push" : "light touch";
    out.push(`- ${whenText(m)} · ${m.name} (${when}) · ${tag} — ${m.why || ""}`.trimEnd());
  }
  out.push("Plan posts from it: a big push's posts come from its approved plan; a light touch is one post or one email line.");
  return out.join("\n");
}

export const vancouverToday = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);


const BOXLINE = /^\s*[□☑✓✅☐]\s/;
const normW = (s) => String(s || "").toLowerCase().replace(/[“”"']/g, "").replace(/\s+/g, " ").trim();
export const NOT_DOING_HEAD = "Not doing this time";
const localMs = (ymd) => { const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const shortDay = (ymd) => { const d = new Date(ymdMs(ymd)); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
export const planDataOf = (m) => {
  const d = m?.plan_data && typeof m.plan_data === "object" ? m.plan_data : {};
  const arr = (x) => (Array.isArray(x) ? x : []);
  return { tasks: arr(d.tasks).filter((t) => t && t.text), close: arr(d.close).filter(Boolean), remove_notes: arr(d.remove_notes).filter(Boolean), posts: arr(d.posts).filter((p) => p && p.title && p.week), emails: arr(d.emails) };
};
export const projectKeyOf = (m) => m.campaign || m.id;

export function planActions(tasks, m, { today } = {}) {
  const d = planDataOf(m);
  const key = projectKeyOf(m);
  const parent = findParent(tasks || [], key);
  const subs = parent ? subtasksOf(parent.n) : [];
  const have = new Set(subs.map((s) => normW(s.text)));
  const add = [], already = [];
  for (const t of d.tasks) (have.has(normW(t.text)) ? already : add).push(t);
  const open = subs.filter((s) => !s.done);
  const close = [], closeMissing = [];
  for (const c of d.close) {
    const hit = open.find((s) => normW(s.text) === normW(c) || normW(s.text).startsWith(normW(c)));
    (hit ? close : closeMissing).push(hit ? hit.text : c);
  }
  const noteLines = String(parent?.n || "").split("\n");
  const removeNotes = d.remove_notes.filter((l) => noteLines.some((x) => x.trim() === String(l).trim()));
  return {
    key, parentId: parent?.id || `camp_${key}`, create: !parent, name: parent?.name || `${m.name} campaign`,
    add, already, close, closeMissing, removeNotes, posts: d.posts, emails: d.emails, today: today || null,
  };
}

export function planPreviewText(a) {
  const out = [];
  out.push(a.create ? `Makes ONE Gantt project: "${a.name}".` : `Updates the ONE Gantt project "${a.name}" (no second project).`);
  if (a.add.length) { out.push(`Adds ${a.add.length} task${a.add.length === 1 ? "" : "s"}:`); for (const t of a.add) out.push(`  □ ${t.text}${t.due ? ` · ${shortDay(t.due)}` : ""}${t.owner ? ` · ${t.owner === "dylan" ? "Dylan" : t.owner === "hendra" ? "Hendra" : t.owner}` : " · Claude"}${t.hard ? " · hard deadline" : ""}`); }
  if (a.already.length) out.push(`Already there: ${a.already.length} task${a.already.length === 1 ? "" : "s"} (left as they are).`);
  if (a.close.length) out.push(`Takes off as "not doing this time": ${a.close.join("; ")}.`);
  if (a.closeMissing.length) out.push(`Not found on the project (nothing to take off): ${a.closeMissing.join("; ")}.`);
  if (a.removeNotes.length) { out.push("Takes these lines out of the project's notes:"); for (const l of a.removeNotes) out.push(`  − ${l}`); }
  if (a.posts.length) out.push(`Queues ${a.posts.length} post${a.posts.length === 1 ? "" : "s"}. Each reaches your Ideas board on the Friday before its week, never sooner.`);
  if (a.emails.length) out.push(`Emails (${a.emails.length}) go to an email build chat as Klaviyo drafts. Nothing is sent or scheduled.`);
  if (!a.add.length && !a.close.length && !a.removeNotes.length && !a.posts.length) out.push("Nothing to change on the Gantt.");
  return out;
}

export function applyPlan(tasks, m, { today, by } = {}) {
  const a = planActions(tasks, m, { today });
  const list = Array.isArray(tasks) ? tasks : [];
  let parent = list.find((t) => t && t.id === a.parentId) || null;
  const created = !parent;
  if (!parent) parent = { id: a.parentId, ws: "brand", name: a.name, start: null, end: null, backlog: false, deps: [], crit: false, s: "todo", o: "dylan", n: "", src: "campaign-calendar", campaign: a.key, campaign_parent: a.key };
  let lines = String(parent.n || "").split("\n").filter((l, i, all) => !(l === "" && i === all.length - 1 && all.length === 1));
  const closeSet = new Set(a.close.map(normW));
  const kept = [];
  for (const l of lines) {
    if (BOXLINE.test(l) && /^\s*[□☐]/.test(l)) {
      const s = subtasksOf(l)[0];
      if (s && closeSet.has(normW(s.text))) continue;
    }
    if (a.removeNotes.some((r) => l.trim() === String(r).trim())) continue;
    kept.push(l);
  }
  const head = kept.filter((l) => !BOXLINE.test(l) && l.trim());
  const boxes = kept.filter((l) => BOXLINE.test(l));
  if (a.close.length) head.push(`${NOT_DOING_HEAD} (plan approved ${shortDay(today || new Date().toISOString().slice(0, 10))}${by ? `, ${by}` : ""}): ${a.close.join("; ")}`);
  const adds = a.add.slice().sort((x, y) => String(x.due || "9999").localeCompare(String(y.due || "9999")));
  for (const t of adds) boxes.push("□ " + joinSub({ text: t.text, due: t.due || null, owner: t.owner || null, hard: !!t.hard }));
  const dues = adds.map((t) => t.due).filter(Boolean).map(localMs);
  const task = {
    ...parent,
    start: dues.length ? Math.min(parent.start ?? Infinity, ...dues) : parent.start,
    end: dues.length ? Math.max(parent.end ?? -Infinity, ...dues) : parent.end,
    backlog: dues.length ? false : parent.backlog,
    n: [...head, ...boxes].join("\n"),
  };
  if (task.start === Infinity || task.start == null) task.start = dues.length ? Math.min(...dues) : parent.start;
  const next = created ? [...list, task] : list.map((t) => (t && t.id === task.id ? task : t));
  return { tasks: next, parentId: task.id, created, added: adds.map((t) => t.text), removed: a.close, task };
}

export function postRows(m) {
  return planDataOf(m).posts.map((p) => ({
    moment_id: m.id, week_of: String(p.week).slice(0, 10), account: p.account || null, title: String(p.title).slice(0, 200),
    direction: p.direction || null, reference: p.reference || null, reference_note: p.reference_note || null,
    pillar: p.pillar || null, format: p.format || null,
  }));
}

export function nextMonday(ymd) { const t = ymdMs(ymd); const dow = new Date(t).getUTCDay(); return msYmd(t + ((8 - dow) % 7 || 7) * DAY); }
export function mondayOf(ymd) { const t = ymdMs(ymd); const dow = new Date(t).getUTCDay(); return msYmd(t - ((dow + 6) % 7) * DAY); }

export function releaseDue(posts, today) {
  const from = mondayOf(today), to = nextMonday(today);
  return (posts || []).filter((p) => p.status === "queued" && p.week_of >= from && p.week_of <= to);
}

export function ideaFor(p, moment) {
  const line = p.title;
  return {
    line, link: p.reference || "",
    extra: { idea: true, format: p.format || undefined, publish_date: p.week_of, pillar: p.pillar || undefined, by: "dylan" },
    why: [moment ? `From the ${moment.name} plan (campaign calendar).` : null, p.account ? `Account: ${p.account}.` : null, p.direction ? `Direction: ${p.direction}` : null, p.reference_note ? `Reference: ${p.reference_note}` : null].filter(Boolean).join(" "),
  };
}

export function applyPlanToDoc(raw, m, opts = {}) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return { raw: null, result: null }; }
  const legacy = Array.isArray(doc);
  const tasks = legacy ? doc : Array.isArray(doc?.tasks) ? doc.tasks : [];
  const result = applyPlan(tasks, m, opts);
  if (JSON.stringify(result.tasks) === JSON.stringify(tasks)) return { raw: null, result };
  return { raw: JSON.stringify(legacy ? result.tasks : { ...doc, tasks: result.tasks }), result };
}
export const tasksOfDoc = (raw) => { try { const d = typeof raw === "string" ? JSON.parse(raw) : raw; return Array.isArray(d) ? d : Array.isArray(d?.tasks) ? d.tasks : []; } catch { return []; } };

export function answerPatch(answer, { by, note, now = new Date() } = {}) {
  const at = now.toISOString();
  if (answer === "yes") return { answer: "yes", answer_by: by, answer_at: at, answer_note: null, status: "approved", status_why: `${by === "dylan" ? "Dylan" : by} said yes`, applied_at: at, applied_by: by };
  if (answer === "change") return { answer: "change", answer_by: by, answer_at: at, answer_note: note || null, status: "researching", status_why: `Change asked: ${note || ""}`.trim() };
  if (answer === "skip") return { answer: "skip", answer_by: by, answer_at: at, answer_note: note || null, status: "skipped", status_why: "Skipped this year" };
  throw new Error("answer is yes, change or skip");
}
