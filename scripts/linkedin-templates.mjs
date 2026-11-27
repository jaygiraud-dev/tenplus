#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { LINKEDIN_TEMPLATES, templateCardRow } from "../src/lib/linkedinTemplates.js";

const apply = process.argv.includes("--apply");
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

const ids = LINKEDIN_TEMPLATES.map((t) => `li-template-${t.id}`);
const { data, error } = await sb.from("content_cards").select("studio_id").in("studio_id", ids);
if (error) { console.error(`read cards: ${error.message}`); process.exit(1); }
const have = new Set((data || []).map((r) => r.studio_id));

const rows = [], skipped = [];
for (const t of LINKEDIN_TEMPLATES) {
  const studio_id = `li-template-${t.id}`;
  if (have.has(studio_id)) { skipped.push(studio_id); continue; }
  rows.push({ ...templateCardRow(t, { publish_date: t.publish_date }), studio_id });
}

console.log(`LINKEDIN TEMPLATES → CONTENT CARDS · ${apply ? "APPLY" : "DRY RUN (nothing written)"}`);
for (const r of rows) console.log(`  add   ${r.studio_id.padEnd(30)} ${r.publish_date || "no date  "}  ${r.title} · ${r.reference.structure.length} beats`);
for (const s of skipped) console.log(`  skip  ${s} (already there)`);
if (!apply) { console.log(`${rows.length} to add, ${skipped.length} skipped. Run with --apply to write.`); process.exit(0); }
if (rows.length) {
  const res = await sb.from("content_cards").insert(rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })));
  if (res.error) { console.error(`insert: ${res.error.message}`); process.exit(1); }
}
console.log(`Added ${rows.length}, skipped ${skipped.length}.`);
