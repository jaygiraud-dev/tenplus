
import { emailGrowth, signupRate, qrScans, trafficBySource, firstTimeBuyers } from "./scoreboard.js";
import { isQrPath } from "./shopifyOrders.js";
import { postKey } from "./contentView.js";

export const LAUNCH_DAY = "2026-11-27";
export const LOUD_DROP = 0.25;
export const WEEK = 7, MONTH = 28;
export const PLATFORMS = ["instagram", "tiktok", "youtube"];
export const PLATFORM_LABEL = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

const DAY = 86400000;
export const ymd = (d) => String(d || "").slice(0, 10);
const ms = (d) => Date.parse(ymd(d) + "T00:00:00Z");
export const dayShift = (day, n) => new Date(ms(day) + n * DAY).toISOString().slice(0, 10);
export const yesterday = (today = new Date().toISOString()) => dayShift(ymd(today), -1);
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const isTotal = (r) => (r?.landing_path || "") === "";
const rel = (now, before) => (now == null || before == null || !(before > 0) ? null : (now - before) / before);

export function periodCompare(rows = [], { today = new Date().toISOString(), days = WEEK, get = (r) => r.sessions, end } = {}) {
  const to = end ? ymd(end) : yesterday(today);
  const nowFrom = dayShift(to, -(days - 1)), prevTo = dayShift(to, -days), prevFrom = dayShift(to, -(2 * days - 1));
  const vals = [];
  for (const r of rows || []) { const v = num(get(r)); const d = ymd(r?.day); if (v != null && d) vals.push([d, v]); }
  const within = (a, b) => vals.filter(([d]) => d >= a && d <= b);
  const nowRows = within(nowFrom, to), prevRows = within(prevFrom, prevTo);
  const first = vals.length ? vals.reduce((m, [d]) => (d < m ? d : m), vals[0][0]) : null;
  const sum = (xs) => xs.reduce((s, [, v]) => s + v, 0);
  const now = nowRows.length ? sum(nowRows) : null;
  const covered = first != null && first <= prevFrom;
  const before = prevRows.length || covered ? sum(prevRows) : null;
  return { days, from: nowFrom, to, prevFrom, prevTo, now, before, change: covered ? rel(now, before) : null, covered };
}
export const weekOnWeek = (rows, opts = {}) => periodCompare(rows, { ...opts, days: WEEK });
export const monthOnMonth = (rows, opts = {}) => periodCompare(rows, { ...opts, days: MONTH });

export const conversionLabel = (now = new Date().toISOString()) => (ymd(now) >= LAUNCH_DAY ? "Conversion rate" : "Pre-order rate");

export const FUNNEL_STEPS = [
  { key: "cart", label: "Added to cart", col: "cart_sessions" },
  { key: "checkout", label: "Reached checkout", col: "checkout_sessions" },
  { key: "completed", label: "Completed checkout", col: "completed_sessions" },
];
export function funnel({ sessions = [], today = new Date().toISOString(), days = WEEK } = {}) {
  const totals = (sessions || []).filter(isTotal);
  const hasFunnel = (r) => num(r.cart_sessions) != null;
  const visitsAll = periodCompare(totals, { today, days });
  const visitsF = periodCompare(totals, { today, days, get: (r) => (hasFunnel(r) ? r.sessions : null) });
  const steps = FUNNEL_STEPS.map((s) => {
    const c = periodCompare(totals, { today, days, get: (r) => r[s.col] });
    return { key: s.key, label: s.label, count: c.now, before: c.before, change: c.change, share: c.now != null && visitsF.now > 0 ? c.now / visitsF.now : null };
  });
  const waiting = steps.every((s) => s.count == null);
  const done = steps[2], prevRate = visitsF.before > 0 && done.before != null ? done.before / visitsF.before : null;
  const rate = !waiting && visitsF.now > 0 && done.count != null ? done.count / visitsF.now : null;
  return {
    state: waiting ? "waiting" : "ok", days, visits: visitsAll.now, visitsChange: visitsAll.change,
    steps: waiting ? [] : steps,
    rate, prevRate, rateChange: rel(rate, prevRate),
  };
}

export function firstOrdersThisWeek(orders = [], today = new Date().toISOString(), days = WEEK) {
  const to = yesterday(today), from = dayShift(to, -(days - 1));
  const inWin = (orders || []).filter((o) => ymd(o.created_at) >= from && ymd(o.created_at) <= to);
  return firstTimeBuyers({ orders: inWin }).online;
}

export const emailNow = ({ klaviyo = [], today } = {}) => emailGrowth({ klaviyo, today: yesterday(today) });
export function signupRateWow({ klaviyo = [], sessions = [], today = new Date().toISOString() } = {}) {
  const t = yesterday(today);
  const now = signupRate({ klaviyo, sessions, today: t }), prev = signupRate({ klaviyo, sessions, today: dayShift(t, -WEEK) });
  return { ...now, prevRate: prev.rate, change: rel(now.rate, prev.rate) };
}
export function sourcesWow({ traffic = [], orders = [], today = new Date().toISOString(), days = WEEK } = {}) {
  const t = yesterday(today);
  const now = trafficBySource(traffic, orders, { days, today: t });
  const prev = new Map(trafficBySource(traffic, [], { days, today: dayShift(t, -days) }).map((x) => [x.label, x.sessions]));
  const coveredBefore = (traffic || []).some((r) => ymd(r.day) <= dayShift(t, -(2 * days - 1)));
  return now.map((x) => ({ ...x, before: prev.get(x.label) ?? null, change: coveredBefore ? rel(x.sessions, prev.get(x.label) ?? 0) : null }));
}
export function qrWow({ sessions = [], orders = [], today = new Date().toISOString(), days = WEEK } = {}) {
  const t = yesterday(today);
  const now = qrScans({ sessions, orders, today: t, days }), prev = new Map(qrScans({ sessions, orders: [], today: dayShift(t, -days), days }).map((x) => [x.ref, x.scans]));
  const coveredBefore = (sessions || []).some((r) => ymd(r.day) <= dayShift(t, -(2 * days - 1)));
  return now.map((x) => ({ ...x, before: prev.get(x.ref) ?? null, change: coveredBefore && x.scans != null ? rel(x.scans, prev.get(x.ref) ?? 0) : null }));
}

export function socialThrough(rows = [], today = new Date().toISOString()) {
  const days = (rows || []).map((r) => ymd(r.day)).filter(Boolean).sort();
  if (!days.length) return null;
  const y = yesterday(today), last = days[days.length - 1];
  return last > y ? y : last;
}
export function socialSummary(rows = [], { today = new Date().toISOString(), days = WEEK } = {}) {
  const through = socialThrough(rows, today);
  const by = {};
  for (const r of rows || []) (by[r.platform] ||= []).push(r);
  const platforms = PLATFORMS.filter((p) => by[p]?.length).map((p) => {
    const pr = by[p];
    const m = (col) => periodCompare(pr, { today, days, get: (r) => r[col], end: through });
    const followersRow = pr.filter((r) => num(r.followers) != null && ymd(r.day) <= through).sort((a, b) => (ymd(a.day) < ymd(b.day) ? 1 : -1))[0];
    const cells = {};
    for (const col of ["views", "reach", "interactions", "shares", "saves", "followers_gained", "followers_lost", "posts"]) { const c = m(col); cells[col] = { now: c.now, before: c.before, change: c.change }; }
    return { platform: p, label: PLATFORM_LABEL[p], ...cells, followers: followersRow ? num(followersRow.followers) : null, followersDay: followersRow ? ymd(followersRow.day) : null };
  });
  return { through, daysBehind: through ? Math.round((ms(yesterday(today)) - ms(through)) / DAY) : null, platforms };
}
export function videoViews(rows = [], { today = new Date().toISOString(), days = WEEK } = {}) {
  const through = socialThrough(rows, today);
  const per = PLATFORMS.map((p) => ({ platform: p, ...periodCompare((rows || []).filter((r) => r.platform === p), { today, days, get: (r) => r.views, end: through }) }));
  const have = per.filter((x) => x.now != null);
  const now = have.length ? have.reduce((s, x) => s + x.now, 0) : null;
  const covered = have.length > 0 && have.every((x) => x.covered);
  const before = covered ? have.reduce((s, x) => s + (x.before || 0), 0) : null;
  return { through, now, before, change: covered ? rel(now, before) : null, platforms: per.map((x) => ({ platform: x.platform, label: PLATFORM_LABEL[x.platform], now: x.now, before: x.before, change: x.change })), missing: PLATFORMS.filter((p) => !have.some((x) => x.platform === p)) };
}

export const BEST_DAYS = 28, MEDIAN_DAYS = 90, BEST_N = 5;
export function medianOf(xs) { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
export function bestPosts(results = [], { today = new Date().toISOString(), cards = [], limit = BEST_N, days = BEST_DAYS } = {}) {
  const latest = new Map();
  for (const r of results || []) {
    const k = postKey(r?.post_url);
    if (!k) continue;
    const was = latest.get(k);
    if (!was || String(r.pulled_at || "") > String(was.pulled_at || "")) latest.set(k, r);
  }
  const posts = [...latest.entries()].map(([k, r]) => ({ key: k, url: r.post_url, platform: r.platform, posted_on: ymd(r.posted_on) || null, views: num(r.views), reach: num(r.reach), shares: num(r.shares), saves: num(r.saves) }));
  const to = yesterday(today), from = dayShift(to, -(days - 1)), mFrom = dayShift(to, -(MEDIAN_DAYS - 1));
  const median = {};
  for (const p of new Set(posts.map((x) => x.platform))) {
    const vs = posts.filter((x) => x.platform === p && x.views != null && x.posted_on && x.posted_on >= mFrom && x.posted_on <= to).map((x) => x.views);
    median[p] = vs.length >= 3 ? medianOf(vs) : null;
  }
  const cardOf = new Map();
  for (const c of cards || []) for (const d of Object.values(c?.schedule && typeof c.schedule === "object" ? c.schedule : {})) { const k = postKey(d?.url); if (k && !cardOf.has(k)) cardOf.set(k, { id: c.id, title: c.title || "Untitled" }); }
  const recent = posts.filter((x) => x.posted_on && x.posted_on >= from && x.posted_on <= to).map((x) => ({ ...x, card: cardOf.get(x.key) || null }));
  const byViews = recent.filter((x) => x.views != null && median[x.platform] > 0)
    .map((x) => ({ ...x, median: median[x.platform], vsUsual: x.views / median[x.platform] }))
    .sort((a, b) => b.vsUsual - a.vsUsual || b.views - a.views).slice(0, limit);
  const byShares = recent.filter((x) => x.shares != null && x.reach > 0)
    .map((x) => ({ ...x, shareRate: x.shares / x.reach }))
    .sort((a, b) => b.shareRate - a.shareRate || b.shares - a.shares).slice(0, limit);
  return { byViews, byShares, median, posts: recent.length };
}

export function topLandingPages(sessions = [], { today = new Date().toISOString(), days = WEEK, limit = 10 } = {}) {
  const pages = (sessions || []).filter((r) => !isTotal(r) && !isQrPath(r.landing_path));
  const paths = [...new Set(pages.map((r) => r.landing_path))];
  const total = periodCompare((sessions || []).filter(isTotal), { today, days }).now;
  const rows = paths.map((path) => {
    const c = periodCompare(pages.filter((r) => r.landing_path === path), { today, days, get: (r) => r.sessions });
    const cov = (sessions || []).some((r) => ymd(r.day) <= c.prevFrom);
    return { path, sessions: c.now, before: c.before, change: cov ? rel(c.now, c.before ?? 0) : null };
  }).filter((x) => x.sessions > 0).sort((a, b) => b.sessions - a.sessions || (a.path < b.path ? -1 : 1)).slice(0, limit)
    .map((x) => ({ ...x, share: total > 0 ? x.sessions / total : null }));
  return { rows, total, approx: true };
}

export function headline({ sessions = [], klaviyo = [], social = [], today = new Date().toISOString() } = {}) {
  const totals = (sessions || []).filter(isTotal);
  const visits = periodCompare(totals, { today });
  const fn = funnel({ sessions, today });
  const sr = signupRateWow({ klaviyo, sessions, today });
  const em = emailNow({ klaviyo, today });
  const vv = videoViews(social, { today });
  const tiles = [
    { key: "visits", label: "Store visits", value: visits.now, change: visits.change, waiting: visits.now == null },
    { key: "conversion", label: conversionLabel(today), value: fn.rate, change: fn.rateChange, waiting: fn.state === "waiting" },
    { key: "signup", label: "Email signup rate", value: sr.rate, change: sr.change, waiting: sr.rate == null, formRate: sr.formRate },
    { key: "list", label: "Email list", value: em.listSize, thisWeek: em.thisWeek, lastWeek: em.lastWeek, change: null, waiting: em.listSize == null },
    { key: "video", label: "Video views", value: vv.now, change: vv.change, waiting: vv.now == null, through: vv.through },
  ];
  let loud = null;
  for (const t of tiles) if (!t.waiting && t.key !== "list" && t.change != null && t.change < -LOUD_DROP && (loud == null || t.change < loud.change)) loud = t;
  return tiles.map((t) => ({ ...t, loud: t === loud }));
}
