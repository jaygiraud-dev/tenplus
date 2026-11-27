import assert from "node:assert/strict";
import { sourceStatus, SOURCES, STATE_TONE, STATE_LABEL } from "../src/lib/dataSources.js";
import { sourceFlags } from "../src/lib/planFlags.js";
import { bannedWords } from "../src/lib/planV2.js";

const T = "2026-12-14T12:00:00Z";
const by = (rows) => Object.fromEntries(rows.map((r) => [r.key, r]));

let r = by(sourceStatus({}, T));
assert.deepEqual([r.shopify.state, r.shopify.detail], ["missing", "Not synced yet"]);
assert.equal(r.adspend.state, "stale");
assert.equal(r.adspend.detail, "No recent spend rows");
assert.deepEqual(["tiktok", "klaviyo", "sessions"].map((k) => r[k].state), ["missing", "missing", "missing"]);
assert.equal(r.distributor.state, "later");

r = by(sourceStatus({ shopifySyncedAt: "2026-12-14T11:20:00Z" }, T));
assert.deepEqual([r.shopify.state, r.shopify.detail], ["live", "Synced today"]);
r = by(sourceStatus({ shopifySyncedAt: "2026-12-10T11:20:00Z", orders: [{ created_at: "2026-12-13T00:00:00Z" }] }, T));
assert.equal(r.shopify.state, "stale");
r = by(sourceStatus({ orders: [{ created_at: "2026-12-12T00:00:00Z" }, { created_at: "2026-12-01T00:00:00Z" }] }, T));
assert.deepEqual([r.shopify.state, r.shopify.detail], ["live", "Newest order 2 days ago"]);
r = by(sourceStatus({ orders: [{ created_at: "2026-11-01T00:00:00Z" }] }, T));
assert.equal(r.shopify.state, "stale");

r = by(sourceStatus({ spend: [{ date: "2026-12-12", amount: 10 }, { date: "2026-12-13", amount: 12 }, { date: "2026-11-01", amount: 5 }] }, T));
assert.deepEqual([r.adspend.state, r.adspend.detail], ["live", "2 spend rows in the last 3 days"]);
r = by(sourceStatus({ spend: [{ date: "2026-12-01", amount: 10 }] }, T));
assert.equal(r.adspend.state, "stale");

const kRow = (day, extra = {}) => ({ day, list_size: null, new_subscribers: 1, ...extra });
r = by(sourceStatus({ klaviyo: [kRow("2026-12-13", { list_size: 1204 }), kRow("2026-12-12")], sessions: [{ day: "2026-12-12", landing_path: "", sessions: 90 }] }, T));
assert.deepEqual([r.klaviyo.state, r.klaviyo.detail], ["live", "Newest day yesterday · 1,204 on the list"]);
assert.deepEqual([r.sessions.state, r.sessions.detail], ["live", "Newest day 2 days ago"]);
assert.deepEqual(sourceFlags(Object.values(r), T), []);
r = by(sourceStatus({ klaviyo: [kRow("2026-12-11")], sessions: [{ day: "2026-12-11", landing_path: "", sessions: 5 }] }, T));
assert.deepEqual([r.klaviyo.state, r.klaviyo.detail], ["stale", "Newest day 3 days ago"]);
assert.equal(r.sessions.state, "stale");
r = by(sourceStatus({ klaviyoMissing: true, sessionsMissing: true }, T));
assert.deepEqual([r.klaviyo.state, r.klaviyo.detail], ["missing", "Table not created yet (migration not run)"]);
assert.equal(r.sessions.detail, "Table not created yet (migration not run)");
r = by(sourceStatus({ klaviyoStatus: { state: "not_configured", message: "Klaviyo key not set (KLAVIYO_API_KEY in Netlify)" }, sessionsStatus: { state: "unavailable", message: "Shopify analytics not available: Access denied for shopifyqlQuery field" } }, T));
assert.equal(r.klaviyo.detail, "Klaviyo key not set (KLAVIYO_API_KEY in Netlify)");
assert.equal(r.sessions.detail, "Shopify analytics not available: Access denied for shopifyqlQuery field");
assert.deepEqual([r.klaviyo.state, r.sessions.state], ["missing", "missing"]);
r = by(sourceStatus({ klaviyoStatus: { state: "error", message: "Klaviyo 401: Invalid API key" } }, T));
assert.deepEqual([r.klaviyo.state, r.klaviyo.detail], ["missing", "Last sync failed: Klaviyo 401: Invalid API key"]);
r = by(sourceStatus({ klaviyo: [kRow("2026-12-01")], klaviyoStatus: { state: "error", message: "Klaviyo 429: slow down" } }, T));
assert.equal(r.klaviyo.state, "stale");
r = by(sourceStatus({ klaviyo: [kRow("2026-12-14")], klaviyoStatus: { state: "not_configured", message: "x" } }, T));
assert.equal(r.klaviyo.state, "live");

for (const s of sourceStatus({}, T)) {
  assert.ok(s.label && s.feeds && s.detail, s.key);
  assert.ok(s.state in STATE_LABEL && s.state in STATE_TONE, s.key);
}
assert.equal(new Set(SOURCES.map((s) => s.key)).size, SOURCES.length);
assert.equal(STATE_TONE.missing, "amber");
assert.equal(STATE_TONE.later, null);

const fl = sourceFlags(sourceStatus({}, T), T);
assert.deepEqual(fl.map((f) => [f.key, f.kind, f.tone]), [["source:klaviyo:2026-W51", "source", "amber"]]);
assert.equal(fl[0].title, "Klaviyo isn't connected: email list growth can't be counted");
assert.equal(sourceFlags(sourceStatus({}, "2026-12-21T12:00:00Z"), "2026-12-21T12:00:00Z")[0].key, "source:klaviyo:2026-W52");
const live = sourceStatus({}, T).map((s) => (s.key === "klaviyo" ? { ...s, state: "live" } : s));
assert.deepEqual(sourceFlags(live, T), []);
for (const f of fl) assert.deepEqual(bannedWords(f.title + " " + f.detail), [], f.title);

console.log("data-sources: all checks passed");
