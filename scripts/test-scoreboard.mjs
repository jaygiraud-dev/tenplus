import assert from "node:assert/strict";
import { salesPulse, firstTimeBuyers, pace, repeatRates, subscriptionRate, costPerFirstOrder, outletReorders, cansUsed, weeksOfStock, packMix, emailGrowth, signupRate, qrScans, trafficBySource, sourceLabel, orderSource, pct1, CAN_GUIDE, SAMPLING_KEYS, eventCost, waveCost, pct, money, TARGET, CPO_CEILING } from "../src/lib/scoreboard.js";

const o = (id, cust, at, extra = {}) => ({ id, customer_key: cust, created_at: at, charged: true, is_first_order: false, channel: "organic", cans: 4, subscription: false, ...extra });
const orders = [
  o(1, "c:1", "2026-12-01T10:00:00Z", { is_first_order: true, channel: "creators" }),
  o(2, "c:1", "2026-12-20T10:00:00Z"),
  o(3, "c:2", "2026-12-02T10:00:00Z", { is_first_order: true, channel: "creators", subscription: true }),
  o(4, "c:3", "2026-12-03T10:00:00Z", { is_first_order: true, channel: "events", cans: 12 }),
  o(5, "c:3", "2027-02-20T10:00:00Z"),
  o(6, "c:4", "2026-11-25T10:00:00Z", { charged: false }),
  o(7, "c:5", "2027-01-05T10:00:00Z", { is_first_order: true, channel: "paid" }),
];
const accounts = [
  { id: "a1", account_type: "kava_bar", stage: "stocked" }, { id: "a2", account_type: "kava_bar", stage: "reorder" },
  { id: "a3", account_type: "lifestyle_club", stage: "stocked" }, { id: "a4", account_type: "kava_bar", stage: "sampling" },
  { id: "a5", account_type: "na_bottle_shop", stage: "passed" },
];
const activities = [
  { account_id: "a1", kind: "order", occurred_at: "2026-12-10" }, { account_id: "a1", kind: "order", occurred_at: "2027-01-05" },
  { account_id: "a3", kind: "order", occurred_at: "2026-12-10" }, { account_id: "a3", kind: "order", occurred_at: "2027-02-10" },
  { account_id: "a3", kind: "note", occurred_at: "2026-12-01" },
];

const ftb = firstTimeBuyers({ orders, accounts, activities });
assert.deepEqual([ftb.online, ftb.retail, ftb.total], [4, 3, 7]);
assert.equal(ftb.retailRows.find((a) => a.id === "a1").first_at, "2026-12-10");
assert.equal(ftb.retailRows.find((a) => a.id === "a2").first_at, null);

assert.equal(pace(0, "2026-11-20").started, false);
assert.equal(pace(0, "2026-11-20").expected, 0);
const mid = pace(30, "2026-12-21");
assert.equal(mid.expected, 50); assert.equal(mid.onPace, false); assert.equal(mid.daysLeft, 20); assert.equal(mid.perDay, 3.5);
assert.equal(pace(100, "2027-01-10").perDay, null);

const rr = repeatRates(orders, "2027-03-15T00:00:00Z");
assert.deepEqual(rr[30], { eligible: 4, repeated: 1, rate: 0.25 });
assert.deepEqual(rr[60], { eligible: 4, repeated: 1, rate: 0.25 });
assert.deepEqual(rr[90], { eligible: 3, repeated: 2, rate: 2 / 3 });
assert.deepEqual(repeatRates(orders, "2026-12-15T00:00:00Z")[30], { eligible: 0, repeated: 0, rate: null });

assert.deepEqual(subscriptionRate(orders), { buyers: 4, subscribed: 1, rate: 0.25, target: 0.15 });
assert.equal(subscriptionRate([]).rate, null);

assert.deepEqual(eventCost({ cans_distributed: 200, cost_product: 999, cost_travel: 800, cost_shipping: 50, cost_other: 10, cost_materials: 40 }), { cans: 400, travel: 800, other: 100 });
assert.deepEqual(eventCost({ cans_distributed: 0, cost_product: 120 }), { cans: 120, travel: 0, other: 0 });
assert.deepEqual(waveCost({ seed_creators: 50, seed_pack: "4-pack", cost_shipping: 300 }), { cans: 400, travel: 0, other: 300 });
const cpo = costPerFirstOrder({
  orders,
  spend: [{ date: "2027-01-03", amount: 30 }, { date: "2026-10-01", amount: 500 } ],
  events: [
    { event_date: "2026-12-07", status: "scheduled", cans_distributed: 100, cost_travel: 600 },
    { event_date: "2026-12-04", status: "consideration", cans_distributed: 500 },
    { event_date: "2027-02-08", status: "scheduled", cost_travel: 900 },
  ],
  waves: [{ campaign_date: "2026-12-01", status: "scheduled", seed_creators: 2, seed_pack: "4-pack", cost_shipping: 20 }],
  today: "2027-01-06",
});
const by = Object.fromEntries(cpo.map((r) => [r.channel, r]));
assert.deepEqual([by.events.total, by.events.firstOrders, by.events.cpo, by.events.over], [800, 1, 800, true]);
assert.deepEqual([by.creators.total, by.creators.firstOrders, by.creators.cpo, by.creators.over], [36, 2, 18, false]);
assert.deepEqual([by.paid.total, by.paid.firstOrders, by.paid.cpo, by.paid.over], [30, 1, 30, true]);
assert.equal(cpo[0].over, true);
const none = costPerFirstOrder({ spend: [{ date: "2026-12-02", amount: 25 }], today: "2026-12-03" });
assert.deepEqual([none[0].cpo, none[0].over], [null, true]);
assert.equal(costPerFirstOrder({ spend: [{ date: "2026-12-02", amount: 15 }], today: "2026-12-03" })[0].over, false);
assert.equal(CPO_CEILING, 20);

const reo = outletReorders({ accounts, activities }, { kava_bar: "Kava bar", lifestyle_club: "Premium club" });
assert.deepEqual(reo.map((r) => [r.label, r.stocked, r.reordered]), [["Kava bar", 2, 2], ["Premium club", 1, 0]]);

const cans = Object.fromEntries(cansUsed({ orders, events: [{ event_date: "2026-12-07", status: "scheduled", cans_distributed: 180 }], waves: [{ campaign_date: "2026-12-01", status: "scheduled", seed_creators: 50, seed_pack: "4-pack" }], today: "2027-01-06" }).map((r) => [r.key, r]));
assert.deepEqual([cans.kits.used, cans.events.used, cans.sold.used, cans.tastings.used, cans.kits.guide], [200, 180, 32, null, 800]);

const gsum = (keys) => CAN_GUIDE.filter((g) => keys.includes(g.key)).reduce((a, g) => a + g.guide, 0);
assert.equal(gsum(SAMPLING_KEYS), 3980);
assert.equal(gsum(CAN_GUIDE.map((g) => g.key)), 12000);
assert.deepEqual([cans.events.guide, cans.tastings.guide, cans.press.guide, cans.starter.guide, cans.network.guide], [1900, 500, 80, 400, 300]);
assert.equal(cans.starter.used, null);
assert.match(cans.starter.note, /distributor report/);

const pm = packMix([
  { is_first_order: true, packs: [4] }, { is_first_order: true, packs: [4] }, { is_first_order: true, packs: [12] },
  { is_first_order: true, packs: [4, 24] },
  { is_first_order: true, packs: [] },
  { is_first_order: true, packs: [8], test: true },
  { is_first_order: false, packs: [8] },
]);
assert.deepEqual(pm.rows.map((x) => [x.pack, x.count]), [[4, 2], [8, 0], [12, 1], [24, 1]]);
assert.equal(pm.total, 4); assert.equal(pm.unknown, 1);
assert.equal(pm.rows[0].share, 0.5);
assert.equal(pm.rows.reduce((a, x) => a + x.share, 0), 1);
assert.deepEqual(packMix([]).rows.map((x) => x.share), [null, null, null, null]);

assert.deepEqual(weeksOfStock({ ledger: [{ code: "PEAR-JUICE", qty: 50 }] }), { received: 0, onHand: null, perWeek: null, weeks: null });
const ws = weeksOfStock({
  ledger: [{ code: "FG-pear-green-tea", qty: 6000, occurred_on: "2026-11-25" }, { code: "FG-lime-hibiscus", qty: 6000, occurred_on: "2026-11-25" }],
  orders: [o(10, "c:9", "2026-12-28T00:00:00Z", { cans: 400 }), o(11, "c:9", "2026-12-01T00:00:00Z", { cans: 600 })],
  events: [{ event_date: "2027-01-02", status: "scheduled", cans_distributed: 200 }],
  waves: [], today: "2027-01-06",
});
assert.equal(ws.received, 12000);
assert.equal(ws.onHand, 12000 - 600 - 400 - 200);
assert.equal(ws.perWeek, 300);
assert.ok(Math.abs(ws.weeks - 36) < 0.01);
assert.equal(ws.flag, false);

const TD = "2026-12-14T12:00:00Z";
const kd = (day, extra = {}) => ({ day, list_size: null, new_subscribers: 0, form_views: null, form_submits: null, ...extra });
const kl = [
  kd("2026-12-03", { new_subscribers: 4 }), kd("2026-12-05", { new_subscribers: 6 }),
  kd("2026-12-09", { new_subscribers: 10, form_views: 200, form_submits: 14 }),
  kd("2026-12-13", { new_subscribers: 5, form_views: 100, form_submits: 6 }),
  kd("2026-12-14", { new_subscribers: 3, list_size: 1210, form_views: 50, form_submits: 2 }),
];
assert.deepEqual(emailGrowth({ klaviyo: kl, today: TD }), { listSize: 1210, thisWeek: 18, lastWeek: 10 });
assert.deepEqual(emailGrowth({ klaviyo: [], today: TD }), { listSize: null, thisWeek: null, lastWeek: null });
assert.equal(emailGrowth({ klaviyo: [kd("2026-12-14", { new_subscribers: 1 })], today: TD }).listSize, null);
const sess = (day, sessions, landing_path = "") => ({ day, landing_path, sessions });
const ss = [sess("2026-12-09", 300), sess("2026-12-13", 400), sess("2026-12-14", 300), sess("2026-12-10", 80, "/pages/qr-altbev"), sess("2026-11-01", 999),
  sess("2026-12-11", 20, "/pages/qr-altbev"), sess("2026-12-12", 40, "/qr-maya")];
const sr = signupRate({ klaviyo: kl, sessions: ss, today: TD });
assert.deepEqual([sr.signups, sr.visits], [18, 1000]);
assert.ok(Math.abs(sr.rate - 0.018) < 1e-9);
assert.deepEqual([sr.formViews, sr.formSubmits], [350, 22]);
assert.ok(Math.abs(sr.formRate - 22 / 350) < 1e-9);
assert.equal(pct1(sr.rate), "1.8%"); assert.equal(pct1(null), "—");
assert.equal(signupRate({ klaviyo: kl, sessions: [], today: TD }).rate, null);
assert.equal(signupRate({ klaviyo: [kd("2026-12-14", { new_subscribers: 2 })], sessions: ss, today: TD }).formRate, null);

const qo = (id, ref, at, extra = {}) => ({ id, is_first_order: true, attributed_via: "qr", attributed_ref: ref, created_at: at, ...extra });
const qr = qrScans({
  sessions: ss, today: TD,
  orders: [qo(1, "altbev", "2026-12-11T10:00:00Z"), qo(2, "AltBev", "2026-12-12T10:00:00Z"), qo(3, "maya", "2026-12-13T10:00:00Z"),
    qo(4, "popup-june", "2026-12-13T10:00:00Z"),
    qo(5, "altbev", "2026-12-13T10:00:00Z", { is_first_order: false }),
    qo(6, "altbev", "2026-10-01T10:00:00Z"),
    { ...qo(7, "altbev", "2026-12-13T10:00:00Z"), attributed_via: "code" }],
});
assert.deepEqual(qr.map((r) => [r.ref, r.scans, r.firstOrders]), [["altbev", 100, 2], ["maya", 40, 1], ["popup-june", null, 1]]);
assert.ok(Math.abs(qr[0].rate - 0.02) < 1e-9);
assert.equal(qr[2].rate, null);
assert.deepEqual(qrScans({ sessions: [sess("2026-12-14", 500)], orders: [], today: TD }), []);

assert.deepEqual([["direct", ""], ["Social", "Instagram"], ["social", ""], ["search", "google"], ["organic", "Google"], ["organic", "tiktok.com"], ["organic", "somesite.com"], ["email", ""], ["paid", "meta"], ["referral", "blog.example"], ["referral", "facebook.com"], ["", ""], ["unknown", ""]].map(([s, r]) => sourceLabel(s, r)),
  ["Direct", "Social", "Social", "Search", "Search", "Social", "Other", "Email", "Paid", "Referral", "Social", "Other", "Other"]);
const tr = (day, source, referrer, sessions) => ({ day, source, referrer, sessions });
const trows = [
  tr("2026-12-14", "direct", "", 100), tr("2026-12-13", "social", "instagram", 60), tr("2026-12-10", "social", "tiktok", 20), tr("2026-12-14", "social", "instagram", 10),
  tr("2026-12-13", "search", "google", 40), tr("2026-12-14", "email", "", 10),
  tr("2026-12-01", "direct", "", 300), tr("2026-12-05", "social", "tiktok", 100),
  tr("2026-11-01", "direct", "", 999),
];
const fo = (id, at, channel, via, extra = {}) => ({ id, is_first_order: true, created_at: at, channel, attributed_via: via, ...extra });
const tos = [
  fo(1, "2026-12-13T10:00:00Z", "organic_social", "utm"), fo(2, "2026-12-14T10:00:00Z", "organic_social", "survey"), fo(3, "2026-12-12T10:00:00Z", "email", "utm"),
  fo(4, "2026-12-13T10:00:00Z", "creators", "code"), fo(5, "2026-12-13T10:00:00Z", "organic", "none"), fo(6, "2026-12-13T10:00:00Z", "events", "qr"),
  fo(7, "2026-12-13T10:00:00Z", "organic_social", "utm", { is_first_order: false }),
  fo(8, "2026-12-03T10:00:00Z", "seo", "utm"),
  fo(9, "2026-10-01T10:00:00Z", "paid", "utm"),
];
assert.deepEqual([orderSource(tos[0]), orderSource(tos[3]), orderSource(tos[7]), orderSource(fo(0, "x", "paid", "utm")), orderSource(fo(0, "x", "referral", "survey")), orderSource(fo(0, "x", "tiktok_shop", "utm"))], ["Social", "Unattributed", "Search", "Paid", "Referral", "Social"]);
const t7 = trafficBySource(trows, tos, { days: 7, today: TD });
assert.deepEqual(t7.map((r) => [r.label, r.sessions, r.firstOrders]), [["Direct", 100, 0], ["Social", 90, 2], ["Search", 40, 0], ["Email", 10, 1], ["Unattributed", 0, 3]]);
assert.ok(Math.abs(t7[0].share - 100 / 240) < 1e-9);
assert.ok(Math.abs(t7[1].rate - 2 / 90) < 1e-9);
assert.deepEqual(t7[1].referrers, [{ name: "instagram", sessions: 70 }, { name: "tiktok", sessions: 20 }]);
assert.equal(t7[0].rate, 0);
assert.deepEqual([t7[4].share, t7[4].rate], [null, null]);
const t28 = trafficBySource(trows, tos, { days: 28, today: TD });
assert.deepEqual(t28.map((r) => [r.label, r.sessions, r.firstOrders]), [["Direct", 400, 0], ["Social", 190, 2], ["Search", 40, 1], ["Email", 10, 1], ["Unattributed", 0, 3]]);
assert.deepEqual(trafficBySource([], [], { days: 7, today: TD }), []);
assert.equal(trafficBySource(trows, [], { days: 7, today: TD, referrers: 1 })[1].referrers.length, 1);

assert.equal(pct(0.153), "15%"); assert.equal(pct(null), "—");
assert.equal(money(18), "$18"); assert.equal(money(17.5), "$17.50"); assert.equal(money(1234.5), "$1,235");
assert.equal(TARGET.buyers, 100);

const wk = salesPulse({ orders, accounts, activities, weekStart: Date.parse("2026-12-01T00:00:00Z"), weekEnd: Date.parse("2026-12-08T00:00:00Z") });
assert.deepEqual([wk.total, wk.online, wk.retail, wk.weekOrders, wk.weekFirst], [7, 4, 3, 3, 3]);

const sample = { id: 900, created_at: "2026-12-02T10:00:00Z", financial_status: "paid", customer_key: "customer:1", total_price: 0, cans: 8, charged: true, is_first_order: false, free_sample: true };
const withSample = [...orders, sample];
assert.deepEqual(repeatRates(withSample, "2027-03-15T00:00:00Z"), repeatRates(orders, "2027-03-15T00:00:00Z"));
const cansS = Object.fromEntries(cansUsed({ orders: withSample, today: "2027-01-06" }).map((r) => [r.key, r]));
assert.deepEqual([cansS.sold.used, cansS.network.used], [32, 8]);
const wkS = salesPulse({ orders: withSample, accounts, activities, weekStart: Date.parse("2026-12-01T00:00:00Z"), weekEnd: Date.parse("2026-12-08T00:00:00Z") });
assert.deepEqual([wkS.total, wkS.weekOrders], [7, 3]);

console.log("scoreboard: all checks passed");
