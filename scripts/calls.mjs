#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { person } from "./person.mjs";
import * as C from "../src/lib/calls.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["at", "title", "with", "link", "summary", "propose", "skip", "days"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const die = (m) => { console.error(m); process.exit(1); };
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) die("SUPABASE_URL / SUPABASE_SERVICE_KEY missing");
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const me = person().key;
const q = async (p) => { const { data, error } = await p; if (error) die(error.message); return data || []; };
const TZ = "America/Vancouver";
const when = (iso) => new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const since = (days) => new Date(Date.now() - days * 86400000).toISOString();
const one = async (id) => {
  const rows = await q(sb.from("call_log").select("*").eq("account", me).eq("meeting_id", id).limit(1));
  return rows[0] || die(`No logged call ${id} for ${me}. Try: calls.mjs recent`);
};

if (cmd === "window") {
  const rows = await q(sb.from("call_log").select("meeting_id,meeting_at").eq("account", me).gte("meeting_at", since(C.WINDOW_DAYS + 1)));
  const w = C.scanWindow(rows);
  console.log(`since ${w.since}`);
  console.log(`skip ${w.skip.length ? w.skip.join(",") : "none"}`);
} else if (cmd === "log") {
  const id = pos[0];
  if (!id || !flags.at) die('usage: calls.mjs log <meeting_id> --at <ISO> --title "…" [--with …] [--summary …] [--propose "a | b"] [--skip "<why>"]');
  if (!Number.isFinite(Date.parse(flags.at))) die(`--at "${flags.at}" isn't a date`);
  const prev = (await q(sb.from("call_log").select("proposals").eq("account", me).eq("meeting_id", id).limit(1)))[0];
  let proposals = flags.skip ? [] : C.toProposals(flags.propose);
  const done = new Map((prev?.proposals || []).filter((p) => p.state !== "open").map((p) => [p.text, p.state]));
  proposals = proposals.map((p) => (done.has(p.text) ? { ...p, state: done.get(p.text) } : p));
  const row = {
    account: me, meeting_id: id, meeting_at: new Date(flags.at).toISOString(),
    title: flags.title || null, with_who: flags.with || null, link: flags.link || null,
    summary: flags.skip ? null : (flags.summary || null), skipped: flags.skip || null,
    proposals, updated_at: new Date().toISOString(),
  };
  await q(sb.from("call_log").upsert(row, { onConflict: "account,meeting_id" }));
  console.log(flags.skip
    ? `Logged ${when(row.meeting_at)} "${row.title || id}" — skipped (${flags.skip})`
    : `Logged ${when(row.meeting_at)} "${row.title || id}" — ${proposals.length} proposal${proposals.length === 1 ? "" : "s"}${proposals.length ? `: ${proposals.map((p) => `${p.n}. ${p.text}`).join(" · ")}` : ""}`);
} else if (cmd === "recorded" || cmd === "decline") {
  const [id, which] = pos;
  if (!id || !which) die(`usage: calls.mjs ${cmd} <meeting_id> <n,n | all>`);
  const r = await one(id);
  const nums = C.pickNumbers(which, r.proposals);
  if (!nums.length) die(`No proposal "${which}" on "${r.title || id}" (has ${r.proposals.map((p) => p.n).join(", ") || "none"})`);
  const proposals = C.markProposals(r.proposals, nums, cmd === "recorded" ? "recorded" : "declined");
  await q(sb.from("call_log").update({ proposals, updated_at: new Date().toISOString() }).eq("id", r.id));
  console.log(`"${r.title || id}": ${nums.join(", ")} ${cmd === "recorded" ? "recorded" : "declined"}; ${C.openProposals({ proposals }).length} still open`);
} else if (cmd === "pending") {
  const rows = await q(sb.from("call_log").select("*").eq("account", me).gte("meeting_at", since(C.WINDOW_DAYS)));
  const lines = C.pendingLines(rows);
  if (!lines.length) console.log("No call proposals waiting.");
  for (const r of C.pendingCalls(rows)) {
    console.log(`${r.meeting_id} · ${when(r.meeting_at)} · ${r.title || "Untitled"}${r.with_who ? ` · with ${r.with_who}` : ""}`);
    for (const p of C.openProposals(r)) console.log(`   ${p.n}. ${p.text}`);
  }
} else if (cmd === "recent") {
  const days = Number(flags.days) || 7;
  const rows = await q(sb.from("call_log").select("*").eq("account", me).gte("meeting_at", since(days)).order("meeting_at", { ascending: false }));
  if (!rows.length) console.log(`No calls logged in the last ${days} days.`);
  for (const r of rows) {
    const open = C.openProposals(r).length;
    console.log(`${when(r.meeting_at)} · ${r.title || r.meeting_id}${r.with_who ? ` · with ${r.with_who}` : ""}${r.skipped ? ` — skipped (${r.skipped})` : ` — ${r.proposals.length} proposed, ${open} open`}`);
    if (r.summary) console.log(`   ${String(r.summary).replace(/\n+/g, "\n   ")}`);
  }
} else {
  die("usage: calls.mjs window | log | recorded | decline | pending | recent  (see the top of the file)");
}
