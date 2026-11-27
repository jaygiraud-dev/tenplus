#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL         = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set");
  process.exit(1);
}

const args = process.argv.slice(2);
let sql;
const fileIdx = args.findIndex(a => a === "--file" || a === "-f");
if (fileIdx !== -1) {
  const path = args[fileIdx + 1];
  if (!path) { console.error("--file needs a path"); process.exit(1); }
  sql = readFileSync(path, "utf8");
} else if (args.length && !args[0].startsWith("-")) {
  sql = args.join(" ");
} else {
  sql = readFileSync(0, "utf8");
}
sql = sql.trim();
if (!sql) { console.error("No SQL provided"); process.exit(1); }

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const { data, error } = await sb.rpc("exec_sql", { query: sql });

if (error) {
  console.error("SQL error:", error.message || JSON.stringify(error));
  if (error.hint)    console.error("hint:   ", error.hint);
  if (error.details) console.error("details:", error.details);
  process.exit(1);
}

console.log(JSON.stringify(data, null, 2));
