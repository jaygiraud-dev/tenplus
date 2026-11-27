import assert from "node:assert/strict";
import { patchTaskInDoc, appendTaskToDoc, applyTaskOps, stampChanged, stampDocString, toggleCheck, ganttWeek, GANTT_START, WEEK } from "../src/lib/ganttPatch.js";

const doc = { v: 2, tasks: [{ id: "a", name: "A", n: "note\n□ one @hendra\n☑ two\n□ three", rev: 3 }, { id: "b", name: "B" }], targets: [{ id: "x" }], company: { name: "TenPlus" } };
const raw = JSON.stringify(doc);

assert.equal(toggleCheck("note\n□ one\n☑ two\n□ three", 0), "note\n☑ one\n☑ two\n□ three");
assert.equal(toggleCheck("note\n□ one\n☑ two\n□ three", 1), "note\n□ one\n□ two\n□ three");
assert.equal(toggleCheck("note\n□ one\n☑ two\n□ three", 2), "note\n□ one\n☑ two\n☑ three");

const out = JSON.parse(patchTaskInDoc(raw, "a", t => ({ ...t, n: toggleCheck(t.n, 2) })));
assert.equal(out.v, 2);
assert.deepEqual(out.targets, doc.targets);
assert.deepEqual(out.company, doc.company);
assert.deepEqual(out.tasks[1], doc.tasks[1]);
assert.equal(out.tasks[0].rev, 3);
assert.equal(out.tasks[0].n, "note\n□ one @hendra\n☑ two\n☑ three");

assert.equal(patchTaskInDoc(raw, "zz", t => ({ ...t, n: "x" })), null);
assert.equal(patchTaskInDoc(raw, "a", t => t), null);
assert.equal(patchTaskInDoc("not json", "a", t => ({ ...t, n: "x" })), null);

const legacy = JSON.parse(patchTaskInDoc(JSON.stringify(doc.tasks), "b", t => ({ ...t, s: "done" })));
assert.ok(Array.isArray(legacy) && legacy[1].s === "done");

const app = JSON.parse(appendTaskToDoc(raw, { id: "c", name: "C" }));
assert.equal(app.tasks.length, 3); assert.deepEqual(app.targets, doc.targets);
assert.equal(appendTaskToDoc(raw, { id: "a", name: "dup" }), null);

{
  const prev = [{ id: "a", name: "A", u: 100 }, { id: "b", name: "B", u: 100 }, { id: "c", name: "C" }];
  const next = [{ id: "a", name: "A", u: 100 }, { id: "b", name: "B2", u: 100 }, { id: "c", name: "C" }, { id: "d", name: "D" }];
  const out = stampChanged(prev, next, 500);
  assert.equal(out[0].u, 100, "unchanged keeps its u");
  assert.equal(out[1].u, 500, "changed is stamped");
  assert.equal(out[2].u, undefined, "unchanged with no u stays without");
  assert.equal(out[3].u, 500, "new is stamped");
  assert.equal(next[1].u, 100, "input is not mutated");
  assert.equal(stampChanged([{ id: "a", x: 1, y: 2, u: 7 }], [{ y: 2, id: "a", x: 1, u: 7 }], 500)[0].u, 7);
  assert.equal(stampChanged([{ id: "a", name: "A", u: 300 }], [{ id: "a", name: "A", u: 100 }], 500)[0].u, 300);
  assert.equal(stampChanged([{ id: "a", name: "A", u: 900 }], [{ id: "a", name: "A2", u: 100 }], 500)[0].u, 901);
}

{
  const before = JSON.stringify({ v: 2, tasks: [{ id: "a", name: "A", u: 1 }, { id: "b", name: "B", u: 1 }], company: { name: "T" } });
  const after = JSON.stringify({ v: 2, tasks: [{ id: "a", name: "A!", u: 1 }], company: { name: "T" } });
  const o = JSON.parse(stampDocString(before, after, 777));
  assert.equal(o.tasks[0].u, 777);
  assert.deepEqual(o.deleted_task_ids, ["b"]);
  assert.deepEqual(o.company, { name: "T" });
  const leg = JSON.parse(stampDocString(JSON.stringify([{ id: "a", name: "A" }]), JSON.stringify([{ id: "a", name: "A2" }]), 9));
  assert.ok(Array.isArray(leg) && leg[0].u === 9);
  assert.equal(stampDocString(before, "not json", 1), "not json");
}

{
  const d = JSON.stringify({ v: 2, tasks: [{ id: "a" }, { id: "b" }], deleted_task_ids: ["old"] });
  const r = JSON.parse(applyTaskOps(d, { remove: ["a", "nope"] }));
  assert.deepEqual(r.tasks, [{ id: "b" }]);
  assert.deepEqual(r.deleted_task_ids, ["old", "a"], "only ids that existed, no duplicates");
  const again = JSON.parse(applyTaskOps(JSON.stringify(r), { remove: ["b"], add: [] }));
  assert.deepEqual(again.deleted_task_ids, ["old", "a", "b"]);
  const readd = JSON.parse(applyTaskOps(JSON.stringify(r), { add: [{ id: "a", name: "back" }] }));
  assert.deepEqual(readd.deleted_task_ids, ["old"]);
  assert.equal(readd.tasks.length, 2);
  assert.equal(applyTaskOps(JSON.stringify({ v: 2, tasks: [{ id: "a" }] }), { remove: ["zz"] }), null);
  const lg = JSON.parse(applyTaskOps(JSON.stringify([{ id: "a" }, { id: "b" }]), { remove: ["a"] }));
  assert.ok(Array.isArray(lg) && lg.length === 1);
  const many = Array.from({ length: 1005 }, (_, i) => "t" + i);
  const big = JSON.stringify({ v: 2, tasks: [{ id: "x" }], deleted_task_ids: many });
  const capped = JSON.parse(applyTaskOps(big, { remove: ["x"] })).deleted_task_ids;
  assert.equal(capped.length, 1000); assert.equal(capped.at(-1), "x"); assert.equal(capped[0], "t6");
  const ap = JSON.parse(appendTaskToDoc(JSON.stringify({ v: 2, tasks: [], deleted_task_ids: ["c", "d"] }), { id: "c" }));
  assert.deepEqual(ap.deleted_task_ids, ["d"]);
  assert.equal(applyTaskOps(JSON.stringify({ v: 2, tasks: [{ id: "a" }], deleted_task_ids: ["a"] }), { add: [{ id: "a" }] }), null);
}

assert.deepEqual(ganttWeek(GANTT_START), { weekStart: GANTT_START, weekEnd: GANTT_START + WEEK, weekNum: 1 });
assert.equal(ganttWeek(GANTT_START + 3 * WEEK + 5).weekNum, 4);

console.log("gantt-patch: all checks passed");
