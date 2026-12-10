
import { mlPerCan, linesOf, lineMixFor, blendByLine } from "./bom.js";

const LB = 453.592;

const PACKAGING_META = [
  { code: "CAN-12", item: "12 oz sleek can (printed)", per: 1, which: "can", perArtwork: true },
  { code: "END-12", item: "Can end / lid", per: 1, which: "end" },
];
export const artworkCode = (code, skuId) => `${code}|${skuId}`;

export const tierPrice = (tiers, qty) => { let p = tiers.length ? tiers[0].price : 0; for (const t of tiers) if (qty >= t.min) p = t.price; return p; };

export function orderQtyFor(net, moq, step, roundUpAt = null) {
  const m = Number(moq) || 0, s = Number(step) || m;
  if (!(net > 0)) return 0;
  if (!(s > 0)) return net;
  const raw = net / s, whole = Math.floor(raw + 1e-9);
  const n = roundUpAt != null && Number(roundUpAt) > 0 ? (raw - whole >= Number(roundUpAt) - 1e-9 ? whole + 1 : whole) : Math.ceil(raw - 1e-9);
  return Math.max(m, Math.round(n * s * 1000) / 1000);
}

export function breakBuy(tiers, orderU, net, fwdU, moq, step) {
  if (!(net > 0) || !(fwdU > 0) || !tiers || tiers.length < 2) return null;
  const now = tierPrice(tiers, orderU || moq), reach = net + fwdU;
  let best = null;
  for (const t of tiers) if (t.min > orderU && t.min <= reach + 1e-9 && t.price < now) best = t;
  if (!best) return null;
  const q = Math.max(orderU, orderQtyFor(best.min, moq, step));
  return { orderU: q, min: best.min, price: tierPrice(tiers, q), was: now, wasU: orderU };
}

export function perArtwork({ tiers, price, moq, step, roundUpAt }, needBySku, availBySku = {}, fwdBySku = {}) {
  const t = tiers && tiers.length ? tiers : [{ min: 0, price: Number(price) || 0 }];
  const perSku = {};
  let neededU = 0, oh = 0, net = 0, orderU = 0, line = 0, filled = 0, consumed = 0, carriedVal = 0;
  for (const [id, n0] of Object.entries(needBySku || {})) {
    const n = Number(n0) || 0;
    if (n <= 0) continue;
    const o = Number(availBySku[id]) || 0, nt = Math.max(0, n - o);
    const q0 = orderQtyFor(nt, moq, step, roundUpAt), bb = breakBuy(t, q0, nt, Number(fwdBySku[id]) || 0, moq, step);
    const q = bb ? bb.orderU : q0, pr = tierPrice(t, q || moq);
    const f = Math.min(n, o + q), left = Math.max(0, o + q - n);
    perSku[id] = { neededU: n, oh: o, net: nt, orderU: q, price: pr, line: q * pr, filled: f, left, layers: step > 0 ? q / step : null, breakBuy: bb };
    neededU += n; oh += o; net += nt; orderU += q; line += q * pr; filled += f; consumed += f * pr; carriedVal += Math.max(0, q - nt) * pr;
  }
  return { perSku, neededU, oh, net, orderU, line, filled, consumed, carriedVal, price: orderU ? line / orderU : (filled ? consumed / filled : tierPrice(t, moq)) };
}

export function buildPriceIndex(prices) {
  const m = {};
  (prices || []).forEach((p) => {
    const k = p.vendor_id + "|" + p.product_code;
    (m[k] = m[k] || []).push({ min: Number(p.min_qty) || 0, price: Number(p.price_per_unit) || 0 });
  });
  Object.values(m).forEach((a) => a.sort((x, y) => x.min - y.min));
  return m;
}

export function lowestCost({ priceIndex = {}, tiers = [], packaging = [] }) {
  const lo = (xs) => { const v = xs.map(Number).filter((p) => p > 0); return v.length ? Math.min(...v) : null; };
  const pi = {};
  for (const [k, a] of Object.entries(priceIndex)) { const p = lo((a || []).map((t) => t.price)); pi[k] = p == null ? a : [{ min: 0, price: p }]; }
  const toll = lo(tiers.map((t) => t.tolling));
  const tr = toll == null ? tiers : tiers.map((t) => ({ ...t, tolling: toll }));
  const pk = packaging.map((p) => { const m = lo([p.price, ...((p.tiers || []).map((t) => t.price))]); return m == null ? p : { ...p, price: m, tiers: p.tiers ? [{ min: 0, price: m }] : p.tiers }; });
  return { priceIndex: pi, tiers: tr, packaging: pk };
}

export function packagingLines(pkgPrice, copackerPkg = []) {
  return [
    ...PACKAGING_META.map((p) => ({ code: p.code, item: p.item, per: p.per, perArtwork: !!p.perArtwork, price: pkgPrice[p.which].price, moq: pkgPrice[p.which].moq, step: pkgPrice[p.which].step || 0, roundUpAt: pkgPrice[p.which].roundUpAt ?? null, tiers: pkgPrice[p.which].tiers || null })),
    ...(copackerPkg || []),
  ];
}

export const COPACKER_SETTING = "copacker_vendor_id";
export const COPACK_FALLBACK = "copacker";
export const readCopacker = (txt) => (typeof txt === "string" && txt.trim() ? txt.trim() : null);
export const copackKey = (copackerId) => copackerId || COPACK_FALLBACK;

export function copackerPackaging(prices, copackerId) {
  if (!copackerId) return [];
  const rows = (prices || []).filter((p) => p.vendor_id === copackerId && Number(p.cans_per_unit) > 0)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || String(a.product_code).localeCompare(String(b.product_code)));
  const byCode = {};
  for (const r of rows) (byCode[r.product_code] = byCode[r.product_code] || []).push(r);
  return Object.entries(byCode).map(([code, rs]) => {
    const tiers = rs.map((r) => ({ min: Number(r.min_qty) || 0, price: Number(r.price_per_unit) || 0 })).sort((a, b) => a.min - b.min);
    const cpu = Number(rs[0].cans_per_unit);
    return { code, item: rs[0].label || code, per: 1 / cpu, cansPerUnit: cpu, unit: rs[0].unit || "ea", price: tiers[0].price, tiers, moq: 0, step: 1, roundUpAt: null, vendor: copackerId, byCopacker: true };
  });
}

export function copackerPackagingFor(pkg, cans) {
  const lines = (pkg || []).filter((p) => p.byCopacker).map((p) => {
    const orderU = orderQtyFor((Number(cans) || 0) * p.per, 0, 1), price = tierPrice(p.tiers || [{ min: 0, price: p.price }], orderU);
    return { code: p.code, item: p.item, unit: p.unit, cansPerUnit: p.cansPerUnit, orderU, price, line: orderU * price };
  });
  const total = lines.reduce((a, l) => a + l.line, 0);
  return { lines, total, perCan: cans > 0 ? total / cans : 0 };
}

export const CANS_PER_GALLON = 128 / 12;
export const DEFAULT_CIP_PER_BATCH = 250;
export function copackFor({ tiers, perSkuCans, filledCans = null, cipPerBatch = DEFAULT_CIP_PER_BATCH }) {
  const sorted = [...(tiers || [])]
    .map((t) => ({ run_size: Number(t.run_size) || 0, tolling: Number(t.tolling) || 0 }))
    .filter((t) => t.run_size >= 0).sort((a, b) => a.run_size - b.run_size);
  const rateFor = (cans) => { const row = sorted.filter((t) => t.run_size <= cans).pop() || sorted[0]; return row ? row.tolling : 0.40; };
  const runCans = Object.values(perSkuCans || {}).reduce((a, n) => a + Math.max(0, Number(n) || 0), 0);
  const rate = rateFor(runCans);
  const perSku = {};
  let tolling = 0, cans = 0, batches = 0;
  for (const [id, n] of Object.entries(perSkuCans || {})) {
    const c = Number(n) || 0;
    if (c <= 0) continue;
    const f = filledCans && filledCans[id] != null ? Math.min(c, Number(filledCans[id]) || 0) : c;
    perSku[id] = { cans: f, batchCans: c, rate, gallons: c / CANS_PER_GALLON };
    tolling += f * rate; cans += f; batches += 1;
  }
  const cip = batches * (Number(cipPerBatch) || 0);
  return { tolling, cip, batches, cans, perSku, blendedRate: cans ? tolling / cans : 0, cipPerCan: cans ? cip / cans : 0, perCan: cans ? (tolling + cip) / cans : 0 };
}

export function runSizes(tiers) {
  return [...new Set((tiers || []).map((t) => Number(t.run_size) || 0).filter((n) => n > 0))].sort((a, b) => a - b);
}

export function cipPerBatchFor(priceIndex, copackerId) {
  const t = (priceIndex || {})[`${copackKey(copackerId)}|CIP-BATCH`];
  return t && t.length ? tierPrice(t, 1) : DEFAULT_CIP_PER_BATCH;
}

export function computeRunCost({ skus, bom, priceIndex, tiers, packaging, availInv = {}, runMix, copackerId = null, forwardCans = 0 }) {
  const coV = copackKey(copackerId);
  const activeSkus = (skus || []).filter((s) => (Number(runMix[s.id]) || 0) > 0);
  if (!activeSkus.length) return null;
  const runTotal = activeSkus.reduce((a, s) => a + (Number(runMix[s.id]) || 0), 0);
  const fwd = runTotal > 0 && forwardCans > 0 ? forwardCans / runTotal : 0;
  const agg = {};
  activeSkus.forEach((s) => {
    const mlPer = mlPerCan(s);
    const c = Number(runMix[s.id]) || 0;
    (bom || []).filter((r) => r.sku_id === s.id).forEach((r) => {
      const key = r.vendor_id + "|" + r.cost_code;
      if (!agg[key]) agg[key] = { ingredient: r.ingredient, cost_code: r.cost_code, vendor_code: r.vendor_product_code || r.cost_code, v: r.vendor_id, unit: r.purchase_unit, ug: Number(r.unit_grams) || LB, moq: Number(r.moq_qty) || 1, step: Number(r.order_step) || 0, tiers: priceIndex[key] || [{ min: 0, price: 0 }], grams: 0, skus: new Set() };
      agg[key].grams += (Number(r.grams_per_100g) || 0) * mlPer * c;
      agg[key].skus.add(s.id);
    });
  });
  const leftoverInv = {};
  const items = Object.values(agg).map((a) => {
    const neededU = a.grams / a.ug;
    const oh = Number(availInv[a.cost_code] || 0);
    const net = Math.max(0, neededU - oh);
    const q0 = orderQtyFor(net, a.moq, a.step), bb = breakBuy(a.tiers, q0, net, neededU * fwd, a.moq, a.step);
    const orderU = bb ? bb.orderU : q0;
    const price = tierPrice(a.tiers, orderU || a.moq);
    leftoverInv[a.cost_code] = Math.max(0, oh + orderU - neededU);
    return { ...a, neededU, oh, net, orderU, price, breakBuy: bb, line: orderU * price, carries: orderU > 0 ? orderU - net : 0, shared: a.skus.size > 1 };
  });
  const artwork = {};
  for (const p of (packaging || []).filter((x) => x.perArtwork)) {
    const need = Object.fromEntries(activeSkus.map((s) => [s.id, p.per * (Number(runMix[s.id]) || 0)]));
    const avail = Object.fromEntries(activeSkus.map((s) => [s.id, Number(availInv[artworkCode(p.code, s.id)]) || 0]));
    const ahead = Object.fromEntries(activeSkus.map((s) => [s.id, need[s.id] * fwd]));
    artwork[p.code] = perArtwork(p, need, avail, ahead);
  }
  const canArt = Object.values(artwork)[0] || null;
  const filledBySku = canArt ? Object.fromEntries(activeSkus.map((s) => [s.id, canArt.perSku[s.id] ? canArt.perSku[s.id].filled : Number(runMix[s.id]) || 0])) : null;
  const filledTotal = filledBySku ? Object.values(filledBySku).reduce((a, c) => a + c, 0) : runTotal;
  const pkg = (packaging || []).map((p) => {
    const tiers = p.tiers && p.tiers.length ? p.tiers : [{ min: 0, price: p.price }];
    if (p.byCopacker) {
      const needed = p.per * filledTotal, orderU = orderQtyFor(needed, 0, 1), price = tierPrice(tiers, orderU);
      return { cost_code: p.code, ingredient: p.item, v: coV, unit: p.unit || "ea", moq: 0, neededU: needed, oh: 0, net: needed, orderU, price, line: orderU * price,
        carries: 0, noMoq: true, tiers, packaging: true, cansPerUnit: p.cansPerUnit, consumedVal: orderU * price, carriedVal: 0 };
    }
    if (p.perArtwork) {
      const a = artwork[p.code];
      for (const [id, x] of Object.entries(a.perSku)) { leftoverInv[artworkCode(p.code, id)] = x.left; x.inv_code = artworkCode(p.code, id); }
      return { cost_code: p.code, ingredient: p.item, v: "packaging", unit: "ea", moq: p.moq, neededU: a.filled, oh: a.oh, net: a.net, orderU: a.orderU, price: a.price, line: a.line,
        carries: a.orderU > 0 ? Math.max(0, a.orderU - a.net) : 0, tiers, perSku: a.perSku, consumedVal: a.consumed, carriedVal: a.carriedVal,
        breakBuy: Object.values(a.perSku).find((x) => x.breakBuy)?.breakBuy || null };
    }
    const needed = p.per * filledTotal, oh = Number(availInv[p.code] || 0), net = Math.max(0, needed - oh);
    const q0 = orderQtyFor(net, p.moq, p.step, p.roundUpAt), bb = breakBuy(tiers, q0, net, needed * fwd, p.moq, p.step);
    const orderU = bb ? bb.orderU : q0;
    const price = tierPrice(tiers, orderU || p.moq);
    leftoverInv[p.code] = Math.max(0, oh + orderU - needed);
    return { cost_code: p.code, ingredient: p.item, v: "packaging", unit: "ea", moq: p.moq, neededU: needed, oh, net, orderU, price, line: orderU * price, carries: orderU > 0 ? orderU - net : 0, tiers, breakBuy: bb };
  });
  const co = copackFor({ tiers, perSkuCans: Object.fromEntries(activeSkus.map((s) => [s.id, Number(runMix[s.id]) || 0])), filledCans: filledBySku, cipPerBatch: cipPerBatchFor(priceIndex, copackerId) });
  const copack = [
    { cost_code: "CO-PACK", ingredient: "Canning & fill (tolling, per can)", v: coV, unit: "can", neededU: co.cans, oh: 0, net: co.cans, orderU: co.cans, price: co.blendedRate, line: co.tolling, carries: 0, noMoq: true, tiers: [], perSku: co.perSku },
    { cost_code: "CLEAN", ingredient: "Batch fee — setup / production time (one per SKU)", v: coV, unit: "batch", neededU: co.batches, oh: 0, net: co.batches, orderU: co.batches, price: co.batches ? co.cip / co.batches : 0, line: co.cip, carries: 0, noMoq: true, tiers: [] },
  ];
  const groups = {};
  [...items, ...pkg, ...copack].forEach((r) => { (groups[r.v] = groups[r.v] || []).push(r); });
  const ingTotal = items.reduce((a, r) => a + r.line, 0);
  const pkgTotal = pkg.reduce((a, r) => a + r.line, 0);
  const coTotal = copack.reduce((a, r) => a + r.line, 0);
  const cash = ingTotal + pkgTotal + coTotal;
  const consumed = [...items, ...pkg].reduce((a, r) => a + (r.consumedVal ?? r.neededU * (r.price || 0)), 0) + coTotal;
  const leftoverVal = [...items, ...pkg].reduce((a, r) => a + (r.carriedVal ?? (r.carries || 0) * (r.price || 0)), 0);
  return { groups, ingTotal, pkgTotal, coTotal, copack: co, cash, consumed, leftoverVal, activeSkus, leftoverInv, runTotal: filledTotal, batchTotal: runTotal, filledBySku };
}

export function blendedCogsPerCan({ skus, bom, priceIndex, tiers, packaging, runMix, salesMix, copackerId = null }) {
  const byLine = {};
  for (const line of linesOf(skus)) {
    const mix = lineMixFor(runMix, line, skus);
    const rc = Object.keys(mix).length ? computeRunCost({ skus, bom, priceIndex, tiers, packaging, availInv: {}, runMix: mix, copackerId }) : null;
    if (rc && rc.runTotal > 0) byLine[line] = rc.consumed / rc.runTotal;
  }
  const perCan = blendByLine(byLine, salesMix);
  return perCan == null ? null : { perCan, byLine };
}
