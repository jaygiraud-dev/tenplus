import assert from "node:assert/strict";
import { PILLARS, DEFAULT_WEEK, readWeek, weekFit, guessPillar, pillarOf, pillarPatch, weekStartOf, openingWeek, openingWeekView, addDays, vancouverDay, dayKeyOf, weekText, weekLines } from "../src/lib/weekPlan.js";

assert.deepEqual(PILLARS.map((p) => p.label), ["Building TenPlus", "Dry truths", "The drink", "My week", "Extra"]);
assert.deepEqual(DEFAULT_WEEK.map((s) => s.day + ":" + s.pillar), ["mon:building", "tue:dry_truths", "wed:building", "thu:the_drink", "sat:my_week"]);
assert.ok(!DEFAULT_WEEK.some((s) => s.day === "fri"));

assert.deepEqual(readWeek(null).map((s) => s.day), ["mon", "tue", "wed", "thu", "sat"]);
assert.deepEqual(readWeek({ targets: { week: "x" } }).length, 5);
assert.deepEqual(readWeek({ targets: { week: [] } }).length, 5);
assert.deepEqual(readWeek({ targets: { week: [{ day: "fri", pillar: "my_week" }, { day: "mon", pillar: "nope" }] } }).length, 5);
assert.deepEqual(readWeek({ targets: { week: [{ day: "extra", pillar: "extra" }] } }).length, 5);
assert.deepEqual(readWeek({ targets: { week: [{ day: "tue", pillar: "my_week", accounts: ["@a"] }] } }), [{ day: "tue", pillar: "my_week", accounts: ["@a"] }]);
assert.deepEqual(readWeek({ targets: { week: [{ day: "tue", pillar: "my_week" }] } })[0].accounts, []);
readWeek(null)[0].accounts.push("x"); assert.equal(DEFAULT_WEEK[0].accounts.length, 2);

assert.equal(weekStartOf("2026-11-14"), "2026-11-09");
assert.equal(weekStartOf("2026-11-09"), "2026-11-09");
assert.equal(openingWeek("2026-11-13"), "2026-11-09");
assert.equal(openingWeek("2026-11-14"), "2026-11-16");
assert.equal(openingWeek("2026-11-15"), "2026-11-16");
assert.equal(openingWeekView("2026-11-30"), "week");
assert.equal(openingWeekView("2026-11-27"), "week");
assert.equal(openingWeekView("2026-11-28"), "next");
assert.equal(openingWeekView("2026-11-29"), "next");
assert.equal(weekStartOf("2026-11-15"), "2026-11-09");
assert.equal(addDays("2026-11-30", 1), "2026-12-01");
assert.equal(dayKeyOf("2026-11-11"), "wed");
assert.equal(vancouverDay(new Date("2026-11-15T03:00:00Z")), "2026-11-14");

assert.equal(pillarOf({ plan: { pillar: "building" } }), "building");
assert.equal(pillarOf({ plan: { pillar: "junk" } }), "");
assert.equal(pillarOf({}), "");
assert.deepEqual(pillarPatch({ cover_shot: { done: true } }, "my_week"), { cover_shot: { done: true }, pillar: "my_week" });
assert.deepEqual(pillarPatch({ pillar: "extra", a: 1 }, ""), { a: 1 });
assert.deepEqual(pillarPatch(null, "extra"), { pillar: "extra" });
assert.deepEqual(pillarPatch({ a: 1 }, "junk"), { a: 1 });

const g = (title, extra = {}) => guessPillar({ title, ...extra });
assert.equal(g("Saturday photo carousel"), "my_week");
assert.equal(g("Dry truths: one-liner about invoices"), "dry_truths");
assert.equal(g("23 days until launch"), "building");
assert.equal(g("Episode 4: the label"), "building");
assert.equal(g("Day 12 of building"), "building");
assert.equal(g("What a can costs to make"), "the_drink");
assert.equal(g("Pour shot, pear flavour"), "the_drink");
assert.equal(g("Hello world"), "");
assert.equal(g("Untitled", { format: "carousel" }), "my_week");
assert.equal(guessPillar(null), "");

const WS = "2026-11-09";
const card = (id, pillar, day, extra = {}) => ({ id, title: id, plan: pillar ? { pillar } : {}, _day: day, ...extra });
const dayOf = (c) => c._day;
const week = readWeek(null);
const cards = [
  card("ep1", "building", "2026-11-09"),
  card("dt1", "dry_truths", "2026-11-10"),
  card("ep2", "building", "2026-11-11"),
  card("bad", "the_drink", "2026-11-12"),
  card("wrongday", "my_week", "2026-11-13"),
  card("bonus", "extra", "2026-11-13"),
  card("nopillar", "", "2026-11-14"),
  card("nextweek", "building", "2026-11-16"),
  card("nodate", "building", null),
  card("gone", "building", "2026-11-09", { archived: true }),
];
const fit = weekFit(cards, WS, week, dayOf);
assert.deepEqual(fit.slots.map((s) => [s.day, s.date, s.status, s.cards.map((c) => c.id).join()]), [
  ["mon", "2026-11-09", "filled", "ep1"], ["tue", "2026-11-10", "filled", "dt1"], ["wed", "2026-11-11", "filled", "ep2"],
  ["thu", "2026-11-12", "filled", "bad"], ["sat", "2026-11-14", "empty", ""]]);
assert.deepEqual(fit.offPlan.map((c) => c.id), ["wrongday"]);
assert.deepEqual(fit.extras.map((c) => c.id), ["bonus"]);
assert.deepEqual(fit.none.map((c) => c.id), ["nopillar"]);
assert.deepEqual([fit.filled, fit.total], [4, 5]);
assert.deepEqual(fit.loose.map((l) => [l.card.id, l.date, l.kind]), [
  ["wrongday", "2026-11-13", "off"], ["bonus", "2026-11-13", "extra"], ["nopillar", "2026-11-14", "none"]]);
const noTue = week.filter((s) => s.day !== "tue");
const moved = weekFit([card("ep", "building", "2026-11-10")], WS, noTue, dayOf);
assert.deepEqual(moved.loose.map((l) => [l.card.id, l.date, l.kind]), [["ep", "2026-11-10", "off"]]);
const two = weekFit([card("a", "building", "2026-11-09"), card("b", "building", "2026-11-09")], WS, week, dayOf);
assert.equal(two.slots[0].cards.length, 2); assert.equal(two.filled, 1);
assert.equal(weekFit(cards, WS, week).filled, 0);
assert.equal(weekFit(null, WS, null).total, 0);

assert.deepEqual(weekLines(week).map((l) => l.split(":")[0]), ["- Mon", "- Tue", "- Wed", "- Thu", "- Fri", "- Sat"]);
assert.ok(weekLines(week)[4].endsWith("off"));
assert.ok(weekText(week).includes("- Thu: The drink (@brand + TikTok)"));
console.log("test:week-plan ok");
