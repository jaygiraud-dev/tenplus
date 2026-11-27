#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import * as H from "../src/lib/osHealth.js";

if (process.argv.includes("--report")) {
  const p = process.argv[process.argv.indexOf("--report") + 1];
  const r = H.buildReport(JSON.parse(readFileSync(p, "utf8")));
  writeFileSync(p.replace(/\.json$/, "") + ".issue.md", r.issue);
  console.log(`TITLE: ${r.title}\n\n${r.slack}`);
  process.exit(0);
}

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i === -1 ? null : process.argv[i + 1]; };
const OUT = arg("--out") || ROOT;
const ONLY = (arg("--only") || "errors,code,guards,data,security,rules").split(",");
const SKIP_BROWSER = process.argv.includes("--skip-browser");
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const sb = SUPABASE_URL && SUPABASE_SERVICE_KEY ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } }) : null;

const run = (cmd, args, { timeout = 300_000, env } = {}) => {
  const t = Date.now();
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", timeout, maxBuffer: 64 << 20, env: { ...process.env, ...env } });
  return { code: r.status ?? (r.signal ? 124 : 1), stdout: r.stdout || "", stderr: r.stderr || "", ms: Date.now() - t, timedOut: r.signal === "SIGTERM" };
};
const sql = async (query) => {
  const { data, error } = await sb.rpc("exec_sql", { query });
  if (error) throw new Error(error.message);
  return data;
};
const report = { at: new Date().toISOString(), sections: {} };
const log = (...a) => console.log(...a);

if (ONLY.includes("errors")) {
  if (!sb) report.sections.errors = { skipped: "no Supabase env" };
  else {
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const { data, error } = await sb.from("client_errors").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(2000);
    if (error) report.sections.errors = { error: error.message };
    else {
      const groups = H.groupErrors(data);
      report.sections.errors = { total: data.length, groups: groups.map((g) => ({ ...g, stack: g.stack.split("\n").slice(0, 10).join("\n") })) };
    }
  }
  const e = report.sections.errors;
  log(`ERRORS  ${e.skipped || e.error || `${e.total} in 7 days, ${e.groups.length} fingerprints, ${e.groups.filter((g) => g.kind === "actionable").length} actionable`}`);
}

if (ONLY.includes("code")) {
  const pkg = JSON.parse(readFileSync(ROOT + "package.json", "utf8"));
  const s = H.suitesFrom(pkg.scripts);
  const names = [...s.build, ...s.tests, ...(SKIP_BROWSER ? [] : s.browser)];
  const results = [];
  for (const name of names) {
    const r = run("npm", ["run", "-s", name], { timeout: name.startsWith("check:") ? 240_000 : 180_000 });
    const ok = r.code === 0;
    results.push({ name, ok, ms: r.ms, timedOut: r.timedOut, tail: ok ? [] : H.failureLines(r.stdout + "\n" + r.stderr) });
    log(`${ok ? "ok  " : "FAIL"}    ${name} (${Math.round(r.ms / 1000)}s)`);
  }
  report.sections.code = { results, skippedBrowser: SKIP_BROWSER };
}

if (ONLY.includes("guards")) {
  if (!sb) report.sections.guards = { skipped: "no Supabase env" };
  else {
    const files = readdirSync(ROOT + "scripts").filter((f) => /^test-.*-guards\.sql$/.test(f)).sort();
    const results = [];
    for (const f of files) {
      const text = readFileSync(ROOT + "scripts/" + f, "utf8");
      let r = run("node", ["scripts/run-sql.mjs", "--file", "scripts/" + f]);
      const q = H.guardReportQuery(text);
      if (q && !/rolled back/.test(r.stderr)) r = run("node", ["scripts/run-sql.mjs", q]);
      const g = H.guardResult(f, r);
      results.push(g);
      log(`${g.ok ? "ok  " : "FAIL"}    guards ${f} (${g.steps} steps)`);
    }
    report.sections.guards = { results };
  }
}

if (ONLY.includes("data")) {
  if (!sb) report.sections.data = { skipped: "no Supabase env" };
  else {
    const results = [];
    for (const c of H.DATA_CHECKS) {
      try { const rows = await sql(c.sql); results.push({ id: c.id, level: c.level, title: c.title, count: rows.length, rows: rows.slice(0, 15) }); }
      catch (e) { results.push({ id: c.id, level: "watch", title: c.title, error: e.message }); }
    }
    try {
      const docs = await sql(`select id, tasks from tenplus where id in (2, 3)`);
      const gantt = JSON.parse(docs.find((d) => d.id === 2)?.tasks || "{}");
      const ganttIds = new Set((gantt.tasks || []).map((t) => t && t.id).filter(Boolean));
      const retired = H.retiredVendorIds(JSON.parse(docs.find((d) => d.id === 3)?.tasks || "{}").suppliers || []);
      const threads = await sql(`select account, thread_id, subject, vendor_id, status, closed_reason, tasks from mail_threads where tasks is not null and jsonb_array_length(tasks) > 0 or status = 'open'`);
      const receiptIds = new Set((await sql(`select id from receipts`)).map((r) => r.id));
      const openPos = await sql(`select po_number, vendor_id, status from purchase_orders where status in ('draft','sent','confirmed')`);
      const f = H.docFindings({ threads, ganttIds, receiptIds, retired, openPos });
      for (const c of H.DOC_CHECKS) results.push({ id: c.id, level: c.level, fix: c.fix || null, title: c.title, count: f[c.id].length, rows: f[c.id].slice(0, 15) });
    } catch (e) { results.push({ id: "docs", level: "watch", title: "Gantt / Vendors doc checks", error: e.message }); }
    report.sections.data = { results };
    for (const r of results) log(`${r.error ? "ERR " : r.count ? "FIND" : "ok  "}    data ${r.id}${r.count ? ` (${r.count})` : ""}${r.error ? ` — ${r.error}` : ""}`);
  }
}

if (ONLY.includes("security")) {
  const sec = {};
  const fa = run("npm", ["run", "-s", "test:function-auth"]);
  sec.functionAuth = { ok: fa.code === 0, tail: fa.code ? H.failureLines(fa.stdout + fa.stderr) : [] };
  const au = run("npm", ["audit", "--json", "--audit-level=high"], { timeout: 120_000 });
  try { sec.audit = H.auditFindings(JSON.parse(au.stdout)); } catch { sec.audit = null; sec.auditError = (au.stderr || "npm audit gave no JSON").split("\n")[0]; }
  const tracked = run("git", ["ls-files"]).stdout.split("\n").filter((p) => p && !/package-lock\.json$|\.(png|jpe?g|gif|webp|pdf|ico|woff2?|ttf|zip|xlsx)$/i.test(p));
  const files = tracked.flatMap((p) => { try { const st = statSync(ROOT + p); return st.size > 1_500_000 ? [] : [{ path: p, text: readFileSync(ROOT + p, "utf8") }]; } catch { return []; } });
  sec.secrets = H.findSecrets(files);
  if (sb) {
    try {
      sec.rls = H.rlsFindings(await sql(`select c.relname::text tbl, c.relrowsecurity rls,
        (select string_agg(p.policyname::text || ' [' || p.cmd || ']', ', ') from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
          and (p.qual = 'true' or p.with_check = 'true') and ('anon' = any(p.roles) or 'public' = any(p.roles))) open_pols
        from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`));
    } catch (e) { sec.rls = { error: e.message }; }
  } else sec.rls = { skipped: "no Supabase env" };
  report.sections.security = sec;
  report._files = files.length;
  log(`${sec.functionAuth.ok ? "ok  " : "FAIL"}    security function-auth`);
  log(`${sec.audit?.length ? "FIND" : sec.audit ? "ok  " : "ERR "}    security npm audit (high/critical: ${sec.audit ? sec.audit.length : sec.auditError})`);
  log(`${sec.secrets.length ? "FIND" : "ok  "}    security secrets in ${files.length} tracked files (${sec.secrets.length})`);
  log(`${sec.rls.rlsOff?.length || sec.rls.openToAnon?.length ? "FIND" : "ok  "}    security RLS (off: ${sec.rls.rlsOff?.length ?? "?"}, open to anon: ${sec.rls.openToAnon?.length ?? "?"})`);
  if (ONLY.includes("rules")) {
    report.sections.rules = { hits: H.scanRules(files), rules: H.STANDING_RULES.map((r) => r.id) };
    log(`${report.sections.rules.hits.length ? "FIND" : "ok  "}    rules (${report.sections.rules.hits.length} hits over ${H.STANDING_RULES.length} rules)`);
  }
}

delete report._files;
mkdirSync(OUT, { recursive: true });
writeFileSync(OUT.replace(/\/?$/, "/") + "os-health.json", JSON.stringify(report, null, 2));
log(`\nwrote ${OUT.replace(/\/?$/, "/")}os-health.json`);
