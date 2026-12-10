

const NOISE = [
  { why: "browser extension", re: /(chrome|moz|safari(-web)?)-extension:\/\// },
  { why: "cross-origin script", re: /^Script error\.?$/ },
  { why: "ResizeObserver loop", re: /ResizeObserver loop/ },
];
const DEPLOY_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk \d+ failed/;
const NETWORK = /^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/;
const APP_FRAME = /\/assets\/[^\s)]+\.js|\/src\/[^\s)]+\.(js|jsx)/;

export function classifyError(g) {
  const text = `${g.message || ""}\n${g.stack || ""}`;
  for (const n of NOISE) if (n.re.test(text)) return { kind: "noise", why: n.why };
  if (DEPLOY_CHUNK.test(text)) return { kind: "watch", why: "stale tab after a deploy" };
  if (NETWORK.test(String(g.message || "").trim()) && !APP_FRAME.test(g.stack || "")) return { kind: "noise", why: "network blip" };
  return { kind: "actionable", why: "" };
}

export function groupErrors(rows = []) {
  const by = new Map();
  for (const r of rows) {
    if (!r || !r.fingerprint) continue;
    let g = by.get(r.fingerprint);
    if (!g) {
      g = { fingerprint: r.fingerprint, count: 0, message: r.message, stack: r.stack || "", urls: new Set(), users: new Set(), first: r.created_at, last: r.created_at };
      by.set(r.fingerprint, g);
    }
    g.count++;
    if (r.url) g.urls.add(r.url);
    if (r.user_handle) g.users.add(r.user_handle);
    if (r.created_at < g.first) g.first = r.created_at;
    if (r.created_at > g.last) { g.last = r.created_at; g.message = r.message; g.stack = r.stack || g.stack; }
  }
  return [...by.values()]
    .map((g) => ({ ...g, urls: [...g.urls], users: [...g.users], ...classifyError(g) }))
    .sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
}


const BROWSER_CHECKS = new Set(["check:mail", "check:raise", "check:outreach", "check:pwa", "check:gantt-directions", "check:app-smoke"]);

export function suitesFrom(scripts = {}) {
  const names = Object.keys(scripts);
  return {
    build: names.filter((n) => n === "build" || n === "lint:undef"),
    tests: names.filter((n) => n.startsWith("test:")).sort(),
    browser: names.filter((n) => BROWSER_CHECKS.has(n)),
  };
}

export function failureLines(output = "", max = 6) {
  const lines = String(output).split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const fails = lines.filter((l) => /^\s*(FAIL|✗|not ok|Error|AssertionError)/.test(l));
  return (fails.length ? fails : lines.slice(-max)).slice(0, max);
}


export function guardResult(name, { stdout = "", stderr = "", code = 0 } = {}) {
  const text = `${stdout}\n${stderr}`;
  const rolled = /\(rolled back, nothing kept\):/.test(text);
  if (rolled) {
    const body = text.split(/\(rolled back, nothing kept\):/)[1] || "";
    const lines = body.split("\n").map((l) => l.trim()).filter((l) => l && !/^(hint|details):/.test(l));
    const failed = lines.filter((l) => !/^ok\b/.test(l));
    return { name, ok: lines.length > 0 && failed.length === 0, steps: lines.length, failed };
  }
  let rows = null;
  try { rows = JSON.parse(stdout); } catch { rows = null; }
  if (Array.isArray(rows) && rows.length && rows.every((r) => r && "outcome" in r)) {
    const failed = rows.filter((r) => /GUARD FAILED|ACCEPTED —/i.test(String(r.outcome))).map((r) => `${r.step}: ${r.outcome}`);
    return { name, ok: failed.length === 0, steps: rows.length, failed };
  }
  return { name, ok: false, steps: 0, failed: [code ? (stderr || stdout).trim().split("\n")[0] || "failed" : "no report — the guard printed nothing to check"] };
}

export function guardReportQuery(sqlText = "") {
  const m = String(sqlText).match(/run-sql\.mjs\s+"(select[^"]+_test\(\))"/i);
  return m ? m[1] : null;
}


export const DATA_CHECKS = [
  { id: "po_status", level: "needs", title: "POs in a status the app doesn't know",
    sql: `select po_number, vendor_id, status from purchase_orders where status is null or status not in ('draft','sent','confirmed','received','cancelled')` },
  { id: "po_no_lines", level: "needs", title: "Sent / confirmed / received POs with no lines",
    sql: `select po_number, vendor_id, status from purchase_orders p where status in ('sent','confirmed','received') and not exists (select 1 from po_line_items l where l.po_id = p.id)` },
  { id: "po_line_vendor", level: "needs", title: "PO lines from a different vendor than their PO",
    sql: `select p.po_number, p.vendor_id, l.vendor_id line_vendor, l.code from po_line_items l join purchase_orders p on p.id = l.po_id where l.vendor_id is not null and l.vendor_id <> p.vendor_id` },
  { id: "po_received_no_stock", level: "watch", title: "Received POs with nothing in the inventory ledger (received through a shipment instead?)",
    sql: `select p.po_number, p.vendor_id from purchase_orders p where p.status = 'received' and not exists (select 1 from inventory_ledger i where i.source_id::text = p.id::text) and not exists (select 1 from shipments s where s.po_id = p.id and s.status = 'received')` },
  { id: "ledger_stock_not_counted", level: "needs", title: "Stock in the inventory ledger the Planner's counts don't have (received outside receive_shipment?)",
    sql: `select l.code, round(sum(l.qty)::numeric, 3) ledger_qty, max(l.unit) unit, coalesce(max(r.on_hand), 0) planner_on_hand from inventory_ledger l left join raw_inventory r on r.code = l.code where l.kind in ('receipt','reversal','consumption') group by l.code having sum(l.qty) > 0 and coalesce(max(r.on_hand), 0) <= 0` },
  { id: "forecast_behind_inputs", level: "watch", title: "The saved forecast is over a day older than a change to its inputs (prices, BOM, plan, cash) — open the OS, or check the model refresher",
    sql: `select s.value inputs_changed, (select max(updated_at) from growth_forecast) forecast_saved from settings s where s.key = 'model_inputs_changed_at' and s.value::timestamptz > coalesce((select max(updated_at) from growth_forecast), 'epoch'::timestamptz) + interval '1 day'` },
  { id: "shipment_cancelled_po", level: "needs", title: "Open shipments on a cancelled PO",
    sql: `select s.vendor_id, s.tracking_number, s.status, p.po_number from shipments s join purchase_orders p on p.id = s.po_id where p.status = 'cancelled' and s.status not in ('received','cancelled')` },
  { id: "invoice_paid_no_date", level: "needs", title: "Invoices marked paid with no paid date",
    sql: `select vendor, invoice_number, amount, currency, date from receipts where type = 'invoice' and status = 'paid' and paid_date is null` },
  { id: "invoice_pending_paid", level: "needs", title: "Invoices still due that carry a paid date",
    sql: `select vendor, invoice_number, amount, currency, paid_date from receipts where type = 'invoice' and status = 'pending' and paid_date is not null` },
  { id: "receipt_status", level: "needs", title: "Receipts in a status the app doesn't know",
    sql: `select vendor, date, amount, status from receipts where status is null or status not in ('unmatched','booked','matched','pending','paid')` },
  { id: "receipt_match_broken", level: "needs", title: "Reconciled receipts whose bank line is gone or points elsewhere",
    sql: `select r.vendor, r.date, r.amount, r.currency from receipts r left join transactions t on t.id = r.matched_transaction_id where r.status = 'matched' and (t.id is null or (t.receipt_id is not null and t.receipt_id <> r.id))` },
  { id: "duplicate_documents", level: "needs", title: "Duplicate documents (same vendor + number + date, or vendor + amount + date)",
    sql: `with k as (select id, vendor, date, amount, currency, invoice_number, left(regexp_replace(lower(coalesce(vendor,'')),'[^a-z0-9]','','g'),24) slug, lower(trim(regexp_replace(coalesce(invoice_number,''),'^#+',''))) num from receipts)
          select slug, case when num <> '' then 'inv '||num else 'amt '||round(amount*100)::text end what, date, count(*) n, string_agg(vendor||' '||coalesce(amount::text,'')||' '||coalesce(currency,''), ' · ') rows
          from k where slug <> '' group by slug, case when num <> '' then 'inv '||num else 'amt '||round(amount*100)::text end, date having count(*) > 1` },
  { id: "bank_csv_age", level: "needs", title: "Last bank CSV import is over 35 days old",
    sql: `select max(created_at)::date last_import, (now()::date - max(created_at)::date) days from import_batches where undone_at is null having max(created_at) < now() - interval '35 days' or max(created_at) is null` },
  { id: "investor_no_profile", level: "watch", title: "Investors in a round with no Raise profile (Raise makes one when it opens)",
    sql: `select f.counterparty, f.stage from financing_events f where f.parent_id is not null and not exists (select 1 from raise_prospects p where p.event_id = f.id)` },
  { id: "bom_unpriced", level: "needs", title: "Production BOM lines with no price row (priced at $0)",
    sql: `select b.sku_id, b.cost_code, b.vendor_id from bom_items b join skus s on s.id = b.sku_id where s.stage = 'production' and lower(coalesce(b.ingredient,'')) not like '%water%' and not exists (select 1 from vendor_prices v where v.vendor_id = b.vendor_id and v.product_code = b.cost_code)` },
  { id: "cogs_stale", level: "watch", title: "COGS/can older than the BOM or prices — open the Production Planner once to refresh it",
    sql: `select f.updated_at::date cogs_at, greatest((select max(updated_at) from bom_items),(select max(updated_at) from vendor_prices))::date inputs_at from finance_settings f where f.key = 'prod_cogs_per_can' and f.updated_at < greatest((select max(updated_at) from bom_items),(select max(updated_at) from vendor_prices))` },
  { id: "receipts_uncategorised", level: "watch", title: "Receipts in the last 90 days with no category or a $0 amount",
    sql: `select vendor, date, amount, status from receipts where date > now() - interval '90 days' and type = 'receipt' and (category is null or category = '' or coalesce(amount,0) = 0)` },
  { id: "csv_uncategorised", level: "watch", title: "Bank lines imported over 14 days ago, still uncategorised",
    sql: `select date, description, amount from transactions where source = 'csv' and status = 'imported' and created_at < now() - interval '14 days' and (category is null or category = '')` },
];

export const isReadOnlySql = (sql) => /^\s*(select|with)\b/i.test(sql) && !/\b(insert|update|delete|drop|alter|truncate|grant|create)\b/i.test(sql.replace(/'[^']*'/g, ""));

export function retiredVendorIds(suppliers = []) {
  return new Map(suppliers.filter((s) => s && s.id && (s.inactive === true || s.inactive === "true" || s.sourcing === "ruled_out")).map((s) => [s.id, s.name || s.id]));
}

const isOpenTask = (t) => !!t && !t.done_at && !t.dismissed_at;

export function docFindings({ threads = [], ganttIds = new Set(), receiptIds = new Set(), retired = new Map(), openPos = [] } = {}) {
  const out = { mail_task_gantt_gone: [], mail_task_invoice_gone: [], retired_vendor_open_thread: [], closed_thread_open_tasks: [], retired_vendor_open_po: [] };
  for (const r of threads) {
    const open = (r.tasks || []).filter(isOpenTask);
    for (const t of open) {
      if (t.gantt_id && !ganttIds.has(t.gantt_id)) out.mail_task_gantt_gone.push({ account: r.account, thread_id: r.thread_id, subject: r.subject, task: t.text || t.kind });
      if (t.invoice_id && !receiptIds.has(t.invoice_id)) out.mail_task_invoice_gone.push({ account: r.account, thread_id: r.thread_id, subject: r.subject, task: t.text || t.kind });
    }
    if (r.status === "open" && r.vendor_id && retired.has(r.vendor_id)) out.retired_vendor_open_thread.push({ account: r.account, thread_id: r.thread_id, vendor: retired.get(r.vendor_id), subject: r.subject });
    if (r.closed_reason && open.length) out.closed_thread_open_tasks.push({ account: r.account, thread_id: r.thread_id, subject: r.subject, open: open.length });
  }
  for (const p of openPos) if (retired.has(p.vendor_id) && ["draft", "sent", "confirmed"].includes(p.status)) out.retired_vendor_open_po.push({ po_number: p.po_number, vendor: retired.get(p.vendor_id), status: p.status });
  return out;
}

export const DOC_CHECKS = [
  { id: "mail_task_gantt_gone", level: "watch", title: "Mail task tags linked to a Gantt task that was deleted (Mail's next task pass clears them)" },
  { id: "mail_task_invoice_gone", level: "needs", title: "Mail pay tags linked to an invoice that no longer exists" },
  { id: "retired_vendor_open_thread", level: "fix", title: "Open conversations with a retired vendor", fix: "close_retired_vendor_threads" },
  { id: "closed_thread_open_tasks", level: "fix", title: "Closed conversations still holding open task tags", fix: "dismiss_tasks_on_closed_threads" },
  { id: "retired_vendor_open_po", level: "needs", title: "Open POs with a retired vendor (retire cancels them; a PO is money — not touched)" },
];

export const DATA_FIXES = [
  { id: "close_retired_vendor_threads", table: "mail_threads", check: "retired_vendor_open_thread",
    title: "Closed the open conversations of retired vendors, as Retire does" },
  { id: "dismiss_tasks_on_closed_threads", table: "mail_threads", check: "closed_thread_open_tasks",
    title: "Dismissed open task tags on conversations already closed, as Retire does" },
];
export const FIX_COLUMNS = ["status", "whose_turn", "closed_reason", "needs_summary", "tasks", "updated_at"];

export function fixPatch(fixId, row, { now = new Date().toISOString(), retired = new Map() } = {}) {
  const dismiss = (why) => (row.tasks || []).map((t) => (isOpenTask(t) ? { ...t, dismissed_at: now, done_by: why, done_via: "relationship" } : t));
  if (fixId === "close_retired_vendor_threads") {
    if (row.status !== "open" || !row.vendor_id || !retired.has(row.vendor_id)) return null;
    const why = `${retired.get(row.vendor_id)} is retired`;
    return { status: "done", whose_turn: "none", needs_summary: false, closed_reason: row.closed_reason || why, tasks: dismiss(why), updated_at: now };
  }
  if (fixId === "dismiss_tasks_on_closed_threads") {
    if (!row.closed_reason || !(row.tasks || []).some(isOpenTask)) return null;
    return { tasks: dismiss(row.closed_reason), updated_at: now };
  }
  return null;
}

export const snapshotOf = (row) => Object.fromEntries(FIX_COLUMNS.map((c) => [c, row[c] === undefined ? null : row[c]]));


export function rlsFindings(rows = []) {
  return {
    rlsOff: rows.filter((r) => r && r.rls === false).map((r) => r.tbl),
    openToAnon: rows.filter((r) => r && r.open_pols).map((r) => r.tbl),
  };
}

export function auditFindings(json) {
  const v = (json && json.vulnerabilities) || {};
  return Object.entries(v)
    .filter(([, x]) => x && (x.severity === "high" || x.severity === "critical"))
    .map(([name, x]) => ({ name, severity: x.severity, fix: x.fixAvailable ? (x.fixAvailable === true ? "npm audit fix" : `upgrade ${x.fixAvailable.name}@${x.fixAvailable.version}${x.fixAvailable.isSemVerMajor ? " (major)" : ""}`) : "no fix yet", direct: !!x.isDirect }))
    .sort((a, b) => (a.severity === b.severity ? a.name.localeCompare(b.name) : a.severity === "critical" ? -1 : 1));
}

const jwtRole = (tok) => {
  try {
    const b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b + "===".slice((b.length + 3) % 4))).role || null;
  } catch { return null; }
};
export const SECRET_PATTERNS = [
  { id: "anthropic-key", re: /sk-ant-[A-Za-z0-9_-]{20,}/g },
  { id: "openai-key", re: /\bsk-(proj-)?[A-Za-z0-9]{32,}/g },
  { id: "github-token", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}/g },
  { id: "aws-key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: "slack-token", re: /\bxox[abpr]-[A-Za-z0-9-]{10,}/g },
  { id: "slack-webhook", re: /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{16,}/g },
  { id: "private-key", re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { id: "google-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: "service-role-jwt", re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, keep: (m) => jwtRole(m) === "service_role" },
];

export function findSecrets(files = []) {
  const out = [];
  for (const f of files) {
    const lines = String(f.text || "").split("\n");
    lines.forEach((l, i) => {
      for (const p of SECRET_PATTERNS) {
        for (const m of l.match(p.re) || []) if (!p.keep || p.keep(m)) out.push({ path: f.path, line: i + 1, id: p.id });
      }
    });
  }
  return out;
}

export const STANDING_RULES = [
  { id: "code-names", rule: "No retired code names \"Retired Name A\" / \"Retired Name B\"", re: /retired name a|retired name b/i, allow: [] },
  { id: "tenplus-beverage-co", rule: "Emails name TenPlus, never \"TenPlus Beverage Co.\"", re: /TenPlus Beverage Co/, allow: ["scripts/test-po-doc.mjs", "src/lib/voice.js", "netlify/functions/_lib/outreach-ai.js"] },
  { id: "six-pack-lineup", rule: "No 6-pack in the pack lineup (DEFAULT_LINEUPS)", re: /DEFAULT_LINEUPS[\s\S]{0,400}?["']6-pack["']/, whole: true, only: ["src/lib/pricing.js"] },
  { id: "parse-receipt", rule: "Receipt OCR goes through parseReceipt (src/lib/ocr.js)", re: /functions\/parse-receipt/, allow: ["src/lib/ocr.js"], under: ["src/"] },
  { id: "netlify-schedules", rule: "Schedules are [functions.\"<name>\"] schedule = … — Netlify ignores [[scheduled-functions]]", re: /^\s*\[\[scheduled-functions\]\]/, only: ["netlify.toml"] },
  { id: "bare-fetch", rule: "Browser calls to Netlify functions go through authFetch", re: /(?<![A-Za-z])fetch\(\s*[`'"]\/\.netlify\/functions\/(?!log-error|deck\b|deck\?|fx-rate|auth-callback|reconcile\b)/, allow: ["src/lib/authFetch.js"], under: ["src/"] },
];

const SCANNED = /^(src|netlify|deck|scripts|public)\/|^netlify\.toml$/;
const COMMENT = /^\s*(\/\/|\/?\*|#|--|<!--)/;
const SELF = new Set(["src/lib/osHealth.js", "scripts/test-os-health.mjs"]);

export function scanRules(files = []) {
  const hits = [];
  for (const r of STANDING_RULES) {
    for (const f of files) {
      if (!SCANNED.test(f.path) || SELF.has(f.path) || (r.allow || []).includes(f.path)) continue;
      if (r.only && !r.only.includes(f.path)) continue;
      if (r.under && !r.under.some((u) => f.path.startsWith(u))) continue;
      const text = String(f.text || "");
      if (r.whole) { if (r.re.test(text)) hits.push({ rule: r.id, text: r.rule, path: f.path, line: 0 }); continue; }
      text.split("\n").forEach((l, i) => { if (!COMMENT.test(l) && r.re.test(l)) hits.push({ rule: r.id, text: r.rule, path: f.path, line: i + 1 }); });
    }
  }
  return hits;
}


export const markerFor = (topic) => `<!-- self-heal:${slug(topic)} -->`;
export const branchFor = (topic) => `self-heal/${slug(topic)}`;
function slug(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "misc"; }

export function openTopics(items = []) {
  const s = new Set();
  for (const it of items) for (const m of String(it?.body || "").matchAll(/<!-- self-heal:([a-z0-9-]+) -->/g)) s.add(m[1]);
  return s;
}

export const reportTitle = (date) => `Weekly OS health — ${date}`;

export function buildReport({ date, fixed = [], needsYou = [], watching = [], clear = [] }) {
  const list = (xs, b) => (xs.length ? xs : ["nothing"]).map((x) => `${b} ${x}`);
  const allClear = clear.length ? clear.join(" · ") : "nothing passed cleanly";
  const slack = [
    `**${reportTitle(date)}**`,
    "**Fixed**", ...list(fixed, "-"), "",
    "**Needs you**", ...list(needsYou, "-"), "",
    "**Watching**", ...list(watching, "-"), "",
    `**All clear** — ${allClear}`,
  ].join("\n");
  const issue = [
    "## Fixed", ...list(fixed, "-"), "",
    "## Needs you", ...list(needsYou, "-"), "",
    "## Watching", ...list(watching, "-"), "",
    "## All clear", allClear, "",
    markerFor(`weekly-report-${date}`),
  ].join("\n");
  return { title: reportTitle(date), slack, issue };
}
