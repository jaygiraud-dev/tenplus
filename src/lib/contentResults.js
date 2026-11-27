
export const BRAND_IG = 6462128;
export const BRAND_TIKTOK = 6462234;
export const PULL_DAYS = 35;

export const NETWORKS = {
  instagram: { brand: BRAND_IG, path: "/v2/analytics/reels/instagram" },
  tiktok: { brand: BRAND_TIKTOK, path: "/v2/analytics/posts/tiktok" },
};

export function toNum(v) {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}
const toInt = (v) => { const n = toNum(v); return n == null ? null : Math.round(n); };

export function toDay(v) {
  if (v == null || v === "") return null;
  if (typeof v === "object") {
    if (typeof v.dateTime === "string") return dayIn(v.dateTime, v.timezone);
    for (const k of ["datetime", "date", "value", "iso", "timestamp"]) { const d = toDay(v[k]); if (d) return d; }
    for (const x of Object.values(v)) if (typeof x === "string") { const d = toDay(x); if (d) return d; }
    return null;
  }
  if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) {
    const n = Number(v); const d = new Date(n < 1e11 ? n * 1000 : n);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}
function dayIn(dateTime, timezone) {
  const part = toDay(dateTime);
  if (!part || !timezone || !/(Z|[+-]\d{2}:?\d{2})$/.test(dateTime)) return part;
  try {
    const d = new Date(dateTime);
    if (Number.isNaN(d.getTime())) return part;
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch { return part; }
}

const blank = (platform) => ({ post_url: null, platform, posted_on: null, views: null, reach: null, likes: null, comments: null, saves: null, shares: null,
  view_rate_3s: null, avg_watch_s: null, skip_rate: null, full_watch_rate: null, for_you_share: null, impression_sources: null });
const urlOf = (v) => (v == null ? null : String(v).trim() || null);

export function igRow(r, pulledAt) {
  if (!r || typeof r !== "object") return null;
  const out = { ...blank("instagram"), post_url: urlOf(r.url), posted_on: toDay(r.publishedAt), views: toInt(r.views), reach: toInt(r.reach), likes: toInt(r.likes),
    comments: toInt(r.comments), saves: toInt(r.saved), shares: toInt(r.shares), avg_watch_s: toNum(r.averageWatchTime), skip_rate: toNum(r.reelsSkipRate) };
  return out.post_url ? { ...out, pulled_at: pulledAt } : null;
}

export function ttRow(r, pulledAt) {
  if (!r || typeof r !== "object") return null;
  const src = r.impressionSources && typeof r.impressionSources === "object" ? r.impressionSources : null;
  const out = { ...blank("tiktok"), post_url: urlOf(r.shareUrl), posted_on: toDay(r.createTime), views: toInt(r.viewCount), reach: toInt(r.reach), likes: toInt(r.likeCount),
    comments: toInt(r.commentCount), shares: toInt(r.shareCount), full_watch_rate: toNum(r.fullVideoWatchedRate), avg_watch_s: toNum(r.averageTimeWatched), impression_sources: src,
    for_you_share: src ? toNum(src.forYou) : null };
  return out.post_url ? { ...out, pulled_at: pulledAt } : null;
}

export const normaliseRow = (platform, r, pulledAt) => (platform === "instagram" ? igRow(r, pulledAt) : platform === "tiktok" ? ttRow(r, pulledAt) : null);

export function normaliseRows(platform, answer, pulledAt) {
  const raw = answer && Array.isArray(answer.data) ? answer.data : [];
  const byUrl = new Map();
  for (const r of raw) { const n = normaliseRow(platform, r, pulledAt); if (n) byUrl.set(n.post_url, n); }
  return [...byUrl.values()];
}

export const MAX_PAGES = 20;
export const API_BASE = "https://app.metricool.com/api";
export function nextUrl(page, base = API_BASE) {
  const next = page && typeof page === "object" ? page.next : null;
  if (next == null || next === "" || next === false) return null;
  const origin = new URL(base).origin;
  let u;
  try { u = String(next).startsWith("/") ? new URL(origin + (String(next).startsWith("/api/") ? "" : new URL(base).pathname) + next) : new URL(String(next)); }
  catch { throw new Error("Metricool page.next is not a URL or path: " + String(next).slice(0, 80)); }
  if (u.origin !== origin) throw new Error("Metricool page.next points off Metricool: " + u.origin);
  return u.toString();
}

export const UPSERT_KEY = "post_url,pulled_on";
export const pulledOn = (pulledAt) => String(pulledAt || "").slice(0, 10);

export function pullWindow(now, days = PULL_DAYS) {
  const end = new Date(now); const start = new Date(end.getTime() - days * 86400000);
  const f = (d, t) => d.toISOString().slice(0, 10) + t;
  return { from: f(start, "T00:00:00+00:00"), to: f(end, "T23:59:59+00:00") };
}

export const statusRow = (state, message, at) => ({ state, message: String(message || "").slice(0, 300), at });
export const NOT_SET = "Metricool API not on this plan — Claude pulls results each week through the connector";
