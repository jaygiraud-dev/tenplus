
import { stageOf } from "./contentCards.js";
import { needsApproval, approvalOf } from "./contentIdeas.js";
import { shownDate } from "./contentView.js";
import { postKey } from "./contentView.js";
import { medianOf, ymd, dayShift } from "./digital.js";

export const TEST_DEFAULT = {
  name: "3-week test", start: "2026-12-07", end: "2026-12-27", review: "2026-12-28", videos: 9,
  ig_median: 1000, swipe_under40: 5, ig_shares: 6, tt_median: 450, yt_median: 1000, followers_week: 20,
};
const num = (v) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) ? n : null; };
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(ymd(v));
const daysBetween = (a, b) => Math.round((Date.parse(ymd(b) + "T00:00:00Z") - Date.parse(ymd(a) + "T00:00:00Z")) / 86400000);
const fmtDay = (d) => (isDay(d) ? new Date(ymd(d) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const wkday = (d) => new Date(ymd(d) + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

export function testOf(sections = []) {
  const t = (sections || []).find((s) => s?.key === "cadence")?.targets?.test;
  const o = t && typeof t === "object" ? t : {};
  const out = { ...TEST_DEFAULT };
  for (const k of ["name"]) if (typeof o[k] === "string" && o[k].trim()) out[k] = o[k].trim();
  for (const k of ["start", "end", "review"]) if (isDay(o[k])) out[k] = ymd(o[k]);
  for (const k of ["videos", "ig_median", "swipe_under40", "ig_shares", "tt_median", "yt_median", "followers_week"]) if (num(o[k]) != null && num(o[k]) >= 0) out[k] = num(o[k]);
  return out;
}

export function phaseOf(test, today) {
  const t = ymd(today), len = daysBetween(test.start, test.end) + 1;
  if (t < test.start) { const n = daysBetween(t, test.start); return { phase: "before", len, text: `Starts ${wkday(test.start)} ${fmtDay(test.start)} · in ${n} day${n === 1 ? "" : "s"}`, progress: 0 }; }
  if (t <= test.end) { const n = daysBetween(test.start, t) + 1; return { phase: "during", len, day: n, text: `Day ${n} of ${len}`, progress: n / len }; }
  if (t <= test.review) return { phase: "review", len, text: `Finished · review ${wkday(test.review)} ${fmtDay(test.review)}`, progress: 1 };
  return { phase: "after", len, text: `Ended ${fmtDay(test.end)} · reviewed ${fmtDay(test.review)}`, progress: 1 };
}

export function windowOf(test, today) {
  const y = dayShift(ymd(today), -1);
  if (ymd(today) <= test.start) return { from: dayShift(ymd(today), -14), to: y, baseline: true, label: "Last 14 days, before the test" };
  const to = y < test.end ? y : test.end;
  return { from: test.start, to, baseline: false, label: `Test so far (${fmtDay(test.start)} to ${fmtDay(to)})` };
}

const latestByPost = (results = []) => {
  const m = new Map();
  for (const r of results || []) { const k = postKey(r?.post_url); if (k && (!m.has(k) || String(r.pulled_at || "") > String(m.get(k).pulled_at || ""))) m.set(k, r); }
  return [...m.values()];
};
const inWin = (d, w) => isDay(d) && ymd(d) >= w.from && ymd(d) <= w.to;
const pct = (v) => { const n = num(v); return n == null ? null : n <= 1 ? n * 100 : n; };
const round = (n, k = 0) => (n == null ? null : Math.round(n * 10 ** k) / 10 ** k);

export function outcomes({ test, social = [], results = [], today = new Date().toISOString() } = {}) {
  const w = windowOf(test, today);
  const weeks = Math.max(1, (daysBetween(w.from, w.to) + 1) / 7);
  const posts = latestByPost(results).filter((r) => inWin(r.posted_on, w));
  const plat = (p) => posts.filter((r) => r.platform === p);
  const medianViews = (p) => { const v = plat(p).map((r) => num(r.views)).filter((x) => x != null); return v.length ? medianOf(v) : null; };
  const soc = (p) => (social || []).filter((r) => r.platform === p && inWin(r.day, w));
  const sum = (rows, col) => { const v = rows.map((r) => num(r[col])).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };

  const ig = plat("instagram");
  const skips = ig.map((r) => pct(r.skip_rate)).filter((x) => x != null);
  const igSoc = soc("instagram").filter((r) => num(r.views) != null && num(r.shares) != null);
  const igViews = sum(igSoc, "views"), igShares = sum(igSoc, "shares");
  const yt = soc("youtube"), ytViews = sum(yt, "views"), ytPosts = sum(yt, "posts");
  const allSoc = (social || []).filter((r) => inWin(r.day, w));
  const gained = sum(allSoc, "followers_gained");

  const row = (o) => {
    const waiting = o.now == null;
    const now = waiting ? null : o.now;
    const status = waiting ? "waiting" : now >= o.target ? "on" : "behind";
    return { unit: "", ...o, now, status, text: waiting ? "Waiting for numbers" : `${Number(now).toLocaleString("en-US")}${o.unit || ""}${o.of != null ? ` of ${o.of}` : ""}` };
  };
  return {
    window: w,
    rows: [
      row({ key: "ig_median", label: "Instagram views, middle post", now: round(medianViews("instagram")), target: test.ig_median, how: "The median views of reels posted in the window." }),
      row({ key: "swipe", label: "Reels kept past the swipe (under 40% swipe away)", now: skips.length ? skips.filter((s) => s < 40).length : null, of: skips.length || null, target: test.swipe_under40, unit: "", how: `How many reels had fewer than 40% swipe away. The goal is ${test.swipe_under40} of the ${test.videos}.` }),
      row({ key: "ig_shares", label: "Instagram shares per 1,000 views", now: igViews ? round((igShares / igViews) * 1000, 1) : null, target: test.ig_shares, how: "Shares divided by views, from the Friday numbers pull." }),
      row({ key: "tt_median", label: "TikTok views, middle post", now: round(medianViews("tiktok")), target: test.tt_median, how: "The median views of TikToks posted in the window." }),
      row({ key: "yt_median", label: "YouTube views per Short", now: ytPosts ? round(ytViews / ytPosts) : null, target: test.yt_median, how: "YouTube views divided by Shorts posted, from the Friday numbers pull." }),
      row({ key: "followers", label: "New followers a week, all accounts", now: gained != null ? round(gained / weeks) : null, target: test.followers_week, how: "Followers gained across Instagram, TikTok and YouTube, per week." }),
    ],
  };
}

export function freshness({ social = [], results = [], today = new Date().toISOString() } = {}) {
  const lastSocial = (social || []).map((r) => ymd(r.day)).filter(isDay).sort().pop() || null;
  const lastResult = (results || []).map((r) => ymd(r.pulled_at)).filter(isDay).sort().pop() || null;
  const newest = [lastSocial, lastResult].filter(Boolean).sort().pop() || null;
  const age = newest ? daysBetween(newest, today) : null;
  return { lastSocial, lastResult, newest, stale: age == null || age > 8, text: newest ? `Numbers through ${fmtDay(newest)}` : "No numbers pulled yet" };
}

export function pace({ test, cards = [], today = new Date().toISOString() } = {}) {
  const t = ymd(today);
  const inTest = (cards || []).filter((c) => c && !c.archived && (c.plan?.role === "jab" || c.plan?.role === "hook") && inWin(shownDate(c), { from: test.start, to: test.end }));
  const posted = inTest.filter((c) => ["Posted", "Scored"].includes(stageOf(c, c.versions || []))).length;
  const len = daysBetween(test.start, test.end) + 1;
  const due = t < test.start ? 0 : t > test.end ? test.videos : Math.floor((test.videos * (daysBetween(test.start, t) + 1)) / len);
  const jabs = inTest.filter((c) => c.plan?.role === "jab").length, hooks = inTest.filter((c) => c.plan?.role === "hook").length;
  return { planned: inTest.length, posted, due, jabs, hooks, behind: posted < due, text: `${posted} of ${test.videos} posted` };
}

export function nextMoves({ cards = [], today = new Date().toISOString(), test } = {}) {
  const t = ymd(today), horizon = dayShift(t, 14);
  const live = (cards || []).filter((c) => c && !c.archived && !c.deleted_at);
  const dated = (c) => shownDate(c);
  const soon = (c) => { const d = dated(c); return isDay(d) && d >= dayShift(t, -3) && d <= horizon; };
  const stage = (c) => stageOf(c, c.versions || []);
  const item = (c) => ({ id: c.id, title: c.title || "Untitled", day: dated(c), when: dated(c) ? `${wkday(dated(c))} ${fmtDay(dated(c))}` : "" });
  const byDay = (a, b) => String(dated(a) || "9").localeCompare(String(dated(b) || "9"));
  const out = [];
  const waiting = live.filter((c) => needsApproval(c) && soon(c)).sort(byDay);
  if (waiting.length) out.push({ key: "yes", verb: "Say yes or no", text: `${waiting.length} idea${waiting.length === 1 ? "" : "s"} waiting for your yes`, go: "ideas", items: waiting.map(item) });
  const toFilm = live.filter((c) => soon(c) && approvalOf(c)?.state === "yes" && ["Idea", "Scripting", "Shot Plan"].includes(stage(c))).sort(byDay);
  if (toFilm.length) out.push({ key: "film", verb: "Film", text: `${toFilm.length} post${toFilm.length === 1 ? "" : "s"} to film`, go: "week", items: toFilm.map(item) });
  const toPost = live.filter((c) => stage(c) === "Build" && isDay(dated(c)) && dated(c) <= dayShift(t, 7)).sort(byDay);
  if (toPost.length) out.push({ key: "post", verb: "Watch and post", text: `${toPost.length} cut${toPost.length === 1 ? "" : "s"} ready to watch and post`, go: "board", items: toPost.map(item) });
  const dow = new Date(t + "T12:00:00Z").getUTCDay();
  if (test && t >= test.start && t <= test.review && dow === 5) out.push({ key: "insights", verb: "Send", text: "Send this week's insight screenshots (follows, profile visits, retention) for the 3 posts", go: null, items: [] });
  if (test && t >= test.end && t <= test.review) out.push({ key: "review", verb: "Review", text: `Review the test on ${wkday(test.review)} ${fmtDay(test.review)}: keep, change or drop`, go: null, items: [] });
  return out;
}

export function sectionSummary(body = "") {
  const first = String(body || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  const bold = first.match(/^\*\*(.+?)\*\*/);
  const text = (bold ? bold[1] : first).replace(/^[-*]\s+/, "").replace(/\*\*/g, "");
  const s = text.match(/^(.+?[.!?])(\s|$)/);
  const out = (s ? s[1] : text).trim();
  return out.length > 160 ? out.slice(0, 159).trimEnd() + "…" : out;
}
