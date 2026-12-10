#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { CALLS, STATUSES, STATUS_KEYS, whenText, visibleMoments, byMonth, comingUpText, due, statusBlock, vancouverToday,
  planDataOf, planActions, planPreviewText, applyPlanToDoc, tasksOfDoc, postRows, releaseDue, nextMonday, ideaFor } from "../src/lib/campaignCalendar.js";
import { changeGanttDoc } from "../src/lib/ganttPatch.js";
import { addReference } from "../src/lib/contentData.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["why", "by", "year", "today", "weeks", "file", "doc"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const APPLY = !!flags.apply;
const BY = (typeof flags.by === "string" && flags.by.trim().toLowerCase()) || "claude";
const TODAY = flags.today || vancouverToday();
const die = (m) => { console.error(m); process.exit(1); };
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL / SUPABASE_SERVICE_KEY missing");
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

const all = async () => {
  const { data, error } = await sb.from("campaign_moments").select("*").order("starts", { ascending: true, nullsFirst: false }).order("id");
  if (error) die(/does not exist|schema cache/.test(error.message) ? "The calendar table isn't there yet — run supabase/migrations/20261205090000_campaign_moments.sql" : error.message);
  return data || [];
};
const one = async (id) => {
  const rows = await all();
  const m = rows.find((r) => r.id === id) || rows.find((r) => r.name.toLowerCase().includes(String(id || "").toLowerCase()) && id);
  if (!m) die(`No moment "${id}". Ids: ${rows.filter((r) => r.call === "big").map((r) => r.id).join(", ")} …`);
  return m;
};
const readFile = () => {
  if (!flags.file) die("--file <path> is required");
  let t; try { t = readFileSync(flags.file, "utf8").replace(/\s+$/, ""); } catch (e) { die("Could not read the file: " + e.message); }
  if (!t) die("The file is empty.");
  return t;
};
const write = async (m, patch, what) => {
  console.log(`${APPLY ? "Writing" : "Dry run"} · ${m.name} (${m.id}) · ${what}`);
  if (!APPLY) { console.log("Add --apply to write it."); return; }
  const { error } = await sb.from("campaign_moments").update({ ...patch, updated_by: BY }).eq("id", m.id).eq("updated_at", m.updated_at);
  if (error) die(error.message);
  const { data } = await sb.from("campaign_moments").select("updated_at").eq("id", m.id).single();
  if (data?.updated_at === m.updated_at) die("Nothing was written: the row changed since it was read. Run it again.");
  console.log("Done.");
};

if (cmd === "show") {
  const rows = await all();
  const year = Number(flags.year) || Number(TODAY.slice(0, 4)) + (rows.some((r) => r.year === Number(TODAY.slice(0, 4))) ? 0 : 1);
  const list = visibleMoments(rows.filter((r) => r.year === year), { showSkipped: !!flags.skipped });
  console.log(`Campaign calendar ${year} (${list.length} moments${flags.skipped ? "" : ", skips hidden — --skipped to list them"})`);
  for (const g of byMonth(list)) {
    console.log(`\n${g.label}`);
    for (const m of g.rows) console.log(`  ${whenText(m).padEnd(18)} ${m.name} · ${CALLS[m.call].label}${m.call === "big" ? ` · ${STATUSES[m.status]?.label}` : ""} · ${m.id}`);
  }
} else if (cmd === "coming") {
  console.log(comingUpText(await all(), TODAY, Number(flags.weeks) || undefined) || "Nothing coming up in the window.");
} else if (cmd === "due") {
  const d = due(await all(), TODAY);
  if (flags.json) console.log(JSON.stringify({ today: TODAY, due: d }, null, 2));
  else if (!d.length) console.log(`Nothing due for the planner on ${TODAY}.`);
  else { console.log(`Due for the planner on ${TODAY}:`); for (const x of d) console.log(`- ${x.action} · ${x.name} (${x.id}) · ${x.why}`); }
} else if (cmd === "status") {
  const m = await one(pos[0]);
  const to = pos[1];
  const block = statusBlock(m, to, { by: BY });
  if (block) die(block);
  if (!flags.why) die('--why "…" is required: say why it moves, in a sentence.');
  if (m.status === to) { console.log(`Already ${STATUSES[to].label}.`); process.exit(0); }
  await write(m, { status: to, status_why: flags.why }, `${STATUSES[m.status]?.label} → ${STATUSES[to].label} · ${flags.why}`);
} else if (cmd === "plan") {
  const m = await one(pos[0]);
  if (m.call !== "big") die("Only a big push has a plan.");
  const text = readFile();
  await write(m, { plan_text: text, planned_at: new Date().toISOString(), ...(flags.doc ? { plan_doc: flags.doc } : {}) }, `plan, ${text.split("\n").length} lines${flags.doc ? ` · doc ${flags.doc}` : ""}`);
} else if (cmd === "result") {
  const m = await one(pos[0]);
  const text = readFile();
  await write(m, { result: text, result_at: new Date().toISOString() }, `result, ${text.split("\n").length} lines`);
} else if (cmd === "data") {
  const m = await one(pos[0]);
  if (m.call !== "big") die("Only a big push has plan data.");
  let d; try { d = JSON.parse(readFile()); } catch (e) { die("The file isn't JSON: " + e.message); }
  const pd = planDataOf({ plan_data: d });
  console.log(`plan_data: ${pd.tasks.length} tasks · ${pd.close.length} to take off · ${pd.remove_notes.length} note lines out · ${pd.posts.length} posts · ${pd.emails.length} emails`);
  await write(m, { plan_data: d }, "plan data");
} else if (cmd === "preview" || cmd === "apply") {
  const m = await one(pos[0]);
  const { data: row, error } = await sb.from("tenplus").select("tasks").eq("id", 2).maybeSingle();
  if (error) die(error.message);
  const a = planActions(tasksOfDoc(row?.tasks), m, { today: TODAY });
  console.log(`${m.name} · ${STATUSES[m.status]?.label}${m.applied_at ? ` · applied ${m.applied_at.slice(0, 10)}` : ""}`);
  console.log(planPreviewText(a).map((l) => "  " + l).join("\n"));
  if (cmd === "preview") process.exit(0);
  if (m.status !== "approved" || m.answer !== "yes") die("Not applied: this plan doesn't have Dylan's yes on the Calendar (answer = yes, status Approved).");
  if (!APPLY) { console.log("Dry run. Add --apply to do it."); process.exit(0); }
  let parentId = null;
  await changeGanttDoc(sb, (raw) => { const r = applyPlanToDoc(raw, m, { today: TODAY, by: BY }); parentId = r.result?.parentId || parentId; return r.raw; });
  const rows = postRows(m);
  if (rows.length) { const { error: e2 } = await sb.from("campaign_posts").upsert(rows, { onConflict: "moment_id,week_of,title", ignoreDuplicates: true }); if (e2) die("Gantt done, posts not queued: " + e2.message); }
  const fresh = await one(m.id);
  await write(fresh, { applied_at: new Date().toISOString(), applied_by: BY, ...(parentId ? { gantt_task_id: parentId } : {}) }, "applied");
} else if (cmd === "posts") {
  let q = sb.from("campaign_posts").select("*").order("week_of");
  if (pos[0]) q = q.eq("moment_id", pos[0]);
  const { data, error } = await q;
  if (error) die(error.message);
  if (!data?.length) console.log("No posts queued.");
  for (const p of data || []) console.log(`${p.week_of} · ${p.status.padEnd(8)} · ${p.title}${p.account ? ` · ${p.account}` : ""} · ${p.moment_id}`);
} else if (cmd === "release") {
  const { data, error } = await sb.from("campaign_posts").select("*").eq("status", "queued");
  if (error) die(error.message);
  const due = releaseDue(data || [], TODAY);
  if (!due.length) { console.log(`Nothing to release on ${TODAY} (next week starts ${nextMonday(TODAY)}).`); process.exit(0); }
  const moments = await all();
  for (const p of due) {
    const m = moments.find((x) => x.id === p.moment_id);
    const idea = ideaFor(p, m);
    console.log(`${APPLY ? "Releasing" : "Would release"} · week of ${p.week_of} · ${p.title}${p.reference ? " · " + p.reference : " · no reference yet"}`);
    if (!APPLY) continue;
    const r = await addReference(sb, idea.link, idea.line, idea.extra);
    if (r.error) { console.error("  not added: " + r.error.message); continue; }
    const plan = { ...(r.card.plan || {}), why_idea: idea.why, ...(p.direction ? { campaign_direction: p.direction } : {}) };
    await sb.from("content_cards").update({ plan, ...(m?.campaign ? { campaign: m.campaign } : {}) }).eq("id", r.card.id);
    await sb.from("campaign_posts").update({ status: "released", released_at: new Date().toISOString(), card_id: r.card.id, updated_at: new Date().toISOString() }).eq("id", p.id).eq("status", "queued");
    console.log(`  → Idea card ${r.card.id}`);
  }
  if (!APPLY) console.log("Dry run. Add --apply to put them on Ideas.");
} else {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").filter((l) => l.startsWith("//")).slice(0, 19).join("\n"));
  console.log(`Statuses: ${STATUS_KEYS.join(", ")}`);
}
