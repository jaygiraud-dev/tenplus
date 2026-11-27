#!/usr/bin/env node
import { createRequire } from "node:module";
const { paced, mapLimit, isRateLimit } = createRequire(import.meta.url)("../netlify/functions/_lib/gmail-pace.js");
let fails = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fails++; console.log(`${ok ? "✓" : "✗"} ${n}${ok ? "" : `\n   got ${JSON.stringify(g)}\n   want ${JSON.stringify(w)}`}`); };

let live = 0, peak = 0;
const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return x * 2; });
eq("mapLimit: in order, never more than 3 at once", [out, peak], [[2, 4, 6, 8, 10, 12, 14], 3]);
eq("rate limit: 429, quota, too many concurrent", [isRateLimit({ code: 429 }), isRateLimit(new Error("Quota exceeded for quota metric")), isRateLimit(new Error("Too many concurrent requests for user")), isRateLimit(new Error("Not Found"))], [true, true, true, false]);
let n = 0;
eq("paced: a refused call is tried again", await paced(async () => { if (n++ === 0) throw Object.assign(new Error("x"), { code: 429 }); return "ok"; }), "ok");
let m = 0;
eq("paced: any other error is not retried", await paced(async () => { m++; throw new Error("Not Found"); }).catch((e) => [e.message, m]), ["Not Found", 1]);
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
