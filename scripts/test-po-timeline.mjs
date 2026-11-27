#!/usr/bin/env node
import { poTimeline, DAY } from "../src/lib/poTimeline.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const day = (s) => new Date(s + "T00:00:00").getTime();
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const today = day("2026-10-02") + 10 * 3600e3;
const vendors = [
  { id: "greenfield", name: "Greenfield", lead: 7 },
  { id: "kalani", name: "Kalani", lead: 30 },
  { id: "northwind_naturals", name: "Northwind Naturals", lead: 45 },
  { id: "dorfler", name: "Dörfler", lead: 70 },
  { id: "packaging", name: "CanSupply", lead: 21 },
];
const copacker = { id: "quartz", name: "Quartz", lead: 14 };

let t = poTimeline({ vendors, copacker, target: "2026-11-20", today });
const by = (id) => t.rows.find((r) => r.id === id);
eq("arrival = today + lead when not ordered", iso(by("dorfler").arrival), "2026-12-11");
eq("order-by = target − (lead + 7)", iso(by("greenfield").orderBy), "2026-11-06");
eq("production = last arrival + 7 (Dörfler sets it)", [iso(t.production), t.gate.id, t.bound], ["2026-12-18", "dorfler", "materials"]);
eq("slip against the target, in days", t.slipDays, 28);
eq("Dörfler's order-by has passed → late; NWN's is past too", [by("dorfler").state, by("northwind_naturals").state], ["late", "late"]);
eq("Kalani's order-by (Oct 14) is within 12 days → open, not due", [by("kalani").state, by("kalani").daysToOrderBy], ["open", 12]);
eq("send order: late first, longest lead first, then by order-by", t.rows.map((r) => r.id), ["dorfler", "northwind_naturals", "kalani", "packaging", "greenfield"]);
eq("unplaced POs are numbered in send order", t.rows.map((r) => r.seq), [1, 2, 3, 4, 5]);
eq("only the gating vendor is flagged", t.rows.filter((r) => r.gates).map((r) => r.id), ["dorfler"]);

t = poTimeline({ vendors, copacker, target: "2026-11-20", today, pos: [
  { vendor_id: "dorfler", status: "sent", order_date: "2026-09-28", created_at: "2026-09-28T10:00:00Z" },
  { vendor_id: "kalani", status: "draft", order_date: "2026-10-01", created_at: "2026-10-01T10:00:00Z" },
  { vendor_id: "greenfield", status: "received", order_date: "2026-09-20", created_at: "2026-09-20T10:00:00Z" },
  { vendor_id: "cansupply", status: "confirmed", order_date: "2026-10-01", created_at: "2026-10-01T10:00:00Z" },
] , poVendor: { packaging: "cansupply" } });
const by2 = (id) => t.rows.find((r) => r.id === id);
eq("sent PO: arrival from its order date", [by2("dorfler").state, iso(by2("dorfler").arrival)], ["ordered", "2026-12-07"]);
eq("a draft is not an order", [by2("kalani").state, iso(by2("kalani").start)], ["open", "2026-10-02"]);
eq("received is received", by2("greenfield").state, "received");
eq("CanSupply POs carry the card id; packaging finds them", by2("packaging").state, "ordered");
eq("production follows the placed Dörfler PO", iso(t.production), "2026-12-14");
eq("placed POs drop off the send list", t.rows.filter((r) => r.seq).map((r) => r.id), ["northwind_naturals", "kalani"]);

t = poTimeline({ vendors: [{ id: "greenfield", lead: 3 }], copacker, target: "2026-10-30", today });
eq("co-pack booking bounds a quick run", [iso(t.production), t.bound], ["2026-10-16", "copack"]);
t = poTimeline({ vendors: [{ id: "greenfield", lead: 3 }], copacker, target: "2026-10-30", today, pos: [{ vendor_id: "quartz", status: "confirmed", order_date: "2026-09-25" }] });
eq("booked co-packer no longer bounds it", [iso(t.production), t.bound, t.booking.booked], ["2026-10-12", "materials", true]);

t = poTimeline({ vendors: [{ id: "x", lead: 30 }], target: "2026-11-10", today });
eq("order-by in 2 days → due", [t.rows[0].state, t.rows[0].daysToOrderBy], ["due", 2]);
eq("no target → no order-by, still an arrival", poTimeline({ vendors: [{ id: "x", lead: 5 }], today }).rows.map((r) => [r.state, r.orderBy, iso(r.arrival)]), [["open", null, "2026-10-07"]]);
eq("cancelled POs are ignored", poTimeline({ vendors: [{ id: "x", lead: 5 }], today, pos: [{ vendor_id: "x", status: "cancelled", order_date: "2026-09-01" }] }).rows[0].state, "open");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
