#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { STAGE, PIPELINE, stageLabel, stagePatch, nameOf, handleOf, viewsText, shortNum, groupLabel, cleanHandle } from "../src/lib/creators.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["why", "by"]);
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
const all = async () => {
  const { data, error } = await sb.from("creators").select("*").order("rank", { ascending: true, nullsFirst: false });
  if (error) die(/does not exist|schema cache/.test(error.message) ? "The creators table isn't there yet — run supabase/migrations/20261126160000_creators.sql" : error.message);
  return data || [];
};
function find(rows, q) {
  const s = String(q || "").trim().toLowerCase().replace(/^@/, "");
  if (!s) die("Name or @handle?");
  const exact = rows.filter((c) => cleanHandle(c.handle).toLowerCase() === s || String(c.name || "").toLowerCase() === s);
  if (exact.length === 1) return exact[0];
  const near = rows.filter((c) => `${c.name || ""} ${c.handle || ""} ${c.email || ""}`.toLowerCase().includes(s));
  if (near.length === 1) return near[0];
  die(near.length ? `"${q}" matches ${near.map(nameOf).join(", ")} — be more exact.` : `No creator matches "${q}".`);
}
const line = (c) => `${String(c.rank ?? "").padStart(2)} ${nameOf(c)} ${handleOf(c)} · ${stageLabel(c.stage)}${c.picked_at ? " · picked" : ""} · ${shortNum(c.followers) || "?"} followers${viewsText(c) ? ` · ${viewsText(c)} views` : ""} · ${groupLabel(c.creator_group)}${c.email ? ` · ${c.email}` : ""}`;

if (cmd === "list") {
  const rows = await all();
  const want = pos[0];
  for (const st of PIPELINE) {
    if (want && st !== want) continue;
    const xs = rows.filter((c) => c.stage === st);
    if (!xs.length) continue;
    console.log(`\n${stageLabel(st)} (${xs.length})`);
    for (const c of xs) console.log("  " + line(c));
  }
} else if (cmd === "show") {
  const c = find(await all(), pos.join(" "));
  console.log(line(c));
  for (const k of ["why_picked", "check_note", "verdict", "reach_by", "city", "phone", "address", "discount_code", "collabs_link", "notes"]) if (c[k]) console.log(`  ${k}: ${c[k]}`);
  for (const h of c.stage_history || []) console.log(`  ${String(h.at).slice(0, 16).replace("T", " ")} ${h.from ? stageLabel(h.from) + " → " : ""}${stageLabel(h.to)} · ${h.by || ""}${h.why ? ` · ${h.why}` : ""}`);
} else if (cmd === "load-tampa") {
  const file = JSON.parse(readFileSync(new URL("../data/creators-tampa-nov26.json", import.meta.url), "utf8"));
  const rows = await all();
  const have = new Set(rows.map((c) => `${c.platform}:${cleanHandle(c.handle).toLowerCase()}`));
  const add = file.creators.map((c) => ({ platform: "instagram", kind: "creator", source: "invited", batch: file.batch, stage: "shortlist", stage_why: "Tampa shortlist (Nov 26)", updated_by: BY, ...c }))
    .filter((c) => !have.has(`instagram:${c.handle.toLowerCase()}`));
  const { data: doc } = await sb.from("tenplus").select("tasks").eq("id", 4).maybeSingle();
  let old = [];
  try { old = JSON.parse(doc?.tasks || "{}").influencers || []; } catch { old = []; }
  const legacyHave = new Set(rows.map((c) => c.legacy_roster_id).filter(Boolean));
  for (const e of old) {
    if (!String(e.name || "").trim() && !String(e.handle || "").trim() && !String(e.notes || "").trim()) continue;
    if (legacyHave.has(String(e.id))) continue;
    const h = /instagram\.com\/reel/i.test(e.handle || "") ? "" : cleanHandle(e.handle);
    if (h && have.has(`instagram:${h.toLowerCase()}`)) continue;
    add.push({
      platform: "instagram", kind: "creator", source: "invited", stage: "shortlist", stage_why: "Moved from the old Creators roster", updated_by: BY,
      name: e.name || null, handle: h || null, email: e.email || null, discount_code: e.discountCode || null, legacy_roster_id: String(e.id),
      notes: [e.notes, e.postLink && !h ? `Reel: ${e.postLink}` : ""].filter(Boolean).join("\n") || null, batch: "Old roster",
      followers: /58K/i.test(e.notes || "") ? 58000 : null,
    });
  }
  console.log(`${add.length} to add${APPLY ? "" : " (dry run — add --apply)"}:`);
  for (const c of add) console.log("  " + line(c));
  if (APPLY && add.length) {
    const { error } = await sb.from("creators").insert(add);
    if (error) die(error.message);
    console.log("Added.");
  }
} else if (cmd === "stage") {
  const [q, to] = [pos.slice(0, -1).join(" "), pos[pos.length - 1]];
  if (!STAGE[to]) die(`Stage is one of: ${PIPELINE.join(", ")}`);
  const c = find(await all(), q);
  const patch = stagePatch(c, to, { why: typeof flags.why === "string" ? flags.why : "", by: BY });
  if (!patch) { console.log(`${nameOf(c)} is already ${stageLabel(to)}.`); process.exit(0); }
  console.log(`${nameOf(c)}: ${stageLabel(c.stage)} → ${stageLabel(to)}${patch.stage_why ? ` (${patch.stage_why})` : ""}${APPLY ? "" : " — dry run, add --apply"}`);
  if (APPLY) { const { error } = await sb.from("creators").update(patch).eq("id", c.id).eq("stage", c.stage); if (error) die(error.message); console.log("Moved."); }
} else if (cmd === "set") {
  const pairs = pos.filter((p) => /^[a-z_]+=/.test(p));
  const c = find(await all(), pos.filter((p) => !/^[a-z_]+=/.test(p)).join(" "));
  const OK = new Set(["name", "handle", "email", "phone", "address", "city", "followers", "views_low", "views_high", "views_note", "creator_group", "why_picked", "check_note", "verdict", "reach_by", "discount_code", "collabs_link", "notes", "sales_usd", "orders"]);
  const patch = { updated_by: BY };
  for (const p of pairs) { const [k, ...v] = p.split("="); if (!OK.has(k)) die(`Can't set ${k}`); const val = v.join("="); patch[k] = val === "" ? null : /^(followers|views_low|views_high|orders)$/.test(k) ? Number(val) : val; }
  console.log(`${nameOf(c)}: ${JSON.stringify(patch)}${APPLY ? "" : " — dry run, add --apply"}`);
  if (APPLY) { const { error } = await sb.from("creators").update(patch).eq("id", c.id); if (error) die(error.message); console.log("Saved."); }
} else if (cmd === "post") {
  const c = find(await all(), pos.slice(0, -1).join(" "));
  const url = pos[pos.length - 1];
  if (!/^https?:\/\//.test(url || "")) die("Give the post's link");
  if ((c.posts || []).some((p) => p.url === url)) { console.log("Already on the card."); process.exit(0); }
  const posts = [...(c.posts || []), { url, at: new Date().toISOString(), found_by: BY }];
  const moves = ["shortlist", "contacted", "said_yes", "kit_sent"].includes(c.stage);
  console.log(`${nameOf(c)}: post ${url}${moves ? " → Posted" : ""}${APPLY ? "" : " — dry run, add --apply"}`);
  if (APPLY) { const { error } = await sb.from("creators").update({ posts, updated_by: BY, ...(moves ? { stage: "posted", stage_why: "Posted about TenPlus" } : {}) }).eq("id", c.id); if (error) die(error.message); console.log("Saved."); }
} else {
  console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").filter((l) => l.startsWith("//")).join("\n"));
}
