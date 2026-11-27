import { useEffect, useState } from "react";
import { CONFIRMED_KEY, productionDateState } from "./productionDate.js";
import { VENDOR_NAME } from "./vendorLeads.js";

const COPACKER_KEY = "copacker_vendor_id";
export const PRODUCTION_KEYS = ["production_target_date", CONFIRMED_KEY, COPACKER_KEY];

export async function loadProductionDate(supabase) {
  const { data, error } = await supabase.from("finance_settings").select("key,txt").in("key", PRODUCTION_KEYS);
  if (error) throw error;
  const S = Object.fromEntries((data || []).map((r) => [r.key, r.txt]));
  const id = String(S[COPACKER_KEY] || "").trim();
  return { ...productionDateState(S, id ? VENDOR_NAME[id] || id : null), copackerId: id || null };
}

export async function setProductionConfirmed(supabase, yes, date = null) {
  const stamp = new Date().toISOString();
  if (date) {
    const w = await supabase.from("finance_settings").upsert({ key: "production_target_date", txt: date, updated_at: stamp }, { onConflict: "key" });
    if (w.error) return w;
  }
  return supabase.from("finance_settings").upsert({ key: CONFIRMED_KEY, txt: yes ? "yes" : "no", updated_at: stamp }, { onConflict: "key" });
}

export function useProductionDate(supabase) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    const load = () => loadProductionDate(supabase).then((x) => { if (alive) setSt(x); }, () => {  });
    load();
    let ch = supabase.channel("production_date_" + Math.random().toString(36).slice(2, 8));
    for (const k of PRODUCTION_KEYS) ch = ch.on("postgres_changes", { event: "*", schema: "public", table: "finance_settings", filter: "key=eq." + k }, load);
    ch = ch.subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [supabase]);
  return st;
}
