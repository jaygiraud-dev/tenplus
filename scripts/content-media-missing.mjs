#!/usr/bin/env node
import fs from "node:fs";
import { missingCuts } from "../src/lib/contentView.js";
import { planImport } from "../src/lib/contentCards.js";

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
let cards;
if (flag("--from")) {
  const plan = planImport({ studio: JSON.parse(fs.readFileSync(flag("--from"), "utf8")) });
  cards = plan.cards.insert.map(({ card, versions }) => ({ ...card, id: null, versions }));
} else {
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set (or pass --from <studio.json>)"); process.exit(1); }
  const { createClient } = await import("@supabase/supabase-js");
  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const all = async (table, cols) => {
    let rows = [], from = 0;
    for (;;) {
      const { data, error } = await db.from(table).select(cols).range(from, from + 999);
      if (error) { console.error(`Could not read ${table}: ${error.message}`); process.exit(1); }
      rows = rows.concat(data || []);
      if (!data || data.length < 1000) return rows;
      from += 1000;
    }
  };
  const [cs, vs] = await Promise.all([all("content_cards", "id,studio_id,title,studio_extra"), all("content_versions", "id,card_id,label,url,storage_path,built_at")]);
  const t = (v) => Date.parse(v.built_at || "") || 0;
  cards = cs.map((c) => ({ ...c, versions: vs.filter((v) => v.card_id === c.id).sort((a, b) => t(b) - t(a)) }));
}
const rows = missingCuts(cards);
if (args.includes("--json")) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
for (const r of rows) console.log(`${r.studio_id || r.card_id}\t${r.label || "(no label)"}\t${r.expects || "(file name not recorded)"}`);
console.log(`${rows.length} version${rows.length === 1 ? "" : "s"} across ${new Set(rows.map((r) => r.card_id || r.studio_id)).size} cards still point at /_blob/. Upload each to content-media/<studio_id>/<file>.mp4 and set content_versions.storage_path. Nothing was changed.`);
