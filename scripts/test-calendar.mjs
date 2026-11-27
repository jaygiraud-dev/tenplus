#!/usr/bin/env node
process.env.TZ = "America/Los_Angeles";
const K = await import("../src/lib/calendar.js");
import { readFileSync } from "node:fs";
import { GOOGLE_SCOPES } from "../src/lib/googleAuth.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

eq("title: Re: / Fwd: come off", K.inviteTitle("Re: RE: Fwd: Kava QC call"), "Kava QC call");
eq("guests: To + Cc + Bcc, once each, never me",
  K.inviteGuests({ to: "Blake Lee <Blake@kalani.example>, hendra@mytenplus.com", cc: "blake@kalani.example, Dylan <dylan@mytenplus.com>", bcc: "ops@kalani.example" }, ["hendra@mytenplus.com"]),
  [{ email: "blake@kalani.example", name: "Blake Lee" }, { email: "dylan@mytenplus.com", name: "Dylan" }, { email: "ops@kalani.example" }]);
const at = new Date(2026, 9, 14, 10, 7).getTime();
eq("default slot: the next half hour at least 15 minutes out", K.defaultSlot(at), { date: "2026-10-14", start: "10:30", minutes: 30 });
eq("default slot: :20 → the top of the hour", K.defaultSlot(new Date(2026, 9, 14, 10, 20).getTime()), { date: "2026-10-14", start: "11:00", minutes: 30 });
eq("default slot: a clicked time is kept", K.defaultSlot(at, new Date(2026, 9, 16, 14, 30).getTime()), { date: "2026-10-16", start: "14:30", minutes: 30 });
eq("addMinutes keeps inside the day", [K.addMinutes("09:45", 30), K.addMinutes("23:50", 30)], ["10:15", "23:59"]);

const timed = K.eventBody({ title: " Kava QC ", date: "2026-10-16", start: "10:00", end: "10:30", guests: [{ email: "blake@kalani.example", name: "Blake" }], meet: true, timeZone: "America/Los_Angeles" }, { requestId: "r1" });
eq("timed: local times in the calendar's zone", [timed.body.start, timed.body.end], [{ dateTime: "2026-10-16T10:00:00", timeZone: "America/Los_Angeles" }, { dateTime: "2026-10-16T10:30:00", timeZone: "America/Los_Angeles" }]);
eq("timed: guests and a Meet request", [timed.body.attendees, timed.body.conferenceData], [[{ email: "blake@kalani.example", displayName: "Blake" }], { createRequest: { requestId: "r1", conferenceSolutionKey: { type: "hangoutsMeet" } } }]);
eq("timed: title trimmed", timed.body.summary, "Kava QC");
const allDay = K.eventBody({ title: "Expo", allDay: true, date: "2026-11-02", endDate: "2026-11-04" });
eq("all day: Google's end is the day after the last", [allDay.body.start, allDay.body.end, allDay.body.conferenceData], [{ date: "2026-11-02" }, { date: "2026-11-05" }, undefined]);
eq("checks: no title, ends before it starts, a bad guest", [
  K.eventBody({ title: "", date: "2026-10-16" }).error,
  K.eventBody({ title: "x", date: "2026-10-16", start: "11:00", end: "10:00" }).error,
  K.eventBody({ title: "x", date: "2026-10-16", start: "10:00", end: "11:00", guests: [{ email: "blake" }] }).error,
], ["Give it a title.", "It ends before it starts.", "Not an email address: blake"]);
eq("edit: answers ride along, an existing Meet isn't made twice",
  [K.eventBody({ title: "x", date: "2026-10-16", start: "10:00", end: "11:00", guests: [{ email: "a@b.co", answer: "accepted" }], meet: true, hasMeet: true }).body.attendees, K.eventBody({ title: "x", date: "2026-10-16", start: "10:00", end: "11:00", meet: true, hasMeet: true }).body.conferenceData],
  [[{ email: "a@b.co", responseStatus: "accepted" }], undefined]);

const g = {
  id: "e1", summary: "Kava QC", htmlLink: "https://cal/e1", status: "confirmed",
  start: { dateTime: "2026-10-16T10:00:00-07:00" }, end: { dateTime: "2026-10-16T10:30:00-07:00" },
  organizer: { email: "blake@kalani.example", displayName: "Blake" },
  conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+1" }, { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij" }] },
  attendees: [{ email: "blake@kalani.example", organizer: true, responseStatus: "accepted" }, { email: "Hendra@mytenplus.com", responseStatus: "needsAction" }, { email: "room@resource.calendar.google.com", resource: true }],
};
const n = K.normEvent(g, { id: "hendra@mytenplus.com", name: "Hendra", primary: true, writable: true }, ["hendra@mytenplus.com"]);
eq("Meet link from the video entry point", n.meet, "https://meet.google.com/abc-defg-hij");
eq("an invite I'm on: not mine, my answer, rooms left out", [n.mine, n.myAnswer, n.guests.length, n.guests[1].self], [false, "needsAction", 2, true]);
eq("timed: ms", [n.start, n.end - n.start], [new Date("2026-10-16T17:00:00Z").getTime(), 30 * 60000]);
const ad = K.normEvent({ id: "e2", summary: "Expo", start: { date: "2026-11-02" }, end: { date: "2026-11-05" }, organizer: { self: true } }, {});
eq("all day: date + last day inclusive; mine", [ad.allDay, ad.date, ad.last, ad.mine], [true, "2026-11-02", "2026-11-04", true]);

const os = [
  { id: "a", name: "Lifestyle Expo", event_date: "2026-11-02", end_date: "2026-11-04", location: "Vegas", status: "scheduled" },
  { id: "b", name: "Kava Fest", event_date: "2026-12-01", end_date: null, location: "", status: "consideration" },
  { id: "c", name: "Dropped", event_date: "2026-12-05", status: "cancelled" },
];
const body = K.osEventBody(os[0]);
eq("an OS event → all-day, free, tagged as the sync's own", [body.start, body.end, body.transparency, body.extendedProperties], [{ date: "2026-11-02" }, { date: "2026-11-05" }, "transparent", { private: { tenplus_source: "events", tenplus_event_id: "a" } }]);
eq("a Consideration event says so; a one-day event is one day", [K.osEventBody(os[1]).summary, K.osEventBody(os[1]).end], ["Kava Fest (considering)", { date: "2026-12-02" }]);
eq("first sync: every event but the cancelled one", K.planOsSync(os, []).insert.map((b) => b.extendedProperties.private.tenplus_event_id), ["a", "b"]);
const copy = (e, extra = {}) => ({ id: `g-${e.id}`, ...K.osEventBody(e), ...extra });
eq("nothing changed → nothing to do", K.planOsSync(os, [copy(os[0]), copy(os[1])]), { insert: [], update: [], remove: [] });
const moved = K.planOsSync([{ ...os[0], end_date: "2026-11-06" }, os[1]], [copy(os[0]), copy(os[1])]);
eq("dates moved on Events → the copy is patched", [moved.update.map((u) => [u.id, u.body.end.date]), moved.insert.length, moved.remove], [[["g-a", "2026-11-07"]], 0, []]);
eq("cancelled / deleted on Events → the copy goes; a second copy goes too",
  K.planOsSync([os[0]], [copy(os[0]), copy(os[0], { id: "g-a2" }), copy(os[1]), copy(os[2])]).remove, ["g-a2", "g-b", "g-c"]);
eq("switched off → every copy goes", K.planOsSync([], [copy(os[0]), copy(os[1])]).remove, ["g-a", "g-b"]);
eq("the screen draws an OS event as all-day", (({ allDay, date, last, os: o }) => ({ allDay, date, last, o }))(K.osEventView(os[0])), { allDay: true, date: "2026-11-02", last: "2026-11-04", o: true });

eq("week: Sunday to Saturday around the day", K.weekDays("2026-10-14"), ["2026-10-11", "2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-17"]);
const m = K.monthDays("2026-10-14");
eq("month: whole weeks from the Sunday before the 1st", [m.length, m[0], m.at(-1)], [35, "2026-09-27", "2026-10-31"]);
eq("month: Nov 2026 needs 5 rows, Aug 2026 6", [K.monthDays("2026-11-01").length, K.monthDays("2026-08-01").length], [35, 42]);
eq("range: the shown days, whole", K.rangeFor(["2026-10-11", "2026-10-17"]), { timeMin: new Date(2026, 9, 11).toISOString(), timeMax: new Date(2026, 9, 18).toISOString() });
eq("prev / next", [K.shiftAnchor("2026-10-14", "week", -1), K.shiftAnchor("2026-10-31", "month", 1)], ["2026-10-07", "2026-11-01"]);
const ev = (id, h1, h2, day = 14) => ({ id, title: id, allDay: false, start: new Date(2026, 9, day, ...h1).getTime(), end: new Date(2026, 9, day, ...h2).getTime() });
const lay = K.dayLayout([ev("a", [9, 0], [10, 0]), ev("b", [9, 30], [10, 30]), ev("c", [11, 0], [11, 30]), ev("d", [9, 45], [10, 0])], "2026-10-14");
eq("overlaps share the width; a later one gets it all", lay.map((x) => [x.ev.id, x.top, x.height, x.col, x.cols]), [["a", 540, 60, 0, 3], ["b", 570, 60, 1, 3], ["d", 585, 15, 2, 3], ["c", 660, 30, 0, 1]]);
const bars = K.allDayBars([
  { id: "x", title: "Expo", allDay: true, date: "2026-10-09", last: "2026-10-12" },
  { id: "y", title: "Fest", allDay: true, date: "2026-10-12", last: "2026-10-13" },
  { id: "z", title: "Trip", allDay: false, start: new Date(2026, 9, 15, 8).getTime(), end: new Date(2026, 9, 17, 8).getTime() },
], K.weekDays("2026-10-14"));
eq("all-day lane: bars clipped to the week, stacked into rows", bars.map((b) => [b.ev.id, b.col, b.span, b.row, b.clipStart]), [["x", 0, 2, 0, true], ["y", 1, 2, 1, false], ["z", 4, 3, 0, false]]);
eq("onDay: an all-day event covers its days", [K.onDay({ allDay: true, date: "2026-11-02", last: "2026-11-04" }, "2026-11-04"), K.onDay({ allDay: true, date: "2026-11-02", last: "2026-11-04" }, "2026-11-05")], [true, false]);

const hd = K.headline([
  ev("call", [10, 0], [10, 30], 16), ev("later", [15, 0], [16, 0], 16), { ...ev("nope", [11, 0], [12, 0], 16), myAnswer: "declined" },
  ev("past", [8, 0], [9, 0], 16), ev("mon", [9, 0], [10, 0], 19),
  { id: "expo", title: "Expo", allDay: true, date: "2026-10-16", last: "2026-10-17", os: true },
], { now: new Date(2026, 9, 16, 9, 30).getTime(), days: K.weekDays("2026-10-16") });
eq("headline: today, the next one not declined, the week's meetings (not the OS's Events)", [hd.today, hd.todays.length, hd.next?.id, hd.meetings], ["2026-10-16", 5, "call", 4]);
const upItems = [
  ev("past", [8, 0], [9, 0], 16), ev("call", [9, 0], [10, 0], 16), { ...ev("nope", [9, 40], [10, 0], 16), myAnswer: "declined" },
  ev("qc", [9, 50], [10, 30], 16), ev("noon", [12, 0], [12, 30], 16), ev("late", [15, 0], [16, 0], 16),
  { id: "expo", title: "Expo", allDay: true, date: "2026-10-16", last: "2026-10-17", os: true },
];
const up = K.upcoming(upItems, { now: new Date(2026, 9, 16, 9, 37).getTime() });
eq("next 3 h: on now, soon within 15 min, later — not past, declined, all-day or past the window", up.map((r) => [r.ev.id, r.state, r.mins]), [["call", "now", -37], ["qc", "soon", 13], ["noon", "later", 143]]);
eq("next 3 h: nothing on → empty", K.upcoming(upItems, { now: new Date(2026, 9, 16, 16, 30).getTime() }), []);
eq("badge: qc in 13 min — not the one on now, declined, all-day or later ones", K.soonCount(upItems, { now: new Date(2026, 9, 16, 9, 37).getTime() }), 1);
eq("badge: on from 30 min before", [K.soonCount(upItems, { now: new Date(2026, 9, 16, 11, 30).getTime() }), K.soonCount(upItems, { now: new Date(2026, 9, 16, 11, 29).getTime() })], [1, 0]);
eq("badge: off once it starts", K.soonCount(upItems, { now: new Date(2026, 9, 16, 12, 0).getTime() }), 0);
eq("badge: never the OS's Events", K.soonCount([{ ...ev("os", [10, 0], [10, 30], 16), os: true }], { now: new Date(2026, 9, 16, 9, 45).getTime() }), 0);
eq("badge: my own calendars — primary and ones I can write, never a group's or one added by address", K.ownCalendars([
  { id: "dylan@mytenplus.com", primary: true, writable: true },
  { id: "hendra@mytenplus.com", writable: true },
  { id: "dylan@gmail.com", writable: true },
  { id: "holidays", writable: false },
  { id: "x@y.com", writable: true, added: true },
], [{ name: "Hendra", ids: ["Hendra@mytenplus.com"] }]).map((c) => c.id), ["dylan@mytenplus.com", "dylan@gmail.com"]);
eq("day view steps a day; week a week", [K.shiftView("2026-10-31", "day", 1), K.shiftView("2026-10-16", "week", -1)], ["2026-11-01", "2026-10-09"]);
eq("toast after a create", [K.doneText({ meet: "x" }, { invited: 2 }), K.doneText({}, { changed: true })], ["Created — invites sent to 2 guests with a Meet link", "Event updated"]);

eq("when: timed, same half of the day", K.whenText(ev("a", [10, 0], [10, 30], 16)), "Fri, Oct 16 · 10 – 10:30 AM");
eq("when: several days", K.whenText({ allDay: true, date: "2026-11-02", last: "2026-11-04" }), "Mon, Nov 2 – Wed, Nov 4 · all day");
eq("the email gets the time and the Meet link, escaped", K.inviteHtml({ ...ev("Q&A <call>", [10, 0], [11, 0], 16), meet: "https://meet.google.com/abc" }),
  `<div><b>Q&amp;A &lt;call&gt;</b> — Fri, Oct 16 · 10 – 11 AM<br>Google Meet: <a href="https://meet.google.com/abc">meet.google.com/abc</a></div><div><br></div>`);

const gEvent = {
  id: "t368hb8m6hg1", iCalUID: "t368hb8m6hg1@google.com", sequence: 0, summary: "US product liability insurance, Q&A; call",
  start: { dateTime: "2026-11-06T12:00:00-08:00", timeZone: "America/Vancouver" }, end: { dateTime: "2026-11-06T12:45:00-08:00" },
  organizer: { email: "hendra@mytenplus.com", self: true }, hangoutLink: "https://meet.google.com/cfw-vzgo-fzh",
  attendees: [{ email: "tara@bank2.example", displayName: "Tyler Cole" }, { email: "hendra@mytenplus.com", organizer: true }, { email: "room@resource.calendar.google.com", resource: true }],
  description: "Agenda:\nquotes", location: "",
};
const ics = K.inviteIcs(gEvent, { organizerName: "Hendra", now: Date.UTC(2026, 10, 5, 18, 0, 0) });
const icsLines = ics.replace(/\r\n /g, "").split("\r\n");
eq("invite: a REQUEST with Google's UID, so answers land on the event", [icsLines.includes("METHOD:REQUEST"), icsLines.includes("UID:t368hb8m6hg1@google.com"), icsLines.includes("SEQUENCE:0")], [true, true, true]);
eq("invite: times in UTC", [icsLines.includes("DTSTART:20261106T200000Z"), icsLines.includes("DTEND:20261106T204500Z"), icsLines.includes("DTSTAMP:20261105T180000Z")], [true, true, true]);
eq("invite: I organise and have said yes; each guest is asked once; no rooms",
  icsLines.filter((l) => /^(ORGANIZER|ATTENDEE)/.test(l)),
  ["ORGANIZER;CN=Hendra:mailto:hendra@mytenplus.com",
   "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE;CN=Hendra:mailto:hendra@mytenplus.com",
   "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Tyler Cole:mailto:tara@bank2.example"]);
eq("invite: text escaped, Meet link in the notes", [icsLines.includes("SUMMARY:US product liability insurance\\, Q&A\\; call"), icsLines.find((l) => l.startsWith("DESCRIPTION:")), icsLines.includes("X-GOOGLE-CONFERENCE:https://meet.google.com/cfw-vzgo-fzh")],
  [true, "DESCRIPTION:Agenda:\\nquotes\\n\\nJoin with Google Meet: https://meet.google.com/cfw-vzgo-fzh", true]);
eq("invite: no line over 75 octets, CRLF throughout", [ics.split("\r\n").every((l) => Buffer.byteLength(l, "utf8") <= 75), !/[^\r]\n/.test(ics)], [true, true]);
const allDayIcs = K.inviteIcs({ id: "x", summary: "Expo", start: { date: "2026-11-10" }, end: { date: "2026-11-12" }, organizer: { email: "hendra@mytenplus.com" } });
eq("invite: an all-day event stays a date", [allDayIcs.includes("DTSTART;VALUE=DATE:20261110\r\n"), allDayIcs.includes("DTEND;VALUE=DATE:20261112\r\n"), allDayIcs.includes("UID:x@google.com")], [true, true, true]);
const fivePm = new Date(2026, 10, 4, 17, 12).getTime();
eq("a start already gone by is flagged; later today, all-day or blank isn't",
  [K.startPassed({ date: "2026-11-04", start: "12:00" }, fivePm), K.startPassed({ date: "2026-11-04", start: "17:30" }, fivePm), K.startPassed({ date: "2026-11-04", allDay: true }, fivePm), K.startPassed({}, fivePm)],
  [true, false, false, false]);
eq("compose asks for the invite in the email; mail.js then tells Google to send nothing",
  [/inEmail: quiet/.test(readFileSync(new URL("../src/components/mail/CalendarEventForm.jsx", import.meta.url), "utf8")),
   /if \(inEmail\) body\.sendInvites = false;/.test(readFileSync(new URL("../netlify/functions/mail.js", import.meta.url), "utf8"))],
  [true, true]);

const HENDRA = ["hendra@mytenplus.com", "hendra@other.example", "hendra.personal@example.com"];
const gs = K.normGroups(JSON.stringify([{ name: "Hendra", ids: [...HENDRA, "Hendra@mytenplus.com", ""] }, { name: "hendra", ids: ["x@y.com"] }, { name: "", ids: ["z@y.com"] }]));
eq("groups: names are unique, ids de-duplicated, tick on by default", gs, [{ name: "Hendra", ids: HENDRA, shown: true, color: null }]);
eq("groups: bad JSON reads as none", K.normGroups("{not json"), []);
eq("setGroup: ticks off, adds, removes", [
  K.setGroup(gs, "hendra", { shown: false })[0].shown,
  K.setGroup(gs, "Team", { ids: ["a@b.com"] }).map((g) => g.name),
  K.setGroup(gs, "Hendra", {}, { remove: true }),
  K.setGroup(gs, "Hendra", { ids: HENDRA.slice(0, 2) })[0].ids,
], [false, ["Hendra", "Team"], [], HENDRA.slice(0, 2)]);
const dylanList = [
  { id: "dylan@mytenplus.com", name: "dylan@mytenplus.com", color: "#16a765", primary: true, shown: true },
  { id: "hendra@mytenplus.com", name: "hendra@mytenplus.com", color: "#4986e7", primary: false, shown: true },
  { id: "en.canadian#holiday@group.v.calendar.google.com", name: "Holidays in Canada", color: "#f83a22", primary: false, shown: false },
];
const merged = K.withGroups(dylanList, gs);
eq("withGroups: members marked, one not subscribed is added, all take the group's colour",
  merged.map((c) => [c.id, c.group || null, c.color]),
  [["dylan@mytenplus.com", null, "#16a765"], ["hendra@mytenplus.com", "Hendra", "#4986e7"], ["en.canadian#holiday@group.v.calendar.google.com", null, "#f83a22"], ["hendra@other.example", "Hendra", "#4986e7"], ["hendra.personal@example.com", "Hendra", "#4986e7"]]);
eq("withGroups: my own calendar is never grouped", K.withGroups(dylanList, [{ name: "Me", ids: ["dylan@mytenplus.com"] }])[0].group, undefined);
eq("rows: the group sits where its first member was, once",
  K.calendarRows(merged, gs).map((r) => (r.kind === "group" ? `group:${r.group.name}:${r.members.length}` : r.cal.id)),
  ["dylan@mytenplus.com", "group:Hendra:3", "en.canadian#holiday@group.v.calendar.google.com"]);
const off = K.setGroup(gs, "Hendra", { shown: false });
eq("shown: the group's tick turns every member off; a member can be unticked alone; others as before", [
  merged.filter((c) => K.isCalShown(c, {}, gs)).map((c) => c.id).length,
  merged.filter((c) => K.isCalShown(c, {}, off)).map((c) => c.id),
  merged.filter((c) => K.isCalShown(c, { "hendra@other.example": false }, gs)).length,
], [4, ["dylan@mytenplus.com"], 3]);

const mailFn = readFileSync(new URL("../netlify/functions/mail.js", import.meta.url), "utf8");
const calLib = readFileSync(new URL("../netlify/functions/_lib/calendar.js", import.meta.url), "utf8");
eq("the calendar code never sends mail", [/messages\.send|drafts\.send/.test(calLib), /require\(["']\.\/mailbox-send/.test(calLib)], [false, false]);
eq("guests are emailed only when the person said so — Create, Save, Delete and a dragged move (sendUpdates follows sendInvites)", (calLib.match(/sendUpdates: sendInvites/g) || []).length, 4);
eq("the OS sync never emails anyone", (calLib.slice(calLib.indexOf("async function syncOsEvents")).match(/sendUpdates: "none"/g) || []).length, 3);
eq("the sync only lists its own copies", /privateExtendedProperty: `tenplus_source=\$\{K\.OS_SOURCE\}`/.test(calLib), true);
eq("every calendar action is in mail.js", ["cal_boot", "cal_events", "cal_create", "cal_update", "cal_delete", "cal_move", "cal_add_meet", "cal_series", "cal_rsvp", "cal_calendar_add", "cal_calendar_remove", "cal_group_set", "cal_os_events"].every((a) => mailFn.includes(`case "${a}":`)), true);
eq("the OAuth request asks to list calendars read-only, never full calendar access", [GOOGLE_SCOPES.includes("calendar.calendarlist.readonly"), / https:\/\/www\.googleapis\.com\/auth\/calendar( |$)/.test(" " + GOOGLE_SCOPES + " ")], [true, false]);

{
  const t = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime();
  const mine = { id: "m1", mine: true, editable: true, allDay: false, start: t(13, 10), end: t(13, 11, 30), guests: [{ email: "hendra@mytenplus.com", self: true, organizer: true }, { email: "blake@kalani.example" }] };
  eq("move: only my own events on a calendar I can write — never the OS's Events or someone else's",
    [K.canMove(mine), K.canMove({ ...mine, mine: false }), K.canMove({ ...mine, editable: false }), K.canMove({ ...mine, os: true })], [true, false, false, false]);
  eq("move: dropped on another day and time keeps its length, snapped to 15 minutes",
    K.moveTimed(mine, "2026-11-14", 14 * 60 + 7), { start: t(14, 14, 0), end: t(14, 15, 30) });
  eq("move: never before midnight or past the last quarter hour", [K.moveTimed(mine, "2026-11-14", -50).start, K.moveTimed(mine, "2026-11-14", 25 * 60).start], [t(14, 0), t(14, 23, 45)]);
  eq("move: a month drop keeps the time of day, across the DST change", K.shiftTimed({ ...mine, start: t(1, 10), end: t(1, 11) }, 1), { start: t(2, 10), end: t(2, 11) });
  eq("move: an all-day event keeps its number of days", K.shiftAllDay({ allDay: true, date: "2026-11-13", last: "2026-11-15" }, 3), { date: "2026-11-16", last: "2026-11-18" });
  const to = K.moveTimed(mine, "2026-11-14", 14 * 60);
  eq("move: Google gets start and end only, nothing else",
    K.moveBody(mine, to, "America/Los_Angeles"), { start: { dateTime: new Date(t(14, 14)).toISOString(), timeZone: "America/Los_Angeles" }, end: { dateTime: new Date(t(14, 15, 30)).toISOString(), timeZone: "America/Los_Angeles" } });
  eq("move: an all-day body ends the day after its last day", K.moveBody({ allDay: true, date: "2026-11-13", last: "2026-11-15" }, { date: "2026-11-16", last: "2026-11-18" }), { start: { date: "2026-11-16" }, end: { date: "2026-11-19" } });
  eq("move: dropped where it was is no move", [K.moveBody(mine, { start: mine.start, end: mine.end }), K.moveBody({ allDay: true, date: "2026-11-13", last: "2026-11-13" }, { date: "2026-11-13" })], [null, null]);
  eq("move: the guests a move could tell are everyone but me", K.otherGuests(mine).map((g) => g.email), ["blake@kalani.example"]);
  eq("move: drawn where it was dropped before Google answers", K.movedEvent(mine, to).start, t(14, 14));
}

{
  const t = (h) => new Date(2026, 10, 13, h).getTime();
  const meet = { meet: "https://meet.google.com/cfj-nroy-csn", allDay: false, start: t(11), end: t(12) };
  eq("Add Claude: a Google Meet event that hasn't ended", [K.claudeCanJoin(meet, t(10)), K.claudeCanJoin(meet, t(11.5))], [true, true]);
  eq("Add Claude: never once it's over, declined, all-day, the OS's Events, or not Google Meet",
    [K.claudeCanJoin(meet, t(13)), K.claudeCanJoin({ ...meet, myAnswer: "declined" }, t(10)), K.claudeCanJoin({ ...meet, allDay: true }, t(10)), K.claudeCanJoin({ ...meet, os: true }, t(10)), K.claudeCanJoin({ ...meet, meet: "https://zoom.us/j/1" }, t(10)), K.claudeCanJoin({ ...meet, meet: null }, t(10))],
    [false, false, false, false, false, false]);
  eq("Add Claude opens Claude Meetings", K.CLAUDE_MEETINGS_URL, "https://claude.ai/meetings");
}

{
  const t = (h) => new Date(2026, 10, 13, h).getTime();
  const room = { mine: true, editable: true, allDay: false, meet: null, start: t(14), end: t(15) };
  eq("Meet link for Claude: my own timed event with no Meet link, not over", K.canAddMeet(room, t(13)), true);
  eq("…never one with a link already, someone else's, read-only, all-day, the OS's, or over",
    [K.canAddMeet({ ...room, meet: "https://meet.google.com/x" }, t(13)), K.canAddMeet({ ...room, mine: false }, t(13)), K.canAddMeet({ ...room, editable: false }, t(13)), K.canAddMeet({ ...room, allDay: true }, t(13)), K.canAddMeet({ ...room, os: true }, t(13)), K.canAddMeet(room, t(16))],
    [false, false, false, false, false, false]);
  eq("…once it has its link, Add Claude shows", K.claudeCanJoin({ ...room, meet: "https://meet.google.com/abc-defg-hij" }, t(13)), true);
  eq("…the patch to Google is a Meet request and nothing else", Object.keys(K.addMeetBody("r1")), ["conferenceData"]);
  eq("…and Google is told to email nobody", /addMeet[\s\S]{0,400}sendUpdates: "none"/.test(calLib), true);
}

{
  const t = (h) => new Date(2026, 10, 13, h).getTime();
  const room = { mine: true, editable: true, allDay: false, meet: null, start: t(14), end: t(15) };
  eq("Add Claude: a Meet call, or my own meeting with no link yet (the press adds one)",
    [K.claudeAddable({ ...room, meet: "https://meet.google.com/x" }, t(13)), K.claudeAddable(room, t(13)), K.claudeAddable({ ...room, meet: "https://meet.google.com/x", mine: false }, t(13))], [true, true, true]);
  eq("…not someone else's meeting with no link, nor an all-day, OS or finished one",
    [K.claudeAddable({ ...room, mine: false }, t(13)), K.claudeAddable({ ...room, allDay: true }, t(13)), K.claudeAddable({ ...room, os: true }, t(13)), K.claudeAddable(room, t(16))], [false, false, false, false]);
}

{
  const base = { title: "Standup", date: "2026-11-24", start: "09:00", end: "09:15", timeZone: "America/Los_Angeles" };
  eq("repeat: every day · every weekday · every week on its own day · none adds no rule", [
    K.eventBody({ ...base, repeat: "daily" }).body.recurrence,
    K.eventBody({ ...base, repeat: "weekdays" }).body.recurrence,
    K.eventBody({ ...base, repeat: "weekly" }).body.recurrence,
    K.eventBody({ ...base, repeat: "none" }).body.recurrence,
    K.eventBody({ ...base, repeat: "custom" }).body.recurrence,
  ], [["RRULE:FREQ=DAILY"], ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"], ["RRULE:FREQ=WEEKLY;BYDAY=TU"], undefined, undefined]);
  eq("repeat: every weekday can't start on a Saturday", K.eventBody({ ...base, date: "2026-11-28", repeat: "weekdays" }).error, "Every weekday starts on a weekday — pick a Monday to Friday date.");
  eq("repeat: an all-day event repeats too", K.eventBody({ title: "Ship day", allDay: true, date: "2026-11-27", repeat: "weekly" }).body.recurrence, ["RRULE:FREQ=WEEKLY;BYDAY=FR"]);
  eq("repeat: Google's rules read back; anything else is custom", [
    K.repeatOf(["RRULE:FREQ=DAILY"]), K.repeatOf(["EXDATE;TZID=America/Los_Angeles:20261125T090000", "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"]),
    K.repeatOf(["RRULE:FREQ=WEEKLY;BYDAY=TU"]), K.repeatOf(["RRULE:FREQ=WEEKLY"]), K.repeatOf(null),
    K.repeatOf(["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU"]), K.repeatOf(["RRULE:FREQ=DAILY;COUNT=5"]), K.repeatOf(["RRULE:FREQ=MONTHLY"]), K.repeatOf(["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"]),
  ], ["daily", "weekdays", "weekly", "weekly", "none", "custom", "custom", "custom", "custom"]);
  eq("repeat: words", [K.repeatWords("daily"), K.repeatWords("weekdays"), K.repeatWords("weekly", "2026-11-24"), K.repeatWords("none")],
    ["Every day", "Every weekday (Mon–Fri)", "Every week on Tuesday", "Doesn't repeat"]);
  eq("All events from one day: the series keeps its first day, moved as far as this day was", [
    K.seriesForm({ ...base, date: "2026-12-01" }, { seriesDate: "2026-11-03", shift: 0 }).date,
    K.seriesForm({ ...base, date: "2026-12-02" }, { seriesDate: "2026-11-03", shift: 1 }).date,
    K.seriesForm({ title: "x", allDay: true, date: "2026-12-01", endDate: "2026-12-02" }, { seriesDate: "2026-11-03" }).endDate,
  ], ["2026-11-03", "2026-11-04", "2026-11-04"]);
  const day = K.normEvent({ id: "s1_20261124T170000Z", recurringEventId: "s1", summary: "Standup", start: { dateTime: "2026-11-24T09:00:00-08:00" }, end: { dateTime: "2026-11-24T09:15:00-08:00" } });
  const made = K.normEvent({ id: "s1", recurrence: ["RRULE:FREQ=DAILY"], summary: "Standup", start: { dateTime: "2026-11-24T09:00:00-08:00" }, end: { dateTime: "2026-11-24T09:15:00-08:00" } });
  eq("a day of a series knows its series; a series made here knows its rule", [day.series, day.repeat, made.series, made.repeat], ["s1", null, "s1", "daily"]);
  eq("the email's invite line says it repeats", /every weekday/.test(K.inviteHtml({ ...made, repeat: "weekdays", meet: null }, "America/Los_Angeles")), true);
  const ics = K.inviteIcs({ id: "s2", iCalUID: "s2@google.com", summary: "Late call", recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"], organizer: { email: "me@example.com" },
    start: { dateTime: "2026-11-25T01:00:00Z", timeZone: "America/Los_Angeles" }, end: { dateTime: "2026-11-25T01:30:00Z", timeZone: "America/Los_Angeles" } }, { now: 0 });
  eq("invite.ics: a repeating event carries its rule and its zone's wall clock", [
    /\r\nDTSTART;TZID=America\/Los_Angeles:20261124T170000\r\n/.test(ics), /\r\nDTEND;TZID=America\/Los_Angeles:20261124T173000\r\n/.test(ics), /\r\nRRULE:FREQ=WEEKLY;BYDAY=TU\r\n/.test(ics),
  ], [true, true, true]);
  const once = K.inviteIcs({ id: "s3", summary: "Once", start: { dateTime: "2026-11-25T01:00:00Z", timeZone: "America/Los_Angeles" }, end: { dateTime: "2026-11-25T01:30:00Z" } }, { now: 0 });
  eq("invite.ics: a one-off keeps UTC times and no rule", [/DTSTART:20261125T010000Z/.test(once), /RRULE/.test(once)], [true, false]);
  eq("All events goes on the series; one day never carries a rule", [/eventId = series;/.test(calLib), /form\.instance\) form = \{ \.\.\.form, repeat: undefined \}/.test(calLib)], [true, true]);
}

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\ncalendar: all passed");
