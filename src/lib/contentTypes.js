import { isTextPost, isCarousel, isOneLiner } from "./contentCards.js";

export const TYPES = [
  { value: "all", label: "All" },
  { value: "reel", label: "Reels" },
  { value: "one_liner", label: "One-liners" },
  { value: "carousel", label: "Carousels" },
  { value: "linkedin", label: "LinkedIn" },
];
const VALID = new Set(TYPES.map((t) => t.value));

export function typeOf(card) {
  if (!card) return "reel";
  if (isTextPost(card)) return "linkedin";
  if (isCarousel(card)) return "carousel";
  if (isOneLiner(card)) return "one_liner";
  return "reel";
}
const TAGS = {
  reel: { label: "Video", title: "Short-form video (IG / TikTok / Shorts)" },
  carousel: { label: "Carousel", title: "Photo carousel" },
  linkedin: { label: "LinkedIn", title: "LinkedIn post" },
  one_liner: { label: "One-liner", title: "One line on screen over one clip and a sound" },
};
export const typeTag = (card) => ({ type: typeOf(card), ...TAGS[typeOf(card)] });
export const ofType = (cards, type) => (!type || type === "all" ? (cards || []) : (cards || []).filter((c) => typeOf(c) === type));

export const typeKey = (person) => `tenplus_content_type_${person || "anon"}`;
export function readType(store, person) {
  try { const v = store?.getItem(typeKey(person)); if (VALID.has(v)) return v; } catch {  }
  return "all";
}
export function writeType(store, person, type) {
  try { if (VALID.has(type)) store?.setItem(typeKey(person), type); } catch {  }
}

const NOUN = { reel: "reels", carousel: "carousels", linkedin: "LinkedIn posts", one_liner: "one-liners" };
export const emptyText = (type) => (NOUN[type] ? `No ${NOUN[type]} yet` : "Nothing here yet");
export const typeNoun = (type) => NOUN[type] || "posts";

export const FORMATS = [
  { value: "reel", label: "Talking video" },
  { value: "one_liner", label: "One-liner" },
  { value: "carousel", label: "Carousel" },
];
const CAROUSEL_WORDS = /\bcarousel\b|\bslides?\b|\bphotos\b/i;
const TALK_WORDS = /\btalking to (the )?camera\b|\bto camera\b|\bvoice ?over\b|\byour voice\b|\btalking head\b/i;
const ONE_LINER_WORDS = /\bone[- ]liners?\b|\bone line\b|\bon[- ]screen\b|\bno[- ]talking\b|\btext over\b|\bdanc(e|es|ing)\b|\btrending sound\b/i;
const refText = (r) => (typeof r === "string" ? r : r && typeof r === "object" ? [r.note, r.notes, r.title, r.what].filter((x) => typeof x === "string").join(" ") : "");
export function guessFormat(text, reference) {
  const t = [typeof text === "string" ? text : "", refText(reference)].join(" ");
  if (CAROUSEL_WORDS.test(t)) return "carousel";
  if (TALK_WORDS.test(t)) return "reel";
  if (ONE_LINER_WORDS.test(t)) return "one_liner";
  return "reel";
}
export const cardWords = (card) => [card?.title, card?.workspace?.what, card?.plan?.hook_line].filter((x) => typeof x === "string").join(" ");

export function typeChipFor(card, versions = []) {
  if (!card || typeOf(card) !== "reel") return null;
  if (card.plan && typeof card.plan === "object" && card.plan.card_format) return null;
  if ((versions || []).length) return null;
  const sch = card.schedule && typeof card.schedule === "object" ? card.schedule : {};
  if (Object.values(sch).some((d) => d && typeof d === "object" && d.status === "posted")) return null;
  return guessFormat(cardWords(card)) === "one_liner" ? "one_liner" : null;
}
export const typeChipKey = (id) => `tenplus_cc_type_chip_off:${id}`;
export const cardTypeOf = (card) => (typeOf(card) === "one_liner" ? "one_liner" : typeOf(card) === "reel" ? "reel" : null);
export const cardFormatPlan = (plan, value) => ({ ...(plan && typeof plan === "object" ? plan : {}), card_format: value === "one_liner" ? "one_liner" : "talking" });
