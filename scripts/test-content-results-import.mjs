import assert from "node:assert/strict";
import { normaliseRow, normaliseFile, matchRows, cleanUrl, withPostedLink, describeMatch, linkIndex } from "../src/lib/contentResultsImport.js";

const AT = "2026-11-07T15:00:00Z";
const IG = "https://www.instagram.com/reel/DfSQkMkBzJI/";
const TT_RAW = "https://www.tiktok.com/@wearetenplus/video/7702868776781401375?utm_campaign=tt4d_open_api&utm_source=6853989043827376134";
const TT = "https://www.tiktok.com/@wearetenplus/video/7702868776781401375";

assert.equal(cleanUrl(TT_RAW), TT);
assert.equal(cleanUrl(IG + "?igsh=abc#x"), IG);
assert.equal(cleanUrl("not a link"), null);
assert.equal(cleanUrl(null), null);

let r = normaliseRow({ IGRE01: "2026-11-02", IGRE06: IG, IGRE23: "980", IGRE11: 580, IGRE10: 24, IGRE07: 2, IGRE12: 2, IGRE21: 1, IGRE28: "68.4%", IGRE24: "10.253s" }, AT).row;
assert.deepEqual(r, { post_url: IG, platform: "instagram", posted_on: "2026-11-02", views: 980, reach: 580, likes: 24, comments: 2, saves: 2, shares: 1, view_rate_3s: 68.4, avg_watch_s: 10.253, skip_rate: null, full_watch_rate: null, for_you_share: null, impression_sources: null, pulled_at: AT });

r = normaliseRow({ TKPO01: "2026-11-04T18:00:00", TKPO03: TT_RAW, TKPO07: 440, TKPO11: 392, TKPO08: 2, TKPO09: 0, TKPO10: 0, TKPO13: 0.002478, TKPO15: "5s", TKPO16: 0.987 }, AT).row;
assert.equal(r.post_url, TT);
assert.equal(r.platform, "tiktok");
assert.deepEqual([r.posted_on, r.views, r.reach, r.likes, r.comments, r.shares, r.saves], ["2026-11-04", 440, 392, 2, 0, 0, null]);
assert.deepEqual([r.full_watch_rate, r.avg_watch_s, r.for_you_share, r.view_rate_3s], [0.002478, 5, 0.987, null]);

r = normaliseRow({ url: IG, date: "2026-11-02", views: "1,200", view_rate_3s: 0.684 }, AT).row;
assert.deepEqual([r.platform, r.views, r.view_rate_3s], ["instagram", 1200, 68.4]);
assert.equal(normaliseRow({ url: IG, view_rate_3s: "68.4" }, AT).row.view_rate_3s, 68.4);
assert.equal(normaliseRow({ url: TT_RAW, platform: "TikTok", saves: 5 }, AT).row.saves, null);

assert.ok(normaliseRow({ IGRE23: 5 }, AT).error);
assert.ok(normaliseRow({ url: "https://youtube.com/shorts/x" }, AT).error);
assert.ok(normaliseRow(null, AT).error);
assert.equal(normaliseRow({ url: IG, views: "n/a" }, AT).row.views, null);

const file = { rows: [{ url: IG, views: 10 }, { url: IG + "?x=1", views: 980 }, { url: TT_RAW, views: 440 }, { nope: 1 }] };
let f = normaliseFile(file, AT);
assert.equal(f.rows.length, 2);
assert.equal(f.rows.find((x) => x.platform === "instagram").views, 980);
assert.equal(f.errors.length, 1);
assert.equal(normaliseFile([{ url: IG }], AT).rows.length, 1);
assert.deepEqual(normaliseFile("x", AT), { rows: [], errors: [] });

const cards = [
  { id: "c1", studio_id: "ep4", title: "Ep 4", schedule: { instagram: { status: "posted", url: "https://instagram.com/reel/DfSQkMkBzJI" } } },
  { id: "c2", studio_id: "own-boss", title: "Own boss", schedule: { tiktok: { url: TT + "?is_from_webapp=1" }, instagram: { when: "2026-11-02T08:00" } } },
  { id: "c3", studio_id: "same-day", title: "Same day, no link", schedule: { instagram: { when: "2026-11-02T08:00" } }, publish_date: "2026-11-02" },
  { id: "c4", studio_id: "no-schedule", title: "None", schedule: null },
];
const rows = normaliseFile({ rows: [{ url: IG, date: "2026-11-02", views: 980 }, { url: TT_RAW, views: 440 }, { url: "https://www.instagram.com/reel/ZZZ999/", date: "2026-11-02", views: 7 }] }, AT).rows;
const m = matchRows(rows, cards);
assert.deepEqual(m.matched.map((x) => [x.card.studio_id, x.platform, x.row.views]), [["ep4", "instagram", 980], ["own-boss", "tiktok", 440]]);
assert.equal(m.unmatched.length, 1);
assert.equal(m.unmatched[0].post_url, "https://www.instagram.com/reel/ZZZ999/");
assert.equal(m.ambiguous.length, 0);
const dup = matchRows(rows.slice(0, 1), [...cards, { id: "c5", studio_id: "dup", schedule: { instagram: { url: IG } } }]);
assert.equal(dup.ambiguous.length, 1);
assert.equal(dup.matched.length, 0);
assert.equal(linkIndex([{ id: "x", schedule: { instagram: { url: "" } } }]).size, 0);

assert.deepEqual(withPostedLink({ instagram: { when: "2026-11-02T08:00", mode: "metricool" }, tiktok: { url: "t" } }, "instagram", IG), { instagram: { when: "2026-11-02T08:00", mode: "metricool", url: IG, status: "posted" }, tiktok: { url: "t" } });
assert.deepEqual(withPostedLink(null, "tiktok", TT), { tiktok: { url: TT, status: "posted" } });

const lines = describeMatch(m).join("\n");
assert.match(lines, /MATCH\s+ep4/);
assert.match(lines, /UNLINKED instagram https:\/\/www\.instagram\.com\/reel\/ZZZ999\//);
assert.match(lines, /content-results\.mjs link --card <studio_id> --platform instagram/);

console.log("content-results-import: ok");
