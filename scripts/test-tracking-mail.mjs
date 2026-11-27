import { createRequire } from "node:module";
import { memSupabase } from "./mem-supabase.mjs";
const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };

const TM = await import("../src/lib/trackingMail.js");

const nums = (m) => TM.findFedexNumbers(m).map((x) => `${x.number}:${x.how}`);
eq("a FedEx link's number", nums({ subject: "Your order shipped", html: '<a href="https://www.fedex.com/fedextrack/?trknbr=394812345678&cntry_code=us">Track</a>' }), ["394812345678:link"]);
eq("several numbers in one link", nums({ html: '<a href="https://www.fedex.com/apps/fedextrack/?tracknumbers=394812345678,771234567890">x</a>' }), ["394812345678:link", "771234567890:link"]);
eq("a spaced number after 'Tracking' in a FedEx email", nums({ subject: "PO-2026-1039 shipped", text: "Shipped FedEx Ground today.\nTracking #: 7712 3456 7890\nThanks, Josh" }), ["771234567890:text"]);
eq("a number with no tracking cue is not a tracking number", nums({ text: "FedEx account 740980114, call 360 555 0123 4567" }), []);
eq("no FedEx anywhere: a bare number isn't read", nums({ subject: "Invoice", text: "Tracking: 771234567890" }), []);
eq("a UPS number isn't FedEx", nums({ text: "FedEx? No — UPS tracking 1Z999AA10123456784" }), []);
eq("an AWB cue counts (air freight from China)", nums({ text: "Sent by FedEx IP, AWB 8812 3456 7890." }), ["881234567890:text"]);
const all = (m) => TM.findTrackingNumbers(m).map((x) => `${x.number}:${x.how}`);
eq("a UPS number in the text", all({ subject: "Your order has shipped", text: "UPS Ground, tracking 1Z7842XX0313489137. Thanks!" }), ["1Z7842XX0313489137:text"]);
eq("a spaced UPS number and a UPS link are one number", all({ html: '<a href="https://www.ups.com/track?tracknum=1Z7842XX0313489137">Track</a>', text: "Tracking: 1Z 784 2XX 03 1348 9137" }), ["1Z7842XX0313489137:link"]);
eq("FedEx and UPS in one email", all({ text: "FedEx tracking 771234567890 and UPS 1Z999AA10123456784" }), ["771234567890:text", "1Z999AA10123456784:text"]);
eq("1Z with the wrong length isn't UPS", all({ text: "ref 1Z12345 and 1Z999AA101234567841" }), []);
eq("UPS's delivered scan (status type D) receives a UPS shipment by itself", TM.autoReceiveCheck({ status: "delivered", carrier: "UPS", tracking_number: "1Z999AA10123456784", carrier_status_code: "D" }, { items: [{ code: "x" }] }), { go: true });
eq("a FedEx code on a UPS shipment doesn't", TM.autoReceiveCheck({ status: "delivered", carrier: "UPS", carrier_status_code: "DL" }, { items: [{ code: "x" }] }).go, false);
eq("the same number twice is one", nums({ text: "FedEx tracking 771234567890 — tracking 771234567890" }), ["771234567890:text"]);
eq("our PO numbers in a text", TM.poRefs("Re: PO-2026-1039 / PO 2026-1042 and po#2026-1031"), ["PO-2026-1039", "PO-2026-1042", "PO-2026-1031"]);

const CARDS = [
  { id: "nv_nutra", name: "NV Nutra", contacts: [{ email: "jess@nvnutra.example" }] },
  { id: "saffron", name: "Saffron Flavors & Fragrances", contacts: [{ email: "aford@saffronflavors.example" }] },
  { id: "greenfield", name: "Greenfield Associates" },
  { id: "westway", name: "WestWay Chemicals", inactive: true },
  { id: "orchid_tonghai", name: "Orchid Tonghai (Lifeline)", contacts: [{ email: "amy@fund2.example" }] },
];
eq("NV NUTRA LLC → NV Nutra", TM.vendorByName("NV NUTRA LLC", CARDS)?.id, "nv_nutra");
eq("SAFFRON FLAVORS INC → Saffron", TM.vendorByName("SAFFRON FLAVORS INC", CARDS)?.id, "saffron");
eq("a filler word alone matches nobody", TM.vendorByName("ASSOCIATES OF AMERICA", CARDS), null);
eq("an inactive card never matches", TM.vendorByName("WESTWAY CHEMICALS", CARDS), null);
eq("Amazon is nobody", TM.vendorByName("AMAZON.COM SERVICES", CARDS), null);

const POS = [{ id: "po1", po_number: "PO-2026-1039", vendor_id: "nv_nutra", status: "confirmed" }, { id: "po2", po_number: "PO-2026-1050", vendor_id: "nv_nutra", status: "sent" }];
const kind = (r) => r.kind + (r.shipment ? `:${r.shipment.id}` : "") + (r.po !== undefined ? `:${r.po?.id || "none"}` : "") + (r.reason ? ` (${r.reason})` : "");
eq("a number already on a shipment", kind(TM.placeTracking({ number: "771234567890", vendorId: "nv_nutra", shipments: [{ id: "s1", tracking_number: "7712 3456 7890", status: "in_transit" }] })), "known:s1");
eq("no supplier", kind(TM.placeTracking({ number: "1", shipments: [] })), "unmatched (No supplier matched — pick one)");
eq("their only open shipment without tracking", kind(TM.placeTracking({ number: "771234567890", vendorId: "nv_nutra", shipments: [{ id: "s1", status: "ordered", po_id: "po1" }], pos: POS })), "attach:s1");
eq("the one on the PO the email names", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", poRef: "PO-2026-1050", shipments: [{ id: "s1", status: "ordered", po_id: "po1" }, { id: "s2", status: "ordered", po_id: "po2" }], pos: POS })), "attach:s2");
eq("two open shipments, no PO named: no guess", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", shipments: [{ id: "s1", status: "ordered" }, { id: "s2", status: "shipped" }], pos: POS })), "unmatched (2 open shipments without tracking — pick one)");
eq("no shipment: a new one on the PO named", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", poRef: "PO-2026-1039", shipments: [], pos: POS })), "create:po1");
eq("two open POs, none named: no guess", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", shipments: [], pos: POS })), "unmatched (2 open POs — name the PO in the email, or add it here)");
eq("a PO that already has a shipment isn't shipped twice", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", poRef: "PO-2026-1039", shipments: [{ id: "s9", status: "received", po_id: "po1", tracking_number: "1" }], pos: POS })), "unmatched (PO-2026-1039 already has a shipment — another box of it?)");
eq("…unless Hendra places it: a shipment with no PO items", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", poRef: "PO-2026-1039", shipments: [{ id: "s9", status: "received", po_id: "po1", tracking_number: "1" }], pos: POS, force: true })), "create:none");
eq("no open PO: waits for Hendra", kind(TM.placeTracking({ number: "7", vendorId: "nv_nutra", shipments: [], pos: [] })), "unmatched (No open PO for them — add it as a shipment if it's ours)");

const LINES = [
  { code: "950", inv_code: "STEVIA-95", description: "Stevia P.E. 95%", qty: 10, unit: "kg", unit_price: 42, line_total: 420 },
  { code: "TOLLING", description: "Tolling", qty: 5000, unit: "can", unit_price: 0.4, line_total: 2000 },
];
eq("PO items: stock lines only, at the PO's cost", TM.itemsFromPo({ id: "po1", vendor_id: "nv_nutra" }, LINES), [{ code: "STEVIA-95", description: "Stevia P.E. 95%", qty: 10, unit: "kg", unit_cost: 42, sort_order: 0 }]);
eq("the co-packer's own PO is services, not stock", TM.itemsFromPo({ id: "po9", vendor_id: "good_spring" }, LINES, "good_spring"), []);
const DELIVERED = { id: "s1", status: "delivered", carrier: "FedEx", carrier_status_code: "DL", tracking_number: "771234567890", po_id: "po1" };
eq("FedEx delivered, PO open: goes in", TM.autoReceiveCheck(DELIVERED, { po: POS[0], poLines: LINES }).go, true);
eq("delivered by our own hand (no DL scan): waits", TM.autoReceiveCheck({ ...DELIVERED, carrier_status_code: null }, { po: POS[0], poLines: LINES }).go, false);
eq("an LTL truck is never received by itself", TM.autoReceiveCheck({ ...DELIVERED, carrier: "LTL (frozen)", tracking_number: null }, { po: POS[0], poLines: LINES }).go, false);
eq("PO received in Purchasing: closed, not counted twice", TM.autoReceiveCheck(DELIVERED, { po: { ...POS[0], status: "received" }, poLines: LINES }), { go: false, why: "PO-2026-1039 was received in Purchasing — the stock is already in", closeAsPo: true });
eq("nothing to receive: says so", TM.autoReceiveCheck({ ...DELIVERED, po_id: null }, {}).why, "Delivered — add its items, then Receive into inventory");
eq("Hendra's ✕ switched it off", TM.autoReceiveCheck({ ...DELIVERED, auto_receive: false }, { po: POS[0], poLines: LINES }), { go: false, why: null });
const LTL = { id: "s7", status: "delivered", carrier: "LTL (frozen)", delivered_on: "2026-10-29", po_id: "po1" };
eq("Receive on an empty LTL shipment: fills from its PO, on the day it landed", TM.receivePlan(LTL, { po: POS[0], poLines: LINES, today: "2026-11-04" }), { add: [{ code: "STEVIA-95", description: "Stevia P.E. 95%", qty: 10, unit: "kg", unit_cost: 42, sort_order: 0 }], on: "2026-10-29", why: null });
eq("Receive with items already on it: adds nothing", TM.receivePlan(LTL, { items: [{ code: "X", qty: 1 }], po: POS[0], poLines: LINES, today: "2026-11-04" }), { add: [], on: "2026-10-29", why: null });
eq("Receive before it landed: today", TM.receivePlan({ ...LTL, status: "in_transit", delivered_on: null }, { items: [{ code: "X", qty: 1 }], today: "2026-11-04" }).on, "2026-11-04");
eq("Receive with no items and no PO: says so", TM.receivePlan({ ...LTL, po_id: null }, { today: "2026-11-04" }).why, "No items and no PO — add the items with ✎ first");
eq("Receive on the co-packer's PO: nothing to stock", TM.receivePlan(LTL, { po: { ...POS[0], vendor_id: "good_spring" }, poLines: LINES, copackerId: "good_spring", today: "2026-11-04" }).why, "PO-2026-1039 has no stock lines — add the items with ✎ first");
eq("FedEx's destination as a ship-to", TM.placeLine({ city: "LAKESIDE", state: "FL", zip: "33000", country: "US" }), "LAKESIDE, FL 33000");

const M = require("../netlify/functions/_lib/tracking-mail.js");
const b64 = (s) => Buffer.from(s).toString("base64url");
const MAIL = {
  hendra: [
    { id: "m1", threadId: "t1", internalDate: String(Date.parse("2026-11-02T18:00:00Z")), payload: { headers: [{ name: "Subject", value: "PO-2026-1039 shipped" }, { name: "From", value: "Josh Scott <jess@nvnutra.example>" }], mimeType: "text/plain", body: { data: b64("Shipped FedEx Ground.\nTracking: 7712 3456 7890") } } },
    { id: "m2", threadId: "t2", internalDate: String(Date.parse("2026-11-02T19:00:00Z")), payload: { headers: [{ name: "Subject", value: "Your package is on its way" }, { name: "From", value: "FedEx <TrackingUpdates@fedex.com>" }], mimeType: "text/html", body: { data: b64('<a href="https://www.fedex.com/fedextrack/?trknbr=394800000001">Track</a>') } } },
    { id: "m3", threadId: "t3", internalDate: String(Date.parse("2026-11-02T20:00:00Z")), payload: { headers: [{ name: "Subject", value: "Order ready" }, { name: "From", value: "Dylan Young <aford@saffronflavors.example>" }], mimeType: "text/plain", body: { data: b64("Sent FedEx, tracking 3948 0000 0002") } } },
    { id: "m4", threadId: "t4", internalDate: String(Date.parse("2026-11-02T21:00:00Z")), payload: { headers: [{ name: "Subject", value: "Typo" }, { name: "From", value: "Amy <amy@fund2.example>" }], mimeType: "text/plain", body: { data: b64("FedEx tracking 3948 0000 0009") } } },
  ],
  dylan: [],
};
const queries = [];
const fakeGmail = (account) => ({ users: { messages: {
  list: async ({ q }) => { queries.push(q); return { data: { messages: MAIL[account].map((m) => ({ id: m.id })) } }; },
  get: async ({ id }) => ({ data: MAIL[account].find((m) => m.id === id) }),
} } });
const db = {
  settings: [],
  tenplus: [{ id: 3, tasks: JSON.stringify({ suppliers: CARDS }) }],
  finance_settings: [{ key: "copacker_vendor_id", txt: "good_spring" }],
  purchase_orders: [{ ...POS[0] }, { id: "po3", po_number: "PO-2026-1031", vendor_id: "saffron", status: "confirmed" }],
  po_line_items: [{ ...LINES[0], po_id: "po1", sort_order: 0 }, { ...LINES[1], po_id: "po1", sort_order: 1 }],
  shipments: [{ id: "sap1", vendor_id: "saffron", po_id: "po3", carrier: "XPO", status: "ordered", tracking_number: null }],
  shipment_items: [], tracking_finds: [], inventory_ledger: [],
};
const receives = [];
const sb = memSupabase(db, { rpc: {
  receive_shipment: ({ p_id, p_on }, d) => {
    const s = d.shipments.find((x) => x.id === p_id);
    if (s.po_id && d.inventory_ledger.filter((l) => l.source_type === "po" && l.source_id === s.po_id).reduce((a, l) => a + l.qty, 0) > 0) throw new Error("Its PO was already received in Purchasing — that stock is in");
    receives.push({ p_id, p_on, items: d.shipment_items.filter((i) => i.shipment_id === p_id).length });
    Object.assign(s, { status: "received", received_at: "now" });
    return { items: 1 };
  },
} });
const gfor = async (_sb, account) => ({ gmail: fakeGmail(account) });
const part = await M.scanMail(sb, { gmailForImpl: gfor, maxMessages: 2 });
eq("a run cut short: Hendra's first two emails, no watermark yet", [part.found.map((f) => f.message_id), part.accounts.hendra.complete, db.settings.some((r) => r.key === "ship_mail_after_hendra")], [["m1", "m2"], false, false]);
const rest = await M.scanMail(sb, { gmailForImpl: gfor });
eq("the next run reads only the rest, then sets the watermark", [rest.found.map((f) => f.message_id), rest.accounts.hendra.complete, db.settings.find((r) => r.key === "ship_mail_seen_hendra")?.value], [["m3", "m4"], true, "[]"]);
db.settings = [];
const scan = await M.scanMail(sb, { gmailForImpl: gfor });
eq("both mailboxes read; the FedEx numbers found", scan.found.map((f) => `${f.account}:${f.number}:${f.vendor?.id || "-"}`), ["hendra:771234567890:nv_nutra", "hendra:394800000001:-", "hendra:394800000002:saffron", "hendra:394800000009:orchid_tonghai"]);
eq("the search looks for FedEx, UPS and tracking mail since the last look", /^after:\d+ \(fedex OR ups OR trknbr/.test(queries[0]), true);
eq("the watermark moves once a mailbox is read through", db.settings.filter((r) => r.key.startsWith("ship_mail_after_")).map((r) => r.key).sort(), ["ship_mail_after_dylan", "ship_mail_after_hendra"]);

const READ = {
  "771234567890": { status: "in_transit", code: "IT", text: "In transit", lastScan: "MEMPHIS, TN", eta: "2026-11-05", delivered: null, shipped: "2026-11-02", detail: { shipper: { company: "NV NUTRA" }, to: { city: "LAKESIDE", state: "FL", zip: "33000" }, destination: "LAKESIDE, FL", references: [] } },
  "394800000001": { status: "in_transit", code: "IT", text: "In transit", lastScan: null, eta: null, delivered: null, detail: { shipper: { company: "AMAZON.COM" }, references: [] } },
  "394800000002": { status: "shipped", code: "PU", text: "Picked up", lastScan: "FAIRFIELD, NJ", eta: "2026-11-07", delivered: null, detail: { shipper: { company: "SAFFRON FLAVORS" }, references: [] } },
  "394800000009": { error: "TRACKING.TRACKINGNUMBER.NOTFOUND: Tracking number cannot be found." },
};
const asked = [];
const track = async (ns) => { asked.push(...ns); return Object.fromEntries(ns.map((n) => [n, READ[n]])); };
const filed = await M.fileNumbers(sb, scan.found, { track });
eq("filed: one new shipment, one attached, one ignored, one FedEx doesn't know", [filed.created, filed.attached, filed.ignored, filed.not_found], [1, 1, 1, 1]);
const np = db.shipments.find((s) => s.tracking_number === "771234567890");
eq("NV Nutra's new shipment: on its PO, FedEx's status and destination", [np.vendor_id, np.po_id, np.carrier, np.status, np.eta, np.eta_source, np.ship_to, np.ship_date], ["nv_nutra", "po1", "FedEx", "in_transit", "2026-11-05", "carrier", "LAKESIDE, FL 33000", "2026-11-02"]);
eq("…with the PO's stock lines as its items (no tolling)", db.shipment_items.filter((i) => i.shipment_id === np.id).map((i) => [i.code, i.qty, i.unit_cost]), [["STEVIA-95", 10, 42]]);
eq("…and where the number came from", np.source, 'email: Josh Scott <jess@nvnutra.example>, "PO-2026-1039 shipped", 2026-11-02');
const sap = db.shipments.find((s) => s.id === "sap1");
eq("Saffron's open shipment got the number and became FedEx", [sap.tracking_number, sap.carrier, sap.status], ["394800000002", "FedEx", "shipped"]);
eq("the finds: each number once, with what became of it", db.tracking_finds.map((f) => `${f.number}:${f.state}`).sort(), ["394800000001:ignored", "394800000002:matched", "394800000009:not_found", "771234567890:matched"]);
eq("an unknown sender's parcel is kept quiet, with FedEx's shipper", db.tracking_finds.find((f) => f.number === "394800000001").note, "Not from a supplier we know (shipper: AMAZON.COM)");
asked.length = 0;
const again = await M.fileNumbers(sb, scan.found, { track });
eq("the next look asks FedEx only about the number it didn't know yet", [asked, again.not_found], [["394800000009"], 1]);

const placed = await M.assign(sb, { number: "394800000001", vendorId: "greenfield" }, { track });
eq("placing a number by hand makes the shipment", [placed.kind, db.shipments.find((s) => s.tracking_number === "394800000001")?.vendor_id, db.tracking_finds.find((f) => f.number === "394800000001").state], ["create", "greenfield", "matched"]);

Object.assign(np, { status: "delivered", carrier_status_code: "DL", delivered_on: "2026-11-05" });
db.shipment_items = db.shipment_items.filter((i) => i.shipment_id !== np.id);
const stock = await M.autoReceive(sb);
eq("FedEx-delivered: received by itself, on the delivery day, with the PO's items", [stock.received, receives[0]?.p_id === np.id, receives[0]?.p_on, receives[0]?.items, np.received_via], [1, true, "2026-11-05", 1, "fedex"]);
const twice = { id: "s-po", vendor_id: "nv_nutra", po_id: "po1", carrier: "FedEx", tracking_number: "771200000000", status: "delivered", carrier_status_code: "DL", delivered_on: "2026-11-06" };
db.shipments.push(twice);
db.inventory_ledger.push({ source_type: "po", source_id: "po1", qty: 10 });
const closed = await M.autoReceive(sb);
eq("its PO received in Purchasing: closed as received through the PO, nothing added", [closed.closed, twice.status, twice.received_via, receives.length], [1, "received", "po", 1]);
db.shipments.push({ id: "s-bare", vendor_id: "x", carrier: "FedEx", tracking_number: "771200000001", status: "delivered", carrier_status_code: "DL" });
const bare = await M.autoReceive(sb);
eq("nothing to receive: a note on the card, still delivered", [bare.waiting, db.shipments.find((s) => s.id === "s-bare").receive_note], [1, "Delivered — add its items, then Receive into inventory"]);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
