import assert from "node:assert/strict";
import { reviewInput, normalizeReview, reviewState, nextStep, canSend, REVIEW_WAIT_MS, REVIEW_SCHEMA, REVIEW_SYSTEM, CAROUSEL_SYSTEM, TEXT_POST_SYSTEM, reviewSystemFor, textPostCard } from "../src/lib/scriptReview.js";

const T0 = Date.parse("2026-11-17T18:00:00Z");
const iso = (d) => new Date(T0 + d).toISOString();
const card = (script = {}) => ({
  id: "c1", title: "12 days to launch",
  workspace: { what: "Countdown post", rules: ["A real number in the hook"], talking_points: ["Tampa"] },
  reference: { structure: [{ beat: "Hook", move: "A number", words: "30 days until" }, { beat: "Proof", move: "Show it", words: "Here's the box" }, "junk"],
    refs: [{ url: "x", creator: "@a", main: true, notes: "love the pace" }, { url: "y", dropped: true }] },
  plan: { script },
});

const inp = reviewInput(card({ lines: { 0: "12 days until our first cans" } }));
assert.equal(inp.beats.length, 2);
assert.equal(inp.beats[0].mine, "12 days until our first cans");
assert.equal(inp.beats[1].mine, "");
assert.equal(inp.main_reference.her_notes, "love the pace");
assert.deepEqual(inp.rules, ["A real number in the hook"]);
assert.ok(!JSON.stringify(inp).includes("c1"), "no ids sent");
assert.equal(REVIEW_SCHEMA.type, "object");

const c = card({ lines: { 0: "12 days until our first cans", 1: "We packed it" } });
const rv = normalizeReview({ verdict: "Strong hook.", hooks: ["a", "b", "c", "d"], flags: [],
  beats: [{ index: 0, does_job: true, note: "Good number", ask: "", line: "" },
    { index: 1, does_job: false, note: "Show it", ask: "What did you see?", line: "We packed it — box by box" },
    { index: 9, does_job: false, note: "x", ask: "", line: "y" }] }, c, iso(0));
assert.equal(rv.verdict, "Strong hook.");
assert.equal(rv.hooks.length, 3);
assert.deepEqual(Object.keys(rv.notes), ["0", "1"]);
assert.equal(rv.lines[1], "We packed it - box by box", "no em dashes");
assert.equal(rv.lines[0], undefined);
assert.equal(rv.missing.length, 1);
assert.equal(rv.missing[0].beat, "Proof");
assert.equal(rv.missing[0].reference_said, "Here's the box");
assert.equal(rv.reviewed[0], "12 days until our first cans");
assert.equal(normalizeReview(null, c), null);
assert.equal(normalizeReview({ verdict: "", beats: [] }, c), null);

assert.equal(reviewState(card()), "none");
assert.equal(reviewState(card({ sent_at: iso(0) }), T0 + 1000), "reviewing");
assert.equal(reviewState(card({ sent_at: iso(0) }), T0 + REVIEW_WAIT_MS + 1), "stuck");
assert.equal(reviewState(card({ sent_at: iso(0), review_error: { at: iso(1000), message: "x" } }), T0 + 2000), "error");
const done = card({ lines: c.plan.script.lines, sent_at: iso(0), review: rv });
const later = { ...done, plan: { script: { ...done.plan.script, review: { ...rv, at: iso(5000) } } } };
assert.equal(reviewState(later, T0 + 6000), "done");
const took = { ...later, plan: { script: { ...later.plan.script, lines: { ...later.plan.script.lines, 1: "We packed it - box by box" } } } };
assert.equal(reviewState(took, T0 + 6000), "done");
const edited = { ...later, plan: { script: { ...later.plan.script, lines: { ...later.plan.script.lines, 1: "New line" } } } };
assert.equal(reviewState(edited, T0 + 6000), "stale");
assert.equal(reviewState({ ...edited, plan: { script: { ...edited.plan.script, sent_at: iso(9000) } } }, T0 + 9500), "reviewing");

assert.equal(canSend(card()), true);
assert.equal(canSend(card({ sent_at: iso(0) }), T0 + 1000), false);
assert.equal(canSend(later, T0 + 6000), false);
assert.equal(canSend(edited, T0 + 6000), true);

assert.match(nextStep(card()), /write your lines/);
assert.match(nextStep(card({ lines: { 0: "x" } })), /write 1 more line/);
assert.match(nextStep(c), /send your script to Claude/);
assert.match(nextStep(card({ ...c.plan.script, sent_at: iso(0) }), T0 + 1000), /reviewing/);
assert.match(nextStep(later, T0 + 6000), /rework the 1 beat/);
assert.match(nextStep(edited, T0 + 6000), /changed lines/);
assert.match(nextStep(card({ final_at: iso(0) })), /approved/);
console.log("script-review: ok");

{
  const card = { reference: { structure: [{ beat: "Hook", move: "x" }, { beat: "Two", move: "y" }] },
    plan: { script: { lines: { 0: "hi", 1: "two" }, broll: { 0: "kitchen" } } } };
  assert.equal(reviewInput(card).beats[0].broll, "kitchen", "Claude sees her B-roll");
  const rv = normalizeReview({ verdict: "ok", hooks: [], flags: [], beats: [
    { index: 0, does_job: true, note: "", ask: "", line: "", broll: "kitchen" },
    { index: 1, does_job: true, note: "", ask: "", line: "", broll: "whiteboard close-up" }] }, card, "2026-11-21T10:00:00Z");
  assert.deepEqual(rv.broll, { 1: "whiteboard close-up" }, "only real suggestions");
  assert.deepEqual(rv.reviewed_broll, { 0: "kitchen", 1: "" });
  const sent = { ...card, plan: { script: { ...card.plan.script, sent_at: "2026-11-21T09:59:00Z", review: rv } } };
  assert.equal(reviewState(sent, Date.parse("2026-11-21T10:01:00Z")), "done");
  const edited = { ...sent, plan: { script: { ...sent.plan.script, broll: { 0: "hallway" } } } };
  assert.equal(reviewState(edited, Date.parse("2026-11-21T10:01:00Z")), "stale", "a B-roll change can be sent again");
  const took = { ...sent, plan: { script: { ...sent.plan.script, broll: { 0: "kitchen", 1: "whiteboard close-up" } } } };
  assert.equal(reviewState(took, Date.parse("2026-11-21T10:01:00Z")), "done", "taking Claude's B-roll isn't a change");
  assert.ok(REVIEW_SCHEMA.properties.beats.items.required.includes("broll"));
  console.log("ok   B-roll in the review");
}

{
  const reel = { format_id: "reels-talking", destinations: [{ platform: "instagram" }], reference: { structure: [{ beat: "Hook", move: "x" }] }, plan: { script: { lines: { 0: "a" } } } };
  const car = { ...reel, format_id: "photo-carousel" };
  assert.equal(reviewSystemFor(reel), REVIEW_SYSTEM);
  assert.equal(reviewSystemFor(car), CAROUSEL_SYSTEM);
  assert.equal(reviewSystemFor({ ...car, destinations: [{ platform: "linkedin" }] }), TEXT_POST_SYSTEM, "a carousel sent only to LinkedIn is a text post, not a carousel");
  assert.ok(/CAROUSEL, not a video/.test(CAROUSEL_SYSTEM) && /photo for that slide/.test(CAROUSEL_SYSTEM) && !/said to camera, the whole line/i.test(CAROUSEL_SYSTEM));
  assert.equal("format" in reviewInput(reel), false, "a reel's input is unchanged");
  assert.match(reviewInput(car).format, /photo carousel/);
  console.log("ok   a carousel is reviewed as slides");
}

{
  const li = { format_id: "linkedin-text", destinations: [{ platform: "linkedin", account: "dylan-tenplus" }], reference: { structure: [{ beat: "Hook", move: "x" }, { beat: "Close", move: "y" }] }, plan: { script: { lines: { 0: "Dear Diary," } } } };
  assert.equal(textPostCard(li), true);
  assert.equal(textPostCard({ format_id: "linkedin-text" }), true, "no destinations: the format says so");
  assert.equal(textPostCard({ format_id: "reels-talking", destinations: [{ platform: "instagram" }] }), false);
  assert.equal(reviewSystemFor(li), TEXT_POST_SYSTEM);
  assert.ok(/WRITTEN LinkedIn post/.test(TEXT_POST_SYSTEM) && /broll: always empty/.test(TEXT_POST_SYSTEM) && /Never write the whole post/.test(TEXT_POST_SYSTEM) && /gives you a buzz" is fine/.test(TEXT_POST_SYSTEM));
  assert.match(reviewInput(li).format, /^LinkedIn post: each beat is a part/);
  assert.match(reviewInput({ ...li, plan: { ...li.plan, format: { pick: "story" } } }).format, /the format she picked: story$/);
  assert.match(reviewInput({ ...li, plan: { ...li.plan, format: { pick: "other", note: "a poll" } } }).format, /the format she picked: other \(a poll\)$/);
  const now = Date.parse("2026-11-22T10:00:00Z");
  assert.equal(canSend(li, now), true);
  const sent = { ...li, plan: { ...li.plan, script: { ...li.plan.script, sent_at: "2026-11-22T09:59:00Z" } } };
  assert.equal(canSend(sent, now), false, "one press, one call");
  const raw = { verdict: "Good opening.", beats: [{ index: 0, does_job: true, note: "Works.", ask: "", line: "", broll: "" }, { index: 1, does_job: false, note: "Missing.", ask: "How does it end?", line: "", broll: "" }], hooks: [], flags: [] };
  const rv = normalizeReview(raw, li, "2026-11-22T10:00:00Z");
  assert.deepEqual([rv.verdict, rv.missing.length, Object.keys(rv.broll).length], ["Good opening.", 1, 0]);
  console.log("ok   a LinkedIn post is reviewed as a written post");
}

{
  const { ONE_LINER_SYSTEM, oneLinerCard } = await import("../src/lib/scriptReview.js");
  const ol = { id: "o", title: "Gym", plan: { card_format: "one_liner", script: { lines: { 0: "Out all night. Fine the next day.", 1: "an older line" } } },
    reference: { structure: [{ beat: "Hook", move: "The claim", words: "went out last night" }, { beat: "Turn", move: "Proof" }] } };
  assert.equal(oneLinerCard(ol), true);
  assert.equal(reviewSystemFor(ol), ONE_LINER_SYSTEM);
  assert.match(ONE_LINER_SYSTEM, /under 2 seconds/);
  assert.match(ONE_LINER_SYSTEM, /Nobody talks/);
  assert.equal(reviewSystemFor({ ...ol, format_id: "photo-carousel" }), CAROUSEL_SYSTEM, "a carousel keeps its review");
  assert.equal(reviewSystemFor({ ...ol, plan: {} }), REVIEW_SYSTEM, "a reel keeps its review");
  const input = reviewInput(ol);
  assert.deepEqual(input.beats, [{ index: 0, beat: "The line", job: "One line on screen, read in under 2 seconds", reference_said: "went out last night", mine: "Out all night. Fine the next day.", broll: "" }], "one beat: her line; the earlier idea's beats aren't sent");
  assert.match(input.format, /^one-liner/);
  const noBeats = { ...ol, reference: null };
  assert.equal(reviewInput(noBeats).beats.length, 1, "a one-liner with no reference beats still sends its line");
  const rv = normalizeReview({ verdict: "Lands.", beats: [{ index: 0, does_job: true, note: "Short and clear.", line: "" }, { index: 1, note: "x" }], hooks: ["Out all night, fine by 9."] }, noBeats, "2026-11-30T10:00:00Z");
  assert.deepEqual([rv.verdict, Object.keys(rv.notes), rv.hooks], ["Lands.", ["0"], ["Out all night, fine by 9."]]);
  assert.equal(reviewState({ ...noBeats, plan: { ...noBeats.plan, script: { ...noBeats.plan.script, sent_at: "2026-11-30T09:00:00Z", review: rv } } }, Date.parse("2026-11-30T10:01:00Z")), "done");
  console.log("ok   a one-liner is reviewed as one line on screen");
}
