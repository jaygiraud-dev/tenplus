#!/usr/bin/env node
import { eventTasks, eventTask, eventDatesFromBar, isEventTaskId, eventIdOf, isBudgeted } from "../src/lib/eventBars.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const DAY = 86400000;
const L = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const today = L("2026-10-10");
const ev = [
  { id: "a", name: "BevNET Live — LA", status: "scheduled", event_date: "2026-12-06", end_date: "2026-12-08", location: "LA" },
  { id: "b", name: "Lux NYE", status: "scheduled", event_date: "2026-12-30", end_date: null },
  { id: "c", name: "Idea", status: "idea", event_date: "2026-11-01" },
  { id: "d", name: "Past trip", status: "scheduled", event_date: "2026-09-01", end_date: "2026-09-03" },
  { id: "e", name: "No date", status: "scheduled", event_date: null },
];
const t = eventTasks(ev, today);
eq("only budgeted events with a date, in date order", t.map((x) => x.eventId), ["d", "a", "b"]);
eq("bar spans start to the day after the last day", [t[1].start === L("2026-12-06"), t[1].end === L("2026-12-09")], [true, true]);
eq("a one-day event is one day wide", t[2].end - t[2].start, DAY);
eq("an event that's over reads as done; ahead reads as to do", [t[0].s, t[1].s], ["done", "todo"]);
eq("it lives in Events & Activation, owned by both, with a recognisable id", [t[1].ws, t[1].o, isEventTaskId(t[1].id), eventIdOf(t[1].id)], ["events", "both", true, "a"]);
eq("budgeted = status scheduled with a date", ev.map(isBudgeted), [true, true, false, true, false]);
eq("moved a week: both dates move", eventDatesFromBar(t[1].start + 7 * DAY, t[1].end + 7 * DAY), { event_date: "2026-12-13", end_date: "2026-12-15" });
eq("stretched: the end date moves", eventDatesFromBar(t[1].start, t[1].end + 7 * DAY), { event_date: "2026-12-06", end_date: "2026-12-15" });
eq("a one-day event stays one day (no end date)", eventDatesFromBar(t[2].start + 7 * DAY, t[2].end + 7 * DAY), { event_date: "2027-01-06", end_date: null });
eq("round trip: event → bar → the same dates", eventDatesFromBar(eventTask(ev[0]).start, eventTask(ev[0]).end), { event_date: "2026-12-06", end_date: "2026-12-08" });
eq("never ends before it starts", eventDatesFromBar(L("2026-12-10"), L("2026-12-10")), { event_date: "2026-12-10", end_date: null });

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nevent-bars: all passed");
