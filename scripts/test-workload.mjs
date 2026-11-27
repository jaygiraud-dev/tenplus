import assert from "node:assert/strict";
import { sizeHours, workDays, remainingHours, hoursIn, personLoad, learnedCapacity, capacityOf, suggestMoves, moveToNextWeek, weekStart, weekKey, DEFAULT_CAPACITY } from "../src/lib/workload.js";

const NOW = new Date(2026, 10, 4, 10).getTime();
const day = (m, d) => new Date(2026, m - 1, d).getTime();
const WS = weekStart(NOW);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`);

assert.equal(WS, day(11, 2));
assert.equal(weekKey(NOW), "2026-11-02");
assert.equal(sizeHours({}), 4);
assert.equal(sizeHours({ size: "XL" }), 40);
assert.equal(workDays(day(11, 2), day(11, 9)), 5);
assert.equal(workDays(day(11, 7), day(11, 9)), 0);
near(remainingHours({ size: "L", n: "☑ a\n□ b\n□ c\n☑ d" }), 8, "half the subtasks done → half left");

near(hoursIn({ size: "L", start: day(11, 2), end: day(11, 13) }, WS, WS + 7 * 86400000, NOW), 16 * 3 / 8, "Wed–Fri of 8 weekdays left");
near(hoursIn({ size: "M", start: day(10, 20), end: day(11, 1) }, WS, WS + 7 * 86400000, NOW), 4, "overdue lands now");
near(hoursIn({ size: "M", start: day(11, 16), end: day(11, 20) }, WS, WS + 7 * 86400000, NOW), 0, "later week");
near(hoursIn({ size: "S", start: day(11, 7), end: day(11, 8) }, WS, WS + 7 * 86400000, NOW), 1, "weekend-only task counts");
assert.equal(hoursIn({ size: "M", backlog: true, end: null }, WS, WS + 7 * 86400000, NOW), 0);
assert.equal(hoursIn({ size: "M", s: "done", end: day(11, 4) }, WS, WS + 7 * 86400000, NOW), 0);

const T = [
  { id: "a", o: "dylan", size: "XL", start: day(11, 4), end: day(11, 6), crit: true },
  { id: "b", o: "dylan", size: "L", start: day(11, 4), end: day(11, 6), pri: "low" },
  { id: "c", o: "dylan", size: "M", start: day(11, 4), end: day(11, 5) },
  { id: "d", o: "dylan", size: "L", start: day(11, 4), end: day(11, 6) },
  { id: "e", o: "both", size: "M", start: day(11, 4), end: day(11, 6) },
  { id: "f", o: "dylan", size: "L", start: day(11, 4), end: day(11, 6), campaign: "nye" },
  { id: "g", o: "dylan", size: "L", start: day(11, 4), end: day(11, 6), deps: [] },
  { id: "h", o: "hendra", size: "M", start: day(11, 4), end: day(11, 6), deps: ["g"] },
];
near(personLoad(T, "dylan", WS, NOW), 40 + 16 + 4 + 16 + 2 + 16 + 16, "Dylan's week");
near(personLoad(T, "hendra", WS, NOW), 4 + 2, "Hendra's week");

assert.deepEqual(capacityOf(T, "dylan", {}, NOW), { hours: DEFAULT_CAPACITY, how: "default" });
const hist = [
  { id: "x1", o: "dylan", s: "done", size: "L", done_at: day(10, 13) },
  { id: "x2", o: "dylan", s: "done", size: "L", done_at: day(10, 20) },
  { id: "x3", o: "dylan", s: "done", size: "M", done_at: day(10, 28) },
  { id: "x4", o: "dylan", s: "done", size: "M", done_at: day(10, 29) },
];
assert.equal(learnedCapacity(hist, "dylan", NOW), Math.round((16 + 16 + 8) / 3));
assert.equal(learnedCapacity(hist.slice(2), "dylan", NOW), null);
assert.deepEqual(capacityOf(hist, "dylan", { dylan: 25 }, NOW), { hours: 25, how: "set" });

const s = suggestMoves(T, "dylan", 20, NOW);
near(s.over, 110 - 20, "over by");
assert.deepEqual(s.moves.map((m) => m.task.id), ["b", "d", "c"]);
assert.ok(!s.moves.some((m) => ["a", "f", "g"].includes(m.task.id)));
assert.equal(suggestMoves(T, "hendra", 20, NOW).moves.length, 0);
const s2 = suggestMoves([{ id: "big", o: "dylan", size: "XL", crit: true, start: day(11, 4), end: day(11, 6) }, { id: "lo", o: "dylan", size: "L", pri: "low", start: day(11, 4), end: day(11, 6) }, { id: "n", o: "dylan", size: "L", start: day(11, 4), end: day(11, 6) }], "dylan", 58, NOW);
assert.deepEqual(s2.moves.map((m) => m.task.id), ["lo"]);
assert.equal(s2.covered, true);
assert.ok(!suggestMoves([...T, { id: "rp", o: "dylan", size: "XL", pri: "low", rep: "weekly", start: day(11, 4), end: day(11, 6) }], "dylan", 20, NOW).moves.some((m) => m.task.id === "rp"));
const kept = T.map((t) => (t.id === "b" ? { ...t, keep_wk: weekKey(NOW) } : t));
assert.ok(!suggestMoves(kept, "dylan", 20, NOW).moves.some((m) => m.task.id === "b"));

const mv = moveToNextWeek({ start: day(11, 4), end: day(11, 6), n: "□ a 📅 2026-11-05\n□ b 📅 2026-11-20\n☑ c 📅 2026-11-04" }, NOW);
assert.equal(mv.start, day(11, 9));
assert.equal(mv.end, day(11, 13));
assert.equal(mv.n, "□ a 📅 2026-11-12\n□ b 📅 2026-11-20\n☑ c 📅 2026-11-04");
const long = moveToNextWeek({ start: day(11, 1), end: day(11, 25) }, NOW);
assert.deepEqual([long.start, long.end], [day(11, 9), day(11, 25)]);
near(hoursIn({ size: "L", ...mv }, WS, WS + 7 * 86400000, NOW), 0, "moved task leaves this week");

console.log("workload: all checks passed");

{
  const { workNow } = await import("../src/lib/workload.js");
  const sun = new Date(2026, 10, 8, 10).getTime(), sat = new Date(2026, 10, 7, 10).getTime();
  assert.equal(workNow(sun), day(11, 9), "Sunday → Monday");
  assert.equal(workNow(sat), day(11, 9), "Saturday → Monday");
  assert.equal(workNow(NOW), NOW, "a weekday stays");
  const mon = workNow(sun), ws = weekStart(mon), we = ws + 7 * 86400000;
  const p = { o: "dylan", size: "M", start: day(11, 1), end: day(12, 18), n: "□ late 📅 2026-11-06\n□ soon 📅 2026-11-11\n□ later 📅 2026-12-01\n☑ done" };
  near(hoursIn(p, ws, we, mon), 2, "late + this week's task land in the week; a December one doesn't");
  const old = { o: "dylan", size: "M", start: day(11, 2), end: day(11, 6) };
  near(personLoad([old], "dylan", ws, mon), 4, "a project past its end counts in the week ahead (was 0 on a Sunday)");
}
console.log("workload: weekend + late tasks ok");
