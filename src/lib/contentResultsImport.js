import { postKey, isHttp } from "./contentView.js";

export const IG_FIELDS = { IGRE01: "date", IGRE06: "url", IGRE23: "views", IGRE11: "reach", IGRE10: "likes", IGRE07: "comments", IGRE12: "saves", IGRE21: "shares", IGRE28: "view_rate_3s", IGRE24: "avg_watch_s" };
export const TT_FIELDS = { TKPO01: "date", TKPO03: "url", TKPO07: "views", TKPO11: "reach", TKPO08: "likes", TKPO09: "comments", TKPO10: "shares", TKPO13: "full_watch_rate", TKPO15: "avg_watch_s", TKPO16: "for_you_share" };
const NAMED = new Set(["date", "url", "views", "reach", "likes", "comments", "saves", "shares", "view_rate_3s", "avg_watch_s", "full_watch_rate", "for_you_share"]);
const ALIASES = { posted_on: "date", post_url: "url", for_you: "for_you_share", forYou: "for_you_share", view_rate_3s_pct: "view_rate_3s", avg_watch: "avg_watch_s" };

function parseNum(v) {
  if (v == null || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? { n: v, pct: false } : null;
  const t = String(v).trim().replace(/,/g, "");
  const m = t.match(/^(-?\d+(?:\.\d+)?(?:e-?\d+)?)\s*(%|s)?$/i);
  return m ? { n: Number(m[1]), pct: m[2] === "%" } : null;
}
const num = (v) => parseNum(v)?.n ?? null;
const int = (v) => { const n = num(v); return n == null ? null : Math.round(n); };
function pct(v) {
  const p = parseNum(v);
  if (!p) return null;
  return p.pct || p.n > 1 ? p.n : Math.round(p.n * 100 * 1e6) / 1e6;
}
function day(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d{10,13}$/.test(String(v))) { const n = Number(v); const d = new Date(n < 1e11 ? n * 1000 : n); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); }
  const m = String(v).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function cleanUrl(u) {
  if (typeof u !== "string") return null;
  const t = u.trim().split(/[?#]/)[0];
  return isHttp(t) ? t : null;
}
export const platformOf = (url) => (/tiktok\.com/i.test(url || "") ? "tiktok" : /instagram\.com/i.test(url || "") ? "instagram" : null);

export function normaliseRow(input, pulledAt) {
  if (!input || typeof input !== "object") return { error: "not an object" };
  const keys = Object.keys(input);
  const hasIg = keys.some((k) => k in IG_FIELDS), hasTt = keys.some((k) => k in TT_FIELDS);
  const map = hasTt && !hasIg ? TT_FIELDS : IG_FIELDS;
  const f = {};
  for (const [k, v] of Object.entries(input)) {
    const col = (hasIg || hasTt) && (k in IG_FIELDS || k in TT_FIELDS) ? (map[k] || null) : NAMED.has(k) ? k : ALIASES[k] || null;
    if (col) f[col] = v;
  }
  const url = cleanUrl(f.url);
  if (!url) return { error: "no post link" };
  const platform = String(input.platform || "").toLowerCase() || (hasTt && !hasIg ? "tiktok" : hasIg && !hasTt ? "instagram" : platformOf(url));
  if (platform !== "instagram" && platform !== "tiktok") return { error: `platform unclear for ${url}` };
  const row = {
    post_url: url, platform, posted_on: day(f.date), views: int(f.views), reach: int(f.reach), likes: int(f.likes), comments: int(f.comments),
    saves: platform === "tiktok" ? null : int(f.saves), shares: int(f.shares),
    view_rate_3s: platform === "instagram" ? pct(f.view_rate_3s) : null, avg_watch_s: num(f.avg_watch_s),
    skip_rate: null, full_watch_rate: platform === "tiktok" ? num(f.full_watch_rate) : null, for_you_share: platform === "tiktok" ? num(f.for_you_share) : null,
    impression_sources: null, pulled_at: pulledAt,
  };
  return { row };
}

export function normaliseFile(input, pulledAt = new Date().toISOString()) {
  const list = Array.isArray(input) ? input : Array.isArray(input?.rows) ? input.rows : [];
  const rows = new Map(), errors = [];
  list.forEach((r, i) => {
    const out = normaliseRow(r, pulledAt);
    if (out.error) return errors.push(`row ${i + 1}: ${out.error}`);
    rows.set(postKey(out.row.post_url), out.row);
  });
  return { rows: [...rows.values()], errors };
}

export function linkIndex(cards) {
  const idx = new Map();
  for (const card of cards || []) {
    const sch = card && card.schedule && typeof card.schedule === "object" ? card.schedule : {};
    for (const [platform, d] of Object.entries(sch)) {
      const k = d && typeof d === "object" ? postKey(d.url) : null;
      if (k) (idx.get(k) || idx.set(k, []).get(k)).push({ card, platform });
    }
  }
  return idx;
}
export function matchRows(rows, cards) {
  const idx = linkIndex(cards);
  const matched = [], unmatched = [], ambiguous = [];
  for (const row of rows) {
    const hits = idx.get(postKey(row.post_url)) || [];
    const ids = new Set(hits.map((h) => h.card.id ?? h.card.studio_id));
    if (!hits.length) unmatched.push(row);
    else if (ids.size > 1) ambiguous.push({ row, cards: hits.map((h) => h.card) });
    else matched.push({ row, card: hits[0].card, platform: hits[0].platform });
  }
  return { matched, unmatched, ambiguous };
}

export function withPostedLink(schedule, platform, url) {
  const sch = schedule && typeof schedule === "object" ? schedule : {};
  return { ...sch, [platform]: { ...(sch[platform] && typeof sch[platform] === "object" ? sch[platform] : {}), url, status: "posted" } };
}

const fmt = (r) => `${r.platform} ${r.post_url} · ${r.views ?? "?"} views${r.posted_on ? " · posted " + r.posted_on : ""}`;
export function describeMatch({ matched, unmatched, ambiguous }) {
  const lines = [];
  for (const m of matched) lines.push(`MATCH    ${m.card.studio_id || m.card.id} (${m.card.title || "untitled"}) ← ${fmt(m.row)}`);
  for (const u of unmatched) lines.push(`UNLINKED ${fmt(u)}\n         link it: node --no-warnings scripts/content-results.mjs link --card <studio_id> --platform ${u.platform} --url ${u.post_url} --apply`);
  for (const a of ambiguous) lines.push(`AMBIGUOUS ${fmt(a.row)} is linked on ${a.cards.map((c) => c.studio_id || c.id).join(", ")}`);
  return lines;
}
