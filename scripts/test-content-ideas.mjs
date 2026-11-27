import assert from "node:assert/strict";
import { allByDate, allStatus, needsApproval, mayWorkOn, approvalPatch, approvalOf, ideaSource, previewOf, whyIdea, scriptLine, slotFit, groupByPillar, groupByWeek, openSlots, bySource, ideaCounts, ideasLearning, ideasText, parked, saidNo } from "../src/lib/contentIdeas.js";
import { DEFAULT_WEEK } from "../src/lib/weekPlan.js";

const idea = (o = {}) => ({ id: "i" + Math.random(), title: "An idea", plan: {}, reference: {}, schedule: {}, versions: [], ...o });
const tt = "https://www.tiktok.com/@dry/video/7123456789";

assert.equal(needsApproval(idea()), true);
assert.equal(needsApproval(idea({ reference: { url: tt } })), true);
assert.equal(needsApproval(idea({ plan: { shots: [{ a: 1 }] } })), true);
assert.equal(needsApproval(idea({ archived: true })), false);
assert.equal(needsApproval(idea({ versions: [{ id: 1 }] })), false);
assert.equal(needsApproval(idea({ schedule: { instagram: { status: "scheduled", when: "2026-11-20" } } })), false);
assert.equal(needsApproval(idea({ schedule: { instagram: { status: "posted" } } })), false);
assert.equal(needsApproval(idea({ plan: { approved_at: "2026-11-01" } })), false);
for (const s of ["yes", "no", "later"]) assert.equal(needsApproval(idea({ plan: { approval: { state: s } } })), false);
assert.equal(needsApproval(idea({ plan: { approval: { state: "junk" } } })), true);
assert.equal(mayWorkOn(idea()), false);
assert.equal(mayWorkOn(idea({ plan: { approval: { state: "yes" } } })), true);
assert.equal(mayWorkOn(idea({ plan: { approval: { state: "no" } } })), false);
assert.equal(mayWorkOn(idea({ versions: [{ id: 1 }] })), true);
assert.equal(mayWorkOn(idea({ archived: true, plan: { approval: { state: "yes" } } })), false);

const at = new Date("2026-11-14T18:00:00Z");
const p1 = approvalPatch({ pillar: "building" }, "no", "  too salesy ", "dylan", at);
assert.deepEqual(p1, { pillar: "building", approval: { state: "no", by: "dylan", at: at.toISOString(), why: "too salesy" } });
assert.equal("why" in approvalPatch({}, "yes", "", "dylan", at).approval, false);
assert.equal("approval" in approvalPatch(p1, "", "", "dylan", at), false);
assert.equal(approvalPatch(p1, "", "", "dylan", at).pillar, "building");
assert.equal("approval" in approvalPatch({}, "maybe", "", "dylan", at), false);
assert.equal(approvalPatch(null, "yes", "", "", at).approval.by, "dylan");
assert.equal(approvalOf(idea({ plan: p1 })).why, "too salesy");

assert.equal(ideaSource(idea()), "Claude");
assert.equal(ideaSource(idea({ reference: { added_by: "dylan", url: tt } })), "you");
assert.equal(ideaSource(idea({ reference: { refs: [{ url: tt, added_by: "dylan" }] } })), "you");
assert.equal(ideaSource(idea({ reference: { refs: [{ url: tt }, { url: tt + "1", added_by: "dylan", main: true }] } })), "you");
assert.equal(ideaSource(idea({ reference: { refs: [{ url: tt }] } })), "Claude");
assert.equal(ideaSource(idea({ plan: { idea_by: "dylan" } })), "you");
assert.equal(ideaSource(idea({ reference: { source: "dylan-chat" } })), "you");

assert.equal(previewOf(idea()).kind, "none");
assert.equal(previewOf(idea({ reference: { refs: [{ url: tt }] } })).kind, "embed");
assert.match(previewOf(idea({ reference: { refs: [{ url: tt }] } })).embed, /tiktok\.com\/embed\/v2\/7123456789/);
assert.equal(previewOf(idea({ reference: { refs: [{ url: tt, dropped: "x" }, { url: "https://example.com/a" }] } })).kind, "link");
const pv = previewOf(idea({ reference: { refs: [{ url: "https://example.com/a" }, { url: tt, main: true, thumb: "https://img.test/t.jpg" }] } }));
assert.deepEqual([pv.kind, pv.thumb, pv.ref.main], ["thumb", "https://img.test/t.jpg", true]);
assert.equal(previewOf(idea({ reference: { refs: [{ url: "https://example.com/a" }, { url: tt, main: true }] } })).ref.url, tt);

assert.equal(whyIdea(idea({ reference: { series_note: "Fits the Dry truths series" } })), "Fits the Dry truths series");
assert.equal(whyIdea(idea()), "");
assert.equal(scriptLine(idea()), "No script yet");
const withBeats = idea({ reference: { structure: [{ beat: "Hook", move: "x", words: "Their hook" }, { beat: "Turn", move: "y" }] }, plan: { script: { lines: { 0: "My hook" } } } });
assert.equal(scriptLine(withBeats), "Hook: “My hook” · 1 of 2 lines written");

const dry = (d) => idea({ publish_date: d, plan: { pillar: "dry_truths" } });
assert.equal(slotFit(dry("2026-11-17"), DEFAULT_WEEK), "Tue · Dry truths ✓");
assert.equal(slotFit(dry("2026-11-18"), DEFAULT_WEEK), "off its day");
assert.equal(slotFit(idea({ plan: { pillar: "dry_truths" } }), DEFAULT_WEEK), "");
assert.equal(slotFit(idea({ publish_date: "2026-11-17" }), DEFAULT_WEEK), "");

const a = idea({ title: "a", plan: { pillar: "the_drink" } }), b = idea({ title: "b", plan: { pillar: "building" }, reference: { added_by: "dylan" } }), c = idea({ title: "c" });
assert.deepEqual(groupByPillar([a, b, c]).map((g) => g.label), ["Building TenPlus", "The drink", "No pillar"]);
assert.deepEqual(bySource([a, b, c], "you").map((x) => x.title), ["b"]);
assert.deepEqual(bySource([a, b, c], "claude").map((x) => x.title), ["a", "c"]);
assert.equal(bySource([a, b, c], "all").length, 3);
const now = new Date("2026-11-14T20:00:00Z");
const yes = idea({ plan: { approval: { state: "yes", at: "2026-11-12T10:00:00Z" } } });
const oldYes = idea({ plan: { approval: { state: "yes", at: "2026-10-01T10:00:00Z" } } });
const no = idea({ title: "salesy one", plan: { pillar: "the_drink", approval: { state: "no", why: "too salesy", at: "2026-11-13T10:00:00Z" } } });
const no2 = idea({ title: "meh", plan: { approval: { state: "no", at: "2026-11-10T10:00:00Z" } } });
const later = idea({ plan: { approval: { state: "later", at: "2026-11-13T10:00:00Z" } } });
const all = [a, b, c, yes, oldYes, no, no2, later];
assert.deepEqual(ideaCounts(all, now), { waiting: 3, yesWeek: 1, no: 2, later: 1 });
assert.equal(parked(all).length, 1);
assert.equal(saidNo(all).length, 2);

assert.deepEqual(ideasLearning(all), ["“salesy one” [The drink]: too salesy", "“meh”: no reason given"]);
const t = ideasText(all);
assert.match(t, /Waiting for Dylan's yes[\s\S]*- a\n {2}- b\n {2}- c/);
assert.match(t, /said No to[\s\S]*too salesy/);
assert.match(ideasText([yes]), /nothing: every idea has an answer/);
console.log("test:content-ideas ok");

{
  const mk = (id, d, pillar) => ({ id, publish_date: d, plan: pillar ? { pillar } : {} });
  const g = groupByWeek([mk("late", "2026-11-03"), mk("b", "2026-11-19"), mk("a", "2026-11-17"), mk("far", "2026-12-02"), mk("now", "2026-11-14"), { id: "x" }], "2026-11-14");
  assert.deepEqual(g.map((w) => w.label), ["Date passed", "This week", "Next week", "Week of Nov 30", "No date yet"]);
  assert.deepEqual(g.find((w) => w.focus).cards.map((c) => c.id), ["a", "b"]);
  assert.equal(g.find((w) => w.focus).range, "Nov 16 – Nov 21");
  const empty = groupByWeek([], "2026-11-14");
  assert.equal(empty.length, 1); assert.ok(empty[0].focus);
  const week = [{ day: "tue", pillar: "dry_truths" }, { day: "thu", pillar: "the_drink" }];
  const yes = (c) => ({ ...c, plan: { ...c.plan, approval: { state: "yes" } } });
  const o = openSlots([yes(mk("a", "2026-11-17", "dry_truths")), mk("idea", "2026-11-19", "the_drink")], "2026-11-16", week);
  assert.equal(o.filled, 1); assert.equal(o.total, 2); assert.equal(o.open.length, 1); assert.ok(o.open[0].startsWith("Thu · "));
}
console.log("ok: ideas by week");

{
  const g = allByDate([idea({ title: "b", publish_date: "2026-11-18" }), idea({ title: "a", publish_date: "2026-11-16" }), idea({ title: "old", publish_date: "2026-11-03" }), idea({ title: "cut", archived: true, publish_date: "2026-11-18" }), idea({ title: "nodate" })], "2026-11-14");
  assert.deepEqual(g.map((x) => x.label), ["Week of Nov 2", "Next week", "No date yet"]);
  assert.deepEqual(g[1].cards.map((c) => c.title), ["a", "b"]);
  assert.equal(allStatus(idea({ plan: { approval: { state: "no" } } })).label, "Said no");
  assert.equal(allStatus(idea({ plan: { approval: { state: "later" } } })).label, "Not now");
  console.log("ok: all by date");
}

{
  const w = [
    { id: "w", title: "still waiting" },
    { id: "cut", title: "cut one", archived: true },
    { id: "del", title: "deleted one", deleted_at: "2026-11-20T10:00:00Z" },
    { id: "ans", title: "answered", plan: { approval: { state: "yes", at: "2026-11-20T10:00:00Z" } } },
    { id: "built", title: "has a cut", versions: [{ id: "v1" }] },
  ];
  const txt = ideasText(w);
  assert.match(txt, /- still waiting/);
  for (const gone of ["cut one", "deleted one", "answered", "has a cut"]) assert.doesNotMatch(txt, new RegExp(gone));
  assert.match(ideasText([{ id: "x", title: "only cut", archived: true }]), /nothing: every idea has an answer/);
  console.log("ok: show leaves out cut, deleted, answered and built cards");
}
