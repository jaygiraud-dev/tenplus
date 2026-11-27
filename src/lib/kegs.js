
import { mlPerCan, skuLine, lineMixFor, byFlavor, productionSkus } from "./bom.js";
import { buildPriceIndex, orderQtyFor, tierPrice } from "./runCost.js";
import { priceUnconfirmed } from "./vendorOutreach.js";

export const OZ_ML = 29.5735;
export const CAN_OZ = 12;
export const CAN_KAVALACTONES_MG = 200;
export const KEG_PACK = "keg";
export const KEG_CHANNEL_KEY = "kava_bar_keg";

export const DEFAULT_KEG = {
  id: "keg-20l-disposable", label: "20 L disposable keg", line: "HYDRATION", keg_type: "disposable",
  volume_l: 20, serving_oz: 12, loss_pct: 0, trips: 1,
  vendor_id: null, keg_code: "KEG-DISP-20L", fill_code: "KEG-FILL", active: true, sort_order: 0,
};

const num = (v, d) => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? d : n; };

export function normKeg(row) {
  const r = { ...DEFAULT_KEG, ...(row || {}) };
  return {
    ...r,
    volume_l: Math.max(0, num(r.volume_l, DEFAULT_KEG.volume_l)),
    serving_oz: Math.max(0, num(r.serving_oz, DEFAULT_KEG.serving_oz)),
    loss_pct: Math.min(99, Math.max(0, num(r.loss_pct, 0))),
    trips: Math.max(1, Math.round(num(r.trips, 1))),
    keg_type: r.keg_type === "returnable" ? "returnable" : "disposable",
    line: r.line || "HYDRATION",
  };
}

export function kegFormats(rows) {
  const list = (rows || []).map(normKeg).filter((k) => k.active !== false)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.id).localeCompare(String(b.id)));
  return list.length ? list : [normKeg(DEFAULT_KEG)];
}

export const isKegChannel = (c) => String(c?.pack || "") === KEG_PACK;

const PACKAGING_CODE = /^(CAN|END)-|PAKLINE|TRAY-|PALLET|HANDLE|CARTON/i;
export const isLiquidRow = (r) => !PACKAGING_CODE.test(String(r?.cost_code || "")) && !["cansupply", "packaging"].includes(String(r?.vendor_id || ""));

export function servingsPerKeg(keg) {
  const k = normKeg(keg);
  const ml = k.volume_l * 1000 * (1 - k.loss_pct / 100), per = k.serving_oz * OZ_ML;
  return per > 0 ? Math.floor(ml / per + 1e-9) : 0;
}

export const kavaPerServing = (servingOz, mgPerCan = CAN_KAVALACTONES_MG, canOz = CAN_OZ) =>
  canOz > 0 ? (Number(mgPerCan) || 0) * (Number(servingOz) || 0) / canOz : 0;

export function liquidCostPerLitre({ sku, bom, priceIndex = {}, runCans = 0 }) {
  const basis = Number(sku?.label_basis_g) || 100, canMl = Number(sku?.can_ml) || 355;
  const rows = (bom || []).filter((r) => r.sku_id === sku?.id && isLiquidRow(r));
  const lines = [], unpriced = [];
  let perLitre = 0;
  for (const r of rows) {
    const g100 = Number(r.grams_per_100g) || 0, gPerL = (g100 * 1000) / basis, ug = Number(r.unit_grams) || 0;
    const tiers = priceIndex[`${r.vendor_id}|${r.cost_code}`];
    let perL = null;
    if (tiers && tiers.length && ug > 0) {
      const gPerCan = g100 * mlPerCan(sku);
      const orderU = orderQtyFor((Number(runCans) || 0) * gPerCan / ug, Number(r.moq_qty) || 0, Number(r.order_step) || 0);
      const price = tierPrice(tiers, orderU || Number(r.moq_qty) || 0);
      if (price > 0) perL = (gPerL / ug) * price;
    } else if (Number(r.cost_per_100g) > 0) {
      perL = (Number(r.cost_per_100g) * 1000) / basis;
    }
    if (perL == null) { if (g100 > 0) unpriced.push(r.cost_code); continue; }
    perLitre += perL;
    lines.push({ ingredient: r.ingredient, cost_code: r.cost_code, vendor_id: r.vendor_id, gPerL, perL });
  }
  lines.sort((a, b) => b.perL - a.perL);
  return { perLitre, lines, unpriced, perCan: perLitre * canMl / 1000 };
}

export function kegItemPrice(prices, vendorId, code) {
  const rows = (prices || []).filter((p) => p.vendor_id === vendorId && p.product_code === code)
    .sort((a, b) => (Number(a.min_qty) || 0) - (Number(b.min_qty) || 0));
  if (!rows.length) return { price: null, known: false, estimate: false, onFile: false, code, label: null };
  const price = Number(rows[0].price_per_unit) || 0;
  return { price: price > 0 ? price : null, known: price > 0, estimate: price > 0 && priceUnconfirmed(rows[0].note), onFile: true, code, label: rows[0].label || null };
}

export function kegCost({ keg, liquidPerL, kegPrice = null, fillPrice = null }) {
  const k = normKeg(keg);
  const servings = servingsPerKeg(k);
  const liquid = (Number(liquidPerL) || 0) * k.volume_l;
  const kegKnown = Number(kegPrice) > 0, fillKnown = Number(fillPrice) > 0;
  const kegPerFill = kegKnown ? Number(kegPrice) / k.trips : null;
  const fill = fillKnown ? Number(fillPrice) : null;
  const missing = [...(kegKnown ? [] : ["keg"]), ...(fillKnown ? [] : ["fill"])];
  const knownPerKeg = liquid + (kegPerFill || 0) + (fill || 0);
  const complete = missing.length === 0;
  const perKeg = complete ? knownPerKeg : null;
  return {
    volume_l: k.volume_l, servings, liquid, kegPerFill, fill, missing, complete,
    perKeg, knownPerKeg,
    perServing: complete && servings > 0 ? perKeg / servings : null,
    knownPerServing: servings > 0 ? knownPerKeg / servings : null,
    liquidPerServing: servings > 0 ? liquid / servings : null,
    kavaMg: kavaPerServing(k.serving_oz),
  };
}

export function kegCostsFor({ keg, skus, bom, prices, copackerId = null, runMix = {} }) {
  const k = normKeg(keg);
  const vendor = k.vendor_id || copackerId;
  const pi = buildPriceIndex(prices);
  const kegP = kegItemPrice(prices, vendor, k.keg_code), fillP = kegItemPrice(prices, vendor, k.fill_code);
  const mine = productionSkus(skus).filter((s) => skuLine(s) === k.line).sort(byFlavor);
  const cans = lineMixFor(runMix, k.line, skus);
  const rows = mine.map((sku) => {
    const liq = liquidCostPerLitre({ sku, bom, priceIndex: pi, runCans: Number(cans[sku.id]) || 0 });
    return { sku, liquidPerL: liq.perLitre, liquidLines: liq.lines, unpriced: liq.unpriced, liquidPerCan: liq.perCan, ...kegCost({ keg: k, liquidPerL: liq.perLitre, kegPrice: kegP.price, fillPrice: fillP.price }) };
  });
  return { keg: k, vendor, kegPrice: kegP, fillPrice: fillP, rows };
}

export function dearestKeg(rows) {
  return [...(rows || [])].sort((a, b) => (b.knownPerServing || 0) - (a.knownPerServing || 0))[0] || null;
}

export function kegChannelEcon({ channel, cost, servingOz = CAN_OZ, canShelfPrice = null }) {
  const price = Number(channel?.wholesale_per_serving) > 0 ? Number(channel.wholesale_per_serving) : null;
  const setPour = Number(channel?.pour_price) > 0 ? Number(channel.pour_price) : null;
  const pour = setPour ?? (Number(canShelfPrice) > 0 ? Math.round(Number(canShelfPrice) * (Number(servingOz) || CAN_OZ) / CAN_OZ * 100) / 100 : null);
  const servings = cost?.servings || 0;
  const perServing = cost?.perServing ?? null, known = cost?.knownPerServing ?? null;
  const gm = price != null && perServing != null ? price - perServing : null;
  return {
    price, pricePerKeg: price != null ? price * servings : null,
    pour, pourFromCan: setPour == null && pour != null,
    barMargin: price != null && pour > 0 ? (1 - price / pour) * 100 : null,
    costPerServing: perServing, knownPerServing: known, complete: !!cost?.complete,
    gmPerServing: gm, gmPct: gm != null && price > 0 ? (gm / price) * 100 : null,
    gmPerKeg: gm != null ? gm * servings : null,
    gmKnownPerServing: price != null && known != null ? price - known : null,
    servings,
  };
}

export const kegInterested = (accounts) => (accounts || []).filter((a) => a?.keg_interest && a.stage !== "passed");
