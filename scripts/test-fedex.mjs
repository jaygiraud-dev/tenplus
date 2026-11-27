import { createRequire } from "node:module";
import Module from "node:module";
import { memSupabase } from "./mem-supabase.mjs";
const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };

const fx = require("../netlify/functions/_lib/fedex-track.js");
const RESPONSE = { output: { completeTrackResults: [
  { trackingNumber: "878388720897", trackResults: [{
    latestStatusDetail: { code: "IT", derivedCode: "IT", statusByLocale: "In transit", description: "In transit", scanLocation: { city: "MEMPHIS", stateOrProvinceCode: "TN", countryCode: "US" } },
    dateAndTimes: [{ type: "ESTIMATED_DELIVERY", dateTime: "2026-10-14T00:00:00-06:00" }, { type: "SHIP", dateTime: "2026-10-08T00:00:00-04:00" }],
  }] },
  { trackingNumber: "111", trackResults: [{
    latestStatusDetail: { code: "DL", statusByLocale: "Delivered", scanLocation: { city: "RIVERTON", stateOrProvinceCode: "CO", countryCode: "US" } },
    dateAndTimes: [{ type: "ACTUAL_DELIVERY", dateTime: "2026-10-12T10:31:00-06:00" }],
  }] },
  { trackingNumber: "222", trackResults: [{ error: { code: "TRACKING.TRACKINGNUMBER.NOTFOUND", message: "Tracking number cannot be found." } }] },
] } };
const read = fx.readResponse(RESPONSE);
const it = read["878388720897"];
eq("in transit: status, FedEx's words, last scan, ETA, ship date", [it.status, it.code, it.text, it.lastScan, it.eta, it.delivered, it.shipped], ["in_transit", "IT", "In transit", "MEMPHIS, TN", "2026-10-14", null, "2026-10-08"]);
eq("delivered: actual delivery date is the ETA and the delivered date", [read["111"].status, read["111"].eta, read["111"].delivered], ["delivered", "2026-10-12", "2026-10-12"]);
eq("not found comes back as an error", read["222"].error, "TRACKING.TRACKINGNUMBER.NOTFOUND: Tracking number cannot be found.");
eq("a window when there's no estimated date", fx.readResult({ latestStatusDetail: { code: "PU" }, estimatedDeliveryTimeWindow: { window: { begins: "2026-10-13", ends: "2026-10-15T20:00:00" } } }).eta, "2026-10-15");
eq("stages only move forward", fx.nextStatus("out_for_delivery", "in_transit"), "out_for_delivery");
eq("an exception shows before delivery", fx.nextStatus("in_transit", "exception"), "exception");
eq("recovering from an exception", fx.nextStatus("exception", "in_transit"), "in_transit");
eq("received is ours — never changed", fx.nextStatus("received", "delivered"), "received");
eq("FedEx can't cancel our record", fx.nextStatus("in_transit", "cancelled"), "in_transit");

const D = fx.readDetail({
  serviceDetail: { description: "FedEx Ground" },
  packageDetails: { count: "2", weightAndDimensions: { weight: [{ value: "22.0", unit: "LB" }] }, packagingDescription: { description: "Your Packaging" } },
  shipperInformation: { contact: { companyName: "NV NUTRA" }, address: { city: "GARDINA", stateOrProvinceCode: "CA", countryCode: "US" } },
  recipientInformation: { address: { city: "LAKESIDE", stateOrProvinceCode: "FL", postalCode: "33000", countryCode: "US" } },
  dateAndTimes: [{ type: "SHIP", dateTime: "2026-11-02T00:00:00-08:00" }, { type: "ACTUAL_DELIVERY", dateTime: "2026-11-05T10:31:00-05:00" }],
  deliveryDetails: { receivedByName: "M.KANE", locationDescription: "SHIPPING/RECEIVING" },
  additionalTrackingInfo: { packageIdentifiers: [{ type: "PURCHASE_ORDER", values: ["PO-2026-1039"] }, { type: "CUSTOMER_REFERENCE", values: ["73029"] }] },
  scanEvents: [
    { date: "2026-11-02T17:00:00-08:00", eventDescription: "Picked up", scanLocation: { city: "GARDINA", stateOrProvinceCode: "CA" }, derivedStatusCode: "PU" },
    { date: "2026-11-05T10:31:00-05:00", eventDescription: "Delivered", scanLocation: { city: "LAKESIDE", stateOrProvinceCode: "FL" }, derivedStatusCode: "DL" },
  ],
});
eq("details: service, pieces, weight, shipper, destination, signed by", [D.service, D.pieces, D.weight, D.shipper.company, D.shipper.place, D.destination, D.receivedBy, D.deliveredTo], ["FedEx Ground", 2, "22.0 lb", "NV NUTRA", "GARDINA, CA", "LAKESIDE, FL", "M.KANE", "Shipping/Receiving"]);
eq("details: the references a shipper typed (a PO number)", D.references, [{ type: "purchase order", value: "PO-2026-1039" }, { type: "customer reference", value: "73029" }]);
eq("details: every scan, newest first", D.events.map((e) => `${e.code} ${e.place}`), ["DL LAKESIDE, FL", "PU GARDINA, CA"]);
eq("a reading's patch carries the details and fills an empty ship date", (() => { const p = fx.shipmentPatch({ status: "shipped", carrier: "FedEx", ship_date: null }, { ...it, detail: D }, "T"); return [p.status, p.ship_date, p.tracking_detail.service]; })(), ["in_transit", "2026-10-08", "FedEx Ground"]);

const SHIPS = [
  { id: "s1", carrier: "FedEx", tracking_number: "878388720897", status: "in_transit", eta: "2026-10-15", eta_source: "estimate", delivered_on: null },
  { id: "s2", carrier: "FedEx", tracking_number: "111", status: "in_transit", eta: null, delivered_on: null },
  { id: "s3", carrier: "FedEx", tracking_number: "222", status: "shipped", eta: null, delivered_on: null },
  { id: "s4", carrier: "UPS", tracking_number: "1Z", status: "shipped" },
  { id: "s5", carrier: null, tracking_number: "384112965250", status: "shipped", eta: "2026-10-16", delivered_on: null },
];
const db = { shipments: SHIPS, settings: [], tenplus: [], tracking_finds: [], shipment_items: [], purchase_orders: [], po_line_items: [], inventory_ledger: [] };
const updates = [];
const mem = memSupabase(db);
const supabaseStub = { createClient: () => ({ ...mem, from: (t) => {
  const q = mem.from(t);
  if (t !== "shipments") return q;
  const update = q.update;
  q.update = (p) => { const r = update(p); const eq0 = r.eq; r.eq = (c, v) => { updates.push({ id: v, ...p }); return eq0(c, v); }; return r; };
  return q;
} }) };
const realLoad = Module._load;
Module._load = function (req, ...rest) { if (req === "@supabase/supabase-js") return supabaseStub; return realLoad.call(this, req, ...rest); };
const handler = require("../netlify/functions/fedex-track.js").handler;
Module._load = realLoad;
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push(String(url));
  if (String(url).endsWith("/oauth/token")) return { ok: true, status: 200, json: async () => ({ access_token: "t" }) };
  return { ok: true, status: 200, json: async () => RESPONSE };
};
process.env.SUPABASE_SERVICE_KEY = "svc-key"; process.env.SUPABASE_URL = "https://x.supabase.co";
const post = (headers, body = {}) => handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });
eq("no credential → 401", (await post({})).statusCode, 401);
delete process.env.FEDEX_API_KEY; delete process.env.FEDEX_SECRET_KEY;
eq("no FedEx keys → 503, nothing called", [(await post({ authorization: "Bearer svc-key" })).statusCode, calls.length], [503, 0]);
process.env.FEDEX_API_KEY = "k"; process.env.FEDEX_SECRET_KEY = "s";
const r = await post({ authorization: "Bearer svc-key" });
const b = JSON.parse(r.body);
eq("checks the FedEx and UPS shipments, incl. a blank carrier with a FedEx number", [r.statusCode, b.checked, b.updated, b.failed], [200, 5, 2, 3]);
eq("a UPS shipment with no UPS keys set says so on its card (FedEx still runs)", updates.find((u) => u.id === "s4")?.tracking_error, "UPS tracking isn't set up — add UPS_CLIENT_ID and UPS_CLIENT_SECRET in Netlify's environment settings");
eq("the email step ran (no Gmail connected here: each mailbox says so)", Object.keys(b.mail.accounts).sort(), ["dylan", "hendra"]);
eq("one token + one track call", calls.map((u) => u.replace("https://apis.fedex.com", "")), ["/oauth/token", "/track/v1/trackingnumbers"]);
const u1 = updates.find((u) => u.id === "s1");
eq("writes FedEx's ETA as the carrier's", [u1.eta, u1.eta_source, u1.status, u1.last_scan], ["2026-10-14", "carrier", "in_transit", "MEMPHIS, TN"]);
const u2 = updates.find((u) => u.id === "s2");
eq("delivered: stage + delivered date", [u2.status, u2.delivered_on], ["delivered", "2026-10-12"]);
eq("a lookup error is kept on the shipment", updates.find((u) => u.id === "s3").tracking_error, "TRACKING.TRACKINGNUMBER.NOTFOUND: Tracking number cannot be found.");
eq("a blank-carrier FedEx number is looked up (and kept as not found here)", updates.find((u) => u.id === "s5")?.tracking_error, "Not in FedEx's answer");
updates.length = 0;
globalThis.fetch = async (url) => (String(url).endsWith("/oauth/token")
  ? { ok: false, status: 401, json: async () => ({ errors: [{ message: "The given client credentials were not valid." }] }) }
  : { ok: true, status: 200, json: async () => RESPONSE });
const bad = await post({ authorization: "Bearer svc-key" });
eq("FedEx refuses the keys: every FedEx shipment says why, the others go on", [bad.statusCode, updates.length, updates.filter((u) => /FedEx sign-in failed \(401\)/.test(u.tracking_error || "")).map((u) => u.id).sort()], [200, 5, ["s1", "s2", "s3", "s5"]]);
globalThis.fetch = async (url) => (String(url).endsWith("/oauth/token") ? { ok: true, status: 200, json: async () => ({ access_token: "t" }) } : { ok: true, status: 200, json: async () => RESPONSE });
updates.length = 0;
const t = await handler({ httpMethod: "POST", headers: { "x-nf-event": "schedule" }, body: JSON.stringify({ next_run: "x", shipment_ids: ["s1"] }) });
eq("a schedule tick runs the whole job and gets counts only", [t.statusCode, Object.keys(JSON.parse(t.body)).sort()], [200, ["added", "checked", "failed", "found", "received", "updated"]]);
console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
