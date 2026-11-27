
const S = require("../../../src/lib/statusSet.js");
const { vendorInbound, siteOf, SITE_KEYS } = require("../../../src/lib/inbound.js");
const { itemsFromPo } = require("../../../src/lib/trackingMail.js");
const { CARD_ID } = require("../../../src/lib/poBuild.js");
const { PO_ORDERED_STATUSES } = require("../../../src/lib/supplyOrders.js");

const cardIdOf = (v) => CARD_ID[v] || v;
async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; }
const fail = (msg, status = 400) => { const e = new Error(msg); e.status = status; return e; };

async function world(sb, cardId) {
  const ids = [cardId, ...Object.keys(CARD_ID).filter((k) => CARD_ID[k] === cardId)];
  const [pos, marks, ships, others, profile, cop, cardsRow] = await Promise.all([
    q(sb.from("purchase_orders").select("id,vendor_id,po_number,status,order_date,created_at").in("vendor_id", ids).neq("status", "cancelled")),
    q(sb.from("supply_order_marks").select("vendor_id,kind").in("vendor_id", ids)),
    q(sb.from("shipments").select("*, items:shipment_items(code,description)").in("vendor_id", ids).neq("status", "cancelled")),
    q(sb.from("shipments").select("id,vendor_id,status,eta,ship_to,notes,delivered_on,received_at,created_at,items:shipment_items(code,description)").neq("status", "cancelled")),
    q(sb.from("company_profile").select("key,value").in("key", SITE_KEYS)),
    q(sb.from("finance_settings").select("txt").eq("key", "copacker_vendor_id")),
    q(sb.from("tenplus").select("tasks").eq("id", 3)),
  ]);
  const po = pos.slice().sort((a, b) => (PO_ORDERED_STATUSES.includes(b.status) - PO_ORDERED_STATUSES.includes(a.status)) || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;
  let card = null;
  try { card = (JSON.parse(cardsRow[0]?.tasks || "{}").suppliers || []).find((s) => s.id === cardId) || null; } catch {  }
  const site = siteOf(Object.fromEntries(profile.map((r) => [r.key, r.value])));
  const copackerId = String(cop[0]?.txt || "").trim() || null;
  return {
    ids, po, mark: marks[0] || null, site, copackerId, name: card?.name || cardId,
    ships: ships.map((s) => ({ ...s, vendor_id: cardIdOf(s.vendor_id) })),
    others: others.map((s) => ({ ...s, vendor_id: cardIdOf(s.vendor_id) })),
  };
}

async function receiveNow(sb, ship, { copackerId, today }) {
  const now = new Date().toISOString();
  const [items, po] = await Promise.all([
    q(sb.from("shipment_items").select("id").eq("shipment_id", ship.id)),
    ship.po_id ? q(sb.from("purchase_orders").select("id,po_number,vendor_id,status").eq("id", ship.po_id)).then((r) => r[0] || null) : null,
  ]);
  const closeAsPo = async (why) => {
    await sb.from("shipments").update({ status: "received", received_at: now, received_via: "po", receive_note: why, updated_at: now }).eq("id", ship.id);
    return { received: true, why };
  };
  let poStock = 0, poLines = [];
  if (po) {
    const [lines, led] = await Promise.all([
      q(sb.from("po_line_items").select("*").eq("po_id", po.id).order("sort_order")),
      q(sb.from("inventory_ledger").select("qty").eq("source_type", "po").eq("source_id", po.id)),
    ]);
    poLines = lines;
    poStock = led.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  }
  if (po && (po.status === "received" || poStock > 0)) return closeAsPo(`${po.po_number} was received in Purchasing — the stock is already in`);
  if (!items.length) {
    const rows = itemsFromPo(po, poLines, copackerId).map((i) => ({ ...i, shipment_id: ship.id }));
    if (!rows.length) {
      const why = "add its items on Inventory & Freight, then Receive";
      await sb.from("shipments").update({ receive_note: "Delivered — add its items, then Receive into inventory", updated_at: now }).eq("id", ship.id);
      return { received: false, why };
    }
    const { error } = await sb.from("shipment_items").insert(rows);
    if (error) return { received: false, why: error.message };
  }
  const { error } = await sb.rpc("receive_shipment", { p_id: ship.id, p_on: ship.delivered_on || today });
  if (error) {
    if (/purchasing/i.test(error.message)) return closeAsPo(`${po?.po_number || "Its PO"} was received in Purchasing — the stock is already in`);
    await sb.from("shipments").update({ receive_note: `Not received — ${error.message}`, updated_at: now }).eq("id", ship.id);
    return { received: false, why: error.message };
  }
  await sb.from("shipments").update({ received_via: "status", receive_note: null, updated_at: now }).eq("id", ship.id);
  return { received: true, why: null };
}

async function unreceivePo(sb, po) {
  const led = await q(sb.from("inventory_ledger").select("code,vendor_id,description,unit,qty,total_cost").eq("source_type", "po").eq("source_id", po.id));
  const by = {};
  for (const r of led) {
    const b = (by[r.code] ||= { code: r.code, vendor_id: r.vendor_id, description: r.description, unit: r.unit, qty: 0, total: 0 });
    b.qty += Number(r.qty) || 0; b.total += Number(r.total_cost) || 0;
  }
  const out = Object.values(by).filter((b) => Math.abs(b.qty) > 1e-9);
  if (out.length) {
    const { error } = await sb.from("inventory_ledger").insert(out.map((b) => ({
      code: b.code, vendor_id: b.vendor_id, description: b.description, unit: b.unit,
      qty: -b.qty, unit_cost: Math.round((b.total / b.qty) * 1e6) / 1e6, total_cost: -Math.round(b.total * 100) / 100,
      kind: "reversal", source_type: "po", source_id: po.id, note: `${po.po_number} receipt undone on Mail › Status`,
    })));
    if (error) throw new Error(`Not taken back out of stock — ${error.message}`);
    for (const b of out) {
      const inv = await q(sb.from("raw_inventory").select("on_hand").eq("code", b.code));
      if (inv.length) await sb.from("raw_inventory").update({ on_hand: Math.max(0, Math.round(((Number(inv[0].on_hand) || 0) - b.qty) * 1000) / 1000), updated_at: new Date().toISOString() }).eq("code", b.code);
    }
  }
  return out.length;
}

async function update(sb, table, id, patch) {
  const { error } = await sb.from(table).update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

async function setStep(sb, { vendorId, step, value, by = "Status", today = new Date().toISOString().slice(0, 10) }) {
  const cardId = cardIdOf(String(vendorId || ""));
  if (!cardId) throw fail("vendor_id required");
  if (!S.SETTABLE.includes(step) || step === "paid") throw fail(step === "paid" ? "Paid is marked in Finance's own form." : "That step is set on the vendor card.");
  const w = await world(sb, cardId);
  const now = new Date().toISOString();

  if (step === "po" || step === "confirmed") {
    const plan = step === "po" ? S.poPlan(value, { po: w.po, mark: w.mark }) : S.confirmedPlan(value, { po: w.po });
    if (plan.error) throw fail(plan.error);
    if (plan.unreceivePo) await unreceivePo(sb, w.po);
    if (plan.po) await update(sb, "purchase_orders", w.po.id, plan.po);
    if (plan.mark === null) await sb.from("supply_order_marks").delete().in("vendor_id", w.ids);
    else if (plan.mark) {
      const { error } = await sb.from("supply_order_marks").upsert({ vendor_id: cardId, kind: plan.mark, note: "Mail › Status", marked_by: by, marked_at: now }, { onConflict: "vendor_id" });
      if (error) throw new Error(error.message);
    }
    return { ok: true, text: S.doneText(step, value, { name: w.name }) };
  }

  if (cardId === w.copackerId) throw fail("Made at the co-packer — nothing ships.");
  if (w.mark?.kind === "not_needed") throw fail("No PO needed — nothing to ship.");
  const ib = vendorInbound({ po: w.po, ordered: w.mark?.kind === "ordered", shipments: w.ships, site: w.site, supplier: { id: cardId, name: w.name, codes: [] }, others: w.others });

  if (ib.stage === "elsewhere" || (ib.at && ib.transfer)) {
    const transfer = ib.transfer?.id ? w.others.find((s) => s.id === ib.transfer.id) || null : null;
    const plan = S.transferPlan(value, { transfer, at: ib.at, site: w.site, supplierName: w.name, by, today });
    if (plan.error) throw fail(plan.error);
    if (plan.cancel) await update(sb, "shipments", transfer.id, { status: "cancelled", updated_at: now });
    if (plan.patch) await update(sb, "shipments", transfer.id, { ...plan.patch, updated_at: now });
    if (plan.create) { const { error } = await sb.from("shipments").insert(plan.create); if (error) throw new Error(error.message); }
    return { ok: true, text: S.doneText(step, value, { name: w.name, site: w.site }) };
  }

  if (!S.INBOUND_CHOICES.includes(value)) throw fail("Pick waiting to ship, on the way or landed.");
  const target = S.inboundTarget(w.ships, { po: w.po, site: w.site });
  const plan = S.inboundPlan(value, { target, po: w.po, site: w.site, vendorId: cardId, by, today });
  if (plan.error) throw fail(plan.error);
  if (plan.noop) return { ok: true, text: S.doneText(step, value, { name: w.name, site: w.site, received: true }) };
  if (plan.poBack && w.po) {
    await unreceivePo(sb, w.po);
    await update(sb, "purchase_orders", w.po.id, { status: "confirmed" });
    w.po = { ...w.po, status: "confirmed" };
  }

  let ship = target;
  if (plan.create) {
    const { data, error } = await sb.from("shipments").insert(plan.create).select("*").single();
    if (error) throw new Error(error.message);
    ship = data;
    if (plan.items && w.po) {
      const lines = await q(sb.from("po_line_items").select("*").eq("po_id", w.po.id).order("sort_order"));
      const rows = itemsFromPo(w.po, lines, w.copackerId).map((i) => ({ ...i, shipment_id: ship.id }));
      if (rows.length) { const { error: e2 } = await sb.from("shipment_items").insert(rows); if (e2) throw new Error(e2.message); }
    }
  } else {
    if (plan.unreceive) {
      const { error } = await sb.rpc("unreceive_shipment", { p_id: target.id });
      if (error) throw new Error(`Not taken back out of stock — ${error.message}`);
    }
    if (plan.patch) await update(sb, "shipments", target.id, { ...plan.patch, receive_note: null, updated_at: now });
    ship = { ...target, ...(plan.patch || {}), status: plan.patch?.status || (plan.unreceive ? "delivered" : target.status) };
  }

  let got = null;
  if (plan.receive) got = await receiveNow(sb, ship, { copackerId: w.copackerId, today });
  return { ok: true, received: got?.received ?? null, text: S.doneText(step, value, { name: w.name, site: w.site, received: got?.received, receiveWhy: got?.why }) };
}

module.exports = { setStep };
