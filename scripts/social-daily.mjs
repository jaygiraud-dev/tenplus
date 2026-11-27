#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { normaliseSocial } from "../src/lib/socialDaily.js";

const args = process.argv.slice(2);
const cmd = args[0], fi = args.indexOf("--file"), apply = args.includes("--apply");
if (cmd !== "upsert" || fi < 0 || !args[fi + 1]) { console.error("usage: node scripts/social-daily.mjs upsert --file <json> [--apply]"); process.exit(1); }
let input;
try { input = JSON.parse(readFileSync(args[fi + 1], "utf8")); } catch (e) { console.error("Could not read the file as JSON: " + e.message); process.exit(1); }
const { rows, errors } = normaliseSocial(input);
errors.forEach((e) => console.error("skipped " + e));
const days = rows.map((r) => r.day).sort();
const by = {}; rows.forEach((r) => { by[r.platform] = (by[r.platform] || 0) + 1; });
console.log(`${rows.length} rows ${days.length ? `covering ${days[0]} to ${days[days.length - 1]}` : ""} ${JSON.stringify(by)}`);
if (!rows.length) { console.error("Nothing to write."); process.exit(1); }
if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set"); process.exit(1); }
const { createClient } = await import("@supabase/supabase-js");
const { error } = await createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY).from("social_daily").upsert(rows, { onConflict: "day,brand_id,platform" });
if (error) { console.error("Write failed: " + error.message); process.exit(1); }
console.log("Written.");
