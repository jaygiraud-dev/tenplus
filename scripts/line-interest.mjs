#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { person } from "./person.mjs";
import { INTEREST_LINES, LINE, LEVEL, normLine, normLevel, interestRow, stateFlag, rollup, lineText, splitText, typeLabel } from "../src/lib/lineInterest.js";
import { loadInterest, saveInterest } from "../src/lib/lineInterestData.js";

const argv = process.argv.slice(2);
const cmd = argv[0];
const VALUED = new Set(["cases", "note", "via"]);
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); flags[k] = VALUED.has(k) ? (argv[++i] ?? "") : true; }
  else pos.push(a);
}
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) { console.error("SUPABASE_URL / SUPABASE_SERVICE_KEY missing"); process.exit(1); }
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const data = await loadInterest(sb);
if (data.missing) { console.error("account_line_interest doesn't exist yet — run supabase/migrations/20261125130000_line_interest.sql"); process.exit(1); }
const acctById = new Map(data.accounts.map((a) => [a.id, a]));

function findAccount(name) {
  const q = String(name || "").trim().toLowerCase();
  const exact = data.accounts.filter((a) => (a.name || "").trim().toLowerCase() === q);
  if (exact.length === 1) return exact[0];
  const near = exact.length ? exact : data.accounts.filter((a) => (a.name || "").toLowerCase().includes(q));
  if (near.length === 1) return near[0];
  console.error(near.length ? `"${name}" matches ${near.length} accounts — say which:` : `No account named "${name}" on Retail › Accounts. Add it there first.`);
  for (const a of near.slice(0, 10)) console.error(`  ${a.name} — ${[a.city, a.state].filter(Boolean).join(", ")} (${typeLabel(a.account_type)})`);
  process.exit(1);
}

if (cmd === "set") {
  if (pos.length < 3) { console.error('set "<account name>" <line> <level> [--cases N] [--note "…"] [--via "…"] [--apply]'); process.exit(1); }
  const levelArg = pos[pos.length - 1], lineArg = pos[pos.length - 2];
  const a = findAccount(pos.slice(0, -2).join(" "));
  const line = normLine(lineArg);
  const level = normLevel(levelArg);
  const existing = data.rows.find((r) => r.account_id === a.id && r.line === line) || null;
  const input = {
    account_id: a.id, line: lineArg, level: level === null ? null : levelArg,
    cases: "cases" in flags ? flags.cases : existing?.cases ?? null,
    note: "note" in flags ? flags.note : existing?.note ?? null,
    via: "via" in flags ? flags.via : existing?.via ?? null,
  };
  let row;
  try { row = interestRow(input); } catch (e) { console.error(e.message); process.exit(1); }
  const f = row.level && row.level !== "not_interested" ? stateFlag(row.line, a, data.rules) : { flag: null };
  const what = `${a.name} (${[a.city, a.state].filter(Boolean).join(", ") || "no place"}) · ${LINE[row.line].label}: ${row.level ? LEVEL[row.level].label : "cleared"}`
    + `${row.cases != null ? ` · ${row.cases} cases` : ""}${row.note ? ` · "${row.note}"` : ""}${row.via ? ` · via ${row.via}` : ""}`;
  console.log(`${existing ? "Was" : "New"}: ${existing ? `${existing.level ? LEVEL[existing.level].label : "cleared"}${existing.cases != null ? `, ${existing.cases} cases` : ""}` : "nothing recorded"}`);
  console.log(`${flags.apply ? "Writing" : "Would write"}: ${what}`);
  if (f.flag === "blocked") console.log(`  ! ${f.label} — recorded, never counted as sellable`);
  else if (f.flag === "check") console.log(`  ! ${f.label}`);
  if (!flags.apply) { console.log("Dry run — add --apply to write it."); process.exit(0); }
  const saved = await saveInterest(sb, input, { by: person().key, existing });
  console.log(saved ? "Saved." : "Nothing left in it — removed.");
} else if (cmd === "show" || !cmd) {
  const only = pos[0] ? normLine(pos[0]) : null;
  if (pos[0] && !only) { console.error(`Unknown line "${pos[0]}"`); process.exit(1); }
  const lines = only ? [only] : INTEREST_LINES.map((l) => l.key).filter((k) => k === "inspire" || k === "upbeat" || data.rows.some((r) => r.line === k));
  const R = rollup(data.rows, data.accounts, { rules: data.rules, lines });
  console.log("Retailer interest from the sample cans — not a decision.");
  for (const k of lines) {
    const L = R[k];
    console.log(lineText(L));
    if (L.accounts) { console.log(`  by state: ${splitText(L.byState).join(" · ")}`); console.log(`  by type:  ${splitText(L.byType, typeLabel).join(" · ")}`); }
    for (const r of data.rows.filter((x) => x.line === k && x.level).sort((x, y) => (acctById.get(x.account_id)?.name || "").localeCompare(acctById.get(y.account_id)?.name || ""))) {
      const a = acctById.get(r.account_id) || { name: "(account gone)" };
      const f = r.level !== "not_interested" ? stateFlag(k, a, data.rules) : { flag: null };
      console.log(`    · ${a.name}${a.state ? ` (${a.state})` : ""}: ${LEVEL[r.level].label}${r.cases != null ? `, ${r.cases} cases` : ""}${r.note ? ` — ${r.note}` : ""}${r.via ? ` [${r.via}]` : ""}${f.flag ? `  ! ${f.label}${f.flag === "blocked" ? ", not counted" : ""}` : ""}`);
    }
  }
} else {
  console.error("Commands: set, show");
  process.exit(1);
}
