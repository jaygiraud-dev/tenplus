import assert from "node:assert/strict";
import { quickContext, normalizeQuick, fallbackDecision, placeQuick, placedText, dueChips, linksIn, withoutLinks, QUICK_SCHEMA } from "../src/lib/quickTask.js";
import { guessKind, kindOf, projectHours, timeSplit, postHours } from "../src/lib/workKind.js";
import { subtasksOf } from "../src/lib/subtaskDue.js";

const NOW = new Date(2026, 10, 6, 15).getTime();
const day = (m, d) => new Date(2026, m - 1, d).getTime();

assert.equal(guessKind("Fix the Content Studio board"), "os", "OS words win over content words");
assert.equal(guessKind("Add quick add to the Gantt"), "os");
assert.equal(guessKind("TenPlus OS: Done recap"), "os");
assert.equal(guessKind("Make a reel like this one"), "content");
assert.equal(guessKind("Film b-roll at the warehouse"), "content");
assert.equal(guessKind("Fix overlay on chat widget on site"), "other", "the public website isn't the OS");
assert.equal(guessKind("Pay Kalani invoice"), "other");
assert.equal(guessKind("Choose a dose of cosmos"), "other", "'os' inside a word isn't OS");
assert.equal(kindOf({ name: "Pay Kalani", kind: "os" }), "os", "a set kind wins");
assert.equal(kindOf({ name: "Make a reel", kind: "bogus" }), "content");

const M = { size: "M" };
assert.equal(projectHours(M, { total: 0, finishedInWindow: true }), 4, "no tasks: all on finishing");
assert.equal(projectHours(M, { total: 0 }), 0);
assert.equal(projectHours(M, { subsInWindow: 1, ticked: 1, total: 4 }), 1, "one of four tasks = a quarter");
assert.equal(projectHours(M, { subsInWindow: 1, ticked: 2, total: 4, finishedInWindow: true }), 1 + 2, "finishing adds what no tick carried");
assert.equal(postHours(null), 3);
assert.equal(postHours({ content_post: 2 }), 2);
const T = timeSplit([{ kind: "os", hours: 4, projects: 1 }, { kind: "other", hours: 2, tasks: 2 }, { kind: "content", hours: 1, tasks: 1 }], 3, 3);
assert.deepEqual(T.kinds.map((k) => [k.kind, k.hours, k.share]), [["content", 10, 63], ["os", 4, 25], ["other", 2, 13]]);
assert.equal(T.total, 16);
assert.equal(T.kinds[0].posts, 3);

assert.deepEqual(linksIn("make a reel like this one https://www.instagram.com/reel/abc/ ok"), ["https://www.instagram.com/reel/abc/"]);
assert.equal(withoutLinks("make a reel like this one https://x.y/z."), "make a reel like this one.");

const G = [
  { id: "web", name: "Website chat setup", ws: "tech", o: "dylan", start: day(11, 2), end: day(11, 12), n: "□ Pick chat app\n☑ Install" },
  { id: "bf", name: "Black Friday campaign", ws: "brand", o: "dylan", campaign: "black_friday", start: day(11, 1), end: day(11, 27), n: "" },
  { id: "done", name: "Old", s: "done", end: day(10, 1) },
  { id: "merged", name: "Merged", n: "Merged into Website chat setup" },
  { id: "back", name: "Someday", backlog: true, ws: "growth" },
];
const ctx = quickContext({ gantt: G, me: "dylan", now: NOW });
assert.deepEqual(ctx.projects.map((p) => p.id), ["web", "bf", "back"], "open only, dated first, backlog last");
assert.deepEqual(ctx.projects[0].open_tasks, ["Pick chat app"]);
assert.equal(ctx.projects[1].campaign, true);
assert.match(ctx.today, /^2026-11-06 \(Friday\)$/);
assert.ok(QUICK_SCHEMA.required.includes("placement"));

const into = normalizeQuick({ placement: "into", project_id: "web", name: "Fix overlay on chat widget https://x.y", ws: "tech", kind: "other", size: "S", owner: "dylan", why: "Same work" }, ctx, { text: "fix overlay" });
assert.equal(into.placement, "into");
assert.equal(into.name, "Fix overlay on chat widget", "links come off the name");
const fake = normalizeQuick({ placement: "into", project_id: "nope", name: "X", ws: "tech", kind: "other", size: "S", owner: "dylan" }, ctx, { text: "x" });
assert.equal(fake.placement, "own", "an unknown project → its own");
const junk = normalizeQuick(null, ctx, { text: "Make a reel like this one https://ig.com/r/1" });
assert.deepEqual([junk.placement, junk.name, junk.kind, junk.ws, junk.owner], ["own", "Make a reel like this one", "content", "brand", "dylan"]);
assert.equal(normalizeQuick({ placement: "own", project_id: "web", name: "Y", ws: "zzz", kind: "zzz", size: "Q", owner: "x" }, ctx, { text: "y" }).project_id, "", "own carries no project");
assert.equal(fallbackDecision({ text: "Fix the Gantt bug" }).ws, "tech");

const p1 = placeQuick({ text: "Fix overlay on chat widget on site", due: "2026-11-16", start: "2026-10-30" }, into, { project: G[0], now: NOW });
assert.equal(p1.mode, "into");
const web2 = p1.apply(G[0]);
const subs = subtasksOf(web2.n);
assert.deepEqual(subs[2], { idx: 2, text: "Fix overlay on chat widget", done: false, assignee: "dylan", due: "2026-11-16", hard: false });
assert.equal(web2.end, day(11, 16), "the project stretches to the new due date");
assert.equal(web2.start, day(10, 30), "and back to an earlier start");
const back = p1.undo(web2);
assert.equal(back.n, G[0].n, "undo takes the line back out");
assert.equal(back.end, G[0].end);
assert.equal(placedText(into, G[0]), "Added to Website chat setup");
const reel = placeQuick({ text: "make a reel like this https://ig.com/r/1", due: "2026-11-10" }, { placement: "into", project_id: "bf", name: "Make a reel like this", owner: "both" }, { project: G[1] });
assert.match(subtasksOf(reel.apply(G[1]).n)[0].text, /Make a reel like this https:\/\/ig\.com\/r\/1/, "the link rides in the task");
assert.equal(subtasksOf(reel.apply(G[1]).n)[0].assignee, null, "both → no @tag");
const bk = placeQuick({ text: "x", due: "2026-12-01" }, { placement: "into", name: "X", owner: "dylan" }, { project: G[4] }).apply(G[4]);
assert.equal(bk.end, undefined, "a backlog project stays in the backlog");

const own = placeQuick({ text: "Make a reel like this one https://ig.com/r/1", due: "2026-11-13", id: "q1" }, junk, { now: NOW });
assert.equal(own.mode, "own");
assert.deepEqual([own.task.id, own.task.ws, own.task.kind, own.task.o, own.task.src, own.task.backlog], ["q1", "brand", "content", "dylan", "quick", false]);
assert.equal(own.task.start, day(11, 6), "no start → today");
assert.equal(own.task.end, day(11, 13));
assert.equal(own.task.n, "Link: https://ig.com/r/1");
const own2 = placeQuick({ text: "a", due: "2026-11-20", start: "2026-11-16", id: "q2" }, { placement: "own", name: "A", ws: "tech", kind: "os", size: "S" }, { now: NOW });
assert.equal(own2.task.start, day(11, 16), "the start she picked");
const own3 = placeQuick({ text: "a", due: "2026-11-20", start: "2026-11-25" }, { placement: "own", name: "A" }, { now: NOW });
assert.equal(own3.task.start, day(11, 6), "a start after the due date falls back to today");
const nod = placeQuick({ text: "a" }, { placement: "own", name: "A" }, { now: NOW });
assert.deepEqual([nod.task.backlog, nod.task.start, nod.task.end], [true, null, null], "no due → backlog");

assert.deepEqual(dueChips(NOW).map((c) => [c.label, c.day]), [["Today", "2026-11-06"], ["Tomorrow", "2026-11-07"], ["Next Fri", "2026-11-13"], ["Next Mon", "2026-11-09"]]);
assert.equal(dueChips(new Date(2026, 10, 4, 9).getTime())[2].day, "2026-11-06", "Wednesday → this Friday");

console.log("quick task: ok");
