#!/usr/bin/env node
import { readFileSync, statSync, existsSync } from "node:fs";
import { basename, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { usePatch, clipByName, pageAll } from "../src/lib/footage.js";
import { gapsPatch, normGaps, gapText } from "../src/lib/brollGaps.js";
import { geminiFromText, roundsOf, reviewPatch, openAsks, cutPath, geminiOf, cutStats } from "../src/lib/cutRounds.js";

const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
const die = (m) => { console.error(m); process.exit(1); };
if (!["add", "gemini", "notes", "slides"].includes(cmd)) die("usage: content-cut.mjs add --card <id> --file <mp4> --label <v> [--gemini <txt>] [--plan <plan.json>] [--apply] | slides --card <id> --label <v> --files <img>… [--apply] | gemini --card <id> --file <txt> [--label <v>] [--apply] | notes --card <id>");
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
const { createClient } = await import("@supabase/supabase-js");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
const BUCKET = "content-media";

const key = flag("--card") || die("--card <id|studio_id> is required");
const isUuid = /^[0-9a-f-]{36}$/i.test(key);
const { data: card, error } = await db.from("content_cards").select("id,studio_id,title,review").eq(isUuid ? "id" : "studio_id", key).maybeSingle();
if (error || !card) die(`No card ${key}`);
const { data: versions } = await db.from("content_versions").select("*").eq("card_id", card.id).order("built_at", { ascending: false });
card.versions = versions || [];
const readGemini = () => {
  const f = flag("--gemini") || (cmd === "gemini" ? flag("--file") : null);
  if (!f) return null;
  let raw;
  try { raw = readFileSync(f, "utf8"); } catch (e) { die("Could not read Gemini's review: " + e.message); }
  try { const j = JSON.parse(raw); if (j && typeof j === "object") return { ...geminiFromText(j.text || JSON.stringify(j)), ...j, model: j.model || flag("--model") || null, at: new Date().toISOString() }; } catch {  }
  return geminiFromText(raw, { model: flag("--model"), at: new Date().toISOString() });
};

if (cmd === "notes") {
  const s = cutStats(card);
  console.log(`${card.title} — ${s.cuts} cut${s.cuts === 1 ? "" : "s"}, ${s.rounds} round${s.rounds === 1 ? "" : "s"} of changes, ${s.unchecked} without a Gemini check`);
  for (const r of roundsOf(card)) {
    console.log(`Round ${r.n} · ${r.version || "?"} · ${r.status} · ${String(r.at || "").slice(0, 16)}`);
    for (const a of r.asks) console.log(`   - ${a}`);
    if (!r.asks.length && r.note) console.log(`   ${r.note}`);
  }
  const todo = openAsks(card);
  console.log(todo.length ? `\nTO DO for the next cut:\n${todo.map((a) => "  - " + a).join("\n")}` : `\nNothing open: ${card.review?.status === "review" ? "the newest cut is waiting for Dylan" : card.review?.status || "no review yet"}.`);
  process.exit(0);
}

if (cmd === "gemini") {
  const label = flag("--label");
  const v = label ? card.versions.find((x) => x.label === label) : card.versions[0];
  if (!v) die(label ? `No cut labelled ${label}` : "This card has no cut yet");
  const gem = readGemini() || die("--file <Gemini's review> is required");
  console.log(`${apply ? "✓" : "·"} ${card.title} · ${v.label}: Gemini ${gem.ready === true ? "ready to post" : gem.ready === false ? "NOT ready" : "checked"}${gem.overall != null ? ` · overall ${gem.overall}/10` : ""}`);
  if (apply) { const { error: e } = await db.from("content_versions").update({ gemini: gem }).eq("id", v.id); if (e) die("write failed: " + e.message); }
  else console.log("Dry run. Add --apply to write.");
  process.exit(0);
}

if (cmd === "slides") {
  const label = flag("--label") || die("--label <v1> is required");
  const at = args.indexOf("--files");
  const files = at < 0 ? [] : args.slice(at + 1).filter((x) => !x.startsWith("--"));
  if (!files.length) die("--files <slide images, in order> is required");
  const bad = files.filter((f) => !/\.(jpe?g|png|webp)$/i.test(f));
  if (bad.length) die("Slides are images (jpg, png, webp): " + bad.join(", "));
  const base = cutPath(card, label, "x.mp4").replace(/\.mp4$/, "");
  const plan = files.map((f, i) => {
    let size; try { size = statSync(f).size; } catch (e) { die(`Can't read ${f}: ${e.message}`); }
    const ext = f.match(/\.(jpe?g|png|webp)$/i)[1].toLowerCase().replace("jpeg", "jpg");
    return { f, size, path: `${base}-slide-${i + 1}.${ext}`, label: `${label} · slide ${i + 1}`, type: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg" };
  });
  console.log(`${card.title}\n${plan.map((p) => `  ${p.label} → ${BUCKET}/${p.path} (${(p.size / 1e6).toFixed(1)} MB)`).join("\n")}`);
  if (!apply) { console.log("Dry run. Add --apply to upload and write."); process.exit(0); }
  const done = [];
  for (const p of plan) {
    const { error: e } = await db.storage.from(BUCKET).upload(p.path, readFileSync(p.f), { contentType: p.type, upsert: false });
    if (e) { if (done.length) await db.storage.from(BUCKET).remove(done); die(`Upload failed for ${p.f}: ${e.message}${/exists/i.test(e.message) ? " (use a new --label)" : ""}`); }
    done.push(p.path);
  }
  const now = new Date().toISOString();
  const { error: insErr } = await db.from("content_versions").insert(plan.map((p) => ({ card_id: card.id, label: p.label, storage_path: p.path, built_at: now })));
  if (insErr) { await db.storage.from(BUCKET).remove(done); die("Could not add the slides (uploads removed): " + insErr.message); }
  const review = reviewPatch(card.review, "review", null, [], label);
  const { error: rvErr } = await db.from("content_cards").update({ review, updated_at: now }).eq("id", card.id);
  if (rvErr) die("Slides added, but the card's review didn't reset: " + rvErr.message);
  console.log(`✓ ${plan.length} slides (${label}) are on the card, waiting for Dylan.`);
  process.exit(0);
}

const file = flag("--file") || die("--file <cut.mp4> is required");
const label = flag("--label") || die("--label <v3 · what changed> is required");
let size;
try { size = statSync(file).size; } catch (e) { die("Can't read the cut: " + e.message); }
const path = cutPath(card, label, basename(file));
const gem = readGemini();
const prev = card.versions[0];
console.log(`${card.title}\n  cut ${label} → ${BUCKET}/${path} (${(size / 1e6).toFixed(1)} MB)`);
console.log(gem ? `  Gemini: ${gem.ready === true ? "ready to post" : gem.ready === false ? "NOT ready" : "checked"}${gem.overall != null ? ` · overall ${gem.overall}/10` : ""}` : "  Gemini: not checked — the card will say so. Run the review and add it with --gemini, or later with `gemini`.");
const todo = openAsks(card);
if (todo.length) console.log(`  Dylan's notes this cut answers (from ${prev?.label || "the last cut"}):\n${todo.map((a) => "    - " + a).join("\n")}`);
const uses = await brollUses();
const gaps = readGaps();
if (!apply) { console.log("Dry run. Add --apply to upload and write."); process.exit(0); }

const { error: upErr } = await db.storage.from(BUCKET).upload(path, readFileSync(file), { contentType: /\.mov$/i.test(path) ? "video/quicktime" : "video/mp4", upsert: false });
if (upErr) die(`Upload failed: ${upErr.message}${/exists/i.test(upErr.message) ? " (use a new --label)" : ""}`);
const { error: insErr } = await db.from("content_versions").insert({ card_id: card.id, label, storage_path: path, built_at: new Date().toISOString(), gemini: gem });
if (insErr) { await db.storage.from(BUCKET).remove([path]); die("Could not add the cut (upload removed): " + insErr.message); }
const review = reviewPatch(card.review, "review", null, [], label);
const { error: rvErr } = await db.from("content_cards").update({ review, updated_at: new Date().toISOString() }).eq("id", card.id);
if (rvErr) die("Cut added, but the card's review didn't reset: " + rvErr.message);
console.log(`✓ ${label} is on the card, waiting for Dylan${geminiOf({ gemini: gem }).checked ? "" : " (no Gemini check yet)"}.`);
if (gaps) {
  let saved = false;
  for (let i = 0; i < 2 && !saved; i++) {
    const { data: c } = await db.from("content_cards").select("plan,updated_at").eq("id", card.id).maybeSingle();
    const { data: ok } = await db.from("content_cards").update({ plan: gapsPatch(c?.plan, gaps), updated_at: new Date().toISOString() }).eq("id", card.id).eq("updated_at", c?.updated_at).select("id");
    saved = !!ok?.length;
  }
  console.log(saved ? `  ✓ ${gaps.length} line${gaps.length === 1 ? "" : "s"} without a clip on the card` : "  ! the card kept changing, gaps not saved: add them again with --gaps");
}
for (const u of uses) {
  const { error: e } = await db.from("content_footage").update({ used: true, detail: u.patch.detail }).eq("clip_id", u.clip_id);
  console.log(e ? `  ! use of ${u.clip_id} not recorded: ${e.message}` : `  ✓ use recorded: ${u.clip_id}`);
}

async function brollUses() {
  const given = flag("--plan");
  const auto = join(dirname(fileURLToPath(import.meta.url)), "..", "content-engine", "out", card.studio_id || card.id, "plan.json");
  const planFile = given || (existsSync(auto) ? auto : null);
  if (!planFile) return [];
  let plan;
  try { plan = JSON.parse(readFileSync(planFile, "utf8")); } catch (e) { die(`Can't read the edit plan ${planFile}: ${e.message}`); }
  const names = [...new Set((Array.isArray(plan?.broll) ? plan.broll : []).map((b) => b?.clip).filter(Boolean))];
  if (!names.length) { console.log("  B-roll used: none in the plan"); return []; }
  const { data: lib, error: le } = await pageAll((a, b) => db.from("content_footage").select("clip_id,file,path,used,detail").order("clip_id").range(a, b));
  if (le) die("Can't read the clip library: " + le.message);
  const at = new Date().toISOString(), out = [], seen = new Set();
  for (const n of names) {
    const row = clipByName(lib || [], n);
    if (!row) { console.log(`  B-roll ${n}: not in the library, not recorded`); continue; }
    if (seen.has(row.clip_id)) continue;
    seen.add(row.clip_id);
    const patch = usePatch(row, { card: card.id, at, label });
    console.log(`  B-roll ${row.clip_id}: ${patch ? `${apply ? "" : "would record "}used by this card (${label})` : "already recorded for this card"}`);
    if (patch) out.push({ clip_id: row.clip_id, patch });
  }
  return out;
}

function readGaps() {
  const f = flag("--gaps");
  if (!f) return null;
  let list;
  try { list = normGaps(JSON.parse(readFileSync(f, "utf8"))); } catch (e) { die(`Can't read the gaps ${f}: ${e.message}`); }
  console.log(list.length ? list.map((g) => "  " + gapText(g)).join("\n") : "  Every line has a clip (or NONE)");
  return list;
}
