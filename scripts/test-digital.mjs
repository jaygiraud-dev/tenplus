import assert from "node:assert/strict";
import { periodCompare, weekOnWeek, monthOnMonth, funnel, firstOrdersThisWeek, conversionLabel, socialSummary, videoViews, bestPosts, topLandingPages,
  headline, signupRateWow, sourcesWow, qrWow, emailNow, yesterday, dayShift, LAUNCH_DAY, LOUD_DROP, medianOf } from "../src/lib/digital.js";

const TODAY = "2026-12-14T15:00:00Z";
assert.equal(yesterday(TODAY), "2026-12-13");
const days = (from, n) => Array.from({ length: n }, (_, i) => dayShift(from, i));

const visits = days("2026-11-01", 44).map((day) => ({ day, landing_path: "", sessions: day >= "2026-12-07" ? 20 : 10 }));
visits[visits.length - 1].sessions = 1;
let c = periodCompare(visits, { today: TODAY });
assert.deepEqual([c.from, c.to, c.prevFrom, c.prevTo], ["2026-12-07", "2026-12-13", "2026-11-30", "2026-12-06"]);
assert.deepEqual([c.now, c.before, c.change, c.covered], [140, 70, 1, true]);
c = monthOnMonth(visits, { today: TODAY });
assert.deepEqual([c.from, c.prevFrom, c.prevTo], ["2026-11-16", "2026-10-19", "2026-11-15"]);
assert.equal(c.now, 7 * 20 + 21 * 10);
assert.equal(c.covered, false);
assert.equal(c.change, null);
c = weekOnWeek(visits.slice(-5), { today: TODAY });
assert.deepEqual([c.now, c.change, c.covered], [80, null, false]);
assert.deepEqual([periodCompare([], { today: TODAY }).now, periodCompare(undefined, { today: TODAY }).change], [null, null]);
assert.equal(periodCompare([{ day: "2026-12-10", sessions: null }], { today: TODAY }).now, null);
c = periodCompare([{ day: "2026-11-01", sessions: 0 }, { day: "2026-12-10", sessions: 5 }], { today: TODAY });
assert.deepEqual([c.now, c.before, c.change], [5, 0, null]);
assert.equal(periodCompare([{ day: "2026-12-01", n: 3 }], { today: TODAY, end: "2026-12-03", get: (r) => r.n }).now, 3);

assert.equal(LAUNCH_DAY, "2026-11-27");
assert.equal(conversionLabel("2026-11-26T23:59:00Z"), "Pre-order rate");
assert.equal(conversionLabel("2026-11-27T00:00:00Z"), "Conversion rate");
assert.equal(conversionLabel("2027-01-02"), "Conversion rate");

const withFunnel = days("2026-11-25", 20).map((day) => ({ day, landing_path: "", sessions: 100, cart_sessions: day >= "2026-12-07" ? 20 : 10, checkout_sessions: day >= "2026-12-07" ? 10 : 8, completed_sessions: day >= "2026-12-07" ? 4 : 2 }));
let f = funnel({ sessions: withFunnel, today: TODAY });
assert.equal(f.state, "ok");
assert.deepEqual(f.steps.map((s) => [s.key, s.count, s.before, s.share]), [["cart", 140, 70, 0.2], ["checkout", 70, 56, 0.1], ["completed", 28, 14, 0.04]]);
assert.equal(f.steps[0].change, 1);
assert.deepEqual([f.visits, f.rate, f.prevRate, f.rateChange], [700, 0.04, 0.02, 1]);
f = funnel({ sessions: visits, today: TODAY });
assert.deepEqual([f.state, f.steps.length, f.rate, f.visits], ["waiting", 0, null, 140]);
assert.equal(funnel({ today: TODAY }).state, "waiting");
assert.equal(funnel({ sessions: [{ day: "2026-12-10", landing_path: "", sessions: "x" }], today: TODAY }).state, "waiting");
const partial = withFunnel.map((r) => (r.day < "2026-12-10" ? { ...r, cart_sessions: null, checkout_sessions: null, completed_sessions: null } : r));
f = funnel({ sessions: partial, today: TODAY });
assert.deepEqual([f.steps[2].count, f.rate], [16, 0.04]);
assert.equal(funnel({ sessions: [...withFunnel, { day: "2026-12-12", landing_path: "/x", sessions: 999, cart_sessions: 999 }], today: TODAY }).steps[0].count, 140);

const orders = [
  { created_at: "2026-12-13T10:00:00Z", is_first_order: true }, { created_at: "2026-12-07T10:00:00Z", is_first_order: true },
  { created_at: "2026-12-06T23:00:00Z", is_first_order: true }, { created_at: "2026-12-14T09:00:00Z", is_first_order: true },
  { created_at: "2026-12-10T10:00:00Z", is_first_order: false },
];
assert.equal(firstOrdersThisWeek(orders, TODAY), 2);
assert.equal(firstOrdersThisWeek([], TODAY), 0);

const klaviyo = days("2026-11-25", 20).map((day) => ({ day, list_size: 100 + days("2026-11-25", 20).indexOf(day), new_subscribers: day >= "2026-12-07" ? 4 : 2, form_views: 100, form_submits: day >= "2026-12-07" ? 6 : 3 }));
const sr = signupRateWow({ klaviyo, sessions: withFunnel, today: TODAY });
assert.deepEqual([sr.signups, sr.visits, sr.rate, sr.prevRate, sr.change, sr.formRate], [28, 700, 0.04, 0.02, 1, 0.06]);
const en = emailNow({ klaviyo, today: TODAY });
assert.deepEqual([en.listSize, en.thisWeek, en.lastWeek], [119, 28, 14]);
assert.deepEqual(signupRateWow({ today: TODAY }).rate, null);

const traffic = [];
for (const day of days("2026-11-25", 20)) { traffic.push({ day, source: "social", referrer: "instagram", sessions: day >= "2026-12-07" ? 30 : 10 }); traffic.push({ day, source: "direct", referrer: "", sessions: 5 }); }
const sw = sourcesWow({ traffic, orders, today: TODAY });
assert.deepEqual(sw.map((x) => [x.label, x.sessions, x.before, x.change]), [["Social", 210, 70, 2], ["Direct", 35, 35, 0], ["Unattributed", 0, null, null]]);
assert.equal(sw[2].firstOrders, 2);
const qrSessions = days("2026-11-25", 20).map((day) => ({ day, landing_path: "/pages/qr-altbev", sessions: day >= "2026-12-07" ? 4 : 2 }));
const qw = qrWow({ sessions: qrSessions, orders: [{ is_first_order: true, attributed_via: "qr", attributed_ref: "altbev", created_at: "2026-12-10T10:00:00Z" }], today: TODAY });
assert.deepEqual([qw[0].ref, qw[0].scans, qw[0].before, qw[0].change, qw[0].firstOrders], ["altbev", 28, 14, 1, 1]);
assert.deepEqual(sourcesWow({ today: TODAY }), []);

const soc = [];
for (const day of days("2026-11-16", 20)) {
  const late = day >= "2026-11-29";
  soc.push({ day, platform: "instagram", views: late ? 200 : 100, reach: 150, interactions: 10, shares: late ? 6 : 3, saves: 2, followers: 1000 + days("2026-11-16", 20).indexOf(day), followers_gained: 3, followers_lost: 1, posts: 1 });
  soc.push({ day, platform: "tiktok", views: late ? 50 : 50, reach: null, interactions: null, shares: 1, saves: null, followers: 500, followers_gained: 2, followers_lost: 0, posts: 1 });
}
const ss = socialSummary(soc, { today: TODAY });
assert.equal(ss.through, "2026-12-05");
assert.equal(ss.daysBehind, 8);
assert.deepEqual(ss.platforms.map((p) => p.platform), ["instagram", "tiktok"]);
const ig = ss.platforms[0];
assert.deepEqual([ig.views.now, ig.views.before, ig.views.change, ig.shares.now, ig.followers, ig.followers_gained.now, ig.posts.now, ig.followersDay], [1400, 700, 1, 42, 1019, 21, 7, "2026-12-05"]);
assert.equal(ss.platforms[1].reach.now, null);
const vv = videoViews(soc, { today: TODAY });
assert.deepEqual([vv.through, vv.now, vv.before, vv.change, vv.missing], ["2026-12-05", 1750, 1050, (1750 - 1050) / 1050, ["youtube"]]);
const vv2 = videoViews([...soc, ...days("2026-11-16", 20).map((day) => ({ day, platform: "youtube", views: 10 }))], { today: TODAY });
assert.deepEqual([vv2.now, vv2.missing], [1820, []]);
assert.deepEqual(videoViews([], { today: TODAY }), { through: null, now: null, before: null, change: null, platforms: PLATFORMS_EMPTY(), missing: ["instagram", "tiktok", "youtube"] });
function PLATFORMS_EMPTY() { return ["instagram", "tiktok", "youtube"].map((platform) => ({ platform, label: { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" }[platform], now: null, before: null, change: null })); }
assert.deepEqual(socialSummary([], { today: TODAY }), { through: null, daysBehind: null, platforms: [] });
assert.equal(socialSummary([{ day: "2026-12-20", platform: "instagram", views: 1 }], { today: TODAY }).through, "2026-12-13");

const R = (n, platform, posted_on, views, reach, shares, pulled_at = "2026-12-12T10:00:00Z") => ({ post_url: `https://www.instagram.com/reel/${n}/`, platform, posted_on, views, reach, shares, pulled_at });
const results = [
  R("a", "instagram", "2026-12-01", 600, 500, 5), R("b", "instagram", "2026-12-03", 700, 600, 6), R("c", "instagram", "2026-12-05", 800, 650, 8),
  R("d", "instagram", "2026-12-08", 4000, 3000, 30), R("e", "instagram", "2026-12-09", 1600, 400, 40),
  R("old", "instagram", "2026-09-01", 99999, 1000, 1),
  { ...R("a", "instagram", "2026-12-01", 100, 90, 1, "2026-12-05T10:00:00Z") },
  { ...R("t1", "tiktok", "2026-12-04", 300, 250, 3) },
  { post_url: "not a url", platform: "instagram", posted_on: "2026-12-04", views: 1e6 },
];
const cards = [{ id: "card-d", title: "Pear reveal", schedule: { instagram: { url: "https://instagram.com/reel/d?igsh=1" } } }];
const bp = bestPosts(results, { today: TODAY, cards });
const med = medianOf([600, 700, 800, 4000, 1600]);
assert.equal(bp.median.instagram, med);
assert.equal(bp.median.tiktok, null);
assert.deepEqual(bp.byViews.map((x) => x.key), ["instagram.com/reel/d", "instagram.com/reel/e", "instagram.com/reel/c", "instagram.com/reel/b", "instagram.com/reel/a"]);
assert.equal(bp.byViews[0].vsUsual, 4000 / med);
assert.deepEqual(bp.byViews[0].card, { id: "card-d", title: "Pear reveal" });
assert.equal(bp.byViews[1].card, null);
assert.deepEqual(bp.byShares.map((x) => x.key.split("/").pop()).slice(0, 3), ["e", "c", "t1"]);
assert.equal(bp.byShares[0].shareRate, 0.1);
assert.equal(bp.byShares.length, 5);
assert.deepEqual(bestPosts([], { today: TODAY }), { byViews: [], byShares: [], median: {}, posts: 0 });
assert.deepEqual(bestPosts(undefined, { today: TODAY }).byViews, []);

const pages = [];
for (const day of days("2026-11-25", 20)) {
  pages.push({ day, landing_path: "", sessions: 100 });
  pages.push({ day, landing_path: "/", sessions: day >= "2026-12-07" ? 40 : 20 });
  pages.push({ day, landing_path: "/products/hydration", sessions: 10 });
  pages.push({ day, landing_path: "/pages/qr-altbev", sessions: 99 });
}
const tl = topLandingPages(pages, { today: TODAY });
assert.deepEqual(tl.rows.map((r) => [r.path, r.sessions, r.before, r.change, r.share]), [["/", 280, 140, 1, 0.4], ["/products/hydration", 70, 70, 0, 0.1]]);
assert.equal(tl.total, 700);
assert.deepEqual(topLandingPages([], { today: TODAY }).rows, []);
assert.equal(topLandingPages(Array.from({ length: 30 }, (_, i) => ({ day: "2026-12-10", landing_path: `/p${i}`, sessions: i + 1 })), { today: TODAY }).rows.length, 10);

let tiles = headline({ sessions: withFunnel, klaviyo, social: soc, today: TODAY });
assert.deepEqual(tiles.map((t) => t.key), ["visits", "conversion", "signup", "list", "video"]);
assert.equal(tiles[1].label, "Conversion rate");
assert.equal(headline({ today: "2026-11-20" })[1].label, "Pre-order rate");
assert.equal(tiles.filter((t) => t.loud).length, 0);
assert.equal(tiles[0].value, 700);
const fell = days("2026-11-25", 20).map((day) => ({ day, landing_path: "", sessions: day >= "2026-12-07" ? 40 : 100, cart_sessions: 5, checkout_sessions: 3, completed_sessions: day >= "2026-12-07" ? 1 : 4 }));
tiles = headline({ sessions: fell, klaviyo, social: soc, today: TODAY });
assert.equal(tiles.filter((t) => t.loud).length, 1);
assert.equal(tiles.find((t) => t.loud).key, "visits");
assert.equal(LOUD_DROP, 0.25);
tiles = headline({ sessions: days("2026-11-25", 20).map((day) => ({ day, landing_path: "", sessions: day >= "2026-12-07" ? 80 : 100 })), today: TODAY });
assert.equal(tiles.filter((t) => t.loud).length, 0);
tiles = headline({ today: TODAY });
assert.ok(tiles.every((t) => t.waiting && !t.loud));
assert.equal(headline({ today: "2026-12-14" })[1].label, "Conversion rate");
import { normaliseSocial, BRANDS } from "../src/lib/socialDaily.js";
import { sourceStatus } from "../src/lib/dataSources.js";
const ns = normaliseSocial({ rows: [
  { day: "2026-12-05", platform: "Instagram", views: "1200", reach: 900, shares: 14, saves: null, followers: 1500.4 },
  { day: "2026-12-05", platform: "instagram", views: 1300 },
  { day: "2026-12-05", platform: "youtube", brand_id: 6462234, views: 40 },
  { day: "12/05", platform: "tiktok" }, { day: "2026-12-05", platform: "vine" }, null] }, "2026-12-06T00:00:00Z");
assert.equal(ns.rows.length, 2);
assert.deepEqual([ns.rows[0].brand_id, ns.rows[0].views, ns.rows[0].reach, ns.rows[0].source, ns.rows[1].brand_id], [BRANDS.instagram, 1300, null, "metricool_weekly", 6462234]);
assert.equal(ns.errors.length, 3);
assert.deepEqual(normaliseSocial(undefined).rows, []);
const soc2 = (data) => sourceStatus(data, "2026-12-14T12:00:00Z").find((x) => x.key === "social");
assert.deepEqual(soc2({}).state, "later");
assert.deepEqual([soc2({ social: [{ day: "2026-12-08" }] }).state, soc2({ social: [{ day: "2026-12-08" }] }).detail], ["live", "Weekly pull (Fridays) · covers through Dec 8"]);
assert.equal(soc2({ social: [{ day: "2026-12-01" }] }).state, "stale");
assert.match(soc2({ socialMissing: true }).detail, /migration/);

console.log("digital: all checks passed");
