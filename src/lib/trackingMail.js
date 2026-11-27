
import { guessCarrier, isFedex, isUps } from "./carriers.js";
import { inventoryCodeFor, stockLines } from "./poBuild.js";

const norm = (n) => String(n || "").replace(/[\s-]+/g, "");

const LINK = /(?:trknbr|tracknumbers|trackingnumber|tracking_numbers|tracknum|tracknums)=([0-9][0-9, %2C]{11,80})/gi;
const NUM = /(?<![\d-])(\d{4}[ -]?\d{4}[ -]?\d{4}(?:[ -]?\d{3})?|\d{20}|96\d{20})(?![\d-])/g;
const CUE = /(track|trk|awb|air ?waybill|waybill)/i;
export function findFedexNumbers({ subject = "", from = "", text = "", html = "" } = {}) {
  const out = new Map();
  const add = (raw, how) => {
    const n = norm(raw);
    if (guessCarrier(n) !== "FedEx" || /^(\d)\1+$/.test(n)) return;
    if (!out.has(n) || how === "link") out.set(n, { number: n, how });
  };
  for (const src of [html, text]) {
    for (const m of String(src || "").matchAll(LINK)) {
      decodeURIComponent(m[1].replace(/%(?![0-9a-f]{2})/gi, "")).split(/[,\s]+/).forEach((x) => add(x, "link"));
    }
  }
  const body = String(text || "");
  if (/fedex/i.test(`${subject}\n${from}\n${body}\n${html}`)) {
    const flat = body.replace(/\s+/g, " ");
    for (const m of flat.matchAll(NUM)) {
      const before = flat.slice(Math.max(0, m.index - 60), m.index);
      if (CUE.test(before)) add(m[1], "text");
    }
  }
  return [...out.values()];
}

export function poRefs(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(/\bPO\s*[-#:]?\s*(\d{4}-\d{3,5})\b/gi)) out.add(`PO-${m[1]}`);
  return [...out];
}

const FILLER = new Set(["the", "and", "inc", "llc", "ltd", "co", "corp", "company", "group", "international", "usa", "us", "foods", "food", "ingredients", "flavors", "fragrances", "natural", "naturals", "associates", "products", "industries", "trading", "global"]);
const words = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const inactive = (s) => s.inactive === true || s.inactive === "true" || s.sourcing === "ruled_out";
export function vendorByName(name, suppliers = []) {
  const have = words(name);
  if (!have.length) return null;
  const set = new Set(have), joined = ` ${have.join(" ")} `;
  const hits = [];
  for (const s of suppliers || []) {
    if (!s || !s.id || inactive(s)) continue;
    const w = words(s.name || s.id);
    if (!w.length) continue;
    const key = w.find((x) => x.length >= 4 && !FILLER.has(x));
    const whole = joined.includes(` ${w.join(" ")} `);
    const short = !key && w.every((x) => set.has(x));
    if (whole || short || (key && set.has(key))) hits.push({ id: s.id, name: s.name || s.id, strength: whole ? 2 : 1 });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.strength - a.strength);
  if (hits.length > 1 && hits[0].strength === hits[1].strength) return null;
  return { id: hits[0].id, name: hits[0].name };
}

const UPS_NUM = /(?<![0-9A-Z])1Z(?:[ ]?[0-9A-Z]){16}(?![0-9A-Z])/gi;
export function findUpsNumbers({ text = "", html = "" } = {}) {
  const out = new Map();
  for (const [src, how] of [[html, "link"], [text, "text"]]) {
    for (const m of String(src || "").matchAll(UPS_NUM)) {
      const n = norm(m[0]).toUpperCase();
      if (guessCarrier(n) === "UPS" && !out.has(n)) out.set(n, { number: n, how });
    }
  }
  return [...out.values()];
}

export function findTrackingNumbers(email = {}) {
  return [...findFedexNumbers(email), ...findUpsNumbers(email)];
}

export const isUpsShipment = (s) => isUps(s);

const LIVE_PO = ["sent", "confirmed"];
export function placeTracking({ number, vendorId = null, poRef = null, shipments = [], pos = [], allShipments = null, force = false } = {}) {
  const n = norm(number);
  const known = (allShipments || shipments).find((s) => norm(s.tracking_number) === n);
  if (known) return { kind: "known", shipment: known };
  if (!vendorId) return { kind: "unmatched", reason: "No supplier matched — pick one" };
  const ref = String(poRef || "").toUpperCase();
  const poOf = (s) => pos.find((p) => p.id === s.po_id);
  const open = shipments.filter((s) => s && !["received", "cancelled", "delivered"].includes(s.status) && !norm(s.tracking_number));
  const named = ref ? open.find((s) => String(poOf(s)?.po_number || "").toUpperCase() === ref) : null;
  if (named) return { kind: "attach", shipment: named };
  if (open.length === 1) return { kind: "attach", shipment: open[0] };
  if (open.length > 1) return { kind: "unmatched", reason: `${open.length} open shipments without tracking — pick one` };
  const taken = new Set(shipments.filter((s) => s.status !== "cancelled" && s.po_id).map((s) => s.po_id));
  const live = pos.filter((p) => LIVE_PO.includes(p.status));
  const po = (ref && live.find((p) => String(p.po_number || "").toUpperCase() === ref)) || (live.length === 1 ? live[0] : null);
  if (po && !taken.has(po.id)) return { kind: "create", po };
  if (force) return { kind: "create", po: null };
  if (po) return { kind: "unmatched", reason: `${po.po_number} already has a shipment — another box of it?` };
  if (live.length > 1) return { kind: "unmatched", reason: `${live.length} open POs — name the PO in the email, or add it here` };
  return { kind: "unmatched", reason: "No open PO for them — add it as a shipment if it's ours" };
}

export function itemsFromPo(po, lines = [], copackerId = null) {
  if (!po) return [];
  return stockLines({ ...po, lines }, copackerId).filter((l) => Number(l.qty) > 0).map((l, k) => {
    const qty = Number(l.qty);
    const total = Number(l.line_total) || qty * (Number(l.unit_price) || 0);
    return { code: l.inv_code || inventoryCodeFor(l), description: l.description || l.code, qty, unit: l.unit || null, unit_cost: Math.round((total / qty) * 1e6) / 1e6, sort_order: k };
  });
}

export function receivePlan(s, { items = [], po = null, poLines = [], copackerId = null, today } = {}) {
  const on = (s?.status === "delivered" && s.delivered_on) ? String(s.delivered_on).slice(0, 10) : today;
  if (items.length) return { add: [], on, why: null };
  const add = itemsFromPo(po, poLines, copackerId);
  if (add.length) return { add, on, why: null };
  return { add: [], on, why: po ? `${po.po_number || "Its PO"} has no stock lines — add the items with ✎ first` : "No items and no PO — add the items with ✎ first" };
}

export function autoReceiveCheck(s, { items = [], poLines = [], po = null, poStock = 0, copackerId = null } = {}) {
  if (!s || s.status !== "delivered" || s.received_at) return { go: false, why: null };
  const code = String(s.carrier_status_code || "").toUpperCase();
  if (!((isFedex(s) && code === "DL") || (isUps(s) && code === "D"))) return { go: false, why: null };
  if (s.auto_receive === false) return { go: false, why: null };
  if (po && (po.status === "received" || Number(poStock) > 0)) return { go: false, why: `${po.po_number || "Its PO"} was received in Purchasing — the stock is already in`, closeAsPo: true };
  if (!items.length && !itemsFromPo(po, poLines, copackerId).length) return { go: false, why: "Delivered — add its items, then Receive into inventory" };
  return { go: true };
}

export function placeLine(a) {
  if (!a) return null;
  const st = [a.state, a.zip].filter(Boolean).join(" ");
  return [a.street, a.city, st, a.country && a.country !== "US" ? a.country : null].filter(Boolean).join(", ") || null;
}
