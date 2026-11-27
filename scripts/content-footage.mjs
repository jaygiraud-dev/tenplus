#!/usr/bin/env node
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, basename } from "node:path";
import { tagPatch, isTagged, addedAt, sortClips, nasClipRow, nasPathPatch, nasTagInput, attachDrive, forCardPatch, isCardId, sheetPath, sheetPatch, pageAll, isPhotoRow, stemOf, ATTACH_EXT, isImageName, nasImportPlan, sidecarRows } from "../src/lib/footage.js";

const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
const die = (m) => { console.error(m); process.exit(1); };
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!["list", "tag", "import-nas", "attach-drive", "for-card", "sheet", "drop-sidecars"].includes(cmd)) die("usage: content-footage.mjs list [--untagged] | tag --clip <id> --file <json> [--apply] | tag --file <array.json> [--apply] | import-nas --index <json> [--tags <json>] [--apply] | attach-drive --dir <folder> [--apply] | for-card --clip <id[,id…]> --card <id> [--apply] | sheet --clip <id> --file <jpg> | --file <many.json> [--apply] | drop-sidecars [--undo <file>] [--apply]");
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
const { createClient } = await import("@supabase/supabase-js");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

if (cmd === "list") {
  const { data, error } = await pageAll((a, b) => db.from("content_footage").select("clip_id,file,path,tags,usable,detail,created_at").order("clip_id").range(a, b));
  if (error) die("Could not read content_footage: " + error.message);
  let rows = sortClips(data || []);
  if (args.includes("--untagged")) rows = rows.filter((c) => !isTagged(c));
  const limit = Number(flag("--limit")) || 50;
  console.log(`${rows.length} clip${rows.length === 1 ? "" : "s"}${args.includes("--untagged") ? " waiting to be tagged" : ""}`);
  for (const c of rows.slice(0, limit)) {
    console.log([c.clip_id, isTagged(c) ? "tagged" : "UNTAGGED", String(addedAt(c) || "").slice(0, 10), c.path || c.file || "", c.detail?.drive?.link || ""].join(" · "));
  }
  process.exit(0);
}

if (cmd === "for-card") {
  const cardId = flag("--card");
  if (!isCardId(cardId)) die("--card <the card's id> is required");
  const ids = String(flag("--clip") || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!ids.length) die("--clip <clip_id[,clip_id…]> is required");
  const { data: card } = await db.from("content_cards").select("id,title").eq("id", cardId).maybeSingle();
  if (!card) die(`No card ${cardId}`);
  const { data: rows, error } = await db.from("content_footage").select("clip_id,file,detail").in("clip_id", ids);
  if (error) die("Could not read content_footage: " + error.message);
  const byId = Object.fromEntries((rows || []).map((r) => [r.clip_id, r]));
  let n = 0;
  for (const id of ids) {
    const r = byId[id];
    if (!r) { console.log(`  ${id}: not in the library`); continue; }
    const detail = forCardPatch(r, cardId);
    if (!detail) { console.log(`  ${id}: already marked for this post`); continue; }
    if (r.detail?.for_card) console.log(`  ${id}: was marked for card ${r.detail.for_card}, moving it to this post`);
    console.log(`${apply ? "✓" : "·"} ${id} (${r.file || "?"}) → filmed for "${card.title}"`);
    if (apply) {
      const { error: e } = await db.from("content_footage").update({ detail }).eq("clip_id", id);
      if (e) die(`write failed for ${id}: ${e.message}`);
    }
    n++;
  }
  console.log(apply ? `${n} marked.` : `${n} to mark. Dry run. Add --apply to write.`);
  process.exit(0);
}

if (cmd === "sheet") {
  const f = flag("--file") || die("--file <sheet.jpg | many.json> is required");
  let list;
  if (/\.json$/i.test(f)) {
    try { list = JSON.parse(readFileSync(f, "utf8")); } catch (e) { die(`Can't read ${f}: ${e.message}`); }
    if (!Array.isArray(list)) die("many.json is [{ clip_id, file }, …]");
  } else list = [{ clip_id: flag("--clip") || die("--clip <clip_id> is required with one jpg"), file: f }];
  const ids = [...new Set(list.map((x) => x?.clip_id).filter(Boolean))];
  const { data: rows, error } = await db.from("content_footage").select("clip_id,detail").in("clip_id", ids);
  if (error) die("Could not read content_footage: " + error.message);
  const byId = Object.fromEntries((rows || []).map((r) => [r.clip_id, r]));
  let ok = 0, bad = 0;
  for (const x of list) {
    const r = byId[x?.clip_id];
    let size = 0;
    try { size = statSync(x.file).size; } catch { size = 0; }
    if (!r) { console.log(`  ${x?.clip_id}: not in the library`); bad++; continue; }
    if (!/\.jpe?g$/i.test(String(x.file)) || !size) { console.log(`  ${x.clip_id}: ${x.file} isn't a jpg I can read`); bad++; continue; }
    if (size > 3e6) { console.log(`  ${x.clip_id}: ${(size / 1e6).toFixed(1)} MB is too big for a sheet (keep it about 1280 px wide)`); bad++; continue; }
    const path = sheetPath(x.clip_id);
    console.log(`${apply ? "✓" : "·"} ${x.clip_id} → content-assets/${path} (${Math.round(size / 1000)} KB)${r.detail?.sheet ? " · replaces its sheet" : ""}`);
    if (apply) {
      const { error: up } = await db.storage.from("content-assets").upload(path, readFileSync(x.file), { contentType: "image/jpeg", upsert: true });
      if (up) { console.log(`  ! upload failed: ${up.message}`); bad++; continue; }
      const { error: e } = await db.from("content_footage").update({ detail: sheetPatch(r, path) }).eq("clip_id", x.clip_id);
      if (e) { console.log(`  ! not recorded: ${e.message}`); bad++; continue; }
    }
    ok++;
  }
  console.log(`${ok} sheet${ok === 1 ? "" : "s"}${apply ? " added" : " to add"}${bad ? `, ${bad} skipped` : ""}.${apply ? "" : " Dry run. Add --apply to write."}`);
  process.exit(0);
}

if (cmd === "drop-sidecars") {
  const undo = flag("--undo");
  if (undo) {
    let back;
    try { back = JSON.parse(readFileSync(undo, "utf8")); } catch (e) { die(`Can't read ${undo}: ${e.message}`); }
    if (!Array.isArray(back)) die("That file isn't a list of rows.");
    console.log(`${back.length} rows to put back${apply ? "" : ". Dry run. Add --apply to write."}`);
    if (!apply) process.exit(0);
    for (let i = 0; i < back.length; i += 200) {
      const { error } = await db.from("content_footage").upsert(back.slice(i, i + 200), { onConflict: "clip_id", ignoreDuplicates: true });
      if (error) die("put back failed: " + error.message);
    }
    console.log("✓ put back"); process.exit(0);
  }
  const found = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("content_footage").select("*").like("file", ".%").order("clip_id").range(from, from + 999);
    if (error) die("Could not read content_footage: " + error.message);
    found.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const drop = sidecarRows(found);
  const kept = found.filter((r) => /^\._/.test(String(r.file || "")) && !drop.includes(r));
  console.log(`macOS "._" sidecar rows: ${drop.length} to remove${kept.length ? `, ${kept.length} kept (something was written onto them: look at them by hand)` : ""}.`);
  for (const r of drop.slice(0, 5)) console.log(`  - ${r.clip_id} · ${r.path || r.file}`);
  if (!apply) { console.log("Dry run. Add --apply to remove them (a copy of each row is saved first)."); process.exit(0); }
  const backup = `footage-sidecars-removed-${new Date().toISOString().slice(0, 10)}.json`;
  writeFileSync(backup, JSON.stringify(drop, null, 1));
  console.log(`Saved the ${drop.length} rows to ${backup} (undo: drop-sidecars --undo ${backup} --apply)`);
  const ids = drop.map((r) => r.clip_id);
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await db.from("content_footage").delete().in("clip_id", ids.slice(i, i + 100));
    if (error) die("remove failed: " + error.message);
  }
  console.log(`✓ ${ids.length} removed`); process.exit(0);
}

async function allRows() {
  const { data, error } = await pageAll((a, b) => db.from("content_footage").select("*").order("clip_id").range(a, b));
  if (error) die("Could not read content_footage: " + error.message);
  return data || [];
}

if (cmd === "import-nas") {
  let index, tagsDoc = {};
  try { index = JSON.parse(readFileSync(flag("--index") || die("import-nas needs --index <index.json>"), "utf8")); } catch (e) { die("Could not read the index: " + e.message); }
  if (flag("--tags")) { try { tagsDoc = JSON.parse(readFileSync(flag("--tags"), "utf8")); } catch (e) { die("Could not read the tags: " + e.message); } }
  const rows = await allRows();
  const { add, paths, tagged, skipped, sameName, unsure, byStem } = nasImportPlan(index.clips || [], rows, { tags: tagsDoc, toTagInput: nasTagInput });
  const newPhotos = add.filter(isPhotoRow).length;
  console.log(`NAS videos: ${add.length - newPhotos} new to the library (${add.filter((r) => !isPhotoRow(r) && isTagged(r)).length} with tags), ${paths.length} already there gain their NAS path (${byStem} found by name without the extension), ${tagged.length} get NAS tags; ${newPhotos} photos new; ${skipped} entries skipped (no file or id); ${unsure} left alone (two clips could be it)${sameName ? `; ${sameName} Drive clips already have a different NAS path` : ""}.`);
  for (const r of add.slice(0, 5)) console.log(`  + ${r.clip_id} · ${r.path}`);
  if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
  let bad = 0;
  for (let i = 0; i < add.length; i += 200) {
    const { error } = await db.from("content_footage").upsert(add.slice(i, i + 200), { onConflict: "clip_id", ignoreDuplicates: true });
    if (error) { console.log("✕ add failed: " + error.message); bad++; }
  }
  for (const { clip_id, patch } of paths) {
    const { error } = await db.from("content_footage").update(patch).eq("clip_id", clip_id);
    if (error) { console.log(`✕ ${clip_id}: ${error.message}`); bad++; }
  }
  console.log(bad ? `${bad} writes failed` : "✓ written");
  process.exit(bad ? 1 : 0);
}

if (cmd === "attach-drive") {
  const dir = flag("--dir") || die("attach-drive needs --dir <the B-roll folder synced by Drive for desktop>");
  const idOf = (p) => { try { return execFileSync("xattr", ["-p", "com.google.drivefs.item-id#S", p], { encoding: "utf8" }).trim() || null; } catch { return null; } };
  const folderId = idOf(dir);
  const rows = await allRows();
  const byName = new Map(rows.filter((r) => r.file && r.source !== "drive").map((r) => [r.file, r]));
  const photoByStem = new Map(rows.filter((r) => r.file && r.source !== "drive" && isPhotoRow(r)).map((r) => [stemOf(r.file), r]));
  const todo = []; let noClip = 0, notSynced = 0, already = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (!ATTACH_EXT.test(name) || !statSync(p).isFile()) continue;
    const row = byName.get(name) || (isImageName(name) ? photoByStem.get(stemOf(name)) : null);
    if (!row) { noClip++; continue; }
    const id = idOf(p);
    if (!id || id.startsWith("local")) { notSynced++; continue; }
    const detail = attachDrive(row, { id, link: `https://drive.google.com/file/d/${id}/view`, folder: basename(dir), folder_id: folderId, added: new Date().toISOString(), size: statSync(p).size });
    if (!detail) { already++; continue; }
    todo.push({ clip_id: row.clip_id, detail });
  }
  console.log(`Working copies: ${todo.length} to attach, ${already} already attached, ${notSynced} not in Drive yet (still uploading?), ${noClip} with no NAS clip of that name (left to the Drive check).`);
  if (!apply) { console.log("Dry run. Add --apply to write."); process.exit(0); }
  let bad = 0;
  for (const { clip_id, detail } of todo) {
    const { error } = await db.from("content_footage").update({ detail }).eq("clip_id", clip_id);
    if (error) { console.log(`✕ ${clip_id}: ${error.message}`); bad++; }
  }
  console.log(bad ? `${bad} writes failed` : `✓ ${todo.length} attached`);
  process.exit(bad ? 1 : 0);
}

let input;
try { input = JSON.parse(readFileSync(flag("--file") || die("tag needs --file <json>"), "utf8")); } catch (e) { die("Could not read the tags file: " + e.message); }
const items = Array.isArray(input) ? input : [{ ...input, clip_id: flag("--clip") || input.clip_id }];
let bad = 0, wrote = 0;
for (const t of items) {
  if (!t.clip_id) { console.log("✕ an entry has no clip_id"); bad++; continue; }
  const { data: cur, error } = await db.from("content_footage").select("*").eq("clip_id", t.clip_id).maybeSingle();
  if (error || !cur) { console.log(`✕ ${t.clip_id}: not in the library`); bad++; continue; }
  const { patch, error: why } = tagPatch(t, cur);
  if (why) { console.log(`✕ ${t.clip_id}: ${why}`); bad++; continue; }
  console.log(`${apply ? "✓" : "·"} ${t.clip_id}${isTagged(cur) ? " (re-tag)" : ""}: ${patch.tags.join(", ")} — ${patch.detail.description.slice(0, 90)}`);
  if (!apply) continue;
  const { error: upErr } = await db.from("content_footage").update(patch).eq("clip_id", t.clip_id);
  if (upErr) { console.log(`  ✕ write failed: ${upErr.message}`); bad++; } else wrote++;
}
console.log(apply ? `${wrote} written, ${bad} not` : `Dry run: ${items.length - bad} ready, ${bad} not. Add --apply to write.`);
process.exit(bad ? 1 : 0);
