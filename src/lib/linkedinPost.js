import { stageOf, isTextPost } from "./contentCards.js";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const moreOf = (r) => (Array.isArray(r?.more) ? r.more : [r?.more]).filter(isObj);
const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : 0; };

export const LINKEDIN_STAGES = ["Idea", "Writing", "Ready to post", "Posted", "Scored"];
const FROM_STAGE = { Idea: "Idea", Scripting: "Writing", "Shot Plan": "Writing", Build: "Ready to post", Scheduled: "Ready to post", Posted: "Posted", Scored: "Scored" };
export const linkedinStage = (card) => FROM_STAGE[stageOf(card, card?.versions || [])] || "Idea";

const LI_HOME = { Idea: ["cc-answer"], Writing: ["cc-answer", "cc-beats"], "Ready to post": ["cc-script", "cc-beats"], Posted: ["cc-posted"], Scored: ["cc-result"] };
const LI_NEEDS = {
  Writing: "Press Yes, make it here and it moves to Writing.",
  "Ready to post": "Press ✓ Approve post under your post and it moves to Ready to post.",
  Posted: "Press ✓ I posted it here and it moves to Posted.",
  Scored: "It moves to Scored when its results are in.",
};
const LI_HOLDS = { Writing: "you said yes or started writing", "Ready to post": "the post is approved", Posted: "it's marked posted", Scored: "it has results" };
export function linkedinDropAction(card, to) {
  const from = linkedinStage(card);
  if (!LINKEDIN_STAGES.includes(to) || to === from) return { kind: "none" };
  if (LINKEDIN_STAGES.indexOf(to) < LINKEDIN_STAGES.indexOf(from)) {
    return { kind: "open", jump: LI_HOME[from], msg: `It's in ${from} because ${LI_HOLDS[from]}. Change that here to move it back.` };
  }
  return { kind: "open", jump: LI_HOME[to], msg: LI_NEEDS[to] };
}

export const BAR_KEY = "content_linkedin_bar";
export const BAR_DEFAULT = Object.freeze({ reactions: 200, comments: 20, multiple: 3, usual: 200, followers: 35000, months: 12 });
export function readBar(value) {
  let v = value;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = null; } }
  const out = { ...BAR_DEFAULT };
  if (isObj(v)) for (const k of Object.keys(BAR_DEFAULT)) { const n = Number(v[k]); if (Number.isFinite(n) && n > 0) out[k] = n; }
  return out;
}
export const barLines = (bar) => {
  const b = readBar(bar);
  const n = (x) => x.toLocaleString("en-US");
  return [
    `${n(b.reactions)}+ reactions and ${n(b.comments)}+ comments`,
    `${n(b.multiple)}x the person's usual, or a usual of ${n(b.usual)}+`,
    `A founder or small brand, under about ${n(b.followers)} followers`,
    `From the last ${b.months} months, with a plain reason it worked`,
  ];
};

const toNum = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = String(v ?? "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(k)?/i);
  if (!m) return null;
  return Number(m[1]) * (m[2] ? 1000 : 1);
};
const grab = (t, re) => { const m = t.match(re); return m ? toNum(m[1]) : null; };
export function liNumbers(ref) {
  const r = isObj(ref) ? ref : {};
  const t = str(r.metrics_text) || str(r.metrics);
  const N = "(\\d[\\d,]*(?:\\.\\d+)?k?)";
  let reactions = toNum(r.reactions) ?? toNum(r.likes) ?? grab(t, new RegExp(N + "\\s*(?:reactions?|likes?)", "i"));
  let comments = toNum(r.comments) ?? grab(t, new RegExp(N + "\\s*comments?", "i"));
  if (reactions == null && comments == null) {
    const m = t.match(/^\s*(\d[\d,]*)\s*·\s*(\d[\d,]*)\b/);
    if (m) { reactions = toNum(m[1]); comments = toNum(m[2]); }
  }
  const usual = toNum(r.usual) ?? toNum(r.median) ?? grab(t, new RegExp("usual(?:ly)?\\s*(?:is|of|:)?\\s*(?:about|around|~|≈)?\\s*" + N, "i"));
  const followers = toNum(r.followers) ?? grab(t, new RegExp(N + "\\s*followers", "i"));
  let multiple = toNum(r.multiple) ?? grab(t, /(\d+(?:\.\d+)?)\s*(?:x|times)\b/i);
  let worked = false;
  if (multiple == null && reactions != null && usual) { multiple = Math.round((reactions / usual) * 10) / 10; worked = true; }
  return { reactions, comments, usual, multiple, followers, worked, text: t };
}

export function barCheck(ref, bar) {
  const b = readBar(bar);
  const r = isObj(ref) ? ref : {};
  const n = liNumbers(r);
  const f = (x) => x.toLocaleString("en-US");
  const reasons = [];
  if (r.proven === false) reasons.push("Marked as not proven when its numbers were checked");
  if (n.reactions != null && n.reactions < b.reactions) reasons.push(`${f(n.reactions)} reactions (the bar is ${f(b.reactions)})`);
  if (n.comments != null && n.comments < b.comments) reasons.push(`${f(n.comments)} comments (the bar is ${f(b.comments)})`);
  if (n.multiple != null && n.multiple < b.multiple && !(n.usual != null && n.usual >= b.usual)) {
    reasons.push(`${n.multiple}x their usual (the bar is ${f(b.multiple)}x, or a usual of ${f(b.usual)}+)`);
  }
  if (n.followers != null && n.followers > b.followers) reasons.push(`${f(n.followers)} followers (the bar is under about ${f(b.followers)})`);
  const unchecked = !reasons.length && r.proven !== true && n.reactions == null && n.comments == null;
  return { below: reasons.length > 0, reasons, unchecked, passes: !reasons.length && !unchecked, numbers: n };
}

export const LI_FORMATS = [
  { id: "story", label: "A short story post", hint: "Text only, short lines" },
  { id: "photo", label: "A photo with a few lines", hint: "Attach the photo on LinkedIn", attach: "Attach the photo when you post it on LinkedIn." },
  { id: "document", label: "A swipe-through document", hint: "A PDF you attach", attach: "Attach the document (a PDF) when you post it on LinkedIn." },
  { id: "list", label: "A list of lessons", hint: "Text only, one lesson a line" },
  { id: "other", label: "Something else", hint: "Say what" },
];
export const formatInfo = (id) => LI_FORMATS.find((f) => f.id === id) || null;
export const formatOf = (card) => {
  const f = isObj(card?.plan) && isObj(card.plan.format) ? card.plan.format : {};
  if (!f.pick && fromCarousel(card)) return { ...f, pick: "document", derived: true };
  return f;
};
export function fromCarousel(card) {
  const p = isObj(card?.plan) ? card.plan : {};
  const files = postFiles(card).filter((f) => /\.pdf($|\?)/i.test(f.url) || /\.pdf$/i.test(f.name));
  const cardId = str(p.carousel_from);
  return cardId || files.length ? { cardId: cardId || null, files } : null;
}
export const COMPANION_BEATS = Object.freeze([
  { beat: "The hook", move: "The one number or line that stops the scroll", question: "What's the first line someone reads before \"…see more\"? Lead with the number." },
  { beat: "What's in it", move: "One line on what they'll see if they swipe", question: "In one line, what's in the slides?" },
  { beat: "The honest part", move: "What most founders wouldn't post", question: "What's true here that most founders keep quiet?" },
  { beat: "What's next", move: "Where TenPlus goes from here", question: "What happens next for TenPlus?" },
  { beat: "The ask", move: "One question for the comments", question: "What do you want founders or investors to answer in the comments?" },
]);
export const companionStructure = () => COMPANION_BEATS.map((b) => ({ ...b, added_by: "claude" }));
export const formatWords = (id) => { const f = formatInfo(id); return f ? f.label.charAt(0).toLowerCase() + f.label.slice(1) : ""; };

export function formatPatch(plan, change, by, now = new Date()) {
  const p = isObj(plan) ? plan : {};
  const cur = isObj(p.format) ? p.format : {};
  const next = { ...cur };
  if ("pick" in (change || {})) {
    if (change.pick == null || change.pick === "") delete next.pick;
    else if (formatInfo(change.pick)) next.pick = change.pick;
    else return null;
  }
  if ("note" in (change || {})) { const t = str(change.note); if (t) next.note = t; else delete next.note; }
  next.by = str(by) || "dylan";
  next.at = (now instanceof Date ? now : new Date(now)).toISOString();
  return { ...p, format: next };
}
export function formatAskPatch(plan, now = new Date()) {
  const p = isObj(plan) ? plan : {};
  const cur = isObj(p.format) ? p.format : {};
  return { ...p, format: { ...cur, asked_at: (now instanceof Date ? now : new Date(now)).toISOString() } };
}

export function refsKey(card) {
  const r = isObj(card?.reference) ? card.reference : {};
  const list = Array.isArray(r.refs) ? r.refs.filter((x) => isObj(x) && !x.dropped) : [r, ...moreOf(r)];
  return list.map((x) => str(x.url) || str(x.hook) || str(x.creator)).filter(Boolean).join("|");
}
export const FORMAT_WAIT_MS = 5 * 60 * 1000;
export function formatReviewState(card, now = Date.now()) {
  const f = formatOf(card);
  const asked = ms(f.asked_at), rv = isObj(f.review) ? f.review : null, at = ms(rv?.at);
  const err = isObj(f.review_error) ? f.review_error : null;
  if (!asked && !at) return "none";
  if (asked && asked > at) {
    if (err && ms(err.at) >= asked) return "error";
    return now - asked > FORMAT_WAIT_MS ? "stuck" : "asking";
  }
  return rv && rv.refs != null && rv.refs !== refsKey(card) ? "stale" : "done";
}
export const canAskFormat = (card, now = Date.now()) => ["none", "stuck", "error", "stale"].includes(formatReviewState(card, now));

export const FORMAT_SYSTEM = `You recommend the format for one LinkedIn post by Dylan, co-founder of TenPlus (a kava-based non-alc sparkling drink, launching DTC in the US). She posts as a founder; she is raising money, so the post should earn trust, not sell.

You are given the post's idea and the LinkedIn posts it copies (their opening line, their numbers and why they worked). Pick the ONE format that fits what made those posts work:
- story: a short story post, text only, short lines
- photo: a photo with a few lines
- document: a swipe-through document (a PDF)
- list: a list of lessons

Then:
- why: one or two plain sentences on why, pointing at what the reference posts actually did. Talk to her ("you"). No jargon. Never invent numbers.
- based_on: the reference posts you leaned on, each as "<creator>: <what it did>", short.`;
export const FORMAT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["recommend", "why", "based_on"],
  properties: {
    recommend: { type: "string", enum: ["story", "photo", "document", "list"] },
    why: { type: "string" },
    based_on: { type: "array", items: { type: "string" } },
  },
};
export function formatInput(card) {
  const r = isObj(card?.reference) ? card.reference : {};
  const ws = isObj(card?.workspace) ? card.workspace : {};
  const refs = Array.isArray(r.refs) ? r.refs.filter((x) => isObj(x) && !x.dropped) : [r, ...moreOf(r)];
  return {
    title: str(card?.title),
    what: str(ws.what),
    references: refs.filter((x) => str(x.url) || str(x.hook) || str(x.creator)).map((x) => ({
      creator: str(x.creator), opening_line: str(x.hook), numbers: str(x.metrics_text) || str(x.metrics), why_it_worked: str(x.why_it_works) || str(x.why), her_notes: str(x.notes),
    })),
  };
}
export function normalizeFormat(raw, card, now = new Date().toISOString()) {
  if (!isObj(raw) || !formatInfo(raw.recommend) || raw.recommend === "other") return null;
  const why = str(raw.why);
  if (!why) return null;
  const based = (Array.isArray(raw.based_on) ? raw.based_on : []).map(str).filter(Boolean).slice(0, 4);
  return { at: now, by: "claude", recommend: raw.recommend, why, based_on: based, refs: refsKey(card) };
}

export const postText = (parts) => (Array.isArray(parts) ? parts : []).map((t) => String(t || "").trim()).filter(Boolean).join("\n\n");
export function seeMoreCut(text, { chars = 210, lines = 3 } = {}) {
  const t = String(text || "");
  if (!t) return { shown: "", rest: "" };
  let cut = t.length;
  let seen = 0;
  for (let i = 0; i < t.length; i += 1) if (t[i] === "\n" && ++seen === lines) { cut = i; break; }
  if (cut > chars) {
    const sp = t.lastIndexOf(" ", chars);
    cut = sp > chars * 0.6 ? sp : chars;
  }
  if (cut >= t.length) return { shown: t, rest: "" };
  return { shown: t.slice(0, cut).trimEnd(), rest: t.slice(cut).replace(/^[ \n]+/, "") };
}

export function postFiles(card) {
  const raw = card && card.plan && Array.isArray(card.plan.files) ? card.plan.files : [];
  const seen = new Set();
  const out = [];
  for (const f of raw) {
    const url = f && typeof f.url === "string" ? f.url.trim() : "";
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const name = (f.name && String(f.name).trim()) || decodeURIComponent(url.split("?")[0].split("/").pop() || "file");
    out.push({ url, name });
  }
  return out;
}
export const downloadUrl = (f) => (/\/storage\/v1\/object\/public\//.test(f.url) && !/[?&]download=/.test(f.url) ? f.url + (f.url.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(f.name) : f.url);

export { isTextPost };
