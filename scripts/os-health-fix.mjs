#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import * as H from "../src/lib/osHealth.js";

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const arg = (k) => { const i = process.argv.indexOf(k); return i === -1 ? null : process.argv[i + 1]; };
const APPLY = process.argv.includes("--apply");
const UNDO = arg("--undo");
const RUN = arg("--run") || new Date().toISOString().slice(0, 10);
const q = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };

if (UNDO) {
  const rows = await q(sb.from("self_heal_log").select("*").eq("run_id", UNDO).is("undone_at", null).order("id", { ascending: false }));
  let n = 0;
  for (const r of rows) {
    if (r.table_name !== "mail_threads") { console.log(`skip ${r.id}: table ${r.table_name} isn't one this script writes`); continue; }
    await q(sb.from("mail_threads").update(r.before).eq("account", r.row_key.account).eq("thread_id", r.row_key.thread_id));
    await q(sb.from("self_heal_log").update({ undone_at: new Date().toISOString() }).eq("id", r.id));
    n++;
  }
  console.log(`undone ${n} of run ${UNDO}`);
  process.exit(0);
}

const vendors = await q(sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle());
const retired = H.retiredVendorIds(JSON.parse(vendors?.tasks || "{}").suppliers || []);
const threads = await q(sb.from("mail_threads").select("account,thread_id,subject,vendor_id,status,whose_turn,closed_reason,needs_summary,tasks,updated_at"));

const now = new Date().toISOString();
const planned = [];
for (const fix of H.DATA_FIXES) {
  for (const row of threads) {
    const patch = H.fixPatch(fix.id, row, { now, retired });
    if (patch) planned.push({ fix, row, patch });
  }
}
if (!planned.length) { console.log("NOTHING_TO_FIX"); process.exit(0); }

let done = 0;
for (const { fix, row, patch } of planned) {
  const line = `${fix.id} · ${row.account} · ${row.subject || row.thread_id}`;
  if (!APPLY) { console.log(`would: ${line}`); continue; }
  await q(sb.from("self_heal_log").insert({ run_id: RUN, fix_id: fix.id, table_name: "mail_threads", row_key: { account: row.account, thread_id: row.thread_id }, before: H.snapshotOf(row), after: patch }));
  const changed = await q(sb.from("mail_threads").update(patch).eq("account", row.account).eq("thread_id", row.thread_id).eq("updated_at", row.updated_at).select("thread_id"));
  if (!changed.length) {
    await q(sb.from("self_heal_log").delete().eq("run_id", RUN).eq("fix_id", fix.id).eq("row_key->>thread_id", row.thread_id).is("undone_at", null));
    console.log(`skipped (changed meanwhile): ${line}`);
    continue;
  }
  done++;
  console.log(`fixed: ${line}`);
}
if (APPLY) console.log(`\n${done} fixed in run ${RUN} — undo: node --no-warnings scripts/os-health-fix.mjs --undo ${RUN}`);
