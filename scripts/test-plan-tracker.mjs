import assert from "node:assert/strict";
import { testOf, phaseOf, windowOf, outcomes, freshness, pace, nextMoves, sectionSummary, TEST_DEFAULT } from "../src/lib/planTracker.js";
import { withTarget } from "../src/lib/contentPlan.js";

assert.deepEqual(testOf([]), TEST_DEFAULT);
const secs = [{ key: "cadence", targets: { week: [], test: { start: "2026-12-07", end: "2026-12-27", ig_median: "1200", tt_median: "x" } } }];
const T = testOf(secs);
assert.equal(T.ig_median, 1200); assert.equal(T.tt_median, 450);
assert.deepEqual(withTarget(secs, "posts_per_week", 3).test, secs[0].targets.test);

assert.equal(phaseOf(T, "2026-12-03").phase, "before");
assert.match(phaseOf(T, "2026-12-03").text, /in 4 days/);
assert.equal(phaseOf(T, "2026-12-07").text, "Day 1 of 21");
assert.equal(phaseOf(T, "2026-12-27").text, "Day 21 of 21");
assert.equal(phaseOf(T, "2026-12-28").phase, "review");
assert.equal(phaseOf(T, "2027-01-05").phase, "after");

assert.deepEqual([windowOf(T, "2026-12-03").from, windowOf(T, "2026-12-03").to, windowOf(T, "2026-12-03").baseline], ["2026-11-19", "2026-12-02", true]);
assert.deepEqual([windowOf(T, "2026-12-10").from, windowOf(T, "2026-12-10").to], ["2026-12-07", "2026-12-09"]);
assert.equal(windowOf(T, "2027-01-02").to, "2026-12-27");

const results = [
  { post_url: "https://instagram.com/reel/A", platform: "instagram", posted_on: "2026-12-07", views: 800, skip_rate: 0.35, pulled_at: "2026-12-11" },
  { post_url: "https://instagram.com/reel/A", platform: "instagram", posted_on: "2026-12-07", views: 1500, skip_rate: 0.35, pulled_at: "2026-12-12" },
  { post_url: "https://instagram.com/reel/B", platform: "instagram", posted_on: "2026-12-09", views: 900, skip_rate: 52, pulled_at: "2026-12-12" },
  { post_url: "https://tiktok.com/@x/video/1", platform: "tiktok", posted_on: "2026-12-08", views: 300, pulled_at: "2026-12-12" },
  { post_url: "https://instagram.com/reel/OLD", platform: "instagram", posted_on: "2026-11-01", views: 99999, pulled_at: "2026-12-12" },
];
const social = [
  { day: "2026-12-08", platform: "instagram", views: 1000, shares: 7, followers_gained: 10 },
  { day: "2026-12-09", platform: "youtube", views: 3000, posts: 2, followers_gained: 4 },
  { day: "2026-12-09", platform: "tiktok", views: 100, followers_gained: 0 },
];
const o = outcomes({ test: T, social, results, today: "2026-12-14" });
const by = Object.fromEntries(o.rows.map((r) => [r.key, r]));
assert.equal(by.ig_median.now, 1200); assert.equal(by.ig_median.status, "on");
assert.equal(by.swipe.now, 1); assert.equal(by.swipe.of, 2); assert.equal(by.swipe.status, "behind"); assert.equal(by.swipe.text, "1 of 2");
assert.equal(by.ig_shares.now, 7); assert.equal(by.ig_shares.status, "on");
assert.equal(by.tt_median.now, 300); assert.equal(by.tt_median.status, "behind");
assert.equal(by.yt_median.now, 1500);
assert.equal(by.followers.now, 14);
const empty = outcomes({ test: T, today: "2026-12-14" });
assert.ok(empty.rows.every((r) => r.status === "waiting" && r.text === "Waiting for numbers"));

assert.equal(freshness({ today: "2026-12-14" }).stale, true);
assert.equal(freshness({ social, results, today: "2026-12-14" }).stale, false);
assert.equal(freshness({ social: [{ day: "2026-11-19" }], today: "2026-12-03" }).stale, true);

const card = (id, day, extra = {}) => ({ id, title: id, publish_date: day, plan: { role: "jab", ...extra.plan }, versions: extra.versions || [], ...extra.card });
const cards = [
  card("waiting", "2026-12-07"),
  card("yes", "2026-12-09", { plan: { approval: { state: "yes" } } }),
  card("hook", "2026-12-16", { plan: { role: "hook" } }),
  card("far", "2027-02-01"),
];
const p = pace({ test: T, cards, today: "2026-12-03" });
assert.deepEqual([p.planned, p.posted, p.due, p.jabs, p.hooks], [3, 0, 0, 2, 1]);
assert.equal(pace({ test: T, cards, today: "2026-12-14" }).due, 3);
const moves = nextMoves({ cards, today: "2026-12-03", test: T });
assert.equal(moves[0].key, "yes"); assert.deepEqual(moves[0].items.map((i) => i.id), ["waiting", "hook"]);
assert.equal(moves[1].key, "film"); assert.deepEqual(moves[1].items.map((i) => i.id), ["yes"]);
assert.ok(nextMoves({ cards: [], today: "2026-12-11", test: T }).some((m) => m.key === "insights"));
assert.ok(nextMoves({ cards: [], today: "2026-12-28", test: T }).some((m) => m.key === "review"));

assert.equal(sectionSummary("**The reset.** Strategy doc: x"), "The reset.");
assert.equal(sectionSummary("- @dylan is the trial account. All 9 go there."), "@dylan is the trial account.");
assert.equal(sectionSummary(""), "");
console.log("plan-tracker: ok");
