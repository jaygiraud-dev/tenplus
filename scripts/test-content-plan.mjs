import assert from "node:assert/strict";
import { targetsOf, withTarget, whoLabel, lastChanged, blocks, normExperiment, decideFlags, runLabel, hitTarget, weeklyTiles, postsThisWeek, holdThisWeek,
  changedKeys, logEntry, logLine, showText, METRIC_KEYS, NO_NUMBERS, DEFAULT_TARGETS } from "../src/lib/contentPlan.js";

const TODAY = "2026-11-14T15:00:00Z";
const d = (n) => new Date(Date.parse("2026-11-07T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const week = (platform, per) => Array.from({ length: 7 }, (_, i) => ({ day: d(i), brand_id: 1, platform, ...per }));

assert.deepEqual(targetsOf([]), DEFAULT_TARGETS);
assert.deepEqual(targetsOf(undefined), DEFAULT_TARGETS);
const secs = [{ key: "cadence", targets: { shares_per_1k: { tiktok: 4 }, follows_per_1k: 6 } }];
const T = targetsOf(secs);
assert.deepEqual([T.shares_per_1k.instagram, T.shares_per_1k.tiktok, T.follows_per_1k, T.hold_3s, T.posts_per_week], [5, 4, 6, 65, 4]);
assert.equal(targetsOf([{ key: "cadence", targets: { follows_per_1k: "x" } }]).follows_per_1k, 5);
assert.equal(withTarget(secs, "shares_per_1k.instagram", "7").shares_per_1k.instagram, 7);
assert.equal(withTarget(secs, "shares_per_1k.instagram", "7").shares_per_1k.tiktok, 4);
assert.equal(withTarget(secs, "posts_per_week", 5).posts_per_week, 5);
const wsecs = [{ key: "cadence", targets: { week: [{ day: "mon", pillar: "building" }] } }];
assert.deepEqual(withTarget(wsecs, "posts_per_week", 5).week, [{ day: "mon", pillar: "building" }]);
assert.equal("week" in withTarget(secs, "posts_per_week", 5), false);
assert.equal(withTarget(secs, "posts_per_week", "").posts_per_week, 4);

assert.deepEqual([whoLabel("claude"), whoLabel("dylan.personal@example.com"), whoLabel("hendra@mytenplus.com"), whoLabel(""), whoLabel("seed")], ["Claude", "Dylan", "Hendra", "someone", "the starting plan"]);
assert.equal(lastChanged({ updated_at: "2026-11-07T18:00:00Z", updated_by: "claude" }), "Last changed Nov 7 by Claude");
assert.equal(lastChanged({}), "");

assert.deepEqual(blocks("Line one.\n\n- a\n- b\n1. x\n2) y\nTail"), [
  { type: "p", text: "Line one." }, { type: "ul", items: ["a", "b"] }, { type: "ol", items: ["x", "y"] }, { type: "p", text: "Tail" }]);
assert.deepEqual(blocks(""), []);
assert.deepEqual(blocks(null), []);

let n = normExperiment({ name: " Daily episode ", metric: "follows_per_1k", target: "5", start_on: "2026-11-09", end_on: "2026-11-30" });
assert.deepEqual([n.errors, n.row.name, n.row.target, n.row.status], [[], "Daily episode", 5, "testing"]);
assert.ok(normExperiment({}).errors.includes("a name"));
assert.ok(normExperiment({ name: "x", metric: "likes" }).errors[0].startsWith("metric must be one of"));
assert.ok(normExperiment({ name: "x", status: "done" }).errors[0].startsWith("status must be one of"));
assert.ok(normExperiment({ name: "x", start_on: "2026-12-01", end_on: "2026-11-01" }).errors.includes("end after start"));
assert.ok(normExperiment({ name: "x", end_on: "soon" }).errors.includes("end as YYYY-MM-DD"));
assert.equal(METRIC_KEYS.length, 6);

const E = (o) => ({ id: "e", name: "Test", status: "testing", end_on: "2026-11-30", ...o });
assert.equal(decideFlags([E()], "2026-11-30T09:00:00Z").length, 0);
assert.equal(decideFlags([E()], "2026-12-01T09:00:00Z").length, 1);
assert.equal(decideFlags([E({ status: "keep" })], "2026-12-05").length, 0);
assert.equal(decideFlags([E({ status: "drop" })], "2026-12-05").length, 0);
assert.equal(decideFlags([E({ end_on: null })], "2026-12-05").length, 0);
const f = decideFlags([E({ name: "Send line" })], "2026-12-03")[0];
assert.deepEqual([f.text, f.days, f.end_on], ['Decide: keep, change or drop "Send line"', 3, "2026-11-30"]);
assert.equal(decideFlags([E({ flag_dismissed_for: "2026-11-30" })], "2026-12-03").length, 0);
assert.equal(decideFlags([E({ flag_dismissed_for: "2026-11-30", end_on: "2026-12-02" })], "2026-12-03").length, 1);
assert.deepEqual(decideFlags([E({ id: "b", end_on: "2026-12-01" }), E({ id: "a", end_on: "2026-11-20" })], "2026-12-05").map((x) => x.id), ["a", "b"]);
assert.deepEqual([runLabel(E({ start_on: "2026-11-09" }), "2026-11-13"), runLabel(E({ start_on: "2026-11-09" }), "2026-11-05"), runLabel(E({ start_on: "2026-11-09" }), "2026-12-03"), runLabel(E({ start_on: "2026-11-09", status: "keep" }), "2026-12-03")],
  ["Day 5 of 22", "Starts Nov 9", "Ended 3 days ago", "Ended Nov 30"]);
assert.deepEqual([hitTarget({ result_value: 6, target: 5 }), hitTarget({ result_value: 4, target: 5 }), hitTarget({ target: 5 })], [true, false, null]);

const social = [
  ...week("instagram", { views: 10000 / 7, shares: 60 / 7, followers_gained: 40 / 7, posts: 4 / 7 }),
  ...week("tiktok", { views: 5000 / 7, shares: 10 / 7, followers_gained: 30 / 7, posts: 4 / 7 }),
];
let w = weeklyTiles({ social, results: [], sections: [], today: TODAY });
const tile = (k) => w.tiles.find((t) => t.key === k);
assert.equal(w.through, "2026-11-13");
assert.deepEqual([tile("shares_instagram").value, tile("shares_instagram").tone, tile("shares_instagram").target], [6, "teal", 5]);
assert.deepEqual([tile("shares_tiktok").value, tile("shares_tiktok").tone], [2, "amber"]);
assert.deepEqual([tile("follows").value, tile("follows").tone], [4.7, "amber"]);
assert.equal(tile("hold").waiting, true);
assert.equal(tile("hold").sub, NO_NUMBERS);
assert.deepEqual([tile("posts_instagram").value, tile("posts_tiktok").value], [4, 4]);
assert.equal(tile("posts_instagram").tone, "teal");
assert.equal(tile("x2").waiting, true);
w = weeklyTiles({ social, results: [], sections: [{ key: "cadence", targets: { shares_per_1k: { tiktok: 1 } } }], today: TODAY });
assert.deepEqual([tile("shares_tiktok").target, tile("shares_tiktok").tone], [1, "teal"]);
w = weeklyTiles({ today: TODAY });
assert.ok(w.tiles.length === 8 && w.tiles.every((t) => t.waiting && t.value === null && t.sub === NO_NUMBERS));
assert.equal(w.through, null);
const half = week("instagram", { views: 1000, shares: 5 }).map((r, i) => (i < 3 ? { ...r, shares: null } : r));
w = weeklyTiles({ social: half, today: TODAY });
assert.equal(tile("shares_instagram").value, 5);
w = weeklyTiles({ social: week("instagram", { views: 0, shares: 0 }), today: TODAY });
assert.equal(tile("shares_instagram").waiting, true);

const res = (url, platform, posted_on, extra = {}) => ({ post_url: url, platform, posted_on, views: 1000, pulled_at: "2026-11-14T08:00:00Z", ...extra });
assert.deepEqual(postsThisWeek({ social: [], results: [res("https://ig/p/a", "instagram", "2026-11-10"), res("https://ig/p/b", "instagram", "2026-11-12"), res("https://ig/p/old", "instagram", "2026-10-01")], today: TODAY }), { instagram: 2, tiktok: null });
assert.equal(postsThisWeek({ social: week("tiktok", { posts: 1 }), results: [res("https://tt/v/1", "tiktok", "2026-11-12")], today: TODAY }).tiktok, 7);
assert.equal(postsThisWeek({ social: week("instagram", { posts: 0 }), today: TODAY }).instagram, 0);

assert.equal(holdThisWeek([res("https://ig/p/a", "instagram", "2026-11-10", { view_rate_3s: 0.7 }), res("https://ig/p/b", "instagram", "2026-11-11", { view_rate_3s: 60 }), res("https://ig/p/c", "instagram", "2026-11-12")], TODAY), 65);
assert.equal(holdThisWeek([], TODAY), null);

const posts = [["a", 100], ["b", 100], ["c", 100], ["d", 250], ["e", 1500]].map(([k, v], i) => res(`https://www.instagram.com/reel/${k}/`, "instagram", i < 3 ? "2026-10-01" : "2026-11-1" + (i - 2), { views: v }));
w = weeklyTiles({ results: posts, today: TODAY });
assert.deepEqual([tile("x2").value, tile("x10").value, tile("x2").waiting], [2, 1, false]);

assert.deepEqual(changedKeys({ body: "a", updated_at: "1", updated_by: "x", change_why: "y" }, { body: "b", updated_at: "2", updated_by: "z", change_why: null }), ["body"]);
assert.deepEqual(changedKeys({ status: "testing", flag_dismissed_for: null }, { status: "testing", flag_dismissed_for: "2026-11-30" }), []);
assert.deepEqual(changedKeys({ targets: { a: 1 } }, { targets: { a: 2 } }), ["targets"]);
const le = logEntry({ kind: "experiment", ref: "e1", name: "Send line", by: "claude", why: "Shares were 7", before: { status: "testing", result_value: null }, after: { status: "keep", result_value: 7 }, at: "2026-12-01T10:00:00Z" });
assert.deepEqual([le.kind, le.ref, le.ref_name, le.changed_by, le.summary, le.why], ["experiment", "e1", "Send line", "claude", "Changed result_value, status", "Shares were 7"]);
assert.equal(logEntry({ kind: "section", ref: "story", name: "The story" }).summary, "Added");
assert.equal(logEntry({ kind: "section", ref: "story", before: { body: "a" }, after: null }).summary, "Deleted");
assert.equal(logEntry({ kind: "section", ref: "story", before: { body: "a" }, after: { body: "a" } }).summary, "No change");
assert.equal(logLine(le), "Dec 1 · Claude · Send line: changed result_value, status — Shares were 7");
assert.equal(logLine({ at: "2026-11-07T10:00:00Z", changed_by: "dylan.personal@example.com", ref: "story", ref_name: "The story", summary: "Added" }), "Nov 7 · Dylan · The story: added");

const txt = showText({
  sections: [{ key: "story", title: "The story", body: "Two people.", sort: 1, updated_at: "2026-11-07T10:00:00Z", updated_by: "seed" }],
  experiments: [{ id: "e1", name: "Send line", status: "testing", metric: "shares_per_1k", target: 5, start_on: "2026-11-09", end_on: "2026-11-30", hypothesis: "A send line lifts shares.", flag_dismissed_for: null }],
  weekly: weeklyTiles({ social, today: TODAY }), log: [le], today: "2026-12-03",
});
for (const want of ["## The story [story]  (Last changed Nov 7 by the starting plan)", "Two people.", "- Send line [e1] TESTING · Shares per 1,000 views, target 5", "Testing: A send line lifts shares.",
  '! Decide: keep, change or drop "Send line"', "- Shares per 1,000 views · Instagram: 6 (target 5)", "- Viewers past 3 seconds: " + NO_NUMBERS, "Dec 1 · Claude · Send line: changed result_value, status"]) assert.ok(txt.includes(want), "missing: " + want);
assert.ok(showText({}).includes("None yet."));
console.log("content plan: all ok");
