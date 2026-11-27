import assert from "node:assert/strict";
import { priorityOf, priorityPatch, dueOf, groupOfDue, blockGraph, buildAgenda, completeTask, nextOccurrence, dueText, startOfDay, DAY, setTaskDate, inListFor, subsFor, nextSubtask, blockPatch, unblockPatch, blockedLine, isMarkedBlocked } from "../src/lib/taskAgenda.js";

const NOW = new Date(2026, 10, 4, 10).getTime();
const day = (m, d) => new Date(2026, m - 1, d).getTime();

assert.equal(priorityOf({ crit: true }), "high");
assert.equal(priorityOf({ pri: "low", crit: false }), "low");
assert.equal(priorityOf({}), "normal");
assert.deepEqual(priorityPatch("high"), { crit: true, pri: "high" });
assert.deepEqual(priorityPatch("normal"), { crit: false, pri: null });

assert.equal(dueOf({ end: day(11, 20), n: "□ a 📅 2026-11-05\n□ b 📅 2026-11-10" }), day(11, 5));
assert.equal(dueOf({ end: day(11, 20), n: "☑ a 📅 2026-11-05\n□ b" }), day(11, 20));
assert.equal(dueOf({ backlog: true, end: null }), null);

assert.equal(groupOfDue(day(11, 3), NOW), "overdue");
assert.equal(groupOfDue(day(11, 4), NOW), "today");
assert.equal(groupOfDue(day(11, 5), NOW), "tomorrow");
assert.equal(groupOfDue(day(11, 8), NOW), "week");
assert.equal(groupOfDue(day(11, 9), NOW), "nextweek");
assert.equal(groupOfDue(day(11, 15), NOW), "nextweek");
assert.equal(groupOfDue(day(11, 16), NOW), "month");
assert.equal(groupOfDue(day(12, 30), NOW), "later");
assert.equal(groupOfDue(null, NOW), "nodate");
assert.equal(dueText(day(11, 2), NOW), "2d overdue");
assert.equal(dueText(day(11, 4), NOW), "Due today");

const T = [
  { id: "a", name: "Insurance", end: day(11, 20), start: day(11, 1), deps: [] },
  { id: "b", name: "Pop-up", end: day(11, 28), start: day(11, 10), deps: ["a"] },
  { id: "c", name: "Starter cases", end: day(12, 1), start: day(11, 24), deps: ["b"] },
  { id: "d", name: "Old", s: "done", end: day(11, 1), deps: [] },
  { id: "e", name: "After old", end: day(11, 5), deps: ["d"] },
];
const g = blockGraph(T);
assert.equal(g.unblocks.get("a"), 2);
assert.deepEqual(g.blockedBy.get("b").map((t) => t.id), ["a"]);
assert.equal(g.blockedBy.has("e"), false);

const tasks = [
  ...T,
  { id: "hi", name: "Checkout bug", crit: true, end: day(11, 4), start: day(11, 4) },
  { id: "no", name: "Copy", end: day(11, 4), start: day(11, 4) },
  { id: "lo", name: "Tidy drive", pri: "low", end: day(11, 4), start: day(11, 4) },
  { id: "loR", name: "Weekly IG check", pri: "low", rep: "weekly", end: day(11, 6), start: day(11, 6) },
  { id: "loO", name: "Low but late", pri: "low", end: day(11, 1), start: day(11, 1) },
  { id: "ip", name: "Long build", start: day(11, 1), end: day(11, 25) },
  { id: "bk", name: "Someday", backlog: true, start: null, end: null },
  { id: "dn", name: "Done this week", s: "done", done_at: day(11, 3) + 5 },
];
const A = buildAgenda(tasks, NOW);
const keys = (k) => (A.groups.find((x) => x.key === k)?.tasks || []).map((t) => t.id);
assert.deepEqual(keys("today"), ["hi", "no"]);
assert.deepEqual(keys("low"), ["lo"]);
assert.ok(keys("week").includes("loR"));
assert.ok(keys("overdue").includes("loO"));
assert.ok(A.inProgress.some((t) => t.id === "ip"));
assert.ok(A.inProgress.some((t) => t.id === "a"));
assert.deepEqual(keys("nodate"), ["bk"]);
assert.deepEqual(A.unblock.map((t) => t.id), ["a", "b"]);
assert.ok(A.waiting.some((t) => t.id === "b") && A.waiting.some((t) => t.id === "c"));
assert.equal(A.counts.today, 2);
assert.equal(A.counts.doneWeek, 1);

const rep = { id: "r", name: "Creator check-ins", rep: "weekly", start: day(11, 2), end: day(11, 3), s: "todo", n: "Header\n☑ DM five 📅 2026-11-03\n□ Log it" };
const after = completeTask([rep], "r", "done", { now: NOW, newId: "r2" });
assert.equal(after.length, 2);
assert.equal(after[0].s, "done");
assert.equal(after[0].done_at, NOW);
assert.equal(after[0].rep_next, "r2");
const nx = after[1];
assert.equal(nx.id, "r2");
assert.equal(nx.s, "todo");
assert.equal(startOfDay(nx.end), day(11, 10));
assert.equal(nx.n, "Header\n□ DM five 📅 2026-11-10\n□ Log it");
assert.equal(nx.rep_of, "r");
assert.equal(nx.done_at, undefined);
const undone = completeTask(after, "r", "todo", { now: NOW });
assert.equal(undone[0].done_at, undefined);
assert.equal(completeTask(undone, "r", "done", { now: NOW, newId: "r3" }).length, 2);
const m = nextOccurrence({ id: "m", rep: "monthly", start: day(8, 31), end: day(8, 31), n: "" }, NOW, "m2");
assert.equal(startOfDay(m.end), day(11, 30));
assert.equal(completeTask([{ id: "x", s: "todo" }], "x", "done", { now: NOW, newId: "y" }).length, 1);
assert.equal(nextOccurrence({ id: "z" }, NOW, "z2"), null);
void DAY;

console.log("task-agenda: all checks passed");

import("../src/lib/taskAgenda.js").then(({ addDefaults, settleDates }) => {
  const a = (g) => { const x = addDefaults(g, NOW); return [x.start && startOfDay(x.start), x.end && startOfDay(x.end), x.backlog, x.pri]; };
  assert.deepEqual(a("today"), [day(11, 4), day(11, 4), false, "normal"]);
  assert.deepEqual(a("tomorrow"), [day(11, 4), day(11, 5), false, "normal"]);
  assert.deepEqual(a("week"), [day(11, 4), day(11, 6), false, "normal"]);
  assert.deepEqual(a("nextweek"), [day(11, 4), day(11, 13), false, "normal"]);
  assert.deepEqual(a("nodate"), [null, null, true, "normal"]);
  assert.deepEqual(a("low"), [day(11, 4), day(11, 11), false, "low"]);
  for (const g of ["overdue", "today", "tomorrow", "week", "nextweek", "month", "later", "low"]) {
    const x = addDefaults(g, NOW);
    assert.equal(groupOfDueOf(x), g === "overdue" ? "today" : g === "low" ? "nextweek" : g, g);
  }
  function groupOfDueOf(x) { return groupOfDue(startOfDay(x.end), NOW); }
  const SAT = new Date(2026, 10, 7, 10).getTime();
  assert.equal(startOfDay(addDefaults("week", SAT).end), day(11, 8));
  assert.deepEqual(settleDates(NaN, NaN, NOW), { start: null, end: null, backlog: true });
  assert.deepEqual(settleDates(NaN, day(11, 20), NOW), { start: day(11, 4), end: day(11, 20), backlog: false });
  assert.deepEqual(settleDates(day(11, 10), NaN, NOW), { start: day(11, 10), end: day(11, 17), backlog: false });
  assert.deepEqual(settleDates(day(11, 25), day(11, 20), NOW), { start: day(11, 20), end: day(11, 20), backlog: false });
  console.log("task-agenda: adding checks passed");
});

import("../src/lib/taskAgenda.js").then(({ shiftTask, rescheduleTo, deferTask, dueOf, startOfDay }) => {
  const NOW2 = new Date(2026, 10, 4, 10).getTime();
  const d = (m, dd) => new Date(2026, m - 1, dd).getTime();
  const t = { id: "s", start: d(11, 2), end: d(11, 20), n: "Head\n□ Offer 📅 2026-11-05 @dylan\n☑ Done one 📅 2026-11-03\n□ Copy 📅 2026-11-10\n□ Undated" };
  const dfr = deferTask(t, 2, NOW2);
  assert.equal(dfr.start, d(11, 16)); assert.equal(dfr.end, d(12, 4));
  assert.equal(dfr.n, "Head\n□ Offer 📅 2026-11-19 @dylan\n☑ Done one 📅 2026-11-03\n□ Copy 📅 2026-11-24\n□ Undated");
  assert.equal(dfr.backlog, false);
  const rs = rescheduleTo(t, d(11, 9), NOW2);
  assert.equal(dueOf({ ...t, ...rs }), d(11, 9));
  assert.equal(rs.end, d(11, 24));
  assert.equal(rescheduleTo({ start: d(11, 1), end: d(11, 6) }, d(11, 13), NOW2).end, d(11, 13));
  assert.deepEqual(deferTask({ backlog: true, start: null, end: null }, 1, NOW2), { start: startOfDay(NOW2), end: d(11, 11), backlog: false });
  assert.deepEqual(rescheduleTo({ backlog: true, end: null }, d(11, 30), NOW2), { start: startOfDay(NOW2), end: d(11, 30), backlog: false });
  assert.deepEqual(shiftTask(t, 0, NOW2), {});
  assert.equal(deferTask({ start: d(10, 26), end: d(10, 30) }, 1, NOW2).end, d(11, 6));
  console.log("task-agenda: move checks passed");
});

{
  const t = { start: day(11, 2), end: day(11, 10), n: "□ a 📅 2026-11-06" };
  assert.deepEqual(setTaskDate(t, "end", day(11, 20), NOW), { end: day(11, 20) }, "due moves out alone; tasks inside stay put");
  assert.deepEqual(setTaskDate(t, "start", day(11, 4), NOW), { start: day(11, 4), n: "□ a 📅 2026-11-07" }, "a later start with the same due spreads the tasks over the shorter span");
  assert.deepEqual(setTaskDate(t, "start", day(11, 15), NOW), { start: day(11, 15), end: day(11, 15), n: "□ a 📅 2026-11-15" }, "a start past the due pulls the due");
  assert.deepEqual(setTaskDate(t, "end", day(10, 30), NOW), { start: day(10, 30), end: day(10, 30), n: "□ a 📅 2026-10-30" }, "a due before the start pulls the start");
  assert.deepEqual(setTaskDate(t, "end", new Date(2026, 10, 20, 15).getTime(), NOW), { end: day(11, 20) }, "stored as the day");
  assert.deepEqual(setTaskDate({ backlog: true, start: null, end: null }, "end", day(11, 12), NOW), { start: day(11, 4), end: day(11, 12), backlog: false }, "a backlog project gets dates, starting today");
  assert.deepEqual(setTaskDate(t, "end", day(11, 10), NOW), {}, "same day → nothing to save");
}
console.log("ok — start / due on the row");


{
  const n = "□ Dylan's copy 📅 2026-11-05 @dylan\n□ Hendra's call 📅 2026-11-12 @hendra\n□ Anyone 📅 2026-11-20\n☑ Done thing @dylan";
  const mine = { id: "a", o: "hendra", start: day(11, 1), end: day(11, 30), n };
  const ambers = { id: "b", o: "dylan", start: day(11, 1), end: day(11, 30), n: "□ hers @dylan" };
  const ambersWithMine = { id: "c", o: "dylan", start: day(11, 1), end: day(11, 30), n: "□ hers @dylan\n□ mine @hendra" };
  const bothHers = { id: "d", o: "both", start: day(11, 1), end: day(11, 30), n: "□ hers @dylan" };
  const bothOpen = { id: "e", o: "both", start: day(11, 1), end: day(11, 30), n: "□ anyone" };
  const bothEmpty = { id: "f", o: "both", start: day(11, 1), end: day(11, 30) };
  const nobody = { id: "g", start: day(11, 1), end: day(11, 30) };
  assert.deepEqual([mine, ambers, ambersWithMine, bothHers, bothOpen, bothEmpty, nobody].filter((t) => inListFor(t, "hendra")).map((t) => t.id), ["a", "c", "e", "f", "g"], "Hendra's List: his, Dylan's only for a task @hendra, shared only with work for him, unowned");
  assert.deepEqual([mine, ambers, bothHers].filter((t) => inListFor(t, "all")).map((t) => t.id), ["a", "b", "d"], "Everyone sees everything");
  assert.deepEqual(subsFor(mine, "hendra").map((s) => s.text), ["Hendra's call", "Anyone"], "Dylan's tasks (open or ticked) never show in Hendra's row");
  assert.deepEqual(subsFor(mine, "hendra").map((s) => s.idx), [1, 2], "ticks keep the real line");
  assert.equal(subsFor(mine, "all").length, 4);
  assert.equal(dueOf(mine, "hendra"), day(11, 12), "filed by Hendra's next task, not Dylan's overdue one");
  assert.equal(dueOf(mine), day(11, 5));
  assert.equal(nextSubtask(mine, "hendra").text, "Hendra's call");
  const A = buildAgenda([mine, ambers], NOW, "hendra");
  assert.deepEqual(A.groups.flatMap((g) => g.tasks).concat(A.inProgress).map((t) => t.id), ["a"], "buildAgenda leaves Dylan's project out");
}
console.log("ok — only your own work on your List");

import("../src/lib/taskAgenda.js").then(({ fileDayOf, lateTasks, buildAgenda }) => {
  const now = new Date(2026, 10, 8, 10).getTime();
  const d = (m, dd) => new Date(2026, m - 1, dd).getTime();
  const p = { id: "p", o: "dylan", name: "Creators", start: d(11, 1), end: d(12, 19), n: "□ list 📅 2026-11-06\n□ kits 📅 2026-11-20" };
  assert.equal(fileDayOf(p, "dylan", now), d(11, 20), "filed by the next task still on time");
  assert.deepEqual(lateTasks(p, "dylan", now).map((s) => s.text), ["list"]);
  const onlyLate = { id: "q", o: "dylan", name: "Blog", start: d(11, 1), end: d(11, 11), n: "□ post 📅 2026-11-06" };
  assert.equal(fileDayOf(onlyLate, "dylan", now), d(11, 11), "no task ahead → its own due date");
  const pastEnd = { id: "r", o: "dylan", name: "Cleanup", start: d(11, 1), end: d(11, 7) };
  const A = buildAgenda([p, onlyLate, pastEnd], now, "dylan");
  assert.deepEqual(A.groups.find((g) => g.key === "overdue").tasks.map((t) => t.id).sort(), ["p", "q", "r"], "a project with a late task is in Overdue");
  assert.equal(A.groups[0].key, "overdue", "Overdue comes before Today");
  assert.equal(A.counts.overdue, 3);
  console.log("ok — projects with a late task show first, filed by their next on-time date");
});

import("../src/lib/taskAgenda.js").then(({ setSubtaskDate, startOfDay }) => {
  const end = new Date(2026, 10, 20).getTime();
  const t = { id: "p", n: "□ Design tape @dylan\n□ Price tape 📅 2026-11-14 @hendra", end, start: end - 864e5 * 5 };
  const a = setSubtaskDate(t, 0, new Date(2026, 10, 18, 15).getTime());
  assert.equal(a.n, "□ Design tape 📅 2026-11-18 @dylan\n□ Price tape 📅 2026-11-14 @hendra");
  assert.equal(a.end, undefined, "inside the project: its dates stay");
  const b = setSubtaskDate(t, 1, new Date(2026, 10, 25).getTime());
  assert.match(b.n, /Price tape 📅 2026-11-25 @hendra/); assert.equal(b.end, startOfDay(new Date(2026, 10, 25).getTime()), "later than the project: its due date moves out");
  assert.equal(setSubtaskDate(t, 1, null).n, "□ Design tape @dylan\n□ Price tape @hendra", "cleared");
  assert.equal(setSubtaskDate({ ...t, backlog: true }, 1, new Date(2027, 0, 1).getTime()).end, undefined, "a backlog project stays backlog");
  console.log("ok — a task's date is set from the List");
});

import("../src/lib/taskAgenda.js").then(({ fitSubtasks, withFittedSubtasks, setTaskDate, deferTask, shiftTask, startOfDay }) => {
  const D = (y, m, d) => new Date(y, m - 1, d).getTime();
  const t = { id: "p", start: D(2026, 11, 10), end: D(2026, 11, 20),
    n: "□ Design 📅 2026-11-12 @dylan\n☑ Brief 📅 2026-11-10 @dylan\n□ Price @hendra\n□ Order 📅 2026-11-18 @hendra" };
  const moved = withFittedSubtasks(t, { start: D(2026, 11, 17), end: D(2026, 11, 27) });
  assert.match(moved.n, /Design 📅 2026-11-19/); assert.match(moved.n, /Order 📅 2026-11-25/);
  assert.match(moved.n, /☑ Brief 📅 2026-11-10/, "ticked tasks stay"); assert.match(moved.n, /□ Price @hendra/, "undated stay undated");
  const short = fitSubtasks(t, D(2026, 11, 10), D(2026, 11, 15));
  assert.match(short, /Design 📅 2026-11-11/); assert.match(short, /Order 📅 2026-11-14/);
  const due = setTaskDate(t, "end", D(2026, 11, 16));
  assert.match(due.n, /Order 📅 2026-11-1[56]/); assert.ok(!/2026-11-1[789]|2026-11-2/.test(due.n.split("\n")[3]));
  const d = deferTask(t, 1, D(2026, 11, 12));
  assert.match(d.n, /Design 📅 2026-11-19/); assert.match(d.n, /Order 📅 2026-11-25/);
  const b = shiftTask({ ...t, backlog: true, start: null, end: null }, 7, D(2026, 11, 1));
  assert.ok(b.n.split("\n").filter((l) => l.startsWith("□") && l.includes("📅")).every((l) => { const m = l.match(/(\d{4})-(\d{2})-(\d{2})/); const x = D(+m[1], +m[2], +m[3]); return x >= startOfDay(b.start) && x <= b.end; }));
  assert.equal(withFittedSubtasks(t, { start: D(2026, 12, 1), n: "□ x" }).n, "□ x");
  console.log("ok — a project's tasks follow its dates");
});

import("../src/lib/taskAgenda.js").then(({ fitDue }) => {
  const d = (s) => { const [y, m, dd] = s.split("-").map(Number); return new Date(y, m - 1, dd).getTime(); };
  assert.equal(fitDue("2026-11-03", d("2026-11-02"), d("2026-11-06"), d("2026-11-16"), d("2026-11-20")), "2026-11-17");
  assert.equal(fitDue("2026-11-07", d("2026-11-16"), d("2026-11-20"), d("2026-11-16"), d("2026-11-22")), "2026-11-16");
  assert.equal(fitDue("", d("2026-11-02"), d("2026-11-06"), d("2026-11-16"), d("2026-11-20")), "");
  console.log("ok — the Edit window's task dates follow the project");
});

import("../src/lib/taskAgenda.js").then(({ deferTask, setTaskDate }) => {
  const d = (s) => { const [y, m, dd] = s.split("-").map(Number); return new Date(y, m - 1, dd).getTime(); };
  const t = { id: "x", start: d("2026-11-16"), end: d("2026-11-20"), n: "□ Soft 📅 2026-11-18\n□ Fine ❗ 📅 2026-11-19" };
  const p = deferTask(t, 1, d("2026-11-13"));
  assert.match(p.n, /Soft 📅 2026-11-25/);
  assert.match(p.n, /Fine ❗ 📅 2026-11-19/);
  const q = setTaskDate(t, "end", d("2026-11-17"), d("2026-11-13"));
  assert.match(q.n, /Fine ❗ 📅 2026-11-19/);
  assert.equal(q.end, d("2026-11-19"));
  console.log("ok — hard deadlines don't move with the project");
});

{
  const { searchTasks } = await import("../src/lib/taskAgenda.js");
  const S = [
    { id: "s1", name: "Florida sales tax", end: day(11, 20), n: "Register before launch\n□ File the DR-1 form 📅 2026-11-10 @hendra" },
    { id: "s2", name: "Creator kits", end: day(11, 12), n: "□ Ship kits to Florida creators @dylan" },
    { id: "s3", name: "Dörfler samples", end: day(11, 30), n: "Ask about the tax certificate" },
    { id: "s4", name: "Old florida trip", s: "done", end: day(10, 1) },
  ];
  const ids = (q) => searchTasks(S, q, { now: NOW }).map((h) => h.t.id);
  assert.deepEqual(ids(""), []);
  assert.deepEqual(ids("   "), []);
  assert.deepEqual(ids("florida"), ["s1", "s2", "s4"], "name hits first, then a task's words, done last");
  assert.deepEqual(ids("FLORIDA tax"), ["s1"], "every word must match, any case");
  assert.deepEqual(ids("dorfler"), ["s3"], "accents ignored");
  assert.deepEqual(ids("certificate"), ["s3"], "the description counts");
  const kit = searchTasks(S, "ship kits", { now: NOW })[0];
  assert.equal(kit.hit, "task"); assert.equal(kit.line, "Ship kits to Florida creators");
  const dr = searchTasks(S, "dr-1", { now: NOW })[0];
  assert.equal(dr.t.id, "s1"); assert.equal(dr.hit, "task");
  assert.equal(searchTasks(S, "certificate", { now: NOW })[0].hit, "notes");
  assert.equal(searchTasks(S, "nothing like this", { now: NOW }).length, 0);
}
console.log("ok — search");

{
  const { byWorkstream, buildAgenda } = await import("../src/lib/taskAgenda.js");
  const W = [{ key: "product", label: "Product & Supply" }, { key: "brand", label: "Brand & Content" }, { key: "tech", label: "Tech & Store" }];
  const C3 = [
    { id: "p2", name: "Cans", ws: "product", start: day(11, 1), end: day(11, 20) },
    { id: "p1", name: "Kava PO", ws: "product", start: day(11, 1), end: day(11, 5) },
    { id: "b1", name: "Reel", ws: "brand", start: day(11, 4), end: day(11, 4) },
    { id: "x1", name: "Mystery", ws: "nope", backlog: true, start: null, end: null },
    { id: "d1", name: "Shipped", ws: "tech", s: "done", end: day(11, 1) },
  ];
  const A = buildAgenda(C3, NOW);
  const cats = byWorkstream(A, W, { now: NOW });
  assert.deepEqual(cats.map((c) => [c.key, c.tasks.map((t) => t.id)]), [["product", ["p1", "p2"]], ["brand", ["b1"]], ["other", ["x1"]]],
    "workstream order, earliest first, unknown → Other, done and empty left out");
  const todayOnly = byWorkstream(A, W, { now: NOW, keep: (k) => k === "today" });
  assert.deepEqual(todayOnly.map((c) => c.tasks.map((t) => t.id)), [["b1"]], "a tile narrows it");
  console.log("ok — by workstream");
}

{
  const shop = { id: "shop", name: "TikTok Shop", s: "in_progress", deps: [] };
  const sw = { id: "sw", name: "Switch day: pre-orders → normal orders", s: "todo", deps: [] };
  const p1 = blockPatch(shop, "Waiting on TikTok to reply", [shop, sw]);
  assert.deepEqual(p1, { s: "blocked", bn: "Waiting on TikTok to reply", s_unblock: "in_progress" });
  const p2 = blockPatch({ ...shop, s: "todo" }, "  switch day: PRE-ORDERS → normal orders ", [shop, sw]);
  assert.deepEqual(p2.deps, ["sw"], "a note naming a project links it");
  assert.equal(blockPatch({ ...shop, deps: ["sw"] }, sw.name, [shop, sw]).deps, undefined, "never linked twice");
  assert.equal(blockPatch(shop, "", []).bn, null);
  const b = { ...shop, ...p1 };
  assert.ok(isMarkedBlocked(b));
  assert.equal(blockedLine(b), "Blocked: Waiting on TikTok to reply");
  assert.equal(blockedLine({ s: "blocked" }), "Blocked");
  assert.equal(blockedLine(shop), null);
  assert.deepEqual(unblockPatch(b), { s: "in_progress", bn: null, s_unblock: null });
  assert.deepEqual(unblockPatch({ s: "blocked" }), { s: "todo", bn: null, s_unblock: null });
  assert.equal(blockPatch(b, "new note", []).s_unblock, "in_progress");
}
console.log("blocked: ok");
