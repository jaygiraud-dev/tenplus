#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { reportProblems, factsDigest, monthOf } from "../src/lib/competitorWatch.js";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const month = opt("--month") || monthOf(new Date().toISOString());
const usage = () => { console.error("usage: node scripts/competitor-watch.mjs sync [--apply] | facts [--month YYYY-MM] | report --file <md> [--month YYYY-MM] [--apply]"); process.exit(1); };

async function db() {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set"); process.exit(1); }
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
}

if (cmd === "sync") {
  const supabase = await db();
  if (!apply) {
    const { data, error } = await supabase.from("competitors").select("name, products_url, news_query").eq("active", true).order("sort");
    if (error) { console.error(error.message); process.exit(1); }
    data.forEach((c) => console.log(`${c.name}: ${c.products_url || "no price feed"} · news ${c.news_query || "(default)"}`));
    console.log("Dry run. Add --apply to check them (writes competitor_facts).");
  } else {
    const { runSync } = require("../netlify/functions/_lib/competitor-watch.js");
    console.log(JSON.stringify(await runSync(supabase), null, 1));
  }
} else if (cmd === "facts") {
  const supabase = await db();
  const [{ data: comps }, { data: facts }] = await Promise.all([
    supabase.from("competitors").select("*").eq("active", true).order("sort"),
    supabase.from("competitor_facts").select("*").eq("period", month),
  ]);
  console.log(factsDigest(comps || [], facts || [], month));
} else if (cmd === "report") {
  const file = opt("--file");
  if (!file) usage();
  const md = readFileSync(file, "utf8").trim();
  const problems = reportProblems(md);
  problems.forEach((p) => console.error("Not saved: " + p));
  if (problems.length) process.exit(1);
  console.log(`Report for ${month}: ${md.split(/\r?\n/).filter((l) => l.trim()).length} lines, checks pass.`);
  if (!apply) { console.log("Dry run. Add --apply to save it."); process.exit(0); }
  const supabase = await db();
  const { error } = await supabase.from("competitor_reports").upsert({ month, body: md, written_by: "competitor-watch routine" }, { onConflict: "month" });
  if (error) { console.error("Write failed: " + error.message); process.exit(1); }
  console.log("Saved.");
} else usage();
