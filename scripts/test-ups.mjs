#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };

const ups = require("../netlify/functions/_lib/ups-track.js");
const carriers = require("../netlify/functions/_lib/carrier-track.js");

const ATTEMPTED = { trackResponse: { shipment: [{ inquiryNumber: "1Z7842XX0313489137", package: [{
  trackingNumber: "1Z7842XX0313489137",
  deliveryDate: [{ type: "SDD", date: "20261112" }, { type: "RDD", date: "20261118" }],
  deliveryTime: { type: "EOD", startTime: "", endTime: "190000" },
  activity: [
    { location: { address: { city: "LAKESIDE", stateProvince: "FL", countryCode: "US" } }, status: { type: "X", description: "THE RECEIVER WAS NOT AVAILABLE FOR DELIVERY. WE'LL MAKE A SECOND ATTEMPT THE NEXT BUSINESS DAY.", code: "48" }, date: "20261117", time: "143000" },
    { location: { address: { city: "LAKESIDE", stateProvince: "FL", countryCode: "US" } }, status: { type: "I", description: "Out For Delivery Today", code: "OT" }, date: "20261117", time: "081500" },
    { location: { address: { city: "ROSWELL", stateProvince: "GA", countryCode: "US" } }, status: { type: "I", description: "Departed from Facility", code: "DP" }, date: "20261113", time: "020000" },
    { location: { address: { city: "MONROE", stateProvince: "NC", countryCode: "US" } }, status: { type: "P", description: "Pickup Scan", code: "PU" }, date: "20261111", time: "170000" },
    { location: { address: { countryCode: "US" } }, status: { type: "M", description: "Shipper created a label, UPS has not received the package yet.", code: "MP" }, date: "20261111", time: "090000" },
  ],
  currentStatus: { description: "Delivery Attempted", code: "048", type: "X" },
  packageAddress: [{ type: "ORIGIN", name: "FINTONS AMERICAS", address: { city: "MONROE", stateProvince: "NC", countryCode: "US" } }, { type: "DESTINATION", name: "GOOD SPRING BEV CO", address: { city: "LAKESIDE", stateProvince: "FL", postalCode: "33000", countryCode: "US" } }],
  weight: { unitOfMeasurement: "LBS", weight: "24.00" },
  service: { code: "003", description: "UPS Ground" },
  referenceNumber: [{ type: "SHIPMENT", number: "PO-2026-1055" }],
  packageCount: 1,
}] }] } };
const r = ups.readResponse(ATTEMPTED, "1Z7842XX0313489137");
eq("a missed delivery reads as an exception, in UPS's words", [r.status, r.code, r.text], ["exception", "X", "Delivery Attempted"]);
eq("the rescheduled day is the ETA; nothing delivered yet", [r.eta, r.delivered, r.shipped], ["2026-11-18", null, "2026-11-11"]);
eq("last scan, shipper, destination, service, weight, references", [r.lastScan, r.detail.shipper.company, r.detail.destination, r.detail.service, r.detail.weight, r.detail.references], ["Lakeside, FL", "FINTONS AMERICAS", "Lakeside, FL", "UPS Ground", "24 lbs", [{ type: "shipment", value: "PO-2026-1055" }]]);
eq("every scan newest first, the attempt counted", [r.detail.events.length, r.detail.events[0].at, r.detail.events[0].code, r.detail.attempts], [5, "2026-11-17T14:30:00", "X", 1]);

const DELIVERED = JSON.parse(JSON.stringify(ATTEMPTED));
const p = DELIVERED.trackResponse.shipment[0].package[0];
p.deliveryDate = [{ type: "DEL", date: "20261118" }];
p.deliveryTime = { type: "DEL", endTime: "101200" };
p.currentStatus = { description: "Delivered", code: "011", type: "D" };
p.activity.unshift({ location: { address: { city: "LAKESIDE", stateProvince: "FL", countryCode: "US" } }, status: { type: "D", description: "DELIVERED", code: "KB" }, date: "20261118", time: "101200" });
p.deliveryInformation = { receivedBy: "MIKE", location: "Dock" };
const d = ups.readResponse(DELIVERED, "1Z7842XX0313489137");
eq("delivered: stage, code D, delivery date, who signed", [d.status, d.code, d.delivered, d.eta, d.detail.receivedBy, d.detail.deliveredTo], ["delivered", "D", "2026-11-18", "2026-11-18", "MIKE", "Dock"]);
eq("label created only: no stage change", ups.statusFor("M", "Shipper created a label"), null);
eq("out for delivery said in words", ups.statusFor("I", "Out For Delivery Today"), "out_for_delivery");
eq("a number UPS doesn't know", ups.readResponse({ trackResponse: { shipment: [{ inquiryNumber: "1Z0", warnings: [{ code: "TW0001", message: "Tracking Information Not Found" }] }] } }, "1Z0").error, "TW0001: Tracking Information Not Found");
eq("an error answer", ups.readResponse({ response: { errors: [{ code: "151018", message: "Invalid tracking number" }] } }, "x").error, "151018: Invalid tracking number");

const patch = ups.shipmentPatch({ status: "shipped", carrier: "UPS", tracking_number: "1Z7842XX0313489137", ship_date: null, delivered_on: null }, d, "2026-11-18T18:00:00Z");
eq("the patch moves it to delivered with the carrier's dates", [patch.status, patch.eta, patch.eta_source, patch.delivered_on, patch.ship_date, patch.carrier_status_code], ["delivered", "2026-11-18", "carrier", "2026-11-18", "2026-11-11", "D"]);

process.env.UPS_CLIENT_ID = "id"; process.env.UPS_CLIENT_SECRET = "secret";
const calls = [];
const fake = async (url, init = {}) => {
  calls.push({ url: String(url).replace("https://onlinetools.ups.com", ""), auth: init.headers?.Authorization, src: init.headers?.transactionSrc });
  if (String(url).includes("/oauth/token")) return { ok: true, status: 200, json: async () => ({ access_token: "tok" }) };
  if (String(url).includes("1Z999AA10123456784")) return { ok: false, status: 404, json: async () => ({ response: { errors: [{ code: "151044", message: "No tracking information available" }] } }) };
  return { ok: true, status: 200, json: async () => ATTEMPTED };
};
const got = await ups.track(["1Z 7842 XX03 1348 9137", "1Z999AA10123456784"], fake);
eq("token with Basic auth, then one GET per number", calls.map((c) => [c.url.split("?")[0], c.auth?.split(" ")[0]]), [["/security/v1/oauth/token", "Basic"], ["/api/track/v1/details/1Z7842XX0313489137", "Bearer"], ["/api/track/v1/details/1Z999AA10123456784", "Bearer"]]);
eq("a 404 is that number's error, not the whole call's", [got["1Z7842XX0313489137"].status, got["1Z999AA10123456784"].error], ["exception", "151044: No tracking information available"]);

delete process.env.FEDEX_API_KEY; delete process.env.FEDEX_SECRET_KEY;
const both = await carriers.track(["771234567890", "1Z7842XX0313489137", "123"], { UPS: { configured: () => true, track: async (ns) => Object.fromEntries(ns.map((n) => [n, { status: "in_transit" }])) } });
eq("FedEx without keys says so; UPS is asked; a number nobody owns is skipped", [both["771234567890"].error, both["1Z7842XX0313489137"].status, both["1Z7842XX0313489137"].carrier, "123" in both],
  ["FedEx tracking isn't set up — add FEDEX_API_KEY and FEDEX_SECRET_KEY in Netlify's environment settings", "in_transit", "UPS", false]);
const down = await carriers.track([{ number: "1Z7842XX0313489137", carrier: "UPS" }], { UPS: { configured: () => true, track: async () => { throw new Error("UPS sign-in failed (401): bad"); } } });
eq("a carrier that fails as a whole: each of its numbers carries the error", down["1Z7842XX0313489137"].error, "UPS sign-in failed (401): bad");

const { liveTracked } = await import("../src/lib/inbound.js");
eq("UPS: live once read without an error; FedEx always", [
  liveTracked({ carrier: "UPS", tracking_number: "1Z7842XX0313489137" }),
  liveTracked({ carrier: "UPS", tracking_number: "1Z7842XX0313489137", tracked_at: "2026-11-17", tracking_error: "UPS tracking isn't set up" }),
  liveTracked({ carrier: "UPS", tracking_number: "1Z7842XX0313489137", tracked_at: "2026-11-17" }),
  liveTracked({ carrier: "FedEx", tracking_number: "771234567890" }),
], [false, false, true, true]);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nups: all passing");
