#!/usr/bin/env node
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.SUPABASE_URL ||= "http://127.0.0.1:1";
const { hideSecrets, SECRET_KEY_PATTERNS } = require("../netlify/functions/_lib/copilot-core.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const builder = () => { const calls = []; const b = { calls, not: (...a) => { calls.push(a); return b; } }; return b; };

const s = hideSecrets(builder(), "settings");
eq("settings: every secret pattern is excluded by key", s.calls, SECRET_KEY_PATTERNS.map((p) => ["key", "ilike", p]));
eq("the patterns cover the Gmail refresh token keys", ["gmail_refresh_token_hendra", "gmail_refresh_token_dylan"].every((k) => SECRET_KEY_PATTERNS.some((p) => new RegExp(p.replace(/%/g, ".*"), "i").test(k))), true);
eq("the patterns keep the mailbox and scan keys readable", ["gmail_email_hendra", "gmail_connected_at_hendra", "gmail_scopes_hendra", "last_inbox_scan_at", "fx_rate_CAD_USD_2026-09-29"].some((k) => SECRET_KEY_PATTERNS.some((p) => new RegExp("^" + p.replace(/%/g, ".*") + "$", "i").test(k))), false);
eq("other tables are left alone", hideSecrets(builder(), "receipts").calls, []);

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
