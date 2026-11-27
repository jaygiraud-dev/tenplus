
import { leadDaysFor, VENDOR_NAME } from "./vendorLeads.js";
import { taskLines, taskStamps, normFormula } from "./formulaGate.js";
import { mlPerCan } from "./bom.js";
import { copackKey } from "./runCost.js";

export const DAY = 86400000;

export const MAT_BUFFER_DAYS = 7;

export const CYCLE_STATUS = {
  planned:  { label: "Planned",   color: "#7A7A8A", next: ["building", "shelved"] },
  building: { label: "In build",  color: "#E2F74B", next: ["tasting", "shelved"] },
  tasting:  { label: "Tasting",   color: "#7B8CDE", next: ["revise", "ready", "shelved"] },
  revise:   { label: "Revise",    color: "#D7262B", next: [] },
  ready:    { label: "Ready for production", color: "#2F8F4E", next: [] },
  shelved:  { label: "Shelved",   color: "#8A8A8A", next: ["planned"] },
};

export const isOpen = (c) => !["revise", "ready", "shelved"].includes(c?.status);

const uid = (p) => p + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
export const isoDay = (ts) => new Date(ts).toISOString().slice(0, 10);
const tsOf = (d) => (d ? new Date(d + "T00:00:00").getTime() : null);

export function newCycle({ round = 1, label = "", rev, line = "hydration", skus = [], batchCans = 24 } = {}) {
  return {
    id: uid("cyc"), round: Math.max(1, Math.floor(round) || 1), label, line, rev: rev || 1, status: "planned",
    goal: "", changed: "", verdict: "", nextSteps: "", skus,
    started: isoDay(Date.now()), samplesDue: null, tastedOn: null,
    batchCans, materials: [], consumed: false, consumedAt: null,
  };
}

export const cycleTitle = (c) => "Round " + (c?.round ?? 1) + (c?.label ? " · " + c.label : "");

export function bomPrefill({ skus = [], bom = [], skuIds = [], batchCans = 24 }) {
  const wanted = skuIds.length ? skuIds : skus.map((s) => s.id);
  const agg = {};
  for (const s of skus) {
    if (!wanted.includes(s.id)) continue;
    const mlPer = mlPerCan(s);
    for (const r of bom) {
      if (r.sku_id !== s.id || !r.cost_code) continue;
      const ug = Number(r.unit_grams) || 453.592;
      const grams = (Number(r.grams_per_100g) || 0) * mlPer * batchCans;
      if (!agg[r.cost_code]) agg[r.cost_code] = { code: r.cost_code, ingredient: r.ingredient, vendor_id: r.vendor_id, unit: r.purchase_unit || "lb", qty: 0 };
      agg[r.cost_code].qty += grams / ug;
    }
  }
  return Object.values(agg)
    .map((a) => ({ ...a, qty: Math.round(a.qty * 1000) / 1000 }))
    .filter((a) => a.qty > 0)
    .sort((a, b) => a.ingredient.localeCompare(b.ingredient));
}

export function consumptionPlan(cycle, invByCode = {}) {
  return (cycle?.materials || [])
    .filter((m) => Number(m.qty) > 0)
    .map((m) => {
      const from = Number(invByCode[m.code] || 0);
      const qty = Number(m.qty) || 0;
      return { ...m, from, to: from - qty, short: qty > from + 1e-9 };
    });
}

export function materialsAtRisk({ invRows = [], bom = [], priceOf = () => 0, keepCodes = [] }) {
  const inFormula = new Set((bom || []).map((r) => r.cost_code).filter(Boolean));
  const keep = new Set(keepCodes);
  const lines = (invRows || [])
    .filter((r) => Number(r.on_hand) > 0 && !inFormula.has(r.code) && !keep.has(r.code))
    .map((r) => {
      const price = Number(priceOf(r)) || 0;
      return { code: r.code, ingredient: r.ingredient || r.code, vendor_id: r.vendor_id, unit: r.unit, on_hand: Number(r.on_hand), price, value: Number(r.on_hand) * price };
    })
    .sort((a, b) => b.value - a.value);
  return { lines, total: lines.reduce((s, l) => s + l.value, 0) };
}

export function earliestProduction({ tasks = [], formula, line = "hydration", from = Date.now() }) {
  const f = normFormula(formula);
  const rev = f.lines[line]?.rev ?? 1;
  const gating = (tasks || []).filter((t) => {
    if (!taskLines(t).includes(line)) return false;
    if ((t.s || "todo") !== "done") return true;
    const stamp = taskStamps(t)[line];
    return stamp == null || stamp < rev;
  });
  let latest = from;
  for (const t of gating) {
    const end = t.end ?? null;
    if (end != null && end > latest) latest = end;
  }
  return { date: latest, gating, blockedByCount: gating.length };
}

export function proposeRun({ productionDate: requestedDate, orderVendors = [], leads = {}, from = Date.now(), copackerId = null }) {
  const coV = copackKey(copackerId);
  const ordering = orderVendors.filter((v) => v && v !== coV);
  const leadDays = ordering.length ? Math.max(...ordering.map((v) => leadDaysFor(v, leads))) : 0;
  const runLeadDays = leadDaysFor(coV, leads);
  const critical = ordering
    .map((v) => ({ vendor_id: v, name: VENDOR_NAME[v] || v, days: leadDaysFor(v, leads) }))
    .sort((a, b) => b.days - a.days);
  const matsReadyAt = from + (leadDays + MAT_BUFFER_DAYS) * DAY;
  const runReadyAt = from + runLeadDays * DAY;
  const reachableAt = Math.max(matsReadyAt, runReadyAt);
  const productionDate = Math.max(requestedDate, reachableAt);
  const bound = requestedDate >= reachableAt ? "tasks" : matsReadyAt >= runReadyAt ? "materials" : "copack";
  const matsOrderBy = productionDate - (leadDays + MAT_BUFFER_DAYS) * DAY;
  const runOrderBy = productionDate - runLeadDays * DAY;
  const orderBy = Math.min(matsOrderBy, runOrderBy);
  return {
    productionDate, requestedDate, bound, matsOrderBy, runOrderBy, orderBy, leadDays, runLeadDays,
    pushedDays: Math.round((productionDate - requestedDate) / DAY),
    slackDays: Math.round((orderBy - from) / DAY),
    critical: critical.slice(0, 3),
    matsSlackDays: Math.round((matsOrderBy - from) / DAY),
    runSlackDays: Math.round((runOrderBy - from) / DAY),
  };
}

export function overridesForProposal(prev = {}, proposal) {
  const { buyDate: _legacy, ...rest } = prev[0] || prev["0"] || {};
  return { ...prev, 0: { ...rest, orderDate: isoDay(proposal.orderBy ?? Math.min(proposal.matsOrderBy, proposal.runOrderBy)) } };
}

export { tsOf };
