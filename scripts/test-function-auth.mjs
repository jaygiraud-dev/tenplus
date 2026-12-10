#!/usr/bin/env node

import { createRequire } from "node:module";
import Module from "node:module";

const require = createRequire(import.meta.url);

const SERVICE_KEY = "service-key-for-tests";
const USER_TOKEN = "signed-in-user-token";
Object.assign(process.env, {
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_KEY: SERVICE_KEY,
  ANTHROPIC_API_KEY: "anthropic",
  SLACK_WEBHOOK_URL: "https://hooks.slack.example/T000",
  URL: "https://mytenplus.com",
});
for (const k of Object.keys(process.env)) if (/^(META_|GOOGLE_ADS_|KLAVIYO_|SHOPIFY_|METRICOOL_)/.test(k)) delete process.env[k];

const googleCalls = [];
const gmailQueries = [];
const dbWrites = [];
const dbReads = [];
const fetches = [];
const reset = () => { googleCalls.length = gmailQueries.length = dbWrites.length = dbReads.length = fetches.length = 0; };

const googleApi = (name, path = []) => new Proxy(function () {}, {
  get: (_t, prop) => prop === "then" ? undefined : googleApi(name, [...path, prop]),
  apply: async (_t, _this, [params = {}]) => {
    const call = [name, ...path].join(".");
    googleCalls.push(call);
    if (call === "gmail.users.messages.list") {
      gmailQueries.push(params.q);
      return { data: { messages: Array.from({ length: 7 }, (_, i) => ({ id: `m${i}` })) } };
    }
    if (call === "gmail.users.messages.get") throw new Error("stub: no message bodies");
    return { data: { id: "f1", files: [], drives: [] } };
  },
});
const googleStub = {
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    drive: () => googleApi("drive"),
    gmail: () => googleApi("gmail"),
  },
};

const SETTINGS = [
  { key: "gmail_refresh_token_hendra", value: "refresh" },
  { key: "gmail_email_hendra", value: "hendra@gherbal.com" },
];
const query = (table) => {
  let op = "select";
  const q = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") {
        const data = op === "select" && table === "settings" ? SETTINGS : op === "select" ? [] : null;
        if (op === "select") dbReads.push(table); else dbWrites.push(`${op}:${table}`);
        return (res) => res({ data, error: null, count: 0 });
      }
      if (prop === "maybeSingle" || prop === "single") return async () => {
        dbReads.push(table);
        return { data: null, error: null };
      };
      return (..._args) => { if (["insert", "upsert", "update", "delete"].includes(prop)) op = prop; return q; };
    },
  });
  return q;
};
const supabaseStub = {
  createClient: () => ({
    auth: {
      getUser: async (token) => token === USER_TOKEN
        ? { data: { user: { id: "u1", email: "hendra@gherbal.com" } }, error: null }
        : { data: { user: null }, error: { message: "invalid JWT" } },
    },
    from: (table) => query(table),
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ upload: async () => ({ data: {}, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  }),
};
const anthropicStub = class { constructor() { this.messages = { create: async () => { googleCalls.push("anthropic"); return { content: [{ type: "text", text: "{}" }] }; } }; } };

globalThis.fetch = async (url, init = {}) => {
  fetches.push({ url: String(url), headers: init.headers || {} });
  return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return supabaseStub;
  if (request === "googleapis") return googleStub;
  if (request === "@anthropic-ai/sdk") return anthropicStub;
  return realLoad.call(this, request, ...rest);
};
const fn = (name) => require(`../netlify/functions/${name}.js`).handler;
const drive = fn("drive"), gmailStatus = fn("gmail-status"), notify = fn("notify");
const scanInbox = fn("scan-inbox"), dailyDigest = fn("daily-digest"), adSpend = fn("ad-spend-sync");
const shopifyOrders = fn("shopify-orders");
const contentResults = fn("content-results");
const contentFootage = fn("content-footage");
const contentJob = fn("content-job-background");
const contentChat = fn("content-chat-background");
const competitorSync = fn("competitor-sync");
const cogsRefresh = fn("cogs-refresh");
const klaviyoSync = fn("klaviyo-sync"), shopifySessions = fn("shopify-sessions");
const outreachSend = fn("outreach-send"), outreachBg = fn("outreach-background");
const mailFn = fn("mail");
const formsFn = fn("forms-background");
const mailFilesFn = fn("mail-files");
const pushFn = fn("push");
Module._load = realLoad;

const USER = { Authorization: `Bearer ${USER_TOKEN}` };
const SERVICE = { authorization: `Bearer ${SERVICE_KEY}` };
const TICK_HEADERS = { "x-nf-event": "schedule", "user-agent": "Netlify Clockwork" };
const TICK_BODY = { next_run: "2026-10-02T14:00:00.000Z" };
const post = (handler, body, headers = {}) => handler({ httpMethod: "POST", headers, body: JSON.stringify(body) });
const get = (handler, headers = {}) => handler({ httpMethod: "GET", headers, body: null });

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const run = async (name, call, wantStatus) => {
  reset();
  const r = await call();
  eq(`${name} → ${wantStatus}`, r.statusCode, wantStatus);
  return r;
};
const nothingReached = (name) => {
  eq(`${name} → nothing reached Google`, googleCalls, []);
  eq(`${name} → nothing written`, dbWrites, []);
  eq(`${name} → nothing read`, dbReads, []);
  eq(`${name} → nothing posted`, fetches.map((f) => f.url), []);
};
const corsAllowsAuth = async (name, handler) => {
  const pre = await handler({ httpMethod: "OPTIONS", headers: {} });
  eq(`${name} OPTIONS → 204`, pre.statusCode, 204);
  eq(`${name} CORS allows the Authorization header`, /Authorization/.test(pre.headers["Access-Control-Allow-Headers"]), true);
};

console.log("\ndrive");
const DRIVE_ACTIONS = [
  { action: "delete", file_id: "f-po" },
  { action: "trash_folders", file_ids: ["f1", "f2"] },
  { action: "rename", file_id: "f1", name: "gone" },
  { action: "upload", filename: "x.txt", data_b64: "eA==" },
  { action: "mkdir", name: "x" },
  { action: "download", file_id: "f1" },
  { action: "search", q: "invoice" },
  { action: "list_files", parent: "root" },
  { action: "sync_supplier_folders", parent_folder_id: "p1", suppliers: [{ id: "s1", name: "x" }] },
  { action: "save_po_to_drive", po_id: "po-1" },
];
for (const body of DRIVE_ACTIONS) {
  await run(`${body.action} with no header`, () => post(drive, body), 401);
  nothingReached(`${body.action} with no header`);
}
await run("delete with a token Supabase rejects", () => post(drive, DRIVE_ACTIONS[0], { authorization: "Bearer forged" }), 401);
nothingReached("forged token");
await run("delete with the anon key", () => post(drive, DRIVE_ACTIONS[0], { authorization: "Bearer anon" }), 401);
await run("delete with the service key (no server caller — not accepted)", () => post(drive, DRIVE_ACTIONS[0], SERVICE), 401);
nothingReached("service key on drive");

await run("signed-in user trashes a PO copy (Production Planner)", () => post(drive, DRIVE_ACTIONS[0], USER), 200);
eq("… one Drive call", googleCalls, ["drive.files.update"]);
await run("signed-in user lists shared drives (Drive tab)", () => post(drive, { action: "list_drives" }, USER), 200);
eq("… one Drive call", googleCalls, ["drive.drives.list"]);
await corsAllowsAuth("drive", drive);

console.log("\ngmail-status");
await run("disconnect Hendra with no header", () => post(gmailStatus, { action: "disconnect", account: "hendra" }), 401);
nothingReached("disconnect with no header");
await run("disconnect Dylan with no header", () => post(gmailStatus, { action: "disconnect", account: "dylan" }), 401);
nothingReached("disconnect Dylan with no header");
await run("status GET with no header", () => get(gmailStatus), 401);
nothingReached("status GET with no header");
await run("disconnect with a forged token", () => post(gmailStatus, { action: "disconnect", account: "hendra" }, { authorization: "Bearer forged" }), 401);
nothingReached("disconnect with a forged token");
await run("PUT is not a method it serves", () => gmailStatus({ httpMethod: "PUT", headers: USER, body: "{}" }), 405);

const st = await run("signed-in user reads status (profile menu)", () => get(gmailStatus, USER), 200);
eq("… Hendra shows connected", JSON.parse(st.body).hendra.connected, true);
await run("signed-in user disconnects Hendra (profile menu)", () => post(gmailStatus, { action: "disconnect", account: "hendra" }, USER), 200);
eq("… the four settings rows are deleted", dbWrites, ["delete:settings"]);
await corsAllowsAuth("gmail-status", gmailStatus);

console.log("\nnotify");
const ping = { target_user: "both", source_user: "x", type: "review_request", title: "Click this", link: "https://evil.example" };
await run("notify with no header", () => post(notify, ping), 401);
nothingReached("notify with no header");
await run("signed-in user requests a review (Content board)", () => post(notify, ping, USER), 200);
eq("… saved to the bell", dbWrites, ["insert:notifications"]);
eq("… posted to Slack", fetches.map((f) => f.url), [process.env.SLACK_WEBHOOK_URL]);
await corsAllowsAuth("notify", notify);

console.log("\npush");
await run("push subscribe with no header", () => post(pushFn, { action: "subscribe", subscription: { endpoint: "https://evil.example/x", keys: { p256dh: "a", auth: "b" } } }), 401);
nothingReached("push subscribe with no header");
await run("push test with a forged token", () => post(pushFn, { action: "test" }, { authorization: "Bearer forged" }), 401);
nothingReached("push test with a forged token");
await run("push with the service key is refused (people only)", () => post(pushFn, { action: "key" }, SERVICE), 401);
nothingReached("push with the service key");
await corsAllowsAuth("push", pushFn);

console.log("\nscan-inbox");
await run("scan with no header", () => post(scanInbox, { since: "2020-01-01", full: true }), 401);
nothingReached("scan with no header");
await run("scan GET with no header", () => get(scanInbox), 401);
nothingReached("scan GET with no header");
await run("scan with a forged token", () => post(scanInbox, {}, { authorization: "Bearer forged" }), 401);
nothingReached("scan with a forged token");

const userScan = await run("signed-in user scans (Expenses › Scan inbox)", () => post(scanInbox, { driver: "client" }, USER), 200);
eq("… full report comes back", "sample_subjects" in JSON.parse(userScan.body), true);
eq("… screen-driven scan does not chain", fetches.length, 0);

const SINCE_2020 = `after:${Date.UTC(2020, 0, 1) / 1000}`;
const tick = await run("Netlify schedule tick", () => post(scanInbox, TICK_BODY, TICK_HEADERS), 200);
eq("… counts only", Object.keys(JSON.parse(tick.body)).sort(), ["new_documents", "processed", "remaining"]);
eq("… listed the inbox", gmailQueries.length > 0, true);
const chain = fetches.find((f) => f.url.endsWith("/.netlify/functions/scan-inbox"));
eq("… chains on the backlog", !!chain, true);
eq("… chain call carries the service key", chain?.headers.Authorization, `Bearer ${SERVICE_KEY}`);

const forged = await run("forged tick asking for a 2020 backfill",
  () => post(scanInbox, { ...TICK_BODY, since: "2020-01-01", full: true, driver: "client" }), 200);
eq("… backfill ignored", gmailQueries.some((q) => q.includes(SINCE_2020)), false);
eq("… no mail subjects or accounts back", Object.keys(JSON.parse(forged.body)).sort(), ["new_documents", "processed", "remaining"]);

const chained = await run("chain call with the service key", () => post(scanInbox, { chain: 1 }, SERVICE), 200);
eq("… full report", "per_account" in JSON.parse(chained.body), true);
await run("a signed-in user's backfill", () => post(scanInbox, { since: "2020-01-01", driver: "client" }, USER), 200);
eq("… backfill honoured", gmailQueries.some((q) => q.includes(SINCE_2020)), true);
await corsAllowsAuth("scan-inbox", scanInbox);

console.log("\ndaily-digest");
await run("digest GET with no header (a crawler)", () => get(dailyDigest), 401);
nothingReached("digest GET with no header");
await run("digest POST with no header", () => post(dailyDigest, {}), 401);
nothingReached("digest POST with no header");
const dTick = await run("Netlify schedule tick", () => post(dailyDigest, TICK_BODY, TICK_HEADERS), 200);
eq("… posted to Slack", fetches.map((f) => f.url), [process.env.SLACK_WEBHOOK_URL]);
eq("… answers sent only", Object.keys(JSON.parse(dTick.body)), ["sent"]);
await run("tick with only the next_run body", () => post(dailyDigest, TICK_BODY), 200);
const dUser = await run("signed-in user", () => post(dailyDigest, {}, USER), 200);
eq("… with counts", "counts" in JSON.parse(dUser.body), true);

console.log("\nad-spend-sync");
await run("sync with no header", () => post(adSpend, {}), 401);
nothingReached("sync with no header");
const aTick = await run("Netlify schedule tick", () => post(adSpend, TICK_BODY, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(aTick.body)), ["ok"]);
const aUser = await run("signed-in user", () => post(adSpend, {}, USER), 200);
eq("… with results", "results" in JSON.parse(aUser.body), true);
await corsAllowsAuth("ad-spend-sync", adSpend);

console.log("\nshopify-orders");
await run("sync with no header", () => post(shopifyOrders, {}), 401);
nothingReached("sync with no header");
await run("signed-in user before Shopify is connected", () => post(shopifyOrders, {}, USER), 503);
process.env.SHOPIFY_SHOP = "tenplus.myshopify.com"; process.env.SHOPIFY_ACCESS_TOKEN = "shpat_test";
const sTick = await run("Netlify schedule tick", () => post(shopifyOrders, { action: "backfill" }, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(sTick.body)), ["ok"]);
const sUser = await run("signed-in user", () => post(shopifyOrders, {}, USER), 200);
eq("… with counts", ["fetched", "upserted"].every((k) => k in JSON.parse(sUser.body)), true);
await run("the service key (analytics routine)", () => post(shopifyOrders, {}, SERVICE), 200);
delete process.env.SHOPIFY_SHOP; delete process.env.SHOPIFY_ACCESS_TOKEN;
await corsAllowsAuth("shopify-orders", shopifyOrders);

console.log("\ncogs-refresh");
await run("refresh with no header", () => post(cogsRefresh, {}), 401);
nothingReached("refresh with no header");
await run("refresh with a forged token", () => post(cogsRefresh, {}, { authorization: "Bearer forged" }), 401);
nothingReached("refresh with a forged token");
await run("the service key (no caller needs it — not accepted)", () => post(cogsRefresh, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(cogsRefresh, USER), 405);
const cogsTick = await run("Netlify schedule tick", () => post(cogsRefresh, TICK_BODY, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(cogsTick.body)), ["ok"]);
const cUser = await run("signed-in user", () => post(cogsRefresh, {}, USER), 200);
eq("… with before / after", ["before", "after", "changed"].every((k) => k in JSON.parse(cUser.body)), true);
await corsAllowsAuth("cogs-refresh", cogsRefresh);

console.log("\nklaviyo-sync");
await run("sync with no header", () => post(klaviyoSync, {}), 401);
nothingReached("sync with no header");
await run("sync with a forged token", () => post(klaviyoSync, {}, { authorization: "Bearer forged" }), 401);
nothingReached("sync with a forged token");
await run("sync with the service key (no caller needs it — not accepted)", () => post(klaviyoSync, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(klaviyoSync, USER), 405);
await run("signed-in user before Klaviyo is connected", () => post(klaviyoSync, {}, USER), 503);
eq("… nothing reached Klaviyo", fetches.map((f) => f.url), []);
process.env.KLAVIYO_API_KEY = "pk_test";
const kTick = await run("Netlify schedule tick", () => post(klaviyoSync, { ...TICK_BODY, action: "backfill" }, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(kTick.body)), ["ok"]);
eq("… only Klaviyo was asked", fetches.every((f) => f.url.startsWith("https://a.klaviyo.com/")), true);
const kForged = await run("forged tick with no schedule header", () => post(klaviyoSync, TICK_BODY), 200);
eq("… answers ok only", Object.keys(JSON.parse(kForged.body)), ["ok"]);
await run("signed-in user", () => post(klaviyoSync, {}, USER), 502);
delete process.env.KLAVIYO_API_KEY;
await corsAllowsAuth("klaviyo-sync", klaviyoSync);

console.log("\ncompetitor-sync");
await run("sync with no header", () => post(competitorSync, {}), 401);
nothingReached("sync with no header");
await run("sync with a forged token", () => post(competitorSync, {}, { authorization: "Bearer forged" }), 401);
nothingReached("sync with a forged token");
await run("sync with the service key (no caller needs it — not accepted)", () => post(competitorSync, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(competitorSync, USER), 405);
const cTick = await run("Netlify schedule tick", () => post(competitorSync, { ...TICK_BODY, products_url: "https://evil.example" }, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(cTick.body)), ["ok"]);
await run("signed-in user (↻ Check now)", () => post(competitorSync, {}, USER), 200);
await corsAllowsAuth("competitor-sync", competitorSync);

console.log("\ncontent-results");
await run("pull with no header", () => post(contentResults, {}), 401);
nothingReached("pull with no header");
await run("pull with a forged token", () => post(contentResults, {}, { authorization: "Bearer forged" }), 401);
nothingReached("pull with a forged token");
await run("pull with the service key (no caller needs it — not accepted)", () => post(contentResults, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(contentResults, USER), 405);
await run("signed-in user before Metricool is connected", () => post(contentResults, {}, USER), 503);
eq("… nothing reached Metricool", fetches.map((f) => f.url), []);
process.env.METRICOOL_API_TOKEN = "mc_test"; process.env.METRICOOL_USER_ID = "123";
const mTick = await run("Netlify schedule tick", () => post(contentResults, TICK_BODY, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(mTick.body)), ["ok"]);
eq("… only Metricool was asked", fetches.length > 0 && fetches.every((f) => f.url.startsWith("https://app.metricool.com/api/")), true);
eq("… with the token in X-Mc-Auth, by GET paths", [fetches[0].headers["X-Mc-Auth"], fetches.map((f) => f.url.split("?")[0])], ["mc_test", ["https://app.metricool.com/api/v2/analytics/reels/instagram", "https://app.metricool.com/api/v2/analytics/posts/tiktok"]]);
const mForged = await run("forged tick with no schedule header", () => post(contentResults, TICK_BODY), 200);
eq("… answers ok only", Object.keys(JSON.parse(mForged.body)), ["ok"]);
await run("signed-in user", () => post(contentResults, {}, USER), 200);
delete process.env.METRICOOL_API_TOKEN; delete process.env.METRICOOL_USER_ID;
await corsAllowsAuth("content-results", contentResults);

console.log("\ncontent-footage");
await run("sync with no header", () => post(contentFootage, {}), 401);
nothingReached("sync with no header");
await run("sync with a forged token", () => post(contentFootage, {}, { authorization: "Bearer forged" }), 401);
nothingReached("sync with a forged token");
await run("sync with the service key (no caller needs it — not accepted)", () => post(contentFootage, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(contentFootage, USER), 405);
await run("signed-in user before a folder is picked", () => post(contentFootage, { action: "sync" }, USER), 409);
eq("… nothing reached Drive", googleCalls.filter((c) => c.startsWith("drive")), []);
const fTick = await run("Netlify schedule tick", () => post(contentFootage, { ...TICK_BODY, action: "set_folder", link: "https://drive.google.com/drive/folders/evilFolder123" }, TICK_HEADERS), 200);
eq("… answers ok only, runs sync (never set_folder)", [Object.keys(JSON.parse(fTick.body)), dbWrites.includes("upsert:settings"), googleCalls.filter((c) => c.startsWith("drive"))], [["ok"], true, []]);
await run("set_folder with a link that isn't a folder", () => post(contentFootage, { action: "set_folder", link: "B-roll" }, USER), 400);
await run("an unknown action", () => post(contentFootage, { action: "delete" }, USER), 400);
await run("clear originals with no header", () => post(contentFootage, { action: "clear_originals", clip_ids: ["c1"] }), 401);
nothingReached("clear originals with no header");
await run("clear originals with the service key (not accepted)", () => post(contentFootage, { action: "clear_originals", clip_ids: ["c1"] }, SERVICE), 401);
await run("clear originals with no clip ids", () => post(contentFootage, { action: "clear_originals" }, USER), 400);
await run("clear originals before a folder is picked", () => post(contentFootage, { action: "clear_originals", clip_ids: ["c1"] }, USER), 409);
eq("… nothing in Drive was trashed", googleCalls.filter((c) => c.startsWith("drive.files.update")), []);
const cTick2 = await run("a forged tick asking to clear runs the Drive check only", () => post(contentFootage, { ...TICK_BODY, action: "clear_originals", clip_ids: ["c1"] }, TICK_HEADERS), 200);
eq("… answers ok only, trashes nothing", [Object.keys(JSON.parse(cTick2.body)), googleCalls.filter((c) => c.startsWith("drive.files.update"))], [["ok"], []]);
await run("duplicate check with no header", () => post(contentFootage, { action: "check_existing", filename: "a.mov", total_size: 3 }), 401);
await run("upload with no header", () => post(contentFootage, { action: "upload_start", filename: "a.mov", total_size: 3, chunk_b64: "YWJj" }), 401);
await run("upload before a folder is picked", () => post(contentFootage, { action: "upload_start", filename: "a.mov", total_size: 3, chunk_b64: "YWJj" }, USER), 409);
eq("… nothing reached Drive or anywhere else", [googleCalls.filter((c) => c.startsWith("drive")), fetches.filter((f) => /googleapis|evil/.test(f.url))], [[], []]);
await corsAllowsAuth("content-footage", contentFootage);

console.log("\ncontent-job-background");
await run("a job with no header", () => post(contentJob, { job_id: "j1" }), 401);
nothingReached("a job with no header");
await run("a job with a forged token", () => post(contentJob, { job_id: "j1" }, { authorization: "Bearer forged" }), 401);
await run("a job with the service key (not accepted)", () => post(contentJob, { job_id: "j1" }, SERVICE), 401);
await run("GET is not a method it serves", () => get(contentJob, USER), 405);
await run("signed-in user, no job id", () => post(contentJob, {}, USER), 400);
await run("signed-in user, a job that isn't waiting", () => post(contentJob, { job_id: "j1" }, USER), 409);
eq("… nothing reached Gemini or Claude", [fetches.filter((f) => /generativelanguage/.test(f.url)).length, googleCalls.includes("anthropic")], [0, false]);
await corsAllowsAuth("content-job-background", contentJob);

console.log("\ncontent-chat-background");
await run("a chat with no header", () => post(contentChat, { card_id: "c1" }), 401);
nothingReached("a chat with no header");
await run("a chat with a forged token", () => post(contentChat, { card_id: "c1" }, { authorization: "Bearer forged" }), 401);
await run("a chat with the service key (not accepted)", () => post(contentChat, { card_id: "c1" }, SERVICE), 401);
await run("GET is not a method it serves", () => get(contentChat, USER), 405);
await run("signed-in user, no card", () => post(contentChat, {}, USER), 400);
await run("signed-in user, a card that isn't there", () => post(contentChat, { card_id: "c1" }, USER), 404);
eq("… nothing reached Claude", googleCalls.includes("anthropic"), false);
await corsAllowsAuth("content-chat-background", contentChat);

console.log("\nshopify-sessions");
await run("sync with no header", () => post(shopifySessions, {}), 401);
nothingReached("sync with no header");
await run("sync with the service key (not accepted)", () => post(shopifySessions, {}, SERVICE), 401);
await run("GET is not a method it serves", () => get(shopifySessions, USER), 405);
await run("signed-in user before Shopify is connected", () => post(shopifySessions, {}, USER), 503);
process.env.SHOPIFY_SHOP = "tenplus.myshopify.com"; process.env.SHOPIFY_ACCESS_TOKEN = "shpat_test";
const ssTick = await run("Netlify schedule tick", () => post(shopifySessions, TICK_BODY, TICK_HEADERS), 200);
eq("… answers ok only", Object.keys(JSON.parse(ssTick.body)), ["ok"]);
const ssUser = await run("signed-in user (analytics scope not granted)", () => post(shopifySessions, {}, USER), 200);
eq("… says why, not a crash", "unavailable" in JSON.parse(ssUser.body), true);
delete process.env.SHOPIFY_SHOP; delete process.env.SHOPIFY_ACCESS_TOKEN;
await corsAllowsAuth("shopify-sessions", shopifySessions);

console.log("\noutreach-send");
await run("queue with no header", () => post(outreachSend, { action: "queue", template_id: "t", account_ids: ["a"] }), 401);
nothingReached("queue with no header");
await run("queue with the service key", () => post(outreachSend, { action: "queue", template_id: "t", account_ids: ["a"] }, SERVICE), 401);
nothingReached("queue with the service key");
process.env.TENPLUS_AGENT_KEY = "a".repeat(40);
await run("queue with the agent key", () => post(outreachSend, { action: "queue" }, { authorization: `Bearer ${"a".repeat(40)}` }), 401);
delete process.env.TENPLUS_AGENT_KEY;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [RealDate.parse("2026-10-12T14:07:00Z")])); }
  static now() { return RealDate.parse("2026-10-12T14:07:00Z"); }
};
const oTick = await run("Netlify schedule tick", () => post(outreachSend, { next_run: "2026-10-12T14:07:00.000Z", action: "queue", template_id: "t", account_ids: ["a"] }, TICK_HEADERS), 200).finally(() => { globalThis.Date = RealDate; });
eq("… sends nothing that wasn't queued", googleCalls.filter((c) => /send/.test(c)), []);
eq("… writes nothing", dbWrites.filter((w) => /outreach_sends/.test(w) && /insert/.test(w)), []);
eq("… answers counts only", Object.keys(JSON.parse(oTick.body)).sort(), ["delivered", "swept"]);
await run("signed-in, no template", () => post(outreachSend, { action: "queue", template_id: "nope", account_ids: ["a"] }, USER), 400);
await run("press drafts with no header", () => post(outreachSend, { action: "draft_press", template_id: "t", pr_ids: ["1"] }), 401);
nothingReached("press drafts with no header");
await run("press drafts with the service key", () => post(outreachSend, { action: "draft_press", template_id: "t", pr_ids: ["1"] }, SERVICE), 401);
nothingReached("press drafts with the service key");
await run("press sync with the service key", () => post(outreachSend, { action: "press_sync" }, SERVICE), 401);
await corsAllowsAuth("outreach-send", outreachSend);
console.log("\nretail-find-email");
const retailFind = fn("retail-find-email");
await run("Apollo lookup with no header", () => post(retailFind, { account_id: "a" }), 401);
nothingReached("Apollo lookup with no header");
await run("Apollo lookup with the service key", () => post(retailFind, { account_id: "a" }, SERVICE), 401);
nothingReached("Apollo lookup with the service key");
await corsAllowsAuth("retail-find-email", retailFind);
console.log("\npress-find-email");
const pressFind = fn("press-find-email");
const PRESS_ENTRY = { entry: { contact: "Pat Example", outlet: "Example Outlet", evidence: "https://example.com/a" } };
await run("Apollo lookup with no header", () => post(pressFind, PRESS_ENTRY), 401);
nothingReached("Apollo lookup with no header");
await run("Apollo lookup with the service key", () => post(pressFind, PRESS_ENTRY, SERVICE), 401);
nothingReached("Apollo lookup with the service key");
await corsAllowsAuth("press-find-email", pressFind);
console.log("\noutreach-background");
reset();
await outreachBg({ httpMethod: "POST", headers: {}, body: JSON.stringify({ job_id: "job-12345678", action: "generate", audience: "retail" }) });
nothingReached("background job with no header");
reset();
await outreachBg({ httpMethod: "POST", headers: SERVICE, body: JSON.stringify({ job_id: "job-12345678", action: "sweep" }) });
nothingReached("background job with the service key");

console.log("\nmail");
reset();
await run("send with no header", () => post(mailFn, { action: "send", to: "a@b.com", subject: "x", text: "y" }), 401);
nothingReached("mail send with no header");
await run("send with the service key", () => post(mailFn, { action: "send", to: "a@b.com", subject: "x", text: "y" }, SERVICE), 401);
nothingReached("mail send with the service key");
process.env.TENPLUS_AGENT_KEY = "a".repeat(40);
await run("send with the agent key", () => post(mailFn, { action: "send", to: "a@b.com" }, { authorization: `Bearer ${"a".repeat(40)}` }), 401);
delete process.env.TENPLUS_AGENT_KEY;
reset();
await run("Netlify schedule tick", () => post(mailFn, { next_run: "2026-10-13T14:05:00.000Z", action: "send", to: "a@b.com", subject: "x", text: "y" }, TICK_HEADERS), 200);
eq("… the tick sends nothing", googleCalls.filter((c) => /send(?!As)/.test(c)), []);
await corsAllowsAuth("mail", mailFn);

console.log("\nmail-files");
reset();
await run("files with no header", () => post(mailFilesFn, { action: "upload", to: "draft", draftId: "d1", file: { filename: "a.pdf", content_base64: "eA==" } }), 401);
nothingReached("mail-files with no header");
await run("files with the service key", () => post(mailFilesFn, { action: "to_drive", messageId: "m1" }, SERVICE), 401);
nothingReached("mail-files with the service key");
process.env.TENPLUS_AGENT_KEY = "a".repeat(40);
await run("files with the agent key", () => post(mailFilesFn, { action: "attach", draftId: "d1" }, { authorization: `Bearer ${"a".repeat(40)}` }), 401);
delete process.env.TENPLUS_AGENT_KEY;
await run("files from a Netlify schedule tick", () => post(mailFilesFn, { next_run: "2026-10-14T14:05:00.000Z", action: "to_drive", messageId: "m1" }, TICK_HEADERS), 401);
nothingReached("mail-files from a schedule tick");
await corsAllowsAuth("mail-files", mailFilesFn);

console.log("\nforms-background");
reset();
await run("forms with no header", () => post(formsFn, { action: "fill" }), 401);
nothingReached("forms with no header");
process.env.TENPLUS_AGENT_KEY = "a".repeat(40);
await run("forms with the agent key", () => post(formsFn, { action: "fill" }, { authorization: `Bearer ${"a".repeat(40)}` }), 401);
delete process.env.TENPLUS_AGENT_KEY;
await run("profile import with the service key", () => post(formsFn, { action: "import_profile" }, SERVICE), 403);
nothingReached("profile import with the service key");
eq("… the form filler never sends", googleCalls.filter((c) => /send(?!As)/.test(c)), []);
await corsAllowsAuth("forms-background", formsFn);

console.log("\nbrowser callers");
const { execSync } = await import("node:child_process");
const bare = execSync(
  `grep -rnE 'fetch\\("/\\.netlify/functions/(drive|gmail-status|notify|scan-inbox|outreach-send|outreach-background|mail|mail-files|forms-background)"' src || true`,
  { encoding: "utf8" },
).split("\n").filter((l) => l && !/authFetch\(/.test(l));
eq("no bare fetch to a gated function", bare, []);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
