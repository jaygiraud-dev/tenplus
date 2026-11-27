
import { syncPlan } from "./cashOnHand.js";

const stamp = () => new Date().toISOString();

export async function syncCash(supabase, readings, { existingAnchors = [], cashPositionId = 1 } = {}) {
  const plan = syncPlan(readings);
  const keep = new Set(plan.anchors.map((a) => a.model_month));
  const stale = (existingAnchors || [])
    .filter((a) => a.balance != null && !keep.has(a.model_month))
    .map((a) => ({ model_month: a.model_month, balance: null, updated_at: stamp() }));

  const results = await Promise.all([
    supabase.from("cash_anchors").upsert(
      [...plan.anchors.map((a) => ({ ...a, updated_at: stamp() })), ...stale], { onConflict: "model_month" }),
    supabase.from("cash_position").upsert(
      { id: cashPositionId, amount: plan.cashPosition.amount, as_of: plan.cashPosition.as_of, updated_at: stamp() },
      { onConflict: "id" }),
    ...plan.settings.map((s) => supabase.from("finance_settings").upsert({ ...s, updated_at: stamp() }, { onConflict: "key" })),
  ]);
  const bad = results.find((r) => r.error);
  if (bad) throw bad.error;
  return plan;
}

export async function saveBalancesFromBudget(supabase, balancesByMonth) {
  const entries = Object.entries(balancesByMonth || {}).map(([m, v]) => [Number(m), v]);
  if (!entries.length) return null;

  const { data: existing, error: readErr } = await supabase.from("cash_readings").select("*");
  if (readErr) throw readErr;
  const byMonth = new Map((existing || []).map((r) => [Number(r.model_month), r]));

  const upserts = [], deletes = [];
  for (const [month, raw] of entries) {
    if (!Number.isFinite(month) || month < 1) continue;
    const n = raw == null || raw === "" ? null : Number(raw);
    if (n == null || !Number.isFinite(n)) { if (byMonth.has(month)) deletes.push(month); continue; }
    const prev = byMonth.get(month);
    if (prev && Math.round(Number(prev.amount) * 100) === Math.round(n * 100)) continue;
    upserts.push({
      model_month: month,
      as_of: prev?.as_of || null,
      amount: n,
      funding_kind: prev?.funding_kind || null,
      funding_amount: prev?.funding_kind ? prev.funding_amount : null,
      note: prev?.note || "Entered on the Budget screen",
      updated_at: stamp(),
    });
  }
  if (!upserts.length && !deletes.length) return null;

  if (upserts.length) {
    const { error } = await supabase.from("cash_readings").upsert(upserts, { onConflict: "model_month" });
    if (error) throw error;
  }
  if (deletes.length) {
    const { error } = await supabase.from("cash_readings").delete().in("model_month", deletes);
    if (error) throw error;
  }

  const { data: after, error: err2 } = await supabase.from("cash_readings").select("*");
  if (err2) throw err2;
  const { data: anchors } = await supabase.from("cash_anchors").select("model_month,balance");
  const { data: cp } = await supabase.from("cash_position").select("id").limit(1).maybeSingle();
  return syncCash(supabase, after || [], { existingAnchors: anchors || [], cashPositionId: cp?.id || 1 });
}
