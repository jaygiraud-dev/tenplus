import { isTextPost, isCarousel } from "./contentCards.js";

export const TYPES = [
  { value: "all", label: "All" },
  { value: "reel", label: "Reels" },
  { value: "carousel", label: "Carousels" },
  { value: "linkedin", label: "LinkedIn" },
];
const VALID = new Set(TYPES.map((t) => t.value));

export function typeOf(card) {
  if (!card) return "reel";
  if (isTextPost(card)) return "linkedin";
  if (isCarousel(card)) return "carousel";
  return "reel";
}
const TAGS = {
  reel: { label: "Video", title: "Short-form video (IG / TikTok / Shorts)" },
  carousel: { label: "Carousel", title: "Photo carousel" },
  linkedin: { label: "LinkedIn", title: "LinkedIn post" },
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

const NOUN = { reel: "reels", carousel: "carousels", linkedin: "LinkedIn posts" };
export const emptyText = (type) => (NOUN[type] ? `No ${NOUN[type]} yet` : "Nothing here yet");
export const typeNoun = (type) => NOUN[type] || "posts";
