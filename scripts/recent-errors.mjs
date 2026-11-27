#!/usr/bin/env node

import { createClient } from "@supabase/supabase-js";
import { groupErrors } from "../src/lib/osHealth.js";

const hours = parseInt((process.argv.find(a => a.startsWith("--hours=")) || "--hours=24").split("=")[1]);
const SUPABASE_URL        = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
const { data, error } = await sb
  .from("client_errors")
  .select("*")
  .gte("created_at", since)
  .order("created_at", { ascending: false })
  .limit(500);

if (error) { console.error("DB error:", error.message); process.exit(1); }
if (!data?.length) { console.log("NO_ERRORS"); process.exit(0); }

const sorted = groupErrors(data);

console.log(`=== Client errors (last ${hours}h): ${data.length} total, ${sorted.length} unique fingerprints ===\n`);
for (const g of sorted) {
  console.log(`FINGERPRINT: ${g.fingerprint}`);
  console.log(`COUNT:       ${g.count}`);
  console.log(`MESSAGE:     ${g.message}`);
  console.log(`USERS:       ${g.users.join(", ") || "unknown"}`);
  console.log(`KIND:        ${g.kind}${g.why ? ` (${g.why})` : ""}`);
  console.log(`FIRST:       ${g.first}`);
  console.log(`LAST:        ${g.last}`);
  if (g.stack) console.log(`STACK:\n${g.stack.split("\n").slice(0, 8).map(l => "  " + l).join("\n")}`);
  console.log("---");
}
