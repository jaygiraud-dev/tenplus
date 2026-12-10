import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Module from "node:module";
import { listIds, combineLists, REVISION, lastDays, rangeOf, pickList, findMetricId, aggregateBody, parseAggregate, formSeriesBody, parseFormSeries, dayRows, statusRow } from "../src/lib/klaviyo.js";

const T = "2026-12-14T12:00:00Z";
assert.deepEqual(lastDays(T, 3), ["2026-12-12", "2026-12-13", "2026-12-14"]);
assert.deepEqual(rangeOf(lastDays(T, 7)), { start: "2026-12-08T00:00:00Z", end: "2026-12-15T00:00:00Z" });
assert.equal(REVISION, "2026-10-15");

const lists = [
  { id: "L1", attributes: { name: "Newsletter", profile_count: 120 } },
  { id: "L2", attributes: { name: "Signup list", profile_count: 1204 } },
  { id: "L3", attributes: { name: "Old", profile_count: null } },
];
assert.deepEqual(pickList(lists), { id: "L2", name: "Signup list", size: 1204 });
assert.deepEqual(pickList(lists, "L1"), { id: "L1", name: "Newsletter", size: 120 });
assert.deepEqual(pickList(lists, "ZZ"), { id: "ZZ", name: null, size: null });
assert.equal(pickList([]), null);
assert.deepEqual(pickList([{ id: "Q", attributes: { name: "Balance Charge Notice - trigger" } }, { id: "R", attributes: { name: "Pre-Launch", profile_count: 62 } }]), { id: "R", name: "Pre-Launch", size: 62 });
assert.equal(pickList([{ id: "Q", attributes: { name: "trigger" } }]), null);

assert.deepEqual(listIds("LIST_A, LIST_B"), ["LIST_A", "LIST_B"]);
assert.deepEqual(listIds(""), []);
const both = combineLists([{ id: "Y", name: "Email Subscribers", size: 26 }, { id: "R", name: "Pre-Launch", size: 62 }], 80);
assert.deepEqual([both.id, both.name, both.size], ["Y,R", "Email Subscribers + Pre-Launch", 80]);
assert.equal(combineLists([{ id: "Y", size: 26 }, { id: "R", size: 62 }]).size, 88);
const agg2 = { data: { attributes: { dates: ["2026-12-14T00:00:00Z"], data: [
  { dimensions: ["Email Subscribers"], measurements: { count: [3] } },
  { dimensions: ["Pre-Launch"], measurements: { count: [0] } },
  { dimensions: ["Balance Charge Notice - trigger"], measurements: { count: [9] } } ] } } };
assert.deepEqual(parseAggregate(agg2, both), { "2026-12-14": 3 });

assert.equal(findMetricId([{ id: "m1", attributes: { name: "Placed Order" } }, { id: "m2", attributes: { name: "subscribed to list" } }]), "m2");
assert.equal(findMetricId([{ id: "m1", attributes: { name: "Placed Order" } }]), null);
const body = aggregateBody("m2", lastDays(T, 7));
assert.deepEqual(body.data.attributes.filter, ["greater-or-equal(datetime,2026-12-08T00:00:00Z)", "less-than(datetime,2026-12-15T00:00:00Z)"]);
assert.deepEqual([body.data.type, body.data.attributes.metric_id, body.data.attributes.interval, body.data.attributes.measurements], ["metric-aggregate", "m2", "day", ["count"]]);

const agg = (groups) => ({ data: { type: "metric-aggregate", attributes: { dates: ["2026-12-13T00:00:00+00:00", "2026-12-14T00:00:00+00:00"], data: groups } } });
const two = agg([{ dimensions: ["Signup list"], measurements: { count: [3, 4] } }, { dimensions: ["Newsletter"], measurements: { count: [1, 1] } }]);
assert.deepEqual(parseAggregate(two, { id: "L2", name: "Signup list" }), { "2026-12-13": 3, "2026-12-14": 4 });
assert.deepEqual(parseAggregate(two, { id: "L1", name: "Newsletter" }), { "2026-12-13": 1, "2026-12-14": 1 });
assert.deepEqual(parseAggregate(two, { id: "L2", name: "Other name" }), { "2026-12-13": 4, "2026-12-14": 5 });
assert.deepEqual(parseAggregate({}, { id: "L2" }), {});

const byDate = { data: { attributes: { results: [
  { groupings: { form_id: "f1" }, statistics: { viewed_form: { "2026-12-13": 100, "2026-12-14": 50 }, submits: { "2026-12-13": 8, "2026-12-14": 2 } } },
  { groupings: { form_id: "f2" }, statistics: { viewed_form: { "2026-12-13": 20 }, submits: { "2026-12-13": 1 } } },
] } } };
assert.deepEqual(parseFormSeries(byDate), { "2026-12-13": { views: 120, submits: 9 }, "2026-12-14": { views: 50, submits: 2 } });
const byArray = { data: { attributes: { date_times: ["2026-12-13T00:00:00+00:00"], results: [{ statistics: { viewed_form: [7], submits: [1] } }] } } };
assert.deepEqual(parseFormSeries(byArray), { "2026-12-13": { views: 7, submits: 1 } });
assert.deepEqual(parseFormSeries({}), {});
assert.equal(formSeriesBody(lastDays(T, 7)).data.type, "form-series-report");

const days = lastDays(T, 3);
const list = { id: "L2", name: "Signup list" };
let rows = dayRows({ days, list, listSize: 1204, subs: { "2026-12-14": 4 }, forms: { "2026-12-14": { views: 50, submits: 2 } }, today: T, syncedAt: "x" });
assert.deepEqual(rows.map((r) => [r.day, r.list_size, r.new_subscribers, r.form_views, r.form_submits]),
  [["2026-12-12", null, 0, 0, 0], ["2026-12-13", null, 0, 0, 0], ["2026-12-14", 1204, 4, 50, 2]]);
rows = dayRows({ days, list, listSize: 1204, subs: {}, forms: null, today: T, syncedAt: "x" });
assert.deepEqual(rows.map((r) => [r.form_views, r.form_submits]), [[null, null], [null, null], [null, null]]);
assert.ok(rows.every((r) => !("email" in r) && !("emails" in r)), "no emails stored");
assert.equal(statusRow("ok", "x".repeat(400), "t").message.length, 300);

const require = createRequire(import.meta.url);
const db = { settings: [], klaviyo_daily: [] };
const table = (name) => {
  const q = {
    upsert: async (r, { onConflict }) => {
      for (const row of [].concat(r)) { const i = db[name].findIndex((x) => x[onConflict] === row[onConflict]); if (i >= 0) db[name][i] = { ...db[name][i], ...row }; else db[name].push(row); }
      return { error: null };
    },
  };
  return q;
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return { createClient: () => ({ from: table, auth: { getUser: async (t) => (t === "user-token" ? { data: { user: { id: "u" } }, error: null } : { data: { user: null }, error: { message: "bad" } }) } }) };
  return realLoad.call(this, request, ...rest);
};
Object.assign(process.env, { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "svc", SUPABASE_ANON_KEY: "anon" });
delete process.env.KLAVIYO_API_KEY; delete process.env.KLAVIYO_LIST_ID;
const calls = [];
let formsOk = true;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const path = url.replace("https://a.klaviyo.com", "");
  calls.push({ method: init.method, path, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
  const reply = (status, json) => ({ ok: status < 400, status, text: async () => JSON.stringify(json) });
  if (init.headers.Authorization !== "Klaviyo-API-Key pk_test") return reply(401, { errors: [{ detail: "Invalid API key" }] });
  if (path === "/api/lists/") return reply(200, { data: lists.map((l) => ({ id: l.id, attributes: { name: l.attributes.name } })), links: {} });
  if (path.startsWith("/api/lists/")) { const id = path.split("/")[3].split("?")[0]; return reply(200, { data: lists.find((l) => l.id === id) }); }
  if (path.startsWith("/api/metrics/")) return reply(200, { data: [{ id: "m1", attributes: { name: "Placed Order" } }, { id: "m2", attributes: { name: "Subscribed to List" } }], links: {} });
  if (path === "/api/metric-aggregates/") return reply(200, agg([{ dimensions: ["Signup list"], measurements: { count: [3, 4] } }]));
  if (path === "/api/form-series-reports/") return formsOk ? reply(200, byDate) : reply(403, { errors: [{ detail: "Missing forms:read scope" }] });
  return reply(404, {});
};
const { handler } = require("../netlify/functions/klaviyo-sync.js");
const call = (body = {}, headers = { authorization: "Bearer user-token" }) => handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });
const status = () => JSON.parse(db.settings.find((s) => s.key === "klaviyo_status").value);

let res = await call();
assert.equal(res.statusCode, 503);
assert.match(JSON.parse(res.body).error, /KLAVIYO_API_KEY/);
assert.deepEqual([status().state, calls.length], ["not_configured", 0]);
db.settings.length = 0;
assert.equal((await call({}, {})).statusCode, 401);
assert.equal(db.settings.length, 0);

process.env.KLAVIYO_API_KEY = "pk_test";
res = await call();
let out = JSON.parse(res.body);
assert.equal(res.statusCode, 200, res.body);
assert.deepEqual([out.ok, out.days, out.list_id, out.list_size, out.forms], [true, 7, "L2", 1204, "read"]);
assert.ok(calls.every((c) => c.headers.revision === REVISION && c.headers.Authorization === "Klaviyo-API-Key pk_test"));
assert.equal(calls.filter((c) => c.method === "POST").length, 2);
assert.equal(db.klaviyo_daily.length, 7);
const today = db.klaviyo_daily.find((r) => r.list_size != null);
assert.deepEqual([today.list_id, today.list_size], ["L2", 1204]);
assert.equal(db.klaviyo_daily.filter((r) => r.list_size != null).length, 1);
assert.equal(status().state, "ok");
assert.ok(!JSON.stringify(db).includes("pk_test"), "the key is never stored");

await call();
assert.equal(db.klaviyo_daily.length, 7);

res = await call({ action: "backfill" });
assert.equal(JSON.parse(res.body).days, 60);
assert.equal(db.klaviyo_daily.length, 60);

process.env.KLAVIYO_LIST_ID = "L1";
calls.length = 0;
out = JSON.parse((await call()).body);
assert.equal(out.list_id, "L1");
assert.ok(!calls.some((c) => c.path === "/api/lists/"), "named list: the collection isn't read");
delete process.env.KLAVIYO_LIST_ID;

formsOk = false;
db.klaviyo_daily.length = 0;
out = JSON.parse((await call()).body);
assert.equal(out.ok, true);
assert.match(out.forms, /^not read: Klaviyo 403: Missing forms:read scope/);
assert.ok(db.klaviyo_daily.every((r) => r.form_views === null && r.form_submits === null));
assert.match(status().message, /form views and submits not read/);
formsOk = true;

db.klaviyo_daily.length = 0;
res = await call({ next_run: "2026-12-14T13:30:00Z", action: "backfill" }, { "x-nf-event": "schedule" });
assert.deepEqual(JSON.parse(res.body), { ok: true });
assert.equal(db.klaviyo_daily.length, 7);

process.env.KLAVIYO_API_KEY = "pk_wrong";
res = await call();
assert.equal(res.statusCode, 502);
assert.match(JSON.parse(res.body).error, /^Klaviyo 401: Invalid API key$/);
assert.deepEqual([status().state, status().message], ["error", "Klaviyo 401: Invalid API key"]);
assert.deepEqual(JSON.parse((await call({}, { "x-nf-event": "schedule" })).body), { ok: false });
assert.equal((await handler({ httpMethod: "OPTIONS", headers: {} })).statusCode, 204);
assert.equal((await handler({ httpMethod: "GET", headers: {} })).statusCode, 405);

{
  const { profileUpsertBody, profileIdFrom, listAddBody, flowStatusFrom, flowIsLive } = await import("../src/lib/klaviyo.js");
  assert.deepEqual(profileUpsertBody({ email: " Pia@X.com ", first_name: "Pia" }), { data: { type: "profile", attributes: { email: "pia@x.com", first_name: "Pia" } } });
  assert.deepEqual(listAddBody(["p1", null]), { data: [{ type: "profile", id: "p1" }] });
  assert.equal(profileIdFrom({ data: { id: "p9" } }), "p9");
  assert.equal(flowStatusFrom({ data: { attributes: { status: "draft" } } }), "draft");
  assert.deepEqual([flowIsLive("live"), flowIsLive("draft"), flowIsLive("manual")], [true, false, false]);

  const gifts = [
    { id: "g1", name: "Pia Fonte", email: "pia@x.com", status: "shipped", review_ask_ok: true, klaviyo_added_at: null },
    { id: "g2", name: "Mum", email: "mum@x.com", status: "delivered", review_ask_ok: false, klaviyo_added_at: null },
    { id: "g3", name: "Don Hayes", email: "don@x.com", status: "delivered", review_ask_ok: true, klaviyo_added_at: null },
  ];
  const sets = []; const updates = [];
  const sb = {
    from(t) {
      const q = { _t: t, _f: [] };
      q.select = () => q; q.in = () => q; q.eq = (c, v) => { q._f.push([c, v]); return q; };
      q.upsert = (row) => { sets.push(row); return Promise.resolve({ error: null }); };
      q.update = (patch) => { q._patch = patch; return q; };
      q.then = (res) => {
        if (q._patch) { updates.push([q._f[0][1], q._patch]); const g = gifts.find((x) => x.id === q._f[0][1]); Object.assign(g, q._patch); return Promise.resolve({ error: null }).then(res); }
        return Promise.resolve({ data: gifts.map((g) => ({ ...g })), error: null }).then(res);
      };
      return q;
    },
  };
  const { reviewAsks } = require("../netlify/functions/_lib/gift-match.js");
  const last = () => JSON.parse(sets[sets.length - 1].value);

  delete process.env.KLAVIYO_WRITE_KEY;
  calls.length = 0;
  let r = await reviewAsks(sb);
  assert.deepEqual([r.state, r.waiting, last().state, calls.length], ["no_key", 2, "no_key", 0]);

  process.env.KLAVIYO_WRITE_KEY = "pk_write";
  let flow = "draft";
  const kcalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace("https://a.klaviyo.com", "");
    kcalls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null });
    const reply = (status, json) => ({ ok: status < 400, status, text: async () => JSON.stringify(json) });
    if (init.headers.Authorization !== "Klaviyo-API-Key pk_write") return reply(401, { errors: [{ detail: "Invalid API key" }] });
    if (path.startsWith("/api/flows/YcZSfM")) return reply(200, { data: { attributes: { status: flow } } });
    if (path === "/api/profiles") { const e = kcalls[kcalls.length - 1].body.data.attributes.email; return e === "don@x.com" ? reply(409, { errors: [{ detail: "dup", meta: { duplicate_profile_id: "pDon" } }] }) : reply(201, { data: { id: "pPia" } }); }
    if (path === "/api/lists/LIST_C/relationships/profiles") return reply(204, {});
    return reply(404, {});
  };
  r = await reviewAsks(sb);
  assert.deepEqual([r.state, r.waiting, last().state], ["flow_not_live", 2, "flow_not_live"]);
  assert.equal(kcalls.filter((c) => c.method === "POST").length, 0);
  assert.equal(gifts.filter((g) => g.klaviyo_added_at).length, 0);

  flow = "live";
  r = await reviewAsks(sb);
  assert.deepEqual([r.state, r.added], ["ok", 2]);
  const adds = kcalls.filter((c) => c.path === "/api/lists/LIST_C/relationships/profiles").map((c) => c.body.data[0].id);
  assert.deepEqual(adds.sort(), ["pDon", "pPia"]);
  assert.deepEqual(kcalls.find((c) => c.path === "/api/profiles").body.data.attributes, { email: "pia@x.com", first_name: "Pia" });
  assert.ok(gifts.find((g) => g.id === "g1").klaviyo_added_at && gifts.find((g) => g.id === "g3").klaviyo_added_at && !gifts.find((g) => g.id === "g2").klaviyo_added_at);
  assert.equal(updates.every(([, p]) => p.updated_by === "Shopify sync"), true);
  const before = kcalls.length;
  r = await reviewAsks(sb);
  assert.deepEqual([r.state, kcalls.length - before], ["nothing_waiting", 0]);
  assert.equal(JSON.stringify(sets).includes("pk_write"), false);
  delete process.env.KLAVIYO_WRITE_KEY;
}

console.log("klaviyo: all checks passed");
