
import { LINE_COLOR } from "./bom.js";

export const DAY = 86400000;

export const DEFAULT_LINES = [
  { key: "hydration",  name: "HYDRATION",  color: LINE_COLOR.HYDRATION,  rev: 1, nextRound: 13 },
  { key: "upbeat",  name: "UPBEAT",  color: LINE_COLOR.UPBEAT,  rev: 1, nextRound: 1 },
  { key: "inspire", name: "INSPIRE", color: LINE_COLOR.INSPIRE, rev: 1, nextRound: 2 },
  { key: "blue_lotus", name: "Blue lotus", color: "#B8722D", rev: 1, nextRound: 1 },
];

export const LEGACY_LINE = "hydration";

const emptyLine = (d) => ({
  key: d.key, name: d.name, color: d.color,
  rev: d.rev || 1, nextRound: d.nextRound || 1,
  cycles: [], revisions: [], blockers: [],
});

export const FORMULA_DEFAULT = {
  v: 2,
  order: DEFAULT_LINES.map((d) => d.key),
  lines: Object.fromEntries(DEFAULT_LINES.map((d) => [d.key, emptyLine(d)])),
};

const arr = (v) => (Array.isArray(v) ? v : []);

export function normCycle(c) {
  if (!c || typeof c !== "object") return c;
  if (Number.isFinite(c.round)) return c;
  const m = /^(.*?)(\d+)\s*$/.exec(c.name || "");
  const { name, ...rest } = c;
  const label = (m ? m[1] : (name || "")).replace(/^round\s*/i, "").replace(/[\s·—-]+$/, "").trim();
  return { ...rest, round: m ? parseInt(m[2], 10) : 1, ...(label ? { label } : {}) };
}
const cycleArr = (v) => arr(v).map(normCycle);
const posInt = (v, dflt) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : dflt);

export function normFormula(f) {
  const base = {
    v: 2,
    order: DEFAULT_LINES.map((d) => d.key),
    lines: Object.fromEntries(DEFAULT_LINES.map((d) => [d.key, emptyLine(d)])),
  };
  if (!f || typeof f !== "object" || Array.isArray(f)) return base;

  const src = f.lines && typeof f.lines === "object" ? f.lines : null;
  if (!src) {
    base.lines[LEGACY_LINE] = {
      ...base.lines[LEGACY_LINE],
      rev: posInt(f.rev, 1),
      cycles: cycleArr(f.cycles), revisions: arr(f.revisions), blockers: arr(f.blockers),
    };
    return base;
  }
  for (const d of DEFAULT_LINES) {
    const l = src[d.key] || {};
    base.lines[d.key] = {
      ...base.lines[d.key],
      name: typeof l.name === "string" && l.name ? l.name : d.name,
      rev: posInt(l.rev, 1),
      nextRound: posInt(l.nextRound, d.nextRound),
      cycles: cycleArr(l.cycles), revisions: arr(l.revisions), blockers: arr(l.blockers),
    };
  }
  if (Array.isArray(f.order) && f.order.length) {
    base.order = f.order.filter((k) => base.lines[k]);
    for (const d of DEFAULT_LINES) if (!base.order.includes(d.key)) base.order.push(d.key);
  }
  return base;
}

export function lineList(formula) {
  const f = normFormula(formula);
  return f.order.map((k) => f.lines[k]);
}
export function getLine(formula, key) {
  const f = normFormula(formula);
  return f.lines[key] || f.lines[LEGACY_LINE];
}

export function setLine(formula, key, patch) {
  const f = normFormula(formula);
  const cur = f.lines[key];
  if (!cur) return f;
  return { ...f, lines: { ...f.lines, [key]: { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) } } };
}

export function taskLines(task) {
  if (Array.isArray(task?.flines)) return task.flines;
  if (task?.fdep) return [LEGACY_LINE];
  return [];
}

export function taskStamps(task) {
  if (task?.frevs && typeof task.frevs === "object") return task.frevs;
  const legacy = Number.isFinite(task?.frev) ? task.frev
    : Number.isFinite(task?.staleFrom) ? task.staleFrom : null;
  return legacy != null ? { [LEGACY_LINE]: legacy } : {};
}

export function migrateTask(t) {
  if (!t || Array.isArray(t.flines)) return t;
  if (!t.fdep && t.frev == null && !t.stale) return t;
  const stamps = taskStamps(t);
  const { fdep, frev, stale, staleFrom, staleRev, ...rest } = t;
  const out = { ...rest, flines: taskLines(t) };
  if (Object.keys(stamps).length) out.frevs = stamps;
  return out;
}

export function staleLinesFor(task, formula) {
  const f = normFormula(formula);
  const stamps = taskStamps(task);
  return taskLines(task).filter((k) => {
    const line = f.lines[k];
    const stamp = stamps[k];
    return line && stamp != null && stamp < line.rev;
  });
}
export const isStale = (task, formula) => staleLinesFor(task, formula).length > 0;

export function stampTaskDone(task, formula) {
  const lines = taskLines(task);
  if (!lines.length || (task.s || "todo") !== "done") return task;
  const f = normFormula(formula);
  const frevs = { ...taskStamps(task) };
  for (const k of lines) if (f.lines[k]) frevs[k] = f.lines[k].rev;
  const { fdep, frev, stale, staleFrom, staleRev, ...rest } = task;
  return { ...rest, flines: lines, frevs };
}

export function reaffirm(task, formula, lineKey) {
  const f = normFormula(formula);
  const line = f.lines[lineKey];
  if (!line) return task;
  const { fdep, frev, stale, staleFrom, staleRev, ...rest } = task;
  return { ...rest, flines: taskLines(task), frevs: { ...taskStamps(task), [lineKey]: line.rev } };
}

const FDEP_HINTS = [
  "formula", "formulation", "recipe", "reformulat",
  "label", "labels", "dieline", "can design", "artwork", "print proof", "packaging file",
  "process authority", "pal ", "dexter", "scheduled process",
  "ingredient", "ingredients", "nutrition", "nutritional panel", "supplement facts",
  "coa", "spec sheet", "specification",
  "website copy", "product page", "pdp", "shopify listing", "product description",
  "vendor application", "credit app", "co-packer submission", "quartz submission",
  "shelf life", "stability", "micro test", "sensory", "sample",
];

export function suggestsFormulaDep(task) {
  const hay = ((task?.name || "") + " " + (task?.n || "")).toLowerCase();
  return FDEP_HINTS.some((h) => hay.includes(h));
}

export function suggestedLinesFor(task, formula) {
  const hay = ((task?.name || "") + " " + (task?.n || "")).toLowerCase();
  const hits = normFormula(formula).order.filter((k) => hay.includes(k));
  return hits.length ? hits : [];
}

const dur = (t) => {
  if (t?.start == null || t?.end == null) return 5 * DAY;
  return Math.max(DAY, t.end - t.start);
};

export function wouldCycle(tasks, taskId, depId) {
  if (!taskId || !depId || taskId === depId) return true;
  const byId = new Map((tasks || []).map((t) => [t.id, t]));
  const seen = new Set();
  const stack = [depId];
  while (stack.length) {
    const id = stack.pop();
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of byId.get(id)?.deps || []) stack.push(d);
  }
  return false;
}

function backEdges(tasks) {
  const byId = new Map((tasks || []).map((t) => [t.id, t]));
  const state = new Map();
  const bad = new Set();
  const visit = (id) => {
    state.set(id, 1);
    for (const d of byId.get(id)?.deps || []) {
      if (!byId.has(d)) continue;
      const st = state.get(d);
      if (st === 1) bad.add(id + ">" + d);
      else if (!st) visit(d);
    }
    state.set(id, 2);
  };
  for (const t of tasks || []) if (!state.get(t.id)) visit(t.id);
  return bad;
}

function downstreamOf(tasks, seedIds) {
  const blockedBy = new Map();
  for (const t of tasks) for (const d of t.deps || []) {
    if (!blockedBy.has(d)) blockedBy.set(d, []);
    blockedBy.get(d).push(t.id);
  }
  const out = new Set();
  const queue = [...seedIds];
  while (queue.length) {
    for (const nx of blockedBy.get(queue.shift()) || []) {
      if (out.has(nx) || seedIds.has(nx)) continue;
      out.add(nx); queue.push(nx);
    }
  }
  return out;
}

export function formulaImpact(tasks, { line = LEGACY_LINE, newRev, from = Date.now() } = {}) {
  const list = Array.isArray(tasks) ? tasks : [];
  const stale = (t) => {
    if (!taskLines(t).includes(line)) return false;
    const s = t.s || "todo";
    if (s !== "done" && s !== "in_progress") return false;
    return (taskStamps(t)[line] ?? 0) < (newRev || 0);
  };
  const redo = list.filter(stale);
  const redoIds = new Set(redo.map((t) => t.id));
  const pushedIds = downstreamOf(list, redoIds);
  const pushed = list.filter((t) => pushedIds.has(t.id) && (t.s || "todo") !== "done");

  const affected = [...redo, ...pushed];
  const dates = {};
  for (const t of affected) {
    dates[t.id] = redoIds.has(t.id)
      ? { start: from, end: from + dur(t) }
      : { start: t.start ?? from, end: t.end ?? from + dur(t) };
  }
  const skip = backEdges(affected);
  for (let pass = 0; pass < affected.length + 1; pass++) {
    let moved = false;
    for (const t of affected) {
      let earliest = redoIds.has(t.id) ? from : (t.start ?? from);
      for (const d of t.deps || []) {
        if (skip.has(t.id + ">" + d)) continue;
        const dd = dates[d];
        if (dd && dd.end > earliest) earliest = dd.end;
      }
      if (earliest > dates[t.id].start) {
        dates[t.id] = { start: earliest, end: earliest + dur(t) };
        moved = true;
      }
    }
    if (!moved) break;
  }

  let slipDays = 0;
  for (const t of affected) {
    const was = t.end ?? null;
    if (was == null) continue;
    slipDays = Math.max(slipDays, Math.round((dates[t.id].end - was) / DAY));
  }
  const finish = affected.reduce((mx, t) => Math.max(mx, dates[t.id].end), 0) || null;

  return {
    line, redo, pushed, dates, slipDays, finish,
    reworkDays: redo.reduce((s, t) => s + Math.round(dur(t) / DAY), 0),
    vendors: [...new Set(redo.map((t) => t.vendor).filter(Boolean))],
  };
}

export function applyReformulation(tasks, impact, { newRev, reason = "", lineName = "" } = {}) {
  const redoIds = new Set(impact.redo.map((t) => t.id));
  const pushedIds = new Set(impact.pushed.map((t) => t.id));
  const stampLine = "□ REDO for " + (lineName || impact.line || "formula") + " Rev " + newRev + (reason ? " — " + reason : "");
  return (tasks || []).map((t) => {
    const dt = impact.dates[t.id];
    if (redoIds.has(t.id)) {
      const hadDates = t.start != null && t.end != null;
      return {
        ...t,
        s: "todo",
        ...(hadDates && dt ? { start: dt.start, end: dt.end } : {}),
        n: (t.n ? t.n + "\n" : "") + stampLine,
      };
    }
    if (pushedIds.has(t.id) && dt && t.start != null && t.end != null &&
        (dt.start !== t.start || dt.end !== t.end)) {
      return { ...t, start: dt.start, end: dt.end, pushedByRev: newRev };
    }
    return t;
  });
}

export const BLOCKER_KINDS = {
  sample:     { label: "Sample round",   color: "#E2F74B" },
  regulatory: { label: "Regulatory/lab", color: "#055787" },
  vendor:     { label: "Vendor",         color: "#B8722D" },
  cost:       { label: "Cost",           color: "#2F8F4E" },
  other:      { label: "Other",          color: "#7B8CDE" },
};

export const daysHeld = (b, now = Date.now()) => {
  if (!b?.opened) return 0;
  const end = b.resolvedAt ? new Date(b.resolvedAt).getTime() : now;
  return Math.max(0, Math.round((end - new Date(b.opened).getTime()) / DAY));
};
