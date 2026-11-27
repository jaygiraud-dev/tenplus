#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { person } from "./person.mjs";

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const [cmd, file, loopsFile] = process.argv.slice(2);
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  if (cmd === "save") { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing — handoff not saved"); process.exit(1); }
  process.exit(0);
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const TZ = "America/Vancouver";
const me = person();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

if (cmd === "latest") {
  const { data, error } = await sb.from("session_handoffs").select("for_date,created_at,body").eq("account", me.key).order("created_at", { ascending: false }).limit(1);
  if (error || !data?.length) process.exit(0);
  const h = data[0];
  const when = new Date(h.created_at).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const written = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(h.created_at));
  const days = Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${written}T12:00:00Z`)) / 86400000);
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const age = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  if (days <= 1 || (monday && days <= 3)) {
    console.log(`## Last handoff (${me.first}) — written ${when} (Pacific), ${age}\nLeads, not facts: before raising any item below, check it live (\`node --no-warnings scripts/relationship.mjs check <name>\`) — it may be settled since.\n\n${h.body.trim()}\n`);
  } else {
    console.log(`## Last handoff (${me.first}) — ${when}, ${age}: out of date, not shown. Nothing in it is current; read the live OS (/brief, \`scripts/relationship.mjs check <name>\`).\n`);
  }
} else if (cmd === "today") {
  const { data } = await sb.from("session_handoffs").select("id").eq("account", me.key).eq("for_date", today).limit(1);
  console.log(data?.length ? "saved" : "none");
  process.exit(data?.length ? 0 : 1);
} else if (cmd === "save") {
  if (!file) { console.error("usage: handoff.mjs save <file.md> [loops.json]"); process.exit(1); }
  const body = readFileSync(file, "utf8").trim();
  if (!body) { console.error("empty handoff"); process.exit(1); }
  const loops = loopsFile ? JSON.parse(readFileSync(loopsFile, "utf8")) : [];
  const { data, error } = await sb.from("session_handoffs").insert({ for_date: today, body, loops, account: me.key }).select("id").single();
  if (error) { console.error("not saved:", error.message); process.exit(1); }
  console.log(`saved ${me.first}'s handoff #${data.id} for ${today}`);
} else {
  console.error("usage: handoff.mjs latest | today | save <file.md> [loops.json]");
  process.exit(1);
}
