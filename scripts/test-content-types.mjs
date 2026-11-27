import assert from "node:assert/strict";
import { TYPES, typeOf, typeTag, ofType, typeKey, readType, writeType, emptyText } from "../src/lib/contentTypes.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const reel = { id: "r", format_id: "talking-head", destinations: [{ platform: "instagram" }, { platform: "tiktok" }] };
const bare = { id: "b" };
const carousel = { id: "c", format_id: "photo-carousel", destinations: [{ platform: "instagram" }] };
const li = { id: "l", destinations: [{ platform: "linkedin" }] };
const liNoDest = { id: "l2", format_id: "linkedin-text" };
const mixed = { id: "m", format_id: "talking-head", destinations: [{ platform: "linkedin" }, { platform: "instagram" }] };

t("typeTag: Video, Carousel or LinkedIn for the week strip", () => {
  assert.equal(typeTag(li).label, "LinkedIn");
  assert.equal(typeTag(li).type, "linkedin");
  assert.equal(typeTag({ format_id: "photo-carousel" }).label, "Carousel");
  assert.equal(typeTag({ title: "a reel" }).label, "Video");
  assert.equal(typeTag(null).label, "Video");
});
t("typeOf: LinkedIn text post, photo carousel, else reel", () => {
  assert.equal(typeOf(li), "linkedin");
  assert.equal(typeOf(liNoDest), "linkedin");
  assert.equal(typeOf(carousel), "carousel");
  assert.equal(typeOf(reel), "reel");
  assert.equal(typeOf(bare), "reel");
  assert.equal(typeOf(mixed), "reel");
  assert.equal(typeOf(null), "reel");
});
t("a carousel sent only to LinkedIn reads as LinkedIn (isTextPost first, as the plan says)", () => {
  assert.equal(typeOf({ format_id: "photo-carousel", destinations: [{ platform: "linkedin" }] }), "linkedin");
});
t("ofType: All keeps everything, a type keeps only its cards", () => {
  const all = [reel, carousel, li, bare];
  assert.deepEqual(ofType(all, "all").map((c) => c.id), ["r", "c", "l", "b"]);
  assert.deepEqual(ofType(all, "reel").map((c) => c.id), ["r", "b"]);
  assert.deepEqual(ofType(all, "carousel").map((c) => c.id), ["c"]);
  assert.deepEqual(ofType(all, "linkedin").map((c) => c.id), ["l"]);
  assert.deepEqual(ofType(null, "linkedin"), []);
  assert.deepEqual(ofType(all, undefined).length, 4);
});
t("TYPES: All · Reels · Carousels · LinkedIn", () => {
  assert.deepEqual(TYPES.map((x) => x.label), ["All", "Reels", "Carousels", "LinkedIn"]);
});
t("the pick is per person per browser, All by default, a bad value ignored, a throwing store never breaks it", () => {
  const mem = new Map();
  const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  assert.equal(typeKey("dylan"), "tenplus_content_type_dylan");
  assert.equal(readType(store, "dylan"), "all");
  writeType(store, "dylan", "linkedin");
  assert.equal(readType(store, "dylan"), "linkedin");
  assert.equal(readType(store, "hendra"), "all");
  writeType(store, "dylan", "stories");
  assert.equal(readType(store, "dylan"), "linkedin");
  mem.set("tenplus_content_type_hendra", "junk");
  assert.equal(readType(store, "hendra"), "all");
  const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readType(bad, "dylan"), "all");
  assert.doesNotThrow(() => writeType(bad, "dylan", "reel"));
  assert.equal(readType(null, null), "all");
});
t("an empty view says what's missing", () => {
  assert.equal(emptyText("linkedin"), "No LinkedIn posts yet");
  assert.equal(emptyText("carousel"), "No carousels yet");
  assert.equal(emptyText("reel"), "No reels yet");
});

console.log(`\n${n} content-types tests passed`);
