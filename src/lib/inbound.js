
import { carrierOf, isFedex, isUps } from "./carriers.js";
export { guessCarrier, carrierOf, isFedex } from "./carriers.js";

export const STAGES = [
  { key: "ordered", label: "Ordered" },
  { key: "shipped", label: "Shipped" },
  { key: "in_transit", label: "In transit" },
  { key: "out_for_delivery", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
  { key: "received", label: "Received" },
];
export const STATUS_LABEL = { ...Object.fromEntries(STAGES.map((s) => [s.key, s.label])), exception: "Exception", cancelled: "Cancelled" };
export const stageIndex = (status) => STAGES.findIndex((s) => s.key === status);

export const isMoving = (s) => ["shipped", "in_transit", "out_for_delivery", "exception"].includes(s?.status);
export const isOpen = (s) => s && !["received", "cancelled"].includes(s.status);

const DAY = 86400000;
const day = (iso) => (iso ? new Date(String(iso).slice(0, 10) + "T00:00:00").getTime() : null);
export const itemsValue = (items) => (items || []).reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.unit_cost) || 0), 0);

export function daysToEta(shipment, today = new Date()) {
  const e = day(shipment?.eta);
  if (e == null) return null;
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  return Math.round((e - t.getTime()) / DAY);
}

export function dashboardStats(shipments, items, today = new Date()) {
  const by = {};
  (items || []).forEach((i) => { (by[i.shipment_id] = by[i.shipment_id] || []).push(i); });
  const moving = (shipments || []).filter(isMoving);
  const late = moving.filter((s) => { const d = daysToEta(s, today); return d != null && d < 0; });
  const soon = moving.filter((s) => { const d = daysToEta(s, today); return d != null && d >= 0 && d <= 7; });
  const toReceive = (shipments || []).filter((s) => s.status === "delivered");
  const movingItems = moving.flatMap((s) => by[s.id] || []);
  const value = moving.reduce((a, s) => a + itemsValue(by[s.id]) + (Number(s.freight_cost) || 0), 0);
  return {
    inTransit: moving.length,
    itemLines: movingItems.length,
    itemNames: [...new Set(movingItems.map((i) => i.description || i.code))],
    value: Math.round(value * 100) / 100,
    arrivingThisWeek: soon.length,
    late: late.length,
    toReceive: toReceive.length,
  };
}

export function ledgerBalances(rows) {
  const out = {};
  const sorted = [...(rows || [])].sort((a, b) =>
    String(a.occurred_on).localeCompare(String(b.occurred_on)) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
  for (const r of sorted) {
    const b = (out[r.code] = out[r.code] || { code: r.code, description: r.description, unit: r.unit, vendor_id: r.vendor_id, qty: 0, value: 0 });
    const q = Number(r.qty) || 0;
    if (r.kind === "reversal") { b.qty += q; b.value += Number(r.total_cost) || 0; }
    else if (q >= 0) { b.qty += q; b.value += Number(r.total_cost) || 0; }
    else { const avg = b.qty > 0 ? b.value / b.qty : 0; b.qty += q; b.value += q * avg; }
    if (Math.abs(b.qty) < 1e-9) { b.qty = 0; b.value = 0; }
    b.qty = Math.round(b.qty * 1000) / 1000; b.value = Math.round(b.value * 100) / 100;
    b.avg_cost = b.qty > 0 ? Math.round((b.value / b.qty) * 10000) / 10000 : 0;
  }
  return out;
}

export function trackingUrl(s) {
  if (s?.tracking_url) return s.tracking_url;
  const n = String(s?.tracking_number || "").replace(/\s+/g, "");
  if (!n) return null;
  const c = String(carrierOf(s) || "").toLowerCase();
  if (c.includes("fedex")) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  if (c.includes("ups") || /^1Z/i.test(n)) return `https://www.ups.com/track?tracknum=${n}`;
  if (c.includes("usps")) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
  if (c.includes("dhl")) return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}`;
  if (c.includes("echo")) return "https://www.echo.com/track-a-shipment";
  return null;
}

export const liveTracked = (s) => isFedex(s) || (isUps(s) && !!s?.tracked_at && !s?.tracking_error);
const normNum = (x) => String(x || "").toUpperCase().trim()
  .replace(/^(BOL|B\/L|PRO|LOAD|TRACKING)\s*(#|NO\.?|NUMBER)?\s*:?\s*/, "").replace(/[\s#-]/g, "");
export function noticeNumbers(notice) {
  const all = [notice?.tracking_number, ...(Array.isArray(notice?.refs) ? notice.refs : [])].map(normNum);
  return [...new Set(all.filter((n) => /^[A-Z0-9]{5,40}$/.test(n)))];
}
export function numberTarget(shipments, notice) {
  const nums = new Set(noticeNumbers(notice));
  if (!nums.size) return null;
  const hits = (shipments || []).filter((s) => isOpen(s) && s.tracking_number && nums.has(normNum(s.tracking_number)));
  return hits.length === 1 && nums.size === 1 ? hits[0] : null;
}
export function manualTrackLine(s, fmtDay = (d) => d || "?") {
  if (!s || !isOpen(s) || liveTracked(s)) return null;
  if (!s.tracking_number && s.status === "ordered") return null;
  const c = String(carrierOf(s) || "").trim();
  const num = s.tracking_number ? ` #${s.tracking_number}` : " (no tracking number yet)";
  const eta = s.eta ? `, ETA ${fmtDay(s.eta)}${s.eta_source === "estimate" ? " (estimate)" : ""}` : "";
  return `${s.vendor_id} ${c || "carrier unknown"}${num}: ${STATUS_LABEL[s.status] || s.status}${eta}${trackingUrl(s) ? ` — check ${trackingUrl(s)}` : ""}`;
}

export const INBOUND_STAGES = [
  { key: "not_ordered", label: "Not ordered", tone: "rose" },
  { key: "waiting", label: "Waiting to ship", tone: "amber" },
  { key: "moving", label: "On the way", tone: "teal" },
  { key: "elsewhere", label: "Landed elsewhere", tone: "amber" },
  { key: "landed", label: "Landed", tone: "teal" },
];
export const INBOUND_LABEL = Object.fromEntries(INBOUND_STAGES.map((s) => [s.key, s.label]));
const PLACED_PO = ["sent", "confirmed", "received"];
const isLanded = (s) => ["delivered", "received"].includes(s?.status);
export const ETA_SOURCE_LABEL = { carrier: "carrier", vendor: "vendor said", manual: "entered", estimate: "estimate" };

export const SITE_KEYS = ["shipto_name", "shipto_address", "shipto_city", "shipto_state", "shipto_zip"];
const plain = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const names = (text, words) => !!words && ` ${plain(text)} `.includes(` ${words} `);
const CORP = /\b(canning|bev|beverages?|co|company|inc|llc|ltd|corp)\b\.?/gi;
export function shortPlace(text) {
  const first = String(text || "").split(",")[0].replace(/\s+c\/o\b.*$/i, "").trim();
  const bare = first.replace(CORP, "").replace(/\s+/g, " ").trim();
  return bare || first;
}
export function siteOf(profile) {
  const p = profile || {};
  const v = (k) => String(p[k] ?? "").trim();
  if (!v("shipto_name") && !v("shipto_address")) return null;
  const name = v("shipto_name") || v("shipto_address");
  return { name, short: shortPlace(name), address: v("shipto_address"), city: v("shipto_city"), state: v("shipto_state"), zip: v("shipto_zip") };
}
export const siteLine = (site) => (site
  ? [site.name, site.address, [site.city, [site.state, site.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ")
  : null);
export function atSite(shipTo, site) {
  const t = String(shipTo || "").trim();
  if (!t || !site) return true;
  const num = (String(site.address || "").match(/\d+/) || [])[0];
  const zip = (String(site.zip || "").match(/\d{5}/) || [])[0];
  if (num && zip && new RegExp(`\\b${num}\\b`).test(t) && new RegExp(`\\b${zip}\\b`).test(t)) return true;
  const nm = plain(site.short || site.name);
  if (nm.length >= 4 && names(t, nm)) return true;
  return !num && !zip && nm.length < 4;
}
export function transferCovers(t, supplier) {
  if (!t || !supplier) return false;
  const codes = new Set((supplier.codes || []).map((c) => String(c || "").trim().toUpperCase()).filter(Boolean));
  if ((t.items || []).some((i) => codes.has(String(i.code || "").trim().toUpperCase()))) return true;
  const name = plain(supplier.name);
  const keys = [...new Set([name, name.split(" ").slice(0, 2).join(" "), plain(String(supplier.id || "").replace(/_/g, " "))])].filter((k) => k.length >= 4);
  const text = [t.notes, ...(t.items || []).map((i) => i.description)].join(" ");
  return keys.some((k) => names(text, k));
}

export function vendorInbound({ po = null, ordered = false, shipments = [], site = null, supplier = null, others = [] } = {}) {
  const all = (shipments || []).filter((s) => s && s.status !== "cancelled")
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  const live = all.some((s) => s.po_id) ? all.filter((s) => s.po_id || atSite(s.ship_to, site)) : all;
  const open = live.filter((s) => !isLanded(s));
  const byEta = (a, b) => String(a.eta || "9999").localeCompare(String(b.eta || "9999"));
  let ship = open.filter(isMoving).sort(byEta)[0] || open.slice().sort(byEta)[0] || live[0] || null;
  const placed = !!(po && PLACED_PO.includes(po.status)) || !!ordered;
  let stage;
  if (po?.status === "received" || (live.length && !open.length)) stage = "landed";
  else if (ship && isMoving(ship)) stage = "moving";
  else if (placed || ship) stage = "waiting";
  else stage = "not_ordered";
  const deliveredOn = (s) => day(s?.delivered_on) ?? day(s?.received_at) ?? day(s?.eta) ?? null;
  let landedShip = live.find(isLanded);
  let at = null, awayOn = null, transfer = null;
  if (stage === "landed") {
    const away = live.filter((s) => isLanded(s) && !atSite(s.ship_to, site));
    if (away.length) {
      at = shortPlace(away[0].ship_to);
      awayOn = deliveredOn(away[0]);
      const who = { ...(supplier || {}), codes: [...(supplier?.codes || []), ...live.flatMap((s) => (s.items || []).map((i) => i.code))] };
      const from = (t) => away.some((a) => names(a.ship_to, plain(String(t.vendor_id || "").replace(/_/g, " "))));
      const tr = (others || []).filter((t) => t && t.status !== "cancelled" && t.vendor_id !== who.id && atSite(t.ship_to, site) && from(t) && transferCovers(t, who));
      transfer = tr.find(isLanded) || tr.filter(isMoving).sort(byEta)[0] || tr.slice().sort(byEta)[0] || null;
      if (!transfer) { stage = "elsewhere"; ship = away[0]; }
      else if (isLanded(transfer)) { stage = "landed"; landedShip = transfer; ship = transfer; }
      else { stage = isMoving(transfer) ? "moving" : "waiting"; ship = transfer; }
    }
  }
  const landedOn = stage === "landed" ? deliveredOn(landedShip) : null;
  const eta = stage === "landed" || stage === "elsewhere" ? null : day(ship?.eta);
  const etaSource = eta == null ? null : (ship.eta_source || "estimate");
  return {
    stage, label: INBOUND_LABEL[stage], ship,
    at, awayOn, transfer: transfer ? { id: transfer.id || null, vendor_id: transfer.vendor_id, status: transfer.status } : null,
    site: site ? site.short : null,
    eta, etaSource, etaFirm: eta != null && etaSource !== "estimate",
    landedOn,
    carrier: ship ? carrierOf(ship) || null : null,
    tracking: ship?.tracking_number || null,
    url: ship ? trackingUrl(ship) : null,
    scan: ship?.carrier_status ? `${ship.carrier_status}${ship.last_scan ? ` — ${ship.last_scan}` : ""}` : null,
    exception: ship?.status === "exception",
    shipStatus: ship ? STATUS_LABEL[ship.status] || ship.status : null,
    shipments: live.length,
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function shipNoticePatch(s, notice, today = new Date()) {
  if (!s || !notice || !isOpen(s)) return null;
  const n = notice;
  const p = {};
  const tn = String(n.tracking_number || "").replace(/\s+/g, "");
  if (tn && /^[A-Za-z0-9-]{6,40}$/.test(tn) && !s.tracking_number) p.tracking_number = tn;
  if (n.carrier && !s.carrier) p.carrier = String(n.carrier).slice(0, 40);
  if (ISO.test(n.ship_date || "") && !s.ship_date) p.ship_date = n.ship_date;
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  if (ISO.test(n.eta || "") && s.eta_source !== "carrier" && n.eta !== s.eta && day(n.eta) >= t.getTime() - 3 * DAY) { p.eta = n.eta; p.eta_source = "vendor"; }
  const target = n.status === "shipped" ? "shipped" : n.status === "delivered" ? "delivered" : null;
  if (target && stageIndex(target) > stageIndex(s.status) && s.status !== "exception") {
    p.status = target;
    if (target === "delivered" && !s.delivered_on) p.delivered_on = t.toISOString().slice(0, 10);
  }
  return Object.keys(p).length ? p : null;
}

export function noticeTarget(shipments, pos, poRef) {
  const open = (shipments || []).filter(isOpen);
  const ref = String(poRef || "").trim().toUpperCase();
  if (ref) {
    const po = (pos || []).find((p) => String(p.po_number || "").toUpperCase() === ref);
    const hit = po && open.find((s) => s.po_id === po.id);
    if (hit) return hit;
  }
  return open.length === 1 ? open[0] : null;
}
