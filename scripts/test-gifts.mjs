#!/usr/bin/env node
import {
  statusPatch, addressStatus, giftCost, topBand, orderDetails, yourMove, peopleFrom, findPeople, linkPatch,
  parseCsv, sheetRowToGift, importPlan, reviewAskDefault, reviewState, addressText, filterGifts,
  orderMatchPlan, orderStatus, reviewQueue, orderMoves, firstName, readReviewStatus,
} from "../src/lib/gifts.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const throws = (name, fn, re) => { try { fn(); fails++; console.log("FAIL", name, "(no error)"); } catch (e) { if (re.test(e.message)) console.log("ok  ", name); else { fails++; console.log("FAIL", name, e.message); } } };

const addr = { address1: "6004 Golden Hive Ct", city: "Eastvale", state: "CA", zip: "92880", country: "US" };

throws("Ready to order needs a full address", () => statusPatch({ status: "need_address" }, "ready_to_order"), /address/);
eq("Ready to order with an address", statusPatch({ status: "need_address", ...addr }, "ready_to_order", { by: "dylan" }), { status: "ready_to_order", status_why: null, updated_by: "dylan" });
throws("Shipped needs a ship date", () => statusPatch({ status: "order_created", ...addr }, "shipped"), /ship date/);
eq("Shipped with a ship date", statusPatch({ status: "order_created", ...addr }, "shipped", { ship_date: "2026-12-12" }).ship_date, "2026-12-12");
throws("Delivered needs a delivery date", () => statusPatch({ status: "shipped", ship_date: "2026-12-12", ...addr }, "delivered"), /delivery date/);
throws("an ordered gift back to Idea needs a why", () => statusPatch({ status: "order_created", ...addr }, "idea"), /why/);
eq("same status is no move", statusPatch({ status: "idea" }, "idea"), null);
eq("an address moves Need address to Ready to order", addressStatus({ status: "need_address", ...addr }), "ready_to_order");
eq("losing the address moves it back", addressStatus({ status: "ready_to_order", address1: "" }), "need_address");
eq("an ordered gift stays put", addressStatus({ status: "order_created" }), "order_created");

eq("a 4-pack costs 4 cans at $2 + postage", giftCost({ pack: "4-pack" }, { "4-pack": 5.47 }), { product: 8, shipping: 5.47, total: 13.47 });
eq("a typed cost wins", giftCost({ pack: "4-pack", cost_product: 0, cost_shipping: 9 }).total, 9);
const band = topBand([
  { status: "idea", pack: "4-pack", cost_product: 8, cost_shipping: 5.47, review_ask_ok: true },
  { status: "ready_to_order", pack: "4-pack", cost_product: 8, cost_shipping: 5.47, review_ask_ok: true },
  { status: "delivered", pack: "4-pack", cost_product: 8, cost_shipping: 5.47, review_ask_ok: false, review_received_at: "2026-12-20" },
]);
eq("cost to date leaves out Ideas, forecast counts them", [band.cost, band.forecast], [26.94, 40.41]);
eq("band counts", [band.total, band.ready, band.shipped, band.received], [3, 1, 1, 1]);

eq("order details to copy into Shopify", orderDetails({ name: "Pia Fonte", ...addr, pack: "4-pack", gift_note: "Merry Christmas!" }), "Pia Fonte\n6004 Golden Hive Ct\nEastvale, CA 92880\nPack: 4-pack\nGift note: Merry Christmas!");
eq("address text", addressText({ ...addr, address2: "Unit 2" }), "6004 Golden Hive Ct, Unit 2, Eastvale, CA 92880");

const mv = yourMove([
  { id: "a", name: "Donna", status: "need_address" },
  { id: "b", name: "Pia", status: "ready_to_order", ...addr },
  { id: "c", name: "Moe", status: "need_address", country: "CA" },
  { id: "d", name: "Old", status: "delivered", delivered_at: "2026-12-01T00:00:00Z", review_ask_ok: true },
], { today: "2026-12-30T00:00:00Z" });
eq("Your move: need address, ready to order, outside the US, no review ask", mv.map((m) => [m.key, m.ids.length]), [["need_address", 2], ["ready_to_order", 1], ["not_us", 1], ["no_review", 1]]);

const people = peopleFrom({
  creators: [{ id: "c1", name: "Pia Fonte", handle: "piafonte", stage: "shortlist" }, { id: "c2", name: "Gone", stage: "dropped" }],
  press: [{ id: "p1", contact: "Donna Lee", outlet: "LMGPR", email: "donna@pr.example" }],
  accounts: [{ id: "a1", name: "Hush", contact_name: "via Don Hayes", city: "Tampa", state: "FL" }],
  gifts: [{ id: "g1", name: "Pia Fonte", creator_id: "c1" }, { id: "g2", name: "Dr Gary Fox", recipient_type: "friend_family" }],
});
eq("dropped creators and linked gifts aren't offered", people.map((p) => p.kind + ":" + p.name), ["creator:Pia Fonte", "press:Donna Lee", "retailer:Hush", "gift:Dr Gary Fox"]);
eq("Find the person: Pia is the creator", findPeople("pia", people).map((p) => p.kind), ["creator"]);
eq("Find by email", findPeople("donna@pr", people).map((p) => p.name), ["Donna Lee"]);
eq("one human once: same email across records keeps the creator", findPeople("sam", peopleFrom({ creators: [{ id: "c", name: "Sam A", email: "s@x.com" }], gifts: [{ id: "g", name: "Sam A", email: "s@x.com" }] })).map((p) => p.kind), ["creator"]);
eq("a creator link", linkPatch(people[0]), { recipient_type: "creator", creator_id: "c1", name: "Pia Fonte", email: null, phone: null });

eq("family aren't asked for a review", [reviewAskDefault("Dylan's mum"), reviewAskDefault("Hendra's brother"), reviewAskDefault("LMGPR")], [false, false, true]);
eq("review state", [reviewState({ status: "shipped", review_ask_ok: true }), reviewState({ review_ask_ok: false }), reviewState({ review_received_at: "x" })], ["To ask", "Not asking", "Review in"]);
eq("filter by type and search", filterGifts([{ name: "A", recipient_type: "creator" }, { name: "B", recipient_type: "press" }], { type: "press" }).map((g) => g.name), ["B"]);

const csv = `"Name","Added by","How we know them","Email","Phone","Street address","Apt / unit","City","State","ZIP","Country","Pack","Gift note (printed in the box)","Review ask OK?","Status","Shopify order #","Ship date","On Klaviyo review list?","Notes"
"Donna","Dylan","LMGPR","","","","","","","","","","","","Need address","","","","Need last name, email and address"
"Pia Fonte","Dylan","","","","6004 Golden Hive Ct","","Eastvale","CA","92880","USA","","","","Ready to order","","","","Need an email for the review ask"
"Dylan, ""the boss""","Hendra","Hendra's sister","a@b.com","","","","","","","","8-pack","","","Shipped","1042","12/12/2026","Yes",""`;
const rows = parseCsv(csv);
eq("csv: rows and quoted commas", [rows.length, rows[2].Name], [3, 'Dylan, "the boss"']);
const pia = sheetRowToGift(rows[1]);
eq("every column has a home", [pia.name, pia.added_by, pia.address1, pia.city, pia.state, pia.zip, pia.country, pia.pack, pia.status, pia.notes, pia.review_ask_ok], ["Pia Fonte", "Dylan", "6004 Golden Hive Ct", "Eastvale", "CA", "92880", "USA", "4-pack", "ready_to_order", "Need an email for the review ask", true]);
const dylan = sheetRowToGift(rows[2]);
eq("a shipped row without an address is kept, at the status the OS allows, with a note", [dylan.status, dylan.pack, dylan.ship_date, dylan.shopify_order_name, !!dylan.klaviyo_added_at, dylan.review_ask_ok, /address/.test(dylan.notes)], ["need_address", "8-pack", "2026-12-12", "1042", true, false, true]);
const plan = importPlan(rows, { existing: [{ name: "Donna", campaign_id: "x" }], people, campaignId: "x" });
eq("import: Donna is in already, Pia links to her creator card", [plan.add.map((g) => g.name), plan.skip.length, plan.add[0].creator_id, plan.add[0].recipient_type], [["Pia Fonte", 'Dylan, "the boss"'], 1, "c1", "creator"]);

const H = "a".repeat(32), H2 = "b".repeat(32);
const ord = (id, name, x = {}) => ({ id, name, created_at: "2026-12-14T10:00:00Z", subtotal_price: 0, cancelled_at: null, test: false, email_hash: null, shipped_at: null, delivered_at: null, ...x });
const gft = (id, x = {}) => ({ id, name: id, status: "ready_to_order", created_at: "2026-12-10T00:00:00Z", ...addr, ...x });
eq("order status from its dates", [orderStatus(ord(1, "#1")), orderStatus(ord(1, "#1", { shipped_at: "x" })), orderStatus(ord(1, "#1", { shipped_at: "x", delivered_at: "y" }))], ["order_created", "shipped", "delivered"]);
let mp = orderMatchPlan([gft("pia", { email_hash: H })], [ord(1042, "#1042", { email_hash: H })]);
eq("an email match: the order, Order created, matched by email", mp.updates.map((u) => [u.id, u.patch.shopify_order_id, u.patch.shopify_order_name, u.patch.matched_via, u.patch.status]), [["pia", 1042, "#1042", "email", "order_created"]]);
mp = orderMatchPlan([gft("pia", { email_hash: H })], [ord(1042, "#1042", { email_hash: H, shipped_at: "2026-12-15T18:00:00Z", delivered_at: "2026-12-18T20:00:00Z" })]);
eq("a delivered order jumps straight to Delivered with both dates", [mp.updates[0].patch.status, mp.updates[0].patch.ship_date, mp.updates[0].patch.delivered_at], ["delivered", "2026-12-15", "2026-12-18T20:00:00Z"]);
mp = orderMatchPlan([gft("pia", { email_hash: H })], [ord(1042, "#1042", { email_hash: H, subtotal_price: 29.96 })]);
eq("a paid order is never a gift", [mp.updates.length, mp.unlinked.length], [0, 0]);
mp = orderMatchPlan([gft("pia", { email_hash: H })], [ord(1042, "#1042", { email_hash: H, cancelled_at: "x" })]);
eq("a cancelled order is never matched", mp.updates.length, 0);
mp = orderMatchPlan([gft("pia", { email_hash: H, created_at: "2027-03-01T00:00:00Z" })], [ord(1042, "#1042", { email_hash: H })]);
eq("an old free order (before the window) doesn't match a new gift", mp.updates.length, 0);
mp = orderMatchPlan([gft("don", { shopify_order_name: "1050", status: "order_created", matched_via: "manual" })], [ord(1050, "#1050", { shipped_at: "2026-12-16T00:00:00Z" })]);
eq("a typed order number: linked and moved to Shipped", [mp.updates[0].patch.shopify_order_id, mp.updates[0].patch.status, mp.updates[0].patch.matched_via], [1050, "shipped", undefined]);
mp = orderMatchPlan([gft("a", { email_hash: H }), gft("b", { email_hash: H, shopify_order_name: "#7" })], [ord(7, "#7", { email_hash: H }), ord(8, "#8", { email_hash: H })]);
eq("a typed number keeps its order; the email match takes the other", mp.updates.map((u) => [u.id, u.patch.shopify_order_id]).sort(), [["a", 8], ["b", 7]]);
mp = orderMatchPlan([gft("pia", { status: "delivered", shopify_order_id: 1042, shopify_order_name: "#1042", ship_date: "2026-12-15", delivered_at: "x" })], [ord(1042, "#1042", { shipped_at: "2026-12-15T00:00:00Z" })]);
eq("never backwards: a delivered gift stays delivered", mp.updates.length, 0);
mp = orderMatchPlan([gft("no-addr", { status: "order_created", shopify_order_name: "#9", address1: "" })], [ord(9, "#9", { shipped_at: "2026-12-15T00:00:00Z" })]);
eq("no address: the order is linked, the status left for a person", [mp.updates[0].patch.shopify_order_id, mp.updates[0].patch.status, mp.updates[0].patch.ship_date], [9, undefined, "2026-12-15"]);
mp = orderMatchPlan([gft("pia", { email_hash: H })], [ord(1042, "#1042", { email_hash: H2 }), ord(1043, "#1043", { email_hash: H })]);
eq("another free order on no gift is listed", mp.unlinked.map((o) => o.name), ["#1042"]);

const shipped = (id, x = {}) => ({ id, name: id, status: "shipped", review_ask_ok: true, email: `${id}@x.com`, ...x });
eq("review queue: shipped, OK to ask, an email, not added yet", reviewQueue([shipped("a"), shipped("b", { review_ask_ok: false }), shipped("c", { email: "" }), shipped("d", { klaviyo_added_at: "x" }), shipped("e", { status: "order_created" }), shipped("f", { status: "delivered" })]).map((g) => g.id), ["a", "f"]);
eq("first name for the email", [firstName("Dr Gary Fox"), firstName("Pia Fonte"), firstName("")], ["Gary", "Pia", ""]);
eq("review status reads from settings", [readReviewStatus('{"state":"no_key","waiting":2}').state, readReviewStatus("nope"), readReviewStatus(null)], ["no_key", null, null]);
const om = orderMoves([shipped("a"), { id: "t", name: "Tom", status: "order_created", shopify_order_name: "#77", status_at: "2026-12-01T00:00:00Z" }], { unlinked: [ord(5, "#5")], review: { state: "no_key" }, today: "2026-12-10T00:00:00Z" });
eq("Your move: unlinked orders, order not found, add to Klaviyo by hand", om.map((m) => m.key), ["unlinked_orders", "order_not_found", "review_by_hand"]);
eq("flow not live: they wait, nothing to do by hand", orderMoves([shipped("a")], { review: { state: "flow_not_live" } }).map((m) => m.key), ["review_waiting"]);
eq("the key works and the flow is live: nothing to do", orderMoves([shipped("a")], { review: { state: "ok" } }).length, 0);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nall gifts rules pass");
