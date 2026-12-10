#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { stageLabel, stagePatch, addLine, addEvent, sponsorBand, nextEvent } from "../src/lib/sponsors.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["why", "by", "place", "start", "end"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const APPLY = !!flags.apply;
const BY = typeof flags.by === "string" && flags.by ? flags.by : "Claude";
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const die = (m) => { console.error(m); process.exit(1); };
const DRY = APPLY ? "" : " — dry run, add --apply";
const JSONF = new Set(["we_give", "they_give", "events"]);

async function all() {
  const { data, error } = await sb.from("sponsors").select("*").order("created_at");
  if (error) die(/does not exist|schema cache/.test(error.message) ? "The sponsors table isn't there yet — run supabase/migrations/20261207200000_sponsors.sql" : error.message);
  return data || [];
}
function find(rows, q) {
  const t = String(q || "").toLowerCase();
  const hit = rows.filter((r) => r.name.toLowerCase() === t);
  const near = hit.length ? hit : rows.filter((r) => r.name.toLowerCase().includes(t));
  if (near.length !== 1) die(near.length ? `"${q}" matches ${near.map((r) => r.name).join(", ")}` : `No sponsor "${q}"`);
  return near[0];
}
const fields = (xs) => Object.fromEntries(xs.map((x) => { const i = x.indexOf("="); if (i < 1) die(`Not field=value: ${x}`); const k = x.slice(0, i); const v = x.slice(i + 1); if (JSONF.has(k)) die(`${k}: use give / get / event`); return [k, v === "" ? null : v]; }));
async function update(s, patch) {
  console.log(`${s.name}: ${JSON.stringify(patch)}${DRY}`);
  if (!APPLY) return;
  const { error } = await sb.from("sponsors").update({ ...patch, updated_by: BY }).eq("id", s.id);
  if (error) die(error.message);
  console.log("Saved.");
}

const today = new Date().toISOString().slice(0, 10);
if (cmd === "list") {
  const [rows, g] = [await all(), (await sb.from("gifts").select("sponsor_id,status,cost_product,cost_shipping").not("sponsor_id", "is", null)).data || []];
  for (const s of rows) {
    const b = sponsorBand(s, g, []);
    const nx = nextEvent(s.events, today);
    console.log(`${s.name} · ${stageLabel(s.stage)} · ${s.discount_code || "no code"} · ${b.drops} drops ($${b.cost} sent) · they've done ${b.theyDone}/${b.theyOf}${nx ? ` · next ${nx.name} ${nx.start}` : ""}`);
  }
  if (!rows.length) console.log("No sponsors yet.");
} else if (cmd === "show") {
  const s = find(await all(), pos[0]);
  console.log(`${s.name} · ${stageLabel(s.stage)}${s.what_they_do ? ` · ${s.what_they_do}` : ""}`);
  for (const k of ["contact_name", "email", "phone", "instagram", "address1", "city", "state", "zip", "discount_code", "discount_pct", "review_after", "how_we_know_them"]) if (s[k] != null && s[k] !== "") console.log(`  ${k}: ${s[k]}`);
  console.log("  we give:"); (s.we_give || []).forEach((l) => console.log(`    ${l.done ? "✓" : "□"} ${l.text}`));
  console.log("  they give:"); (s.they_give || []).forEach((l) => console.log(`    ${l.done ? "✓" : "□"} ${l.text}`));
  console.log("  events:"); (s.events || []).forEach((e) => console.log(`    ${e.name}${e.place ? ` · ${e.place}` : ""}${e.start ? ` · ${e.start}${e.end && e.end !== e.start ? `–${e.end}` : ""}` : " · no date yet"}`));
  if (s.notes) console.log(`  notes:\n${s.notes.split("\n").map((x) => `    ${x}`).join("\n")}`);
} else if (cmd === "add") {
  const name = pos[0]; if (!name) die("Name?");
  const row = { name, ...fields(pos.slice(1)), added_by: BY, updated_by: BY };
  console.log(`New sponsor: ${JSON.stringify(row)}${DRY}`);
  if (APPLY) { const { error } = await sb.from("sponsors").insert(row); if (error) die(error.message); console.log("Saved."); }
} else if (cmd === "set") {
  const s = find(await all(), pos[0]);
  await update(s, fields(pos.slice(1)));
} else if (cmd === "stage") {
  const s = find(await all(), pos[0]);
  let p; try { p = stagePatch(s, pos[1], { why: flags.why || "", by: BY }); } catch (e) { die(e.message); }
  if (!p) die(`Already ${stageLabel(s.stage)}`);
  await update(s, p);
} else if (cmd === "give" || cmd === "get") {
  const s = find(await all(), pos[0]);
  const k = cmd === "give" ? "we_give" : "they_give";
  if (!pos[1]) die("What?");
  await update(s, { [k]: addLine(s[k], pos[1]) });
} else if (cmd === "event") {
  const s = find(await all(), pos[0]);
  if (!pos[1]) die("Event name?");
  await update(s, { events: addEvent(s.events, { name: pos[1], place: flags.place || "", start: flags.start || "", end: flags.end || "" }) });
} else {
  die("Commands: list · show · add · set · stage · give · get · event");
}
