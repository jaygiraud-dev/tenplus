import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const toml = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
const live = toml.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

assert.ok(!/\[\[scheduled-functions\]\]/.test(live), "netlify.toml uses [[scheduled-functions]] — Netlify ignores it; use [functions.\"<name>-tick\"] schedule = …");

const schedules = {};
for (const m of live.matchAll(/\[functions\."?([\w-]+)"?\]\s*\n((?:[ \t]+[^\n]*\n)*)/g)) {
  const s = m[2].match(/schedule\s*=\s*"([^"]+)"/);
  if (s) schedules[m[1]] = s[1];
}

const JOBS = ["shopify-orders", "shopify-sessions", "klaviyo-sync", "mail", "fedex-track", "ad-spend-sync", "outreach-send", "content-results", "content-footage", "competitor-sync", "scan-inbox", "push", "cogs-refresh"];
for (const fn of JOBS) {
  assert.ok(schedules[`${fn}-tick`], `${fn} has no schedule in netlify.toml (it goes on [functions."${fn}-tick"])`);
  assert.ok(!schedules[fn], `${fn} itself is scheduled — Netlify then refuses the app's calls to it with a 403; put the schedule on ${fn}-tick`);
}
for (const fn of ["daily-digest", "daily-digest-tick"]) assert.ok(!schedules[fn], `${fn} is scheduled — it stays off until Hendra says yes`);

for (const [fn, cron] of Object.entries(schedules)) {
  assert.equal(cron.trim().split(/\s+/).length, 5, `${fn}: "${cron}" isn't a 5-field cron`);
  assert.ok(/-tick$/.test(fn), `${fn} is scheduled but isn't a -tick function — Netlify will refuse every URL call to it with a 403`);
  const file = new URL(`../netlify/functions/${fn}.js`, import.meta.url);
  assert.ok(existsSync(file), `${fn} is scheduled but netlify/functions/${fn}.js doesn't exist`);
  const target = fn.replace(/-tick$/, "");
  const src = readFileSync(file, "utf8");
  assert.ok(src.includes(`require("./${target}")`) && /scheduleRun/.test(src), `${fn}.js doesn't hand ${target}.js the tick through _lib/scheduleRun.js`);
  const targetFile = new URL(`../netlify/functions/${target}.js`, import.meta.url);
  assert.ok(existsSync(targetFile), `${fn} runs ${target}, but netlify/functions/${target}.js doesn't exist`);
  assert.ok(/scheduledTick/.test(readFileSync(targetFile, "utf8")), `${target} doesn't admit Netlify's schedule tick (_lib/scheduledTick.js)`);
}

const called = new Set();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(m?js|jsx)$/.test(name)) continue;
    for (const m of readFileSync(p, "utf8").matchAll(/\.netlify\/functions\/([\w-]+)/g)) called.add(m[1]);
  }
};
walk(new URL("../src", import.meta.url).pathname);
for (const m of readFileSync(new URL("../src/lib/mailApi.js", import.meta.url), "utf8").matchAll(/call\("([\w-]+)"/g)) called.add(m[1]);
const both = [...called].filter((fn) => schedules[fn]);
assert.deepEqual(both, [], `the app calls ${both.join(", ")} — a scheduled function answers the app with a 403`);
assert.ok(called.has("mail") && called.has("shopify-orders"), "the scan for browser calls found nothing — check the walk");

const isScheduledTick = require("../netlify/functions/_lib/scheduledTick.js");
const scheduleRun = require("../netlify/functions/_lib/scheduleRun.js");
let got;
const run = scheduleRun(async (e) => { got = e; return { statusCode: 200, body: "{}" }; });
await run({ httpMethod: "POST", headers: { authorization: "Bearer someone", "x-nf-event": "schedule" }, body: JSON.stringify({ next_run: "2026-11-09T16:00:00Z", action: "backfill", folder: "TRASH" }) });
assert.equal(isScheduledTick(got), true, "the -tick's event isn't read as Netlify's tick");
assert.deepEqual(JSON.parse(got.body), { next_run: "2026-11-09T16:00:00Z" }, "the -tick passed on more than next_run");
assert.ok(!Object.keys(got.headers).some((k) => k.toLowerCase() === "authorization"), "the -tick passed on an Authorization header");
await run({});
assert.equal(isScheduledTick(got), true, "a tick with no body still reads as Netlify's tick");

console.log(`schedules: ${Object.keys(schedules).length} scheduled -tick functions, none on a function the app calls — passed`);
