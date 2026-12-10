#!/usr/bin/env node
import {
  addLine, editLine, toggleLine, removeLine, doneCount, addEvent, editEvent, nextEvent, codeResults, dropRow,
  dropCans, sponsorBand, screenBand, yourMove, stagePatch, isSponsorCampaign,
} from "../src/lib/sponsors.js";
import { linkedTo } from "../src/lib/gifts.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const throws = (name, fn, re) => { try { fn(); fails++; console.log("FAIL", name, "(no error)"); } catch (e) { if (re.test(e.message)) console.log("ok  ", name); else { fails++; console.log("FAIL", name, e.message); } } };

let l = addLine([], "Decal on his trailer", "a");
l = addLine(l, "  ", "x");
eq("blank line isn't added", l.length, 1);
l = addLine(l, "Tags @wearetenplus", "b");
l = toggleLine(l, "a", "2026-12-07T00:00:00Z");
eq("tick sets done + when", [l[0].done, l[0].done_at], [true, "2026-12-07T00:00:00Z"]);
eq("count", doneCount(l), { done: 1, of: 2 });
eq("untick clears when", toggleLine(l, "a")[0].done_at, null);
eq("edit", editLine(l, "b", "Tags us on race days")[1].text, "Tags us on race days");
eq("emptying a line removes it", editLine(l, "b", " ").length, 1);
eq("remove", removeLine(l, "a").map((x) => x.id), ["b"]);

let ev = addEvent([], { name: "Maxton Mile", start: "2027-06-05", end: "2027-06-06" }, "m");
ev = addEvent(ev, { name: "Arkansas Mile", start: "2027-05-01", end: "2027-05-02" }, "a");
ev = addEvent(ev, { name: "Loring" }, "l");
eq("events sort by date, undated last", ev.map((e) => e.id), ["a", "m", "l"]);
eq("next event", nextEvent(ev, "2027-05-02").id, "a");
eq("next after one ends", nextEvent(ev, "2027-05-03").id, "m");
eq("none left", nextEvent(ev, "2027-07-01"), null);
eq("edit an event", editEvent(ev, "l", { start: "2027-04-01" })[0].id, "l");

const orders = [
  { id: 1, discount_codes: ["dooley15"], subtotal_price: 89.88 },
  { id: 2, discount_codes: ["DOOLEY15"], subtotal_price: 29.96, cancelled_at: "2027-01-02" },
  { id: 3, discount_codes: ["OTHER"], subtotal_price: 50 },
  { id: 4, discount_codes: ["DOOLEY15"], subtotal_price: 29.96, test: true },
  { id: 5, discount_codes: ["DOOLEY15 "], subtotal_price: 10.04 },
];
eq("code orders: any case, not cancelled or test", codeResults(orders, "Dooley15"), { orders: 2, sales: 99.92 });
eq("no code, no orders", codeResults(orders, ""), { orders: 0, sales: 0 });

const s = { id: "s1", name: "Matt Durand", what_they_do: "Land speed racer", stage: "active", email: "m@x.com", address1: "1 Rd", city: "Mill Spring", state: "NC", zip: "28756", events: ev, they_give: [{ id: "t", text: "Decal", done: true }, { id: "u", text: "Tags", done: false }] };
const d = dropRow(s, { cases: 2, eventId: "a", campaignId: "c1", shipping: "40" });
eq("a drop is a partner gift at Idea", [d.recipient_type, d.status, d.sponsor_id, d.sponsor_event, d.campaign_id, d.pack], ["partner", "idea", "s1", "a", "c1", "other"]);
eq("2 cases = 48 cans at $2", [d.cost_product, d.cost_shipping, dropCans(d)], [96, 40, 48]);
eq("drop note", d.gift_note, "Sponsor drop · 2 cases (48 cans) · for Arkansas Mile");
eq("no review ask on a sponsor drop", d.review_ask_ok, false);
throws("a drop needs cases", () => dropRow(s, { cases: 0 }), /cases/);

const gifts = [
  { ...d, id: "g1", status: "shipped" },
  { ...dropRow(s, { cases: 1 }), id: "g2", status: "idea" },
  { id: "g3", sponsor_id: "other", status: "shipped", cost_product: 8, cost_shipping: 5 },
];
eq("band", sponsorBand(s, gifts, orders), { drops: 2, sent: 1, cans: 48, cost: 136, planned: 184, codeOrders: 0, codeSales: 0, theyDone: 1, theyOf: 2 });
const s2 = { ...s, discount_code: "DOOLEY15" };
eq("band reads the code", sponsorBand(s2, gifts, orders).codeOrders, 2);
const sb = screenBand([s2, { id: "s3", name: "X", stage: "talking", events: [{ id: "e", name: "Y", start: "2027-04-01" }] }], gifts, orders, "2027-03-01");
eq("screen band: live sponsors, next event from live ones only", [sb.live, sb.total, sb.next.name, sb.next.sponsor], [1, 2, "Arkansas Mile", "Matt Durand"]);

const mv = (sp, gs, t) => yourMove(sp, gs, t).map((m) => m.key);
eq("event in 30 days with no product → send", mv([s], [], "2027-04-10"), ["send:s1:a"]);
eq("product already on Gifts → nothing", mv([s], gifts, "2027-04-10"), []);
eq("too far out → nothing", mv([s], [], "2027-03-01"), []);
eq("after the event, sent → check in", mv([s], [{ ...gifts[0], status: "delivered" }], "2027-05-05"), ["check:s1:a"]);
const checked = { ...s, events: editEvent(ev, "a", { checked_in: true }) };
eq("checked in → nothing", mv([checked], [{ ...gifts[0], status: "delivered" }], "2027-05-05"), []);
eq("talking with a deal → send the terms", mv([{ ...s, stage: "talking" }], [], "2027-04-10"), ["terms:s1"]);
eq("paused → nothing", mv([{ ...s, stage: "paused" }], [], "2027-04-10"), []);

eq("move", stagePatch(s, "paused", { why: "off season" }), { stage: "paused", stage_why: "off season" });
eq("same stage, no move", stagePatch(s, "active"), null);
throws("ended needs a why", () => stagePatch(s, "ended"), /why/);
throws("unknown stage", () => stagePatch(s, "gone"), /No stage/);

eq("sponsor campaign spotted", [isSponsorCampaign({ name: "Sponsorships 2027" }), isSponsorCampaign({ name: "New Year 2027 gifts" })], [true, false]);
eq("a sponsor drop links to its sponsor card", linkedTo({ sponsor_id: "s1" }).nav.sub, "sponsors");

console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
