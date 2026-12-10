import { BTS_REMINDER } from "./btsPhotos.js";
import { coverShotOf, hasCoverShot, coverDefinition } from "./coverShot.js";
import { slotPassed, isTextPost, isCarousel, weekStartOf, stageOf, isOneLiner, oneLinerColumn } from "./contentCards.js";
import { liveHooks } from "./trialHooks.js";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
export const isHttp = (u) => typeof u === "string" && /^https?:\/\//i.test(u);

export function downloadHref(src, name) {
  if (!isHttp(src)) return null;
  if (!/\/storage\/v1\/object\/public\//.test(src)) return src;
  const clean = String(name || "").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-");
  return src + (src.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(clean || "");
}
export function cutFileName(card, ver) {
  const base = String(card?.title || card?.studio_id || card?.id || "tenplus").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "tenplus";
  const label = String(ver?.label || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const ext = (String(ver?.src || ver?.storage_path || "").split("?")[0].match(/\.(mp4|mov|m4v|webm)$/i) || [, "mp4"])[1].toLowerCase();
  return `${base}${label ? "-" + label : ""}.${ext}`;
}
export const PLATFORMS = ["instagram", "tiktok", "youtube", "linkedin"];
export const PLATFORM_NAME = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn" };
export const BUCKET = "content-media";

const WALL = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n) => String(n).padStart(2, "0");
export function parseWhen(v) {
  if (typeof v !== "string" || !v.trim()) return null;
  const m = v.trim().match(WALL);
  if (m) return { day: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] != null ? `${pad(m[4])}:${m[5]}` : null };
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
export const dayLabel = (day) => {
  const m = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
export const timeLabel = (hhmm) => {
  if (!hhmm) return "";
  let [h, m] = hhmm.split(":").map(Number);
  const ap = h >= 12 ? "pm" : "am"; h = h % 12 || 12;
  return `${h}:${pad(m)}${ap}`;
};
export const whenLabel = (v) => { const p = parseWhen(v); return p ? dayLabel(p.day) + (p.time ? " · " + timeLabel(p.time) : "") : ""; };

export const postedAtOf = (d) => (isObj(d) ? d.posted_at || (d.status === "posted" || (typeof d.url === "string" && d.url.trim()) ? d.when : null) || null : null);
export function scheduleRows(card, now = new Date()) {
  const sch = isObj(card?.schedule) ? card.schedule : {};
  const dests = (card?.destinations || []).map((d) => d.platform);
  return PLATFORMS.filter((p) => sch[p] || dests.includes(p)).map((p) => {
    const d = isObj(sch[p]) ? sch[p] : {};
    const url = typeof d.url === "string" && d.url.trim() ? d.url.trim() : null;
    const posted = d.status === "posted" || !!url || !!d.posted_at;
    const state = posted ? "posted" : d.status === "scheduled" ? "scheduled" : "none";
    const passed = state === "scheduled" && slotPassed(d.when, now);
    return { platform: p, name: PLATFORM_NAME[p], state, passed, at: posted ? postedAtOf(d) : d.when || null, url, note: d.note || null, mode: d.mode || null };
  });
}

export function weekStatus(card, today) {
  const rows = scheduleRows(card);
  const out = rows.filter((r) => r.state === "posted");
  if (out.length && out.length === rows.length) return { state: "posted", label: "Posted", left: [] };
  const left = rows.filter((r) => r.state !== "posted").map((r) => r.name);
  if (out.length) return { state: "part", label: `Posted on ${out.map((r) => r.name).join(" · ")}`, left };
  if (rows.some((r) => r.state === "scheduled")) return { state: "scheduled", label: "Scheduled", left };
  const day = shownDate(card);
  if (day && today && day < today) return { state: "late", label: "Not out yet", left };
  return { state: "todo", label: "To post", left };
}

const addDays = (day, n) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function scheduleEntries(cards) {
  const out = [];
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    const by = new Map();
    const put = (day, time, platform, state) => {
      if (!day) return;
      const e = by.get(day) || { card, day, time: null, platforms: [], state };
      if (time && (!e.time || time < e.time)) e.time = time;
      if (platform && !e.platforms.includes(platform)) e.platforms.push(platform);
      if (state === "queued" && e.state === "posted") e.state = "queued";
      by.set(day, e);
    };
    for (const r of scheduleRows(card)) {
      if (r.state === "none") continue;
      const w = parseWhen(r.at) || parseWhen(card.publish_date);
      put(w?.day, w?.time, r.platform, r.state === "posted" ? "posted" : "queued");
    }
    if (!by.size) {
      const w = parseWhen(card.publish_date);
      const plats = (card.destinations || []).map((d) => d.platform);
      if (w) { put(w.day, null, null, "draft"); by.get(w.day).platforms = plats; }
      else out.push({ card, day: null, time: null, platforms: plats, state: "draft" });
    }
    out.push(...by.values());
  }
  return out;
}
export function scheduleDays(cards, today) {
  const all = scheduleEntries(cards);
  const from = addDays(today, -14);
  const group = (list, dir) => {
    const m = new Map();
    for (const e of list) (m.get(e.day) || m.set(e.day, []).get(e.day)).push(e);
    return [...m.entries()].sort((a, b) => dir * a[0].localeCompare(b[0])).map(([day, items]) => ({ day, items: items.sort((a, b) => (a.time || "99").localeCompare(b.time || "99") || String(a.card.title).localeCompare(String(b.card.title))) }));
  };
  return {
    ahead: group(all.filter((e) => e.day && e.day >= today), 1),
    past: group(all.filter((e) => e.day && e.day < today && e.day >= from), -1),
    undated: all.filter((e) => !e.day),
  };
}

export const NUMBERS = [
  ["views", "Views", (v) => v.toLocaleString("en-US")],
  ["reach", "Reach", (v) => v.toLocaleString("en-US")],
  ["likes", "Likes", (v) => v.toLocaleString("en-US")],
  ["comments", "Comments", (v) => v.toLocaleString("en-US")],
  ["saves", "Saves", (v) => v.toLocaleString("en-US")],
  ["shares", "Shares", (v) => v.toLocaleString("en-US")],
  ["view_rate_3s_pct", "3-second rate", (v) => `${+v.toFixed(1)}%`],
  ["avg_watch_s", "Average watch", (v) => `${+v.toFixed(1)}s`],
];
export function resultNumbers(result) {
  const r = isObj(result) ? result : {};
  return NUMBERS.map(([key, label, fmt]) => ({ key, label, value: Number.isFinite(+r[key]) && r[key] !== null && r[key] !== "" ? fmt(+r[key]) : null }));
}
export function postKey(u) {
  if (!isHttp(u)) return null;
  return u.trim().split(/[?#]/)[0].replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase();
}
export function fromLive(r) {
  return {
    platform: r.platform || null, posted: r.posted_on || null, url: r.post_url || null, pulled_at: r.pulled_at || null,
    source: "Metricool", views: r.views, reach: r.reach, likes: r.likes, comments: r.comments, saves: r.saves, shares: r.shares,
    view_rate_3s_pct: r.view_rate_3s, avg_watch_s: r.avg_watch_s,
  };
}
export function resultsOf(card) {
  const live = Array.isArray(card?.liveResults) ? card.liveResults.map(fromLive) : [];
  if (live.length) return live.sort((a, b) => String(a.platform).localeCompare(String(b.platform)));
  return isObj(card?.verdict) && isObj(card.verdict.result) ? [card.verdict.result] : [];
}
export function resultOf(card) {
  const all = resultsOf(card);
  return all.length ? all.reduce((best, r) => ((+r.views || 0) > (+best.views || 0) ? r : best), all[0]) : null;
}
export function lastPostedDay(card) {
  const days = scheduleRows(card).filter((r) => r.state === "posted").map((r) => parseWhen(r.at)?.day).filter(Boolean).sort();
  return days.length ? days[days.length - 1] : null;
}
export function resultRows(cards) {
  const rows = [];
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    const result = resultOf(card);
    const posted = scheduleRows(card).filter((r) => r.state === "posted");
    if (!result && !posted.length) continue;
    const days = posted.map((r) => parseWhen(r.at)?.day).filter(Boolean).sort();
    const day = (result?.posted && parseWhen(String(result.posted))?.day) || days[0] || null;
    rows.push({ card, result, scored: !!result, posted: day, url: (result && isHttp(result.url) && result.url) || posted.find((r) => isHttp(r.url))?.url || null, numbers: resultNumbers(result) });
  }
  return rows.sort((a, b) => (b.scored - a.scored) || String(b.posted || "").localeCompare(String(a.posted || "")));
}

export const cutCards = (cards) => (cards || []).filter((c) => c && c.archived);

export function mediaPaths(cards) {
  const set = new Set();
  for (const c of cards || []) {
    if (isObj(c.cover) && c.cover.storage_path) set.add(c.cover.storage_path);
    for (const v of c.versions || []) { if (v.storage_path) set.add(v.storage_path); if (v.poster_path) set.add(v.poster_path); }
  }
  return [...set];
}
const srcOf = (url, path, signed) => (isHttp(url) ? url : path && signed && signed[path]) || null;
export const isBlobUrl = (u) => typeof u === "string" && /(^|\/)_blob\//.test(u.trim());
const FILE_RE = /[\w.()+-]+\.(?:mp4|mov|m4v)\b/i;
export function expectedFile(card, version, index = 0) {
  const full = card?.studio_extra?.files?.full;
  const name = typeof full === "string" ? (full.match(FILE_RE) || [])[0] || null : null;
  const own = String(version?.label || "").match(FILE_RE)?.[0];
  if (own) return own;
  if (!name) return null;
  if (index === 0) return name;
  const lv = String(version?.label || "").match(/^\s*(v\d+[a-z]?)\b/i)?.[1];
  return lv && /-v\d+[a-z]?(?=\.)/i.test(name) ? name.replace(/-v\d+[a-z]?(?=\.)/i, "-" + lv.toLowerCase()) : null;
}
export function attachMedia(cards, signed) {
  return (cards || []).map((c) => ({
    ...c,
    coverSrc: isObj(c.cover) ? srcOf(c.cover.url, c.cover.storage_path, signed) : null,
    versions: (c.versions || []).map((v, i) => {
      const src = srcOf(v.url, v.storage_path, signed);
      const needsUpload = !src && isBlobUrl(v.url) && !v.storage_path;
      return { ...v, src, posterSrc: srcOf(v.poster, v.poster_path, signed), needsUpload, expects: needsUpload ? expectedFile(c, v, i) : null };
    }),
  }));
}
export const needsReupload = (card) => (card?.versions || []).filter((v) => v.needsUpload).map((v) => ({ label: v.label || null, expects: v.expects || null }));
export const imageOf = (card) => card?.coverSrc || (card?.versions || []).map((v) => v.posterSrc).find(Boolean) || null;
export const latestCut = (card) => (card?.versions || [])[0] || null;

export const referenceLines = (ref) => {
  if (!isObj(ref) || !(ref.url || ref.creator)) return null;
  const views = ref.views == null ? null : typeof ref.views === "number" ? ref.views.toLocaleString("en-US") : String(ref.views);
  return { url: isHttp(ref.url) ? ref.url : null, label: ref.creator || ref.url, views, multiple: ref.multiple ?? null, why: ref.why_it_works || ref.why || null };
};
export const needsList = (plan) => {
  const n = plan?.needs_from_dylan;
  if (!n) return [];
  if (Array.isArray(n)) return n.map(String).filter(Boolean);
  if (typeof n === "string") return [n];
  return [n.text || n.what].filter(Boolean);
};
export function soundLists(audio) {
  if (!isObj(audio)) return { note: null, checked: null, tiktok: [], instagram: [] };
  const list = (v) => (Array.isArray(v) ? v.filter(isObj) : typeof v === "string" && v ? [{ name: v }] : isObj(v) ? [{ name: v.name || v.title || v.sound, artist: v.artist }] : []);
  return { note: audio.note || null, checked: audio.checked || null, tiktok: list(audio.tiktok), instagram: list(audio.ig ?? audio.instagram) };
}
export const qaOf = (extra) => {
  const q = isObj(extra?.qa) ? extra.qa : null;
  if (!q || !Array.isArray(q.items) || !q.items.length) return null;
  const order = { you: 0, fix: 1, wait: 2, pass: 3 };
  const items = [...q.items].sort((a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4));
  const n = items.length, pass = items.filter((i) => i.status === "pass").length, you = items.filter((i) => i.status === "you").length;
  return { items, n, pass, you, posting: isObj(q.posting) ? q.posting : {}, updated: q.updated || null };
};
export const exampleUrl = (id) => {
  if (typeof id !== "string" || !id) return null;
  if (isHttp(id)) return id;
  const tt = id.match(/^tt-(.+)-(\d{8,})$/);
  if (tt) return `https://www.tiktok.com/@${tt[1]}/video/${tt[2]}`;
  if (/^\d{15,}$/.test(id)) return `https://www.tiktok.com/video/${id}`;
  return `https://www.instagram.com/reel/${id}/`;
};
export const exampleLabel = (id) => { const tt = typeof id === "string" && id.match(/^tt-(.+)-\d{8,}$/); return tt ? "@" + tt[1] + " · TikTok" : "Instagram reel"; };
export const wordCount = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;

const WHO = /^(dylan|you|hendra|claude|gemini|vo(?: draft)?|record this)\b\s*:?\s*/i;
const ASK = /(tell claude|fill the|fill in|decide\b|needs the|gather the real numbers|tell me|which you are comfortable)/i;
const LATER = /(about 2 weeks ahead|gemini maps it|nothing to film)/i;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const strip = (s) => cap(String(s || "").replace(WHO, "").replace(/^tell claude\s*:\s*/i, "").trim());
const linesOf = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n+/) : []).map((x) => (typeof x === "string" ? x : isObj(x) ? x.text || x.line || "" : "")).map((x) => x.trim()).filter(Boolean);
const shotText = (s) => (typeof s === "string" ? s : isObj(s) ? s.text || s.shot || s.what || "" : "").trim();

export function shootItem(card) {
  const ws = isObj(card?.workspace) ? card.workspace : {};
  const plan = isObj(card?.plan) ? card.plan : {};
  const how = linesOf(ws.how);
  const shotsRaw = (Array.isArray(ws.shots) && ws.shots.length ? ws.shots : Array.isArray(plan.shots) ? plan.shots : []).map(shotText).filter(Boolean);
  const ticks = isObj(plan.shot_ticks) ? plan.shot_ticks : {};
  const coverSet = hasCoverShot(plan);
  const realShots = shotsRaw.filter((t) => !isShotNote(cleanShot(t)) && !(coverSet && COVER_LINE.test(cleanShot(t))));
  const item = { card, cover: coverSet ? coverShotOf(plan) : null, script: [], yours: [], hendra: [], questions: [], shots: realShots.map((text) => ({ text, done: ticks[text] === true })), later: false, hendraOptional: false };
  for (const line of how) {
    const who = (line.match(WHO)?.[1] || "").toLowerCase();
    const text = strip(line);
    if (!text) continue;
    if (who === "claude" || who === "gemini") { if (/^needs the/i.test(text)) item.questions.push(text); continue; }
    if (/approve the (edit|plan)/i.test(text) || /^approve/i.test(text)) continue;
    if (LATER.test(line)) { item.later = true; continue; }
    if (who.startsWith("vo")) {
      for (const part of text.split(/\s+\/\s+/)) { const p = part.replace(/["“”]/g, "").replace(/\s+/g, " ").trim(); if (p) item.script.push(p); }
      continue;
    }
    if (ASK.test(line)) { item.questions.push(text); continue; }
    if (who === "hendra") { item.hendra.push(text); if (/^optional/i.test(text)) item.hendraOptional = true; continue; }
    if (/^(brand check|before it goes out)/i.test(text)) continue;
    item.yours.push(text);
  }
  if (!item.questions.length) {
    const blanks = new Set();
    for (const s of item.script) for (const m of s.matchAll(/\[([^\]]+)\]/g)) if (m[1].trim().length > 2) blanks.add(m[1].trim());
    for (const b of blanks) item.questions.push(`Fill in: ${b}`);
  }
  if (isCarousel(card)) {
    item.kind = "photos";
    const sug = isObj(plan.script?.review?.broll) ? plan.script.review.broll : {};
    const sugAt = (i) => (typeof sug[i] === "string" ? sug[i].replace(/^PHOTO\b[^:]*:\s*/i, "").trim() : "");
    const ticks = isObj(plan.photo_ticks) ? plan.photo_ticks : {};
    item.slides = scriptBeats(card).map((b) => { const own = b.broll.trim(); return { index: b.index, n: b.n, job: b.beat, words: b.mine.trim(), photo: own || sugAt(b.index), suggested: !own && !!sugAt(b.index), taken: ticks[b.n] === true || slidePhotoIn(plan, b.index) }; });
    item.later = false;
    item.needsHendra = item.hendra.length > 0 && !item.hendraOptional;
    return item;
  }
  if (isOneLiner(card)) {
    const l = isObj(plan.script?.lines) && typeof plan.script.lines[0] === "string" ? plan.script.lines[0].trim() : "";
    item.onScreen = l || (typeof plan.hook_line === "string" ? plan.hook_line.trim() : "") || null;
    item.script = [];
    item.kind = "camera";
    item.needsHendra = item.hendra.length > 0 && !item.hendraOptional;
    return item;
  }
  const voice = /voice-?over/i.test(card?.title || "") || item.script.length > 0 || item.yours.some((l) => /voice memo|record this/i.test(l));
  const said = scriptBeats(card).filter((b) => b.mine.trim()).map((b) => ({ n: b.n, beat: b.beat, line: b.mine.trim(), ...(b.broll.trim() ? { broll: b.broll.trim() } : {}) }));
  if (said.length) { item.sayBeats = said; item.script = [...item.script, ...said.map((b) => b.line)]; }
  item.kind = voice ? "voice" : (item.shots.length || item.yours.length || item.hendra.length || said.length) ? "camera" : "later";
  if (item.kind === "later") item.later = true;
  item.needsHendra = item.hendra.length > 0 && !item.hendraOptional;
  return item;
}

export function capturedWhy(card, clips = 0) {
  const p = isObj(card?.plan) ? card.plan : {};
  if ((card?.versions || []).length) return isCarousel(card) ? "slides made" : "cut made";
  if (isCarousel(card)) return null;
  if (isObj(p.build) && p.build.at) return "sent to Claude";
  if (p.needs_done === true) return "filmed";
  if (clips > 0) return `${clips} clip${clips === 1 ? "" : "s"} uploaded`;
  return null;
}
const slidePhotoIn = (plan, i) => {
  const ph = isObj(plan?.script) ? plan.script.photos?.[i] : null;
  return !!ph && (typeof ph === "string" ? !!ph.trim() : isObj(ph) && !!(ph.path || ph.url));
};

export function shootPlan(cards, today, days = null, back = 10, opts = {}) {
  const clipsFor = (id) => Number((isObj(opts?.clips) ? opts.clips : {})[id]) || 0;
  const thisMon = weekStartOf(today), nextMon = addDays(thisMon, 7);
  const endNext = addDays(nextMon, 6);
  const until = days == null ? endNext : addDays(today, days), from = addDays(today, -back);
  const out = { voice: [], camera: [], photos: [], write: [], later: [], filmed: [], done: [] };
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    if (scheduleRows(card).some((r) => r.state === "posted")) continue;
    const day = shownDate(card);
    if (!day || day > until || day < from) continue;
    const week = day < nextMon ? "this" : "next";
    if ((card.versions || []).length && !isTextPost(card)) {
      out.done.push({ card, day, week, why: capturedWhy(card, clipsFor(card.id)) });
      continue;
    }
    if (isTextPost(card)) {
      const stage = stageOf(card, card.versions || []);
      if (["Idea", "Scripting"].includes(stage)) out.write.push({ card, kind: "write", started: stage === "Scripting", day, late: day < today, week: day < nextMon ? "this" : "next", questions: [], shots: [] });
      continue;
    }
    const it = { ...shootItem(card), day, late: day < today, week };
    const why = capturedWhy(card, clipsFor(card.id));
    if (why) out.filmed.push({ ...it, why });
    else out[it.kind === "voice" ? "voice" : it.kind === "camera" ? "camera" : it.kind === "photos" ? "photos" : "later"].push(it);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.day.localeCompare(b.day));
  const todo = [...out.voice, ...out.camera, ...out.photos, ...out.write];
  out.questions = todo.reduce((n, it) => n + it.questions.length, 0);
  out.thisWeek = todo.filter((it) => it.week === "this").length;
  out.nextWeek = todo.filter((it) => it.week === "next").length;
  out.weeks = { this: thisMon, next: nextMon };
  const gather = [...out.voice, ...out.camera, ...out.photos];
  out.collect = collectByShoot(gather.filter((it) => it.week === "this"));
  out.collectNext = collectByShoot(gather.filter((it) => it.week === "next"));
  const inFor = (w) => [...out.filmed.filter((it) => it.week === w), ...out.done.filter((it) => it.week === w)].sort((a, b) => a.day.localeCompare(b.day));
  out.already = inFor("this");
  out.alreadyNext = inFor("next");
  return out;
}

export const LOOKS = [
  ["gym", "Gym gear", /\b(gym|workout)\b/i],
  ["out", "Going-out look", /\b(going[- ]out|getting ready|night out|dressed up)\b/i],
];
const EVERYDAY = ["everyday", "Everyday look"];
const NOTE_LINE = /^(on screen|on-screen|outfits?|replaced|not again|caption|backup|rules?|note|reminder|any can|cans stay|florida list)\b/i;
const HEADING_LINE = /^[A-Z][A-Z0-9 '’&/-]{5,}[:(]/;
const COVER_LINE = /^cover\b/i;
const HENDRA_RE = /\b(hendra|both|the two of you|you and hendra)\b/i;
const ROLL_RE = /you may have it/i;
const cleanShot = (t) => String(t || "").replace(/^(dylan|hendra|dylan \+ hendra):\s*/i, "").trim();
export const isShotNote = (t) => NOTE_LINE.test(String(t || "").trim()) || HEADING_LINE.test(String(t || "").trim());
const lookOf = (texts, title) => {
  const all = texts.join(" \n ");
  const hit = LOOKS.find(([, , re]) => re.test(all)) || LOOKS.find(([, , re]) => re.test(title || ""));
  return hit ? [hit[0], hit[1]] : EVERYDAY;
};
export function collectByShoot(items) {
  const groups = new Map();
  const group = (key, label, day) => {
    if (!groups.has(key)) groups.set(key, { key, label, day, list: [] });
    const g = groups.get(key);
    if (day < g.day) g.day = day;
    return g;
  };
  for (const it of items || []) {
    const card = it.card;
    const shots = (it.shots || []).filter((s) => !s.done).map((s) => cleanShot(s.text)).filter(Boolean);
    const real = shots.filter((t) => !isShotNote(t) && !COVER_LINE.test(t));
    const coverLine = shots.find((t) => COVER_LINE.test(t));
    if (it.kind === "photos") {
      const slides = (it.slides || []).filter((sl) => sl.photo);
      const g = group("car:" + card.id, `Photos · ${card.title || "carousel"}`, it.day);
      g.carousel = true; g.card = card; g.postDay = it.day; g.late = it.late;
      if (slides.length) {
        for (const sl of slides) {
          if (sl.taken) continue;
          const text = sl.photo.replace(/^PHOTO\b[^:]*:\s*/i, "");
          g.list.push({ kind: "photo", key: `${card.id}:${sl.n}`, card, day: it.day, late: it.late, n: sl.n, text, roll: ROLL_RE.test(text), hendra: HENDRA_RE.test(text) });
        }
      } else {
        for (const t of real) g.list.push({ kind: "shot", key: `${card.id}:${t}`, card, day: it.day, late: it.late, text: t, roll: ROLL_RE.test(t), hendra: HENDRA_RE.test(t) });
      }
      continue;
    }
    let lines = real;
    if (!lines.length && it.sayBeats?.length) lines = [`Say your ${it.sayBeats.length} line${it.sayBeats.length === 1 ? "" : "s"} to camera`, ...it.sayBeats.filter((b) => b.broll).map((b) => `B-roll: ${b.broll}`)];
    if (!lines.length && it.kind === "voice") lines = [`Record the voice-over (${it.script.length} line${it.script.length === 1 ? "" : "s"})`];
    if (!lines.length) lines = (it.yours || []).filter((t) => !isShotNote(t)).slice(0, 2);
    const cover = it.cover && !it.cover.done ? it.cover.shot || null : coverLine ? coverLine.replace(/^cover\b\s*[:·-]?\s*/i, "") : null;
    const [key, label] = lookOf([...lines, cover || ""], card.title);
    group(key, label, it.day).list.push({ kind: "post", key: card.id, card, day: it.day, late: it.late, item: it, lines, cover,
      hendra: !!it.needsHendra || lines.some((t) => HENDRA_RE.test(t)), questions: it.questions || [] });
  }
  for (const g of groups.values()) g.list.sort((a, b) => a.day.localeCompare(b.day) || (a.n || 0) - (b.n || 0));
  return [...groups.values()].filter((g) => g.list.length).sort((a, b) => (a.carousel ? 1 : 0) - (b.carousel ? 1 : 0) || a.day.localeCompare(b.day));
}

const medianOf = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function postedRows(cards, now = new Date().toISOString()) {
  const nowMs = Date.parse(now);
  const rows = [];
  for (const card of cards || []) {
    if (!card || card.archived) continue;
    const live = new Map((Array.isArray(card.liveResults) ? card.liveResults : []).map((r) => [postKey(r.post_url), r]));
    const posted = scheduleRows(card).filter((r) => r.state === "posted");
    const vr = !card.liveResults?.length && isObj(card?.verdict?.result) ? card.verdict.result : null;
    const vrRow = vr ? (posted.find((r) => r.url && vr.url && postKey(r.url) === postKey(vr.url)) || posted.find((r) => vr.platform && r.platform === vr.platform) || posted[0]) : null;
    for (const r of posted) {
      const lr = (r.url && live.get(postKey(r.url))) || (Array.isArray(card.liveResults) ? card.liveResults.find((x) => x.platform === r.platform) : null) || null;
      const result = lr ? fromLive(lr) : r === vrRow ? vr : null;
      const at = r.at || result?.posted || null;
      const atMs = at ? Date.parse(String(at).length <= 10 ? at + "T12:00:00Z" : at) : NaN;
      const ageH = Number.isFinite(atMs) ? (nowMs - atMs) / 3600000 : null;
      const status = result ? "scored" : ageH != null && ageH < 24 ? "early" : "pending";
      rows.push({ card, platform: r.platform, name: r.name, at, day: parseWhen(at || "")?.day || null, url: r.url || result?.url || null, result, status, views: result ? +result.views || 0 : null, numbers: resultNumbers(result) });
    }
  }
  const usual = {};
  for (const p of new Set(rows.map((x) => x.platform))) {
    const vs = rows.filter((x) => x.platform === p && x.status === "scored").map((x) => x.views);
    usual[p] = vs.length >= 3 ? medianOf(vs) : null;
  }
  for (const x of rows) x.vsUsual = x.status === "scored" && usual[x.platform] ? Math.round((x.views / usual[x.platform]) * 10) / 10 : null;
  rows.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  return { rows, usual };
}

export function postedByPost(postedRowsList) {
  const map = new Map();
  for (const r of postedRowsList || []) {
    let g = map.get(r.card.id);
    if (!g) { g = { card: r.card, day: r.day, at: r.at, cells: {}, total: null, best: null }; map.set(r.card.id, g); }
    g.cells[r.platform] = r;
    if (r.day && (!g.day || r.day < g.day)) { g.day = r.day; g.at = r.at; }
    if (r.views != null) g.total = (g.total || 0) + r.views;
    if (r.vsUsual != null && (!g.best || r.vsUsual > g.best.vsUsual)) g.best = { platform: r.platform, name: r.name, vsUsual: r.vsUsual };
  }
  return [...map.values()].sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")));
}

export function missingCuts(cards) {
  const out = [];
  for (const c of cards || []) {
    (c.versions || []).forEach((v, i) => {
      if (isBlobUrl(v.url) && !v.storage_path) out.push({ card_id: c.id ?? null, studio_id: c.studio_id ?? null, title: c.title ?? null, version_id: v.id ?? null, label: v.label ?? null, expects: expectedFile(c, v, i) });
    });
  }
  return out;
}

const trimStr = (v) => (typeof v === "string" ? v.trim() : "");
export function scriptBeats(card) {
  const raw = card?.reference?.structure;
  if (!Array.isArray(raw)) return [];
  const lines = isObj(card?.plan?.script?.lines) ? card.plan.script.lines : {};
  const shots = isObj(card?.plan?.script?.broll) ? card.plan.script.broll : {};
  const out = [];
  raw.forEach((b, i) => {
    if (!isObj(b)) return;
    const beat = trimStr(b.beat), move = trimStr(b.move), words = trimStr(b.words), question = trimStr(b.question), at = trimStr(b.at);
    if (!beat && !move) return;
    const mine = typeof lines[i] === "string" ? lines[i] : "";
    const broll = typeof shots[i] === "string" ? shots[i] : "";
    out.push({ index: i, n: out.length + 1, beat: beat || "Beat " + (out.length + 1), move, words, question, at, mine, broll });
  });
  return out;
}
const shiftKeys = (o, pos) => {
  if (!isObj(o)) return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) { const n = Number(k); out[Number.isInteger(n) && n >= pos ? n + 1 : k] = v; }
  return out;
};
export function insertBeat(card, after, beat) {
  const b = isObj(beat) ? beat : {};
  const name = trimStr(b.beat);
  if (!name) return null;
  const ref = isObj(card?.reference) ? card.reference : {};
  const raw = Array.isArray(ref.structure) ? ref.structure : [];
  const pos = Math.max(0, Math.min(raw.length, Number.isInteger(after) ? after + 1 : raw.length));
  const item = { beat: name };
  for (const k of ["move", "words"]) { const v = trimStr(b[k]); if (v) item[k] = v; }
  item.added_by = trimStr(b.added_by) || "dylan";
  const structure = [...raw.slice(0, pos), item, ...raw.slice(pos)];
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : null;
  let nextPlan = plan;
  if (sc) {
    const review = isObj(sc.review) ? { ...sc.review, lines: shiftKeys(sc.review.lines, pos), ...(isObj(sc.review.broll) ? { broll: shiftKeys(sc.review.broll, pos) } : {}) } : sc.review;
    nextPlan = { ...plan, script: { ...sc, lines: shiftKeys(sc.lines, pos), accepted: shiftKeys(sc.accepted, pos), ...(review !== undefined ? { review } : {}) } };
    if (sc.accepted === undefined) delete nextPlan.script.accepted;
    if (isObj(sc.broll)) nextPlan.script.broll = shiftKeys(sc.broll, pos);
    if (isObj(sc.broll_meta)) nextPlan.script.broll_meta = shiftKeys(sc.broll_meta, pos);
    if (isObj(sc.broll_history)) nextPlan.script.broll_history = shiftKeys(sc.broll_history, pos);
  }
  return { reference: { ...ref, structure }, plan: nextPlan };
}
export function editBeat(card, index, patch) {
  const ref = isObj(card?.reference) ? card.reference : {};
  const raw = Array.isArray(ref.structure) ? ref.structure : [];
  if (!isObj(raw[index])) return null;
  const next = { ...raw[index] };
  for (const [k, field] of [["beat", "beat"], ["move", "move"], ["words", "words"]]) {
    if (!(k in (patch || {}))) continue;
    const v = trimStr(patch[k]);
    if (v) next[field] = v; else delete next[field];
  }
  if (!trimStr(next.beat) && !trimStr(next.move)) return null;
  if (patch && "words" in patch) { delete next.also; if (next.words) next.from_main = true; else delete next.from_main; }
  const structure = raw.slice(); structure[index] = next;
  return { reference: { ...ref, structure } };
}
const beatKeyed = (o) => isObj(o) && Object.keys(o).length > 0 && Object.keys(o).every((k) => /^\d+$/.test(k));
const remapKeys = (o, to) => {
  const out = {};
  for (const [k, v] of Object.entries(o)) { const n = to(Number(k)); if (n != null) out[n] = v; }
  return out;
};
function remapScript(sc, to, depth = 0) {
  const out = {};
  for (const [k, v] of Object.entries(sc)) {
    out[k] = beatKeyed(v) ? remapKeys(v, to) : depth < 1 && isObj(v) ? remapScript(v, to, depth + 1) : v;
  }
  return out;
}
export function removeBeat(card, index) {
  const ref = isObj(card?.reference) ? card.reference : {};
  const raw = Array.isArray(ref.structure) ? ref.structure : [];
  if (!Number.isInteger(index) || index < 0 || index >= raw.length) return null;
  const structure = raw.filter((_, i) => i !== index);
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : null;
  if (!sc) return { reference: { ...ref, structure }, plan };
  const script = remapScript(sc, (n) => (n === index ? null : n > index ? n - 1 : n));
  return { reference: { ...ref, structure }, plan: { ...plan, script } };
}
export function moveBeat(card, from, to) {
  const ref = isObj(card?.reference) ? card.reference : {};
  const raw = Array.isArray(ref.structure) ? ref.structure : [];
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < raw.length;
  if (!ok(from) || !ok(to) || from === to) return null;
  const order = raw.map((_, i) => i);
  order.splice(to, 0, order.splice(from, 1)[0]);
  const newPos = new Map(order.map((old, pos) => [old, pos]));
  const structure = order.map((old) => raw[old]);
  const plan = isObj(card?.plan) ? card.plan : {};
  const sc = isObj(plan.script) ? plan.script : null;
  if (!sc) return { reference: { ...ref, structure }, plan };
  return { reference: { ...ref, structure }, plan: { ...plan, script: remapScript(sc, (n) => (newPos.has(n) ? newPos.get(n) : n)) } };
}
export const scriptText = (card) => scriptBeats(card).map((b) => b.mine.trim()).filter(Boolean).join("\n\n");
export function scriptProgress(card) {
  const beats = scriptBeats(card);
  return { filled: beats.filter((b) => b.mine.trim()).length, total: beats.length };
}
export const blankParts = (move) => String(move || "").split(/(\[[^\]]*\])/).filter(Boolean).map((t) => ({ t, blank: /^\[[^\]]*\]$/.test(t) }));

export function atSeconds(at) {
  const m = String(at || "").trim().match(/^(\d+(?::\d{1,2}){1,2})/);
  if (!m) return null;
  return m[1].split(":").reduce((n, p) => n * 60 + Number(p), 0);
}
export function atLink(ref, at) {
  const label = String(at || "").trim();
  if (!label) return null;
  const url = isObj(ref) && isHttp(ref.url) ? ref.url : null;
  if (!url) return { label, href: null };
  const secs = atSeconds(label);
  const yt = /(?:youtube\.com|youtu\.be)\//i.test(url);
  return { label, href: yt && secs != null ? url + (url.includes("?") ? "&" : "?") + "t=" + secs : url };
}

const isPostedAnywhere = (card) => Object.values(isObj(card?.schedule) ? card.schedule : {}).some((d) => !!postedAtOf(d));
export const isV2 = (card) => scriptBeats(card).length > 0
  || (!(card?.versions || []).length && !card?.plan?.approved_at && !isPostedAnywhere(card));

const firstSentence = (t) => { const s = trimStr(t); const m = s.match(/^.*?[.!?](?=\s|$)/); return m ? m[0] : s; };
const clip = (t, n = 90) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);
const platformOf = (url) => (/tiktok\.com/i.test(url || "") ? "TikTok" : /instagram\.com/i.test(url || "") ? "Instagram" : /youtu/i.test(url || "") ? "YouTube" : null);

export function briefRefs(card) {
  const r = isObj(card?.reference) ? card.reference : {};
  const named = (x) => (x.creator && x.platform ? x : { ...x, creator: x.creator || refHandle(x.url), platform: x.platform || platformOf(x.url) });
  const given = Array.isArray(r.refs) ? r.refs.filter(isObj) : [];
  if (given.length) return given.map(named);
  if (!referenceLines(r)) return [];
  const beats = scriptBeats(card).filter((b) => b.words).map((b) => ({ t: b.at || "", job: b.beat, said: b.words, visual: "" }));
  const first = { url: r.url, creator: r.creator || refHandle(r.url), platform: platformOf(r.url), views: r.views, multiple: r.multiple, why_it_works: r.why_it_works || r.why, beats,
    ...(r.likes != null ? { likes: r.likes } : {}), ...(r.comments != null ? { comments: r.comments } : {}), ...(r.median_comments != null ? { median_comments: r.median_comments } : {}) };
  if (!isTextPost(card)) return [first];
  const li = (x) => Object.fromEntries(["hook", "metrics_text", "proven", "checked_at", "reactions", "usual", "followers"].filter((k) => x[k] != null && x[k] !== "").map((k) => [k, x[k]]));
  const out = [{ ...first, ...li(r), metrics_text: r.metrics_text || r.metrics || undefined }];
  for (const m of (Array.isArray(r.more) ? r.more : [r.more]).filter((x) => isObj(x) && (isHttp(x.url) || trimStr(x.creator) || trimStr(x.hook)))) {
    out.push({ url: m.url || null, creator: m.creator || refHandle(m.url), platform: null, why_it_works: m.why_it_works || m.why || undefined, multiple: m.multiple, comments: m.comments, beats: [], ...li(m), metrics_text: m.metrics_text || m.metrics || undefined, second: true });
  }
  return out.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)));
}
export function refKind(ref) {
  const r = isObj(ref) ? ref : {};
  const said = [r.kind, r.format, r.type].map((x) => trimStr(x).toLowerCase()).find(Boolean) || "";
  if (/carousel|photo|slides?/.test(said)) return "carousel";
  if (/video|reel/.test(said)) return "video";
  const u = trimStr(r.url);
  if (/instagram\.com\/(?:[\w.]+\/)?p\//i.test(u) || /tiktok\.com\/.*\/photo\//i.test(u)) return "carousel";
  if (/instagram\.com\/(?:[\w.]+\/)?reels?\//i.test(u) || /tiktok\.com\/.*\/video\//i.test(u) || /youtu/i.test(u)) return "video";
  if (r.views != null && r.views !== "") return "video";
  if (r.comments != null || r.likes != null || r.median_comments != null) return "carousel";
  return null;
}

const SLIDE_RE = /^\s*(.*?)\s*·\s*slide\s*(\d+)\b/i;
export function slideSets(card) {
  const sets = [];
  const byRound = new Map();
  for (const v of card?.versions || []) {
    if (!isObj(v)) continue;
    const m = String(v.label || "").match(SLIDE_RE);
    const round = m ? (m[1] || "v1") : String(v.label || "v1");
    const n = m ? Number(m[2]) : null;
    if (!byRound.has(round)) { const set = { round, slides: [], at: v.built_at || null }; byRound.set(round, set); sets.push(set); }
    const set = byRound.get(round);
    set.slides.push({ id: v.id || null, n, label: v.label || null, src: v.src || (isHttp(v.url) ? v.url : null), at: v.built_at || null });
    if (String(v.built_at || "") > String(set.at || "")) set.at = v.built_at;
  }
  for (const set of sets) set.slides.sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
  return sets.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}
export function photoList(card) {
  const broll = isObj(card?.plan?.script?.broll) ? card.plan.script.broll : {};
  return scriptBeats(card).map((b) => ({ index: b.index, n: b.n, slide: b.beat, words: trimStr(b.mine), photo: trimStr(broll[b.index]) }));
}
export const refLabel = (ref, i) => [ref?.main ? "Main reference" : "Reference " + String.fromCharCode(65 + i), ref?.creator, ref?.platform].filter(Boolean).join(" · ");

export function refHandle(url) {
  const m = String(url || "").match(/(?:instagram\.com|tiktok\.com)\/@?([\w.]+)/i);
  return m && !["reel", "reels", "p", "tv", "explore", "video", "shorts"].includes(m[1].toLowerCase()) ? "@" + m[1].replace(/^@/, "") : null;
}
export function newRef(url, notes, now = new Date()) {
  const link = trimStr(url);
  return { url: link, creator: refHandle(link), platform: platformOf(link), notes: trimStr(notes) || null, added_by: "dylan", added_at: now.toISOString() };
}
export const liveRefs = (card) => briefRefs(card).filter((r) => !r.dropped);
export const mainRef = (card) => liveRefs(card).find((r) => r.main) || null;
export function refsPatch(card, op, now = new Date()) {
  const r = isObj(card?.reference) ? card.reference : {};
  let refs = briefRefs(card).map((x) => ({ ...x }));
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < refs.length;
  if (op?.add) {
    const add = newRef(op.add.url, op.add.notes, now);
    if (!isHttp(add.url)) return null;
    if (refs.some((x) => trimStr(x.url) === add.url)) return null;
    if (op.add.main) { refs = refs.map((x) => ({ ...x, main: false })); add.main = true; }
    refs.push(add);
  } else if (op && "notes" in op) {
    const [i, text] = op.notes || [];
    if (!ok(i)) return null;
    refs[i].notes = trimStr(text) || null;
  } else if (op && "main" in op) {
    if (!ok(op.main)) return null;
    const on = !refs[op.main].main;
    refs = refs.map((x, k) => ({ ...x, main: k === op.main ? on : false }));
  } else if (op && "drop" in op) {
    const [i, why, replace] = op.drop || [];
    if (!ok(i)) return null;
    if (refs[i].dropped) { delete refs[i].dropped; delete refs[i].dropped_why; delete refs[i].replace; }
    else refs[i] = { ...refs[i], dropped: now.toISOString(), dropped_why: trimStr(why) || null, replace: !!replace, main: false };
  } else if (op && "remove" in op) {
    if (!ok(op.remove) || refs[op.remove].added_by !== "dylan") return null;
    refs.splice(op.remove, 1);
  } else return null;
  const out = { ...r, refs };
  const nowMain = refs.find((x) => x.main && !x.dropped);
  const hasBeats = Array.isArray(r.structure) && r.structure.length > 0;
  if (hasBeats && nowMain && ((op && "main" in op) || op?.add?.main)) {
    if (trimStr(r.structure_from) && sameRefUrl(r.structure_from, nowMain.url)) delete out.structure_stale;
    else out.structure_stale = now.toISOString();
  }
  return out;
}

export const refKey = (u) => {
  const s = trimStr(u).split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase().replace("://www.", "://");
  const ig = s.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/);
  if (ig) return "ig:" + ig[1];
  const tt = s.match(/tiktok\.com\/.*video\/(\d+)/);
  return tt ? "tt:" + tt[1] : s;
};
export const sameRefUrl = (a, b) => !!trimStr(a) && !!trimStr(b) && refKey(a) === refKey(b);
export function beatsSource(card) {
  const r = isObj(card?.reference) ? card.reference : {};
  const main = mainRef(card);
  const from = trimStr(r.structure_from) || null;
  if (!scriptBeats(card).length || !main) return { stale: false, from, main };
  const stale = from ? !sameRefUrl(from, main.url) : !!r.structure_stale;
  return { stale, from, main };
}
export function staleBeatsText(cards) {
  const rows = (Array.isArray(cards) ? cards : []).filter((c) => !c?.archived && beatsSource(c).stale);
  if (!rows.length) return "";
  return ["Beats to re-map from the main reference (the beats on these cards came from another video; keep her lines, set reference.structure_from):",
    ...rows.map((c) => `  - "${c.title}" (${c.id}): main ${[beatsSource(c).main?.creator, beatsSource(c).main?.url].filter(Boolean).join(" ")}`)].join("\n");
}
export function refFeedback(cards, limit = 12) {
  const rows = { aside: [], liked: [], replace: [] };
  for (const c of Array.isArray(cards) ? cards : []) {
    const refs = isObj(c?.reference) && Array.isArray(c.reference.refs) ? c.reference.refs.filter(isObj) : [];
    for (const r of refs) {
      const who = [r.creator, r.platform].filter(Boolean).join(" · ") || r.url || "a reference";
      const what = r.style ? " (" + clip(trimStr(r.style), 80) + ")" : "";
      if (r.dropped) {
        rows.aside.push({ at: r.dropped, line: `“${c.title}”: ${who}${what}${r.dropped_why ? " — " + trimStr(r.dropped_why) : " — no reason given"}` });
        if (r.replace) rows.replace.push({ at: r.dropped, line: `“${c.title}” (${c.id}): replace ${who}` });
      } else if (r.main || r.added_by === "dylan") {
        const tag = [r.main ? "main, copy its edit style" : null, r.added_by === "dylan" ? "she added it" : null].filter(Boolean).join("; ");
        rows.liked.push({ at: r.added_at || "", line: `“${c.title}”: ${who}${what} [${tag}]${r.notes ? " — " + trimStr(r.notes) : ""}` });
      }
    }
  }
  const top = (a) => a.sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, limit).map((x) => x.line);
  const out = [];
  if (rows.aside.length) out.push("Set aside as not relevant (don't pick like this):", ...top(rows.aside).map((l) => "  - " + l));
  if (rows.liked.length) out.push("Picked or added by Dylan (pick more like this):", ...top(rows.liked).map((l) => "  - " + l));
  if (rows.replace.length) out.push("Waiting on a better reference from Claude:", ...top(rows.replace).map((l) => "  - " + l));
  return out.length ? ["## Reference feedback", ...out].join("\n") : "";
}
export const refTitle = (ref) => {
  const first = Array.isArray(ref?.beats) ? ref.beats.find((b) => isObj(b) && trimStr(b.said)) : null;
  return clip(first ? trimStr(first.said) : firstSentence(ref?.why_it_works || ref?.why));
};
export function refNumbers(ref) {
  const r = isObj(ref) ? ref : {};
  const has = (v) => v != null && v !== "";
  const n = (v) => (typeof v === "number" ? v.toLocaleString("en-US") : String(v));
  const out = [];
  if (has(r.views)) out.push(["Views", n(r.views)]);
  if (has(r.likes)) out.push(["Likes", n(r.likes)]);
  if (has(r.comments)) out.push(["Comments", n(r.comments)]);
  if (has(r.multiple)) out.push(["Against its median", n(r.multiple) + "x" + (has(r.median) ? " (" + n(r.median) + ")" : "")]);
  if (has(r.median_comments)) out.push(["Usual comments", n(r.median_comments)]);
  if (has(r.length_s)) out.push(["Length", r.length_s + "s"]);
  if (has(r.cuts_per_10s)) out.push(["Cuts per 10s", n(r.cuts_per_10s)]);
  else { if (has(r.saves)) out.push(["Saves", n(r.saves)]); if (has(r.shares)) out.push(["Shares", n(r.shares)]); }
  return out;
}

export function briefStep(card) {
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  const rv = isObj(sc.review) ? sc.review : {};
  if (sc.final_at) return { n: (card?.versions || []).length ? 3 : 2, waiting: false };
  return { n: 1, waiting: !!sc.sent_at && !rv.at };
}
export function stepChips(card) {
  const { n, waiting } = briefStep(card);
  const approved = card?.review?.status === "approved";
  const states = [
    n === 1 ? (waiting ? "claude" : "current") : "done",
    n === 1 ? "later" : n === 2 ? "current" : "done",
    n === 3 ? (approved ? "done" : "current") : "later",
  ];
  return BRIEF_STEPS.map((label, i) => ({ n: i + 1, label, state: states[i] }));
}
export const BRIEF_STEPS = ["Write", "Film", "Approve"];

export function embedUrl(url) {
  if (!isHttp(url)) return null;
  const tt = url.match(/^https?:\/\/(?:[\w-]+\.)?tiktok\.com\/@[^/?#]+\/video\/(\d+)/i);
  if (tt) return "https://www.tiktok.com/embed/v2/" + tt[1];
  const ig = url.match(/^https?:\/\/(?:[\w-]+\.)?instagram\.com\/(?:[^/?#]+\/)?(?:reels?|p)\/([\w-]+)/i);
  if (ig) return "https://www.instagram.com/reel/" + ig[1] + "/embed";
  return null;
}

export function shownDateInfo(card) {
  const days = scheduleRows(card).filter((r) => r.state !== "none").map((r) => ({ day: parseWhen(r.at || "")?.day, state: r.state })).filter((x) => x.day);
  if (days.length) {
    const first = days.reduce((a, b) => (b.day < a.day ? b : a));
    return { day: first.day, kind: days.every((x) => x.state === "posted") ? "posted" : "scheduled" };
  }
  const day = parseWhen(card?.publish_date ? String(card.publish_date) : "")?.day || null;
  return { day, kind: "target" };
}
export const shownDate = (card) => shownDateInfo(card).day;

export const scriptWords = (card) => wordCount(scriptText(card));
export const scriptSeconds = (card) => Math.round(scriptWords(card) / 2.6);
export const allLinesWritten = (card) => { const p = scriptProgress(card); return p.total > 0 && p.filled === p.total; };

export const FILMING_RULES = [
  "Film vertical, in 4K if your phone allows.",
  "Leave space above your head, so the words have room.",
  "If you flub a line: pause, say \"again\", and restart the sentence.",
];
const BRIEF_LINE = /^\s*(?:to camera|a-?roll)\s*\d+\b|^\s*cover\s*:/i;
const hasShotPlan = (card) => Array.isArray(card?.plan?.shots) && card.plan.shots.some(isObj);
export function beforeYouFilm(card) {
  const ws = isObj(card?.workspace) ? card.workspace : {};
  const plan = isObj(card?.plan) ? card.plan : {};
  const planned = hasShotPlan(card);
  return {
    ready: needsList(plan),
    how: linesOf(ws.how),
    shots: (Array.isArray(ws.shots) ? ws.shots : []).map(shotText).filter(Boolean).filter((t) => !planned || !BRIEF_LINE.test(t)),
    shotsLabel: planned ? "Set up and extra shots" : "Shot list",
    bts: BTS_REMINDER,
    why: linesOf(ws.why),
    rules: FILMING_RULES,
  };
}
export function filmWaitText(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const final = !!(isObj(plan.script) && plan.script.final_at);
  const shots = Array.isArray(plan.shots) && plan.shots.length > 0;
  if (!final) return "Claude writes the shot plan once your script is approved.";
  return shots ? "Your script is approved. The shot plan is below." : "Your script is approved. The shot plan comes next.";
}
const NO_CUT = /^(none|no b-?roll|no cutaway|-)\b/i;
export const isNoCutaway = (t) => NO_CUT.test(trimStr(t));
const sentenceCase = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
export function filmNote(t) {
  let s = trimStr(t);
  if (!s) return "";
  s = s.replace(/^said to camera\b[\s,.:;-]*(the whole line[\s,.:;-]*)?/i, "");
  return sentenceCase(s.trim());
}
export function cameraOf(card, index) {
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  const own = isObj(sc.camera) ? sc.camera[index] : undefined;
  if (typeof own === "string") return { text: own.trim(), from: "you", by: isObj(sc.camera_by) ? sc.camera_by[index] || null : null };
  const rv = isObj(sc.review) ? sc.review : {};
  const t = filmNote(isObj(rv.notes) ? rv.notes[index] : "");
  return { text: t, from: t ? "claude" : null, by: null };
}
export function cameraPatch(script, index, text, by) {
  const sc = isObj(script) ? script : {};
  const cur = isObj(sc.camera) ? sc.camera : {};
  if (cur[index] === text) return null;
  return { ...sc, camera: { ...cur, [index]: text }, camera_by: { ...(isObj(sc.camera_by) ? sc.camera_by : {}), [index]: by || null } };
}
export function cutawayOf(t) {
  const s = trimStr(t);
  if (!s || NO_CUT.test(s)) return null;
  const m = s.match(/^b-?roll(?:\s+cutaway)?\s*(\(([^)]*)\))?\s*:\s*/i);
  const text = sentenceCase((m ? s.slice(m[0].length) : s).trim());
  return text ? { text, len: m && m[2] ? m[2].trim() : null } : null;
}
export function shotsByBeat(card) {
  const out = {};
  (Array.isArray(card?.plan?.shots) ? card.plan.shots : []).filter(isObj).forEach((s) => {
    const m = String(s.clip || "").match(/\bbeat\s*(\d+)\b\s*(?:[·:-]\s*(.+))?$/i);
    if (m && !out[m[1]]) out[m[1]] = { where: m[2] ? sentenceCase(m[2].trim()) : null, text: trimStr(s.text) };
  });
  return out;
}
export function whereByBeat(card) {
  const ws = isObj(card?.workspace) ? card.workspace : {};
  const out = {};
  const plan = shotsByBeat(card);
  if (Object.keys(plan).length) {
    Object.entries(plan).forEach(([n, x]) => { if (x.where) out[n] = x.where; });
    return out;
  }
  (Array.isArray(ws.shots) ? ws.shots : []).forEach((x) => {
    const t = typeof x === "string" ? x : isObj(x) ? x.text || x.shot || "" : "";
    const m = String(t).match(/^\s*(?:to camera|a-?roll)\s*(\d+)\s*[·:-]\s*([^:]{1,40}):/i);
    if (m && !out[m[1]]) out[m[1]] = m[2].trim();
  });
  return out;
}
export function filmingSteps(card) {
  const beats = scriptBeats(card);
  const rv = isObj(card?.plan?.script?.review) ? card.plan.script.review : {};
  const ideas = isObj(rv.broll) ? rv.broll : {};
  const where = whereByBeat(card);
  const planned = shotsByBeat(card);
  const lines = beats.map((b) => {
    const mine = cutawayOf(b.broll);
    const theirs = !trimStr(b.broll) ? cutawayOf(ideas[b.index]) : null;
    const cut = mine || theirs;
    const cam = cameraOf(card, b.index);
    const note = cam.from === "you" ? cam.text : planned[b.n]?.text || cam.text;
    return {
      kind: "line", index: b.index, n: b.n, total: beats.length, beat: b.beat, job: b.move || "",
      where: where[b.n] || null, line: trimStr(b.mine), note,
      cutaway: cut ? cut.text : null, cutawayLen: cut ? cut.len : null, cutawayFrom: mine ? "you" : theirs ? "claude" : null,
    };
  });
  const hooks = liveHooks(card?.plan?.script).map((h) => ({ label: h.label, text: h.text }));
  if (lines.length && hooks.length) lines[0] = { ...lines[0], hooks };
  const before = beforeYouFilm(card);
  const cuts = lines.filter((l) => l.cutaway).map((l) => ({ n: l.n, beat: l.beat, text: l.cutaway, len: l.cutawayLen, from: l.cutawayFrom }));
  const cover = coverDefinition(card);
  return [
    { kind: "before", ...before },
    ...lines,
    ...(cuts.length ? [{ kind: "broll", items: cuts }] : []),
    { kind: "cover", ...cover },
  ];
}
export const canFilm = (card) => scriptBeats(card).some((b) => trimStr(b.mine));
export const filmGotKey = (id) => "tenplus_film_got:" + id;
export function readGot(raw) {
  try { const a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a.filter((x) => Number.isInteger(x)) : []; } catch { return []; }
}
export const toggleGot = (got, index) => (got.includes(index) ? got.filter((x) => x !== index) : [...got, index].sort((a, b) => a - b));
export const PHONE_CHECK = [
  "Would I stop scrolling in the first second?",
  "Is there a moment I got bored?",
  "Can I read every word in time?",
  "Do the cuts sound smooth?",
];


export const READ_WPS = 6.5;
export const READ_OK_S = 2;
export function readTime(line) {
  const words = wordCount(line);
  const seconds = words ? Math.round((words / READ_WPS) * 10) / 10 : 0;
  const ok = words > 0 && seconds <= READ_OK_S;
  const text = words ? `${words} word${words === 1 ? "" : "s"} · reads in ${seconds}s` : "No line yet";
  return { words, seconds, ok, text };
}

const YES_WORD = /^(yes|y|true|ok|okay|commercial|cleared|licensed|licence[ -]?safe|license[ -]?safe|safe|allowed)\b/i;
const NO_WORD = /^(no|n|false|not commercial|non[- ]?commercial|personal only|blocked)\b/i;
export function soundState(ok) {
  if (ok === true) return "commercial";
  if (ok === false) return "not";
  const s = trimStr(ok);
  if (s && NO_WORD.test(s)) return "not";
  if (s && YES_WORD.test(s)) return "commercial";
  return "unchecked";
}
export const SOUND_STATE_LABEL = { commercial: "Commercial", not: "Not commercial", unchecked: "Not checked" };
const soundKey = (platform, name, artist) => [platform, trimStr(name).toLowerCase(), trimStr(artist).toLowerCase()].join("|");
export const pickKey = (p) => soundKey(p?.platform, p?.name, p?.artist);

export function soundPicks(card) {
  const L = soundLists(card?.audio);
  const chosen = isObj(card?.plan?.sound?.pick) ? pickKey(card.plan.sound.pick) : null;
  const one = (platform) => (p) => {
    const name = trimStr(p.name), artist = trimStr(p.artist);
    const state = soundState(p.ok);
    const link = isHttp(p.link) ? p.link.trim() : null, sample = isHttp(p.sample) ? p.sample.trim() : null;
    const where = state === "commercial" ? "Goes everywhere" : state === "not" ? (platform === "tiktok" ? "Not on @wearetenplus" : "Instagram only") : null;
    const key = soundKey(platform, name, artist);
    return {
      key, platform, name, artist, why: trimStr(p.why), beat: trimStr(p.beat), link, sample,
      trending: p.trending === true || /^(yes|true|trending)\b/i.test(trimStr(p.trending)),
      saved: trimStr(p.saved), state, stateLabel: SOUND_STATE_LABEL[state], where,
      canHear: !!(link || sample), canUse: !!name && !!(link || sample), picked: chosen === key,
    };
  };
  return [...L.instagram.map(one("instagram")), ...L.tiktok.map(one("tiktok"))].filter((p) => p.name);
}
export function pickedSound(card) {
  const pick = isObj(card?.plan?.sound?.pick) ? card.plan.sound.pick : null;
  if (!pick || !trimStr(pick.name)) return null;
  const found = soundPicks(card).find((p) => p.key === pickKey(pick));
  return found || { key: pickKey(pick), platform: pick.platform || null, name: trimStr(pick.name), artist: trimStr(pick.artist), state: "unchecked", stateLabel: SOUND_STATE_LABEL.unchecked, where: null, canHear: false, canUse: false, picked: true, why: "", beat: "", link: null, sample: null, trending: false, saved: "" };
}

export function soundPlan(card) {
  const s = pickedSound(card);
  if (!s) return null;
  const d = Array.isArray(card?.destinations) ? card.destinations.filter(isObj) : [];
  const ig = d.find((x) => x.platform === "instagram");
  const igText = !ig || ig.collab || ig.account === "dylan"
    ? "@dylan, with @wearetenplus as collab"
    : s.state === "commercial" ? "@wearetenplus" : "@wearetenplus needs a commercial song. Post it from @dylan with @wearetenplus as collab, or pick a commercial one.";
  const rows = [{ where: "Instagram", text: igText }];
  rows.push({ where: "TikTok", text: s.state === "commercial" ? "@wearetenplus, the same song" : s.state === "not" ? "needs a commercial song. Claude picks one." : "only if the song is commercial. Claude checks it." });
  rows.push({ where: "YouTube and Facebook", text: s.state === "not" ? "Claude swaps in a safe song." : "Claude copies the song where it's allowed, otherwise swaps in a safe one." });
  return { heading: `With ${s.name}, it goes out like this`, sound: s, rows };
}

export function otherLines(card) {
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  const mine = isObj(sc.lines) && typeof sc.lines[0] === "string" ? sc.lines[0] : "";
  const seen = new Set([trimStr(mine).toLowerCase()].filter(Boolean));
  const out = [];
  const add = (text, x) => { const t = trimStr(text); const k = t.toLowerCase(); if (!t || seen.has(k)) return; seen.add(k); out.push({ text: t, ...x }); };
  for (const h of liveHooks(sc)) add(h.text, { from: "trial", id: h.id, by: h.by || null, label: h.label });
  for (const h of Array.isArray(sc.review?.hooks) ? sc.review.hooks : []) add(typeof h === "string" ? h : h?.text, { from: "review", by: "claude" });
  add(card?.plan?.hook_line, { from: "chat", by: "claude" });
  return out;
}

export const earlierLines = (card) => scriptBeats(card).slice(1);

export function soundPickPatch(plan, pick, by, at) {
  const p = isObj(plan) ? plan : {};
  if (!pick || !trimStr(pick.name)) return null;
  const prev = isObj(p.sound) ? p.sound : {};
  return { ...p, sound: { ...prev, pick: { name: trimStr(pick.name), artist: trimStr(pick.artist) || null, platform: pick.platform || null }, at, by: by || null } };
}
export function savedPatch(audio, key, text) {
  const a = isObj(audio) ? audio : {};
  const t = trimStr(text);
  let hit = false;
  const fix = (platform, list) => (Array.isArray(list) ? list.map((p) => {
    if (!isObj(p) || soundKey(platform, p.name, p.artist) !== key) return p;
    hit = true;
    const { saved: _old, ...rest } = p;
    return t ? { ...rest, saved: t } : rest;
  }) : list);
  const igKey = Array.isArray(a.ig) ? "ig" : Array.isArray(a.instagram) ? "instagram" : "ig";
  const next = { ...a, [igKey]: fix("instagram", a[igKey]), tiktok: fix("tiktok", a.tiktok) };
  if (!Array.isArray(a.tiktok)) delete next.tiktok;
  if (!Array.isArray(a[igKey])) delete next[igKey];
  return hit ? next : null;
}
export function songRows(card) {
  const plan = soundPlan(card);
  if (!plan) return null;
  const s = plan.sound;
  const start = trimStr(card?.plan?.sound?.start);
  const song = s.artist ? `${s.name} · ${s.artist}` : s.name;
  const xp = isObj(card?.plan?.one_liner?.crosspost) ? card.plan.one_liner.crosspost : {};
  const sent = (k) => (isObj(xp[k]) && trimStr(xp[k].song) ? `${trimStr(xp[k].song)} (${xp[k].how === "swapped" ? "a safe song, swapped in" : "copied"})` : null);
  const yt = sent("youtube"), fb = sent("facebook");
  return [
    { where: "Instagram", song, how: `Add it in the app.${start ? " Start at " + start + "." : ""}` },
    { where: "TikTok", song: s.state === "commercial" ? song : "A commercial song", how: plan.rows[1].text.replace(/^./, (c) => c.toUpperCase()) },
    { where: "YouTube and Facebook", song: yt && fb && yt === fb ? yt : yt || fb ? [yt && "YouTube: " + yt, fb && "Facebook: " + fb].filter(Boolean).join(" · ") : "Not sent yet", how: plan.rows[2].text },
  ];
}
export function silentPicksText(cards) {
  const rows = (Array.isArray(cards) ? cards : []).filter((c) => c && !c.archived).map((c) => ({ c, bad: soundPicks(c).filter((p) => !p.canHear) })).filter((x) => x.bad.length);
  if (!rows.length) return "";
  return ["Sound picks you can't hear (add the sound's link or a reel that uses it, or take the pick off):",
    ...rows.map(({ c, bad }) => `  - "${c.title}" (${c.id}): ${bad.map((p) => p.name).join(", ")}`)].join("\n");
}

const OL_SHOT_KEYS = ["where", "wearing", "hit"];
export function oneLinerFilmPatch(plan, key, value) {
  const p = isObj(plan) ? plan : {};
  const v = trimStr(value);
  if (key === "what") {
    const shots = Array.isArray(p.shots) ? p.shots.slice() : [];
    if (!shots.length && !v) return null;
    shots[0] = { ...(isObj(shots[0]) ? shots[0] : { clip: "One shot" }), text: v };
    return { ...p, shots };
  }
  if (key === "start") {
    const sound = isObj(p.sound) ? { ...p.sound } : {};
    if (v) sound.start = v; else delete sound.start;
    return { ...p, sound };
  }
  if (!OL_SHOT_KEYS.includes(key)) return null;
  const ol = isObj(p.one_liner) ? p.one_liner : {};
  const shot = { ...(isObj(ol.shot) ? ol.shot : {}) };
  if (v) shot[key] = v; else delete shot[key];
  return { ...p, one_liner: { ...ol, shot } };
}
export function oneLinerFilmValues(card) {
  const p = isObj(card?.plan) ? card.plan : {};
  const shot = isObj(p.one_liner?.shot) ? p.one_liner.shot : {};
  const s0 = Array.isArray(p.shots) && isObj(p.shots[0]) ? p.shots[0] : {};
  return { what: trimStr(s0.text), where: trimStr(shot.where), wearing: trimStr(shot.wearing), hit: trimStr(shot.hit), start: trimStr(p.sound?.start) };
}
export function filmedInAppPatch(plan, at, by) {
  const p = isObj(plan) ? plan : {};
  return { ...p, one_liner: { ...(isObj(p.one_liner) ? p.one_liner : {}), make: "app", filmed_at: at, filmed_by: by || null } };
}
export function cameraWayPatch(plan) {
  const p = isObj(plan) ? plan : {};
  const { filmed_at: _a, filmed_by: _b, ...ol } = isObj(p.one_liner) ? p.one_liner : {};
  return { ...p, one_liner: { ...ol, make: "edit" } };
}
export const FRAME_BOXES = [
  { key: "can_first_second", label: "The can is in the first second", match: /first second/i },
  { key: "drink_line_5s", label: "\"a non-alc drink with a buzz\" shows in the first 5 seconds", match: /first 5 seconds/i },
];
const boxItem = (items, b) => items.findIndex((i) => isObj(i) && (i.key === b.key || b.match.test(String(i.label || ""))));
export function frameBoxes(card) {
  const items = Array.isArray(card?.studio_extra?.qa?.items) ? card.studio_extra.qa.items : [];
  return FRAME_BOXES.map((b) => { const i = boxItem(items, b); return { key: b.key, label: b.label, on: i >= 0 && items[i].status === "pass" }; });
}
export function frameTickPatch(extra, key, on, by, at) {
  const b = FRAME_BOXES.find((x) => x.key === key);
  if (!b) return null;
  const ex = isObj(extra) ? extra : {};
  const qa = isObj(ex.qa) ? ex.qa : {};
  const items = Array.isArray(qa.items) ? qa.items.slice() : [];
  const item = { key: b.key, label: b.label, status: on ? "pass" : "wait", note: on ? `Ticked on Film${by ? " by " + (by === "hendra" ? "Hendra" : by === "dylan" ? "Dylan" : by) : ""}` : "Not ticked yet" };
  const i = boxItem(items, b);
  if (i >= 0) items[i] = { ...items[i], ...item }; else items.push(item);
  return { ...ex, qa: { ...qa, items, updated: String(at || "").slice(0, 16).replace("T", " ") || qa.updated || null } };
}

export function oneLinersText(cards) {
  const live = (Array.isArray(cards) ? cards : []).filter((c) => c && !c.archived && isOneLiner(c));
  if (!live.length) return "";
  const day = (c) => String(c.publish_date || "").slice(0, 10) || "no date";
  return ["One-liners (Line · Film · Post):", ...live.sort((a, b) => day(a).localeCompare(day(b)))
    .map((c) => `  - ${day(c)} "${c.title}" (${c.id}): ${oneLinerColumn(c)}${pickedSound(c) ? " · sound " + pickedSound(c).name : " · no sound yet"}`)].join("\n");
}
export function soundsToCheckText(cards) {
  const rows = (Array.isArray(cards) ? cards : []).filter((c) => c && !c.archived).map((c) => ({ c, s: pickedSound(c) })).filter((x) => x.s && x.s.state === "unchecked");
  if (!rows.length) return "";
  return ["Sounds to check (picked, not checked as Commercial yet):", ...rows.map(({ c, s }) => `  - "${c.title}" (${c.id}): ${s.name}${s.artist ? " · " + s.artist : ""}`)].join("\n");
}
