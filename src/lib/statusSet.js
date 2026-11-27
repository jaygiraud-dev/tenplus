
import { isOpen, atSite, siteLine, shortPlace } from "./inbound.js";

export const SETTABLE = ["po", "confirmed", "paid", "shipped", "landed"];

export const ELSEWHERE = {
  quote: "Read from the prices on the vendor card — change a price there.",
  account: "Read from the vendor card's terms and credit application — change them there.",
};

const opt = (value, label, extra = {}) => ({ value, label, ...extra });

function poChoices(po, mark) {
  const current = mark?.kind === "not_needed" ? "not_needed"
    : (po && ["sent", "confirmed", "received"].includes(po.status)) || mark?.kind === "ordered" ? "sent" : "none";
  return {
    current,
    options: [
      opt("none", po ? `Not sent (${po.po_number} a draft)` : "Not ordered yet"),
      opt("sent", po ? `${po.po_number} sent` : "Ordered — no PO"),
      opt("not_needed", "No PO needed"),
    ],
  };
}
function confirmedChoices(po, mark) {
  if (mark?.kind === "not_needed") return { locked: "No PO needed — set the PO step first." };
  if (!po) return mark?.kind === "ordered" ? { locked: "Ordered without a PO — counts as confirmed." } : { locked: "No PO yet — set the PO step first." };
  return {
    current: ["confirmed", "received"].includes(po.status) ? "yes" : "no",
    options: [opt("no", `Not confirmed${po.status === "draft" ? "" : ` (${po.po_number} sent)`}`), opt("yes", `${po.po_number} confirmed`)],
  };
}

export const INBOUND_CHOICES = ["waiting", "moving", "landed"];
function inboundChoices({ ib, po, isCopacker, notNeeded, site }) {
  if (isCopacker) return { locked: "Made at the co-packer — nothing ships." };
  if (notNeeded) return { locked: "No PO needed — nothing to ship." };
  const where = site?.short || "the production site";
  if (ib.stage === "elsewhere" || (ib.at && ib.transfer)) {
    return {
      current: ib.stage === "elsewhere" ? "elsewhere" : ib.stage,
      at: ib.at,
      options: [
        opt("elsewhere", `At ${ib.at} — not moving yet`),
        opt("waiting", `Pickup from ${ib.at} booked`),
        opt("moving", `On the way to ${where}`),
        opt("landed", `Landed at ${where}`),
      ],
    };
  }
  return {
    current: ib.stage === "not_ordered" ? "waiting" : ib.stage,
    options: [
      opt("waiting", ib.stage === "not_ordered" ? "Not shipped yet" : "Waiting to ship"),
      opt("moving", "Shipped — on the way"),
      opt("landed", `Landed at ${where}`, { note: "Receives it into stock (Inventory & Freight)" }),
    ],
  };
}

export function stepChoices({ po = null, mark = null, ib = {}, isCopacker = false, site = null, pending = [] }) {
  const notNeeded = mark?.kind === "not_needed";
  const inbound = inboundChoices({ ib, po, isCopacker, notNeeded, site });
  const open = (pending || []).filter((r) => r.id);
  return {
    quote: { locked: ELSEWHERE.quote },
    account: { locked: ELSEWHERE.account },
    po: poChoices(po, mark),
    confirmed: confirmedChoices(po, mark),
    paid: notNeeded ? { locked: "No PO needed — nothing to pay." }
      : open.length ? { pay: open[0].id, label: "Mark paid… (Finance's form)" }
        : { locked: "No open invoice in Finance — enter the invoice in Finance, then mark it paid there." },
    shipped: inbound,
    landed: inbound,
  };
}

export function poPlan(value, { po = null, mark = null } = {}) {
  const back = po?.status === "received";
  if (value === "not_needed") return { mark: "not_needed" };
  if (value === "sent") {
    if (po) return { po: po.status === "draft" ? { status: "sent" } : null, mark: mark?.kind === "not_needed" ? null : undefined };
    return { mark: "ordered" };
  }
  if (value === "none") return { po: po && po.status !== "draft" ? { status: "draft" } : null, mark: mark ? null : undefined, ...(back ? { unreceivePo: true } : {}) };
  return { error: "Pick not sent, sent or no PO needed." };
}
export function confirmedPlan(value, { po = null } = {}) {
  if (!po) return { error: "No PO to confirm — set the PO step first." };
  if (value === "yes") return { po: ["confirmed", "received"].includes(po.status) ? null : { status: "confirmed" } };
  if (value === "no") return { po: ["confirmed", "received"].includes(po.status) ? { status: "sent" } : null, ...(po.status === "received" ? { unreceivePo: true } : {}) };
  return { error: "Pick confirmed or not confirmed." };
}

const SHIP_STATUS = { waiting: "ordered", moving: "in_transit", landed: "delivered" };
const STAGE_IX = { ordered: 0, shipped: 1, in_transit: 2, out_for_delivery: 3, exception: 2, delivered: 4, received: 5 };

export function inboundTarget(ships = [], { po = null, site = null } = {}) {
  const live = (ships || []).filter((s) => s && s.status !== "cancelled");
  const counts = (s) => !!s.po_id || atSite(s.ship_to, site);
  const byEta = (a, b) => String(a.eta || "9999").localeCompare(String(b.eta || "9999"));
  const open = live.filter((s) => isOpen(s) && counts(s)).sort(byEta);
  const onPo = (s) => po && s.po_id === po.id;
  return open.find((s) => onPo(s) && atSite(s.ship_to, site))
    || open.find(onPo)
    || open.find((s) => atSite(s.ship_to, site))
    || open[0]
    || live.filter((s) => !isOpen(s) && counts(s)).sort((a, b) => String(b.received_at || b.delivered_on || b.created_at || "").localeCompare(String(a.received_at || a.delivered_on || a.created_at || "")))[0]
    || null;
}

const inboundCreate = (value, { po, there, vendorId, by, today }) => ({
  vendor_id: vendorId, po_id: po?.id || null, status: SHIP_STATUS[value],
  ship_to: there, freight_cost: 0,
  ...(value === "landed" ? { delivered_on: today } : {}),
  source: `Mail › Status: set by ${by}`,
  notes: `${po?.po_number ? `${po.po_number} — ` : ""}${value === "landed" ? "landed" : value === "moving" ? "shipped" : "waiting to ship"}, set on Mail › Status ${today}`,
});

export function inboundPlan(value, { target = null, po = null, site = null, vendorId, by = "Status", today }) {
  if (!SHIP_STATUS[value]) return { error: "Pick waiting to ship, on the way or landed." };
  const status = SHIP_STATUS[value];
  const there = siteLine(site);
  if (!target) {
    if (po?.status === "received") return value === "landed" ? { noop: true } : { poBack: true, ...(value === "moving" ? { create: inboundCreate("moving", { po, there, vendorId, by, today }), items: true } : {}) };
    return {
      create: inboundCreate(value, { po, there, vendorId, by, today }),
      items: !!po,
      receive: value === "landed",
    };
  }
  const poBack = value !== "landed" && po?.status === "received";
  if (target.received_via === "po" && value !== "landed") {
    return { patch: { status, delivered_on: null, received_at: null, received_via: null }, unreceive: false, receive: false, poBack };
  }
  const patch = { status };
  const wasLanded = ["delivered", "received"].includes(target.status);
  if (value === "landed") {
    if (target.status === "received") return { noop: true };
    if (!target.delivered_on || !wasLanded) patch.delivered_on = today;
    if (site && !atSite(target.ship_to, site)) patch.ship_to = there;
    if (target.status === "exception") patch.carrier_status = null;
  } else {
    if (wasLanded) patch.delivered_on = null;
    if (value === "moving" && !wasLanded && (STAGE_IX[target.status] ?? 0) >= STAGE_IX.in_transit) delete patch.status;
  }
  return {
    patch: Object.keys(patch).length ? patch : null,
    unreceive: target.status === "received" && value !== "landed",
    receive: value === "landed",
    poBack,
  };
}

export function transferPlan(value, { transfer = null, at, site = null, supplierName, by = "Status", today }) {
  if (value === "elsewhere") return transfer ? { cancel: true } : { noop: true };
  const status = SHIP_STATUS[value];
  if (!status) return { error: "Pick a state for the move." };
  if (transfer) return { patch: { status, delivered_on: value === "landed" ? today : null } };
  const place = shortPlace(at);
  return {
    create: {
      vendor_id: placeId(place), po_id: null, status,
      ship_to: siteLine(site), freight_cost: 0,
      ...(value === "landed" ? { delivered_on: today } : {}),
      source: `Mail › Status: set by ${by}`,
      notes: `Transfer ${place} → ${site?.short || "the production site"}: ${supplierName}'s goods, set on Mail › Status ${today}`,
    },
  };
}
export const placeId = (place) => String(place || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export function doneText(step, value, { name, site, received = null, receiveWhy = null } = {}) {
  const where = site?.short || "the production site";
  if (step === "po") return value === "sent" ? `${name}: ordered` : value === "not_needed" ? `${name}: no PO needed` : `${name}: not ordered yet`;
  if (step === "confirmed") return value === "yes" ? `${name}: PO confirmed` : `${name}: PO not confirmed`;
  if (value === "landed") {
    if (received) return `${name}: landed at ${where} — received into stock`;
    return `${name}: landed at ${where}${receiveWhy ? ` — not in stock yet: ${receiveWhy}` : ""}`;
  }
  if (value === "moving") return `${name}: on the way`;
  if (value === "elsewhere") return `${name}: back to waiting at its first stop`;
  return `${name}: waiting to ship`;
}
