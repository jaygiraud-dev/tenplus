import { CAMPAIGN_STEPS, CAMPAIGN_DATES, campaignTasks, defaultSteps } from "./campaignTemplate.js";
import { withDue, subtasksOf } from "./subtaskDue.js";

export const PARENT_IDS = {
  black_friday: "pv2_bf-campaign",
  holidays: "pv2_holiday-campaign",
  nye: "pv2_nye-campaign",
  dry_january: "pv2_dry-jan",
  default_is_back: "pv2_default-back",
  valentines: "pv2_valentines",
  spring_break: "pv2_spring-break",
};
export const FOLD_IDS = {
  black_friday: ["pv2_bf-direction"],
  holidays: ["pv2_holiday-email"],
};
export const DETAIL_HEAD = "Steps in detail:";
const STEP_ID = /^camp_(.+)_(\d{8})_([a-z]+)$/;

const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const isBox = (l) => /^\s*[□☑✓✅☐]\s/.test(l);
const labelOf = (campaign) => CAMPAIGN_DATES[campaign]?.label || campaign;
export const parentName = (label) => `${label} campaign`;

export function findParent(tasks, campaign) {
  if (!Array.isArray(tasks)) return null;
  return tasks.find((t) => t && t.campaign_parent === campaign)
    || tasks.find((t) => t && t.id === PARENT_IDS[campaign])
    || null;
}

export function stepLine(text, due, owner, done = false) {
  return (done ? "☑ " : "□ ") + withDue(owner ? `${text} @${owner}` : text, due || null);
}

function splitNotes(n) {
  const lines = String(n || "").split("\n");
  return { head: lines.filter((l) => !isBox(l) && l.trim()), boxes: lines.filter(isBox) };
}
const joinNotes = (head, boxes) => [...head, ...boxes].join("\n");

function withSteps(parent, rows, owner, details = []) {
  const { head, boxes } = splitNotes(parent.n);
  const have = new Set(subtasksOf(parent.n).map((s) => norm(s.text)));
  const added = [];
  const sorted = rows.slice().sort((a, b) => a.row.end - b.row.end);
  for (const r of sorted) {
    if (have.has(norm(r.step.name))) continue;
    have.add(norm(r.step.name));
    boxes.push(stepLine(r.step.name, ymd(r.row.end), owner));
    added.push(r.step.key);
  }
  const extra = details.filter((d) => !head.includes(d));
  if (extra.length) { if (!head.includes(DETAIL_HEAD)) head.push(DETAIL_HEAD); head.push(...extra); }
  const starts = rows.map((r) => r.row.start), ends = rows.map((r) => r.row.end);
  return {
    task: {
      ...parent,
      start: Math.min(parent.start ?? Infinity, ...starts),
      end: Math.max(parent.end ?? -Infinity, ...ends),
      backlog: false,
      n: joinNotes(head, boxes),
    },
    added,
  };
}

function newParent(campaign, owner, label) {
  return { id: `camp_${campaign}`, ws: "brand", name: parentName(label || labelOf(campaign)), start: null, end: null, backlog: false, deps: [], crit: false, s: "todo", o: owner, n: "", src: "campaign", plan: "campaigns", campaign, campaign_parent: campaign };
}

export function addCampaignSteps(tasks, { campaign, label, launch, close, steps = defaultSteps(campaign), owner = "dylan", today = Date.now() }) {
  const rows = campaignTasks({ campaign, label, launch, close, steps, owner, today });
  if (!rows.length) return { tasks, parentId: null, added: [], created: false };
  let parent = findParent(tasks, campaign);
  const created = !parent;
  if (!parent) parent = newParent(campaign, owner, label);
  else parent = { ...parent, campaign, campaign_parent: campaign, o: parent.o || owner, name: parent.campaign_parent ? parent.name : parentName(label || labelOf(campaign)), ...(parent.campaign_parent ? {} : { camp_prev_name: parent.name }) };
  const details = rows.filter((r) => r.step.subs?.length).map((r) => `· ${r.step.name}: ${r.step.subs.join("; ")}`);
  const { task, added } = withSteps(parent, rows, owner, details);
  if (!added.length && !created && JSON.stringify(task) === JSON.stringify(findParent(tasks, campaign))) return { tasks, parentId: task.id, added, created };
  const next = created ? [...tasks, task] : tasks.map((t) => (t && t.id === task.id ? task : t));
  return { tasks: next, parentId: task.id, added, created };
}

export function stepsIn(tasks, campaign) {
  const p = findParent(tasks, campaign);
  if (!p) return new Set();
  const have = new Set(subtasksOf(p.n).map((s) => norm(s.text)));
  return new Set(CAMPAIGN_STEPS.filter((s) => have.has(norm(s.name))).map((s) => s.key));
}

export function collapseCampaigns(tasks) {
  const groups = new Map();
  for (const t of tasks) {
    const m = t && STEP_ID.exec(t.id || "");
    if (!m || !t.campaign) continue;
    if (!groups.has(t.campaign)) groups.set(t.campaign, []);
    groups.get(t.campaign).push(t);
  }
  const plan = [];
  let next = tasks.slice();
  for (const [campaign, steps] of groups) {
    const label = labelOf(campaign);
    const folds = (FOLD_IDS[campaign] || []).map((id) => next.find((t) => t && t.id === id)).filter(Boolean);
    const found = findParent(next, campaign);
    const created = !found;
    const before = found ? { ...found } : null;
    const parent = found ? { ...found } : newParent(campaign, "dylan");
    const { head, boxes } = splitNotes(parent.n);
    const concept = found && !found.campaign_parent && found.name && found.name !== parentName(label) ? found.name : null;
    if (concept && !head.includes(`Concept: ${concept}`)) head.unshift(`Concept: ${concept}`);
    const details = [], notDoing = [], lines = [];
    const prefix = new RegExp("^" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ":\\s*", "i");
    const items = [
      ...folds.map((t) => ({ t, text: t.name })),
      ...steps.map((t) => ({ t, text: t.name.replace(prefix, "") })),
    ].sort((a, b) => (a.t.end ?? 0) - (b.t.end ?? 0));
    for (const { t, text } of items) {
      const closedNotDone = (t.s || "todo") === "done" && /^Closed:/m.test(t.n || "");
      if (closedNotDone) { notDoing.push(text); continue; }
      lines.push(stepLine(text, t.end != null ? ymd(t.end) : null, t.o || parent.o || "dylan", (t.s || "todo") === "done"));
      const own = subtasksOf(t.n).map((s) => s.text);
      const words = String(t.n || "").split("\n").filter((l) => !isBox(l) && l.trim() && !/^Closed:/.test(l));
      if (own.length || words.length) details.push(`· ${text}: ${[...words, ...own].join("; ")}`);
    }
    const have = new Set(subtasksOf(parent.n).map((s) => norm(s.text)));
    const newBoxes = lines.filter((l) => !have.has(norm(subtasksOf(l)[0]?.text)));
    if (notDoing.length) head.push(`Not doing: ${notDoing.join(", ")} (closed Nov 4)`);
    if (details.length) { if (!head.includes(DETAIL_HEAD)) head.push(DETAIL_HEAD); head.push(...details.filter((d) => !head.includes(d))); }
    const all = [...steps, ...folds];
    const out = {
      ...parent,
      name: parentName(label),
      ws: "brand",
      o: parent.o || "dylan",
      campaign, campaign_parent: campaign,
      start: Math.min(parent.start ?? Infinity, ...all.map((t) => t.start ?? Infinity)),
      end: Math.max(parent.end ?? -Infinity, ...all.map((t) => t.end ?? -Infinity)),
      backlog: false,
      crit: !!(parent.crit || folds.some((t) => t.crit)),
      n: joinNotes(head, [...boxes, ...newBoxes]),
      camp_prev: { parent: before, tasks: all },
    };
    const drop = new Set(all.map((t) => t.id));
    next = next.filter((t) => !(t && drop.has(t.id)));
    next = created ? [...next, out] : next.map((t) => (t && t.id === out.id ? out : t));
    plan.push({ campaign, parentId: out.id, created, name: out.name, from: before?.name || null, steps: lines, folded: folds.map((t) => t.name), notDoing, removed: all.length, start: out.start, end: out.end });
  }
  return { tasks: next, plan };
}

export function expandCampaigns(tasks) {
  let next = [];
  let n = 0;
  for (const t of tasks) {
    if (t && t.camp_prev) {
      n++;
      if (t.camp_prev.parent) next.push(t.camp_prev.parent);
      next.push(...t.camp_prev.tasks);
    } else next.push(t);
  }
  return { tasks: next, restored: n };
}
