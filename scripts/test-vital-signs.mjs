import assert from "node:assert/strict";
import {
  cashPulsePayload, cashSign, raiseSign, run1Sign, buyersSign, contentSign, rosterCounts, creatorsSign,
  rank, statusSentence, seenNow, sinceLastLook, shouldSaveSeen, deckActivity, next30, ranges, DEFAULT_RANGES, monthLabel,
  doorsNow, ltvCac,
} from "../src/lib/vitalSigns.js";
import { pastPublishDate } from "../src/lib/contentCards.js";

const NOW = new Date(2026, 10, 9, 12).getTime();
const day = (m, d) => new Date(2026, m - 1, d).getTime();
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };

ok("monthLabel: model month 11 = Nov 2026, 13 = Jan 2027", () => { assert.equal(monthLabel(11), "Nov 2026"); assert.equal(monthLabel(13), "Jan 2027"); });

ok("cashPulsePayload: 3 months back actual, 6 ahead forecast, lowest month-end ahead", () => {
  const actualEnd = { 8: 90000, 9: 80000, 10: 70000, 11: 1 };
  const planEnd = { 11: 60000, 12: 30000, 13: 45000, 14: 50000, 15: 52000, 16: 54000, 17: 56000 };
  const p = cashPulsePayload({ nowMonth: 11, cashNow: 65432.4, runway: { runwayMonths: 4.24, monthlyBurn: 9000.6, hasBurnData: true }, actualEnd, planEnd });
  assert.deepEqual(p.months.map((m) => m.m), [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.equal(p.months[0].actual, 90000); assert.equal(p.months[0].plan, null);
  assert.equal(p.months[3].actual, null, "the current month is forecast, not actual"); assert.equal(p.months[3].plan, 60000);
  assert.deepEqual(p.low, { cash: 30000, m: 12, label: "Dec 2026" });
  assert.equal(p.cash_now, 65432); assert.equal(p.runway_months, 4.2); assert.equal(p.monthly_burn, 9001);
  assert.equal(cashPulsePayload({}), null);
  assert.deepEqual(cashPulsePayload({ nowMonth: 11, cashNow: 1, actualEnd, planEnd }), cashPulsePayload({ nowMonth: 11, cashNow: 1, actualEnd, planEnd }), "no timestamps — an unchanged roll is the same payload");
});

ok("cashSign: under the floor is off course; under twice the floor watching; short runway too", () => {
  const P = (low, rw) => ({ cash_now: 50000, now_month: 11, runway_months: rw, low: { cash: low, m: 12, label: "Dec 2026" } });
  assert.equal(cashSign(P(20000, null)).state, "off");
  assert.equal(cashSign(P(40000, null)).state, "watch");
  assert.equal(cashSign(P(90000, null)).state, "ok");
  assert.equal(cashSign(P(90000, 2.5)).state, "off");
  assert.equal(cashSign(P(90000, 5)).state, "watch");
  assert.equal(cashSign(null).state, "na");
  assert.match(cashSign(P(90000, null)).say, /holds past the forecast at planned spend; the low point is \$90,000 at the end of Dec 2026/);
  assert.equal(cashSign(P(20000, null), ranges({ cash_floor: 10000 })).state, "ok", "the floor is a setting");
});

ok("raiseSign: the open tier against a straight line to its close-by date", () => {
  const raise = (committed) => ({ round: { id: "r" }, raised: committed, startedAt: "2026-10-01T00:00:00Z", openTier: { name: "Before production", size: 200000, committed, close_by: "2026-11-20" } });
  const half = raiseSign(raise(60000), NOW);
  assert.ok(half.expected > 150000 && half.expected < 165000, String(half.expected));
  assert.equal(half.state, "off", "under half the pace with the close-by within 30 days");
  assert.equal(raiseSign(raise(120000), NOW).state, "watch");
  assert.equal(raiseSign(raise(170000), NOW).state, "ok");
  assert.equal(raiseSign(null).state, "na");
  assert.equal(raiseSign({ round: { id: "r" }, raised: 1e6, openTier: null }).state, "ok", "every tier full");
});

ok("run1Sign: behind is off course, few days to spare or a supplier with no date is watching", () => {
  const tl = (slip, late = 0, rows = []) => ({ target: day(11, 30), slipDays: slip, late, rows });
  assert.equal(run1Sign(tl(2), DEFAULT_RANGES, NOW).state, "off");
  assert.match(run1Sign(tl(2), DEFAULT_RANGES, NOW).say, /2 days behind Nov 30/);
  assert.equal(run1Sign(tl(-2), DEFAULT_RANGES, NOW).state, "watch");
  assert.equal(run1Sign(tl(-10), DEFAULT_RANGES, NOW).state, "ok");
  assert.equal(run1Sign(tl(-10, 1), DEFAULT_RANGES, NOW).state, "off", "an order past its order-by date");
  assert.equal(run1Sign(tl(-10, 0, [{ inbound: { stage: "waiting", eta: null } }]), DEFAULT_RANGES, NOW).state, "watch");
  assert.equal(run1Sign(null).state, "na");
});

ok("run1Sign: a date the co-packer hasn't confirmed reads tentative; within 10 days it's watching", () => {
  const tl = (target, slip = -10) => ({ target, slipDays: slip, late: 0, rows: [] });
  const t = (target, slip) => run1Sign(tl(target, slip), DEFAULT_RANGES, NOW, { tentative: true, copacker: "Good Spring Bev Co" });
  const soon = t(day(11, 17));
  assert.equal(soon.state, "watch"); assert.equal(soon.tentative, true);
  assert.match(soon.say, /on course for Nov 17 \(tentative\)/);
  assert.equal(soon.why, "The date is tentative — not confirmed by Good Spring");
  assert.equal(t(day(11, 30)).state, "ok", "further out stays in range");
  assert.match(t(day(11, 30)).why, /not confirmed by Good Spring/);
  assert.equal(t(day(11, 17), 2).state, "off", "behind still wins");
  const firm = run1Sign(tl(day(11, 17)), DEFAULT_RANGES, NOW, { tentative: false });
  assert.equal(firm.state, "ok"); assert.doesNotMatch(firm.say, /tentative/); assert.equal(firm.why, null);
});

ok("buyersSign: quiet until pace starts; behind pace watching, under half off", () => {
  assert.equal(buyersSign({ total: 0 }, { started: false }).state, "ok");
  assert.equal(buyersSign({ total: 30 }, { started: true, onPace: true, expected: 25 }).state, "ok");
  assert.equal(buyersSign({ total: 20 }, { started: true, onPace: false, expected: 30 }).state, "watch");
  assert.equal(buyersSign({ total: 10 }, { started: true, onPace: false, expected: 30 }).state, "off");
});

ok("contentSign: cards past their date, and the week's posts against the plan", () => {
  assert.equal(contentSign({ late: 13 }).state, "off");
  assert.match(contentSign({ late: 13 }).say, /13 content posts have missed their date/);
  assert.equal(contentSign({ late: 1 }).state, "watch");
  const thu = new Date(2026, 10, 12, 12).getTime();
  assert.equal(contentSign({ late: 0, posted: 1, target: 7 }, DEFAULT_RANGES, thu).state, "watch", "1 of 4 due by Thursday");
  assert.equal(contentSign({ late: 0, posted: 4, target: 7 }, DEFAULT_RANGES, thu).state, "ok");
  assert.equal(contentSign({ verdicts: 1 }).state, "watch");
});

ok("pastPublishDate: a past date not scheduled or posted counts; archived and posted don't", () => {
  const cards = [
    { id: 1, publish_date: "2026-11-01" },
    { id: 2, publish_date: "2026-11-01", schedule: { ig: { status: "scheduled" } } },
    { id: 3, publish_date: "2026-11-01", schedule: { ig: { status: "posted" } } },
    { id: 4, publish_date: "2026-11-01", archived: true },
    { id: 5, publish_date: "2026-11-30" },
    { id: 6 },
  ];
  assert.deepEqual(pastPublishDate(cards, new Date(NOW)).map((c) => c.id), [1]);
});

ok("rosterCounts + creatorsSign: quiet creators and pitches with no reply", () => {
  const blob = { influencers: [
    { status: "Active", postDate: "2026-11-05", salesAttributed: 2 }, { status: "Active", postDate: "2026-10-01" }, { status: "Active" }, { status: "Dropped" },
  ], prLog: [
    { status: "To pitch" }, { status: "Pitched", datePitched: "2026-10-20" }, { status: "Pitched", datePitched: "2026-11-07" }, { status: "Responded" }, { status: "Coverage ran" },
  ] };
  const rc = rosterCounts(blob, DEFAULT_RANGES, NOW);
  assert.deepEqual([rc.active, rc.quiet, rc.sales, rc.toPitch, rc.pitched, rc.responded, rc.coverage, rc.stale], [3, 2, 2, 1, 2, 1, 1, 1]);
  assert.equal(creatorsSign(rc).state, "watch");
  assert.equal(creatorsSign(rosterCounts({}, DEFAULT_RANGES, NOW)).state, "ok");
});

ok("rank: off course first by consequence × soonness, then watching, then in range; pins lead", () => {
  const s = [
    { key: "a", state: "watch", weight: 2, days: 0 }, { key: "b", state: "off", weight: 3, days: 30 },
    { key: "c", state: "off", weight: 5, days: 2 }, { key: "d", state: "ok", weight: 5 }, { key: "e", state: "na", weight: 5 },
  ];
  const r = rank(s);
  assert.deepEqual(r.off.map((x) => x.key), ["c", "b"]);
  assert.deepEqual(r.watch.map((x) => x.key), ["a"]);
  assert.deepEqual(r.ok.map((x) => x.key), ["d", "e"]);
  const p = rank(s, ["d"]);
  assert.deepEqual(p.pinned.map((x) => x.key), ["d"]); assert.deepEqual(p.ok.map((x) => x.key), ["e"]);
});

ok("statusSentence: cash first, then what's off course, then Run 1, then the rest; off is coloured", () => {
  const out = statusSentence([
    { key: "cash", state: "ok", say: "Cash holds" }, { key: "run1", state: "ok", say: "Run 1 on course" },
    { key: "raise", state: "off", say: "The round is behind" }, { key: "content", state: "watch", say: "Content slipped" }, { key: "buyers", state: "ok", say: null },
  ]);
  assert.deepEqual(out.map((x) => x.text), ["Cash holds.", "The round is behind.", "Run 1 on course.", "Content slipped."]);
  assert.deepEqual(out.map((x) => x.tone), [null, "rose", null, "amber"]);
});

ok("sinceLastLook: what moved since the saved snapshot; saved again only after an hour", () => {
  const prev = seenNow({ cash: 70000, raised: 50000, landed: 3, buyers: 0, posted: 2, deckViews: 60 }, NOW - 86400000);
  const cur = seenNow({ cash: 62200, raised: 60000, landed: 4, buyers: 0, posted: 3, deckViews: 67 }, NOW);
  assert.deepEqual(sinceLastLook(prev, cur).changes, ["cash −$7,800", "$10K more committed", "1 more supplier landed", "1 post went out", "7 deck views"]);
  assert.equal(sinceLastLook(null, cur), null);
  assert.equal(shouldSaveSeen(prev, NOW), true);
  assert.equal(shouldSaveSeen({ at: new Date(NOW - 600000).toISOString() }, NOW), false);
});

ok("deckActivity: investors still early who opened their deck this week", () => {
  const links = [
    { event_id: "i1", view_count: 10, last_viewed_at: new Date(NOW - 2 * 86400000).toISOString() },
    { event_id: "i1", view_count: 2, last_viewed_at: null },
    { event_id: "i2", view_count: 5, last_viewed_at: new Date(NOW - 20 * 86400000).toISOString() },
    { event_id: "i3", view_count: 4, last_viewed_at: new Date(NOW - 86400000).toISOString() },
    { event_id: "i4", view_count: 9, revoked: true, last_viewed_at: new Date(NOW).toISOString() },
  ];
  const inv = [{ id: "i1", stage: "contacted", counterparty: "Ana" }, { id: "i2", stage: "meeting" }, { id: "i3", stage: "diligence" }, { id: "i4", stage: "contacted" }];
  const a = deckActivity(links, inv, NOW);
  assert.deepEqual(a.warming.map((w) => [w.name, w.views]), [["Ana", 12]]);
  assert.deepEqual([a.views, a.opened, a.links], [21, 3, 3]);
});

ok("next30: milestones in the window, not done, plus invoices due — overdue pinned to today", () => {
  const ms = [
    { key: "launch", kind: "launch", name: "Launch", date: day(11, 27), status: "upcoming" },
    { key: "x", kind: "milestone", name: "Old", date: day(11, 1), status: "late" },
    { key: "y", kind: "milestone", name: "Far", date: day(12, 20), status: "upcoming" },
    { key: "z", kind: "milestone", name: "Done", date: day(11, 20), status: "done" },
  ];
  const inv = [{ id: 1, vendor: "Good Spring", amount_usd: 6730.82, due_date: "2026-11-10" }, { id: 2, vendor: "Old bill", amount: 100, due_date: "2026-11-01" }, { id: 3, vendor: "Later", amount: 5, due_date: "2027-01-30" }];
  const out = next30({ milestones: ms, invoices: inv }, NOW);
  assert.deepEqual(out.map((x) => x.name), ["Old bill $100 due (overdue)", "Good Spring $6,731 due", "Launch"]);
});

ok("doorsNow: stocked + reorder accounts now, the Forecast's Dec 2027 doors as the plan", () => {
  const accts = [{ stage: "stocked" }, { stage: "reorder" }, { stage: "lead" }, { stage: "passed" }];
  assert.deepEqual(doorsNow(accts, { wholesale_doors: 441.6 }), { now: 2, plan: 442, by: "Dec 2027" });
  assert.equal(doorsNow([], null).plan, null);
});

ok("ltvCac: Unit economics' own ratio, AOV from its cans × blended price, 3× is the bar", () => {
  const out = ltvCac({ ltv_cac_base: 2.8, ltv: 52, cac: 19, aov_cans: 7.4, blended_per_can: 5.31 });
  assert.deepEqual(out, { ratio: 2.8, ltv: 52, cac: 19, aov: 39.29, ok: false });
  assert.equal(ltvCac({ ltv_cac_base: 3.4, ltv: 52, cac: 15 }).ok, true);
  assert.equal(ltvCac(null), null);
  assert.equal(ltvCac({ ltv_cac_base: 2, cac: 0 }), null, "no CAC, no ratio");
});

console.log(`vital signs: all ${n} passed`);
