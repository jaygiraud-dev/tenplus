import assert from "node:assert/strict";
import { geminiFromText, geminiOf, roundsOf, reviewPatch, openAsks, cutStats, cutPath } from "../src/lib/cutRounds.js";

const txt = `1) 0:03 subtitle covers Dylan's chin, move it up 40px. 0:11 clipped word "boxes".
2) hook 7/10, pacing 8/10, audio: 6/10, story 8, overall 7/10
3) Ready to post: no`;
const g = geminiFromText(txt, { model: "gemini-3.8-flash", at: "2026-11-18T21:00:00Z" });
assert.equal(g.ready, false);
assert.deepEqual(g.scores, { hook: 7, pacing: 8, audio: 6, story: 8, overall: 7 });
assert.equal(g.overall, 7);
assert.equal(g.model, "gemini-3.8-flash");
assert.equal(geminiFromText("Overall 9/10. ready to post: YES").ready, true);
assert.equal(geminiFromText(""), null);

assert.deepEqual(geminiOf({ gemini: { note: "Only flag checked in code", overall: 8 } }), { checked: true, ready: null, overall: 8, text: "Only flag checked in code", model: null });
assert.equal(geminiOf({ gemini: g }).ready, false);
assert.equal(geminiOf({ gemini: g }).overall, 7);
assert.equal(geminiOf({ gemini: null }).checked, false);
assert.equal(geminiOf({}).checked, false);
assert.equal(geminiOf({ gemini: txt }).checked, true);

let review = reviewPatch(null, "review", null, [], "v1", "2026-11-18T10:00:00Z");
assert.deepEqual(roundsOf({ review }), []);
review = reviewPatch(review, "changes", "Back to Claude.", ["Touch up my face", "Chaotic b-roll: nothing happens"], "v1", "2026-11-18T11:00:00Z");
assert.equal(roundsOf({ review }).length, 1);
assert.deepEqual(openAsks({ review }), ["Touch up my face", "Chaotic b-roll: nothing happens"]);
review = reviewPatch(review, "review", null, [], "v2", "2026-11-18T12:00:00Z");
assert.equal(review.rounds.length, 1);
assert.deepEqual(openAsks({ review }), []);
review = reviewPatch(review, "changes", "Back to Claude.", ["Make the b-roll interesting like the reference"], "v2", "2026-11-18T13:00:00Z");
review = reviewPatch(review, "review", null, [], "v3", "2026-11-18T14:00:00Z");
review = reviewPatch(review, "approved", null, [], "v3", "2026-11-18T15:00:00Z");
const rs = roundsOf({ review });
assert.deepEqual(rs.map((r) => [r.n, r.status, r.version]), [[1, "changes", "v1"], [2, "changes", "v2"], [3, "approved", "v3"]]);
assert.deepEqual(rs[0].asks, ["Touch up my face", "Chaotic b-roll: nothing happens"]);
assert.deepEqual(roundsOf({ review: { status: "changes", at: "2026-11-01T00:00:00Z", note: "x", asks: ["y"] } }).map((r) => r.asks), [["y"]]);
assert.deepEqual(openAsks({ review: { status: "changes", note: "Fix the cover" } }), ["Fix the cover"]);

const card = { id: "a1b2c3d4-e5", studio_id: "12-days", review, versions: [{ gemini: g }, { gemini: null }, {}] };
assert.deepEqual(cutStats(card), { cuts: 3, unchecked: 2, rounds: 2 });
assert.equal(cutPath(card, "v9 · Blake Pitt", "x.MOV"), "12-days/v9-blake-pitt.mov");
assert.equal(cutPath({ id: "a1b2c3d4-e5" }, "", "x"), "a1b2c3d4/cut.mp4");

console.log("cut-rounds: all good");
