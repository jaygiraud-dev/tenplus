import assert from "node:assert/strict";
import { postFiles, downloadUrl,
  LINKEDIN_STAGES, linkedinStage, linkedinDropAction, BAR_DEFAULT, BAR_KEY, readBar, barLines, liNumbers, barCheck,
  LI_FORMATS, formatInfo, formatOf, formatWords, formatPatch, formatAskPatch, refsKey, formatReviewState, canAskFormat,
  FORMAT_SCHEMA, formatInput, normalizeFormat, postText, seeMoreCut,
} from "../src/lib/linkedinPost.js";
import { briefRefs, refsPatch, liveRefs } from "../src/lib/contentView.js";

const NOW = Date.parse("2026-11-22T20:00:00Z");
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const STRUCT = [{ beat: "Hook", move: "A" }, { beat: "Turn", move: "B" }];
const li = (x = {}) => ({ id: "l", format_id: "linkedin-text", destinations: [{ platform: "linkedin", account: "dylan-tenplus" }], reference: { url: "https://www.linkedin.com/posts/a", creator: "Ana Cole (Okro)", hook: "Dear Diary,", metrics_text: "532 reactions · 209 comments", structure: STRUCT }, ...x });

assert.deepEqual(LINKEDIN_STAGES, ["Idea", "Writing", "Ready to post", "Posted", "Scored"]);
assert.equal(linkedinStage(li()), "Idea");
assert.equal(linkedinStage(li({ plan: { approval: { state: "yes" } } })), "Writing");
assert.equal(linkedinStage(li({ plan: { script: { lines: { 0: "a" } } } })), "Writing");
assert.equal(linkedinStage(li({ plan: { script: { lines: { 0: "a", 1: "b" } } } })), "Writing", "written but not approved");
assert.equal(linkedinStage(li({ plan: { script: { lines: { 0: "a" }, final_at: ago(1) } } })), "Ready to post");
assert.equal(linkedinStage(li({ schedule: { linkedin: { status: "posted", posted_at: ago(2) } } })), "Posted");
assert.equal(linkedinStage(li({ schedule: { linkedin: { status: "posted", url: "https://x" } }, verdict: { result: { reactions: 10 } } })), "Scored");
assert.deepEqual(linkedinDropAction(li(), "Idea"), { kind: "none" });
assert.deepEqual(linkedinDropAction(li(), "Writing"), { kind: "open", jump: ["cc-answer", "cc-beats"], msg: "Press Yes, make it here and it moves to Writing." });
assert.equal(linkedinDropAction(li(), "Ready to post").msg, "Press ✓ Approve post under your post and it moves to Ready to post.");
assert.deepEqual(linkedinDropAction(li(), "Posted").jump, ["cc-posted"]);
assert.equal(linkedinDropAction(li({ plan: { script: { lines: { 0: "a" }, final_at: ago(1) } } }), "Writing").msg, "It's in Ready to post because the post is approved. Change that here to move it back.");
assert.deepEqual(linkedinDropAction(li(), "Build"), { kind: "none" }, "a reel column isn't a LinkedIn column");

assert.equal(BAR_KEY, "content_linkedin_bar");
assert.deepEqual(readBar(null), BAR_DEFAULT);
assert.deepEqual(readBar('{"reactions":300,"comments":"25"}'), { ...BAR_DEFAULT, reactions: 300, comments: 25 });
assert.deepEqual(readBar({ reactions: -1, months: "x" }), BAR_DEFAULT, "nonsense falls back");
assert.deepEqual(readBar("not json"), BAR_DEFAULT);
assert.deepEqual(barLines({ reactions: 300 })[0], "300+ reactions and 20+ comments");
assert.deepEqual(liNumbers({ metrics_text: "1,182 reactions · 173 comments · his usual 177 (7x)" }), { reactions: 1182, comments: 173, usual: 177, multiple: 7, followers: null, worked: false, text: "1,182 reactions · 173 comments · his usual 177 (7x)" });
const anuja = liNumbers({ metrics_text: "209 · 62 on 1,356 followers · usual about 240" });
assert.deepEqual([anuja.reactions, anuja.comments, anuja.followers, anuja.usual, anuja.multiple, anuja.worked], [209, 62, 1356, 240, 0.9, true]);
assert.deepEqual([liNumbers({ reactions: 532, comments: "209", metrics_text: "nothing" }).reactions, liNumbers({ reactions: 532, comments: "209" }).comments], [532, 209]);
assert.equal(liNumbers({ metrics_text: "149 reactions · 48 comments · 1.4 times his usual of 110" }).multiple, 1.4);
assert.equal(liNumbers({}).reactions, null);
assert.deepEqual(barCheck({ metrics_text: "1,182 reactions · 173 comments · his usual 177 (7x)", proven: true }).passes, true);
assert.deepEqual(barCheck({ metrics_text: "209 · 62 on 1,356 followers · usual about 240", proven: true }).below, false, "a usual of 200+ passes at 0.9x");
const mitch = barCheck({ metrics_text: "149 reactions · 48 comments · his usual 110 (1.4x)", proven: false });
assert.deepEqual(mitch.reasons, ["Marked as not proven when its numbers were checked", "149 reactions (the bar is 200)", "1.4x their usual (the bar is 3x, or a usual of 200+)"]);
assert.equal(barCheck({ metrics_text: "44 reactions, 10 comments" }).reasons.length, 2);
assert.equal(barCheck({ reactions: 400, comments: 30, followers: 90000 }).reasons[0], "90,000 followers (the bar is under about 35,000)");
assert.deepEqual([barCheck({ creator: "x" }).unchecked, barCheck({ creator: "x" }).below, barCheck({ creator: "x" }).passes], [true, false, false], "no numbers: to check, not a pass");
assert.equal(barCheck({ metrics_text: "250 reactions · 30 comments" }, { reactions: 300 }).below, true, "the settings row's bar is the bar");

assert.deepEqual(LI_FORMATS.map((f) => f.id), ["story", "photo", "document", "list", "other"]);
assert.equal(formatWords("story"), "a short story post");
assert.equal(formatInfo("nope"), null);
assert.deepEqual(formatOf(li()), {});
const t0 = new Date("2026-11-22T10:00:00Z");
const plan0 = { approval: { state: "yes" }, script: { lines: { 0: "keep me" } }, handoffs: [{ to: "hendra" }] };
const p1 = formatPatch(plan0, { pick: "photo" }, "dylan", t0);
assert.deepEqual(p1, { ...plan0, format: { pick: "photo", by: "dylan", at: t0.toISOString() } }, "nothing else in plan changes");
assert.deepEqual(formatPatch(p1, { note: "  a carousel PDF  " }, "hendra", t0).format, { pick: "photo", note: "a carousel PDF", by: "hendra", at: t0.toISOString() });
assert.equal(formatPatch(p1, { pick: "tweet" }, "dylan", t0), null, "only a known format");
assert.equal("pick" in formatPatch(p1, { pick: null }, "dylan", t0).format, false);
assert.deepEqual(formatAskPatch(p1, t0).format, { ...p1.format, asked_at: t0.toISOString() });
const key = refsKey(li());
assert.equal(key, "https://www.linkedin.com/posts/a");
assert.equal(formatReviewState(li(), NOW), "none");
assert.equal(formatReviewState(li({ plan: { format: { asked_at: ago(0.01) } } }), NOW), "asking");
assert.equal(formatReviewState(li({ plan: { format: { asked_at: ago(1) } } }), NOW), "stuck");
assert.equal(formatReviewState(li({ plan: { format: { asked_at: ago(1), review_error: { at: ago(0.9), message: "x" } } } }), NOW), "error");
const done = li({ plan: { format: { asked_at: ago(1), review: { at: ago(0.9), recommend: "story", why: "w", refs: key } } } });
assert.equal(formatReviewState(done, NOW), "done");
assert.equal(canAskFormat(done, NOW), false, "never the same question twice");
const moved = { ...done, reference: { ...done.reference, more: { url: "https://www.linkedin.com/posts/b", creator: "Maya" } } };
assert.equal(formatReviewState(moved, NOW), "stale");
assert.equal(canAskFormat(moved, NOW), true);
assert.deepEqual(FORMAT_SCHEMA.properties.recommend.enum, ["story", "photo", "document", "list"]);
assert.deepEqual(formatInput(moved), { title: "", what: "", references: [
  { creator: "Ana Cole (Okro)", opening_line: "Dear Diary,", numbers: "532 reactions · 209 comments", why_it_worked: "", her_notes: "" },
  { creator: "Maya", opening_line: "", numbers: "", why_it_worked: "", her_notes: "" }] });
const nf = normalizeFormat({ recommend: "story", why: " Both are stories. ", based_on: ["Ana Cole: 532", " ", "Maya: 324"] }, li(), "2026-11-22T10:00:00.000Z");
assert.deepEqual(nf, { at: "2026-11-22T10:00:00.000Z", by: "claude", recommend: "story", why: "Both are stories.", based_on: ["Ana Cole: 532", "Maya: 324"], refs: key });
assert.equal(normalizeFormat({ recommend: "tweet", why: "x" }, li()), null);
assert.equal(normalizeFormat({ recommend: "story", why: "" }, li()), null);

assert.equal(postText([" Dear Diary, ", "", "Today we switched.", null]), "Dear Diary,\n\nToday we switched.");
assert.deepEqual(seeMoreCut(""), { shown: "", rest: "" });
assert.deepEqual(seeMoreCut("Short."), { shown: "Short.", rest: "" });
assert.deepEqual(seeMoreCut("One\n\nTwo\n\nThree"), { shown: "One\n\nTwo", rest: "Three" }, "three lines, blank ones count");
const long = "word ".repeat(80).trim();
const cut = seeMoreCut(long);
assert.ok(cut.shown.length <= 210 && cut.shown.length > 150 && !cut.shown.endsWith(" ") && cut.rest.startsWith("word"), "about 210 characters, at a word");
assert.equal(cut.shown + " " + cut.rest, long, "nothing lost");

const r2 = briefRefs({ ...li(), reference: { ...li().reference, proven: true, checked_at: "2026-11-21", prev: { creator: "Anna Teal" },
  more: { url: "https://www.linkedin.com/posts/b", creator: "Maya Moss", hook: "As a founder, I almost quit.", metrics_text: "324 · 58" } } });
assert.deepEqual(r2.map((r) => [r.creator, r.hook, r.metrics_text, r.second || false]), [["Ana Cole (Okro)", "Dear Diary,", "532 reactions · 209 comments", false], ["Maya Moss", "As a founder, I almost quit.", "324 · 58", true]]);
assert.deepEqual([r2[0].proven, r2[0].checked_at], [true, "2026-11-21"]);
const asList = briefRefs({ ...li(), reference: { ...li().reference, more: [{ url: "https://www.linkedin.com/posts/b", creator: "B" }, { creator: "C", hook: "h" }] } });
assert.deepEqual(asList.map((r) => r.creator), ["Ana Cole (Okro)", "B", "C"]);
assert.equal(refsKey({ reference: { url: "u1", more: [{ url: "u2" }] } }), "u1|u2");
assert.equal(formatInput({ reference: { url: "u1", more: [{ url: "u2", creator: "M" }] } }).references.length, 2);
const withMore = { ...li(), reference: { ...li().reference, prev: { creator: "Anna Teal" }, more: { url: "https://www.linkedin.com/posts/b", creator: "Maya Moss" } } };
const edited = refsPatch(withMore, { notes: [1, "the opening line"] }, new Date(NOW));
assert.deepEqual([edited.refs.length, edited.refs[1].notes, edited.prev, edited.more.creator, edited.hook], [2, "the opening line", { creator: "Anna Teal" }, "Maya Moss", "Dear Diary,"]);
assert.equal(liveRefs({ ...withMore, reference: edited }).length, 2);
const reel = { reference: { url: "https://www.tiktok.com/@a/video/1", creator: "@a", views: 10, more: { url: "https://x" }, hook: "h" } };
assert.deepEqual(Object.keys(briefRefs(reel)[0]).sort(), ["beats", "creator", "multiple", "platform", "url", "views", "why_it_works"].sort());
assert.equal(briefRefs(reel).length, 1);

const U = "https://x.supabase.co/storage/v1/object/public/content-media/678/TenPlus carousel.pdf";
assert.deepEqual(postFiles({ plan: { files: [{ url: U, name: "TenPlus.pdf" }, { url: U }, { url: "javascript:alert(1)" }, null] } }), [{ url: U, name: "TenPlus.pdf" }]);
assert.equal(postFiles({ plan: { files: [{ url: "https://a.com/b/c%20d.pdf" }] } })[0].name, "c d.pdf");
assert.deepEqual(postFiles({}), []);
assert.equal(downloadUrl({ url: U, name: "TenPlus.pdf" }), U + "?download=TenPlus.pdf");
assert.equal(downloadUrl({ url: "https://a.com/x.pdf", name: "x.pdf" }), "https://a.com/x.pdf");

{
  const L = await import("../src/lib/linkedinPost.js");
  const PDF = "https://x.supabase.co/storage/v1/object/public/content-media/a/TenPlus-100K.pdf";
  const car = { plan: { carousel_from: "abc", files: [{ url: PDF, name: "TenPlus-100K.pdf" }], format: { note: "Document (PDF) carousel" } } };
  assert.deepEqual(L.fromCarousel(car), { cardId: "abc", files: [{ url: PDF, name: "TenPlus-100K.pdf" }] });
  assert.equal(L.formatOf(car).pick, "document", "a carousel post is a swipe-through document");
  assert.equal(L.formatOf(car).derived, true);
  assert.equal(L.formatOf({ plan: { ...car.plan, format: { pick: "photo" } } }).pick, "photo", "her own pick wins");
  assert.equal(L.fromCarousel({ plan: { files: [{ url: "https://a.com/p.jpg", name: "p.jpg" }] } }), null, "a photo isn't a carousel");
  assert.equal(L.formatOf({ plan: {} }).pick, undefined);
  assert.deepEqual(L.companionStructure().map((b) => b.beat), ["The hook", "What's in it", "The honest part", "What's next", "The ask"]);
  assert.ok(L.companionStructure().every((b) => b.question && !b.words), "questions to answer, no words written for her");
}
console.log("linkedin post: all ok");
