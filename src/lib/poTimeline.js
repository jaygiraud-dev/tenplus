
import { MAT_BUFFER_DAYS } from "./poBuild.js";
import { vendorInbound } from "./inbound.js";

export const DAY = 86400000;
const PLACED = new Set(["sent", "confirmed", "received"]);
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const parseDay = (s) => (s ? startOfDay(new Date(String(s).slice(0, 10) + "T00:00:00")) : null);

export function poTimeline({ vendors = [], copacker = null, pos = [], target = null, today = Date.now(), poVendor = {}, shipments = [], marks = [], site = null }) {
  const now = startOfDay(today);
  const tgt = parseDay(target);
  const poFor = (id) => {
    const ids = new Set([id, poVendor[id]].filter(Boolean));
    return (pos || [])
      .filter((p) => ids.has(p.vendor_id) && p.status !== "cancelled")
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;
  };

  const idsOf = (id) => new Set([id, poVendor[id]].filter(Boolean));
  const rows = vendors.map((v) => {
    const lead = Math.max(0, Math.round(Number(v.lead) || 0));
    const po = poFor(v.id);
    const ids = idsOf(v.id);
    const mark = (marks || []).find((m) => ids.has(m.vendor_id)) || null;
    const inbound = vendorInbound({ po, ordered: mark?.kind === "ordered", shipments: (shipments || []).filter((s) => ids.has(s.vendor_id)),
      site, supplier: { id: v.id, name: v.name, codes: v.codes || [] }, others: shipments });
    const placed = po && PLACED.has(po.status);
    const start = placed ? (parseDay(po.order_date) ?? startOfDay(po.created_at || now))
      : mark?.marked_at ? startOfDay(mark.marked_at) : now;
    const etaFrom = inbound.stage === "landed" ? "landed" : inbound.eta != null ? "shipment" : inbound.stage === "elsewhere" ? "elsewhere" : "lead";
    const arrival = etaFrom === "landed" ? Math.min(inbound.landedOn ?? now, now)
      : etaFrom === "shipment" ? Math.max(inbound.eta, now) : etaFrom === "elsewhere" ? now : start + lead * DAY;
    const etaPast = etaFrom === "shipment" && inbound.eta < now;
    const orderBy = tgt != null ? tgt - (lead + MAT_BUFFER_DAYS) * DAY : null;
    const daysToOrderBy = orderBy != null ? Math.round((orderBy - now) / DAY) : null;
    let state;
    if (po?.status === "received" || inbound.stage === "landed") state = "received";
    else if (placed || mark || inbound.stage !== "not_ordered") state = "ordered";
    else if (daysToOrderBy == null) state = "open";
    else if (daysToOrderBy < 0) state = "late";
    else if (daysToOrderBy <= 7) state = "due";
    else state = "open";
    return { id: v.id, name: v.name || v.id, lead, start, arrival, orderBy, daysToOrderBy, state, inbound, etaFrom, etaPast,
      po: po ? { status: po.status, po_number: po.po_number || null, order_date: po.order_date || null } : null };
  });

  const lastArrival = rows.length ? Math.max(...rows.map((r) => r.arrival)) : now;
  const gate = rows.length ? rows.reduce((a, b) => (b.arrival > a.arrival ? b : a)) : null;
  let booking = null;
  if (copacker) {
    const po = poFor(copacker.id);
    const booked = po && PLACED.has(po.status);
    const lead = Math.max(0, Math.round(Number(copacker.lead) || 0));
    booking = { id: copacker.id, name: copacker.name || copacker.id, lead, booked: !!booked,
      start: booked ? (parseDay(po.order_date) ?? now) : now,
      ready: booked ? now : now + lead * DAY };
  }
  const matsReady = lastArrival + MAT_BUFFER_DAYS * DAY;
  const production = Math.max(matsReady, booking ? booking.ready : now);
  const bound = booking && booking.ready > matsReady ? "copack" : "materials";

  const rank = { late: 0, due: 1, open: 2, ordered: 3, received: 4 };
  rows.sort((a, b) => rank[a.state] - rank[b.state]
    || (a.orderBy ?? a.arrival) - (b.orderBy ?? b.arrival)
    || b.lead - a.lead || a.name.localeCompare(b.name));
  let seq = 0;
  for (const r of rows) r.seq = (r.state === "late" || r.state === "due" || r.state === "open") ? ++seq : null;
  if (gate) for (const r of rows) r.gates = r.id === gate.id && r.state !== "received";

  return {
    today: now, target: tgt, rows, booking, production, bound, site: site ? site.short : null,
    gate: gate ? { id: gate.id, name: gate.name, lead: gate.lead } : null,
    slipDays: tgt != null ? Math.round((production - tgt) / DAY) : null,
    late: rows.filter((r) => r.state === "late").length,
    due: rows.filter((r) => r.state === "due").length,
  };
}
