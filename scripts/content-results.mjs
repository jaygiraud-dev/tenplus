#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { normaliseFile, matchRows, describeMatch, withPostedLink, cleanUrl } from "../src/lib/contentResultsImport.js";
import { UPSERT_KEY } from "../src/lib/contentResults.js";

const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
const die = (m) => { console.error(m); process.exit(1); };
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (cmd !== "upsert" && cmd !== "link") die("usage: content-results.mjs upsert --file <json> [--apply] | link --card <id> --platform <p> --url <link> [--apply]");
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set (they are needed to read the cards, even for a dry run)");
const { createClient } = await import("@supabase/supabase-js");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

async function loadCards() {
  let all = [], from = 0;
  for (;;) {
    const { data, error } = await db.from("content_cards").select("id,studio_id,title,schedule").range(from, from + 999);
    if (error) die("Could not read content_cards: " + error.message);
    all = all.concat(data || []);
    if (!data || data.length < 1000) return all;
    from += 1000;
  }
}
const parse = (c) => ({ ...c, schedule: typeof c.schedule === "string" ? JSON.parse(c.schedule) : c.schedule });

if (cmd === "link") {
  const card = flag("--card"), platform = flag("--platform"), url = cleanUrl(flag("--url") || "");
  if (!card || !["instagram", "tiktok"].includes(platform) || !url) die("link needs --card, --platform instagram|tiktok and --url <post link>");
  const c = (await loadCards()).map(parse).find((x) => x.studio_id === card || x.id === card);
  if (!c) die("No card with that id.");
  const schedule = withPostedLink(c.schedule, platform, url);
  console.log(`${c.studio_id || c.id} (${c.title}): ${platform} posted link → ${url}`);
  if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
  const { error } = await db.from("content_cards").update({ schedule }).eq("id", c.id);
  if (error) die("Write failed: " + error.message);
  console.log("Linked.");
  process.exit(0);
}

const file = flag("--file");
if (!file) die("upsert needs --file <json>");
let input;
try { input = JSON.parse(readFileSync(file, "utf8")); } catch (e) { die("Could not read the file as JSON: " + e.message); }
const { rows, errors } = normaliseFile(input);
errors.forEach((e) => console.error("skipped " + e));
if (!rows.length) die("Nothing to write.");
const match = matchRows(rows, (await loadCards()).map(parse));
describeMatch(match).forEach((l) => console.log(l));
console.log(`${rows.length} rows: ${match.matched.length} matched to a card, ${match.unmatched.length} unlinked, ${match.ambiguous.length} ambiguous. All rows are saved by link; unlinked ones show on a card once it carries that link.`);
if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
const { error } = await db.from("content_results").upsert(rows, { onConflict: UPSERT_KEY });
if (error) die("Write failed: " + error.message);
console.log("Written.");
