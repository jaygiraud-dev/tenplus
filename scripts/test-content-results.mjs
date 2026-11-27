import assert from "node:assert/strict";
import { BRAND_IG, BRAND_TIKTOK, NETWORKS, toNum, toDay, igRow, ttRow, normaliseRow, normaliseRows, nextUrl, MAX_PAGES, UPSERT_KEY, pulledOn, pullWindow, statusRow } from "../src/lib/contentResults.js";

const AT = "2026-11-06T13:50:00Z";

assert.equal(BRAND_IG, 6462128);
assert.equal(BRAND_TIKTOK, 6462234);
assert.deepEqual([NETWORKS.instagram.path, NETWORKS.tiktok.path], ["/v2/analytics/reels/instagram", "/v2/analytics/posts/tiktok"]);

assert.equal(toNum("943"), 943);
assert.equal(toNum("8.479999750852585E-4"), 0.0008479999750852585);
for (const v of [null, "", "n/a", undefined, true]) assert.equal(toNum(v), null);
assert.equal(toDay("2026-11-03T10:00:00+0000"), "2026-11-03");
assert.equal(toDay({ dateTime: "2026-11-03T10:00:00", timezone: "UTC" }), "2026-11-03");
assert.equal(toDay({ foo: "2026-11-04T01:00:00Z" }), "2026-11-04");
assert.equal(toDay("2026-11-02T08:00:00Z"), "2026-11-02");
assert.equal(toDay({ dateTime: "2026-11-04T03:30:00Z", timezone: "America/Vancouver" }), "2026-11-03");
assert.equal(toDay({ dateTime: "2026-11-03T23:30:00", timezone: "America/Vancouver" }), "2026-11-03");
assert.equal(toDay({ dateTime: "2026-11-04T03:30:00Z", timezone: "Not/AZone" }), "2026-11-04");
assert.equal(toDay({}), null); assert.equal(toDay(null), null); assert.equal(toDay("soon"), null);

const ig = igRow({ url: "https://www.instagram.com/reel/AAA/", publishedAt: { dateTime: "2026-11-03T12:00:00" }, views: "1204", reach: 900, likes: 55, comments: "3", saved: 12, shares: "7",
  averageWatchTime: "6.5", reelsSkipRate: "8.479999750852585E-4" }, AT);
assert.deepEqual(ig, { post_url: "https://www.instagram.com/reel/AAA/", platform: "instagram", posted_on: "2026-11-03", views: 1204, reach: 900, likes: 55, comments: 3, saves: 12, shares: 7,
  view_rate_3s: null, avg_watch_s: 6.5, skip_rate: 0.0008479999750852585, full_watch_rate: null, for_you_share: null, impression_sources: null, pulled_at: AT });
assert.equal(ig.view_rate_3s, null);

const src = { forYou: 0.88, follow: 0.05, hashtag: 0.01, personalProfile: 0.02, search: 0.03, sound: 0.01 };
const tt = ttRow({ shareUrl: "https://www.tiktok.com/@x/video/1", createTime: "2026-11-02T08:00:00Z", viewCount: "5000", reach: "4100", likeCount: 210, commentCount: 14, shareCount: 33,
  fullVideoWatchedRate: "0.21", averageTimeWatched: 7.2, impressionSources: src }, AT);
assert.equal(tt.saves, null);
assert.deepEqual([tt.posted_on, tt.views, tt.reach, tt.likes, tt.comments, tt.shares, tt.full_watch_rate, tt.avg_watch_s], ["2026-11-02", 5000, 4100, 210, 14, 33, 0.21, 7.2]);
assert.deepEqual(tt.impression_sources, src); assert.equal(tt.for_you_share, 0.88); assert.equal(tt.skip_rate, null);
assert.equal(ttRow({ shareUrl: "u", saved: 9, saves: 9 }, AT).saves, null);

const short = igRow({ url: "https://www.instagram.com/reel/BBB/", views: 10 }, AT);
assert.deepEqual([short.views, short.reach, short.avg_watch_s, short.posted_on], [10, null, null, null]);
const nulls = ttRow({ shareUrl: "u2", viewCount: null, createTime: null, impressionSources: "x" }, AT);
assert.deepEqual([nulls.views, nulls.posted_on, nulls.impression_sources], [null, null, null]);
for (const bad of [{}, null, "x", 5, { url: "  " }]) assert.equal(igRow(bad, AT), null);
assert.equal(ttRow({}, AT), null);
assert.equal(normaliseRow("youtube", { url: "x" }, AT), null);

const rows = normaliseRows("instagram", { data: [{ url: "U1", views: 1 }, null, { url: "U2", views: 2 }, { url: "U1", views: 5 }], page: {} }, AT);
assert.deepEqual(rows.map((r) => [r.post_url, r.views]), [["U1", 5], ["U2", 2]]);
for (const a of [{}, null, { data: "nope" }]) assert.deepEqual(normaliseRows("tiktok", a, AT), []);

assert.equal(nextUrl(undefined), null); assert.equal(nextUrl({}), null); assert.equal(nextUrl({ next: "" }), null);
assert.equal(nextUrl({ next: "https://app.metricool.com/api/v2/analytics/reels/instagram?x=1" }), "https://app.metricool.com/api/v2/analytics/reels/instagram?x=1");
assert.equal(nextUrl({ next: "/api/v2/analytics/reels/instagram?x=2" }), "https://app.metricool.com/api/v2/analytics/reels/instagram?x=2");
assert.equal(nextUrl({ next: "/v2/analytics/reels/instagram?x=3" }), "https://app.metricool.com/api/v2/analytics/reels/instagram?x=3");
assert.throws(() => nextUrl({ next: "https://evil.example/steal" }), /off Metricool/);
assert.throws(() => nextUrl({ next: "abc123" }), /not a URL or path/);
assert.equal(MAX_PAGES, 20);

assert.equal(UPSERT_KEY, "post_url,pulled_on");
assert.equal(pulledOn(AT), "2026-11-06");
assert.equal(pulledOn("2026-11-06T01:00:00Z"), pulledOn("2026-11-06T23:00:00Z"));

assert.deepEqual(pullWindow("2026-11-06T13:50:00Z"), { from: "2026-10-02T00:00:00+00:00", to: "2026-11-06T23:59:59+00:00" });
assert.deepEqual(statusRow("ok", "Synced", AT), { state: "ok", message: "Synced", at: AT });

console.log("content-results: all ok");
