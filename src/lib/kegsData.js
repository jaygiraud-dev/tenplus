
import { loadBom } from "./bom.js";
import { COPACKER_SETTING, readCopacker } from "./runCost.js";
import { readPackPrices } from "./pricing.js";
import { kegFormats, kegCostsFor, kegInterested, dearestKeg } from "./kegs.js";

const missingTable = (err) => !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache/i.test(err.message || ""));

export async function loadKegCosting(supabase) {
  const [b, kf, vp, fs, acc] = await Promise.all([
    loadBom(supabase),
    supabase.from("keg_formats").select("*").order("sort_order"),
    supabase.from("vendor_prices").select("vendor_id,product_code,label,unit,min_qty,price_per_unit,note"),
    supabase.from("finance_settings").select("key,num,txt").in("key", ["production_mix", COPACKER_SETTING, "price_single", "msrp_per_can"]),
    supabase.from("crm_accounts").select("id,name,city,state,stage,keg_interest").eq("keg_interest", true),
  ]);
  const get = (k) => (fs.data || []).find((r) => r.key === k);
  let runMix = {};
  try { runMix = JSON.parse(get("production_mix")?.txt || "{}") || {}; } catch { runMix = {}; }
  const copackerId = readCopacker(get(COPACKER_SETTING)?.txt);
  const perCan = get("msrp_per_can")?.num != null ? Number(get("msrp_per_can").num) : 7.49;
  const canShelfPrice = readPackPrices((k) => get(k)?.num, perCan).single;
  const formats = kegFormats(kf.error ? [] : kf.data);
  const costs = formats.map((keg) => kegCostsFor({ keg, skus: b.skus, bom: b.bom, prices: vp.data || [], copackerId, runMix }));
  return {
    formats, costs, format: formats[0], cost: costs[0], dearest: dearestKeg(costs[0]?.rows),
    canShelfPrice, copackerId, interested: kegInterested(acc.data || []),
    notSetUp: missingTable(kf.error), error: b.error || (kf.error && !missingTable(kf.error) ? kf.error : null) || vp.error || null,
  };
}

export async function saveKegFormat(supabase, id, patch) {
  const { error } = await supabase.from("keg_formats").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  return { error };
}
