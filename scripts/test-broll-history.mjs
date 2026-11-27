import assert from "node:assert/strict";
import { brollEdit, brollMetaOf, brollHistoryOf, editedLine, HISTORY_MAX } from "../src/lib/brollHistory.js";

let sc = { lines: { 0: "hi" } };
sc = brollEdit(sc, 0, " kitchen ", "dylan", "2026-11-21T20:00:00Z");
assert.equal(sc.broll[0], "kitchen");
assert.deepEqual(brollMetaOf(sc, 0), { by: "dylan", at: "2026-11-21T20:00:00Z" });
assert.equal(brollHistoryOf(sc, 0).length, 0, "nothing earlier yet");
assert.equal(sc.lines[0], "hi", "the rest of the script is kept");

assert.equal(brollEdit(sc, 0, "kitchen", "hendra"), null, "same text is no edit");

sc = brollEdit(sc, 0, "hallway", "hendra", "2026-11-21T21:00:00Z");
assert.equal(sc.broll[0], "hallway");
assert.equal(brollMetaOf(sc, 0).by, "hendra");
assert.deepEqual(brollHistoryOf(sc, 0), [{ text: "kitchen", by: "dylan", at: "2026-11-21T20:00:00Z" }], "the old one is kept with who wrote it");
assert.match(editedLine(brollMetaOf(sc, 0)), /^Last edited by Hendra · Nov 21/);

sc = brollEdit(sc, 0, "", "dylan", "2026-11-21T22:00:00Z");
assert.equal(sc.broll[0], undefined, "an empty box clears it");
assert.equal(brollHistoryOf(sc, 0)[0].text, "hallway", "newest earlier version first, and the cleared text is kept");

let big = {};
for (let i = 0; i < HISTORY_MAX + 5; i++) big = brollEdit(big, 1, "v" + i, "dylan", `2026-11-21T00:00:${String(i).padStart(2, "0")}Z`);
assert.equal(brollHistoryOf(big, 1).length, HISTORY_MAX, "history is capped");
assert.equal(brollMetaOf(big, 1).by, "dylan");
assert.equal(brollEdit({}, 2, "x", "bob").broll_meta[2].by, null, "only Dylan or Hendra are named");
console.log("broll-history: all ok");
