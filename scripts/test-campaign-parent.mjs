import assert from "node:assert/strict";
import { addCampaignSteps, stepsIn, collapseCampaigns, expandCampaigns, findParent, PARENT_IDS } from "../src/lib/campaignParent.js";
import { campaignTasks, CAMPAIGN_DATES } from "../src/lib/campaignTemplate.js";
import { subtasksOf, nextDue } from "../src/lib/subtaskDue.js";

const today = new Date(2026, 10, 4, 10).getTime();
const day = (y, m, d) => new Date(y, m - 1, d).getTime();
const lines = (t) => subtasksOf(t.n).map((s) => `${s.done ? "☑" : "□"} ${s.text}${s.due ? " " + s.due : ""}${s.assignee ? " @" + s.assignee : ""}`);

const pv2 = { id: "pv2_nye-campaign", ws: "brand", name: "NYE: Remember Midnight", start: day(2026, 12, 26), end: day(2026, 12, 31), deps: [], s: "todo", o: "", n: "", src: "plan-v2" };
let r = addCampaignSteps([pv2], { campaign: "nye", label: "NYE", ...CAMPAIGN_DATES.nye, steps: ["concept", "email"], today });
assert.equal(r.created, false);
assert.equal(r.parentId, "pv2_nye-campaign");
assert.deepEqual(r.added, ["concept", "email"]);
let p = r.tasks[0];
assert.equal(r.tasks.length, 1, "no extra tasks");
assert.equal(p.name, "NYE campaign");
assert.equal(p.camp_prev_name, "NYE: Remember Midnight");
assert.equal(p.o, "dylan");
assert.equal(p.campaign_parent, "nye");
assert.deepEqual(lines(p), ["□ Concept and copy 2026-12-05 @dylan", "□ Email: write, design and schedule 2026-12-24 @dylan"]);
assert.ok(p.n.startsWith("Steps in detail:\n· Concept and copy: Message and the line"), "a step's own checklist is in the notes");
assert.equal(p.start, day(2026, 11, 21));
assert.equal(p.end, day(2026, 12, 31));
assert.equal(nextDue(p.n), day(2026, 12, 5));
assert.deepEqual([...stepsIn(r.tasks, "nye")].sort(), ["concept", "email"]);
assert.deepEqual(addCampaignSteps(r.tasks, { campaign: "nye", label: "NYE", ...CAMPAIGN_DATES.nye, steps: ["concept"], today }).added, []);
r = addCampaignSteps(r.tasks, { campaign: "nye", label: "NYE", ...CAMPAIGN_DATES.nye, steps: ["visuals"], today });
assert.deepEqual(lines(r.tasks[0]).map((l) => l.split(" 20")[0]), ["□ Concept and copy", "□ Email: write, design and schedule", "□ Visuals and AI images"]);
assert.equal(r.tasks[0].name, "NYE campaign", "keeps its name once it's the campaign's task");
r = addCampaignSteps([], { campaign: "summer", label: "Summer", launch: "2027-06-01", close: "2027-06-30", steps: ["email"], today });
assert.equal(r.created, true);
assert.deepEqual([r.tasks[0].id, r.tasks[0].name, r.tasks[0].ws], ["camp_summer", "Summer campaign", "brand"]);

const steps = campaignTasks({ campaign: "black_friday", label: "Black Friday", ...CAMPAIGN_DATES.black_friday, steps: ["concept", "visuals", "email", "organic"], today }).map((x) => x.row);
steps.find((t) => t.id.endsWith("_visuals")).s = "done";
steps.find((t) => t.id.endsWith("_visuals")).n += "\nClosed: not on Black Friday's short list";
steps.find((t) => t.id.endsWith("_concept")).s = "done";
const bfp = { id: PARENT_IDS.black_friday, ws: "brand", name: "Launch on Black Friday: the morning after, not the markdown", start: day(2026, 11, 27), end: day(2026, 12, 1), deps: [], s: "todo", o: "", n: "Email, organic, creators wave 1.", src: "plan-v2" };
const dir = { id: "pv2_bf-direction", ws: "brand", name: "Decide the Black Friday direction", start: day(2026, 10, 26), end: day(2026, 10, 30), deps: [], s: "todo", o: "", crit: true, n: "Better Saturday or Clear Saturday." };
const other = { id: "z", name: "Unrelated", start: day(2026, 11, 1), end: day(2026, 11, 2) };
const T = [other, bfp, dir, ...steps];
const c = collapseCampaigns(T);
assert.equal(c.tasks.length, 2, "the campaign is one task; the rest is untouched");
p = c.tasks.find((t) => t.id === PARENT_IDS.black_friday);
assert.equal(p.name, "Black Friday campaign");
assert.equal(p.crit, true, "folded task's High carries over");
assert.deepEqual(lines(p), [
  "□ Decide the Black Friday direction 2026-10-30 @dylan",
  "☑ Concept and copy 2026-11-06 @dylan",
  "□ Email: write, design and schedule 2026-11-25 @dylan",
  "□ Organic posts: plan and schedule 2026-12-01 @dylan",
]);
assert.ok(p.n.includes("Concept: Launch on Black Friday: the morning after, not the markdown"));
assert.ok(p.n.includes("Email, organic, creators wave 1."), "its own notes kept");
assert.ok(p.n.includes("Not doing: Visuals and AI images"));
assert.ok(p.n.includes("· Decide the Black Friday direction: Better Saturday or Clear Saturday."));
assert.equal(p.start, day(2026, 10, 26));
assert.equal(p.end, day(2026, 12, 1));
assert.equal(c.plan[0].removed, 5);
assert.equal(collapseCampaigns(c.tasks).plan.length, 0, "a second run does nothing");
assert.equal(stepsIn(c.tasks, "black_friday").has("email"), true);
assert.equal(findParent(c.tasks, "black_friday").id, PARENT_IDS.black_friday);
const u = expandCampaigns(c.tasks);
assert.equal(u.restored, 1);
const byId = (xs) => Object.fromEntries(xs.map((t) => [t.id, t]));
assert.deepEqual(byId(u.tasks), byId(T));

console.log("campaign-parent: all checks passed");
