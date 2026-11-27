import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Module from "node:module";
import { totalsQuery, funnelTotalsQuery, FUNNEL_METRICS, TOP_PAGES, withoutFunnel, missingColumn, pagesQuery, trafficQuery, parseTraffic, trafficRows, parseShopifyql, sessionRows, unavailable, ALL_PATHS, SESSION_DAYS } from "../src/lib/shopifySessions.js";
import { isQrPath, qrRef } from "../src/lib/shopifyOrders.js";

assert.equal(isQrPath("/qr-altbev"), true);
assert.equal(isQrPath("/pages/qr-altbev?utm_source=x"), true);
assert.equal(isQrPath("/QR/maya"), true);
assert.equal(isQrPath("/products/hydration"), false);
assert.equal(isQrPath("/pages/qrious"), false);
assert.equal(isQrPath(null), false);
assert.equal(qrRef("/pages/qr-AltBev"), "altbev");
assert.equal(qrRef("/qr/maya"), "maya");

assert.equal(SESSION_DAYS, 35);
assert.equal(totalsQuery(), "FROM sessions SHOW sessions GROUP BY day SINCE startOfDay(-35d) UNTIL today ORDER BY day ASC LIMIT 1000");
assert.equal(funnelTotalsQuery(), "FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout GROUP BY day SINCE startOfDay(-35d) UNTIL today ORDER BY day ASC LIMIT 1000");
assert.deepEqual(FUNNEL_METRICS.length, 3);
assert.match(pagesQuery(), /^FROM sessions SHOW sessions WHERE landing_page_path IS NOT NULL GROUP BY day, landing_page_path SINCE startOfDay\(-35d\) UNTIL today/);

assert.equal(trafficQuery(), "FROM sessions SHOW sessions GROUP BY day, referrer_source, referrer_name SINCE startOfDay(-35d) UNTIL today ORDER BY sessions DESC LIMIT 5000");

const asObjects = { shopifyqlQuery: { parseErrors: [], tableData: { columns: [{ name: "day" }, { name: "sessions" }], rows: [{ day: "2026-12-13", sessions: "310" }, { day: "2026-12-14T00:00:00Z", sessions: 120 }] } } };
assert.deepEqual(parseShopifyql(asObjects).rows, [{ day: "2026-12-13", path: ALL_PATHS, sessions: 310 }, { day: "2026-12-14", path: ALL_PATHS, sessions: 120 }]);
const asArrays = { shopifyqlQuery: { parseErrors: [], tableData: { columns: [{ name: "day" }, { name: "landing_page_path" }, { name: "sessions" }], rows: [["2026-12-13", "/pages/qr-altbev", "40"], ["bad", "/", "1"]] } } };
assert.deepEqual(parseShopifyql(asArrays).rows, [{ day: "2026-12-13", path: "/pages/qr-altbev", sessions: 40 }]);
assert.deepEqual(parseShopifyql({ shopifyqlQuery: { parseErrors: ["Unknown column 'x'"], tableData: null } }), { error: "Unknown column 'x'" });
assert.deepEqual(parseShopifyql({ shopifyqlQuery: { parseErrors: [], tableData: null } }), { error: "no table came back" });
assert.deepEqual(parseShopifyql({}), { error: "no answer" });
assert.equal(unavailable("Shopify: Access denied for shopifyqlQuery field. Required access: `read_reports` access scope."), "Shopify analytics not available: Access denied for shopifyqlQuery field. Required access: `read_reports` access scope.");

const trafficFixture = { shopifyqlQuery: { parseErrors: [], tableData: { columns: [{ name: "day" }, { name: "referrer_source" }, { name: "referrer_name" }, { name: "sessions" }], rows: [
  ["2026-12-13", "Social", "Instagram", "60"], ["2026-12-13", "direct", null, "90"], ["2026-12-13", "social", "instagram", "5"],
  { day: "2026-12-14T00:00:00Z", referrer_source: "search", referrer_name: "Google", sessions: 33 }, ["bad", "x", "y", "1"]] } } };
const tr = parseTraffic(trafficFixture);
assert.equal(tr.rows.length, 4);
assert.deepEqual(trafficRows(tr.rows).map((r) => [r.day, r.source, r.referrer, r.sessions]), [
  ["2026-12-13", "social", "instagram", 65], ["2026-12-13", "direct", "", 90], ["2026-12-14", "search", "google", 33]]);
assert.deepEqual(parseTraffic({ shopifyqlQuery: { parseErrors: ["Unknown dimension 'referrer_name'"], tableData: null } }), { error: "Unknown dimension 'referrer_name'" });
assert.deepEqual(parseTraffic({}), { error: "no answer" });

const funnelFixture = { shopifyqlQuery: { parseErrors: [], tableData: { columns: [{ name: "day" }, { name: "sessions" }, { name: "sessions_with_cart_additions" }, { name: "sessions_that_reached_checkout" }, { name: "sessions_that_completed_checkout" }], rows: [
  { day: "2026-12-13", sessions: "310", sessions_with_cart_additions: "31", sessions_that_reached_checkout: "12", sessions_that_completed_checkout: "6" },
  ["2026-12-14", "120", null, "", "0"]] } } };
assert.deepEqual(parseShopifyql(funnelFixture).rows, [
  { day: "2026-12-13", path: "", sessions: 310, cart: 31, checkout: 12, completed: 6 },
  { day: "2026-12-14", path: "", sessions: 120, cart: null, checkout: null, completed: 0 }]);
assert.ok(!("cart" in parseShopifyql(asObjects).rows[0]), "no funnel keys when Shopify did not return them");

const rows = sessionRows(
  [{ day: "2026-12-13", sessions: 310 }, { day: "2026-12-14", sessions: 120 }],
  [{ day: "2026-12-13", path: "/", sessions: 200 }, { day: "2026-12-13", path: "/pages/QR-AltBev", sessions: 40 }, { day: "2026-12-13", path: "/qr-altbev", sessions: 5 },
    { day: "2026-12-14", path: "/products/hydration", sessions: 9 }, { day: "2026-12-14", path: "/qr/maya", sessions: 11 }],
);
assert.deepEqual(rows.map((r) => [r.day, r.landing_path, r.sessions]), [
  ["2026-12-13", "", 310], ["2026-12-14", "", 120], ["2026-12-13", "/pages/qr-altbev", 40], ["2026-12-13", "/qr-altbev", 5], ["2026-12-14", "/qr/maya", 11],
  ["2026-12-13", "/", 200], ["2026-12-14", "/products/hydration", 9]]);
assert.ok(rows.every((r) => !("cart_sessions" in r)), "no funnel columns when none were read");
const many = Array.from({ length: 14 }, (_, i) => ({ day: "2026-12-13", path: `/p${String(i).padStart(2, "0")}`, sessions: 100 - i }));
many.push({ day: "2026-12-13", path: "/P00", sessions: 1 }, { day: "2026-12-13", path: "/qr-x", sessions: 500 });
const topRows = sessionRows([{ day: "2026-12-13", sessions: 900 }], many);
const plain = topRows.filter((r) => r.landing_path && !isQrPath(r.landing_path));
assert.equal(plain.length, TOP_PAGES);
assert.deepEqual([plain[0].landing_path, plain[0].sessions, plain[9].landing_path], ["/p00", 101, "/p09"]);
assert.equal(topRows.filter((r) => isQrPath(r.landing_path)).length, 1);
const fr = sessionRows(parseShopifyql(funnelFixture).rows, [{ day: "2026-12-13", path: "/qr-a", sessions: 4 }]);
assert.deepEqual(fr.map((r) => [r.landing_path, r.cart_sessions, r.checkout_sessions, r.completed_sessions]), [["", 31, 12, 6], ["", null, null, 0], ["/qr-a", null, null, null]]);
assert.deepEqual(Object.keys(withoutFunnel(fr)[0]).sort(), ["day", "landing_path", "sessions"]);
assert.equal(missingColumn({ code: "PGRST204", message: "Could not find the 'cart_sessions' column" }), true);
assert.equal(missingColumn({ message: "boom" }), false);

const require = createRequire(import.meta.url);
const db = { settings: [], store_sessions_daily: [], store_traffic_daily: [] };
let trafficTableGone = false, funnelColsGone = false;
const table = (name) => ({
  upsert: async (r, { onConflict }) => {
    if (name === "store_traffic_daily" && trafficTableGone) return { error: { code: "42P01", message: 'relation "public.store_traffic_daily" does not exist' } };
    if (name === "store_sessions_daily" && funnelColsGone && [].concat(r).some((x) => "cart_sessions" in x)) return { error: { code: "PGRST204", message: "Could not find the 'cart_sessions' column of 'store_sessions_daily' in the schema cache" } };
    const keys = onConflict.split(",");
    for (const row of [].concat(r)) { const i = db[name].findIndex((x) => keys.every((k) => x[k] === row[k])); if (i >= 0) db[name][i] = { ...db[name][i], ...row }; else db[name].push(row); }
    return { error: null };
  },
});
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return { createClient: () => ({ from: table, auth: { getUser: async (t) => (t === "user-token" ? { data: { user: { id: "u" } }, error: null } : { data: { user: null }, error: { message: "bad" } }) } }) };
  return realLoad.call(this, request, ...rest);
};
Object.assign(process.env, { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "svc", SUPABASE_ANON_KEY: "anon" });
for (const k of ["SHOPIFY_SHOP", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET", "SHOPIFY_ACCESS_TOKEN"]) delete process.env[k];
const calls = [];
let mode = "ok";
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.endsWith("/admin/oauth/access_token")) { calls.push({ kind: "token" }); return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: "tok24h", scope: "read_orders,read_customers" }) }; }
  const req = JSON.parse(init.body);
  calls.push({ kind: "graphql", q: req.variables.q, token: init.headers["X-Shopify-Access-Token"], url });
  if (mode === "no_scope") return { ok: true, status: 200, json: async () => ({ errors: [{ message: "Access denied for shopifyqlQuery field. Required access: `read_reports` access scope." }] }) };
  if (/parseWarnings/.test(req.query)) return { ok: true, status: 200, json: async () => ({ errors: [{ message: "Field 'parseWarnings' doesn't exist on type 'ShopifyqlQueryResponse'" }] }) };
  const isTraffic = /referrer_source/.test(req.variables.q);
  if (isTraffic && mode === "traffic_refused") return { ok: true, status: 200, json: async () => ({ data: { shopifyqlQuery: { parseErrors: ["Unknown dimension 'referrer_name'"], tableData: null } } }) };
  if (isTraffic) return { ok: true, status: 200, json: async () => ({ data: { shopifyqlQuery: trafficFixture.shopifyqlQuery } }) };
  const isPages = /landing_page_path/.test(req.variables.q);
  if (isPages && mode === "pages_refused") return { ok: true, status: 200, json: async () => ({ data: { shopifyqlQuery: { parseErrors: ["Cannot group by day and landing_page_path"], tableData: null } } }) };
  const isFunnel = /sessions_with_cart_additions/.test(req.variables.q);
  if (isFunnel && mode === "funnel_refused") return { ok: true, status: 200, json: async () => ({ data: { shopifyqlQuery: { parseErrors: ["Unknown metric 'sessions_that_reached_checkout'"], tableData: null } } }) };
  return { ok: true, status: 200, json: async () => ({ data: { shopifyqlQuery: isPages ? asArrays.shopifyqlQuery : isFunnel ? funnelFixture.shopifyqlQuery : asObjects.shopifyqlQuery } }) };
};
const { handler } = require("../netlify/functions/shopify-sessions.js");
const call = (body = {}, headers = { authorization: "Bearer user-token" }) => handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });
const status = () => JSON.parse(db.settings.find((s) => s.key === "shopify_sessions_status").value);

let res = await call();
assert.equal(res.statusCode, 503);
assert.equal((await call({}, {})).statusCode, 401);
assert.equal(calls.length, 0);

Object.assign(process.env, { SHOPIFY_SHOP: "tenplus", SHOPIFY_CLIENT_ID: "cid", SHOPIFY_CLIENT_SECRET: "csecret" });
res = await call();
let out = JSON.parse(res.body);
assert.equal(res.statusCode, 200, res.body);
assert.deepEqual([out.ok, out.days, out.rows, out.funnel, out.qr_pages, out.traffic, out.traffic_rows], [true, 2, 3, "read", "read", "read", 3]);
const g = calls.filter((c) => c.kind === "graphql");
assert.equal(g.length, 3);
assert.ok(g.every((c) => c.token === "tok24h" && c.url.startsWith("https://tenplus.myshopify.com/admin/api/")));
assert.deepEqual(g.map((c) => c.q), [funnelTotalsQuery(), pagesQuery(), trafficQuery()]);
assert.deepEqual(db.store_traffic_daily.map((r) => [r.day, r.source, r.referrer, r.sessions]), [["2026-12-13", "social", "instagram", 65], ["2026-12-13", "direct", "", 90], ["2026-12-14", "search", "google", 33]]);
assert.deepEqual(db.store_sessions_daily.map((r) => [r.day, r.landing_path, r.sessions, r.cart_sessions, r.checkout_sessions, r.completed_sessions]), [
  ["2026-12-13", "", 310, 31, 12, 6], ["2026-12-14", "", 120, null, null, 0], ["2026-12-13", "/pages/qr-altbev", 40, null, null, null]]);
assert.equal(status().state, "ok");

await call();
assert.equal(db.store_sessions_daily.length, 3);
assert.equal(db.store_traffic_daily.length, 3);

mode = "funnel_refused";
db.store_sessions_daily.length = 0; db.store_traffic_daily.length = 0;
calls.length = 0;
out = JSON.parse((await call()).body);
assert.deepEqual([out.ok, out.rows, out.qr_pages, out.traffic], [true, 3, "read", "read"]);
assert.match(out.funnel, /^not read: Unknown metric/);
assert.deepEqual(calls.filter((c) => c.kind === "graphql").map((c) => c.q).slice(0, 2), [funnelTotalsQuery(), totalsQuery()]);
assert.deepEqual(db.store_sessions_daily.map((r) => [r.landing_path, r.sessions, "cart_sessions" in r]), [["", 310, false], ["", 120, false], ["/pages/qr-altbev", 40, false]]);
assert.match(status().message, /^Synced; store funnel not read: Unknown metric/);

mode = "ok"; funnelColsGone = true;
db.store_sessions_daily.length = 0;
out = JSON.parse((await call()).body);
assert.equal(out.ok, true);
assert.match(out.funnel, /^not read: columns not created yet/);
assert.equal(db.store_sessions_daily.length, 3);
assert.ok(db.store_sessions_daily.every((r) => !("cart_sessions" in r)));
funnelColsGone = false;

mode = "traffic_refused";
db.store_sessions_daily.length = 0; db.store_traffic_daily.length = 0;
out = JSON.parse((await call()).body);
assert.deepEqual([out.ok, out.rows, out.qr_pages], [true, 3, "read"]);
assert.match(out.traffic, /^not read: Unknown dimension/);
assert.equal(db.store_traffic_daily.length, 0);
assert.equal(status().state, "ok");
assert.match(status().message, /^Synced; traffic by source not read: Unknown dimension/);

mode = "ok"; trafficTableGone = true;
out = JSON.parse((await call()).body);
assert.equal(out.ok, true);
assert.match(out.traffic, /^not read: table not created yet/);
assert.match(status().message, /traffic by source not read: table not created yet/);
trafficTableGone = false;

mode = "pages_refused";
db.store_sessions_daily.length = 0; db.store_traffic_daily.length = 0;
out = JSON.parse((await call()).body);
assert.deepEqual([out.ok, out.rows], [true, 2]);
assert.equal(out.traffic, "read");
assert.match(out.qr_pages, /^not read: Cannot group by day/);
assert.match(status().message, /QR pages not read/);

mode = "no_scope";
db.store_sessions_daily.length = 0;
res = await call();
out = JSON.parse(res.body);
assert.equal(res.statusCode, 200);
assert.equal(out.ok, false);
assert.match(out.unavailable, /^Shopify analytics not available: Access denied for shopifyqlQuery field/);
assert.match(out.needs, /read_reports/);
assert.equal(status().state, "unavailable");
assert.equal(db.store_sessions_daily.length, 0);

assert.deepEqual(JSON.parse((await call({ next_run: "2026-12-14T13:40:00Z" }, { "x-nf-event": "schedule" })).body), { ok: false });
mode = "ok";
assert.deepEqual(JSON.parse((await call({ next_run: "2026-12-14T13:40:00Z" }, { "x-nf-event": "schedule" })).body), { ok: true });
assert.equal(db.store_sessions_daily.length, 3);

globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: "invalid_client" }) });
res = await call();
assert.equal(res.statusCode, 502);
assert.match(JSON.parse(res.body).error, /Shopify token 400: invalid_client/);
assert.equal(status().state, "error");
assert.equal((await handler({ httpMethod: "OPTIONS", headers: {} })).statusCode, 204);

{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../netlify/functions/shopify-sessions.js", import.meta.url), "utf8");
  assert.ok(!/parseWarnings/.test(src.match(/const QUERY = "([^"]+)"/)[1]), "QUERY must not ask for parseWarnings");
  assert.equal((src.match(/gql\(/g) || []).length, 1, "all ShopifyQL goes through one gql call");
  for (const q of [totalsQuery(), funnelTotalsQuery(), pagesQuery(), trafficQuery()]) assert.ok(!/parseWarnings/.test(q));
  const lib = readFileSync(new URL("../src/lib/shopifySessions.js", import.meta.url), "utf8");
  assert.ok(!/parseWarnings\s*[{}\n]|\bparseWarnings\b\s*$/m.test(lib.replace(/\/\/.*$/gm, "")), "no parseWarnings outside comments");
}

console.log("shopify-sessions: all checks passed");
