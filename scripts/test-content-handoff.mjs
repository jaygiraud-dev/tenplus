import assert from "node:assert/strict";
import { holderOf, otherOf, nameOf, handoffsOf, handoffPatch, handoffNotice, handoffLine, TABS } from "../src/lib/contentHandoff.js";

const card = { id: "c1", title: "7 days", owner: "Ann", plan: { pillar: "building" } };
assert.equal(holderOf(card), "ann", "old free-text owner reads as Ann");
assert.equal(holderOf({ owner: "joe" }), "joe");
assert.equal(holderOf({}), "ann");
assert.equal(otherOf("ann"), "joe");
assert.equal(nameOf("joe"), "Joe");

assert.equal(handoffPatch(card, { from: "ann", to: "joe", note: "  " }), null, "a note is required");
assert.equal(handoffPatch(card, { from: "ann", to: "bob", note: "x" }), null, "only Ann or Joe");

const p1 = handoffPatch(card, { from: "ann", to: "joe", note: " Film beats 3-5 " }, "2026-11-21T22:00:00Z");
assert.equal(p1.owner, "joe");
assert.equal(p1.plan.pillar, "building", "the rest of the plan is kept");
assert.deepEqual(p1.plan.handoffs, [{ from: "ann", to: "joe", note: "Film beats 3-5", at: "2026-11-21T22:00:00Z" }]);

const c2 = { ...card, ...p1 };
const p2 = handoffPatch(c2, { from: "joe", to: "ann", note: "Done, clips in Drive" }, "2026-11-22T01:00:00Z");
assert.equal(p2.owner, "ann");
assert.equal(handoffsOf({ ...c2, ...p2 }).length, 2, "history keeps every pass, oldest first");
assert.equal(handoffsOf({ ...c2, ...p2 })[0].to, "joe");

const n = handoffNotice(card, { from: "ann", to: "joe", note: "Film beats 3-5" });
assert.equal(n.target_user, "joe");
assert.equal(n.type, "content_handoff");
assert.equal(n.payload.piece_id, "c1", "Slack links straight to the card");
assert.match(n.title, /Ann passed "7 days" to you/);
assert.match(handoffLine(p1.plan.handoffs[0]), /^Ann → Joe · Nov 2[12]/);
assert.deepEqual(TABS, ["write", "plan", "film", "approve", "post"]);
const p3 = handoffPatch({ ...c2, ...p2 }, { from: "ann", to: "joe", note: "Film me tomorrow", tab: "film" }, "2026-11-22T02:00:00Z");
assert.deepEqual(p3.plan.handoffs.at(-1), { from: "ann", to: "joe", note: "Film me tomorrow", at: "2026-11-22T02:00:00Z", tab: "film" });
assert.equal(p3.plan.handoffs[0].tab, undefined, "an older entry is kept exactly as it was");
assert.equal(handoffsOf({ ...c2, ...p3 }).length, 3, "entries with and without a tab both read");
assert.equal("tab" in handoffPatch(card, { from: "ann", to: "joe", note: "x", tab: "somewhere" }).plan.handoffs[0], false, "an unknown tab isn't stored");
for (const tab of ["reference", "slides", "make"]) assert.equal(handoffPatch(card, { from: "ann", to: "joe", note: "x", tab }).plan.handoffs[0].tab, tab, `a carousel's ${tab} tab is stored`);
for (const tab of ["idea", "format"]) assert.equal(handoffPatch(card, { from: "ann", to: "joe", note: "x", tab }).plan.handoffs[0].tab, tab, `a LinkedIn post's ${tab} tab is stored`);
console.log("content handoff: all ok");
