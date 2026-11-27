import assert from "node:assert/strict";
import { LOOK, LIMITS, splitWords, slidesOf, slideChecks, carouselChecks, lastSlideOf, hasNumberOrStakes, photoState, readyToDraw, photoPatch, lastSlidePatch, drawPatch, drawAsked, toDrawText } from "../src/lib/carouselLook.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

const beats = (k) => Array.from({ length: k }, (_, i) => ({ beat: i === 0 ? "Cover" : i === k - 1 ? "The question" : "Slide " + (i + 1) }));
const card = (lines, extra = {}) => ({
  format_id: "photo-carousel",
  reference: { structure: beats(lines.length) },
  plan: { script: { lines: Object.fromEntries(lines.map((l, i) => [i, l])), broll: { 0: "selfie at the line" }, ...(extra.script || {}) } },
  caption: extra.caption,
});
const photos = (k, skip = []) => Object.fromEntries(Array.from({ length: k }, (_, i) => i).filter((i) => !skip.includes(i)).map((i) => [i, { path: `carousel/x/${i}.jpg`, by: "dylan", at: "2026-11-23" }]));
const good = [
  "The week we almost ran out of cans",
  "Monday: the barcodes came back wrong\nWe reprinted every pack size in one night.",
  "Tuesday: the safety test",
  "Wednesday: flights booked",
  "Thursday: Hendra packed the whiteboard",
  "Friday: 7 days to go",
  "Saturday: the first sip",
  "What would you have done first?",
];

t("the look's numbers match carousel-style.md", () => {
  assert.equal(LOOK.width, 1080); assert.equal(LOOK.height, 1440);
  assert.deepEqual(LOOK.safe, { x0: 90, x1: 990, y0: 110, y1: 1330 });
  assert.equal(LOOK.bone, "#FFFFFF"); assert.equal(LOOK.ink, "#0B1F30"); assert.equal(LOOK.rose, "#D7262B");
  assert.deepEqual(LIMITS.slides, [7, 10]);
});
t("splitWords: first line is the title, the rest the supporting line, her words unchanged", () => {
  assert.deepEqual(splitWords("  Hello there  \n  the rest  "), { title: "Hello there", line: "the rest", extra: 0 });
  assert.deepEqual(splitWords(""), { title: "", line: "", extra: 0 });
  assert.equal(splitWords("a\nb\nc").extra, 1);
});
t("slidesOf: cover, middles, last; photo from plan.script.photos, note from broll", () => {
  const s = slidesOf(card(good, { script: { photos: photos(8) } }));
  assert.equal(s.length, 8);
  assert.equal(s[0].kind, "cover"); assert.equal(s[7].kind, "last"); assert.equal(s[3].kind, "middle");
  assert.equal(s[0].note, "selfie at the line");
  assert.equal(s[1].title, "Monday: the barcodes came back wrong");
  assert.equal(s[1].line, "We reprinted every pack size in one night.");
  assert.equal(s[2].photo.path, "carousel/x/2.jpg");
});
t("slidesOf: Claude's photo idea rides along when she hasn't written a plan", () => {
  const c = card(good); c.plan.script.review = { broll: { 0: "ignored: she has one", 1: "PHOTO (new): the whiteboard" } };
  const s = slidesOf(c);
  assert.equal(s[0].note, "selfie at the line"); assert.equal(s[1].note, ""); assert.equal(s[1].idea, "PHOTO (new): the whiteboard");
});
t("a photo can be a plain path string too, and a missing one is null", () => {
  const s = slidesOf(card(good, { script: { photos: { 0: "a.jpg" } } }));
  assert.deepEqual(s[0].photo, { path: "a.jpg" });
  assert.equal(s[1].photo, null);
});
t("a card with no beats has no slides", () => {
  assert.deepEqual(slidesOf({ format_id: "photo-carousel" }), []);
});
t("cover: needs a number or stakes, 4 to 9 words, a photo", () => {
  assert.equal(hasNumberOrStakes("8 photos"), true);
  assert.equal(hasNumberOrStakes("We almost quit"), true);
  assert.equal(hasNumberOrStakes("A nice week"), false);
  const ok = slideChecks({ kind: "cover", title: "8 photos from the week we almost quit", line: "", photo: { path: "a" } });
  assert.deepEqual(ok, [{ state: "ok" }]);
  const bad = slideChecks({ kind: "cover", title: "A nice week", line: "", photo: null }).map((c) => c.why);
  assert.ok(bad.some((w) => /3 words/.test(w)));
  assert.ok(bad.some((w) => /number or what's at stake/.test(w)));
  assert.ok(bad.some((w) => /needs a photo/.test(w)));
});
t("middle: headline 8 words or fewer, one supporting line of 20 or fewer", () => {
  const long = slideChecks({ kind: "middle", title: "one two three four five six seven eight nine", line: Array(21).fill("w").join(" ") }).map((c) => c.why);
  assert.ok(long.some((w) => /9 words · cut to 8/.test(w)));
  assert.ok(long.some((w) => /21 words · cut to 20/.test(w)));
});
t("last slide: one question, no second line; on a photo it needs one", () => {
  assert.deepEqual(slideChecks({ kind: "last", title: "What would you do?", line: "" }), [{ state: "ok" }]);
  const w = slideChecks({ kind: "last", title: "That's the week.", line: "more" }).map((c) => c.why);
  assert.ok(w.some((x) => /one question/.test(x)));
  assert.ok(w.some((x) => /no second line/.test(x)));
  assert.ok(slideChecks({ kind: "last", title: "Why?", line: "", photo: null }, { lastSlide: "photo" }).some((c) => /needs a photo/.test(c.why)));
});
t("never on a slide: emojis, hashtags, swipe arrows, 'alcohol alternative'", () => {
  const w = slideChecks({ kind: "middle", title: "Swipe → for more 🎉 #kava", line: "an alcohol alternative" }).map((c) => c.why).join(" | ");
  assert.match(w, /emojis/); assert.match(w, /hashtags/); assert.match(w, /swipe/); assert.match(w, /alcohol alternative/);
});
t("empty slide waits", () => {
  assert.deepEqual(slideChecks({ kind: "middle", title: "", line: "" }), [{ state: "wait", why: "No words yet" }]);
});
t("carouselChecks: a good post is all ✓", () => {
  const c = carouselChecks(card(good, { script: { photos: photos(8) }, caption: "Long week.\n\nWhat would you have done first?" }));
  assert.ok(c.every((x) => x.state === "ok"), JSON.stringify(c.filter((x) => x.state !== "ok")));
});
t("carouselChecks: slide count, missing words, two plain slides, caption question", () => {
  const short = good.slice(0, 4).concat(["", "Why?"]);
  const c = carouselChecks(card(short, { script: { photos: photos(6, [2, 3]) }, caption: "Something else." }));
  assert.equal(c[0].state, "warn"); assert.match(c[0].why, /6 slides/);
  assert.ok(c.some((x) => x.text === "Words on every slide" && x.state === "warn" && /5/.test(x.why)));
  assert.ok(c.some((x) => /one plain slide/.test(x.text) && x.state === "warn"));
  assert.ok(c.some((x) => /Caption ends/.test(x.text) && x.state === "warn"));
});
t("carouselChecks: nothing written waits", () => {
  const c = carouselChecks(card(Array(8).fill("")));
  assert.equal(c[1].state, "wait");
});
t("last slide setting: ink by default, photo when picked", () => {
  assert.equal(lastSlideOf(card(good)), "ink");
  assert.equal(lastSlideOf(card(good, { script: { last_slide: "photo" } })), "photo");
});

t("photoState: in, plain number slide, ink last slide, needed", () => {
  assert.equal(photoState({ kind: "middle", title: "x", photo: { path: "a" } }), "in");
  assert.equal(photoState({ kind: "middle", title: "$100,000", line: "" }), "plain");
  assert.equal(photoState({ kind: "middle", title: "$100,000", line: "since 2024" }), "needed");
  assert.equal(photoState({ kind: "last", title: "Why?" }), "ink");
  assert.equal(photoState({ kind: "last", title: "Why?" }, { lastSlide: "photo" }), "needed");
  assert.equal(photoState({ kind: "cover", title: "8 things" }), "needed");
});
t("readyToDraw: every photo in (one number slide may stay plain), words on every slide", () => {
  const withNum = good.slice(); withNum[3] = "$100,000";
  assert.equal(readyToDraw(card(withNum, { script: { photos: photos(8, [3, 7]) } })).ready, true);
  const r = readyToDraw(card(withNum, { script: { photos: photos(8, [2, 3, 7]) } }));
  assert.equal(r.ready, false); assert.deepEqual(r.needed, [3]); assert.deepEqual(r.plain, [4]);
  const two = withNum.slice(); two[4] = "40%";
  assert.deepEqual(readyToDraw(card(two, { script: { photos: photos(8, [3, 4, 7]) } })).needed, [5]);
  const blank = good.slice(); blank[2] = "";
  assert.deepEqual(readyToDraw(card(blank, { script: { photos: photos(8, [7]) } })).words, [3]);
  assert.equal(readyToDraw(card(good, { script: { photos: photos(8), last_slide: "photo" } })).ready, true);
  assert.deepEqual(readyToDraw(card(good, { script: { photos: photos(8, [7]), last_slide: "photo" } })).needed, [8]);
});
t("photoPatch / lastSlidePatch / drawPatch keep everything else in plan", () => {
  const plan = { approval: { state: "yes" }, script: { lines: { 0: "a" }, broll: { 0: "b" }, photos: { 1: { path: "old" } } } };
  const p1 = photoPatch(plan, 0, { path: " new.jpg ", by: "dylan", at: "t" });
  assert.deepEqual(p1.script.photos, { 0: { path: "new.jpg", by: "dylan", at: "t" }, 1: { path: "old" } });
  assert.deepEqual(p1.script.lines, { 0: "a" }); assert.deepEqual(p1.approval, { state: "yes" });
  assert.deepEqual(photoPatch(plan, 1, null).script.photos, {});
  assert.equal(lastSlidePatch(plan, "photo").script.last_slide, "photo");
  assert.equal(lastSlidePatch(plan, "nonsense").script.last_slide, "ink");
  const d = drawPatch(plan, { by: "dylan", at: "t" });
  assert.deepEqual(d.build, { at: "t", by: "dylan", kind: "slides", again: false });
  assert.equal(drawAsked({ plan: d }), true); assert.equal(drawAsked({ plan }), false);
  assert.deepEqual(plan.script.photos, { 1: { path: "old" } });
});

t("toDrawText: carousels asked to be drawn with no slides since", () => {
  const asked = { id: "a", title: "This can cost us $100,000", format_id: "photo-carousel", plan: { build: { at: "2026-11-23T21:00:00Z", kind: "slides" } }, versions: [] };
  const done = { ...asked, id: "b", versions: [{ label: "v1 · slide 1", built_at: "2026-11-23T21:30:00Z" }] };
  const old = { ...asked, id: "c", versions: [{ label: "v1 · slide 1", built_at: "2026-11-22T10:00:00Z" }] };
  const reel = { ...asked, id: "d", format_id: "talking-head" };
  const txt = toDrawText([asked, done, old, reel, { ...asked, id: "e", archived: true }]);
  assert.match(txt, /carousel-draw\.mjs --card/); assert.match(txt, /\(a\)/); assert.match(txt, /\(c\)/);
  assert.doesNotMatch(txt, /\(b\)|\(d\)|\(e\)/);
  assert.equal(toDrawText([done]), "");
});

console.log(`\n${n} carousel-look tests passed`);
