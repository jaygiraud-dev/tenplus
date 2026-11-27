#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import * as H from "../src/lib/osHealth.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};
const src = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

const e = (fp, at, o = {}) => ({ fingerprint: fp, message: "TypeError: x is undefined", stack: "at f (https://tenplus-gtm.netlify.app/assets/index.js:1:2)", created_at: at, ...o });
const groups = H.groupErrors([e("a", "2026-10-12"), e("b", "2026-10-13"), e("a", "2026-10-14", { user_handle: "hendra" }), e("a", "2026-10-11", { user_handle: "dylan" }), { message: "no fp" }]);
eq("errors: grouped by fingerprint, loudest first", groups.map((g) => [g.fingerprint, g.count]), [["a", 3], ["b", 1]]);
eq("errors: first / last seen and who", [groups[0].first, groups[0].last, groups[0].users.sort()], ["2026-10-11", "2026-10-14", ["dylan", "hendra"]]);
eq("errors: an app stack is actionable", groups[0].kind, "actionable");
eq("errors: a browser extension is noise", H.classifyError({ message: "x", stack: "at chrome-extension://abc/content.js" }).kind, "noise");
eq("errors: Failed to fetch with no app frame is a network blip", H.classifyError({ message: "TypeError: Failed to fetch", stack: "" }), { kind: "noise", why: "network blip" });
eq("errors: Failed to fetch from our code is still ours", H.classifyError({ message: "TypeError: Failed to fetch", stack: "at load (https://x/assets/index-abc.js:1:1)" }).kind, "actionable");
eq("errors: a missing chunk after a deploy is watched, not fixed", H.classifyError({ message: "TypeError: Failed to fetch dynamically imported module: https://x/assets/Raise-abc.js" }).kind, "watch");

const pkg = JSON.parse(src("package.json"));
const suites = H.suitesFrom(pkg.scripts);
eq("code: build and lint are run", suites.build, ["build", "lint:undef"]);
eq("code: every test:* suite is run, this one included", [suites.tests.length === Object.keys(pkg.scripts).filter((k) => k.startsWith("test:")).length, suites.tests.includes("test:os-health")], [true, true]);
eq("code: browser checks are the in-memory ones, never the live deck", suites.browser.every((n) => !/deck/.test(n)), true);
eq("code: a failure shows its FAIL lines", H.failureLines("ok  one\nFAIL two\n  got: 1\nok  three"), ["FAIL two"]);
eq("code: with no FAIL line, the tail", H.failureLines("a\nb\nc", 2), ["b", "c"]);

const raising = { code: 1, stdout: "", stderr: "SQL error: RAISE GUARDS (rolled back, nothing kept):\nok   1. one\nok   2. two\nhint:    x" };
eq("guards: every line ok → pass", H.guardResult("raise", raising), { name: "raise", ok: true, steps: 2, failed: [] });
eq("guards: a line that isn't ok → fail, named", H.guardResult("raise", { ...raising, stderr: raising.stderr.replace("ok   2. two", "FAIL 2. two — accepted") }).failed, ["FAIL 2. two — accepted"]);
const rows = JSON.stringify([{ step: "1", outcome: "accepted (correct)" }, { step: "3", outcome: "rejected: …" }]);
eq("guards: row-style guard passes", H.guardResult("po", { code: 0, stdout: rows }).ok, true);
eq("guards: ACCEPTED — GUARD FAILED fails", H.guardResult("po", { code: 0, stdout: JSON.stringify([{ step: "4", outcome: "ACCEPTED — GUARD FAILED" }]) }).ok, false);
eq("guards: a guard that printed nothing checkable fails", H.guardResult("x", { code: 0, stdout: '{ "ok": true }' }).ok, false);
eq("guards: the po guard names the query that runs it", H.guardReportQuery(src("scripts/test-po-guards.sql")), "select step, outcome from public._po_guard_test()");
eq("guards: a raising guard needs no extra query", H.guardReportQuery(src("scripts/test-raise-guards.sql")), null);

eq("data: every SQL check is SELECT-only", H.DATA_CHECKS.filter((c) => !H.isReadOnlySql(c.sql)).map((c) => c.id), []);
eq("data: read-only check refuses a write", [H.isReadOnlySql("update receipts set x=1"), H.isReadOnlySql("with x as (delete from a returning *) select 1"), H.isReadOnlySql("select 'update' from a")], [false, false, true]);
eq("data: check ids are unique", new Set([...H.DATA_CHECKS, ...H.DOC_CHECKS].map((c) => c.id)).size, H.DATA_CHECKS.length + H.DOC_CHECKS.length);
eq("data: the bank CSV ages out at 35 days (CLAUDE.md)", /interval '35 days'/.test(H.DATA_CHECKS.find((c) => c.id === "bank_csv_age").sql), true);
const dk = src("src/components/receipts/invoices.jsx");
const dupSql = H.DATA_CHECKS.find((c) => c.id === "duplicate_documents").sql;
eq("data: duplicate rule still matches documentKey (slug of 24, number without #, date)", [/replace\(\/\[\^a-z0-9\]\/g, ""\)\.slice\(0, 24\)/.test(dk), /replace\(\/\^#\+\/, ""\)/.test(dk), /,24\)/.test(dupSql), /'\^#\+'/.test(dupSql)], [true, true, true, true]);

const retired = H.retiredVendorIds([{ id: "ginger_folk", name: "The Ginger Folk", sourcing: "ruled_out" }, { id: "westway", name: "WestWay", inactive: true }, { id: "quartz", name: "Quartz" }]);
eq("data: retired = inactive or ruled out (mail-crm's vendorBooks)", [...retired.keys()], ["ginger_folk", "westway"]);
const T = (o) => ({ id: "t1", kind: "pay", text: "Pay inv 1", done_at: null, dismissed_at: null, ...o });
const f = H.docFindings({
  threads: [
    { account: "hendra", thread_id: "a", subject: "PO", vendor_id: "ginger_folk", status: "open", tasks: [T({ gantt_id: "g-gone" })] },
    { account: "hendra", thread_id: "b", subject: "Q", vendor_id: "quartz", status: "open", tasks: [T({ gantt_id: "g1", invoice_id: "r-gone" }), T({ id: "t2", gantt_id: "g-gone", done_at: "x" })] },
    { account: "hendra", thread_id: "c", subject: "W", vendor_id: "westway", status: "done", closed_reason: "WestWay is retired", tasks: [T({})] },
  ],
  ganttIds: new Set(["g1"]), receiptIds: new Set(["r1"]), retired,
  openPos: [{ po_number: "PO-1", vendor_id: "westway", status: "sent" }, { po_number: "PO-2", vendor_id: "westway", status: "cancelled" }],
});
eq("data: an open tag on a deleted Gantt task (a done one is ignored)", f.mail_task_gantt_gone.map((x) => x.thread_id), ["a"]);
eq("data: a pay tag on a deleted invoice", f.mail_task_invoice_gone.map((x) => x.thread_id), ["b"]);
eq("data: an open conversation with a retired vendor", f.retired_vendor_open_thread.map((x) => [x.thread_id, x.vendor]), [["a", "The Ginger Folk"]]);
eq("data: a closed conversation still holding open tags", f.closed_thread_open_tasks.map((x) => [x.thread_id, x.open]), [["c", 1]]);
eq("data: an open PO with a retired vendor (cancelled ones aren't)", f.retired_vendor_open_po.map((x) => x.po_number), ["PO-1"]);
eq("data: every doc finding has a check row", Object.keys(f).sort(), H.DOC_CHECKS.map((c) => c.id).sort());

eq("fix: the allowlist is these two, both on mail_threads", H.DATA_FIXES.map((x) => [x.id, x.table]), [["close_retired_vendor_threads", "mail_threads"], ["dismiss_tasks_on_closed_threads", "mail_threads"]]);
eq("fix: every fix a check names is on the allowlist", H.DOC_CHECKS.filter((c) => c.fix).every((c) => H.DATA_FIXES.some((x) => x.id === c.fix && x.check === c.id)), true);
const NOW = "2026-10-19T13:00:00.000Z";
const open = { account: "hendra", thread_id: "a", vendor_id: "ginger_folk", status: "open", whose_turn: "them", closed_reason: null, needs_summary: true, tasks: [T({}), T({ id: "t2", done_at: "2026-10-01" })], updated_at: "u" };
const p1 = H.fixPatch("close_retired_vendor_threads", open, { now: NOW, retired });
eq("fix: closes it the way Retire does (shutPatch)", [p1.status, p1.whose_turn, p1.closed_reason, p1.needs_summary], ["done", "none", "The Ginger Folk is retired", false]);
eq("fix: its open tag dismissed with why; a done one untouched", [p1.tasks[0].dismissed_at, p1.tasks[0].done_by, p1.tasks[0].done_via, p1.tasks[1]], [NOW, "The Ginger Folk is retired", "relationship", open.tasks[1]]);
eq("fix: writes only the snapshot's columns", Object.keys(p1).every((k) => H.FIX_COLUMNS.includes(k)), true);
eq("fix: an active vendor's conversation is left alone", H.fixPatch("close_retired_vendor_threads", { ...open, vendor_id: "quartz" }, { now: NOW, retired }), null);
eq("fix: an already-closed conversation is left alone", H.fixPatch("close_retired_vendor_threads", { ...open, status: "done" }, { now: NOW, retired }), null);
const closed = { ...open, vendor_id: "x", status: "done", closed_reason: "Blake passed" };
eq("fix: closed conversation's open tags dismissed with its reason", H.fixPatch("dismiss_tasks_on_closed_threads", closed, { now: NOW }).tasks[0].done_by, "Blake passed");
eq("fix: nothing open, nothing to do", H.fixPatch("dismiss_tasks_on_closed_threads", { ...closed, tasks: [open.tasks[1]] }, { now: NOW }), null);
eq("fix: an unknown fix does nothing", H.fixPatch("delete_everything", open, { now: NOW, retired }), null);
eq("fix: the snapshot holds the before-state of exactly those columns", H.snapshotOf(open), { status: "open", whose_turn: "them", closed_reason: null, needs_summary: true, tasks: open.tasks, updated_at: "u" });

const checker = src("scripts/os-health.mjs");
const fixer = src("scripts/os-health-fix.mjs");
eq("scripts: os-health.mjs never writes through the client", /\.(insert|update|upsert|delete)\(/.test(checker), false);
const writes = [...fixer.matchAll(/from\("([a-z_]+)"\)\.(insert|update|upsert|delete)\(/g)].map((m) => m[1]);
eq("scripts: os-health-fix.mjs writes only mail_threads and self_heal_log", [...new Set(writes)].sort(), ["mail_threads", "self_heal_log"]);
eq("scripts: fixes don't run without --apply", /const APPLY = process\.argv\.includes\("--apply"\)/.test(fixer) && /if \(!APPLY\) \{ console\.log\(`would:/.test(fixer), true);
eq("scripts: no send, no merge, no deploy in either", [checker, fixer].some((s) => new RegExp(["messages", "drafts"].map((w) => `${w}\\.send`).concat(["merge_pull_request", "netlify deploy", "git push"]).join("|")).test(s)), false);

const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role, iss: "supabase" })).toString("base64url")}.c2lnbmF0dXJlc2lnbmF0dXJl`;
eq("secrets: a service-role JWT is flagged, the public anon key isn't", H.findSecrets([{ path: "a.js", text: `const k = "${jwt("anon")}";\nconst s = "${jwt("service_role")}";` }]), [{ path: "a.js", line: 2, id: "service-role-jwt" }]);
eq("secrets: API keys and private keys are flagged, never printed", H.findSecrets([{ path: "b", text: ["sk", "ant-api03-abcdefghijklmnopqrstuvwxyz"].join("-") + "\n" + ["-----BEGIN", "PRIVATE KEY-----"].join(" ") }]).map((x) => x.id), ["anthropic-key", "private-key"]);
eq("secrets: env names aren't secrets", H.findSecrets([{ path: "c", text: "process.env.ANTHROPIC_API_KEY; process.env.SLACK_WEBHOOK_URL" }]), []);
eq("rls: off and open-to-anon tables", H.rlsFindings([{ tbl: "a", rls: false }, { tbl: "b", rls: true, open_pols: "anon read [SELECT]" }, { tbl: "c", rls: true, open_pols: null }]), { rlsOff: ["a"], openToAnon: ["b"] });
eq("audit: high and critical only, critical first", H.auditFindings({ vulnerabilities: { x: { severity: "moderate" }, y: { severity: "high", fixAvailable: true }, z: { severity: "critical", fixAvailable: { name: "vite", version: "6.0.0", isSemVerMajor: true }, isDirect: true } } }),
  [{ name: "z", severity: "critical", fix: "upgrade vite@6.0.0 (major)", direct: true }, { name: "y", severity: "high", fix: "npm audit fix", direct: false }]);

const file = (path, text) => ({ path, text });
eq("rules: a retired code name in code is a hit", H.scanRules([file("src/x.jsx", 'const n = "Retired Name B";')]).map((h) => h.rule), ["code-names"]);
eq("rules: migrations and docs are history, not scanned", H.scanRules([file("supabase/migrations/1.sql", "Retired Name A"), file("docs/a.md", "Full Good"), file("CLAUDE.md", "Retired Name B")]), []);
eq("rules: a comment quoting a rule isn't a hit", H.scanRules([file("netlify/functions/a.js", '  // never "TenPlus Beverage Co."'), file("src/a.py", "# Full Good is gone")]), []);
eq("rules: TenPlus Beverage Co. in a document is a hit", H.scanRules([file("netlify/functions/drive.js", '<div>c/o TenPlus Beverage Co.</div>')]).map((h) => [h.rule, h.line]), [["tenplus-beverage-co", 1]]);
eq("rules: bare fetch to a function from the browser is a hit; public ones aren't", H.scanRules([file("src/a.js", 'fetch("/.netlify/functions/mail")'), file("src/b.js", 'fetch("/.netlify/functions/log-error")'), file("src/c.js", 'authFetch("/.netlify/functions/mail")'), file("src/d.js", 'fetch("/.netlify/functions/reconcile", {')]).map((h) => h.path), ["src/a.js"]);
eq("rules: a 6-pack in DEFAULT_LINEUPS is a hit", H.scanRules([file("src/lib/pricing.js", 'export const DEFAULT_LINEUPS = { hydration: ["4-pack", "6-pack"] };')]).map((h) => h.rule), ["six-pack-lineup"]);
eq("rules: the live lineup has no 6-pack", H.scanRules([file("src/lib/pricing.js", src("src/lib/pricing.js"))]), []);
eq("rules: this file and its test aren't scanned", H.scanRules([file("src/lib/osHealth.js", "Retired Name B")]), []);

const rep = H.buildReport({ date: "2026-10-19", fixed: ["npm audit: 7 high fixed — PR #1"], needsYou: ["18 tables open to the anon key"], watching: [], clear: ["build", "62 test suites"] });
eq("report: title", rep.title, "Weekly OS health — 2026-10-19");
eq("report: the four sections in order, empty ones say nothing", rep.slack.split("\n").filter((l) => /^\*\*/.test(l)).map((l) => l.replace(/\*/g, "").split(" — ")[0]), ["Weekly OS health", "Fixed", "Needs you", "Watching", "All clear"]);
eq("report: Watching with nothing reads nothing", /\*\*Watching\*\*\n- nothing/.test(rep.slack), true);
eq("report: All clear is one line", rep.slack.split("\n").pop(), "**All clear** — build · 62 test suites");
eq("report: the issue uses headings and carries its marker", [/^## Fixed$/m.test(rep.issue), rep.issue.includes("<!-- self-heal:weekly-report-2026-10-19 -->")], [true, true]);
eq("dedupe: markers and branches share one slug", [H.markerFor("RLS: open to anon"), H.branchFor("RLS: open to anon")], ["<!-- self-heal:rls-open-to-anon -->", "self-heal/rls-open-to-anon"]);
eq("dedupe: open topics are read from bodies", [...H.openTopics([{ body: `x ${H.markerFor("npm audit")} y` }, { body: "no marker" }, null])], ["npm-audit"]);

eq("routine: the runbook exists", existsSync(new URL("../docs/routines/weekly-self-heal.md", import.meta.url)), true);
const book = existsSync(new URL("../docs/routines/weekly-self-heal.md", import.meta.url)) ? src("docs/routines/weekly-self-heal.md") : "";
eq("routine: it never merges, pushes to main, deploys or sends email", ["Never merge", "never push to `main`", "never deploy", "never send email"].map((w) => book.toLowerCase().includes(w.toLowerCase())), [true, true, true, true]);
eq("routine: the old 6-hourly healer is gone (one healer)", existsSync(new URL("../.github/workflows/self-heal.yml", import.meta.url)), false);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
