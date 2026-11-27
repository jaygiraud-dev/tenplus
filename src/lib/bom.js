
import { VENDOR_NAME } from "./vendorLeads.js";

export const BOM_SELECT = "id,sku_id,cost_code,ingredient,supplier,vendor_id,vendor_product_code,purchase_unit,unit_grams,moq_qty,order_step,grams_per_100g,cost_per_100g,step,note,sort_order";

export const mlPerCan = (sku) => (Number(sku?.can_ml) || 355) / (Number(sku?.label_basis_g) || 100);

export const vendorName = (id) =>
  VENDOR_NAME[id] || String(id || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export const isRndSku = (s) => String(s?.stage || "production") === "rnd";
export const isProductionSku = (s) => s?.active !== false && !isRndSku(s);
export const productionSkus = (skus) => (skus || []).filter(isProductionSku);

export const LINES = ["HYDRATION", "INSPIRE", "UPBEAT"];
export const LINE_COLOR = { HYDRATION: "#2F8F4E", INSPIRE: "#055787", UPBEAT: "#E2F74B" };
const FLAVOR_ORDER = ["pear", "lime"];
export const flavorLabel = (s) => flavorKey(s).replace(/\b\w/g, (c) => c.toUpperCase());
export const byFlavor = (a, b) => { const ia = FLAVOR_ORDER.indexOf(flavorKey(a)), ib = FLAVOR_ORDER.indexOf(flavorKey(b)); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || flavorKey(a).localeCompare(flavorKey(b)); };
const LINE_RE = /\b(HYDRATION|INSPIRE|UPBEAT)\b/;
export const skuLine = (s) => (String(s?.name || "").match(LINE_RE) || [])[1] || null;
export const flavorKey = (s) => String(s?.name || "").replace(LINE_RE, "").replace(/[—–-]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
export const linesOf = (skus) => LINES.filter((l) => (skus || []).some((s) => skuLine(s) === l));

export function lineMixFor(mix, line, skus) {
  const byId = Object.fromEntries((skus || []).map((s) => [s.id, s]));
  const mine = (skus || []).filter((s) => skuLine(s) === line);
  const named = Object.entries(mix || {}).filter(([id, c]) => byId[id] && skuLine(byId[id]) === line && Number(c) > 0);
  if (named.length) return Object.fromEntries(named.map(([id, c]) => [id, Number(c)]));
  const byFlavor = {};
  for (const [id, c] of Object.entries(mix || {})) { const s = byId[id]; if (s && Number(c) > 0) byFlavor[flavorKey(s)] = (byFlavor[flavorKey(s)] || 0) + Number(c); }
  const out = {};
  for (const s of mine) { const c = byFlavor[flavorKey(s)]; if (c > 0) out[s.id] = c; }
  return out;
}

export const SALES_MIX_KEY = "sales_mix";
export function readSalesMix(txt, lines) {
  const ls = (lines || []).length ? lines : LINES;
  let raw = {};
  try { raw = txt ? (typeof txt === "string" ? JSON.parse(txt) : txt) || {} : {}; } catch { raw = {}; }
  const vals = ls.map((l) => Math.max(0, Number(raw[l]) || 0));
  const sum = vals.reduce((a, b) => a + b, 0);
  return Object.fromEntries(ls.map((l, i) => [l, sum > 0 ? vals[i] / sum : 1 / ls.length]));
}
export function blendByLine(perLine, salesMix) {
  const have = Object.entries(perLine || {}).filter(([, v]) => Number.isFinite(Number(v)));
  if (!have.length) return null;
  const w = have.map(([l]) => Number(salesMix?.[l]) || 0);
  const sum = w.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return have.reduce((a, [, v]) => a + Number(v), 0) / have.length;
  return have.reduce((a, [, v], i) => a + (w[i] / sum) * Number(v), 0);
}

export function joinBom(bomRows, skus) {
  const byId = Object.fromEntries((skus || []).map((s) => [s.id, s]));
  return (bomRows || []).filter((r) => byId[r.sku_id]).map((r) => {
    const s = byId[r.sku_id], k = mlPerCan(s);
    return {
      ...r,
      sku_name: s.name,
      grams_per_can: (Number(r.grams_per_100g) || 0) * k,
      cost_per_can: (Number(r.cost_per_100g) || 0) * k,
      vendor_name: vendorName(r.vendor_id),
    };
  }).sort((a, b) => (a.sku_id < b.sku_id ? -1 : a.sku_id > b.sku_id ? 1 : (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0)));
}

export async function loadBom(supabase) {
  const [b, s] = await Promise.all([
    supabase.from("bom_items").select(BOM_SELECT),
    supabase.from("skus").select("*"),
  ]);
  const error = b.error || s.error || null;
  return { bom: joinBom(b.data || [], s.data || []), skus: s.data || [], error };
}

export function flavorRatioFor({ skus, runMix, salesMix }) {
  const lines = linesOf(skus);
  if (!lines.length) return {};
  const shares = readSalesMix(salesMix, lines);
  const out = {};
  for (const l of lines) {
    const mine = (skus || []).filter((s) => skuLine(s) === l);
    const m = lineMixFor(runMix, l, skus);
    const tot = Object.values(m).reduce((a, c) => a + (Number(c) || 0), 0);
    for (const s of mine) out[s.id] = shares[l] * (tot > 0 ? (Number(m[s.id]) || 0) / tot : 1 / mine.length);
  }
  return out;
}

export function ratioForLine(ratio, line, skus) {
  if (!line) return ratio || {};
  const ids = new Set((skus || []).filter((s) => skuLine(s) === line).map((s) => s.id));
  const picked = Object.entries(ratio || {}).filter(([id, v]) => ids.has(id) && Number(v) > 0);
  const tot = picked.reduce((a, [, v]) => a + Number(v), 0);
  if (!(tot > 0)) return ratio || {};
  return Object.fromEntries(picked.map(([id, v]) => [id, Number(v) / tot]));
}
