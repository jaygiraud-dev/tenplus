
import { isOrdered } from "./supplyOrders.js";

export const DAY = 86400000;

export function riskLeadDays(risk, supplier) {
  const live = supplier ? (supplier.lead_time_days || (supplier.lead_time_weeks ? supplier.lead_time_weeks * 7 : null)) : null;
  const raw = live != null ? live : risk.rawLeadDays;
  return (Number(raw) || 0) + (Number(risk.transitDays) || 0);
}

export function plannedMatsDate(runOverrides) {
  const ov = runOverrides && (runOverrides[0] || runOverrides["0"]);
  const d = ov?.orderDate || ov?.buyDate;
  if (!d) return null;
  const ts = new Date(d + "T00:00:00").getTime();
  return isNaN(ts) ? null : ts;
}

export function supplyAttention({
  leadRisks = [], supMap = {}, orderedVendors, tasks = [],
  prodStart = null, matsPlan = null, from = Date.now(), horizonDays = 7,
} = {}) {
  const open = [], dueNow = [], infeasible = [];
  if (prodStart == null) return { plan: matsPlan, open, dueNow, infeasible };

  for (const r of leadRisks) {
    const s = supMap[r.supplierId];
    if (s?.inactive) continue;
    if (isOrdered(r, orderedVendors)) continue;
    const ot = tasks.find((t) => t.id === r.orderTaskId);
    if (ot && ["done", "in_progress"].includes(ot.s || "todo")) continue;

    const leadDays = riskLeadDays(r, s);
    const latestOrderBy = prodStart - leadDays * DAY;
    const shortDays = matsPlan != null ? Math.round((matsPlan - latestOrderBy) / DAY) : null;
    const row = { ...r, supplier: s?.name || r.supplier, leadDays, latestOrderBy, shortDays, ot };
    open.push(row);

    if (matsPlan != null) {
      if (shortDays > 0) infeasible.push(row);
      else if (matsPlan - from <= horizonDays * DAY) dueNow.push(row);
    } else if (latestOrderBy - from <= horizonDays * DAY) {
      dueNow.push(row);
    }
  }

  infeasible.sort((a, b) => b.shortDays - a.shortDays);
  dueNow.sort((a, b) => a.latestOrderBy - b.latestOrderBy);
  return { plan: matsPlan, open, dueNow, infeasible };
}

export const supplyRiskCount = (a) => (a?.dueNow?.length || 0) + (a?.infeasible?.length || 0);

export function nameList(rows, max = 2) {
  const names = rows.map((r) => r.supplier);
  if (names.length <= max + 1) return names.length < 2 ? (names[0] || "") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  return names.slice(0, max).join(", ") + " and " + (names.length - max) + " others";
}
