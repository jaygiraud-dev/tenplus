import { mergeGanttDoc, mergeSupplyDoc, mergeList, mergeNotes, parseDoc, parseSupplyDoc, canon } from "../src/lib/merge3.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = canon(got) === canon(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const base   = { tasks: [{ id: "t1", name: "Build V1 website", n: "", s: "in_progress" }] };
const remote = { tasks: [{ id: "t1", name: "Build V1 website", n: "□ pick template\n□ write copy", s: "in_progress" }] };
const local  = { tasks: [{ id: "t1", name: "Build V1 website", n: "", s: "blocked" }] };
eq("dylan's subtasks survive hendra's stale save",
  mergeGanttDoc(base, remote, local).tasks,
  [{ id: "t1", name: "Build V1 website", n: "□ pick template\n□ write copy", s: "blocked" }]);

eq("both sides' subtasks merge",
  mergeNotes("□ a", "□ a\n□ from remote", "□ a\n□ from local"),
  "□ a\n□ from remote\n□ from local");

eq("local checkbox toggle wins", mergeNotes("□ a\n□ b", "□ a\n□ b", "☑ a\n□ b"), "☑ a\n□ b");
eq("remote checkbox toggle applied", mergeNotes("□ a\n□ b", "□ a\n☑ b", "□ a\n□ b"), "□ a\n☑ b");

eq("locally deleted subtask stays deleted", mergeNotes("□ a\n□ b", "□ a\n□ b", "□ a"), "□ a");
eq("remotely deleted subtask stays deleted", mergeNotes("□ a\n□ b", "□ a", "□ a\n□ b"), "□ a");

eq("task added remotely is kept",
  mergeList([{ id: "a", n: "" }], [{ id: "a", n: "" }, { id: "b", n: "" }], [{ id: "a", n: "" }]),
  [{ id: "a", n: "" }, { id: "b", n: "" }]);
eq("task added locally is kept",
  mergeList([{ id: "a", n: "" }], [{ id: "a", n: "" }], [{ id: "a", n: "" }, { id: "c", n: "" }]),
  [{ id: "a", n: "" }, { id: "c", n: "" }]);
eq("task deleted locally stays deleted",
  mergeList([{ id: "a", n: "" }, { id: "b", n: "" }], [{ id: "a", n: "" }, { id: "b", n: "" }], [{ id: "a", n: "" }]),
  [{ id: "a", n: "" }]);
eq("task deleted remotely stays deleted",
  mergeList([{ id: "a", n: "" }, { id: "b", n: "" }], [{ id: "a", n: "" }], [{ id: "a", n: "" }, { id: "b", n: "" }]),
  [{ id: "a", n: "" }]);
eq("task deleted locally but edited remotely is kept (edit wins over delete)",
  mergeList([{ id: "a", n: "" }, { id: "b", n: "" }], [{ id: "a", n: "" }, { id: "b", n: "□ x" }], [{ id: "a", n: "" }]),
  [{ id: "a", n: "" }, { id: "b", n: "□ x" }]);

eq("field-level merge: remote owner + local dates",
  mergeList([{ id: "a", o: "", start: 1, end: 2 }], [{ id: "a", o: "dylan", start: 1, end: 2 }], [{ id: "a", o: "", start: 5, end: 9 }]),
  [{ id: "a", o: "dylan", start: 5, end: 9 }]);

eq("null base unions both sides",
  mergeGanttDoc(null, { tasks: [{ id: "a" }, { id: "b" }] }, { tasks: [{ id: "a" }, { id: "c" }] }).tasks,
  [{ id: "a" }, { id: "c" }, { id: "b" }]);

eq("header line kept alongside merged subtasks",
  mergeNotes("Notes header\n□ a", "Notes header\n□ a\n□ r", "Notes header\n□ a\n□ l"),
  "Notes header\n□ a\n□ r\n□ l");

eq("legacy array blob parses to tasks", parseDoc(JSON.stringify([{ id: "a" }])), { tasks: [{ id: "a" }] });
eq("bad json is null", parseDoc("{nope"), null);
eq("absent fields stay undefined", parseDoc(JSON.stringify({ v: 2, tasks: [] })), { tasks: [], targets: undefined, company: undefined, notes: undefined, roadmap: undefined, formula: undefined, deleted_task_ids: undefined });
eq("formula section parses through", parseDoc(JSON.stringify({ v: 2, tasks: [], formula: { rev: 3, revisions: [], blockers: [] } })).formula, { rev: 3, revisions: [], blockers: [] });
eq("a formula array blob is rejected", parseDoc(JSON.stringify({ v: 2, tasks: [], formula: [] })).formula, undefined);

{
  const L = (o) => ({ v: 2, order: ["hydration", "upbeat", "inspire"], lines: { hydration: { key: "hydration", name: "HYDRATION", rev: 1, nextRound: 13, cycles: [], revisions: [], blockers: [], ...o } } });
  const base   = { tasks: [], formula: L({ rev: 2, revisions: [{ id: "r2", rev: 2 }] }) };
  const remote = { tasks: [], formula: L({ rev: 3, revisions: [{ id: "r2", rev: 2 }, { id: "r3", rev: 3 }], blockers: [{ id: "b1", title: "samples" }] }) };
  const local  = { tasks: [], formula: L({ rev: 2, revisions: [{ id: "r2", rev: 2 }], blockers: [{ id: "b2", title: "lab" }] }) };
  const m = mergeGanttDoc(base, remote, local).formula.lines.hydration;
  eq("a line's rev takes the higher of the two", m.rev, 3);
  eq("a revision logged in the other tab survives", m.revisions.map(r => r.id).sort(), ["r2", "r3"]);
  eq("blockers from both tabs survive", m.blockers.map(b => b.id).sort(), ["b1", "b2"]);
  eq("an untouched line keeps its seeded round counter",
    mergeGanttDoc(base, remote, local).formula.lines.inspire.nextRound, 2);
}

{
  const legacyLocal = { tasks: [], formula: { rev: 6, cycles: [{ id: "c9" }], revisions: [], blockers: [] } };
  const remote = { tasks: [], formula: { v: 2, order: ["hydration", "upbeat", "inspire"], lines: { hydration: { key: "hydration", rev: 4, cycles: [], revisions: [], blockers: [] }, upbeat: { key: "upbeat", rev: 2, cycles: [], revisions: [], blockers: [] }, inspire: { key: "inspire", rev: 1, cycles: [], revisions: [], blockers: [] } } } };
  const m = mergeGanttDoc(null, remote, legacyLocal).formula;
  eq("a legacy document's rev lands on HYDRATION", m.lines.hydration.rev, 6);
  eq("its cycles land on HYDRATION too", m.lines.hydration.cycles.map(c => c.id), ["c9"]);
  eq("a cycle with no round number gets one", m.lines.hydration.cycles[0].round, 1);
  eq("the other lines are not flattened away", [m.lines.upbeat.rev, m.lines.inspire.rev], [2, 1]);
}

{
  const withCycles = (cs) => ({ v: 2, order: ["hydration", "upbeat", "inspire"], lines: { hydration: { key: "hydration", rev: 1, cycles: cs, revisions: [], blockers: [] } } });
  eq("a build cycle logged in either tab survives",
    mergeGanttDoc({ tasks: [], formula: withCycles([{ id: "c1", status: "planned" }]) },
                  { tasks: [], formula: withCycles([{ id: "c1", status: "tasting" }]) },
                  { tasks: [], formula: withCycles([{ id: "c1", status: "planned" }, { id: "c2" }]) })
      .formula.lines.hydration.cycles, [{ id: "c1", status: "tasting", round: 1 }, { id: "c2", round: 1 }]);
}

eq("notes/targets/roadmap sections merge by id",
  mergeGanttDoc({ tasks: [], notes: [{ id: "n1", body: "x" }] },
           { tasks: [], notes: [{ id: "n1", body: "x" }, { id: "n2", body: "remote" }] },
           { tasks: [], notes: [{ id: "n1", body: "edited" }] }).notes,
  [{ id: "n1", body: "edited" }, { id: "n2", body: "remote" }]);


const sc = (o = {}) => ({ suppliers: [], documents: [], flags: [], pending_actions: [], vendor_types: [], deleted_supplier_ids: [], deleted_document_ids: [], ...o });

{
  const base   = sc({ suppliers: [{ id: "a", name: "A", contact: { email: "" } }, { id: "b", name: "B", contact: { email: "" } }] });
  const remote = sc({ suppliers: [{ id: "a", name: "A", contact: { email: "dylan@x" } }, { id: "b", name: "B", contact: { email: "" } }] });
  const local  = sc({ suppliers: [{ id: "a", name: "A", contact: { email: "" } }, { id: "b", name: "B", contact: { email: "hendra@y" } }] });
  eq("two vendors edited at once both survive", mergeSupplyDoc(base, remote, local).suppliers,
    [{ id: "a", name: "A", contact: { email: "dylan@x" } }, { id: "b", name: "B", contact: { email: "hendra@y" } }]);
}

{
  const base   = sc({ suppliers: [{ id: "a", payment_terms: "TBD", contact: { email: "", phone: "" } }] });
  const remote = sc({ suppliers: [{ id: "a", payment_terms: "Net 30", contact: { email: "", phone: "555" } }] });
  const local  = sc({ suppliers: [{ id: "a", payment_terms: "TBD", contact: { email: "x@y", phone: "" } }] });
  eq("nested contact object merges key by key", mergeSupplyDoc(base, remote, local).suppliers,
    [{ id: "a", payment_terms: "Net 30", contact: { email: "x@y", phone: "555" } }]);
}

{
  const prods = p => ({ id: "cansupply", products: p });
  const base   = sc({ suppliers: [prods([{ code: "12oz-sleek", unit_price: 0.305 }, { code: "state-end-gold", unit_price: 0.05265 }])] });
  const remote = sc({ suppliers: [prods([{ code: "12oz-sleek", unit_price: 0.2999 }, { code: "state-end-gold", unit_price: 0.05265 }])] });
  const local  = sc({ suppliers: [prods([{ code: "12oz-sleek", unit_price: 0.305 }, { code: "state-end-gold", unit_price: 0.045 }])] });
  eq("product lines merge by code", mergeSupplyDoc(base, remote, local).suppliers,
    [prods([{ code: "12oz-sleek", unit_price: 0.2999 }, { code: "state-end-gold", unit_price: 0.045 }])]);
}

{
  const base   = sc({ suppliers: [{ id: "a", products: [{ code: "x", unit_price: 1 }] }] });
  const remote = sc({ suppliers: [{ id: "a", products: [{ code: "x", unit_price: 1 }, { code: "new", unit_price: 2 }] }] });
  const local  = sc({ suppliers: [{ id: "a", products: [{ code: "x", unit_price: 9 }] }] });
  eq("product added remotely survives a local price edit", mergeSupplyDoc(base, remote, local).suppliers,
    [{ id: "a", products: [{ code: "x", unit_price: 9 }, { code: "new", unit_price: 2 }] }]);
}

{
  const base   = sc({ suppliers: [{ id: "a", name: "A" }, { id: "gone", name: "Gone" }] });
  const local  = sc({ suppliers: [{ id: "a", name: "A" }], deleted_supplier_ids: ["gone"] });
  const remote = sc({ suppliers: [{ id: "a", name: "A" }, { id: "gone", name: "Gone", notes: "edited!" }] });
  const m = mergeSupplyDoc(base, remote, local);
  eq("locally deleted vendor stays deleted despite a remote edit", m.suppliers, [{ id: "a", name: "A" }]);
  eq("tombstone is carried forward", m.deleted_supplier_ids, ["gone"]);
}
{
  const base   = sc({ suppliers: [{ id: "a" }, { id: "gone" }] });
  const remote = sc({ suppliers: [{ id: "a" }], deleted_supplier_ids: ["gone"] });
  const local  = sc({ suppliers: [{ id: "a" }, { id: "gone", notes: "still editing" }] });
  eq("remotely deleted vendor stays deleted despite a local edit", mergeSupplyDoc(base, remote, local).suppliers, [{ id: "a" }]);
}
{
  const base   = sc({ documents: [{ id: "d1" }, { id: "d2" }] });
  const local  = sc({ documents: [{ id: "d1" }], deleted_document_ids: ["d2"] });
  const remote = sc({ documents: [{ id: "d1" }, { id: "d2", notes: "touched" }] });
  eq("deleted document stays deleted", mergeSupplyDoc(base, remote, local).documents, [{ id: "d1" }]);
}

{
  const base   = sc({ suppliers: [{ id: "a" }, { id: "x" }, { id: "y" }] });
  const remote = sc({ suppliers: [{ id: "a" }, { id: "y" }], deleted_supplier_ids: ["x"] });
  const local  = sc({ suppliers: [{ id: "a" }, { id: "x" }], deleted_supplier_ids: ["y"] });
  const m = mergeSupplyDoc(base, remote, local);
  eq("both sides' deletions union", m.deleted_supplier_ids.slice().sort(), ["x", "y"]);
  eq("and both vendors are gone", m.suppliers, [{ id: "a" }]);
}

{
  const base   = sc({ vendor_types: [{ key: "ingredient", label: "Ingredient" }] });
  const remote = sc({ vendor_types: [{ key: "ingredient", label: "Ingredient" }, { key: "3pl", label: "3PL" }] });
  const local  = sc({ vendor_types: [{ key: "ingredient", label: "Ingredients" }] });
  eq("vendor types merge by key", mergeSupplyDoc(base, remote, local).vendor_types,
    [{ key: "ingredient", label: "Ingredients" }, { key: "3pl", label: "3PL" }]);
}

{
  const base   = sc({ pending_actions: [{ id: "p1", action: "call" }] });
  const remote = sc({ pending_actions: [{ id: "p1", action: "call" }, { id: "p2", action: "email" }] });
  const local  = sc({ pending_actions: [] });
  eq("action added remotely, cleared locally → remote add kept, local clear kept",
    mergeSupplyDoc(base, remote, local).pending_actions, [{ id: "p2", action: "email" }]);
}

eq("parseSupplyDoc fills missing sections", parseSupplyDoc(JSON.stringify({ suppliers: [{ id: "a" }] })), sc({ suppliers: [{ id: "a" }] }));
eq("parseSupplyDoc rejects an array blob", parseSupplyDoc("[1,2]"), null);
eq("parseSupplyDoc rejects bad json", parseSupplyDoc("{oops"), null);

eq("parseDoc keeps deleted_task_ids", parseDoc(JSON.stringify({ v: 2, tasks: [], deleted_task_ids: ["a", "b"] })).deleted_task_ids, ["a", "b"]);
eq("parseDoc: no deleted_task_ids stays undefined", parseDoc(JSON.stringify({ v: 2, tasks: [] })).deleted_task_ids, undefined);
eq("parseDoc drops non-string tombstones", parseDoc({ tasks: [], deleted_task_ids: ["a", 3, null] }).deleted_task_ids, ["a"]);
eq("parseDoc legacy array has no tombstones", parseDoc("[]").deleted_task_ids, undefined);
{
  const a = JSON.parse('{"v":2,"tasks":[{"id":"x","name":"X","u":5,"deps":[]}],"company":{"b":1,"a":2}}');
  const b = JSON.parse('{"company":{"a":2,"b":1},"tasks":[{"deps":[],"u":5,"name":"X","id":"x"}],"v":2}');
  eq("canon: same doc, different key order, is equal", canon(a) === canon(b), true);
  eq("canon: a different u is a difference", canon(a) === canon({ ...a, tasks: [{ ...a.tasks[0], u: 6 }] }), false);
}

console.log(fails ? `\n${fails} FAILURES` : "\nall passed");

{
  const A = { id: "a" }, B = { id: "b" }, C = { id: "c" };
  eq("stored order wins when nobody reordered here",
    mergeList([A, B, C], [C, A, B], [A, B, C]).map(x => x.id), ["c", "a", "b"]);
  eq("a reorder made here is kept",
    mergeList([A, B, C], [A, B, C], [C, B, A]).map(x => x.id), ["c", "b", "a"]);
  eq("a stale tab with its own old order adopts the stored order",
    mergeList([B, C, A], [A, B, C], [B, C, A]).map(x => x.id), ["a", "b", "c"]);
  const N = { id: "new" };
  eq("a record added at the top here stays at the top",
    mergeList([A, B], [A, B], [N, A, B]).map(x => x.id), ["new", "a", "b"]);
  eq("a record added in the middle elsewhere lands after its neighbour",
    mergeList([A, B], [A, N, B], [A, B]).map(x => x.id), ["a", "new", "b"]);
  const stored = [B, A];
  eq("after a refresh the tab is in step with the store (no save loop)",
    canon(mergeList([A, B], stored, [A, B])), canon(stored));
}

process.exit(fails ? 1 : 0);
