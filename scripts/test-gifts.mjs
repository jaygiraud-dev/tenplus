#!/usr/bin/env node
import {
  statusPatch, addressStatus, giftCost, topBand, orderDetails, yourMove, peopleFrom, findPeople, linkPatch,
  parseCsv, sheetRowToGift, importPlan, reviewAskDefault, reviewState, addressText, filterGifts,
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

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nall gifts rules pass");
