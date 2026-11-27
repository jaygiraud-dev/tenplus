
import { PLAN_TASKS, ptDay, dayLabel, similarity } from "./planV2.js";
import { withDue } from "./subtaskDue.js";
import { CAMPAIGN_DATES, campaignTasks, campaignTaskId } from "./campaignTemplate.js";
import { addCampaignSteps, stepsIn, findParent } from "./campaignParent.js";

export const SRC = "marketing-launch";
export const taskId = (key) => `ml_${key}`;
export const PROTECTED_IDS = ["rr_agreement", "smoke_shop_channel"];

export const ML_TASKS = [];

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isOpen = (t) => t && (t.s || "todo") !== "done";
const docTasks = (doc) => (Array.isArray(doc) ? doc : (doc && Array.isArray(doc.tasks) ? doc.tasks : []));
const planByKey = (k) => PLAN_TASKS.find((p) => p.key === k);
const OWNER_LABEL = { hendra: "Hendra", dylan: "Dylan" };

export function subLine(text, due, owner) {
  return withDue(`${text} @${owner}`, due || null).replace(/^/, "□ ");
}
export function buildNotes(def, oldNotes = "") {
  if (!def.subs && !def.note) return null;
  const old = String(oldNotes || "").split("\n");
  const keep = (def.keepSubs || []).flatMap((re) => old.filter((l) => /^\s*[□☐☑✓✅]\s/.test(l) && re.test(l)));
  const lines = [def.note, ...(def.subs || []).map(([t, d]) => subLine(t, d, def.o)), ...keep].filter(Boolean);
  return lines.join("\n");
}

export function findPlanTask(tasks, key) {
  const p = planByKey(key);
  const byId = tasks.find((t) => t && t.id === `pv2_${key}`);
  if (byId) return byId;
  if (!p) return null;
  return tasks.find((t) => t && t.plan_link === "plan-v2" && !t.plan_prev_s && (p.same || []).some((re) => re.test(t.name || ""))) || null;
}

export function newRow(def) {
  return {
    id: taskId(def.key), ws: def.ws, name: def.name, start: ptDay(def.start), end: ptDay(def.end), backlog: false,
    deps: [], crit: !!def.crit, s: "todo", o: def.o, n: buildNotes(def) || "", src: SRC,
  };
}

export function planMarketing({ doc, today = Date.now(), options = null }) {
  const tasks = docTasks(doc).filter(Boolean);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const protectedSet = new Set(PROTECTED_IDS);
  const out = { today, add: [], update: [], merge: [], skip: [], campaigns: { add: [], skip: [] }, options: { add: [], skip: [] } };
  const used = new Set();

  for (const def of ML_TASKS) {
    const id = taskId(def.key);
    const host = def.fold ? findPlanTask(tasks, def.fold) : null;
    if (byId.has(id)) { out.skip.push({ def, why: `already added (${id})` }); continue; }
    if (host && host.ml_key === def.key) { out.skip.push({ def, task: host, why: "already updated by an earlier run" }); continue; }
    if (def.skipIf) {
      const hit = (def.skipIf.ids || []).map((i) => byId.get(i)).find(Boolean)
        || tasks.find((t) => (def.skipIf.names || []).some((re) => re.test(t.name || "")) && !used.has(t.id));
      if (hit) { out.skip.push({ def, task: hit, why: def.skipWhy || "same work as an existing task" }); continue; }
    }
    if (host && !protectedSet.has(host.id)) {
      if (!isOpen(host)) { out.skip.push({ def, task: host, why: "the PR 1 task is already done" }); continue; }
      used.add(host.id);
      const n = buildNotes(def, host.n);
      const patch = { name: def.name, o: def.o, ws: def.ws, start: ptDay(def.start), end: ptDay(def.end), backlog: false, crit: !!def.crit || !!host.crit, ...(n != null ? { n } : {}) };
      const merged = [];
      for (const k of def.mergeAway || []) {
        const m = findPlanTask(tasks, k);
        if (m && m.id !== host.id && !protectedSet.has(m.id) && isOpen(m) && !m.ml_prev_s) { used.add(m.id); merged.push({ key: k, task: m, into: def }); }
      }
      out.update.push({ def, task: host, patch, merged });
      out.merge.push(...merged.map((m) => ({ ...m, host })));
      continue;
    }
    const same = tasks.find((t) => isOpen(t) && !used.has(t.id) && norm(t.name) === norm(def.name));
    if (same) { out.skip.push({ def, task: same, why: "an open task with this name already exists" }); continue; }
    const near = tasks
      .filter((t) => isOpen(t) && t.src !== SRC)
      .map((t) => ({ t, score: similarity(def.name, t.name) }))
      .filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score).slice(0, 2).map((x) => x.t);
    out.add.push({ def, row: newRow(def), near, foldMissing: !!def.fold });
  }

  for (const [campaign, d] of Object.entries(CAMPAIGN_DATES)) {
    const inside = stepsIn(tasks, campaign);
    for (const r of campaignTasks({ campaign, label: d.label, launch: d.launch, close: d.close, owner: "dylan", today })) {
      const there = inside.has(r.step.key) || byId.has(campaignTaskId(campaign, d.launch, r.step.key));
      (there ? out.campaigns.skip : out.campaigns.add).push({ campaign, step: r.step.key, row: r.row });
    }
  }
  if (options) {
    const have = new Set(options.map((o) => o.value));
    Object.entries(CAMPAIGN_DATES).forEach(([value, d], i) => {
      const row = { field_key: "campaign", value, label: d.label, color: d.color, sort_order: i + 1, archived: false };
      (have.has(value) ? out.options.skip : out.options.add).push(row);
    });
  }
  return out;
}

export function applyMarketingDoc(raw, r) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc || Array.isArray(doc)) return null;
  const before = JSON.stringify(doc);
  const tasks = docTasks(doc);
  const upBy = new Map(r.update.map((u) => [u.task.id, u]));
  const mergeBy = new Map(r.merge.map((m) => [m.task.id, m]));
  const PREV = ["name", "o", "ws", "start", "end", "backlog", "crit", "n"];
  let next = tasks.map((t) => {
    if (!t || PROTECTED_IDS.includes(t.id)) return t;
    const u = upBy.get(t.id);
    if (u && !t.ml_key) {
      const prev = {}; for (const k of PREV) prev[k] = t[k] === undefined ? null : t[k];
      return { ...t, ...u.patch, ml_key: u.def.key, ml_prev: prev };
    }
    const m = mergeBy.get(t.id);
    if (m && isOpen(t) && !t.ml_prev_s) {
      return { ...t, s: "done", ml_prev_s: t.s || "todo", n: [t.n, `Merged into "${m.into.name}" (marketing launch, Nov 3)`].filter(Boolean).join("\n") };
    }
    return t;
  });
  const have = new Set(next.map((t) => t && t.id));
  for (const a of r.add) if (!have.has(a.row.id)) { have.add(a.row.id); next.push(a.row); }
  const stepsBy = {};
  for (const c of r.campaigns.add) (stepsBy[c.campaign] ||= []).push(c.step);
  for (const [campaign, steps] of Object.entries(stepsBy)) {
    const d = CAMPAIGN_DATES[campaign];
    const before = findParent(next, campaign);
    const res = addCampaignSteps(next, { campaign, label: d.label, launch: d.launch, close: d.close, steps, owner: "dylan", today: r.today });
    next = res.tasks.map((t) => (t && t.id === res.parentId ? (res.created ? { ...t, ml: true } : (t.ml_camp_prev ? t : { ...t, ml_camp_prev: before })) : t));
  }
  const out = JSON.stringify({ ...doc, tasks: next });
  return out === before ? null : out;
}

export function undoMarketingDoc(raw) {
  let doc;
  try { doc = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!doc || Array.isArray(doc)) return null;
  const before = JSON.stringify(doc);
  const tasks = docTasks(doc).filter((t) => !(t && (t.src === SRC || t.ml === true))).map((t) => {
    if (!t) return t;
    if (t.ml_camp_prev) return t.ml_camp_prev;
    if (t.ml_key && t.ml_prev) {
      const { ml_key, ml_prev, ...rest } = t;
      const back = { ...rest };
      for (const k of Object.keys(ml_prev)) { if (ml_prev[k] === null) delete back[k]; else back[k] = ml_prev[k]; }
      return back;
    }
    if (t.ml_prev_s) {
      const { ml_prev_s, ...rest } = t;
      const n = String(rest.n || "").split("\n").filter((l) => !l.startsWith("Merged into \"")).join("\n");
      return { ...rest, s: rest.s === "done" ? ml_prev_s : rest.s, n };
    }
    return t;
  });
  const out = JSON.stringify({ ...doc, tasks });
  return out === before ? null : out;
}

export { dayLabel, OWNER_LABEL };
