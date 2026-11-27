import assert from "node:assert/strict";
import { splitDue, withDue, dueDay, setSubtaskDue, setSubtaskOwner, subtasksOf, splitSub, joinSub, nextDue, weekView, dueLabel } from "../src/lib/subtaskDue.js";
import { toggleCheck } from "../src/lib/ganttPatch.js";
import { parseNotes, setSubtaskAssignee, buildTaskList } from "../src/lib/taskList.js";

const ms = (y, m, d) => new Date(y, m - 1, d).getTime();
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("ok  ", name); };

ok("a line's date comes out, the owner stays", () => {
  assert.deepEqual(splitDue("Send outreach 2 emails 📅 2026-11-16 @dylan"), { text: "Send outreach 2 emails @dylan", due: "2026-11-16" });
  assert.deepEqual(splitDue("Prep outreach 2 emails @hendra"), { text: "Prep outreach 2 emails @hendra", due: null });
  assert.deepEqual(splitDue("Call 📅 2026-02-30"), { text: "Call 📅 2026-02-30", due: null }, "not a real day → no date");
});

ok("withDue puts the date before the owner, and null takes it off", () => {
  assert.equal(withDue("Send outreach 2 emails @dylan", "2026-11-16"), "Send outreach 2 emails 📅 2026-11-16 @dylan");
  assert.equal(withDue("Send 📅 2026-11-16 @dylan", "2026-11-23"), "Send 📅 2026-11-23 @dylan");
  assert.equal(withDue("Send 📅 2026-11-16 @dylan", null), "Send @dylan");
  assert.equal(withDue("No owner", "2026-11-16"), "No owner 📅 2026-11-16");
});

const notes = "□ Send outreach 1 emails 📅 2026-11-04 @dylan\n□ Prep outreach 2 emails 📅 2026-11-12 @hendra\n☑ Draft list 📅 2026-11-01\n□ Send outreach 2 emails 📅 2026-11-18 @dylan";

ok("subtasksOf reads text, owner, date and the checkbox idx", () => {
  assert.deepEqual(subtasksOf(notes).map((s) => [s.idx, s.text, s.assignee, s.due, s.done]), [
    [0, "Send outreach 1 emails", "dylan", "2026-11-04", false],
    [1, "Prep outreach 2 emails", "hendra", "2026-11-12", false],
    [2, "Draft list", null, "2026-11-01", true],
    [3, "Send outreach 2 emails", "dylan", "2026-11-18", false],
  ]);
  assert.equal(nextDue(notes), ms(2026, 11, 4), "the earliest OPEN date");
});

ok("the phone / Gantt parser and the owner re-tag keep the date", () => {
  assert.deepEqual(parseNotes(notes).subtasks[1], { idx: 1, text: "Prep outreach 2 emails", done: false, assignee: "hendra", due: "2026-11-12" });
  const re = setSubtaskAssignee(notes, 1, "dylan").split("\n")[1];
  assert.equal(re, "□ Prep outreach 2 emails 📅 2026-11-12 @dylan");
  assert.equal(setSubtaskAssignee(notes, 1, null).split("\n")[1], "□ Prep outreach 2 emails 📅 2026-11-12");
});

ok("ticking a dated subtask keeps its date", () => {
  assert.equal(toggleCheck(notes, 1).split("\n")[1], "☑ Prep outreach 2 emails 📅 2026-11-12 @hendra");
});

ok("setSubtaskDue changes one line only", () => {
  const out = setSubtaskDue(notes, 3, "2026-11-25").split("\n");
  assert.equal(out[3], "□ Send outreach 2 emails 📅 2026-11-25 @dylan");
  assert.equal(out[0], notes.split("\n")[0]);
  assert.equal(setSubtaskDue(notes, 0, null).split("\n")[0], "□ Send outreach 1 emails @dylan");
});

const wk = (d) => ({ weekStart: ms(2026, 11, d), weekEnd: ms(2026, 11, d + 7), today: ms(2026, 11, d) });
const task = { n: notes };

ok("all-dated task: shows only in weeks something is due", () => {
  const w1 = weekView(task, { ...wk(2), spanShows: true });
  assert.equal(w1.show, true);
  assert.deepEqual([...w1.visible], [0]);
  assert.equal(w1.next.text, "Send outreach 1 emails");
  const w3 = weekView(task, { ...wk(16), today: ms(2026, 11, 16), spanShows: true });
  assert.equal(w3.show, true);
  const done = { n: "☑ a 📅 2026-11-04\n☑ b 📅 2026-11-12\n□ c 📅 2026-11-18" };
  assert.equal(weekView(done, { ...wk(9), spanShows: true }).show, false, "Nov 9 week: nothing due → dropped");
  assert.equal(weekView(done, { ...wk(23), spanShows: true }).show, true, "a missed date carries forward as overdue");
});

ok("a missed date reads overdue and stays in later weeks", () => {
  const v = weekView(task, { ...wk(9), today: ms(2026, 11, 10), spanShows: true });
  assert.deepEqual([...v.visible].sort(), [0, 1]);
  assert.equal(v.next.idx, 0);
  assert.equal(v.next.overdue, true);
  assert.equal(v.next.days, -6);
});

ok("the task's own overdue still shows an all-dated task", () => {
  const far = { n: "□ later 📅 2026-12-20" };
  assert.equal(weekView(far, { ...wk(2), spanShows: true, taskOverdue: false }).show, false);
  assert.equal(weekView(far, { ...wk(2), spanShows: true, taskOverdue: true }).show, true);
});

ok("a task with an undated subtask keeps its span, shows undated + this week's", () => {
  const mixed = { n: "□ anytime @hendra\n□ later 📅 2026-11-20" };
  const v = weekView(mixed, { ...wk(2), spanShows: true });
  assert.equal(v.show, true);
  assert.deepEqual([...v.visible], [0]);
  assert.equal(weekView(mixed, { ...wk(2), spanShows: false }).show, false);
  assert.equal(weekView({ n: "□ anytime\n□ now 📅 2026-11-05" }, { ...wk(2), spanShows: false }).show, true, "a dated one this week brings it in");
});

ok("no dated subtasks → exactly the old behaviour", () => {
  const plain = { n: "□ a @hendra\n□ b" };
  const v = weekView(plain, { ...wk(2), spanShows: true });
  assert.deepEqual([v.show, [...v.visible], v.next, v.dated], [true, [0, 1], null, false]);
  assert.equal(weekView(plain, { ...wk(2), spanShows: false }).show, false);
});

ok("labels", () => {
  const today = ms(2026, 11, 10);
  assert.equal(dueLabel("2026-11-08", today), "2d overdue");
  assert.equal(dueLabel("2026-11-10", today), "Due today");
  assert.equal(dueLabel("2026-11-11", today), "Due tomorrow");
  assert.equal(dueLabel("2026-11-16", today), "Due Mon, Nov 16");
  assert.equal(dueDay("nope"), null);
});

ok("the phone puts a task under its next subtask date", () => {
  const now = ms(2026, 11, 3) + 10 * 3600e3;
  const g = (id, n, end) => ({ id, name: id, n, start: ms(2026, 11, 2), end, s: "todo", o: "hendra", ws: "brand" });
  const items = buildTaskList({ now, gantt: [
    g("all-dated", "□ a 📅 2026-11-20\n□ b 📅 2026-11-25", ms(2026, 12, 4)),
    g("mixed", "□ anytime\n□ soon 📅 2026-11-05", ms(2026, 12, 4)),
    g("missed", "□ a 📅 2026-11-01", ms(2026, 12, 4)),
    g("plain", "□ anytime", ms(2026, 12, 4)),
  ] });
  const by = Object.fromEntries(items.map((i) => [i.title, [i.group, i.due]]));
  assert.deepEqual(by["all-dated"], ["later", ms(2026, 11, 20)]);
  assert.deepEqual(by.mixed, ["week", ms(2026, 11, 5)]);
  assert.equal(by.missed[0], "overdue");
  assert.deepEqual(by.plain, ["later", ms(2026, 12, 4)]);
  assert.equal(items.find((i) => i.title === "all-dated").subtasks[0].due, "2026-11-20");
});

ok("setSubtaskOwner sets, swaps and clears the owner, after the date", () => {
  const notes = "Why we do it\n□ Get the rate card @dylan\n  ☐ Send the sheet 📅 2026-11-16\n☑ Done one @hendra\n□ Plain";
  const swapped = setSubtaskOwner(notes, 0, "hendra");
  assert.equal(swapped.split("\n")[1], "□ Get the rate card @hendra");
  const dated = setSubtaskOwner(notes, 1, "dylan");
  assert.equal(dated.split("\n")[2], "  ☐ Send the sheet 📅 2026-11-16 @dylan", "indent kept, tag after the date");
  assert.equal(subtasksOf(dated)[1].due, "2026-11-16");
  assert.equal(subtasksOf(dated)[1].assignee, "dylan");
  assert.equal(setSubtaskOwner(notes, 0, null).split("\n")[1], "□ Get the rate card");
  assert.equal(setSubtaskOwner(notes, 3, "both").split("\n")[4], "□ Plain", "only hendra / dylan");
  assert.equal(setSubtaskOwner(notes, 2, "dylan").split("\n")[3], "☑ Done one @dylan");
  assert.equal(setSubtaskOwner(notes, 9, "hendra"), notes, "no such line → unchanged");
});

ok("splitSub / joinSub: the owner leaves the words and goes back last, after the date", () => {
  assert.deepEqual(splitSub("Send PO 📅 2026-11-16 @Dylan"), { text: "Send PO", due: "2026-11-16", owner: "dylan", hard: false });
  assert.deepEqual(splitSub("Plain"), { text: "Plain", due: null, owner: null, hard: false });
  assert.equal(joinSub({ text: "Send PO", due: "2026-11-16", owner: "dylan" }), "Send PO 📅 2026-11-16 @dylan");
  assert.equal(joinSub({ text: "Send PO", due: null, owner: "hendra" }), "Send PO @hendra");
  assert.equal(joinSub({ text: "Send PO @dylan", due: null, owner: "hendra" }), "Send PO @hendra", "no doubled tag");
  assert.equal(joinSub({ text: "Send PO", due: "2026-11-16", owner: "both" }), "Send PO 📅 2026-11-16", "only hendra / dylan");
  for (const l of ["Get rate card @dylan", "Send sheet 📅 2026-11-16 @hendra", "Plain"]) assert.equal(joinSub(splitSub(l)), l, "round trip: " + l);
});

console.log(`\nsubtask-due: all ${n} passed`);

import("../src/lib/subtaskDue.js").then(({ splitSub, joinSub, subtasksOf, setSubtaskHard, hardDeadlines }) => {
  assert.deepEqual(splitSub("File the return ❗ 📅 2026-12-20 @hendra"), { text: "File the return", due: "2026-12-20", owner: "hendra", hard: true });
  assert.equal(joinSub({ text: "File the return", due: "2026-12-20", owner: "hendra", hard: true }), "File the return ❗ 📅 2026-12-20 @hendra");
  const n = "Notes\n□ A 📅 2026-11-20 @hendra\n□ B ❗ 📅 2026-12-20\n☑ C ❗ 📅 2026-11-01";
  assert.deepEqual(subtasksOf(n).map((s) => [s.text, s.hard]), [["A", false], ["B", true], ["C", true]]);
  const on = setSubtaskHard(n, 0, true);
  assert.equal(on.split("\n")[1], "□ A ❗ 📅 2026-11-20 @hendra");
  assert.equal(setSubtaskHard(on, 0, false).split("\n")[1], "□ A 📅 2026-11-20 @hendra");
  assert.deepEqual(hardDeadlines(on).map((h) => h.text), ["A", "B"]);
  console.log("ok   hard deadlines: marked, unmarked, listed");
});
