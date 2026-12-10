#!/usr/bin/env node
import {
  EVENT_STEPS, stepDates, newEventProject, addEventProject, addEventProjectToDoc, findEventProject,
  projectIdsFor, justApproved, isApproved, startsProject, hasProjectStatus, pageEventId, isEventProject, stepsHeld,
} from "../src/lib/eventProject.js";
import { subtasksOf, splitSub } from "../src/lib/subtaskDue.js";
import { isEventChecklistTask } from "../src/lib/eventChecklist.js";
import { applyTaskOps } from "../src/lib/ganttPatch.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const L = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const today = L("2026-12-01");
const ev = { id: "e1", name: "SupplySide West", event_date: "2027-02-10", end_date: "2027-02-12", location: "Las Vegas", status: "scheduled" };

eq("Budgeted and Confirmed are approved", [isApproved({ status: "scheduled" }), isApproved({ status: "confirmed" })], [true, true]);
eq("Consideration, Planned, Cancelled, Completed are not", ["consideration", "planned", "cancelled", "completed", ""].map((s) => isApproved({ status: s })), [false, false, false, false, false]);
eq("consideration → Budgeted is just approved", justApproved("consideration", { status: "scheduled" }), true);
eq("no earlier status counts as Consideration", justApproved(undefined, { status: "confirmed" }), true);
eq("Budgeted → Confirmed is not a new approval", justApproved("scheduled", { status: "confirmed" }), false);
eq("an event that stays in Consideration is not", justApproved("consideration", { status: "planned" }), false);

eq("Planning is not approved: its costs are not forecast", [isApproved({ status: "planning" }), hasProjectStatus({ status: "planning" })], [false, true]);
eq("consideration → Planning starts the project", startsProject("consideration", { status: "planning" }), true);
eq("no earlier status counts as Consideration", startsProject(undefined, { status: "planning" }), true);
eq("consideration → Budgeted directly starts it too", startsProject("consideration", { status: "scheduled" }), true);
eq("Planning → Budgeted keeps its one project", startsProject("planning", { status: "scheduled" }), false);
eq("Budgeted → Registered keeps it", startsProject("scheduled", { status: "confirmed" }), false);
eq("Consideration stays without one", startsProject("consideration", { status: "consideration" }), false);
eq("Cancelled and Completed don't start one", [startsProject("consideration", { status: "cancelled" }), startsProject("planning", { status: "completed" })], [false, false]);
eq("back to Planning from Cancelled starts one again (addEventProject skips if it exists)", startsProject("cancelled", { status: "planning" }), true);
eq("the project begins the day the event moves to Planning", [newEventProject({ ...ev, status: "planning" }, { today }).start === today, newEventProject({ ...ev, status: "planning" }, { today }).n.includes("moved to Planning")], [true, true]);

const steps = stepDates(ev, { today });
eq("every template step is dated for a far-off event", steps.length, EVENT_STEPS.length);
eq("steps run soonest first", steps.map((s) => s.due).join() === [...steps.map((s) => s.due)].sort().join(), true);
eq("registration is 42 days before the first day", steps.find((s) => s.key === "register").due, "2026-12-30");
eq("follow-up steps count from the LAST day", [steps.find((s) => s.key === "leads").due, steps.find((s) => s.key === "recap").due], ["2027-02-14", "2027-02-19"]);
eq("nothing before the event lands after it", steps.filter((s) => EVENT_STEPS.find((x) => x.key === s.key).before != null).every((s) => s.due < "2027-02-10"), true);
const soon = stepDates({ ...ev, event_date: "2026-12-10", end_date: "2026-12-10" }, { today });
eq("steps already past are due today, not in the past", soon.filter((s) => s.due < "2026-12-01").length, 0);
eq("an event 9 days out has its early steps due today", soon.find((s) => s.key === "register").due, "2026-12-01");
const begun = stepDates({ ...ev, event_date: "2026-11-30", end_date: "2026-12-02" }, { today });
eq("an event that has started gets only the follow-up steps", begun.map((s) => s.key), ["leads", "follow", "recap"]);
eq("an event with no date has no steps", stepDates({ ...ev, event_date: null }, { today }), []);
eq("a one-day event with no end date follows up from that day", stepDates({ ...ev, end_date: null }, { today }).find((s) => s.key === "leads").due, "2027-02-12");

const p = newEventProject(ev, { today });
eq("one project in Events & Activation", [p.id, p.ws, p.name, p.src, p.s, p.backlog], ["evp_e1", "events", "SupplySide West — prep", "event", "todo", false]);
eq("it points back at its event", [p.event_parent, p.page, pageEventId(p)], ["e1", { kind: "event", event_id: "e1" }, "e1"]);
eq("it spans today to the last step", [p.start, p.end], [today, L("2027-02-19")]);
const subs = subtasksOf(p.n);
eq("each step is a dated task with its owner", [subs.length, subs[0].due, subs[0].assignee, subs.every((s) => !s.done)], [EVENT_STEPS.length, "2026-12-30", "hendra", true]);
eq("Dylan's steps are hers", subs.filter((s) => s.assignee === "dylan").length, 2);
eq("the notes say which event, when and where", p.n.split("\n")[0], "Event: SupplySide West (2027-02-10 to 2027-02-12 · Las Vegas)");
eq("no step text is mangled by the date and owner", splitSub(p.n.split("\n").find((l) => l.startsWith("□ Book travel")).slice(2)).text, "Book travel and lodging");
eq("it is not an event checklist task", [isEventChecklistTask(p), isEventProject(p)], [false, true]);
eq("a dateless event makes no project", newEventProject({ ...ev, event_date: "" }, { today }), null);
eq("an event with no id makes none", newEventProject({ ...ev, id: undefined }, { today }), null);
eq("all steps are held", stepsHeld(p).length, EVENT_STEPS.length);

const first = addEventProject([{ id: "x", name: "Other" }], ev, { today });
eq("added beside other tasks", [first.created, first.tasks.length, first.id], [true, 2, "evp_e1"]);
const again = addEventProject(first.tasks, ev, { today });
eq("approving again adds nothing", [again.created, again.tasks.length], [false, 2]);
const trimmed = first.tasks.map((t) => (t.id === "evp_e1" ? { ...t, n: t.n.split("\n").slice(0, 3).join("\n") } : t));
eq("steps someone deleted are not put back", addEventProject(trimmed, ev, { today }).created, false);
eq("found by event id", findEventProject(first.tasks, "e1")?.id, "evp_e1");
eq("other events have none", findEventProject(first.tasks, "e2"), null);
eq("deleting an event finds its project", projectIdsFor(first.tasks, "e1"), ["evp_e1"]);

const doc = JSON.stringify({ v: 2, tasks: [{ id: "x", name: "Other" }], deleted_task_ids: ["old"] });
const next = JSON.parse(addEventProjectToDoc(doc, ev, { today }));
eq("written into the document, the rest kept", [next.tasks.length, next.v, next.deleted_task_ids], [2, 2, ["old"]]);
eq("already there → nothing to write", addEventProjectToDoc(JSON.stringify(next), ev, { today }), null);
eq("a bare array document works too", JSON.parse(addEventProjectToDoc("[]", ev, { today })).length, 1);
eq("an unreadable document is left alone", addEventProjectToDoc("not json", ev, { today }), null);
eq("removing the project by id takes it out", JSON.parse(applyTaskOps(JSON.stringify(next), { remove: projectIdsFor(next.tasks, "e1") })).tasks.map((t) => t.id), ["x"]);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nevent-project: all passed");
