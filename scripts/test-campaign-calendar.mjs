import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CALLS, STATUSES, whenText, sortMoments, visibleMoments, yearStrip, byMonth, comingUp, due, statusBlock, daysBetween,
} from "../src/lib/campaignCalendar.js";

// A sample year of moments (dates and structure from a real plan, wording neutral). TenPlus ships no
// moments of its own: they're added on Launch plan › Calendar.
const rows = JSON.parse(readFileSync(new URL("./fixtures/campaign-moments-sample.json", import.meta.url), "utf8"))
  .map((r) => ({ status: "not_started", ...r }));
const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
assert.equal(rows.length, 34);
assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, "ids unique");
for (const r of rows) {
  assert.ok(CALLS[r.call], `${r.id} call`);
  assert.ok(STATUSES[r.status], `${r.id} status`);
  assert.equal(r.year, 2027);
  assert.ok(r.why, `${r.id} has a why`);
  if (r.starts) { assert.ok(r.ends && r.ends >= r.starts, `${r.id} ends after it starts`); assert.equal(r.starts.slice(0, 4), "2027"); }
  else assert.ok(r.date_note, `${r.id} undated needs a note`);
  if (r.call === "inside") assert.equal(byId[r.inside_of]?.call, "big", `${r.id} inside a big push`);
}
assert.deepEqual(rows.filter((r) => r.call === "big").map((r) => r.id),
  ["y2027-dry-january", "y2027-feb-14", "y2027-summer", "y2027-sober-october", "y2027-thanksgiving-week", "y2027-december"]);
assert.equal(byId["y2027-dry-january"].status, "approved");
assert.equal(byId["y2027-dry-january"].campaign, "dry_january");
assert.equal(byId["y2027-feb-14"].campaign, "valentines");
const dow = (ymd) => new Date(ymd + "T12:00:00Z").getUTCDay();
assert.equal(dow(byId["y2027-quitters-day"].starts), 5);
assert.equal(dow(byId["y2027-feb-14"].starts), 0);
assert.equal(dow(byId["y2027-blue-monday"].starts), 1);
assert.equal(dow(byId["y2027-labor-day"].starts), 1);
assert.equal(dow(byId["y2027-mothers-day"].starts), 0);
assert.equal(dow(byId["y2027-fathers-day"].starts), 0);
assert.equal(dow(byId["y2027-easter"].starts), 0);
assert.equal(dow(byId["y2027-gasparilla"].starts), 6);
assert.equal(dow("2027-11-25"), 4);
assert.equal(dow(byId["y2027-thanksgiving-week"].starts), 3);
assert.equal(dow(byId["y2027-giving-tuesday"].starts), 2);
assert.equal(dow(byId["y2027-summer"].starts), 1);
for (const r of rows) assert.ok(!/alcohol alternative|\bdose\b|\brelax|\bcalm\b|\bsleep\b|\bstress|\banxiety|\bmood\b/i.test(`${r.name} ${r.why}`) || r.id === "y2027-blue-monday", `${r.id} wording`);

assert.equal(whenText(byId["y2027-quitters-day"]), "Fri Jan 8");
assert.equal(whenText(byId["y2027-mocktail-week"]), "Jan 10 to 16");
assert.equal(whenText(byId["y2027-summer"]), "May 31 to Jul 4");
assert.equal(whenText(byId["y2027-our-dates"]), "Any time");
assert.equal(daysBetween("2026-12-04", "2027-01-01"), 28);

const sorted = sortMoments(rows);
assert.equal(sorted[0].id, "y2027-dry-january");
assert.equal(sorted.at(-1).starts, null);
assert.equal(visibleMoments(rows).some((r) => r.call === "skip"), false);
assert.equal(visibleMoments(rows, { showSkipped: true }).length, rows.length);

const strip = yearStrip(rows, 2027);
assert.ok(strip.every((s) => s.call !== "inside" && s.left >= 0 && s.left < 1));
assert.ok(strip.find((s) => s.id === "y2027-dry-january").width > 0.08);
assert.equal(strip.find((s) => s.id === "y2027-st-patricks").width, 0);
assert.equal(strip.some((s) => s.id === "y2027-our-dates"), false);

const months = byMonth(visibleMoments(rows));
assert.equal(months[0].label, "Jan 2027");
assert.equal(months.at(-1).label, "Any time");

const up = comingUp(rows, "2026-12-04");
assert.ok(up.some((r) => r.id === "y2027-dry-january" && r.inDays === 28));
assert.ok(up.some((r) => r.id === "y2027-default-is-back"));
assert.equal(up.some((r) => r.id === "y2027-feb-14"), false);
assert.equal(up.some((r) => r.call === "skip"), false);

let d = due(rows, "2026-12-18");
assert.equal(d.some((x) => x.id === "y2027-feb-14"), false);
d = due(rows, "2026-12-20");
assert.deepEqual(d.find((x) => x.id === "y2027-feb-14"), { id: "y2027-feb-14", name: byId["y2027-feb-14"].name, action: "research", why: "starts in 56 days" });
assert.equal(d.some((x) => x.id === "y2027-dry-january"), false);
const written = rows.map((r) => r.id === "y2027-feb-14" ? { ...r, status: "researching", plan_text: "…" } : r);
assert.equal(due(written, "2026-12-26").find((x) => x.id === "y2027-feb-14"), undefined);
assert.equal(due(written, "2026-12-27").find((x) => x.id === "y2027-feb-14")?.action, "ask");
assert.equal(due(rows, "2027-01-17").some((x) => x.id === "y2027-gasparilla" && x.action === "idea"), true);
assert.equal(due(rows, "2027-02-05").find((x) => x.id === "y2027-dry-january")?.action, "result");
assert.equal(due(rows.map((r) => r.id === "y2027-dry-january" ? { ...r, result: "…" } : r), "2027-02-05").some((x) => x.id === "y2027-dry-january"), false);

assert.equal(statusBlock(byId["y2027-feb-14"], "researching", { by: "claude" }), null);
assert.match(statusBlock(byId["y2027-feb-14"], "approved", { by: "claude" }), /Dylan/);
assert.equal(statusBlock(byId["y2027-feb-14"], "approved", { by: "dylan" }), null);
assert.match(statusBlock(byId["y2027-gasparilla"], "researching", { by: "claude" }), /big push/);
assert.match(statusBlock(byId["y2027-feb-14"], "nope", { by: "dylan" }), /not a status/);

console.log("campaign calendar: ok");

import { comingUpText, vancouverToday } from "../src/lib/campaignCalendar.js";
const txt = comingUpText(rows, "2026-12-08");
assert.match(txt, /^Coming up \(campaign calendar/);
assert.match(txt, /Jan 1 to 31 · Dry January \(in 24 days\) · BIG PUSH · Approved/);
assert.match(txt, /Quitter's Day .* inside a big push/);
assert.equal(/Blue Monday|Easter/.test(txt), false);
assert.equal(comingUpText(rows, "2027-08-02", 2), "");
assert.equal(vancouverToday(new Date("2026-12-09T05:00:00Z")), "2026-12-08");
console.log("campaign calendar coming up: ok");

import { planActions, planPreviewText, applyPlan, applyPlanToDoc, postRows, releaseDue, nextMonday, mondayOf, ideaFor, answerPatch, tasksOfDoc } from "../src/lib/campaignCalendar.js";
const dj = {
  id: "pv2_dry-jan", name: "Dry January campaign", campaign: "dry_january", campaign_parent: "dry_january", s: "todo", o: "dylan",
  start: new Date(2026, 10, 26).getTime(), end: new Date(2027, 0, 31).getTime(),
  n: ["Concept: Dry January campaign, weekly: Not sober. Not drunk. Somewhere better.", "Drunk Text Amnesty runs all month. TikTok, email, creators wave 2, search.", "Steps in detail:",
    "□ Concept and copy 📅 2026-12-11 @dylan", "□ Visuals and AI images 📅 2026-12-22 @dylan", "□ Letter 1 (Jan 4): fill your blank 📅 2026-12-14 @dylan",
    "□ Ads on what's working 📅 2027-01-31 @dylan", "☑ Dylan: decide Mondays 📅 2026-11-20 @dylan"].join("\n"),
};
const other = { id: "x1", name: "Other", n: "□ keep me" };
const mom = {
  id: "y2027-dry-january", name: "Dry January", campaign: "dry_january",
  plan_data: {
    tasks: [{ text: "Approve this Dry January plan", due: "2026-12-07", owner: "dylan" }, { text: "Can orders ship by Mon Jan 4? And by Jan 18?", due: "2026-12-09", owner: "hendra" }, { text: "(Claude) Results in 5 lines", due: "2027-02-05" }],
    close: ["Concept and copy", "Visuals and AI images", "Press pitches"],
    remove_notes: ["Concept: Dry January campaign, weekly: Not sober. Not drunk. Somewhere better.", "Drunk Text Amnesty runs all month. TikTok, email, creators wave 2, search."],
    posts: [{ week: "2027-01-04", account: "@dylan", title: "A New Year's resolution joke for gym regulars", direction: "5 to 7 seconds", reference: "https://www.tiktok.com/@athleticbrewing/video/7590045587383373111", format: "one_liner" },
            { week: "2027-01-11", account: "@wearetenplus", title: "Mocktail Week photo carousel", format: "carousel" }],
    emails: [{ date: "2027-01-04", name: "Letter 1" }],
  },
};
const a = planActions([dj, other], mom, { today: "2026-12-09" });
assert.equal(a.create, false);
assert.equal(a.parentId, "pv2_dry-jan");
assert.equal(a.add.length, 3);
assert.deepEqual(a.close, ["Concept and copy", "Visuals and AI images"]);
assert.deepEqual(a.closeMissing, ["Press pitches"]);
assert.equal(a.removeNotes.length, 2);
const prev = planPreviewText(a).join("\n");
assert.match(prev, /Updates the ONE Gantt project "Dry January campaign"/);
assert.match(prev, /Can orders ship by Mon Jan 4\? And by Jan 18\? · Dec 9 · Hendra/);
assert.match(prev, /\(Claude\) Results in 5 lines · Feb 5 · Claude/);
assert.match(prev, /not doing this time": Concept and copy; Visuals and AI images/);
assert.match(prev, /Queues 2 posts/);
const r = applyPlan([dj, other], mom, { today: "2026-12-09", by: "dylan" });
const nt = r.task.n;
assert.equal(/Not sober|Drunk Text/.test(nt), false);
assert.equal(/□ Concept and copy|□ Visuals and AI/.test(nt), false);
assert.match(nt, /Not doing this time \(plan approved Dec 9, dylan\): Concept and copy; Visuals and AI images/);
assert.match(nt, /□ Can orders ship by Mon Jan 4\? And by Jan 18\? 📅 2026-12-09 @hendra/);
assert.match(nt, /□ \(Claude\) Results in 5 lines 📅 2027-02-05$/m);
assert.match(nt, /☑ Dylan: decide Mondays/);
assert.match(nt, /□ Letter 1 \(Jan 4\)/);
assert.equal(r.tasks.length, 2);
assert.equal(r.tasks[1], other);
assert.ok(r.task.end >= new Date(2027, 1, 5).getTime());
const again = applyPlan(r.tasks, mom, { today: "2026-12-09", by: "dylan" });
assert.deepEqual(again.added, []);
assert.equal(again.task.n.split("Not doing this time").length, 2, "the not-doing line isn't added twice");
const fresh = applyPlan([other], { id: "y2027-summer", name: "Summer", plan_data: { tasks: [{ text: "Book Murph", due: "2027-05-01", owner: "dylan" }] } }, { today: "2027-03-30" });
assert.equal(fresh.created, true);
assert.equal(fresh.task.id, "camp_y2027-summer");
assert.equal(fresh.task.campaign_parent, "y2027-summer");
assert.equal(fresh.task.name, "Summer campaign");
const doc = JSON.stringify({ v: 2, tasks: [dj, other], targets: [1] });
const { raw } = applyPlanToDoc(doc, mom, { today: "2026-12-09" });
assert.deepEqual(JSON.parse(raw).targets, [1]);
assert.equal(tasksOfDoc(raw).length, 2);
assert.equal(applyPlanToDoc(raw, mom, { today: "2026-12-09" }).raw, null);
const qrows = postRows(mom);
assert.equal(qrows.length, 2);
assert.equal(qrows[0].week_of, "2027-01-04");
assert.equal(nextMonday("2027-01-01"), "2027-01-04");
assert.equal(nextMonday("2027-01-04"), "2027-01-11");
assert.equal(mondayOf("2027-01-08"), "2027-01-04");
const q = qrows.map((x) => ({ ...x, status: "queued" }));
assert.deepEqual(releaseDue(q, "2026-12-25").map((x) => x.week_of), []);
assert.deepEqual(releaseDue(q, "2027-01-01").map((x) => x.week_of), ["2027-01-04"]);
assert.deepEqual(releaseDue(q, "2027-01-08").map((x) => x.week_of), ["2027-01-04", "2027-01-11"]);
assert.deepEqual(releaseDue([{ ...q[0], status: "released" }], "2027-01-01"), []);
const idea = ideaFor(q[0], mom);
assert.equal(idea.extra.publish_date, "2027-01-04");
assert.equal(idea.extra.format, "one_liner");
assert.match(idea.why, /From the Dry January plan/);
assert.equal(answerPatch("yes", { by: "dylan" }).status, "approved");
assert.equal(answerPatch("change", { by: "dylan", note: "less gym" }).status, "researching");
assert.match(answerPatch("change", { by: "dylan", note: "less gym" }).status_why, /less gym/);
assert.equal(answerPatch("skip", { by: "dylan" }).status, "skipped");
console.log("campaign calendar approve flow: ok");
