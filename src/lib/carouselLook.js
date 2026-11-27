import { scriptBeats } from "./contentView.js";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const trimStr = (v) => (typeof v === "string" ? v.trim() : "");

export const LOOK = {
  width: 1080, height: 1440,
  safe: { x0: 90, x1: 990, y0: 110, y1: 1330 },
  square: { y0: 180, y1: 1260 },
  ink: "#111118", bone: "#F5F0EB", rose: "#E8175D",
  rule: { w: 120, h: 5 },
  fonts: { title: "Fraunces", titleStyle: "italic", titleWeight: 600, line: "Manrope", lineWeight: 650, number: "JetBrains Mono" },
  type: { cover: 112, title: 86, line: 54, last: 90, lineUnderTitle: true },
  grade: 0.5,
};

export const LIMITS = {
  slides: [7, 10],
  coverWords: [4, 9],
  titleWords: 8,
  lineWords: 20,
};

const words = (s) => (trimStr(s).match(/[^\s]+/g) || []).length;

export function splitWords(text) {
  const rows = String(text || "").split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  if (!rows.length) return { title: "", line: "", extra: 0 };
  return { title: rows[0], line: rows.slice(1).join(" "), extra: Math.max(0, rows.length - 2) };
}

const photoOf = (photos, i) => {
  const p = isObj(photos) ? photos[i] : null;
  if (typeof p === "string" && p.trim()) return { path: p.trim() };
  return isObj(p) && trimStr(p.path) ? { path: trimStr(p.path), by: p.by || null, at: p.at || null } : null;
};

export const lastSlideOf = (card) => (card?.plan?.script?.last_slide === "photo" ? "photo" : "ink");

export function slidesOf(card) {
  const beats = scriptBeats(card);
  const photos = card?.plan?.script?.photos;
  const ideas = isObj(card?.plan?.script?.review?.broll) ? card.plan.script.review.broll : {};
  return beats.map((b, k) => {
    const kind = k === 0 ? "cover" : k === beats.length - 1 && beats.length > 1 ? "last" : "middle";
    const { title, line, extra } = splitWords(b.mine);
    return { index: b.index, n: b.n, kind, job: b.beat, title, line, extra, note: trimStr(b.broll), idea: trimStr(ideas[b.index]), photo: photoOf(photos, b.index) };
  });
}

const NUMBER = /\d|\$|%|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand|million|first|last)\b/i;
const STAKES = /\b(almost|lost|lose|quit|broke|bankrupt|bet|risk|everything|sold|never|nobody|no one|only|can't|couldn't|wrong|mistakes?|flops?|cost)\b/i;
export const hasNumberOrStakes = (s) => NUMBER.test(s || "") || STAKES.test(s || "");

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
const HASHTAG = /(^|\s)#\w/;
const SWIPE = /\bswipe\b|[→➡⟶»]/i;

export function slideChecks(slide, { lastSlide = "ink" } = {}) {
  const out = [];
  const warn = (why) => out.push({ state: "warn", why });
  const all = [slide.title, slide.line].filter(Boolean).join(" ");
  if (!slide.title) return [{ state: "wait", why: "No words yet" }];
  const tw = words(slide.title), lw = words(slide.line);
  if (slide.kind === "cover") {
    if (tw < LIMITS.coverWords[0] || tw > LIMITS.coverWords[1]) warn(`Cover: ${tw} words · aim for ${LIMITS.coverWords[0]} to ${LIMITS.coverWords[1]}`);
    if (!hasNumberOrStakes(all)) warn("Cover: add a number or what's at stake");
    if (!slide.photo) warn("Cover: needs a photo with your face");
  } else if (slide.kind === "middle") {
    if (tw > LIMITS.titleWords) warn(`Headline: ${tw} words · cut to ${LIMITS.titleWords}`);
    if (lw > LIMITS.lineWords) warn(`Supporting line: ${lw} words · cut to ${LIMITS.lineWords}`);
  } else {
    if (!/\?\s*$/.test(slide.title)) warn("Last slide: end on one question");
    if (slide.line) warn("Last slide: just the question, no second line");
    if (lastSlide === "photo" && !slide.photo) warn("Last slide: needs a photo, or draw it on plain Ink");
  }
  if (slide.extra > 0) warn("More than two lines · one headline and one supporting line");
  if (EMOJI.test(all)) warn("No emojis on the slides");
  if (HASHTAG.test(all)) warn("No hashtags on the slides");
  if (SWIPE.test(all)) warn("No arrows or \"swipe\" on the slides");
  if (/alcohol[- ]alternative/i.test(all)) warn("Never \"alcohol alternative\"");
  return out.length ? out : [{ state: "ok" }];
}

export function carouselChecks(card) {
  const slides = slidesOf(card);
  const lastSlide = lastSlideOf(card);
  const written = slides.filter((s) => s.title);
  const out = [];
  const [lo, hi] = LIMITS.slides;
  out.push(slides.length >= lo && slides.length <= hi
    ? { text: `${lo} to ${hi} slides`, state: "ok" }
    : { text: `${lo} to ${hi} slides`, state: "warn", why: `${slides.length} slide${slides.length === 1 ? "" : "s"}` });
  if (!written.length) { out.push({ text: "Words on every slide", state: "wait" }); return out; }
  const missing = slides.filter((s) => !s.title);
  out.push(missing.length ? { text: "Words on every slide", state: "warn", why: "Slide " + missing.map((s) => s.n).join(", ") } : { text: "Words on every slide", state: "ok" });
  const plain = slides.filter((s) => s.kind === "middle" && !s.photo);
  out.push(plain.length > 1 ? { text: "A photo on every slide (one plain slide at most)", state: "warn", why: plain.length + " slides have no photo yet" }
    : { text: "A photo on every slide (one plain slide at most)", state: "ok" });
  for (const s of slides) {
    for (const c of slideChecks(s, { lastSlide })) if (c.state === "warn") out.push({ text: `Slide ${s.n}`, state: "warn", why: c.why, slide: s.n });
  }
  const last = slides[slides.length - 1];
  const cap = trimStr(card?.caption);
  if (last && /\?\s*$/.test(last.title)) {
    out.push(!cap ? { text: "Caption ends on the last slide's question", state: "wait" }
      : cap.replace(/\s+/g, " ").toLowerCase().endsWith(last.title.replace(/\s+/g, " ").toLowerCase())
        ? { text: "Caption ends on the last slide's question", state: "ok" }
        : { text: "Caption ends on the last slide's question", state: "warn", why: "End the caption on: " + last.title });
  }
  return out;
}

const NUMBER_ONLY = /^\s*[$€£]?\s*[\d.,]+\s*[%¢kKmM]?\s*$/;
export function photoState(slide, { lastSlide = "ink" } = {}) {
  if (slide?.photo) return "in";
  if (slide?.kind === "last" && lastSlide !== "photo") return "ink";
  if (slide?.kind === "middle" && NUMBER_ONLY.test(slide.title || "") && !slide.line) return "plain";
  return "needed";
}

export function readyToDraw(card) {
  const slides = slidesOf(card);
  const lastSlide = lastSlideOf(card);
  const states = slides.map((s) => ({ n: s.n, st: photoState(s, { lastSlide }), words: !!s.title }));
  const plain = states.filter((x) => x.st === "plain").map((x) => x.n);
  const needed = states.filter((x) => x.st === "needed").map((x) => x.n).concat(plain.slice(1));
  const words = states.filter((x) => !x.words).map((x) => x.n);
  return { ready: slides.length > 0 && !needed.length && !words.length, needed: needed.sort((a, b) => a - b), words, plain: plain.slice(0, 1), total: slides.length };
}

export function photoPatch(plan, index, photo) {
  const p = isObj(plan) ? plan : {};
  const sc = isObj(p.script) ? p.script : {};
  const photos = { ...(isObj(sc.photos) ? sc.photos : {}) };
  if (photo && trimStr(photo.path)) photos[index] = { ...photo, path: trimStr(photo.path) };
  else delete photos[index];
  return { ...p, script: { ...sc, photos } };
}
export function lastSlidePatch(plan, mode) {
  const p = isObj(plan) ? plan : {};
  const sc = isObj(p.script) ? p.script : {};
  return { ...p, script: { ...sc, last_slide: mode === "photo" ? "photo" : "ink" } };
}
export function drawPatch(plan, { by, at = new Date().toISOString(), again = false } = {}) {
  const p = isObj(plan) ? plan : {};
  return { ...p, build: { at, by: by || null, kind: "slides", again: !!again } };
}
export const drawAsked = (card) => isObj(card?.plan?.build) && !!card.plan.build.at;

export function toDrawText(cards) {
  const rows = (Array.isArray(cards) ? cards : []).filter((c) => !c?.archived && c?.format_id === "photo-carousel" && drawAsked(c)
    && !(c.versions || []).some((v) => String(v?.built_at || "") >= String(c.plan.build.at)));
  if (!rows.length) return "";
  return ["Carousels to draw (Ann pressed Draw the slides; read claude/carousel-style.md, then from Tools/: ./os-run.sh node --no-warnings scripts/carousel-draw.mjs --card <id>, show her the phone proof, then --apply --label v<n>):",
    ...rows.map((c) => `  - "${c.title}" (${c.id}): asked ${String(c.plan.build.at).slice(0, 16).replace("T", " ")}${c.plan.build.again ? " (again)" : ""}`)].join("\n");
}
