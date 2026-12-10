import { loadBom, productionSkus, linesOf, readSalesMix, SALES_MIX_KEY } from "./bom.js";
import { buildPriceIndex, packagingLines, copackerPackaging, readCopacker, blendedCogsPerCan, COPACKER_SETTING } from "./runCost.js";
import { readPackaging } from "./packaging.js";

export const COGS_KEY = "prod_cogs_per_can";
export const COGS_STATUS = "prod_cogs_status";
export const MODEL_STAMP = "model_inputs_changed_at";

const FS_KEYS = ["production_mix", SALES_MIX_KEY, COPACKER_SETTING, COGS_KEY];

const parse = (txt) => { try { const v = typeof txt === "string" ? JSON.parse(txt) : txt; return v && typeof v === "object" ? v : null; } catch { return null; } };

export function prodCogsFrom({ skus = [], bom = [], prices = [], tiers = [], suppliers = [], settings = {} }) {
  const prod = productionSkus(skus);
  const mix = parse(settings.production_mix) || {};
  if (!prod.length || !Object.values(mix).some((c) => Number(c) > 0)) return null;
  const copackerId = readCopacker(settings[COPACKER_SETTING]);
  const packaging = packagingLines(readPackaging(suppliers), copackerPackaging(prices, copackerId));
  const salesMix = readSalesMix(settings[SALES_MIX_KEY], linesOf(prod));
  const b = blendedCogsPerCan({ skus: prod, bom, priceIndex: buildPriceIndex(prices), tiers, packaging, runMix: mix, salesMix, copackerId });
  if (!b || !(b.perCan > 0) || !isFinite(b.perCan)) return null;
  return { perCan: +b.perCan.toFixed(5), byLine: Object.fromEntries(Object.entries(b.byLine).map(([l, v]) => [l, +v.toFixed(5)])) };
}

export const shouldWrite = (stored, next) => next != null && next > 0 && (stored == null || Math.abs(Number(stored) - next) >= 0.000005);

export function modelStale(changedAt, savedAt) {
  const c = Date.parse(changedAt || ""), s = Date.parse(savedAt || "");
  return Number.isFinite(c) && Number.isFinite(s) && c > s;
}

export async function loadProdCogsInputs(sb) {
  const [b, p, t, fs, v] = await Promise.all([
    loadBom(sb),
    sb.from("vendor_prices").select("vendor_id,product_code,label,unit,min_qty,price_per_unit,cans_per_unit,sort_order,note"),
    sb.from("cogs_tiers").select("run_size,tolling,cleaning"),
    sb.from("finance_settings").select("key,txt,num").in("key", FS_KEYS),
    sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
  ]);
  const err = b.error || p.error || t.error || fs.error || v.error;
  if (err) throw new Error(err.message || String(err));
  const rows = {}; for (const r of fs.data || []) rows[r.key] = r;
  const settings = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.txt]));
  let suppliers = [];
  try { const raw = typeof v.data?.tasks === "string" ? JSON.parse(v.data.tasks) : v.data?.tasks; suppliers = Array.isArray(raw?.suppliers) ? raw.suppliers : []; } catch {  }
  return { skus: b.skus, bom: b.bom, prices: p.data || [], tiers: t.data || [], suppliers, settings, stored: rows[COGS_KEY]?.num ?? null };
}

export async function refreshProdCogs(sb, { by = "cogs-refresh", apply = true } = {}) {
  const inputs = await loadProdCogsInputs(sb);
  const out = prodCogsFrom(inputs);
  const before = inputs.stored != null ? Number(inputs.stored) : null;
  const after = out ? out.perCan : null;
  const changed = shouldWrite(before, after);
  if (apply && changed) {
    const stamp = new Date().toISOString();
    const { error } = await sb.from("finance_settings").upsert({ key: COGS_KEY, num: after, updated_at: stamp }, { onConflict: "key" });
    if (error) throw new Error("save: " + error.message);
  }
  if (apply) {
    try {
      await sb.from("settings").upsert({ key: COGS_STATUS, value: JSON.stringify({ at: new Date().toISOString(), by, before, after, byLine: out?.byLine || null, changed }), updated_at: new Date().toISOString() }, { onConflict: "key" });
    } catch {  }
  }
  return { before, after, byLine: out?.byLine || null, changed };
}
