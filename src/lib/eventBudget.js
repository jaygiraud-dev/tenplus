
export const STATUS_BUDGET = {
  consideration: "off",
  planned: "off",
  cancelled: "off",
  scheduled: "forecast",
  confirmed: "forecast",
  completed: "actual",
};

export function eventBudgetMode(ev = {}) {
  const st = String(ev.status || "").trim().toLowerCase();
  if (!st) return "off";
  if (STATUS_BUDGET[st]) return STATUS_BUDGET[st];
  const m = ev.budget_mode || (ev.budget_forecast ? "forecast" : "off");
  return m === "forecast" || m === "actual" ? m : "off";
}

export function eventCash(ev = {}) {
  return (Number(ev.cost_travel) || 0) + (Number(ev.cost_other) || 0) + (Number(ev.cost_materials) || 0) + (Number(ev.cost_shipping) || 0);
}

export function eventTotalCost(ev = {}) {
  return eventCash(ev) + (Number(ev.cost_product) || 0);
}

export function eventSpendSplit(events = []) {
  const out = { spent: 0, forecast: 0, considering: 0, consideringCount: 0, cancelled: 0 };
  for (const e of events || []) {
    const st = String(e.status || "consideration").toLowerCase();
    const cost = eventTotalCost(e);
    if (st === "cancelled") { out.cancelled += cost; continue; }
    const mode = eventBudgetMode(e);
    if (mode === "actual") out.spent += cost;
    else if (mode === "forecast") out.forecast += cost;
    else { out.considering += cost; out.consideringCount += 1; }
  }
  for (const k of ["spent", "forecast", "considering", "cancelled"]) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}
