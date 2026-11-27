import { dashboardStats, ledgerBalances, trackingUrl, daysToEta, isMoving, guessCarrier, liveTracked, noticeNumbers, numberTarget, manualTrackLine, shipNoticePatch } from "../src/lib/inbound.js";
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); } else console.log("ok  ", name); };
const today = new Date("2026-10-09T12:00:00");
const ships = [
  { id: "a", status: "in_transit", eta: "2026-10-15", freight_cost: 10 },
  { id: "b", status: "shipped", eta: "2026-10-05", freight_cost: 0 },
  { id: "c", status: "delivered", eta: "2026-10-01" },
  { id: "d", status: "received", eta: "2026-09-30" },
];
const items = [
  { shipment_id: "a", code: "X", description: "Hibiscus", qty: 1, unit_cost: 100 },
  { shipment_id: "b", code: "Y", description: "Ginger", qty: 80, unit_cost: 7 },
  { shipment_id: "b", code: "X", description: "Hibiscus", qty: 2, unit_cost: 100 },
  { shipment_id: "c", code: "Z", description: "Lemon", qty: 51, unit_cost: 4 },
];
const st = dashboardStats(ships, items, today);
eq("in transit counts shipped + in transit, not delivered/received", st.inTransit, 2);
eq("item lines on the way", st.itemLines, 3);
eq("distinct items on the way", st.itemNames, ["Hibiscus", "Ginger"]);
eq("value in transit = goods + freight", st.value, 100 + 10 + 560 + 200);
eq("arriving within 7 days", st.arrivingThisWeek, 1);
eq("late = ETA passed, still moving", st.late, 1);
eq("delivered, waiting to be received", st.toReceive, 1);
eq("days to ETA", daysToEta(ships[0], today), 6);
eq("received is not moving", isMoving(ships[3]), false);

const bal = ledgerBalances([
  { code: "X", kind: "receipt", qty: 2, total_cost: 210, occurred_on: "2026-10-10" },
  { code: "X", kind: "consumption", qty: -1, total_cost: 0, occurred_on: "2026-10-11" },
  { code: "Y", kind: "receipt", qty: 80, total_cost: 561, occurred_on: "2026-10-10" },
  { code: "Y", kind: "reversal", qty: -80, total_cost: -561, occurred_on: "2026-10-12" },
]);
eq("receipt then consumption at average cost", [bal.X.qty, bal.X.value, bal.X.avg_cost], [1, 105, 105]);
eq("a reversal nets a receipt to zero", [bal.Y.qty, bal.Y.value], [0, 0]);

eq("FedEx link from carrier + number", trackingUrl({ carrier: "FedEx", tracking_number: "878388720897" }), "https://www.fedex.com/fedextrack/?trknbr=878388720897");
eq("UPS link from a 1Z number", trackingUrl({ tracking_number: "1Z999AA10123456784" }), "https://www.ups.com/track?tracknum=1Z999AA10123456784");
eq("a stored URL wins", trackingUrl({ tracking_url: "https://x.example/t", carrier: "FedEx", tracking_number: "1" }), "https://x.example/t");
eq("12 digits is FedEx", guessCarrier("384112965250"), "FedEx");
eq("1Z is UPS", guessCarrier("1Z999AA10123456784"), "UPS");
eq("22 digits from 94 is USPS", guessCarrier("9400111899223197428490"), "USPS");
eq("a blank carrier still gets a FedEx link", trackingUrl({ tracking_number: "384112965250" }), "https://www.fedex.com/fedextrack/?trknbr=384112965250");

const echoG = { id: "g", vendor_id: "greenfield", carrier: "Echo (FFE, LTL frozen)", tracking_number: "69834317", status: "ordered", eta: "2026-11-17", eta_source: "estimate" };
const echoQ = { id: "q", vendor_id: "quartz", carrier: "Echo (FFE, LTL frozen)", tracking_number: "69829530", status: "ordered", eta: "2026-11-17", eta_source: "estimate" };
const fx = { id: "f", vendor_id: "nv_nutra", carrier: "FedEx", tracking_number: "879319650507", status: "shipped" };
eq("Echo gets its Track a Shipment page", trackingUrl(echoG), "https://www.echo.com/track-a-shipment");
eq("only FedEx is tracked live", [liveTracked(fx), liveTracked(echoG), liveTracked({ tracking_number: "1Z999AA10123456784" })], [true, false, false]);
eq("a notice's numbers: tracking + refs, labels and dashes off, once", noticeNumbers({ tracking_number: "BOL 69834317", refs: ["69834317", "PRO# 123-456-789", "x"] }), ["69834317", "123456789"]);
eq("numbers strip spaces and dashes", noticeNumbers({ tracking_number: "698 343-17", refs: [] }), ["69834317"]);
eq("a broker's email lands on the shipment whose BOL it names", numberTarget([echoG, echoQ, fx], { tracking_number: "69834317", refs: [] })?.id, "g");
eq("an email naming two of our loads updates neither", numberTarget([echoG, echoQ], { tracking_number: "69834317", refs: ["69829530"] }), null);
eq("a number we don't have matches nothing", numberTarget([echoG, echoQ], { tracking_number: "11112222", refs: [] }), null);
eq("no number, no target", numberTarget([echoG], { tracking_number: "", refs: [] }), null);
eq("received shipments are never matched", numberTarget([{ ...echoG, status: "received" }], { tracking_number: "69834317", refs: [] }), null);
eq("Echo picked up → shipped, with its ETA", shipNoticePatch(echoG, { status: "shipped", ship_date: "2026-11-11", eta: "2026-11-16", carrier: "FFE", tracking_number: "69834317", refs: [] }, new Date("2026-11-11T12:00:00")), { ship_date: "2026-11-11", eta: "2026-11-16", eta_source: "vendor", status: "shipped" });
eq("/brief line for an Echo load", manualTrackLine(echoG), "greenfield Echo (FFE, LTL frozen) #69834317: Ordered, ETA 2026-11-17 (estimate) — check https://www.echo.com/track-a-shipment");
eq("/brief says nothing for FedEx or a closed shipment", [manualTrackLine(fx), manualTrackLine({ ...echoG, status: "received" })], [null, null]);
eq("/brief: an order not shipped with no number has nothing to look up", manualTrackLine({ vendor_id: "x", carrier: "LTL", status: "ordered", eta: "2026-11-13" }), null);
eq("/brief: shipped with no number yet", manualTrackLine({ vendor_id: "x", carrier: "UPS", status: "shipped" }), "x UPS (no tracking number yet): Shipped");
console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
