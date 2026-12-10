
import { periodCompare, socialThrough, bestPosts, medianOf, yesterday, dayShift, ymd, WEEK } from "./digital.js";
import { postKey } from "./contentView.js";

export const NO_NUMBERS = "No numbers yet — pulled in the Friday review";

export const METRICS = [
  { key: "shares_per_1k", label: "Shares per 1,000 views", unit: "" },
  { key: "follows_per_1k", label: "Follows per 1,000 views", unit: "" },
  { key: "hold_3s", label: "Viewers past 3 seconds", unit: "%" },
  { key: "views_median", label: "Median views", unit: "" },
  { key: "comments_per_1k", label: "Comments per 1,000 views", unit: "" },
  { key: "saves_per_1k", label: "Saves per 1,000 views", unit: "" },
];
export const METRIC_KEYS = METRICS.map((m) => m.key);
export const metricLabel = (k) => METRICS.find((m) => m.key === k)?.label || k;
export const STATUSES = [
  { key: "testing", label: "Testing" }, { key: "keep", label: "Keep" }, { key: "change", label: "Change" }, { key: "drop", label: "Drop" },
];
export const STATUS_KEYS = STATUSES.map((s) => s.key);
export const SECTION_KEYS = ["story", "accounts", "formats", "cadence", "rules", "timeline", "stop"];
export const TARGETS_SECTION = "cadence";

export const DEFAULT_TARGETS = { shares_per_1k: { instagram: 5, tiktok: 3 }, follows_per_1k: 5, hold_3s: 65, posts_per_week: 4 };
const posNum = (v) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) ? n : null; };
export function targetsOf(sections = []) {
  const t = (sections || []).find((s) => s?.key === TARGETS_SECTION)?.targets;
  const o = t && typeof t === "object" ? t : {};
  const sh = o.shares_per_1k && typeof o.shares_per_1k === "object" ? o.shares_per_1k : {};
  return {
    shares_per_1k: { instagram: posNum(sh.instagram) ?? DEFAULT_TARGETS.shares_per_1k.instagram, tiktok: posNum(sh.tiktok) ?? DEFAULT_TARGETS.shares_per_1k.tiktok },
    follows_per_1k: posNum(o.follows_per_1k) ?? DEFAULT_TARGETS.follows_per_1k,
    hold_3s: posNum(o.hold_3s) ?? DEFAULT_TARGETS.hold_3s,
    posts_per_week: posNum(o.posts_per_week) ?? DEFAULT_TARGETS.posts_per_week,
  };
}
export function withTarget(sections, path, value) {
  const t = JSON.parse(JSON.stringify(targetsOf(sections)));
  const wk = (sections || []).find((s) => s?.key === TARGETS_SECTION)?.targets?.week;
  if (wk !== undefined) t.week = JSON.parse(JSON.stringify(wk));
  const ts = (sections || []).find((s) => s?.key === TARGETS_SECTION)?.targets?.test;
  if (ts !== undefined) t.test = JSON.parse(JSON.stringify(ts));
  const [a, b] = String(path).split(".");
  const n = posNum(value);
  if (n == null || n < 0) return t;
  if (b) t[a] = { ...(t[a] || {}), [b]: n }; else t[a] = n;
  return t;
}

export function whoLabel(x) {
  const s = String(x || "").trim();
  if (!s) return "someone";
  const l = s.toLowerCase();
  if (l === "claude") return "Claude";
  if (l === "seed") return "the starting plan";
  if (l === "the os") return "the OS";
  const local = l.split("@")[0];
  if (local.startsWith("dylan")) return "Dylan";
  if (local.startsWith("hendra")) return "Hendra";
  return local.replace(/^./, (c) => c.toUpperCase());
}
export const lastChanged = (row) => (row?.updated_at ? `Last changed ${dayText(row.updated_at)} by ${whoLabel(row.updated_by)}` : "");
export function dayText(v) {
  const d = ymd(v);
  if (!d) return "";
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function blocks(body) {
  const out = [];
  let cur = null;
  for (const raw of String(body || "").split("\n")) {
    const line = raw.trim();
    if (!line) { cur = null; continue; }
    const ul = line.match(/^[-*]\s+(.*)$/), ol = line.match(/^\d+[.)]\s+(.*)$/);
    const type = ul ? "ul" : ol ? "ol" : "p";
    const text = ul ? ul[1] : ol ? ol[1] : line;
    if (type === "p") { out.push({ type: "p", text }); cur = null; continue; }
    if (!cur || cur.type !== type) { cur = { type, items: [] }; out.push(cur); }
    cur.items.push(text);
  }
  return out;
}

const day = (v) => { const s = ymd(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
export function normExperiment(input = {}) {
  const errors = [];
  const name = String(input.name || "").trim();
  if (!name) errors.push("a name");
  const metric = input.metric == null || input.metric === "" ? "shares_per_1k" : String(input.metric);
  if (!METRIC_KEYS.includes(metric)) errors.push(`metric must be one of ${METRIC_KEYS.join(", ")}`);
  const status = input.status == null || input.status === "" ? "testing" : String(input.status);
  if (!STATUS_KEYS.includes(status)) errors.push(`status must be one of ${STATUS_KEYS.join(", ")}`);
  const start_on = input.start_on ? day(input.start_on) : null, end_on = input.end_on ? day(input.end_on) : null;
  if (input.start_on && !start_on) errors.push("start as YYYY-MM-DD");
  if (input.end_on && !end_on) errors.push("end as YYYY-MM-DD");
  if (start_on && end_on && end_on < start_on) errors.push("end after start");
  const target = input.target === "" || input.target == null ? null : posNum(input.target);
  const result_value = input.result_value === "" || input.result_value == null ? null : posNum(input.result_value);
  return { errors, row: { name, hypothesis: String(input.hypothesis || "").trim(), format: String(input.format || "").trim(), start_on, end_on, metric, target, result_value, result_note: String(input.result_note || "").trim(), status } };
}

export function decideFlags(experiments = [], today = new Date().toISOString()) {
  const t = ymd(today);
  return (experiments || []).filter((e) => e && e.status === "testing" && day(e.end_on) && day(e.end_on) < t && ymd(e.flag_dismissed_for) !== ymd(e.end_on))
    .sort((a, b) => (ymd(a.end_on) < ymd(b.end_on) ? -1 : 1))
    .map((e) => ({ id: e.id, name: e.name, end_on: ymd(e.end_on), days: Math.round((Date.parse(t + "T00:00:00Z") - Date.parse(ymd(e.end_on) + "T00:00:00Z")) / 86400000), text: `Decide: keep, change or drop "${e.name}"` }));
}
export function runLabel(e, today = new Date().toISOString()) {
  const t = ymd(today), s = day(e?.start_on), n = day(e?.end_on);
  const d = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  if (!n) return s ? `Started ${dayText(s)}` : "";
  if (s && t < s) return `Starts ${dayText(s)}`;
  if (t > n) return e.status === "testing" ? `Ended ${d(n, t)} day${d(n, t) === 1 ? "" : "s"} ago` : `Ended ${dayText(n)}`;
  return s ? `Day ${d(s, t) + 1} of ${d(s, n) + 1}` : `Ends ${dayText(n)}`;
}
export const hitTarget = (e) => (e?.result_value == null || e?.target == null ? null : Number(e.result_value) >= Number(e.target));

const round1 = (n) => Math.round(n * 10) / 10;
const rate = (a, b) => (b > 0 && a != null ? (a / b) * 1000 : null);
function paired(rows, p, cols, { today, through }) {
  const pr = (rows || []).filter((r) => r.platform === p);
  const both = (r) => cols.every((c) => r[c] != null && r[c] !== "");
  const sum = (col) => periodCompare(pr, { today, days: WEEK, end: through, get: (r) => (both(r) ? r[col] : null) }).now;
  return Object.fromEntries(cols.map((c) => [c, sum(c)]));
}
export function postsThisWeek({ social = [], results = [], today = new Date().toISOString() } = {}) {
  const through = socialThrough(social, today);
  const to = yesterday(today), from = dayShift(to, -(WEEK - 1));
  const latest = new Map();
  for (const r of results || []) { const k = postKey(r?.post_url); if (k && (!latest.has(k) || String(r.pulled_at || "") > String(latest.get(k).pulled_at || ""))) latest.set(k, r); }
  const out = {};
  for (const p of ["instagram", "tiktok"]) {
    const fromSocial = periodCompare((social || []).filter((r) => r.platform === p), { today, days: WEEK, end: through, get: (r) => r.posts }).now;
    const posted = [...latest.values()].filter((r) => r.platform === p && ymd(r.posted_on) >= from && ymd(r.posted_on) <= to).length;
    const hasResults = [...latest.values()].some((r) => r.platform === p);
    const counts = [fromSocial, hasResults ? posted : null].filter((x) => x != null);
    out[p] = counts.length ? Math.max(...counts) : null;
  }
  return out;
}
export function holdThisWeek(results = [], today = new Date().toISOString()) {
  const to = yesterday(today), from = dayShift(to, -(WEEK - 1));
  const latest = new Map();
  for (const r of results || []) { const k = postKey(r?.post_url); if (k && (!latest.has(k) || String(r.pulled_at || "") > String(latest.get(k).pulled_at || ""))) latest.set(k, r); }
  const rates = [...latest.values()].filter((r) => r.view_rate_3s != null && ymd(r.posted_on) >= from && ymd(r.posted_on) <= to)
    .map((r) => Number(r.view_rate_3s)).filter(Number.isFinite).map((v) => (v <= 1 ? v * 100 : v));
  return rates.length ? medianOf(rates) : null;
}

export function weeklyTiles({ social = [], results = [], cards = [], sections = [], today = new Date().toISOString() } = {}) {
  const t = targetsOf(sections);
  const through = socialThrough(social, today);
  const ctx = { today, through };
  const tile = (o) => {
    const waiting = o.value == null;
    const value = waiting ? null : round1(o.value);
    const tone = waiting || o.target == null ? null : value >= o.target ? "teal" : "amber";
    return { unit: "", target: null, ...o, value, waiting, tone, sub: waiting ? NO_NUMBERS : o.target != null ? `Target ${o.target}${o.unit || ""}` : o.sub || "" };
  };
  const out = [];
  for (const p of ["instagram", "tiktok"]) {
    const s = paired(social, p, ["views", "shares"], ctx);
    out.push(tile({ key: `shares_${p}`, label: `Shares per 1,000 views · ${p === "instagram" ? "Instagram" : "TikTok"}`, value: rate(s.shares, s.views), target: t.shares_per_1k[p], targetPath: `shares_per_1k.${p}`, metric: "shares_per_1k" }));
  }
  const f = ["instagram", "tiktok"].map((p) => paired(social, p, ["views", "followers_gained"], ctx));
  const fv = f.reduce((s, x) => s + (x.views || 0), 0), fg = f.reduce((s, x) => s + (x.followers_gained || 0), 0);
  out.push(tile({ key: "follows", label: "Follows per 1,000 views", value: f.some((x) => x.views != null) ? rate(fg, fv) : null, target: t.follows_per_1k, targetPath: "follows_per_1k", metric: "follows_per_1k" }));
  out.push(tile({ key: "hold", label: "Viewers past 3 seconds", value: holdThisWeek(results, today), unit: "%", target: t.hold_3s, targetPath: "hold_3s", metric: "hold_3s" }));
  const posts = postsThisWeek({ social, results, today });
  for (const p of ["instagram", "tiktok"]) out.push(tile({ key: `posts_${p}`, label: `Posts this week · ${p === "instagram" ? "Instagram" : "TikTok"}`, value: posts[p], target: t.posts_per_week, targetPath: "posts_per_week" }));
  const best = bestPosts(results, { today, cards, limit: Infinity, days: WEEK });
  const have = best.byViews.length > 0;
  out.push(tile({ key: "x2", label: "Posts at 2x the median", value: have ? best.byViews.filter((x) => x.vsUsual >= 2).length : null, sub: "Views against that platform's usual post" }));
  out.push(tile({ key: "x10", label: "Posts at 10x the median", value: have ? best.byViews.filter((x) => x.vsUsual >= 10).length : null, sub: "Views against that platform's usual post" }));
  return { through, tiles: out, targets: t };
}

const IGNORE = new Set(["updated_at", "updated_by", "change_why", "flag_dismissed_for", "created_at"]);
export function changedKeys(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((k) => !IGNORE.has(k) && JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null)).sort();
}
export function logEntry({ kind, ref, name, by = "claude", why = null, before = null, after = null, at = new Date().toISOString() } = {}) {
  const keys = before == null ? [] : changedKeys(before, after);
  return {
    at, kind, ref: String(ref), ref_name: name || null, changed_by: by,
    summary: before == null ? "Added" : after == null ? "Deleted" : keys.length ? "Changed " + keys.join(", ") : "No change",
    why: why ? String(why) : null,
  };
}
export const logLine = (l) => `${dayText(l.at)} · ${whoLabel(l.changed_by)} · ${l.ref_name || l.ref}: ${String(l.summary || "").replace(/^Changed /, "changed ").replace(/^Added$/, "added").replace(/^Deleted$/, "deleted")}${l.why ? " — " + l.why : ""}`;

const fmtVal = (tile) => (tile.waiting ? NO_NUMBERS : `${tile.value}${tile.unit || ""}${tile.target != null ? ` (target ${tile.target}${tile.unit || ""})` : ""}`);
export function showText({ sections = [], experiments = [], weekly = null, log = [], today = new Date().toISOString(), logLimit = 8 } = {}) {
  const L = [];
  L.push(`CONTENT PLAN as of ${ymd(today)}`, "");
  for (const s of [...(sections || [])].sort((a, b) => (a.sort || 0) - (b.sort || 0))) {
    L.push(`## ${s.title} [${s.key}]  (${lastChanged(s) || "never changed"})`, String(s.body || "").trim() || "(empty)", "");
  }
  L.push("## Experiments");
  if (!(experiments || []).length) L.push("None yet.");
  for (const e of experiments || []) {
    L.push(`- ${e.name} [${e.id}] ${String(e.status || "").toUpperCase()} · ${metricLabel(e.metric)}${e.target != null ? `, target ${e.target}` : ""} · ${e.start_on || "?"} to ${e.end_on || "?"} · ${runLabel(e, today)}`);
    if (e.hypothesis) L.push(`    Testing: ${e.hypothesis}`);
    if (e.format) L.push(`    Format: ${e.format}`);
    if (e.result_value != null || e.result_note) L.push(`    Result: ${e.result_value ?? "?"}${e.result_note ? " — " + e.result_note : ""}`);
  }
  for (const f of decideFlags(experiments, today)) L.push(`  ! ${f.text} (ended ${f.end_on})`);
  L.push("", "## This week vs the plan" + (weekly?.through ? ` (social numbers through ${weekly.through})` : ""));
  for (const tl of weekly?.tiles || []) L.push(`- ${tl.label}: ${fmtVal(tl)}`);
  if (!(weekly?.tiles || []).length) L.push(NO_NUMBERS);
  L.push("", `## Recent changes (last ${logLimit})`);
  if (!(log || []).length) L.push("None yet.");
  for (const l of (log || []).slice(0, logLimit)) L.push("- " + logLine(l));
  return L.join("\n");
}
