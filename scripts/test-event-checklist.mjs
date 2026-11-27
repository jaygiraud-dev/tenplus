#!/usr/bin/env node
import { newEventTask, tasksForEvent, docTasks, eventTaskDue, isEventChecklistTask } from "../src/lib/eventChecklist.js";
import { appendTaskToDoc } from "../src/lib/ganttPatch.js";
import { eventTask } from "../src/lib/eventBars.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const L = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const now = L("2026-10-22");
const ev = { id: "e1", name: "SupplySide", event_date: "2026-10-29", status: "scheduled" };

const a = newEventTask({ id: "t1", event: ev, name: "Book flights", now });
eq("an event task is a dated Gantt task in Events & Activation", [a.ws, a.backlog, a.s, a.src], ["events", false, "todo", "event"]);
eq("no due date → the event's first day", eventTaskDue(a), "2026-10-29");
eq("its bar runs from today to the due day", [a.start === now, a.end === L("2026-10-29")], [true, true]);
const b = newEventTask({ id: "t2", event: ev, name: "Print signs", due: "2026-10-25", owner: "dylan", now });
eq("own due date and owner", [eventTaskDue(b), b.o], ["2026-10-25", "dylan"]);
const c = newEventTask({ id: "t3", event: { ...ev, event_date: "2026-10-01" }, name: "Send recap", now });
eq("a past event's task is a one-day bar, never inverted", c.end - c.start, 86400000);
eq("linked to its event, not marked as the event's own bar", [a.eventId, !!a.event, isEventChecklistTask(a)], ["e1", false, true]);
eq("the event's own Gantt bar is not a task", isEventChecklistTask(eventTask(ev)), false);

let raw = JSON.stringify({ v: 2, tasks: [{ id: "x", ws: "product", name: "Other" }] });
for (const t of [a, b, { ...c, eventId: "e2" }]) raw = appendTaskToDoc(raw, t);
eq("they sit in the Gantt document beside everything else", docTasks(raw).length, 4);
eq("an event sees only its own, soonest first", tasksForEvent(docTasks(raw), "e1").map((t) => t.id), ["t2", "t1"]);
const done = docTasks(raw).map((t) => (t.id === "t2" ? { ...t, s: "done" } : t));
eq("done ones sink to the bottom", tasksForEvent(done, "e1").map((t) => t.id), ["t1", "t2"]);
eq("an unreadable document has no tasks", docTasks("not json"), []);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nevent-checklist: all passed");
