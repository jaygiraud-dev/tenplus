#!/usr/bin/env node
import { runNo, runProjects, areaOrder, nextRun, newRunProject, runTasks, progressOf, newRunTask, taskLaneRows, linesToTasks, noteLines, isRunTask, isClosed } from "../src/lib/runProjects.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const now = new Date("2026-12-03T10:00:00").getTime();
const day = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };

eq("a plain project is no run", runNo({ id: "a" }), null);
eq("run 0 / 1.5 / '2' are not runs", [runNo({ run: 0 }), runNo({ run: 1.5 }), runNo({ run: "2" })], [null, null, null]);
const r1 = { id: "run1_inbound", run: 1, s: "in_progress" }, r2 = { id: "run2_inbound", run: 2, s: "todo" };
eq("runProjects: only runs, Run 1 first, one per number", runProjects([r2, { id: "x" }, r1, { id: "dup", run: 1 }]).map((t) => t.id), ["run1_inbound", "run2_inbound"]);

eq("no runs → Run 1 can be made", nextRun([]), { can: true, no: 1, why: "" });
eq("Run 1 open → no Run 2", nextRun([r1]), { can: false, no: 2, why: "Run 1 isn't closed yet" });
eq("Run 1 done → Run 2", nextRun([{ ...r1, s: "done" }]), { can: true, no: 2, why: "" });
eq("the LATEST run decides", nextRun([{ ...r1, s: "done" }, r2]).can, false);
eq("Run 3 after Run 2 closes", nextRun([{ ...r1, s: "done" }, { ...r2, s: "done" }]).no, 3);

const shut1 = { ...r1, s: "done" };
eq("open runs first, closed latest-first", areaOrder([shut1, r2, { id: "r3", run: 3, s: "done" }]).map((t) => t.run), [2, 3, 1]);
eq("isClosed is Done", [isClosed(shut1), isClosed(r2)], [true, false]);

const p1 = newRunProject({ no: 1, now });
eq("Run 1 is named, in Product, carries the supplier lanes", [p1.name, p1.ws, p1.run, p1.inbound, p1.id], ["Run 1", "product", 1, true, "run1_inbound"]);
const p2 = newRunProject({ no: 2, now, owner: "dylan" });
eq("Run 2 has no supplier lanes of its own yet", [p2.name, p2.run, p2.inbound, p2.id, p2.o], ["Run 2", 2, undefined, "run2_inbound", "dylan"]);
eq("a new run is dated today, 45 days", [p2.start, p2.end - p2.start, p2.backlog, p2.s], [day("2026-12-03"), 45 * 86400000, false, "todo"]);

const run = { ...r1, name: "Run 1", ws: "product", o: "hendra" };
const t = (id, end, extra = {}) => ({ id, name: id, run_parent: "run1_inbound", start: day("2026-12-03"), end: day(end), s: "todo", o: "hendra", ...extra });
const all = [run, t("later", "2026-12-20"), t("early", "2026-12-05"), t("fin", "2026-12-01", { s: "done" }), { id: "other", name: "x", run_parent: "run2_inbound", end: 1 }, { id: "plain" }];
eq("a task project says which run it belongs to", [isRunTask(all[1]), isRunTask(all[5])], [true, false]);
eq("a run's tasks: open earliest-due first, done last, other runs' left out", runTasks(all, run).map((x) => x.id), ["early", "later", "fin"]);
eq("progress counts done task projects", progressOf(all, run), { done: 1, total: 3 });
eq("no tasks → 0 of 0", progressOf([run], run), { done: 0, total: 0 });

const n1 = newRunTask({ id: "x1", run, text: " Book the liftgate ", due: "2026-12-10", owner: "dylan", now });
eq("a new task is a project: dated today → due, owner, linked to the run", [n1.name, n1.start, n1.end, n1.o, n1.run_parent, n1.s, n1.ws, n1.backlog], ["Book the liftgate", day("2026-12-03"), day("2026-12-10"), "dylan", "run1_inbound", "todo", "product", false]);
eq("no owner → the run's owner; no date → a week out", [newRunTask({ id: "x2", run, text: "Call Mitch", now }).o, newRunTask({ id: "x2", run, text: "Call Mitch", now }).end - day("2026-12-03")], ["hendra", 7 * 86400000]);
eq("a due date today or past starts no later than it", newRunTask({ id: "x3", run, text: "Late", due: "2026-11-30", now }).start, day("2026-11-30"));
eq("a blank task adds nothing", newRunTask({ id: "x4", run, text: "  ", now }), null);

const rows = taskLaneRows([run, t("a", "2026-12-14"), t("b", "2026-12-01"), t("c", "2026-12-02", { s: "done" })], run, now);
eq("one row per task: open by due, done last", rows.map((r) => r.id), ["b", "a", "c"]);
eq("rows are whole days, start to due, flagged as tasks", [rows[1].a, rows[1].b, rows[1].task], [Math.round(Date.UTC(2026, 11, 3) / 864e5), Math.round(Date.UTC(2026, 11, 14) / 864e5), true]);
eq("badges: due date + owner / late / done", rows.map((r) => r.badge), [{ text: "2 d late", st: "late" }, { text: "Hendra · due Dec 14", st: "wait" }, { text: "Done", st: "prog" }]);
eq("a task with no due date has no lane", taskLaneRows([run, { id: "u", run_parent: "run1_inbound", name: "u", s: "todo" }], run, now), []);

const withLines = { ...run, n: "Why this run.\n□ Chris to add preservatives 📅 2026-12-14\n□ Mitch K to send samples 📅 2026-12-14 @hendra\n☑ Done thing" };
eq("lines in the notes are found", noteLines(withLines).length, 3);
let k = 0;
const conv = linesToTasks(withLines, { now, newId: () => `c${++k}` });
eq("each line becomes a task project of the run, owner and due kept", conv.tasks.map((x) => [x.name, x.o, x.end, x.run_parent, x.s]), [["Chris to add preservatives", "hendra", day("2026-12-14"), "run1_inbound", "todo"], ["Mitch K to send samples", "hendra", day("2026-12-14"), "run1_inbound", "todo"], ["Done thing", "hendra", day("2026-12-10"), "run1_inbound", "done"]]);
eq("the notes keep only the description", conv.n, "Why this run.");
eq("nothing to convert → nothing", linesToTasks(run, { now, newId: () => "z" }), { tasks: [], n: run.n || "" });

console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
