#!/usr/bin/env node
import { addReference } from "../src/lib/contentData.js";
import { guessFormat, cardTypeOf, cardFormatPlan, FORMATS } from "../src/lib/contentTypes.js";

const args = process.argv.slice(2);
const cmd = args[0], apply = args.includes("--apply");
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] || null; };
const die = (m) => { console.error(m); process.exit(1); };
const USAGE = 'usage: content-idea.mjs add "<line>" [--link URL] [--date YYYY-MM-DD] [--pillar key] [--type reel|one_liner|carousel] [--by dylan|hendra] [--apply] | type --card <id> reel|one_liner [--apply]';
if (!["add", "type"].includes(cmd)) die(USAGE);
const label = (v) => FORMATS.find((f) => f.value === v)?.label || v;

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const connect = async () => {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
};

if (cmd === "add") {
  const line = args[1] && !args[1].startsWith("--") ? args[1] : "";
  const link = flag("--link") || "";
  if (!line && !link) die(USAGE);
  const given = flag("--type");
  if (given && !FORMATS.some((f) => f.value === given)) die("--type must be reel, one_liner or carousel");
  const format = given || guessFormat(line, link);
  const extra = { idea: true, format, publish_date: flag("--date") || null, pillar: flag("--pillar") || null, by: flag("--by") === "hendra" ? "hendra" : "dylan" };
  console.log(`Idea: ${line || link}\n  type: ${label(format)}${given ? "" : " (guessed from the words; pass --type to change)"}\n  date: ${extra.publish_date || "none"} · pillar: ${extra.pillar || "none"} · link: ${link || "none"}`);
  if (!apply) { console.log("Dry run. Add --apply to add it."); process.exit(0); }
  const r = await addReference(await connect(), link, line, extra);
  if (r.error) die("Not added: " + r.error.message);
  console.log(`Added: ${r.card.id} — waiting for Dylan's yes on Ideas.${r.refError ? " (Reference list not updated: " + r.refError.message + ")" : ""}`);
} else {
  const ref = flag("--card"), to = args.find((a) => a === "reel" || a === "one_liner");
  if (!ref || !to) die(USAGE);
  const db = await connect();
  const q = db.from("content_cards").select("id,title,plan,format_id,destinations,updated_at");
  const { data, error } = ref.length >= 36 ? await q.eq("id", ref) : await q.ilike("id", ref + "%");
  if (error) die(error.message);
  if (!data?.length) die("No card " + ref);
  if (data.length > 1) die("More than one card starts with " + ref + ": give more of the id");
  const card = data[0], now = cardTypeOf(card);
  if (!now) die(`"${card.title}" is a carousel or a LinkedIn post: its type isn't set here.`);
  console.log(`"${card.title}": ${label(now)} → ${label(to)}`);
  if (now === to) { console.log("Already that. Nothing to do."); process.exit(0); }
  if (!apply) { console.log("Dry run. Add --apply to set it."); process.exit(0); }
  const { data: done, error: e2 } = await db.from("content_cards").update({ plan: cardFormatPlan(card.plan, to), updated_at: new Date().toISOString() })
    .eq("id", card.id).eq("updated_at", card.updated_at).select("id");
  if (e2) die(e2.message);
  if (!done?.length) die("The card changed while this ran. Run it again.");
  console.log("Set.");
}
