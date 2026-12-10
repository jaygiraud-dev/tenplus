#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { loadPlan, saveSection, addExperiment, patchExperiment, loadIdeaCards } from "../src/lib/contentPlanData.js";
import { refFeedback, staleBeatsText, silentPicksText, oneLinersText, soundsToCheckText } from "../src/lib/contentView.js";
import { toDrawText } from "../src/lib/carouselLook.js";
import { ideasText } from "../src/lib/contentIdeas.js";
import { comingUpText, vancouverToday } from "../src/lib/campaignCalendar.js";
import { readWeek, weekText } from "../src/lib/weekPlan.js";
import { SECTION_KEYS, normExperiment, withTarget, targetsOf, weeklyTiles, showText, logLine, changedKeys, logEntry } from "../src/lib/contentPlan.js";

const argv = process.argv.slice(2);
const VALUED = new Set(["file", "why", "limit", "test", "format", "start", "end", "metric", "target", "result", "note", "status", "name"]);
const flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const [cmd, sub] = pos;
const apply = !!flags.apply;
const die = (m) => { console.error(m); process.exit(1); };

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const needKeys = () => { if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL / SUPABASE_SERVICE_KEY missing"); };
const client = () => { needKeys(); return createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } }); };
const BY = "claude";
const why = (flags.why || "").trim();
const needWhy = () => { if (apply && !why) die("--why is required with --apply: say why this changes, in a sentence."); };
const load = async (sb) => {
  const d = await loadPlan(sb);
  if (d.notSetUp) die("The content plan tables are not set up yet. Apply migration 20261107120000_content_plan.sql first.");
  if (d.error) die("Could not read the plan: " + d.error.message);
  return d;
};

if (cmd === "show") {
  const d = await load(client());
  const weekly = weeklyTiles({ social: d.social, results: d.results, cards: d.cards, sections: d.sections, today: new Date().toISOString() });
  console.log(weekText(readWeek(d.sections.find((s) => s.key === "cadence"))) + "\n");
  const cal = await client().from("campaign_moments").select("*").then((r) => r.data || [], () => []);
  const up = comingUpText(cal, vancouverToday());
  if (up) console.log(up + "\n");
  const whole = await loadIdeaCards(client(), d.cards);
  console.log(ideasText(whole) + "\n");
  console.log(showText({ sections: d.sections, experiments: d.experiments, weekly, log: d.log, today: new Date().toISOString() }));
  const fb = refFeedback(d.cards);
  if (fb) console.log("\n" + fb);
  const stale = staleBeatsText(d.cards);
  if (stale) console.log("\n" + stale);
  const draw = toDrawText(whole);
  if (draw) console.log("\n" + draw);
  const silent = silentPicksText(whole);
  if (silent) console.log("\n" + silent);
  const ols = oneLinersText(whole);
  if (ols) console.log("\n" + ols);
  const toCheck = soundsToCheckText(whole);
  if (toCheck) console.log("\n" + toCheck);
} else if (cmd === "log") {
  const d = await load(client());
  const n = Math.max(1, Number(flags.limit) || 30);
  if (!d.log.length) console.log("No changes yet.");
  d.log.slice(0, n).forEach((l) => console.log(logLine(l)));
} else if (cmd === "set") {
  const key = sub;
  if (!SECTION_KEYS.includes(key)) die(`Which section? One of: ${SECTION_KEYS.join(", ")}`);
  if (!flags.file) die("usage: set <section> --file <md> --why \"…\" [--apply]");
  let body; try { body = readFileSync(flags.file, "utf8").replace(/\s+$/, ""); } catch (e) { die("Could not read the file: " + e.message); }
  if (!body) die("The file is empty; not replacing a section with nothing.");
  needWhy();
  const sb = client(), d = await load(sb), cur = d.sections.find((s) => s.key === key);
  if (!cur) die(`No section "${key}" in the database.`);
  const keys = changedKeys({ body: cur.body }, { body });
  console.log(`Section "${cur.title}": ${keys.length ? "text changes" : "no change"}.`);
  console.log(JSON.stringify(logEntry({ kind: "section", ref: key, name: cur.title, by: BY, why, before: { body: cur.body }, after: { body } })));
  if (!keys.length) process.exit(0);
  if (!apply) { console.log("Dry run. Add --apply --why \"…\" to write."); process.exit(0); }
  const r = await saveSection(sb, key, { body }, { by: BY, why });
  if (r.error) die("Write failed: " + r.error.message);
  console.log("Written and logged.");
} else if (cmd === "target") {
  const [, path, value] = pos;
  if (!path || value == null) die("usage: target <path> <number> --why \"…\" [--apply]");
  if (!/^(shares_per_1k\.(instagram|tiktok)|follows_per_1k|hold_3s|posts_per_week)$/.test(path)) die("Unknown target path.");
  if (!(Number(value) >= 0)) die("The target must be a number.");
  needWhy();
  const sb = client(), d = await load(sb);
  const targets = withTarget(d.sections, path, value);
  console.log(`Targets now: ${JSON.stringify(targetsOf(d.sections))}\n   would be: ${JSON.stringify(targets)}`);
  if (!apply) { console.log("Dry run. Add --apply --why \"…\" to write."); process.exit(0); }
  const r = await saveSection(sb, "cadence", { targets }, { by: BY, why });
  if (r.error) die("Write failed: " + r.error.message);
  console.log("Written and logged.");
} else if (cmd === "exp" && sub === "add") {
  const name = pos[2];
  if (!name) die("usage: exp add \"<name>\" --test \"<one line>\" … --why \"…\" [--apply]");
  const { errors, row } = normExperiment({ name, hypothesis: flags.test, format: flags.format, start_on: flags.start, end_on: flags.end, metric: flags.metric, target: flags.target, status: flags.status });
  if (errors.length) die("Needs " + errors.join("; "));
  needWhy();
  console.log("Experiment: " + JSON.stringify(row));
  if (!apply) { console.log("Dry run. Add --apply --why \"…\" to write."); process.exit(0); }
  const r = await addExperiment(client(), row, { by: BY, why });
  if (r.error) die("Write failed: " + r.error.message);
  console.log("Added and logged. id " + r.data?.id);
} else if (cmd === "exp" && sub === "update") {
  const ref = pos[2];
  if (!ref) die("usage: exp update <id or name> [flags] --why \"…\" [--apply]");
  const sb = client(), d = await load(sb);
  const hits = d.experiments.filter((e) => e.id === ref || e.id.startsWith(ref) || e.name.toLowerCase().includes(ref.toLowerCase()));
  if (hits.length !== 1) die(hits.length ? "More than one match: " + hits.map((e) => `${e.name} [${e.id}]`).join("; ") : `No experiment matches "${ref}". Try: show`);
  const cur = hits[0];
  const map = { name: "name", test: "hypothesis", format: "format", start: "start_on", end: "end_on", metric: "metric", target: "target", result: "result_value", note: "result_note", status: "status" };
  const input = { ...cur };
  for (const [f, col] of Object.entries(map)) if (flags[f] !== undefined) input[col] = flags[f];
  const { errors, row } = normExperiment(input);
  if (errors.length) die("Needs " + errors.join("; "));
  const keys = changedKeys(cur, { ...cur, ...row });
  if (!keys.length) { console.log("No change."); process.exit(0); }
  needWhy();
  const patch = Object.fromEntries(keys.map((k) => [k, row[k]]));
  console.log(`"${cur.name}": ${keys.join(", ")}`);
  console.log(JSON.stringify(logEntry({ kind: "experiment", ref: cur.id, name: cur.name, by: BY, why, before: cur, after: { ...cur, ...row } })));
  if (!apply) { console.log("Dry run. Add --apply --why \"…\" to write."); process.exit(0); }
  const r = await patchExperiment(sb, cur.id, patch, { by: BY, why });
  if (r.error) die("Write failed: " + r.error.message);
  console.log("Written and logged.");
} else {
  die("usage: content-plan.mjs show | log | set <section> --file … | target <path> <n> | exp add|update …  (writes are a dry run until --apply, and need --why)");
}
