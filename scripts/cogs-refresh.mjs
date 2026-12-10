#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { refreshProdCogs } from "../src/lib/prodCogs.js";

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY not set"); process.exit(1); }
const apply = process.argv.includes("--apply");
const r = await refreshProdCogs(createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY), { by: "chat", apply });
const f = (v) => (v == null ? "—" : "$" + Number(v).toFixed(4));
console.log(`COGS/can stored ${f(r.before)} · from the live records ${f(r.after)}${r.byLine ? "  (" + Object.entries(r.byLine).map(([l, v]) => `${l} ${f(v)}`).join(", ") + ")" : ""}`);
console.log(!r.changed ? "No change." : apply ? "Saved." : "Dry run — add --apply to save it.");
