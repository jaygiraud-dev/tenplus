import assert from "node:assert/strict";
import { planProgress, isPlanTask, progressOf, isOverdue, PHASES } from "../src/lib/planProgress.js";

const NOW = new Date(2026, 10, 4, 10).getTime();
const d = (y, m, dd) => new Date(y, m - 1, dd).getTime();

assert.equal(isPlanTask({ plan: "programs" }), true);
assert.equal(isPlanTask({ ml_key: "amazon" }), true);
assert.equal(isPlanTask({ src: "marketing-launch" }), true);
assert.equal(isPlanTask({ campaign_parent: "nye" }), true);
assert.equal(isPlanTask({ id: "x", name: "Reconcile July" }), false);

assert.equal(progressOf({ s: "done" }), 1);
assert.equal(progressOf({ n: "☑ a\n□ b\n□ c\n☑ d" }), 0.5);
assert.equal(isOverdue({ end: d(2026, 11, 2) }, NOW), true);
assert.equal(isOverdue({ end: d(2026, 11, 20), n: "□ a 📅 2026-11-03" }, NOW), true);
assert.equal(isOverdue({ end: d(2026, 11, 2), s: "done" }, NOW), false);

const T = [
  { id: "a", plan: "90d-prelaunch", name: "Signup", start: d(2026, 10, 26), end: d(2026, 11, 2), s: "todo" },
  { id: "b", plan: "programs", name: "Sell sheet", start: d(2026, 11, 5), end: d(2026, 11, 14), s: "done" },
  { id: "c", ml_key: "amazon", name: "Amazon", start: d(2026, 11, 4), end: d(2026, 11, 14), n: "☑ x\n□ y" },
  { id: "e", plan: "90d-december", name: "Kits", start: d(2026, 12, 1), end: d(2026, 12, 31) },
  { id: "f", plan: "open-decisions", name: "Someday", backlog: true, start: null, end: null },
  { id: "g", plan: "programs", name: "Old", s: "done", end: d(2026, 11, 1), n: 'Merged into "Signup"' },
  { id: "h", name: "Not the plan", end: d(2026, 11, 1) },
  { id: "bf", campaign_parent: "black_friday", name: "Black Friday campaign", start: d(2026, 10, 23), end: d(2026, 12, 1), n: "Concept\n☑ Concept and copy 📅 2026-11-06 @dylan\n□ Email 📅 2026-11-25 @dylan\n□ Organic 📅 2026-12-01 @dylan" },
  { id: "nye", campaign_parent: "nye", name: "NYE campaign", start: d(2026, 11, 21), end: d(2026, 12, 31), n: "□ Concept and copy 📅 2026-12-05 @dylan" },
  { id: "late", campaign_parent: "holidays", name: "Holidays campaign", start: d(2026, 11, 3), end: d(2026, 12, 24), n: "□ Concept and copy 📅 2026-11-03 @dylan\n□ Visuals 📅 2026-11-22" },
];
const P = planProgress(T, NOW);
assert.equal(P.tasks.length, 8, "plan tasks, folded and non-plan left out");
const pre = P.phases.find((p) => p.key === "prelaunch");
assert.deepEqual([pre.total, pre.done, pre.overdue, pre.status, pre.current], [3, 1, 1, "behind", true]);
assert.ok(Math.abs(pre.progress - 0.5) < 1e-9, "done 1 + half 0.5 + 0 over 3");
assert.ok(pre.elapsed > 0.3 && pre.elapsed < 0.4, "Oct 22 → Nov 29, Nov 4 is about a third in");
const dec = P.phases.find((p) => p.key === "december");
assert.deepEqual([dec.total, dec.status], [1, "not_started"]);
assert.equal(P.phases.find((p) => p.key === "january").total, 0);
assert.equal(P.unscheduled, 1);
assert.deepEqual(P.campaigns.map((c) => c.campaign), ["black_friday", "holidays", "nye"]);
const bf = P.campaigns[0];
assert.deepEqual([bf.done, bf.total, bf.next.text, bf.status], [1, 3, "Email", "on_track"]);
assert.equal(P.campaigns[1].status, "behind");
assert.equal(P.campaigns[2].status, "not_started");
assert.deepEqual(P.overdue.map((o) => o.id), ["a", "late"]);
assert.equal(P.overdue[0].days, 2);
assert.deepEqual([P.overall.overdue, P.overall.status], [2, "behind"]);
assert.equal(P.launch.days, 23);
assert.equal(P.current.key, "prelaunch");
assert.equal(PHASES.length, 4);
const risk = planProgress([{ plan: "x", start: d(2026, 10, 22), end: d(2026, 11, 28) }, { plan: "y", start: d(2026, 10, 22), end: d(2026, 11, 27) }], NOW);
assert.equal(risk.phases[0].status, "at_risk");
assert.equal(planProgress([{ plan: "x", end: d(2026, 11, 20), start: d(2026, 11, 1) }], NOW).overall.status, "on_track");

console.log("plan-progress: all checks passed");

import("../src/lib/planProgress.js").then(({ planMilestones, isBuyersMilestone }) => {
  const NOW2 = new Date(2026, 10, 4, 10).getTime();
  const dd = (y, m, x) => new Date(y, m - 1, x).getTime();
  const M = planMilestones({
    targets: [
      { id: "old", name: "Production Start", date: dd(2026, 5, 15) },
      { id: "b100", name: "100 first-time buyers (online + retail)", date: dd(2027, 1, 10), plan: "goals" },
      { id: "expo", name: "Expo West 2027", date: dd(2027, 3, 2) },
      { id: "late", name: "Past with nothing to tick", date: dd(2026, 10, 30) },
    ],
    tasks: [
      { id: "j4", ms: true, name: "Jan 4 check", end: dd(2027, 1, 4) },
      { id: "missed", ms: true, name: "Missed diamond", end: dd(2026, 11, 2), s: "todo" },
      { id: "dn", ms: true, name: "Ticked diamond", end: dd(2026, 11, 1), s: "done" },
      { id: "plain", name: "Not a milestone", end: dd(2026, 11, 20) },
    ],
    events: [
      { id: "e1", name: "Expo West 2027 - go Guerilla", event_date: "2027-03-02", status: "scheduled" },
      { id: "e2", name: "Art Basel Miami Beach", event_date: "2026-12-04", status: "consideration", plan_key: "art-basel" },
      { id: "e3", name: "Maybe show", event_date: "2026-12-10", status: "planned" },
      { id: "e4", name: "Cancun 2027", event_date: "2027-04-20", status: "scheduled" },
    ],
    productionDate: "2026-11-30",
  }, NOW2);
  const names = M.map((m) => m.name);
  assert.deepEqual(names, ["Past with nothing to tick", "Ticked diamond", "Missed diamond", "Launch on Black Friday", "Run 1 made at Good Spring", "Art Basel Miami Beach", "Jan 4 check", "100 first-time buyers (online + retail)", "Expo West 2027 - go Guerilla"]);
  const by = Object.fromEntries(M.map((m) => [m.name, m]));
  assert.equal(by["Missed diamond"].status, "late");
  assert.equal(by["Ticked diamond"].status, "done");
  assert.equal(by["Past with nothing to tick"].status, "done");
  assert.deepEqual([by["Launch on Black Friday"].status, by["Launch on Black Friday"].days], ["upcoming", 23]);
  assert.equal(by["Expo West 2027 - go Guerilla"].kind, "event");
  assert.equal(isBuyersMilestone(by["100 first-time buyers (online + retail)"]), true);
  assert.equal(by["Run 1 made at Good Spring"].tentative, false);
  const T = planMilestones({ productionDate: "2026-11-30", productionTentative: true }, NOW2).find((m) => m.kind === "production");
  assert.equal(T.name, "Run 1 made at Good Spring (tentative)"); assert.equal(T.tentative, true);
  console.log("plan-progress: milestone checks passed");
});
