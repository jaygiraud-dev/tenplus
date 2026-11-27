
export const SRC = "plan-v2";

export const PLAN_SECTIONS = {
  "90d-prelaunch": "First 90 days › Pre-launch",
  "90d-december": "First 90 days › December: launch",
  "90d-january": "First 90 days › January: learn and adjust",
  "90d-feb-mar": "First 90 days › February to March: review and plan",
  "key-dates": "Key dates",
  programs: "Programs and timing",
  campaigns: "Campaigns",
  "email-capture": "Email capture",
  "sales-tests": "Sales channel tests",
  "channel-tests": "Marketing channel tests",
  "ai-engine": "Marketing AI engine and analytics",
  "unit-economics": "Unit economics",
  "open-decisions": "Open decisions",
  "can-allocation": "Can allocation and cash budget",
};

export const PLAN_TASKS = [];

export const PLAN_TARGETS = [];

export const PLAN_SEEDING = [];

export const PLAN_EVENTS = [];

export const OUTLET_TARGETS = [];

export const MARKETING_WS = ["brand", "growth", "affiliates", "events", "tech"];

const BANNED = [/\bgates?\b/i, /keep[- ]or[- ]kill/i, /\bplays\b/i, /\b125\s?mg\b/i, /\bdos(e|es|ing)\b/i];
export function bannedWords(text) {
  return BANNED.filter((re) => re.test(String(text || ""))).map((re) => re.source);
}
export function nameClash(name) {
  return /production|canning|co.?pack/i.test(name) || /\b(3pl|metro\s?logistics|shipping|packing tape|fulfil+ment|tax setup)\b/i.test(name);
}

export function ptDay(ymd) {
  if (!ymd) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  const noon = new Date(Date.UTC(y, m - 1, d, 12));
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" })
    .formatToParts(noon).find((p) => p.type === "timeZoneName").value;
  const off = Number(tz.replace("GMT", "") || 0);
  return Date.UTC(y, m - 1, d) - off * 3600000;
}
export function dayLabel(ms) {
  if (ms == null) return "no date";
  return new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" });
}

const STOP = new Set("a an and the to of for in on at by with from per our we it its is be or as each every this that their your up out first new".split(" "));
const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9& ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
export function similarity(a, b) {
  const A = new Set(words(a)), B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n < 2 ? 0 : n / Math.min(A.size, B.size);
}

export const taskId = (key) => `pv2_${key}`;
export const targetId = (key) => `tgt_pv2_${key}`;
const isOpen = (t) => t && (t.s || "todo") !== "done";
const docTasks = (doc) => (Array.isArray(doc) ? doc : (doc && Array.isArray(doc.tasks) ? doc.tasks : []));

export function planTaskRow(p) {
  const lines = [p.note, ...(p.subs || []).map((s) => `□ ${s}`)].filter(Boolean);
  const start = ptDay(p.start), end = ptDay(p.end);
  return {
    id: taskId(p.key), ws: p.ws, name: p.name, start, end, backlog: end == null,
    deps: [], crit: !!p.crit, ...(p.ms ? { ms: true } : {}), s: "todo", o: "",
    n: lines.join("\n"), src: SRC, plan: p.plan,
  };
}

export function planImport({ doc, events = [], seeding = [], crm = [] }) {
  const tasks = docTasks(doc).filter(Boolean);
  const live = tasks.filter((t) => t.src !== SRC);
  const already = new Set(tasks.filter((t) => t.src === SRC).map((t) => t.id));
  const claimed = new Set();
  const add = [], link = [], replace = [], skip = [];

  for (const p of PLAN_TASKS) {
    const id = taskId(p.key);
    if (already.has(id)) { skip.push({ plan: p, why: "already imported" }); continue; }
    const linked = (p.same || []).length ? live.find((t) => t.plan_link === SRC && !t.plan_prev_s && p.same.some((re) => re.test(t.name || ""))) : null;
    if (linked) { claimed.add(linked.id); skip.push({ plan: p, why: "already linked", task: linked }); continue; }
    const dup = (p.same || []).length ? live.find((t) => isOpen(t) && !claimed.has(t.id) && p.same.some((re) => re.test(t.name || ""))) : null;
    if (dup) {
      claimed.add(dup.id);
      link.push({ plan: p, task: dup });
      continue;
    }
    const near = live
      .map((t) => ({ t, score: similarity(p.name, t.name) }))
      .filter((x) => x.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((x) => x.t);
    add.push({ plan: p, row: planTaskRow(p), near });
    for (const t of live) {
      if (isOpen(t) && !claimed.has(t.id) && (p.replaces || []).some((re) => re.test(t.name || ""))) {
        claimed.add(t.id);
        replace.push({ plan: p, task: t });
      }
    }
  }

  const oldOpen = live.filter((t) => isOpen(t) && MARKETING_WS.includes(t.ws) && t.src !== "mail" && !claimed.has(t.id));

  const targets = Array.isArray(doc?.targets) ? doc.targets : [];
  const targetAdd = [], targetMove = [];
  for (const g of PLAN_TARGETS) {
    if (targets.some((t) => t.id === targetId(g.key) || t.plan_src === SRC && t.plan_key === g.key)) continue;
    const existing = g.move ? targets.find((t) => g.move.test(t.name || "")) : null;
    if (existing) targetMove.push({ plan: g, target: existing, date: ptDay(g.date) });
    else targetAdd.push({ plan: g, row: { id: targetId(g.key), ws: g.ws, date: ptDay(g.date), name: g.name, src: SRC, plan: g.plan } });
  }

  const seedingAdd = [], seedingRedate = [];
  const usedWave = new Set();
  for (const s of PLAN_SEEDING) {
    if (seeding.some((r) => r.plan_key === s.key)) continue;
    const old = s.redate && seeding.find((r) => r.src !== SRC && !r.plan_key && r.status !== "cancelled" && !usedWave.has(r.id) && s.redate.test(r.name || ""));
    if (old) {
      usedWave.add(old.id);
      seedingRedate.push({ plan: s, wave: old, patch: { campaign_date: s.campaign_date, end_date: s.end_date, plan_key: s.key,
        plan_prev: { campaign_date: old.campaign_date ?? null, end_date: old.end_date ?? null } } });
      continue;
    }
    seedingAdd.push({ plan: s, row: { name: s.name, campaign_date: s.campaign_date, end_date: s.end_date, seed_creators: s.seed_creators, seed_pack: "4-pack",
      audience_type: "other", status: "consideration", notes: `Launch Plan (Oct 22): ${PLAN_SECTIONS[s.plan]}.`, src: SRC, plan_key: s.key } });
  }
  const seedingBefore = seeding.filter((r) => r.src !== SRC && !usedWave.has(r.id) && r.status !== "cancelled" && (r.campaign_date || "") < "2026-11-20");

  const eventLink = [], eventAdd = [];
  for (const e of PLAN_EVENTS) {
    if (events.some((r) => r.plan_key === e.key)) continue;
    const hit = events.find((r) => r.status !== "cancelled" && e.same(r));
    if (hit) eventLink.push({ plan: e, event: hit });
    else eventAdd.push({ plan: e, row: { name: e.name, event_date: e.event_date, end_date: e.end_date, location: e.location, audience_type: "other",
      status: "consideration", notes: [e.note, `Launch Plan (Oct 22): ${PLAN_SECTIONS[e.plan]}.`].filter(Boolean).join(" "), src: SRC, plan_key: e.key } });
  }
  const eventsInWindow = events.filter((r) => r.status !== "cancelled" && r.event_date >= "2026-12-01" && r.event_date <= "2027-02-28");

  const outlets = OUTLET_TARGETS.map((o) => {
    const rows = crm.filter((a) => a.account_type === o.type);
    const fl = rows.filter((a) => /^(fl|florida)$/i.test(String(a.state || "").trim()));
    const stages = {};
    for (const a of rows) stages[a.stage || "—"] = (stages[a.stage || "—"] || 0) + 1;
    return { ...o, total: rows.length, florida: fl.length, stages };
  });

  return { add, link, replace, skip, oldOpen, targetAdd, targetMove, seedingAdd, seedingRedate, seedingBefore, eventLink, eventAdd, eventsInWindow, outlets };
}

export function applyPlanDoc(raw, result, { replace = true } = {}) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc || Array.isArray(doc)) return null;
  const tasks = docTasks(doc);
  const have = new Set(tasks.map((t) => t && t.id));
  const linkBy = new Map(result.link.map((l) => [l.task.id, l.plan]));
  const replBy = new Map(replace ? result.replace.map((r) => [r.task.id, r.plan]) : []);
  let next = tasks.map((t) => {
    if (!t) return t;
    const l = linkBy.get(t.id);
    if (l && !t.plan) {
      const start = ptDay(l.start), end = ptDay(l.end);
      return { ...t, plan: l.plan, plan_link: SRC, start, end, backlog: end == null,
        plan_prev_dates: { start: t.start ?? null, end: t.end ?? null, backlog: t.backlog ?? null, set: { start, end } } };
    }
    const r = replBy.get(t.id);
    if (r && isOpen(t)) return { ...t, s: "done", plan_prev_s: t.s || "todo", plan_link: SRC,
      n: [t.n, `Replaced by the Launch Plan (Oct 22): ${r.name}`].filter(Boolean).join("\n") };
    return t;
  });
  for (const a of result.add) if (!have.has(a.row.id)) next.push(a.row);
  let targets = Array.isArray(doc.targets) ? doc.targets.slice() : [];
  const moveBy = new Map(result.targetMove.map((m) => [m.target.id, m]));
  targets = targets.map((t) => {
    const m = moveBy.get(t.id);
    return m && t.plan_src !== SRC ? { ...t, date: m.date, plan_prev_date: t.date, plan_src: SRC, plan_key: m.plan.key } : t;
  });
  for (const g of result.targetAdd) if (!targets.some((t) => t.id === g.row.id)) targets.push(g.row);
  return JSON.stringify({ ...doc, tasks: next, targets });
}

export function undoPlanDoc(raw) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc || Array.isArray(doc)) return null;
  const before = JSON.stringify(doc);
  const tasks = docTasks(doc).filter((t) => !(t && t.src === SRC)).map((t) => {
    if (!t || t.plan_link !== SRC) return t;
    const { plan_link, plan_prev_s, plan_prev_dates: was, ...rest } = t;
    if (plan_prev_s) {
      const n = String(rest.n || "").split("\n").filter((l) => !l.startsWith("Replaced by the Launch Plan (Oct 22):")).join("\n");
      return { ...rest, s: rest.s === "done" ? plan_prev_s : rest.s, n };
    }
    delete rest.plan;
    if (was && rest.start === was.set.start && rest.end === was.set.end) {
      Object.assign(rest, { start: was.start, end: was.end, backlog: was.backlog });
      if (was.backlog == null) delete rest.backlog;
    }
    return rest;
  });
  const targets = (Array.isArray(doc.targets) ? doc.targets : []).filter((t) => !(t && t.src === SRC)).map((t) => {
    if (!t || t.plan_src !== SRC) return t;
    const { plan_prev_date, plan_src, plan_key, ...rest } = t;
    return { ...rest, date: plan_prev_date ?? rest.date };
  });
  const out = JSON.stringify({ ...doc, tasks, targets });
  return out === before ? null : out;
}
