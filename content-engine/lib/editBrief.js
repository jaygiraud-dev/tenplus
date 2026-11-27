import { mainRef, cutawayOf, isNoCutaway } from "../../src/lib/contentView.js";
import { searchClips, isTagged, clipTitle, recencyRank, byUse, usesOf, isOwnClip, isPhotoRow, originalOf } from "../../src/lib/footage.js";
import { openAsks } from "../../src/lib/cutRounds.js";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const words = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[a-z0-9]{4,}/g) || [];
const STOP = new Set(["that", "this", "with", "have", "from", "your", "what", "when", "just", "they", "were", "will", "been", "into", "about", "there", "their", "because", "really", "going"]);
const SHOT_WORDS = new Set(["slow", "slowly", "pull", "push", "back", "close", "closeup", "wide", "tight", "shot", "shots", "angle", "frame", "framed", "camera", "zoom", "pans", "tilt", "over", "onto", "next", "held", "side", "view", "overhead", "quick", "then", "cutaway", "broll", "roll", "seconds", "show", "shows", "showing", "still", "moment"]);

export function beatLines(card) {
  const plan = isObj(card?.plan) ? card.plan : {};
  const lines = isObj(plan.script?.lines) ? plan.script.lines : {};
  const structure = Array.isArray(card?.reference?.structure) ? card.reference.structure : [];
  return Object.keys(lines).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
    .map((i) => ({ n: i + 1, beat: structure[i]?.beat || structure[i]?.name || `Beat ${i + 1}`, line: String(lines[i]).trim() }))
    .filter((b) => b.line);
}

export function wantedFor(card, index, line = "") {
  const sc = isObj(card?.plan?.script) ? card.plan.script : {};
  const hers = isObj(sc.broll) ? sc.broll[index] : undefined;
  if (isNoCutaway(hers)) return { wanted: "", from: "dylan", none: true };
  const mine = cutawayOf(hers);
  if (mine) return { wanted: mine.text, from: "dylan", none: false };
  const idea = cutawayOf(isObj(sc.review?.broll) ? sc.review.broll[index] : "");
  if (idea) return { wanted: idea.text, from: "claude", none: false };
  return { wanted: String(line || "").trim(), from: "line", none: false };
}

export const wantedWords = (t) => [...new Set(words(t).filter((w) => !STOP.has(w) && !SHOT_WORDS.has(w)))];
export const minFit = (want) => (want.length <= 2 ? 1 : 2);
const clipOut = (c, score) => ({ clip_id: c.clip_id, title: clipTitle(c), tags: c.tags, best_start: c.detail?.best_start ?? null, link: originalOf(c)?.link || null, original: originalOf(c)?.where || null, nas_path: c.detail?.nas_path || null, path: c.path, sheet: c.detail?.sheet?.path || null, score });

export function brollFor(beat, footage, limit = 4, { rank = recencyRank(footage), own = [] } = {}) {
  const want = beat?.from ? { wanted: beat.wanted || "", from: beat.from, none: !!beat.none } : { wanted: String(beat?.line || "").trim(), from: "line", none: false };
  if (want.none) return { ...want, candidates: [] };
  const ws = wantedWords(want.wanted), need = minFit(ws);
  const fits = (c) => ws.filter((w) => searchClips([c], w).length).length;
  const mine = (own || []).filter((c) => !isPhotoRow(c) && c.usable !== false && c.detail?.is_self !== true);
  const ownIds = new Set((own || []).map((c) => c.clip_id));
  const ownPicks = [
    ...mine.filter(isTagged).map((c) => ({ c, score: fits(c) })).filter((x) => ws.length && x.score >= 1).sort((a, b) => b.score - a.score),
    ...mine.filter((c) => !isTagged(c)).map((c) => ({ c, score: 0, untagged: true })),
  ].map(({ c, score, untagged }) => ({ ...clipOut(c, score), uses: usesOf(c).length, own: true, ...(untagged ? { untagged: true } : {}) }));
  const pool = (footage || []).filter((c) => !ownIds.has(c.clip_id) && !isPhotoRow(c) && isTagged(c) && c.usable !== false && c.detail?.is_self !== true);
  const lib = !ws.length ? [] : pool.map((c) => ({ c, score: fits(c) }))
    .filter((x) => x.score >= need).sort(byUse(rank))
    .map(({ c, score }) => ({ ...clipOut(c, score), uses: usesOf(c).length }));
  return { ...want, candidates: [...ownPicks, ...lib].slice(0, limit) };
}

export function oneClipPerVideo(beats) {
  const homes = new Map();
  beats.forEach((b, i) => (b.broll || []).forEach((c) => homes.set(c.clip_id, [...(homes.get(c.clip_id) || []), { i, c }])));
  const keep = new Map();
  for (const [id, places] of homes) {
    const best = [...places].sort((x, y) => (y.c.own ? 1 : 0) - (x.c.own ? 1 : 0) || (y.c.score || 0) - (x.c.score || 0)
      || (beats[x.i].broll.length - beats[y.i].broll.length) || x.i - y.i)[0];
    keep.set(id, best.i);
  }
  const count = (i) => [...keep.values()].filter((j) => j === i).length;
  beats.forEach((b, i) => {
    if (b.none || !(b.broll || []).length || count(i)) return;
    const scoreAt = (c) => (beats[keep.get(c.clip_id)].broll.find((x) => x.clip_id === c.clip_id)?.score || 0);
    const give = (b.broll || []).filter((c) => count(keep.get(c.clip_id)) > 1).sort((x, y) => scoreAt(x) - scoreAt(y))[0];
    if (give) keep.set(give.clip_id, i);
  });
  return beats.map((b, i) => (b.broll ? { ...b, broll: b.broll.filter((c) => keep.get(c.clip_id) === i) } : b));
}

export function briefFor(card, { footage = [], rules = "" } = {}) {
  const ref = mainRef(card);
  const beats = beatLines(card);
  const holds = [];
  if (!card?.plan?.script?.final_at) holds.push("the script isn't Final");
  if (!beats.length) holds.push("no lines written");
  const rank = recencyRank(footage);
  const own = (footage || []).filter((c) => isOwnClip(c, card));
  const picked = beats.map((b) => {
    const want = wantedFor(card, b.n - 1, b.line);
    const r = brollFor({ ...b, ...want }, footage, 12, { rank, own });
    return { ...b, wanted: r.wanted, from: r.from, none: r.none, broll: r.candidates };
  });
  const placed = oneClipPerVideo(picked).map((b) => ({ ...b, broll: b.broll.slice(0, 4) }));
  return {
    card: { id: card?.id, studio_id: card?.studio_id || null, title: card?.title || "" },
    holds,
    beats: placed,
    gaps: placed.filter((b) => !b.none && !b.broll.length).map((b) => ({ n: b.n, line: b.line, wanted: b.wanted, from: b.from })),
    mainRef: ref ? { url: ref.url, notes: ref.notes || null } : null,
    openNotes: openAsks(card),
    cover: card?.plan?.cover_shot || null,
    rules,
  };
}

export const planSchema = {
  type: "object",
  properties: {
    segments: { type: "array", items: { type: "object", properties: {
      clip: { type: "string" }, start: { type: "number" }, end: { type: "number" }, beat: { type: "integer" } },
      required: ["clip", "start", "end"] } },
    broll: { type: "array", items: { type: "object", properties: {
      clip: { type: "string" }, start: { type: "number" }, end: { type: "number" }, at: { type: "number" } },
      required: ["clip", "start", "end", "at"] } },
    words: { type: "array", items: { type: "object", properties: {
      clip: { type: "string" }, word: { type: "string" }, start: { type: "number" }, end: { type: "number" } },
      required: ["clip", "word", "start", "end"] } },
    hook: { type: "object", properties: { text: { type: "string" }, until: { type: "number" } } },
    caption_y: { type: "integer" },
    cover: { type: "object", properties: { clip: { type: "string" }, time: { type: "number" } } },
    notes: { type: "string" },
  },
  required: ["segments", "words"],
};

export function planPrompt(brief, clipNames) {
  return [
    `You are editing a vertical reel for TenPlus: "${brief.card.title}". You have watched Dylan's takes (files, in order: ${clipNames.join(", ")}).`,
    "Build the edit from HER lines, in this order. Use the best take of each line; drop false starts, repeats, ums and scripted 'uh's. Never cut a word short: every segment ends after the whole last word, with a breath (0.1-0.2 s). No dead air over 0.4 s between lines.",
    ...brief.beats.map((b) => `${b.n}. [${b.beat}] ${b.line}`),
    brief.mainRef ? `Copy the pacing and cut style of the main reference: ${brief.mainRef.url}${brief.mainRef.notes ? ` (Dylan's notes: ${brief.mainRef.notes})` : ""}.` : "",
    brief.openNotes.length ? `Dylan's notes on the last cut, all to be fixed:\n- ${brief.openNotes.join("\n- ")}` : "",
    "B-roll: cutaways only while her voice continues (broll[].at = timeline second it starts). People preferred; a thing the line names (a can, a barcode, a whiteboard) is fine without a person. Never her on camera under a voice-over from another moment. Candidate B-roll per beat is listed in the brief below, with the shot wanted; only use clips you were given.",
    "A beat with no candidate clips gets NO cutaway. Never substitute another clip.",
    "Never use the same B-roll clip twice in one video (each clip id at most once in broll[]).",
    "words: every spoken word in the segments you chose, with its start/end in its own clip's time, so the captions and the cut check can use them.",
    "caption_y: the y (pixels, 1080x1920 frame) the captions bottom-align at, ABOVE her head, inside 220-1420. hook: the on-screen hook text and how long it stays (about 3 s). cover: the frame for the cover (eyes open, mouth closed, soft smile).",
    `\nBrief: ${JSON.stringify({ beats: brief.beats.map((b) => ({ n: b.n, ...(b.none ? { none: true } : { wanted: b.wanted }), broll: (b.broll || []).map((x) => x.clip_id) })) })}`,
    brief.rules ? `\nThe editing rules, verbatim:\n${brief.rules}` : "",
  ].filter(Boolean).join("\n");
}

export function cutCheck(plan, { gapMax = 0.4 } = {}) {
  const out = [];
  const segs = Array.isArray(plan?.segments) ? plan.segments : [];
  const ws = Array.isArray(plan?.words) ? plan.words : [];
  let t = 0;
  segs.forEach((s, i) => {
    if (!(s.end > s.start)) out.push({ kind: "bad_segment", at: t, detail: `segment ${i + 1} ends before it starts` });
    for (const w of ws.filter((w) => w.clip === s.clip)) {
      if (s.end > w.start && s.end < w.end) out.push({ kind: "cut_mid_word", at: +(t + s.end - s.start).toFixed(2), detail: `segment ${i + 1} cuts "${w.word}" (${w.start}-${w.end}s) at ${s.end}s` });
      if (s.start > w.start && s.start < w.end) out.push({ kind: "cut_mid_word", at: +t.toFixed(2), detail: `segment ${i + 1} starts inside "${w.word}"` });
    }
    const inSeg = ws.filter((w) => w.clip === s.clip && w.end > s.start && w.start < s.end).sort((a, b) => a.start - b.start);
    const lead = inSeg.length ? inSeg[0].start - s.start : 0, tail = inSeg.length ? s.end - Math.min(s.end, inSeg[inSeg.length - 1].end) : 0;
    if (lead > gapMax) out.push({ kind: "dead_air", at: +t.toFixed(2), detail: `${lead.toFixed(2)}s of silence at the start of segment ${i + 1}` });
    if (tail > gapMax) out.push({ kind: "dead_air", at: +(t + s.end - s.start - tail).toFixed(2), detail: `${tail.toFixed(2)}s of silence at the end of segment ${i + 1}` });
    t += Math.max(0, s.end - s.start);
  });
  const seen = new Set();
  for (const b of Array.isArray(plan?.broll) ? plan.broll : []) {
    if (b.at < 0 || b.at + (b.end - b.start) > t + 0.01) out.push({ kind: "broll_outside", at: b.at, detail: `B-roll ${b.clip} runs past the end of the edit` });
    if (seen.has(b.clip)) out.push({ kind: "broll_repeat", at: b.at, detail: `B-roll ${b.clip} is used twice in this video` });
    seen.add(b.clip);
  }
  return out;
}

export function timelineWords(plan) {
  const out = [];
  let t = 0;
  for (const s of plan?.segments || []) {
    for (const w of (plan.words || []).filter((w) => w.clip === s.clip && w.start >= s.start - 0.01 && w.end <= s.end + 0.01).sort((a, b) => a.start - b.start)) {
      out.push({ word: w.word, start: +(t + w.start - s.start).toFixed(3), end: +(t + w.end - s.start).toFixed(3) });
    }
    t += s.end - s.start;
  }
  return { words: out, duration: +t.toFixed(3) };
}
