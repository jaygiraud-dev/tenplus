
import { CHANNEL_LABEL, isQrPath, qrRef } from "./shopifyOrders.js";

export const TARGET = { buyers: 100, by: "2027-01-10", from: "2026-12-01" };
export const SUB_TARGET = 0.15;
export const CPO_CEILING = 20;
export const CAN_COST = 2;
export const COST_FROM = "2026-11-01";
export const STOCK_FLAG_WEEKS = 10;
export const RATE_DAYS = 14;
export const REORDER_DAYS = 30;
export const STOCKED = ["stocked", "reorder"];

const DAY = 86400000;
const ymd = (d) => String(d || "").slice(0, 10);
const ms = (d) => Date.parse(d);
const sum = (xs, f) => xs.reduce((s, x) => s + (Number(f(x)) || 0), 0);

export function firstTimeBuyers({ orders = [], accounts = [], activities = [] } = {}) {
  const online = orders.filter((o) => o.is_first_order);
  const firstOrderAt = {};
  for (const a of activities) if (a.kind === "order" && (!firstOrderAt[a.account_id] || a.occurred_at < firstOrderAt[a.account_id])) firstOrderAt[a.account_id] = a.occurred_at;
  const retail = accounts.filter((a) => STOCKED.includes(a.stage)).map((a) => ({ ...a, first_at: firstOrderAt[a.id] || null }));
  return { online: online.length, retail: retail.length, total: online.length + retail.length, onlineRows: online, retailRows: retail };
}

export function pace(total, today = new Date().toISOString()) {
  const a = ms(TARGET.from), b = ms(TARGET.by), t = Math.min(Math.max(ms(ymd(today)), a), b);
  const daysLeft = Math.max(0, Math.round((b - ms(ymd(today))) / DAY));
  const expected = Math.round(TARGET.buyers * ((t - a) / (b - a)));
  const perDay = daysLeft > 0 ? Math.max(0, TARGET.buyers - total) / daysLeft : null;
  return { expected, daysLeft, perDay, started: ms(ymd(today)) >= a, onPace: total >= expected };
}

export const isBuy = (o) => !!o?.charged && !o?.free_sample;

export function repeatRates(orders = [], today = new Date().toISOString(), windows = [30, 60, 90]) {
  const byCust = {};
  for (const o of orders) if (isBuy(o) && o.customer_key) (byCust[o.customer_key] ||= []).push(o);
  const out = {};
  for (const n of windows) {
    let eligible = 0, repeated = 0;
    for (const list of Object.values(byCust)) {
      const sorted = list.slice().sort((x, y) => (x.created_at < y.created_at ? -1 : 1));
      const first = ms(sorted[0].created_at);
      if (ms(today) - first < n * DAY) continue;
      eligible++;
      if (sorted.slice(1).some((o) => ms(o.created_at) - first <= n * DAY)) repeated++;
    }
    out[n] = { eligible, repeated, rate: eligible ? repeated / eligible : null };
  }
  return out;
}

export function subscriptionRate(orders = []) {
  const firsts = orders.filter((o) => o.is_first_order);
  let subscribed = 0;
  for (const f of firsts) {
    const t0 = ms(f.created_at);
    if (orders.some((o) => o.charged && o.customer_key === f.customer_key && o.subscription && ms(o.created_at) - t0 <= 60 * DAY && ms(o.created_at) >= t0)) subscribed++;
  }
  return { buyers: firsts.length, subscribed, rate: firsts.length ? subscribed / firsts.length : null, target: SUB_TARGET };
}

const LIVE = (s) => !["cancelled", "consideration"].includes(s);
export function eventCost(e) {
  const cans = Number(e.cans_distributed) > 0 ? e.cans_distributed * CAN_COST : Number(e.cost_product) || 0;
  return { cans, travel: Number(e.cost_travel) || 0, other: (Number(e.cost_shipping) || 0) + (Number(e.cost_other) || 0) + (Number(e.cost_materials) || 0) };
}
export function waveCost(w) {
  const cans = Number(w.seed_creators) > 0 ? w.seed_creators * packCans(w.seed_pack) * CAN_COST : Number(w.cost_product) || 0;
  return { cans, travel: 0, other: (Number(w.cost_shipping) || 0) + (Number(w.cost_other) || 0) };
}
export const packCans = (pack) => { const m = String(pack || "4").match(/\d+/); return m ? Number(m[0]) : 4; };

export function costPerFirstOrder({ orders = [], spend = [], events = [], waves = [], today = new Date().toISOString() } = {}) {
  const t = ymd(today);
  const rows = {};
  const row = (k) => (rows[k] ||= { channel: k, label: CHANNEL_LABEL[k] || k, paid: 0, cans: 0, travel: 0, other: 0, firstOrders: 0 });
  for (const s of spend) if (ymd(s.date) >= COST_FROM && ymd(s.date) <= t) row("paid").paid += Number(s.amount) || 0;
  for (const e of events) {
    if (!LIVE(e.status) || !e.event_date || e.event_date < COST_FROM || e.event_date > t) continue;
    const c = eventCost(e), r = row("events");
    r.cans += c.cans; r.travel += c.travel; r.other += c.other;
  }
  for (const w of waves) {
    if (!LIVE(w.status) || !w.campaign_date || w.campaign_date < COST_FROM || w.campaign_date > t) continue;
    const c = waveCost(w), r = row("creators");
    r.cans += c.cans; r.other += c.other;
  }
  for (const o of orders) if (o.is_first_order) row(o.channel || "organic").firstOrders++;
  return Object.values(rows).map((r) => {
    const total = r.paid + r.cans + r.travel + r.other;
    const cpo = r.firstOrders ? total / r.firstOrders : null;
    const over = total > 0 && (cpo == null ? total > CPO_CEILING : cpo > CPO_CEILING);
    return { ...r, total, cpo, over };
  }).sort((a, b) => (b.over - a.over) || (b.total - a.total) || (b.firstOrders - a.firstOrders));
}

export function outletReorders({ accounts = [], activities = [] } = {}, typeLabel = {}) {
  const orders = {};
  for (const a of activities) if (a.kind === "order") (orders[a.account_id] ||= []).push(ms(a.occurred_at));
  const by = {};
  for (const a of accounts) {
    if (!STOCKED.includes(a.stage)) continue;
    const r = (by[a.account_type || "other"] ||= { type: a.account_type || "other", label: typeLabel[a.account_type] || a.account_type || "Other", stocked: 0, reordered: 0 });
    r.stocked++;
    const o = (orders[a.id] || []).sort((x, y) => x - y);
    if (a.stage === "reorder" || (o.length > 1 && o[1] - o[0] <= REORDER_DAYS * DAY)) r.reordered++;
  }
  return Object.values(by).map((r) => ({ ...r, rate: r.stocked ? r.reordered / r.stocked : null })).sort((a, b) => b.stocked - a.stocked);
}

export const CAN_GUIDE = [
  { key: "kits", label: "Creator kits", guide: 800 },
  { key: "events", label: "Events and trips", guide: 1900 },
  { key: "tastings", label: "Venue staff tastings", guide: 500 },
  { key: "press", label: "Press kits", guide: 80 },
  { key: "starter", label: "Starter-pack free cases (distributor stores)", guide: 400,
    note: "Nothing records starter-pack cases yet. This will come from the distributor report (Rolling Revenue) once it feeds in." },
  { key: "network", label: "Personal network", guide: 300 },
  { key: "sold", label: "Sold online", guide: 8020 },
];
export const SAMPLING_KEYS = ["kits", "events", "tastings", "press", "starter", "network"];
export function cansUsed({ orders = [], events = [], waves = [], today = new Date().toISOString() } = {}) {
  const t = ymd(today);
  const got = {
    kits: sum(waves.filter((w) => LIVE(w.status) && w.campaign_date && w.campaign_date >= COST_FROM && w.campaign_date <= t), (w) => (Number(w.seed_creators) || 0) * packCans(w.seed_pack)),
    events: sum(events.filter((e) => LIVE(e.status) && e.event_date && e.event_date >= COST_FROM && e.event_date <= t), (e) => e.cans_distributed),
    sold: sum(orders.filter(isBuy), (o) => o.cans),
    network: sum(orders.filter((o) => o.charged && o.free_sample && ymd(o.created_at) >= COST_FROM && ymd(o.created_at) <= t), (o) => o.cans),
  };
  return CAN_GUIDE.map((g) => ({ ...g, used: got[g.key] ?? null }));
}

export const isFinished = (row) => /^FG/i.test(row?.code || "");
export function weeksOfStock({ ledger = [], orders = [], events = [], waves = [], today = new Date().toISOString() } = {}) {
  const fg = ledger.filter(isFinished);
  if (!fg.length) return { received: 0, onHand: null, perWeek: null, weeks: null };
  const since = fg.map((r) => ymd(r.occurred_on || r.created_at)).sort()[0];
  const received = sum(fg, (r) => r.qty);
  const t = ymd(today), from = ymd(new Date(ms(t) - RATE_DAYS * DAY).toISOString());
  const outs = (a, b) =>
    sum(orders.filter((o) => o.charged && ymd(o.created_at) >= a && ymd(o.created_at) <= b), (o) => o.cans) +
    sum(events.filter((e) => LIVE(e.status) && e.event_date >= a && e.event_date <= b), (e) => e.cans_distributed) +
    sum(waves.filter((w) => LIVE(w.status) && w.campaign_date >= a && w.campaign_date <= b), (w) => (Number(w.seed_creators) || 0) * packCans(w.seed_pack));
  const onHand = Math.max(0, received - outs(since, t));
  const start = from > since ? from : since;
  const days = Math.max(1, Math.min(RATE_DAYS, Math.round((ms(t) - ms(start)) / DAY) + 1));
  const perWeek = outs(start, t) / (days / 7);
  return { received, onHand, perWeek, weeks: perWeek > 0 ? onHand / perWeek : null, flag: perWeek > 0 && onHand / perWeek <= STOCK_FLAG_WEEKS };
}

export const PACKS = [4, 8, 12, 24];
export function packMix(orders = []) {
  const first = orders.filter((o) => o.is_first_order && !o.test && !o.cancelled_at);
  const counts = Object.fromEntries(PACKS.map((p) => [p, 0]));
  let other = 0, unknown = 0;
  for (const o of first) {
    const ps = (o.packs || []).map(Number).filter(Boolean);
    if (!ps.length) { unknown++; continue; }
    const big = Math.max(...ps);
    if (big in counts) counts[big]++; else other++;
  }
  const total = PACKS.reduce((s, p) => s + counts[p], 0) + other;
  return {
    total, unknown, other,
    rows: PACKS.map((p) => ({ pack: p, label: `${p}-pack`, count: counts[p], share: total ? counts[p] / total : null })),
  };
}

export const TEST_STATUSES = [
  { key: "testing", label: "Testing", tone: null },
  { key: "doing_more", label: "Doing more", tone: "teal" },
  { key: "changing", label: "Changing", tone: "amber" },
  { key: "paused", label: "Paused", tone: null },
];

const dayShift = (today, n) => new Date(ms(ymd(today)) + n * DAY).toISOString().slice(0, 10);
const inDays = (rows, from, to) => rows.filter((r) => ymd(r.day) >= from && ymd(r.day) <= to);

export function emailGrowth({ klaviyo = [], today = new Date().toISOString() } = {}) {
  if (!klaviyo.length) return { listSize: null, thisWeek: null, lastWeek: null };
  const sized = klaviyo.filter((r) => r.list_size != null).sort((a, b) => (ymd(a.day) < ymd(b.day) ? 1 : -1));
  const t = ymd(today);
  const week = (a, b) => sum(inDays(klaviyo, dayShift(t, a), dayShift(t, b)), (r) => r.new_subscribers);
  return { listSize: sized.length ? sized[0].list_size : null, thisWeek: week(-6, 0), lastWeek: week(-13, -7) };
}

export function signupRate({ klaviyo = [], sessions = [], today = new Date().toISOString() } = {}) {
  const t = ymd(today), from = dayShift(t, -6);
  const k = inDays(klaviyo, from, t), v = inDays(sessions, from, t).filter((r) => !(r.landing_path || ""));
  const visits = sum(v, (r) => r.sessions), signups = sum(k, (r) => r.new_subscribers);
  const withForms = k.filter((r) => r.form_views != null && r.form_submits != null);
  const views = sum(withForms, (r) => r.form_views), submits = sum(withForms, (r) => r.form_submits);
  return {
    signups, visits, rate: k.length && visits ? signups / visits : null,
    formViews: views, formSubmits: submits, formRate: withForms.length && views ? submits / views : null,
  };
}

export const QR_DAYS = 30;
export function qrScans({ sessions = [], orders = [], today = new Date().toISOString(), days = QR_DAYS } = {}) {
  const t = ymd(today), from = dayShift(t, -(days - 1));
  const rows = new Map();
  const row = (ref, path) => { if (!rows.has(ref)) rows.set(ref, { ref, path, scans: null, firstOrders: 0 }); return rows.get(ref); };
  for (const r of inDays(sessions, from, t)) {
    if (!isQrPath(r.landing_path)) continue;
    const x = row(qrRef(r.landing_path), String(r.landing_path).toLowerCase());
    x.scans = (x.scans || 0) + (Number(r.sessions) || 0);
  }
  for (const o of orders) {
    if (!o.is_first_order || o.attributed_via !== "qr" || ymd(o.created_at) < from || ymd(o.created_at) > t) continue;
    row(String(o.attributed_ref || "unnamed").toLowerCase(), null).firstOrders++;
  }
  return [...rows.values()].map((r) => ({ ...r, rate: r.scans ? r.firstOrders / r.scans : null }))
    .sort((a, b) => (b.scans || 0) - (a.scans || 0) || b.firstOrders - a.firstOrders);
}

export const TRAFFIC_WINDOWS = [7, 28];
export const SOURCES_ORDER = ["Direct", "Search", "Social", "Email", "Paid", "Referral", "Other"];
const SEARCH_SITES = /google|bing|yahoo|duckduckgo|ecosia|brave|baidu|yandex|chatgpt|perplexity|gemini|copilot/;
const SOCIAL_SITES = /instagram|facebook|tiktok|youtube|pinterest|reddit|linkedin|twitter|threads|snapchat|^x$|^t\.co/;
export function sourceLabel(source, referrer) {
  const s = String(source || "").toLowerCase().trim(), r = String(referrer || "").toLowerCase().trim();
  if (/^direct$/.test(s)) return "Direct";
  if (/^(paid|cpc|ppc|ads?|display|paid.?(search|social))$/.test(s)) return "Paid";
  if (/^e-?mail|newsletter|^sms$/.test(s)) return "Email";
  if (/^social/.test(s)) return "Social";
  if (/^search/.test(s)) return "Search";
  if (/^referr?al|^other.?site/.test(s)) return SOCIAL_SITES.test(r) ? "Social" : SEARCH_SITES.test(r) ? "Search" : "Referral";
  if (SEARCH_SITES.test(r)) return "Search";
  if (SOCIAL_SITES.test(r)) return "Social";
  return "Other";
}
const ORDER_SOURCE = { paid: "Paid", email: "Email", organic_social: "Social", tiktok_shop: "Social", seo: "Search", referral: "Referral" };
export const UNATTRIBUTED = "Unattributed";
export const orderSource = (o) => (o?.attributed_via === "utm" || o?.attributed_via === "survey" ? ORDER_SOURCE[o.channel] : null) || UNATTRIBUTED;
export function trafficBySource(rows = [], orders = [], { days = 7, today = new Date().toISOString(), referrers = 3 } = {}) {
  const t = ymd(today), from = dayShift(t, -(days - 1));
  const by = new Map();
  const get = (label) => { if (!by.has(label)) by.set(label, { label, sessions: 0, firstOrders: 0, refs: new Map() }); return by.get(label); };
  for (const r of inDays(rows, from, t)) {
    const x = get(sourceLabel(r.source, r.referrer)), n = Number(r.sessions) || 0;
    x.sessions += n;
    if (r.referrer) x.refs.set(r.referrer, (x.refs.get(r.referrer) || 0) + n);
  }
  for (const o of orders) {
    if (!o.is_first_order || ymd(o.created_at) < from || ymd(o.created_at) > t) continue;
    get(orderSource(o)).firstOrders++;
  }
  const total = sum([...by.values()].filter((x) => x.label !== UNATTRIBUTED), (x) => x.sessions);
  const out = [...by.values()].map((x) => ({
    label: x.label, sessions: x.sessions, share: x.label !== UNATTRIBUTED && total ? x.sessions / total : null,
    referrers: [...x.refs].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, referrers).map(([name, n]) => ({ name, sessions: n })),
    firstOrders: x.firstOrders, rate: x.label !== UNATTRIBUTED && x.sessions ? x.firstOrders / x.sessions : null,
  }));
  return out.filter((x) => x.sessions > 0 || x.firstOrders > 0)
    .sort((a, b) => (a.label === UNATTRIBUTED) - (b.label === UNATTRIBUTED) || b.sessions - a.sessions || SOURCES_ORDER.indexOf(a.label) - SOURCES_ORDER.indexOf(b.label));
}

export const pct = (r) => (r == null ? "—" : `${Math.round(r * 100)}%`);
export const pct1 = (r) => (r == null ? "—" : `${(Math.round(r * 1000) / 10).toLocaleString("en-US")}%`);
export const money = (n) => (n == null ? "—" : `$${Number(n).toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 2 : 0, minimumFractionDigits: n < 100 && n % 1 ? 2 : 0 })}`);

export function salesPulse({ orders = [], accounts = [], activities = [], weekStart, weekEnd } = {}) {
  const f = firstTimeBuyers({ orders, accounts, activities });
  const inWeek = orders.filter((o) => isBuy(o) && ms(o.created_at) >= weekStart && ms(o.created_at) < weekEnd);
  return {
    total: f.total, online: f.online, retail: f.retail,
    weekOrders: inWeek.length, weekRevenue: sum(inWeek, (o) => o.total_price), weekFirst: inWeek.filter((o) => o.is_first_order).length,
  };
}
