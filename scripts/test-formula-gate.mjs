#!/usr/bin/env node
import {
  wouldCycle,
  formulaImpact, applyReformulation, suggestsFormulaDep, normFormula, daysHeld,
  migrateTask, taskLines, taskStamps, staleLinesFor, isStale, stampTaskDone, reaffirm,
  setLine, lineList, normCycle, DAY,
} from "../src/lib/formulaGate.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const T = Date.UTC(2026, 8, 1);
const F = (revs = {}) => {
  let f = normFormula(null);
  for (const [k, rev] of Object.entries(revs)) f = setLine(f, k, { rev });
  return f;
};

{
  const f = normFormula(null);
  eq("four lines, in order", f.order, ["hydration", "upbeat", "inspire", "blue_lotus"]);
  eq("every line starts at Rev 1", lineList(f).map((l) => l.rev), [1, 1, 1, 1]);
  eq("round counters are seeded per line", lineList(f).map((l) => l.nextRound), [13, 1, 2, 1]);
  eq("a junk formula section normalises", lineList(normFormula([1, 2])).map((l) => l.name), ["HYDRATION", "UPBEAT", "INSPIRE", "Blue lotus"]);
  const old = normFormula({ v: 2, order: ["inspire", "hydration", "upbeat"], lines: { hydration: { rev: 4 } } });
  eq("an older saved order keeps its order and gains Blue lotus", old.order, ["inspire", "hydration", "upbeat", "blue_lotus"]);
  eq("Blue lotus starts clean", [old.lines.blue_lotus.rev, old.lines.blue_lotus.cycles.length], [1, 0]);
}

{
  const f = normFormula({ rev: 6, cycles: [{ id: "c1" }], revisions: [{ id: "r1" }], blockers: [{ id: "b1" }] });
  eq("a legacy rev lands on HYDRATION", f.lines.hydration.rev, 6);
  eq("legacy cycles land on HYDRATION", f.lines.hydration.cycles.length, 1);
  eq("the new lines start clean", [f.lines.upbeat.rev, f.lines.inspire.cycles.length], [1, 0]);
}
eq("a legacy fdep task means HYDRATION", taskLines({ fdep: true }), ["hydration"]);
eq("a legacy frev becomes an HYDRATION stamp", taskStamps({ fdep: true, frev: 3 }), { hydration: 3 });
eq("a legacy redo flag keeps the revision it was valid at", taskStamps({ fdep: true, staleFrom: 2 }), { hydration: 2 });
eq("migration moves it to the new shape",
  migrateTask({ id: "a", fdep: true, frev: 3, stale: true, staleFrom: 3 }),
  { id: "a", flines: ["hydration"], frevs: { hydration: 3 } });
eq("migration is idempotent",
  migrateTask(migrateTask({ id: "a", fdep: true, frev: 3 })), { id: "a", flines: ["hydration"], frevs: { hydration: 3 } });
eq("an untracked task is left exactly as it was",
  migrateTask({ id: "b", name: "Open bank account" }), { id: "b", name: "Open bank account" });

eq("a round number is pulled out of the old free-text name",
  normCycle({ id: "a", name: "Round 12", goal: "x" }), { id: "a", goal: "x", round: 12 });
eq("anything before the number becomes a label",
  normCycle({ id: "a", name: "PGT v12" }), { id: "a", round: 12, label: "PGT v" });
eq("an unnumbered name becomes round 1 with a label",
  normCycle({ id: "a", name: "Bench trial" }), { id: "a", round: 1, label: "Bench trial" });
eq("a cycle that already has a round is untouched",
  normCycle({ id: "a", round: 13, label: "x" }), { id: "a", round: 13, label: "x" });
eq("normalising cycles happens on the way out of the document",
  normFormula({ rev: 1, cycles: [{ id: "a", name: "Round 13" }] }).lines.hydration.cycles[0].round, 13);

{
  const f = F({ hydration: 3, upbeat: 1 });
  eq("a stamp behind the line's rev is stale",
    staleLinesFor({ flines: ["hydration"], frevs: { hydration: 2 } }, f), ["hydration"]);
  eq("a current stamp is not stale",
    staleLinesFor({ flines: ["hydration"], frevs: { hydration: 3 } }, f), []);
  eq("work never completed is not stale, just unfinished",
    staleLinesFor({ flines: ["hydration"] }, f), []);
  eq("a task can be stale for one line and fine on another",
    staleLinesFor({ flines: ["hydration", "upbeat"], frevs: { hydration: 1, upbeat: 1 } }, f), ["hydration"]);
  eq("isStale agrees", isStale({ flines: ["upbeat"], frevs: { upbeat: 1 } }, f), false);
}

{
  const f = F({ hydration: 5, upbeat: 2 });
  const done = stampTaskDone({ id: "a", flines: ["hydration", "upbeat"], s: "done", frevs: { hydration: 1 } }, f);
  eq("finishing stamps every line the task depends on", done.frevs, { hydration: 5, upbeat: 2 });
  eq("finishing clears the legacy fields", [done.fdep, done.frev, done.stale], [undefined, undefined, undefined]);
  eq("unfinished work is not stamped",
    stampTaskDone({ id: "a", flines: ["hydration"], s: "todo" }, f).frevs, undefined);
  eq("dismissing a redo flag re-stamps just that line",
    reaffirm({ id: "a", flines: ["hydration", "upbeat"], frevs: { hydration: 1, upbeat: 1 } }, f, "hydration").frevs,
    { hydration: 5, upbeat: 1 });
}

const tasks = [
  { id: "pal",    name: "Process Authority letter", flines: ["hydration"], frevs: { hydration: 1 }, s: "done", start: T - 30 * DAY, end: T - 20 * DAY, deps: [] },
  { id: "labels", name: "Finalize labels",          flines: ["hydration"], frevs: { hydration: 1 }, s: "done", start: T - 25 * DAY, end: T - 10 * DAY, deps: [] },
  { id: "copy",   name: "Website ingredient copy",  flines: ["hydration"], frevs: { hydration: 2 }, s: "done", start: T - 8 * DAY,  end: T - 2 * DAY,  deps: [] },
  { id: "upl",    name: "UPBEAT bench spec",        flines: ["upbeat"], frevs: { upbeat: 1 }, s: "done", start: T - 9 * DAY,  end: T - 3 * DAY,  deps: [] },
  { id: "print",  name: "Print proof approval",     s: "todo", start: T - 5 * DAY, end: T + 2 * DAY, deps: ["labels"] },
  { id: "run",    name: "Production run",           s: "todo", start: T + 5 * DAY, end: T + 12 * DAY, deps: ["print", "pal"] },
  { id: "ads",    name: "Pre-launch ads",           s: "todo", start: T,           end: T + 30 * DAY, deps: [] },
];

const imp = formulaImpact(tasks, { line: "hydration", newRev: 2, from: T });
eq("only work stamped at an older revision is reopened", imp.redo.map((t) => t.id), ["pal", "labels"]);
eq("work already valid at the new revision is left alone", imp.redo.some((t) => t.id === "copy"), false);
eq("another line's work is never touched", imp.redo.some((t) => t.id === "upl"), false);
eq("downstream work is pushed, not reopened", imp.pushed.map((t) => t.id), ["print", "run"]);
eq("unrelated work is untouched", imp.pushed.some((t) => t.id === "ads"), false);
eq("rework days sum the redo set", imp.reworkDays, 25);

eq("the run is pushed behind the redone labels", (imp.dates.run.start - T) / DAY, 22);
eq("slip is measured against the original finish", imp.slipDays, 30);

eq("reformulating UPBEAT touches only UPBEAT",
  formulaImpact(tasks, { line: "upbeat", newRev: 2, from: T }).redo.map((t) => t.id), ["upl"]);

const after = applyReformulation(tasks, imp, { newRev: 2, reason: "kava settled out", lineName: "HYDRATION" });
const by = (id) => after.find((t) => t.id === id);
eq("a reopened task goes back to todo", by("pal").s, "todo");
eq("a reopened task keeps its old stamp — that IS the redo flag", by("pal").frevs, { hydration: 1 });
eq("a reopened task is re-dated from today", (by("pal").start - T) / DAY, 0);
eq("the redo note names the line and revision", by("pal").n.endsWith("□ REDO for HYDRATION Rev 2 — kava settled out"), true);
eq("a pushed task keeps its status", by("run").s, "todo");
eq("a pushed task only moves", (by("run").start - T) / DAY, 22);
eq("an unrelated task is byte-identical", JSON.stringify(by("ads")), JSON.stringify(tasks[6]));
eq("the other line's work is byte-identical", JSON.stringify(by("upl")), JSON.stringify(tasks[3]));
eq("the reopened work now reads stale at the new revision",
  after.filter((t) => staleLinesFor(t, F({ hydration: 2 })).length).map((t) => t.id), ["pal", "labels"]);

const stamped = after.map((t) => t.id === "pal" || t.id === "labels" ? { ...t, s: "done", frevs: { hydration: 2 } } : t);
eq("nothing is reopened twice for the same revision",
  formulaImpact(stamped, { line: "hydration", newRev: 2, from: T }).redo.length, 0);
eq("the next revision reopens it again",
  formulaImpact(stamped, { line: "hydration", newRev: 3, from: T }).redo.map((t) => t.id).sort(), ["copy", "labels", "pal"]);

eq("untracked work is never reopened",
  formulaImpact([{ id: "x", name: "Finalize labels", s: "done", deps: [] }], { line: "hydration", newRev: 9, from: T }).redo.length, 0);
eq("tracked work with no stamp is treated as finished against an older recipe",
  formulaImpact([{ id: "x", flines: ["hydration"], s: "done", deps: [] }], { line: "hydration", newRev: 2, from: T }).redo.length, 1);

eq("a dependency cycle still terminates",
  formulaImpact([
    { id: "a", flines: ["hydration"], frevs: { hydration: 1 }, s: "done", start: T, end: T + DAY, deps: ["b"] },
    { id: "b", s: "todo", start: T, end: T + DAY, deps: ["a"] },
  ], { line: "hydration", newRev: 2, from: T }).redo.map((t) => t.id), ["a"]);

{
  const loop = ["a", "b", "c", "d", "e"].map((id, i, all) => ({
    id, flines: ["hydration"], frevs: { hydration: 1 }, s: i === 0 ? "done" : "todo",
    start: T + i * DAY, end: T + (i + 1) * DAY, deps: [all[(i + 1) % all.length]],
  }));
  const im = formulaImpact(loop, { line: "hydration", newRev: 2, from: T });
  const latest = Math.max(...Object.values(im.dates).map((d) => d.end));
  eq("a dependency loop is not walked a lap per pass", latest <= T + 10 * DAY, true);
  eq("wouldCycle sees the loop", wouldCycle(loop, "a", "b"), true);
  eq("wouldCycle allows a fresh edge", wouldCycle([{ id: "x", deps: [] }, { id: "y", deps: [] }], "x", "y"), false);
  eq("wouldCycle refuses self", wouldCycle(loop, "a", "a"), true);
}

eq("the PAL is suggested", suggestsFormulaDep({ name: "Get Process Authority letter (Dexter Labs)" }), true);
eq("labels are suggested", suggestsFormulaDep({ name: "Finalize labels for production" }), true);
eq("a bank account is not", suggestsFormulaDep({ name: "Open US bank account" }), false);
eq("notes are searched too", suggestsFormulaDep({ name: "Website build", n: "□ update the product page copy" }), true);
eq("days held counts to resolution, not to now",
  daysHeld({ opened: "2026-08-01", resolved: true, resolvedAt: "2026-08-11" }, Date.UTC(2026, 11, 1)), 10);
eq("setLine replaces one line and leaves the rest",
  lineList(setLine(normFormula(null), "upbeat", { rev: 4 })).map((l) => l.rev), [1, 4, 1, 1]);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
