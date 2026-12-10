#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { nextJob, columnOf, buildTag, WORKER_KINDS, JOBS } from "./lib/stages.js";
import { briefFor, planPrompt, planSchema, cutCheck, timelineWords } from "./lib/editBrief.js";
import { pickBroll as pickWith, brollReport, brollTable, anthropicAsk, SHEET_BUCKET } from "./lib/brollLook.js";
import { assFile, ffmpegArgs } from "./lib/render.js";
import { reviewPrompt, uploadFile, ask, configured } from "./lib/gemini.js";
import { bookingsFor, connectorInstructions, bookedSlot, NETWORKS } from "./lib/metricool.js";
import { geminiFromText } from "../src/lib/cutRounds.js";
import { clipByName, pageAll } from "../src/lib/footage.js";
import { gapsPatch, normGaps, gapText } from "../src/lib/brollGaps.js";
import { isOneLiner } from "../src/lib/contentCards.js";
import { oneLinerBrief, oneLinerPlanPrompt, oneLinerPlanSchema, oneLinerCheck, oneLinerRenders, oneLinerAss, oneLinerFfmpegArgs, crosspostPlan, crosspostPatch } from "./lib/oneLiner.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
const die = (m) => { console.error(m); process.exit(1); };
const CMDS = ["next", "brief", "broll", "plan", "render", "review", "book", "booked", "jobs", "claim", "finish", "due", "crosspost"];
if (!CMDS.includes(cmd)) die(`usage: run.mjs ${CMDS.join(" | ")} … (see the top of this file)`);
const rules = readFileSync(join(HERE, "rules/edit-rules.md"), "utf8");
const outDir = (card) => { const d = join(HERE, "out", card.studio_id || card.id); mkdirSync(d, { recursive: true }); return d; };
const VIDEO = /\.(mov|mp4|m4v)$/i;
const listVideos = (dir) => (dir && existsSync(dir) ? readdirSync(dir).filter((f) => VIDEO.test(f)).sort().map((f) => join(dir, f)) : []);

let db = null;
async function supa() {
  if (db) return db;
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
  const { createClient } = await import("@supabase/supabase-js");
  return (db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY));
}
async function loadCard(key) {
  const s = await supa();
  const { data: card } = await s.from("content_cards").select("*").eq(/^[0-9a-f-]{36}$/i.test(key) ? "id" : "studio_id", key).maybeSingle();
  if (!card) die(`No card ${key}`);
  const { data: v } = await s.from("content_versions").select("*").eq("card_id", card.id).order("built_at", { ascending: false });
  return { ...card, versions: v || [] };
}

async function cardGaps(s, cardId) {
  const { data: c } = await s.from("content_cards").select("id,studio_id").eq("id", cardId).maybeSingle();
  const file = c ? join(HERE, "out", c.studio_id || c.id, "brief.json") : null;
  if (!file || !existsSync(file)) return { file: null, list: [] };
  try { const j = JSON.parse(readFileSync(file, "utf8")); return { file, list: normGaps(j), look: j.look || null }; } catch { return { file: null, list: [] }; }
}
async function saveGaps(s, cardId, list) {
  for (let i = 0; i < 2; i++) {
    const { data: c } = await s.from("content_cards").select("plan,updated_at").eq("id", cardId).maybeSingle();
    if (!c) return console.log("  ! card gone, gaps not saved");
    const { data: ok } = await s.from("content_cards").update({ plan: gapsPatch(c.plan, list), updated_at: new Date().toISOString() }).eq("id", cardId).eq("updated_at", c.updated_at).select("id");
    if (ok?.length) return console.log(`  ✓ ${list.length} line${list.length === 1 ? "" : "s"} without a clip on the card`);
  }
  console.log("  ! the card kept changing, gaps not saved: run finish again");
}

if (cmd === "next") {
  const s = await supa();
  let cards;
  if (flag("--card")) cards = [await loadCard(flag("--card"))];
  else {
    const { data } = await s.from("content_cards").select("*").eq("archived", false).limit(500);
    const { data: vs } = await s.from("content_versions").select("card_id,label,gemini,built_at").order("built_at", { ascending: false });
    cards = (data || []).filter((c) => !(c.accounts || []).includes("hendra")).map((c) => ({ ...c, versions: (vs || []).filter((v) => v.card_id === c.id) }));
  }
  for (const c of cards) {
    const j = nextJob(c), tag = buildTag(c);
    console.log(`${columnOf(c).padEnd(10)} ${(c.title || "Untitled").slice(0, 50).padEnd(50)} ${j?.label ? `→ ${j.label} (${j.who}${j.ready ? "" : ", not yet"}: ${j.why})` : "—"}${tag ? `  [${tag.text}]` : ""}`);
  }
  process.exit(0);
}

if (cmd === "due") {
  const s = await supa();
  const { data } = await s.from("content_cards").select("*").eq("archived", false).limit(500);
  const { data: vs } = await s.from("content_versions").select("card_id,label,gemini,built_at").order("built_at", { ascending: false });
  const cards = (data || []).filter((c) => !(c.accounts || []).includes("hendra")).map((c) => ({ ...c, versions: (vs || []).filter((v) => v.card_id === c.id) }));
  const due = cards.map((c) => ({ c, j: nextJob(c) })).filter(({ j }) => j && j.ready && (j.job === "post_check" || j.job === "score"));
  if (!due.length) { console.log("Nothing to check or score today."); process.exit(0); }
  for (const { c, j } of due) console.log(`${j.label.padEnd(20)} ${(c.title || "Untitled").slice(0, 50).padEnd(50)} card ${c.studio_id || c.id} · ${j.why}`);
  process.exit(0);
}

if (cmd === "jobs") {
  const s = await supa();
  const { data, error } = await s.from("content_jobs").select("*").in("status", ["queued", "running"]).in("kind", WORKER_KINDS).order("created_at", { ascending: true });
  if (error) die(`Can't read the queue: ${error.message}`);
  if (!data?.length) { console.log("No worker jobs waiting."); process.exit(0); }
  const { data: cs } = await s.from("content_cards").select("id,studio_id,title").in("id", [...new Set(data.map((j) => j.card_id))]);
  const byId = Object.fromEntries((cs || []).map((c) => [c.id, c]));
  for (const j of data) {
    const c = byId[j.card_id] || {};
    console.log(`${j.id}  ${j.status.padEnd(7)} ${JOBS[j.kind]?.label.padEnd(22)} ${(c.title || "?").slice(0, 44).padEnd(44)} card ${c.studio_id || j.card_id} · asked ${String(j.created_at).slice(0, 16)}${j.requested_by ? " by " + j.requested_by : ""}`);
  }
  process.exit(0);
}

if (cmd === "claim" || cmd === "finish") {
  const id = flag("--id") || die("--id <job> required");
  const s = await supa();
  const { data: job } = await s.from("content_jobs").select("*").eq("id", id).maybeSingle();
  if (!job) die(`No job ${id}`);
  if (!WORKER_KINDS.includes(job.kind)) die(`${job.kind} runs in the OS, not here`);
  let patch, from;
  if (cmd === "claim") {
    if (job.status !== "queued") die(`It's ${job.status}, not waiting`);
    patch = { status: "running", started_at: new Date().toISOString(), worker: process.env.CLAUDE_SESSION_ID || "worker" }; from = "queued";
  } else {
    const status = flag("--status");
    if (!["done", "failed"].includes(status)) die("--status done|failed required");
    const note = flag("--note");
    if (status === "failed" && !note) die("--note required: say what stopped it, in a line Dylan can read");
    if (job.status !== "running" && job.status !== "queued") die(`It's already ${job.status}`);
    patch = { status, note: note ? note.slice(0, 300) : null, finished_at: new Date().toISOString() }; from = job.status;
  }
  console.log(`${apply ? "✓" : "·"} ${JOBS[job.kind].label} ${job.id}: ${from} → ${patch.status}${patch.note ? ` (${patch.note})` : ""}`);
  const gaps = cmd === "finish" && job.kind === "edit" && patch.status === "done" ? await cardGaps(s, job.card_id) : null;
  if (gaps) console.log(`  ${gaps.list.length ? gaps.list.map(gapText).join("\n  ") : "No line without a clip"}${gaps.file ? "" : " (no brief.json for this card: gaps not changed)"}`);
  if (gaps?.look) { patch.result = { ...(job.result || {}), broll: { gaps: gaps.list.length, ...gaps.look } }; if (gaps.look.skipped_no_sheet) console.log(`  ${gaps.look.skipped_no_sheet} B-roll clip${gaps.look.skipped_no_sheet === 1 ? "" : "s"} skipped: no contact sheet`); }
  if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
  const { data: done, error } = await s.from("content_jobs").update(patch).eq("id", id).eq("status", from).select("id");
  if (error || !done?.length) die(`Not written: ${error?.message || "someone else moved it first"}`);
  if (gaps?.file) await saveGaps(s, job.card_id, gaps.list);
  process.exit(0);
}

if (cmd === "booked") {
  const card = await loadCard(flag("--card") || die("--card required"));
  const net = flag("--network"), when = flag("--when");
  if (!NETWORKS[net] || !when) die("--network instagram|tiktok|youtube|facebook and --when <dateTime> required");
  const slot = bookedSlot(card.schedule?.[net], { when, metricoolId: flag("--metricool-id"), autoPublish: NETWORKS[net].autoPublish });
  console.log(`${apply ? "✓" : "·"} ${card.title} · ${net}: ${JSON.stringify(slot)}`);
  if (apply) {
    const { error } = await (await supa()).from("content_cards").update({ schedule: { ...(card.schedule || {}), [net]: slot }, updated_at: new Date().toISOString() }).eq("id", card.id);
    if (error) die("write failed: " + error.message);
  } else console.log("Dry run. Add --apply to write.");
  process.exit(0);
}

if (cmd === "review") {
  const file = flag("--file") || die("--file <cut.mp4> required");
  if (!configured()) die("GEMINI_API_KEY isn't set");
  const card = flag("--card") ? await loadCard(flag("--card")) : null;
  console.log("Uploading to Gemini…");
  const up = await uploadFile(file);
  const { text, model } = await ask([up], reviewPrompt({ context: card ? `${card.title}. Her lines: ${Object.values(card.plan?.script?.lines || {}).join(" / ")}` : "", rules }));
  writeFileSync(`${file}.review.txt`, text);
  const g = geminiFromText(text, { model });
  console.log(text, `\n\n→ ready to post: ${g.ready}, overall ${g.overall ?? "?"}/10 · saved ${basename(file)}.review.txt`);
  process.exit(0);
}

const card = await loadCard(flag("--card") || die("--card required"));
const dir = outDir(card);

if (cmd === "book") {
  const cut = card.versions[0];
  const s = await supa();
  const pub = cut?.storage_path ? s.storage.from("content-media").getPublicUrl(cut.storage_path).data.publicUrl : cut?.url || null;
  const r = bookingsFor(card, cut, { publicUrl: pub });
  console.log(connectorInstructions(card, r));
  process.exit(r.ok ? 0 : 1);
}

if (isOneLiner(card) || cmd === "crosspost") {
  const ob = oneLinerBrief(card);
  writeFileSync(join(dir, "brief.json"), JSON.stringify(ob, null, 2));
  if (cmd === "crosspost") {
    const x = crosspostPlan(card);
    const rec = flag("--record");
    if (rec) {
      const how = flag("--how"), song = flag("--song");
      const s = await supa();
      for (let i = 0; i < 2; i++) {
        const { data: c } = await s.from("content_cards").select("plan,updated_at").eq("id", card.id).maybeSingle();
        const next = crosspostPatch(c?.plan, rec, { song, how }, new Date().toISOString());
        if (!next) die("--record youtube|facebook --song \"<name>\" --how copied|swapped");
        console.log(`${apply ? "✓" : "·"} ${card.title} · ${rec}: ${song} (${how})`);
        if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
        const { data: ok } = await s.from("content_cards").update({ plan: next, updated_at: new Date().toISOString() }).eq("id", card.id).eq("updated_at", c.updated_at).select("id");
        if (ok?.length) process.exit(0);
      }
      die("The card kept changing: run it again.");
    }
    console.log(`${card.title}\n  song: ${x.song ? `${x.song.name}${x.song.artist ? " · " + x.song.artist : ""}${x.song.start ? " from " + x.song.start : ""}` : "none picked"}`);
    for (const k of ["youtube", "facebook"]) console.log(`  ${k}: ${x[k].how === "copy" ? "COPY the song" : "SWAP in a licence-safe song (YouTube Audio Library, no vocals, fits the mood and the beat)"} — ${x[k].why}`);
    console.log(`  video: ${x.source.text}\nThen record each: run.mjs crosspost --card ${card.id} --record youtube --song "<name>" --how copied|swapped --apply`);
    process.exit(0);
  }
  if (cmd === "brief" || cmd === "broll") {
    console.log(`one-liner brief → ${join(dir, "brief.json")}${ob.holds.length ? `\nHolds: ${ob.holds.join("; ")}` : ""}`);
    for (const l of ob.lines) console.log(`  ${l.label}: ${l.text || "(no words)"}`);
    console.log(`  sound: ${ob.sound ? `${ob.sound.name}${ob.sound.start ? " from " + ob.sound.start : ""}` : "none"} · the beat: ${ob.shot.hit || "—"} · no B-roll on a one-liner`);
    process.exit(0);
  }
  if (ob.holds.length) die(`Not ready to edit: ${ob.holds.join("; ")}`);
  const takes = listVideos(flag("--takes"));
  if (!takes.length) die("--takes <folder with her clip> required");
  const planPath = join(dir, "plan.json"), names = takes.map((f) => basename(f));
  if (cmd === "plan") {
    if (!configured()) die("GEMINI_API_KEY isn't set");
    const ups = [];
    for (const f of takes) { console.log(`Uploading ${basename(f)} to Gemini…`); ups.push(await uploadFile(f)); }
    const { json, model } = await ask(ups, oneLinerPlanPrompt(ob, names, rules), { schema: oneLinerPlanSchema });
    writeFileSync(planPath, JSON.stringify({ ...json, model, at: new Date().toISOString(), one_liner: true }, null, 2));
    const issues = oneLinerCheck(json, names);
    console.log(`plan → ${planPath}\n  ${json.clip} ${json.start}s → ${json.end}s · song from: ${json.song_from || "?"} · move at ${json.hit_at}s\n${issues.length ? "Fix before rendering:\n- " + issues.map((i) => i.detail).join("\n- ") : "Check: clean"}`);
    process.exit(0);
  }
  if (cmd === "render") {
    if (!existsSync(planPath)) die("No plan yet: run plan first");
    const plan = JSON.parse(readFileSync(planPath, "utf8"));
    const issues = oneLinerCheck(plan, names);
    if (issues.length && !args.includes("--anyway")) die(`The plan won't render:\n- ${issues.map((i) => i.detail).join("\n- ")}\n(fix the plan, or --anyway)`);
    const file = takes.find((f) => basename(f) === plan.clip);
    const label = flag("--label") || `v${card.versions.length + 1}`;
    for (const r of oneLinerRenders(ob, label)) {
      const ass = oneLinerAss(r.text, plan.end - plan.start, plan.caption_y);
      const assPath = ass ? join(dir, `${r.label}.ass`) : null;
      if (ass) writeFileSync(assPath, ass);
      const out = join(dir, `${r.label.replace(/[^\w.-]+/g, "-")}.mp4`);
      execFileSync("ffmpeg", oneLinerFfmpegArgs(file, plan, out, { assPath, fontsDir: join(HERE, "fonts") }), { stdio: "inherit" });
      console.log(`cut (${r.label}) → ${out}`);
    }
    console.log(`No song in the file: Instagram adds it (start at ${ob.sound?.start || "the part she picked"}). Next: run.mjs review on each cut, then scripts/content-cut.mjs add --card ${card.id} --file <cut> --label <label> --gemini <cut>.review.txt --apply`);
    process.exit(0);
  }
}

const fdb = await supa();
const { data: footage } = await pageAll((a, b) => fdb.from("content_footage").select("clip_id,file,path,tags,usable,detail").order("clip_id").range(a, b));
const brief = briefFor(card, { footage: footage || [], rules });
writeFileSync(join(dir, "brief.json"), JSON.stringify(brief, null, 2));
if (cmd === "brief") {
  console.log(`brief → ${join(dir, "brief.json")}${brief.holds.length ? `\nHolds: ${brief.holds.join("; ")}` : ""}`);
  for (const b of brief.beats) console.log(`  ${b.n}. ${b.none ? "no cutaway (NONE)" : b.broll.length ? `${b.broll.map((c) => c.clip_id).join(", ")}` : "No clip"}  · wanted (${b.from}): ${b.wanted || "—"}`);
  if (brief.gaps.length) console.log(`Gaps: ${brief.gaps.map((g) => `No clip for line ${g.n}`).join(" · ")}`);
  process.exit(0);
}
if (brief.holds.length) die(`Not ready to edit: ${brief.holds.join("; ")}`);

async function pickBroll() {
  if (!process.env.ANTHROPIC_API_KEY) die("ANTHROPIC_API_KEY isn't set (the look at the B-roll contact sheets needs it)");
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const s = await supa();
  const urlOf = (path) => s.storage.from(SHEET_BUCKET).getPublicUrl(path).data.publicUrl;
  const looked = await pickWith(card, { footage: footage || [], rules, briefFor, ask: anthropicAsk(new Anthropic()), urlOf });
  writeFileSync(join(dir, "brief.json"), JSON.stringify(looked, null, 2));
  const l = looked.look;
  console.log(`B-roll look: ${l.looked} clip${l.looked === 1 ? "" : "s"} looked at in ${l.calls} call${l.calls === 1 ? "" : "s"}${l.skipped_no_sheet ? ` · ${l.skipped_no_sheet} skipped (no contact sheet)` : ""} · ${looked.gaps.length ? looked.gaps.map((g) => `no clip for line ${g.n}`).join(", ") : "every line has a clip or NONE"}`);
  return looked;
}

if (cmd === "broll") {
  const report = brollReport(await pickBroll());
  console.log(brollTable(report));
  if (brief.holds.length) console.log(`Holds (the cloud edit would stop here): ${brief.holds.join("; ")}`);
  writeFileSync(join(dir, "broll.json"), JSON.stringify(report, null, 2));
  console.log(`\n${JSON.stringify(report)}`);
  process.exit(0);
}

const takes = listVideos(flag("--takes"));
if (!takes.length) die("--takes <folder of her takes> required (the cloud worker downloads them from the Drive B-roll folder)");
const brollFiles = listVideos(flag("--broll"));
const planPath = join(dir, "plan.json");

if (cmd === "plan") {
  if (!configured()) die("GEMINI_API_KEY isn't set");
  const picked = await pickBroll();
  Object.assign(brief, picked);
  const passed = new Set(brief.beats.flatMap((x) => (x.broll || []).map((c) => c.clip_id)));
  const lib = footage || [];
  const sent = brollFiles.filter((f) => passed.has(clipByName(lib, basename(f))?.clip_id));
  if (sent.length < brollFiles.length) console.log(`Left out of the edit (didn't pass the look): ${brollFiles.filter((f) => !sent.includes(f)).map((f) => basename(f)).join(", ")}`);
  const ups = [];
  for (const f of [...takes, ...sent]) { console.log(`Uploading ${basename(f)} to Gemini…`); ups.push(await uploadFile(f)); }
  const { json, model } = await ask(ups, planPrompt(brief, [...takes, ...sent].map((f) => basename(f))), { schema: planSchema });
  writeFileSync(planPath, JSON.stringify({ ...json, model, at: new Date().toISOString() }, null, 2));
  const issues = cutCheck(json);
  console.log(`plan → ${planPath}\n${issues.length ? "Fix before rendering:\n- " + issues.map((i) => `${i.at}s ${i.detail}`).join("\n- ") : "Cut check: clean"}`);
  process.exit(0);
}

if (cmd === "render") {
  if (!existsSync(planPath)) die("No plan yet: run plan first");
  const plan = JSON.parse(readFileSync(planPath, "utf8"));
  const issues = cutCheck(plan).filter((i) => i.kind === "cut_mid_word" || i.kind === "bad_segment" || i.kind === "broll_repeat");
  if (issues.length && !args.includes("--anyway")) die(`The plan cuts words or repeats a clip, so it won't render:\n- ${issues.map((i) => i.detail).join("\n- ")}\n(fix the plan, or --anyway)`);
  const files = Object.fromEntries([...takes, ...brollFiles].map((f) => [basename(f), f]));
  const { words } = timelineWords(plan);
  const assPath = join(dir, "captions.ass");
  writeFileSync(assPath, assFile({ words, hook: plan.hook, y: plan.caption_y }));
  const label = flag("--label") || `v${card.versions.length + 1}`;
  const out = join(dir, `${label.replace(/[^\w.-]+/g, "-")}.mp4`);
  execFileSync("ffmpeg", ffmpegArgs(plan, files, out, { assPath, fontsDir: join(HERE, "fonts"), hookUntil: plan.hook?.text ? plan.hook.until || 3 : 0, captionY: plan.caption_y }), { stdio: "inherit" });
  console.log(`cut → ${out}\nNext: run.mjs review --file ${out} --card ${card.studio_id || card.id}, then scripts/content-cut.mjs add --card ${card.studio_id || card.id} --file ${out} --label "${label}" --gemini ${out}.review.txt --apply`);
}
