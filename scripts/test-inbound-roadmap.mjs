#!/usr/bin/env node
import { poTimeline } from "../src/lib/poTimeline.js";
import { inboundLanes, countsLine } from "../src/lib/inboundRoadmap.js";
import { vendorInbound, shipNoticePatch, noticeTarget, siteOf, transferCovers } from "../src/lib/inbound.js";
import { dayOf, fmtDay } from "../src/lib/ganttDirections.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const today = new Date("2026-10-21T10:00:00").getTime();

eq("nothing out → not ordered", vendorInbound({}).stage, "not_ordered");
eq("a draft PO is not an order", vendorInbound({ po: { status: "draft" } }).stage, "not_ordered");
eq("confirmed PO, no shipment → waiting", vendorInbound({ po: { status: "confirmed" } }).stage, "waiting");
eq("ordered without a PO → waiting", vendorInbound({ ordered: true }).stage, "waiting");
const w = vendorInbound({ po: { status: "confirmed" }, shipments: [{ status: "ordered", eta: "2026-11-13", eta_source: "estimate" }] });
eq("shipment still to ship → waiting, its ETA an estimate", [w.stage, iso(w.eta), w.etaFirm], ["waiting", "2026-11-13", false]);
const m = vendorInbound({ po: { status: "confirmed" }, shipments: [{ status: "in_transit", carrier: "FedEx", tracking_number: "123456789012", eta: "2026-10-27", eta_source: "carrier" }] });
eq("moving with FedEx's ETA → firm, tracking link", [m.stage, m.etaFirm, m.url], ["moving", true, "https://www.fedex.com/fedextrack/?trknbr=123456789012"]);
eq("a shipment with no eta_source is an estimate", vendorInbound({ shipments: [{ status: "shipped", eta: "2026-10-30" }] }).etaSource, "estimate");
eq("the vendor's word is firm", vendorInbound({ shipments: [{ status: "ordered", eta: "2026-10-27", eta_source: "vendor" }] }).etaFirm, true);
const l = vendorInbound({ po: { status: "confirmed" }, shipments: [{ status: "received", delivered_on: "2026-10-14" }] });
eq("received shipment, PO still confirmed → landed on its day", [l.stage, iso(l.landedOn), l.eta], ["landed", "2026-10-14", null]);
eq("PO received → landed", vendorInbound({ po: { status: "received" } }).stage, "landed");
eq("one landed, one still open → not landed", vendorInbound({ po: { status: "confirmed" }, shipments: [{ status: "received", created_at: "1" }, { status: "ordered", created_at: "2" }] }).stage, "waiting");
eq("cancelled shipments don't count", vendorInbound({ po: { status: "confirmed" }, shipments: [{ status: "cancelled" }] }).stage, "waiting");

const vendors = [
  { id: "nwn", name: "Northwind Naturals", lead: 45 },
  { id: "bulk", name: "BulkNutrients", lead: 7 },
  { id: "packaging", name: "CanSupply (cans)", lead: 21 },
  { id: "saffron", name: "Saffron", lead: 30 },
  { id: "fedex", name: "NV Nutra", lead: 10 },
];
const pos = [
  { vendor_id: "nwn", status: "confirmed", order_date: "2026-10-05", po_number: "PO-1" },
  { vendor_id: "bulk", status: "confirmed", order_date: "2026-10-08", po_number: "PO-2" },
  { vendor_id: "cansupply", status: "draft", order_date: "2026-10-13", po_number: "PO-3" },
  { vendor_id: "saffron", status: "confirmed", order_date: "2026-10-09", po_number: "PO-4" },
  { vendor_id: "fedex", status: "confirmed", order_date: "2026-10-15", po_number: "PO-5" },
];
const shipments = [
  { vendor_id: "nwn", status: "ordered", eta: "2026-10-27", eta_source: "vendor" },
  { vendor_id: "bulk", status: "received", delivered_on: "2026-10-14" },
  { vendor_id: "saffron", status: "ordered", eta: "2026-11-15", eta_source: "estimate" },
  { vendor_id: "fedex", status: "in_transit", carrier: "FedEx", eta: "2026-10-18", eta_source: "carrier" },
];
const tl = poTimeline({ vendors, pos, shipments, target: "2026-11-20", today, poVendor: { packaging: "cansupply" } });
const by = (id) => tl.rows.find((r) => r.id === id);
eq("a shipment ETA replaces sent + lead", [iso(by("nwn").arrival), by("nwn").etaFrom], ["2026-10-27", "shipment"]);
eq("lead time when there's no shipment yet", [iso(by("packaging").arrival), by("packaging").etaFrom], ["2026-11-11", "lead"]);
eq("landed: arrives the day it landed, state received, never gates", [iso(by("bulk").arrival), by("bulk").state, by("bulk").gates], ["2026-10-14", "received", false]);
eq("an ETA already past counts from today, flagged", [iso(by("fedex").arrival), by("fedex").etaPast], ["2026-10-21", true]);
eq("production follows the latest real arrival (Saffron's Nov 15 + 7)", [iso(tl.production), tl.gate.id], ["2026-11-22", "saffron"]);

const L = inboundLanes(tl);
eq("lanes in acting order, empty ones left out", L.lanes.map((x) => x.key), ["not_ordered", "waiting", "moving", "landed"]);
eq("counts line", countsLine(L.counts), "1 landed · 1 on the way · 2 waiting to ship · 1 not ordered");
eq("deliver-by = target − 7", fmtDay(L.deliverBy), "Nov 13");
const row = (id) => L.lanes.flatMap((x) => x.rows).find((r) => r.id === id);
eq("not ordered: rose badge with its order-by", row("packaging").badge, { text: "Order by Oct 23", st: "late" });
eq("the vendor's ETA is firm: solid, amber", [row("nwn").est, row("nwn").badge], [false, { text: "ETA Oct 27", st: "wait" }]);
eq("an estimate past deliver-by: dashed, rose, striped from Nov 14", [row("saffron").est, row("saffron").badge, fmtDay(row("saffron").lateFrom)], [true, { text: "ETA Nov 15 est. · 2 d late", st: "late" }, "Nov 14"]);
eq("moving past its ETA reads late", row("fedex").badge, { text: "ETA Oct 18 passed", st: "late" });
eq("landed badge", row("bulk").badge, { text: "Landed Oct 14", st: "prog" });
eq("the slip gets its own flag", L.flags.map((f) => f.kind), ["deliver", "slip"]);
eq("window starts a week before today at most 5 weeks back", L.a, Math.max(Math.min(dayOf(today) - 7, dayOf(new Date("2026-10-05T00:00:00").getTime())), dayOf(today) - 35));

const SITE = siteOf({ shipto_name: "Good Spring Bev Co", shipto_address: "200 Industrial Way, Unit 100", shipto_city: "Lakeside", shipto_state: "FL", shipto_zip: "33000" });
const QTO = "Quartz Canning C/O TenPlus, 1 Example Way Drive, Riverton, CO 80000";
const GLTO = "Good Spring Bev Co, 200 Industrial Way, Unit 100, Lakeside, FL 33000";
const away = [{ id: "n1", vendor_id: "nv_nutra", status: "delivered", delivered_on: "2026-10-30", ship_to: QTO }];
const npSup = { id: "nv_nutra", name: "NV Nutra", codes: ["STEVIA"] };
const ibAway = vendorInbound({ po: { status: "confirmed" }, shipments: away, site: SITE, supplier: npSup, others: away });
eq("delivered to Quartz → landed elsewhere, at Quartz since Oct 30", [ibAway.stage, ibAway.at, iso(ibAway.awayOn), ibAway.site, ibAway.eta], ["elsewhere", "Quartz", "2026-10-30", "Good Spring", null]);
eq("no site in the profile → landed as before", vendorInbound({ po: { status: "confirmed" }, shipments: away }).stage, "landed");
eq("blank ship-to → landed", vendorInbound({ shipments: [{ ...away[0], ship_to: "" }], site: SITE }).stage, "landed");
const tr = (o) => ({ id: "t1", vendor_id: "quartz", status: "ordered", ship_to: GLTO, notes: "Pallet: NV Nutra stevia, Dörfler hibiscus", ...o });
eq("transfer booked → waiting, with its ETA", (() => { const x = vendorInbound({ shipments: away, site: SITE, supplier: npSup, others: [...away, tr({ eta: "2026-11-12", eta_source: "vendor" })] }); return [x.stage, iso(x.eta), x.transfer.vendor_id, x.at]; })(), ["waiting", "2026-11-12", "quartz", "Quartz"]);
eq("transfer delivered → landed the day it landed", (() => { const x = vendorInbound({ shipments: away, site: SITE, supplier: npSup, others: [tr({ status: "delivered", delivered_on: "2026-11-12" })] }); return [x.stage, iso(x.landedOn)]; })(), ["landed", "2026-11-12"]);
eq("Dörfler is named with or without its umlaut", transferCovers(tr({ notes: "Dorfler hibiscus" }), { id: "dorfler", name: "Dörfler", codes: [] }), true);
eq("a code on the transfer's items covers the supplier", transferCovers(tr({ notes: "", items: [{ code: "BS-LTHEANINE" }] }), { id: "bulk_nutrients", name: "BulkNutrients", codes: ["BS-LTHEANINE"] }), true);
eq("someone it doesn't name isn't covered", transferCovers(tr(), { id: "greenfield", name: "Greenfield Associates", codes: ["G1"] }), false);
const tlAway = poTimeline({ vendors: [{ id: "nv_nutra", name: "NV Nutra", lead: 10, codes: ["STEVIA"] }], pos: [{ vendor_id: "nv_nutra", status: "confirmed", order_date: "2026-10-15" }], shipments: away, target: "2026-11-20", today, site: SITE });
eq("timeline: landed elsewhere hasn't arrived — today at the earliest, never 'received'", [tlAway.rows[0].state, tlAway.rows[0].etaFrom, iso(tlAway.rows[0].arrival), tlAway.site], ["ordered", "elsewhere", iso(today), "Good Spring"]);
const taskRows = [{ id: "t1", name: "Book liftgate", a: dayOf(today) + 2, b: dayOf(today) + 60, done: false, task: true, badge: { text: "due", st: "wait" } }, { id: "t2", name: "Old", a: dayOf(today) - 3, b: dayOf(today) - 1, done: true, task: true, badge: { text: "Done", st: "prog" } }];
const LT = inboundLanes(tl, taskRows);
eq("task rows make a last lane of their own", [LT.lanes.at(-1).key, LT.lanes.at(-1).rows.map((r) => r.id)], ["tasks", ["t1", "t2"]]);
eq("vendor lanes are unchanged with tasks", LT.lanes.slice(0, -1).map((l) => l.key), L.lanes.map((l) => l.key));
eq("a task due after everything widens the window", LT.b >= dayOf(today) + 60 + 3, true);
eq("no tasks → no task lane, same window", [L.lanes.some((l) => l.key === "tasks"), inboundLanes(tl, []).b], [false, L.b]);
const LA = inboundLanes(tlAway);
eq("lanes: its own amber lane, badge names both places, flag names the site", [LA.lanes.map((x) => x.key), LA.lanes[0].rows[0].badge, LA.flags[0].label, countsLine(LA.counts)],
  [["elsewhere"], { text: "At Quartz · to move to Good Spring", st: "wait" }, "Materials at Good Spring", "1 landed elsewhere"]);

const open = { id: "s1", status: "ordered", eta: "2026-11-13", eta_source: "estimate", po_id: "p1" };
eq("ship date, ETA and tracking from their email", shipNoticePatch(open, { status: "scheduled", ship_date: "2026-10-23", eta: "2026-10-27", carrier: "", tracking_number: "" }, new Date(today)), { ship_date: "2026-10-23", eta: "2026-10-27", eta_source: "vendor" });
eq("shipped with tracking moves it forward", shipNoticePatch(open, { status: "shipped", ship_date: "", eta: "", carrier: "FedEx", tracking_number: "7712 3456 7890" }, new Date(today)), { tracking_number: "771234567890", carrier: "FedEx", status: "shipped" });
eq("never backwards, never over the carrier's ETA", shipNoticePatch({ ...open, status: "in_transit", eta_source: "carrier" }, { status: "shipped", ship_date: "", eta: "2026-10-30", carrier: "", tracking_number: "" }, new Date(today)), null);
eq("received / cancelled are never touched", [shipNoticePatch({ ...open, status: "received" }, { status: "delivered", eta: "2026-10-30" }), shipNoticePatch({ ...open, status: "cancelled" }, { status: "shipped" })], [null, null]);
eq("delivered stamps the day", shipNoticePatch(open, { status: "delivered" }, new Date(today)), { status: "delivered", delivered_on: iso(today) });
eq("a stale ETA from an old email is ignored", shipNoticePatch(open, { status: "scheduled", eta: "2026-10-01" }, new Date(today)), null);
eq("target: the shipment on the PO they name", noticeTarget([open, { id: "s2", status: "ordered", po_id: "p2" }], [{ id: "p2", po_number: "PO-2026-1031" }], "po-2026-1031").id, "s2");
eq("target: the only open one", noticeTarget([open, { id: "s3", status: "received" }], [], "").id, "s1");
eq("target: several and no PO named → none", noticeTarget([open, { id: "s2", status: "ordered" }], [], ""), null);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
