import assert from "node:assert/strict";
import { TYPES, typeOf, typeTag, ofType, typeKey, readType, writeType, emptyText, FORMATS, guessFormat, cardWords, typeChipFor, typeChipKey, cardTypeOf, cardFormatPlan } from "../src/lib/contentTypes.js";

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
t("TYPES: All · Reels · One-liners · Carousels · LinkedIn", () => {
  assert.deepEqual(TYPES.map((x) => x.label), ["All", "Reels", "One-liners", "Carousels", "LinkedIn"]);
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

t("one-liner (card formats PR 1): its type and tag", () => {
  const ol = { id: "o", format_id: "dry-comedy", destinations: [{ platform: "instagram" }], plan: { card_format: "one_liner" } };
  assert.equal(typeOf(ol), "one_liner");
  assert.deepEqual(typeTag(ol), { type: "one_liner", label: "One-liner", title: "One line on screen over one clip and a sound" });
  assert.equal(emptyText("one_liner"), "No one-liners yet");
  assert.equal(TYPES.some((x) => x.value === "one_liner"), true, "the One-liners chip (PR 5)");
  assert.deepEqual(ofType([ol, reel], "one_liner").map((c) => c.id), ["o"]);
  assert.equal(ofType([ol, reel], "reel").some((c) => c.id === "o"), false, "Reels means talking videos");
  assert.equal(typeOf({ ...carousel, plan: { card_format: "one_liner" } }), "carousel", "a carousel stays a carousel");
  assert.equal(typeOf({ ...li, plan: { card_format: "one_liner" } }), "linkedin", "a LinkedIn post stays LinkedIn");
  assert.equal(typeOf({ ...reel, plan: { pillar: "dry_truths" } }), "reel", "never from the pillar");
});

t("guessFormat (PR 5): from the words, never the day; carousel words win, talking words keep a video", () => {
  assert.deepEqual(FORMATS.map((f) => f.label), ["Talking video", "One-liner", "Carousel"]);
  const one = ["How it feels going out all night (gym one-liner) Wed one-liner, one locked shot", "6 to 8 s, no talking: the line on screen over the can",
    "Long line on screen over one clip of you out", "you dancing in workout clothes the morning after", "text over a trending sound", "Things I'm too old for: one line"];
  for (const t0 of one) assert.equal(guessFormat(t0), "one_liner", t0);
  for (const t0 of ["Saturday 'my week' photo carousel, 8 slides, one line each", "This week in TenPlus world, in 8 photos"]) assert.equal(guessFormat(t0), "carousel", t0);
  for (const t0 of ["Mon progress episode, talking to camera", "Your voice over footage of the boxes, line on screen", "Weekly progress episode (Dec 7)", "", null])
    assert.equal(guessFormat(t0), "reel", String(t0));
  assert.equal(guessFormat("", { note: "dance to this sound" }), "one_liner", "the reference's note counts");
  assert.equal(guessFormat("a comedy post like that", "https://www.instagram.com/reel/abc/"), "reel");
});
t("the Type? One-liner chip (PR 5): a reel with no type whose words read as one; never posted, cut, carousel or LinkedIn", () => {
  const gym = { id: "g", format_id: "dry-comedy", destinations: [{ platform: "instagram" }], title: "How it feels going out all night (gym one-liner)",
    workspace: { what: "Wed one-liner, one locked shot" }, plan: { hook_line: "How it feels…", pillar: "dry" }, publish_date: "2026-12-02" };
  assert.match(cardWords(gym), /gym one-liner/);
  assert.doesNotMatch(cardWords(gym), /2026|dry/, "never the date or the pillar");
  assert.equal(typeChipFor(gym), "one_liner");
  assert.equal(typeChipFor({ ...gym, plan: { card_format: "talking" } }), null, "a type set: no chip");
  assert.equal(typeChipFor({ ...gym, plan: { card_format: "one_liner" } }), null);
  assert.equal(typeChipFor(gym, [{ id: "v1" }]), null, "it has cuts");
  assert.equal(typeChipFor({ ...gym, schedule: { instagram: { status: "posted" } } }), null, "already posted");
  assert.equal(typeChipFor({ ...gym, schedule: { instagram: { status: "scheduled" } } }), "one_liner", "scheduled is fine");
  assert.equal(typeChipFor({ ...gym, format_id: "photo-carousel" }), null);
  assert.equal(typeChipFor({ ...gym, destinations: [{ platform: "linkedin" }] }), null);
  assert.equal(typeChipFor({ ...gym, title: "Weekly progress episode", workspace: { what: "talking to camera" }, plan: {} }), null);
  assert.equal(typeChipKey("g"), "tenplus_cc_type_chip_off:g");
});
t("card type (PR 5): reel ↔ one-liner writes only plan.card_format; carousels and LinkedIn have none", () => {
  const plan = { pillar: "dry", script: { lines: { 0: "mine" } }, card_format: undefined };
  assert.deepEqual(cardFormatPlan(plan, "one_liner"), { ...plan, card_format: "one_liner" });
  assert.deepEqual(cardFormatPlan(plan, "reel"), { ...plan, card_format: "talking" });
  assert.deepEqual(cardFormatPlan(null, "one_liner"), { card_format: "one_liner" });
  assert.equal(cardTypeOf(reel), "reel");
  assert.equal(cardTypeOf({ ...reel, plan: { card_format: "one_liner" } }), "one_liner");
  assert.equal(cardTypeOf({ ...reel, plan: { card_format: "talking" } }), "reel");
  assert.equal(cardTypeOf(carousel), null);
  assert.equal(cardTypeOf(li), null);
});

console.log(`\n${n} content-types tests passed`);
