#!/usr/bin/env node
import { readFileSync } from "node:fs";
import * as S from "../src/lib/statusSet.js";
import * as P from "../src/lib/pulse.js";
import { vendorInbound } from "../src/lib/inbound.js";
import { osDone } from "../src/lib/mailTasks.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const GL = { name: "Good Spring Bev Co", short: "Good Spring", address: "200 Industrial Way, Unit 100", city: "Lakeside", state: "FL", zip: "33000" };
const GL_LINE = "Good Spring Bev Co, Attn: TenPlus, 200 Industrial Way, Unit 100, Lakeside, FL 33000";
const TODAY = "2026-11-25";
const po = { id: "po-56", po_number: "PO-2026-1056", status: "confirmed" };
const ltl = { id: "s-ltl", vendor_id: "cansupply", po_id: "po-56", status: "in_transit", eta: "2026-11-24", ship_to: GL_LINE, created_at: "2026-11-16" };
const parcel = { id: "s-ups", vendor_id: "cansupply", po_id: null, status: "in_transit", eta: "2026-11-25", ship_to: "Dylan, Northtown BC", created_at: "2026-11-18" };

eq("a no-PO parcel to a person doesn't hold the cans in transit once they land",
  vendorInbound({ po, shipments: [{ ...ltl, status: "received", delivered_on: TODAY }, parcel], site: GL }).stage, "landed");
eq("…while they're moving it's the LTL that's tracked", vendorInbound({ po, shipments: [ltl, parcel], site: GL }).ship.id, "s-ltl");
eq("…and with no shipment on a PO, a no-PO one still counts (nothing dropped)", vendorInbound({ po: null, ordered: true, shipments: [parcel], site: GL }).stage, "moving");

eq("target: the open one on its PO bound for the site, never the parcel", S.inboundTarget([parcel, ltl], { po, site: GL }).id, "s-ltl");
eq("target: none open → the newest that landed (to take it back)", S.inboundTarget([{ ...ltl, status: "received", received_at: "2026-11-25T10:00:00Z" }, parcel], { po, site: GL }).id, "s-ltl");
eq("target: nothing on file → none (one is made)", S.inboundTarget([parcel], { po, site: GL }), null);

const landed = S.inboundPlan("landed", { target: ltl, po, site: GL, vendorId: "cansupply", by: "hendra", today: TODAY });
eq("Landed: delivered today at the site, then received into stock", [landed.patch, landed.receive, landed.unreceive], [{ status: "delivered", delivered_on: TODAY }, true, false]);
const fixTo = S.inboundPlan("landed", { target: { ...ltl, ship_to: "Quartz Canning, 1 Example Way Drive, Riverton, CO 80000" }, po, site: GL, vendorId: "cansupply", today: TODAY });
eq("Landed at the site corrects a ship-to that says somewhere else", fixTo.patch.ship_to, "Good Spring Bev Co, 200 Industrial Way, Unit 100, Lakeside, FL 33000");
eq("Landed on one already received does nothing", S.inboundPlan("landed", { target: { ...ltl, status: "received" }, today: TODAY }).noop, true);
const back = S.inboundPlan("moving", { target: { ...ltl, status: "received", delivered_on: TODAY }, po, site: GL, today: TODAY });
eq("back to On the way: out of stock first, then in transit", [back.unreceive, back.patch, back.receive], [true, { status: "in_transit", delivered_on: null }, false]);
eq("On the way keeps a later carrier stage (out for delivery)", S.inboundPlan("moving", { target: { ...ltl, status: "out_for_delivery" }, today: TODAY }).patch, null);
eq("Waiting to ship → ordered", S.inboundPlan("waiting", { target: ltl, today: TODAY }).patch, { status: "ordered" });
const viaPo = S.inboundPlan("moving", { target: { ...ltl, status: "received", received_via: "po", delivered_on: TODAY }, po: { ...po, status: "received" }, today: TODAY });
eq("closed as received through its PO → back on the way, the PO back to confirmed, nothing of the shipment's own to unreceive",
  [viaPo.patch, viaPo.unreceive, viaPo.poBack], [{ status: "in_transit", delivered_on: null, received_at: null, received_via: null }, false, true]);
const viaShip = S.inboundPlan("waiting", { target: { ...ltl, status: "received", received_via: "aaacooper_tracking" }, po: { ...po, status: "received" }, today: TODAY });
eq("received by its shipment, PO received too → out of stock, waiting, PO back", [viaShip.unreceive, viaShip.patch.status, viaShip.poBack], [true, "ordered", true]);
eq("received on Purchasing, no shipment: Landed is already so", S.inboundPlan("landed", { target: null, po: { ...po, status: "received" }, today: TODAY }).noop, true);
const noShipBack = S.inboundPlan("moving", { target: null, po: { ...po, status: "received" }, site: GL, vendorId: "v", today: TODAY });
eq("received on Purchasing, no shipment: back on the way = PO back + a shipment on the way", [noShipBack.poBack, noShipBack.create.status, noShipBack.items], [true, "in_transit", true]);
const made = S.inboundPlan("landed", { target: null, po, site: GL, vendorId: "cansupply", by: "hendra@x", today: TODAY });
eq("no shipment yet: one is made on the PO, to the site, its items from the PO, then received",
  [made.create.po_id, made.create.status, made.create.ship_to, made.create.delivered_on, made.items, made.receive, made.create.source],
  ["po-56", "delivered", "Good Spring Bev Co, 200 Industrial Way, Unit 100, Lakeside, FL 33000", TODAY, true, true, "Mail › Status: set by hendra@x"]);
eq("an unknown choice is refused", !!S.inboundPlan("lost", { target: ltl, today: TODAY }).error, true);

const tr = S.transferPlan("landed", { transfer: null, at: "Quartz", site: GL, supplierName: "NV Nutra", today: TODAY });
const npShip = { id: "np", vendor_id: "nv_nutra", po_id: "po-39", status: "received", ship_to: "Quartz Canning C/O TenPlus, 1 Example Way Drive, Riverton, CO 80000", delivered_on: "2026-10-30" };
eq("transfer: from the place it landed, to the site, naming the supplier", [tr.create.vendor_id, tr.create.status, tr.create.delivered_on], ["quartz", "delivered", TODAY]);
eq("…which vendorInbound then reads as landed", vendorInbound({ po: { id: "po-39", status: "received" }, shipments: [npShip], site: GL, supplier: { id: "nv_nutra", name: "NV Nutra", codes: [] }, others: [npShip, { ...tr.create, id: "t1" }] }).stage, "landed");
eq("transfer: back to At Quartz cancels the transfer", S.transferPlan("elsewhere", { transfer: { id: "t1" }, at: "Quartz", site: GL, supplierName: "NV Nutra", today: TODAY }), { cancel: true });

eq("PO: a draft sent → sent", S.poPlan("sent", { po: { ...po, status: "draft" } }), { po: { status: "sent" }, mark: undefined });
eq("PO: no PO → the Ordered mark", S.poPlan("sent", { po: null }), { mark: "ordered" });
eq("PO: back to not ordered takes the mark off", S.poPlan("none", { po: null, mark: { kind: "ordered" } }), { po: null, mark: null });
eq("PO: No PO needed → the mark", S.poPlan("not_needed", { po }), { mark: "not_needed" });
eq("PO: received on Purchasing → back to draft, out of stock", S.poPlan("none", { po: { ...po, status: "received" } }), { po: { status: "draft" }, mark: undefined, unreceivePo: true });
eq("Confirmed: received counts as confirmed; un-confirm takes it out of stock", [S.confirmedPlan("yes", { po: { ...po, status: "received" } }).po, S.confirmedPlan("no", { po: { ...po, status: "received" } })], [null, { po: { status: "sent" }, unreceivePo: true }]);
eq("Confirmed: sent → confirmed", S.confirmedPlan("yes", { po: { ...po, status: "sent" } }), { po: { status: "confirmed" } });
eq("Confirmed: un-confirm → sent", S.confirmedPlan("no", { po }), { po: { status: "sent" } });
eq("Confirmed: no PO → refused", !!S.confirmedPlan("yes", { po: null }).error, true);

const NOW = new Date("2026-11-25T12:00:00").getTime();
const row = P.supplierRow({ card: { id: "cansupply", name: "CanSupply", payment_terms: "Net 30", documents: [] }, codes: [], prices: [], po, mark: null, invoices: [{ id: "inv-1", status: "pending", amount: 5000, currency: "USD", due_date: "2026-12-20" }], shipments: [ltl, parcel], threads: [], timeline: null, isCopacker: false, now: NOW, site: GL, others: [ltl, parcel] });
const by = Object.fromEntries(row.steps.map((s) => [s.key, s.set]));
eq("every circle names its step", row.steps.map((s) => s.key), P.RUN1_STEPS.map((s) => s.key));
eq("Landed offers waiting · on the way · landed at Good Spring, on the way now", [by.landed.current, by.landed.options.map((o) => o.value), by.landed.options[2].label], ["moving", ["waiting", "moving", "landed"], "Landed at Good Spring"]);
eq("Shipped opens the same choices", by.shipped, by.landed);
eq("Paid opens Finance's form for the open invoice — never written here", by.paid.pay, "inv-1");
eq("Quote and Account are the vendor card's", [!!by.quote.locked, !!by.account.locked], [true, true]);
eq("Confirmed: confirmed now", by.confirmed.current, "yes");
const recv = P.supplierRow({ card: { id: "greenfield", name: "Greenfield", payment_terms: "Net 30", documents: [] }, codes: [], prices: [], po: { ...po, status: "received" }, mark: null, invoices: [], shipments: [{ ...ltl, vendor_id: "greenfield", status: "received", received_via: "po" }], threads: [], timeline: null, isCopacker: false, now: NOW, site: GL });
eq("a vendor received on Purchasing can still be changed on every PO / shipping circle", ["po", "confirmed", "shipped", "landed"].map((k) => recv.steps.find((x) => x.key === k).set.current), ["sent", "yes", "landed", "landed"]);
const co = P.supplierRow({ card: { id: "good_spring", name: "Good Spring", documents: [] }, codes: [], prices: [], po: null, mark: null, invoices: [], shipments: [], threads: [], timeline: null, isCopacker: true, now: NOW, site: GL });
eq("the co-packer's Shipped / Landed are locked (made there)", !!co.steps[6].set.locked, true);

const shipTask = { id: "k", kind: "ship", what: "Arrange delivery appointment", at: "2026-11-20T10:00:00Z" };
eq("ship task: closed by a delivery after it was asked", osDone(shipTask, { vendor_id: "cansupply" }, { shipments: [{ vendor_id: "cansupply", status: "received", delivered_on: TODAY }] }), { via: "shipment", by: `Delivered ${TODAY}` });
eq("…not by one before it", osDone(shipTask, { vendor_id: "cansupply" }, { shipments: [{ vendor_id: "cansupply", status: "received", delivered_on: "2026-11-01" }] }), null);
eq("…not by someone else's", osDone(shipTask, { vendor_id: "cansupply" }, { shipments: [{ vendor_id: "greenfield", status: "delivered", delivered_on: TODAY }] }), null);

const fn = readFileSync(new URL("../netlify/functions/_lib/status-set.js", import.meta.url), "utf8");
eq("taking a received PO back reverses its own ledger rows (never a shipment's)", /source_type", "po"\)\.eq\("source_id", po\.id\)/.test(fn) && /kind: "reversal", source_type: "po"/.test(fn), true);
eq("Landed receives through receive_shipment (the one receiving transaction)", /rpc\("receive_shipment"/.test(fn) && /rpc\("unreceive_shipment"/.test(fn), true);
eq("Status never writes money: no receipts / transactions / invoices", /from\("(receipts|transactions|invoices)"\)/.test(fn), false);
eq("Paid is never set by hand", S.SETTABLE.includes("paid") && /step === "paid"/.test(fn), true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
