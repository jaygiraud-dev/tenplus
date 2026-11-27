import assert from "node:assert/strict";
import { CAMPAIGN_STEPS, CAMPAIGN_DATES, defaultSteps, campaignTasks, campaignTaskId, alreadyPlanned, dayMs } from "../src/lib/campaignTemplate.js";
import { bannedWords, nameClash } from "../src/lib/planV2.js";
import { stationOf } from "../src/lib/ganttDirections.js";
import { applyTaskOps } from "../src/lib/ganttPatch.js";

const today = dayMs("2026-10-22");
const bfShort = campaignTasks({ campaign: "black_friday", label: "Black Friday", ...CAMPAIGN_DATES.black_friday, today });
assert.deepEqual(bfShort.map((r) => r.step.key), ["concept", "organic", "email"]);
assert.deepEqual(defaultSteps("black_friday").sort(), ["concept", "email", "organic"]);
assert.equal(defaultSteps("holidays").length, CAMPAIGN_STEPS.length);
assert.equal(CAMPAIGN_DATES.holidays.label, "Holidays");
const hol = campaignTasks({ campaign: "holidays", ...CAMPAIGN_DATES.holidays, today });
assert.deepEqual(hol.map((r) => r.step.key), CAMPAIGN_STEPS.map((s) => s.key));
const store = hol.find((r) => r.step.key === "instore").row;
assert.equal(store.ws, "events"); assert.equal(store.start, dayMs("2026-11-11")); assert.equal(store.end, dayMs("2026-11-25"));
assert.match(store.name, /distributor's reps/);
assert.ok(hol.every((r) => r.row.o === "dylan"));
assert.equal(campaignTasks({ campaign: "nye", launch: "2026-12-26", owner: "hendra", today })[0].row.o, "hendra");

const allSteps = CAMPAIGN_STEPS.map((s) => s.key);
const bf = campaignTasks({ campaign: "black_friday", label: "Black Friday", ...CAMPAIGN_DATES.black_friday, steps: allSteps, today });
assert.deepEqual(bf.map((r) => r.step.key), allSteps);
for (const { row } of bf) {
  assert.equal(row.o, "dylan"); assert.equal(row.src, "campaign"); assert.equal(row.campaign, "black_friday"); assert.equal(row.plan, "campaigns");
  assert.ok(row.start <= row.end, row.name);
  assert.ok(row.start >= today, `${row.name} starts in the past`);
  assert.deepEqual(bannedWords(row.name + " " + row.n), [], row.name);
  assert.equal(nameClash(row.name), false, row.name);
  assert.equal(stationOf({ ...row, done: false }), null, `${row.name} is on the Run 1 line`);
}
const by = Object.fromEntries(bf.map((r) => [r.step.key, r.row]));
assert.equal(by.email.start, dayMs("2026-11-13")); assert.equal(by.email.end, dayMs("2026-11-25"));
assert.equal(by.ads.start, dayMs("2026-11-27")); assert.equal(by.ads.end, dayMs("2026-12-01"));
assert.equal(by.organic.end, dayMs("2026-12-01"));
assert.equal(by.concept.start, dayMs("2026-10-23"));
assert.equal(campaignTasks({ campaign: "black_friday", ...CAMPAIGN_DATES.black_friday, steps: allSteps, today: dayMs("2026-11-01") })[0].row.start, dayMs("2026-11-01"));
const late = campaignTasks({ campaign: "x", launch: "2026-10-25", today, steps: ["concept"] })[0].row;
assert.equal(late.start, today); assert.equal(late.end, today);
assert.equal(by.concept.name, "Black Friday: Concept and copy");

assert.deepEqual(campaignTasks({ campaign: "nye", launch: "2026-12-26", steps: ["email", "ads"], today }).map((r) => r.step.key), ["email", "ads"]);
assert.deepEqual(campaignTasks({ campaign: "nye", today }), []);
assert.deepEqual(campaignTasks({ launch: "2026-12-26", today }), []);

assert.equal(by.press.id, campaignTaskId("black_friday", "2026-11-27", "press"));
const doc = { v: 2, tasks: [{ id: "a", name: "A", deps: [] }] };
const once = applyTaskOps(JSON.stringify(doc), { add: bf.map((r) => r.row) });
assert.equal(JSON.parse(once).tasks.length, 1 + CAMPAIGN_STEPS.length);
assert.equal(applyTaskOps(once, { add: bf.map((r) => r.row) }), null);
assert.equal(alreadyPlanned(JSON.parse(once).tasks, bf).size, CAMPAIGN_STEPS.length);
assert.equal(alreadyPlanned(doc.tasks, bf).size, 0);
assert.notEqual(campaignTasks({ campaign: "black_friday", launch: "2026-11-28", today })[0].row.id, bf[0].row.id);

console.log("campaign-template: all checks passed");
