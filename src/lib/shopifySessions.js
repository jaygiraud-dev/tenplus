
import { isQrPath } from "./shopifyOrders.js";

export const SESSION_DAYS = 35;
export const ALL_PATHS = "";
export const SCOPE_NOTE = "read_reports scope and protected customer data level 2";

const ymd = (d) => String(d || "").slice(0, 10);

export const totalsQuery = (days = SESSION_DAYS) => `FROM sessions SHOW sessions GROUP BY day SINCE startOfDay(-${days}d) UNTIL today ORDER BY day ASC LIMIT 1000`;
export const FUNNEL_METRICS = ["sessions_with_cart_additions", "sessions_that_reached_checkout", "sessions_that_completed_checkout"];
export const funnelTotalsQuery = (days = SESSION_DAYS) => `FROM sessions SHOW sessions, ${FUNNEL_METRICS.join(", ")} GROUP BY day SINCE startOfDay(-${days}d) UNTIL today ORDER BY day ASC LIMIT 1000`;
export const TOP_PAGES = 10;
export const pagesQuery = (days = SESSION_DAYS) => `FROM sessions SHOW sessions WHERE landing_page_path IS NOT NULL GROUP BY day, landing_page_path SINCE startOfDay(-${days}d) UNTIL today ORDER BY sessions DESC LIMIT 5000`;

export function parseShopifyql(data) {
  const r = data?.shopifyqlQuery;
  if (!r) return { error: "no answer" };
  if ((r.parseErrors || []).length) return { error: r.parseErrors.join("; ").slice(0, 300) };
  const t = r.tableData;
  if (!t) return { error: "no table came back" };
  const cols = (t.columns || []).map((c) => c.name);
  const rows = (t.rows || []).map((row) => {
    const o = Array.isArray(row) ? Object.fromEntries(cols.map((c, i) => [c, row[i]])) : row;
    const x = { day: ymd(o.day), path: o.landing_page_path == null ? ALL_PATHS : String(o.landing_page_path), sessions: Math.round(Number(o.sessions)) };
    if (cols.includes("sessions_with_cart_additions")) {
      const n = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
      x.cart = n(o.sessions_with_cart_additions); x.checkout = n(o.sessions_that_reached_checkout); x.completed = n(o.sessions_that_completed_checkout);
    }
    return x;
  }).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.day) && Number.isFinite(x.sessions));
  return { rows };
}

export const trafficQuery = (days = SESSION_DAYS) => `FROM sessions SHOW sessions GROUP BY day, referrer_source, referrer_name SINCE startOfDay(-${days}d) UNTIL today ORDER BY sessions DESC LIMIT 5000`;

export function parseTraffic(data) {
  const r = data?.shopifyqlQuery;
  if (!r) return { error: "no answer" };
  if ((r.parseErrors || []).length) return { error: r.parseErrors.join("; ").slice(0, 300) };
  const t = r.tableData;
  if (!t) return { error: "no table came back" };
  const cols = (t.columns || []).map((c) => c.name);
  const clean = (v) => (v == null ? "" : String(v).trim().toLowerCase().slice(0, 120));
  const rows = (t.rows || []).map((row) => {
    const o = Array.isArray(row) ? Object.fromEntries(cols.map((c, i) => [c, row[i]])) : row;
    return { day: ymd(o.day), source: clean(o.referrer_source), referrer: clean(o.referrer_name), sessions: Math.round(Number(o.sessions)) };
  }).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.day) && Number.isFinite(x.sessions));
  return { rows };
}

export function trafficRows(rows = []) {
  const byKey = new Map();
  for (const x of rows) {
    const k = `${x.day}|${x.source}|${x.referrer}`;
    byKey.set(k, { day: x.day, source: x.source, referrer: x.referrer, sessions: (byKey.get(k)?.sessions || 0) + x.sessions });
  }
  return [...byKey.values()];
}

export function sessionRows(totals = [], pages = []) {
  const byKey = new Map();
  const put = (day, path, n, extra = {}) => {
    const k = `${day}|${path}`, was = byKey.get(k);
    byKey.set(k, { day, landing_path: path, sessions: (was?.sessions || 0) + n, ...extra });
  };
  const withFunnel = totals.some((t) => "cart" in t);
  for (const t of totals) put(t.day, ALL_PATHS, t.sessions, "cart" in t ? { cart_sessions: t.cart, checkout_sessions: t.checkout, completed_sessions: t.completed } : {});
  const others = new Map();
  for (const p of pages) {
    const path = String(p.path).toLowerCase().slice(0, 300);
    if (isQrPath(p.path)) put(p.day, path, p.sessions);
    else if (path !== ALL_PATHS) {
      const m = others.get(p.day) || new Map();
      m.set(path, (m.get(path) || 0) + p.sessions); others.set(p.day, m);
    }
  }
  for (const [day, m] of others) for (const [path, n] of [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP_PAGES)) put(day, path, n);
  const rows = [...byKey.values()];
  return withFunnel ? rows.map((r) => ({ cart_sessions: null, checkout_sessions: null, completed_sessions: null, ...r })) : rows;
}

export const FUNNEL_COLS = ["cart_sessions", "checkout_sessions", "completed_sessions"];
export const withoutFunnel = (rows = []) => rows.map(({ cart_sessions, checkout_sessions, completed_sessions, ...r }) => r);
export const missingColumn = (e) => /column|schema cache|PGRST204|42703/i.test(`${e?.code || ""} ${e?.message || ""}`);

export const statusRow = (state, message, at) => ({ state, message: String(message || "").slice(0, 300), at });
export const unavailable = (why) => `Shopify analytics not available: ${String(why).replace(/^Shopify:\s*/, "")}`.slice(0, 300);
