
import { PACK_CODES } from "./packaging.js";
import { priceUnconfirmed } from "./vendorOutreach.js";
import { copackKey } from "./runCost.js";

export const COPACK_SERVICE_CODES = ["TOLLING", "CIP-BATCH", "ONBOARD-SKU", "CO-PACK", "CLEAN"];
export function stockLines(po, copackerId) {
  if (!po || (copackerId && po.vendor_id === copackerId)) return [];
  return (po.lines || []).filter((l) => !COPACK_SERVICE_CODES.includes(l.code));
}

export const MAT_BUFFER_DAYS = 7;
export const PACK_VENDOR_CODE = { "CAN-12": PACK_CODES.can, "END-12": PACK_CODES.end };
const PACK_INV_CODE = Object.fromEntries(Object.entries(PACK_VENDOR_CODE).map(([inv, v]) => [v, inv]));
export const CARD_ID = { packaging: "cansupply" };

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const addDaysIso = (ds, n) => { const d = new Date(ds + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const maxIso = (a, b) => (a > b ? a : b);

export function cardProductFor(card, code) {
  const prods = card?.products || [];
  return prods.find((p) => p.code && p.code === code)
    || (code ? prods.find((p) => String(p.description || "").includes(code)) : null)
    || (prods.length === 1 ? prods[0] : null);
}

export function tierRow(prices, vendor, code, qty) {
  const rows = (prices || []).filter((p) => p.vendor_id === vendor && p.product_code === code)
    .sort((a, b) => (Number(a.min_qty) || 0) - (Number(b.min_qty) || 0));
  let hit = rows[0] || null;
  for (const r of rows) if (qty >= (Number(r.min_qty) || 0)) hit = r;
  return hit;
}

function splitByMix(total, ids, mix) {
  const w = ids.map((id) => Number(mix[id]) || 0);
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  let left = total;
  return ids.map((id, i) => {
    const q = i === ids.length - 1 ? left : Math.round((total * w[i]) / sum);
    left -= q;
    return [id, q];
  });
}

export function buildPoLines({ vendor, items, skus = [], mix = {}, prices = [], onboardSkus = 0, copackerId = null }) {
  const nameOf = (id) => (skus.find((s) => s.id === id)?.name) || id;
  const out = [];
  if (vendor === copackKey(copackerId)) {
    const co = (items || []).find((i) => i.cost_code === "CO-PACK");
    const clean = (items || []).find((i) => i.cost_code === "CLEAN");
    for (const [id, ps] of Object.entries(co?.perSku || {})) {
      out.push({ code: "TOLLING", description: `Canning & fill — ${nameOf(id)} (${Math.round(ps.gallons).toLocaleString()} gal batch)`,
        qty: ps.cans, unit: "can", unit_price: ps.rate, line_total: round2(ps.cans * ps.rate), inv_code: null });
    }
    if (clean && clean.orderU > 0) {
      out.push({ code: "CIP-BATCH", description: "Batch fee — setup / production time, one per SKU batch",
        qty: clean.orderU, unit: "batch", unit_price: clean.price, line_total: round2(clean.line), inv_code: null });
    }
    for (const p of (items || []).filter((i) => i.packaging && i.orderU > 0)) {
      out.push({ code: p.cost_code, description: p.ingredient, qty: Math.round(p.orderU), unit: p.unit,
        unit_price: p.price, line_total: round2(p.line), inv_code: null });
    }
    if (onboardSkus > 0) {
      const fee = Number(tierRow(prices, vendor, "ONBOARD-SKU", 1)?.price_per_unit) || 0;
      if (fee > 0) out.push({ code: "ONBOARD-SKU", description: "New customer onboarding — one-time, per SKU",
        qty: onboardSkus, unit: "SKU", unit_price: fee, line_total: round2(onboardSkus * fee), inv_code: null });
    }
    return out;
  }
  for (const i of (items || []).filter((x) => x.orderU > 0)) {
    if (vendor === "packaging") {
      const vcode = PACK_VENDOR_CODE[i.cost_code] || i.cost_code;
      if (i.cost_code === "CAN-12" && i.perSku) {
        for (const [id, ps] of Object.entries(i.perSku)) {
          if (!(ps.orderU > 0)) continue;
          const layers = ps.layers != null && Number.isInteger(Math.round(ps.layers * 1000) / 1000) ? ` (${Math.round(ps.layers)} layers)` : "";
          out.push({ code: vcode, description: `${i.ingredient} — ${nameOf(id)} artwork${layers}`, qty: Math.round(ps.orderU), unit: i.unit,
            unit_price: ps.price, line_total: round2(ps.orderU * ps.price), inv_code: ps.inv_code || i.cost_code });
        }
      } else if (i.cost_code === "CAN-12") {
        const ids = skus.map((s) => s.id).filter((id) => Number(mix[id]) > 0);
        for (const [id, q] of splitByMix(Math.round(i.orderU), ids, mix)) {
          if (q > 0) out.push({ code: vcode, description: `${i.ingredient} — ${nameOf(id)} artwork`, qty: q, unit: i.unit,
            unit_price: i.price, line_total: round2(q * i.price), inv_code: i.cost_code });
        }
      } else {
        out.push({ code: vcode, description: i.ingredient, qty: Math.round(i.orderU), unit: i.unit,
          unit_price: i.price, line_total: round2(i.line), inv_code: i.cost_code });
      }
      continue;
    }
    const code = i.vendor_code || i.cost_code;
    const row = tierRow(prices, vendor, i.cost_code, i.orderU || i.moq);
    const description = code !== i.cost_code ? `${i.ingredient} (formula ref ${i.cost_code})` : i.ingredient;
    out.push({ code, description, qty: round2(i.orderU), unit: i.unit, unit_price: i.price,
      line_total: round2(i.line), inv_code: i.cost_code,
      note: row && priceUnconfirmed(row.note) ? "Price to be confirmed — please confirm before shipping" : null });
  }
  return out;
}

export function poChecks({ vendor, lines, card, copackerId = null }) {
  const blockers = [];
  const subtotal = lines.reduce((a, l) => a + (Number(l.line_total) || 0), 0);
  const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
  if (card && Number(card.order_min_usd) > 0 && subtotal < Number(card.order_min_usd)) {
    blockers.push(`${card.name}'s order minimum is ${money(card.order_min_usd)} — this PO is ${money(subtotal)}.`);
  }
  if (card && Number(card.line_min_usd) > 0) {
    for (const l of lines) if ((Number(l.line_total) || 0) < Number(card.line_min_usd)) blockers.push(`${l.code} is ${money(l.line_total)} — under ${card.name}'s ${money(card.line_min_usd)} minimum per item.`);
  }
  if (vendor !== copackKey(copackerId)) {
    if (!card) blockers.push("No Vendors card — add the vendor in Operations › Vendors first.");
    else if (card.inactive) blockers.push(`${card.name} is marked inactive on its Vendors card.`);
    else {
      for (const l of lines) {
        if (!cardProductFor(card, l.code)) blockers.push(`${l.code} (${l.description}) isn't on ${card.name}'s Vendors card — confirm the code before ordering.`);
      }
    }
  }
  for (const l of lines) if (!(Number(l.unit_price) > 0)) blockers.push(`${l.code} (${l.description}) has no price on file.`);
  return { blockers, unconfirmed: lines.filter((l) => l.note).length };
}

export function minBatchFor(prices, copackerId) {
  const row = (prices || []).find((p) => p.vendor_id === copackKey(copackerId) && p.product_code === "MIN-BATCH");
  return row ? Number(row.min_qty) || 0 : 0;
}
export function runChecks({ mix = {}, skus = [], prices = [], copackerId = null, copackerName = null }) {
  const min = minBatchFor(prices, copackerId);
  if (!(min > 0)) return [];
  const nameOf = (id) => (skus.find((s) => s.id === id)?.name) || id;
  const who = copackerName || "The co-packer";
  return Object.entries(mix).filter(([, c]) => Number(c) > 0 && Number(c) < min)
    .map(([id, c]) => `${who}'s minimum batch is ${min.toLocaleString()} cans per flavour — ${nameOf(id)} is set to ${Number(c).toLocaleString()}.`);
}

export function poTiming({ vendor, runPayments = [], pinDate, today, runDate, subtotal, copackerId = null }) {
  const orderDate = pinDate ? maxIso(pinDate, today) : today;
  const pays = runPayments.filter((p) => p.vendor_id === vendor)
    .map((p) => ({ amount: round2((Number(p.amount) || 0) - (Number(p.freight) || 0)), due: maxIso(p.due || orderDate, orderDate) }))
    .filter((p) => p.amount > 0)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  if (!pays.length) pays.push({ amount: round2(subtotal), due: orderDate });
  const gap = round2(subtotal - pays.reduce((a, p) => a + p.amount, 0));
  if (Math.abs(gap) >= 0.01) pays[0].amount = round2(pays[0].amount + gap);
  const deliveryBy = runDate ? (vendor === copackKey(copackerId) ? runDate : addDaysIso(runDate, -MAT_BUFFER_DAYS)) : null;
  return { order_date: orderDate, delivery_by: deliveryBy, payments: pays, payment_due: pays[0].due };
}

export const inventoryCodeFor = (line) => PACK_INV_CODE[line.code] || line.code;

export const isOpenPo = (po) => po && po.status !== "received" && po.status !== "cancelled";
