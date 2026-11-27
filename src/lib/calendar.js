
import { parseAddresses } from "./mailbox.js";

export const DAY = 86400000;
export const OS_SOURCE = "events";

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / DAY);

export const inviteTitle = (subject) => String(subject || "").replace(/^\s*((re|fwd?|aw|tr)\s*:\s*)+/i, "").trim();

export function inviteGuests({ to, cc, bcc } = {}, mine = []) {
  const me = new Set(mine.map((e) => String(e).toLowerCase()));
  const seen = new Set();
  const out = [];
  for (const a of [to, cc, bcc].flatMap((h) => parseAddresses(h || ""))) {
    if (!a.email || me.has(a.email) || seen.has(a.email)) continue;
    seen.add(a.email);
    out.push(a.name ? { email: a.email, name: a.name } : { email: a.email });
  }
  return out;
}

export function defaultSlot(now = Date.now(), at = null) {
  const s = at ? new Date(at) : new Date(now + 15 * 60000);
  if (!at) { s.setSeconds(0, 0); s.setMinutes(s.getMinutes() <= 30 ? 30 : 60); }
  return { date: ymd(s), start: `${pad(s.getHours())}:${pad(s.getMinutes())}`, minutes: 30 };
}
export const addMinutes = (hhmm, n) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  const t = Math.min(24 * 60 - 1, Math.max(0, h * 60 + m + n));
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
};

export function eventBody(form, { requestId } = {}) {
  const title = String(form.title || "").trim();
  if (!title) return { error: "Give it a title." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date || "")) return { error: "Pick a date." };
  const body = { summary: title.slice(0, 300) };
  if (form.allDay) {
    const last = form.endDate && form.endDate >= form.date ? form.endDate : form.date;
    body.start = { date: form.date };
    body.end = { date: addDays(last, 1) };
  } else {
    if (!/^\d{2}:\d{2}$/.test(form.start || "") || !/^\d{2}:\d{2}$/.test(form.end || "")) return { error: "Pick a start and an end time." };
    const endDate = form.endDate && form.endDate >= form.date ? form.endDate : form.date;
    if (endDate === form.date && form.end <= form.start) return { error: "It ends before it starts." };
    const tz = form.timeZone || "America/Los_Angeles";
    body.start = { dateTime: `${form.date}T${form.start}:00`, timeZone: tz };
    body.end = { dateTime: `${endDate}T${form.end}:00`, timeZone: tz };
  }
  body.location = String(form.location || "").trim();
  body.description = String(form.description || "").trim();
  const bad = (form.guests || []).filter((g) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(g.email || ""));
  if (bad.length) return { error: `Not an email address: ${bad.map((g) => g.email || "(blank)").join(", ")}` };
  body.attendees = (form.guests || []).map((g) => ({ email: g.email, ...(g.name ? { displayName: g.name } : {}), ...(g.answer ? { responseStatus: g.answer } : {}) }));
  if (REPEAT_RULE[form.repeat]) {
    if (form.repeat === "weekdays" && [0, 6].includes(parseYmd(form.date).getDay())) return { error: "Every weekday starts on a weekday — pick a Monday to Friday date." };
    body.recurrence = [repeatRule(form.repeat, form.date)];
  }
  if (form.meet && !form.hasMeet) body.conferenceData = { createRequest: { requestId: requestId || `tenplus-${Date.now().toString(36)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } };
  return { body };
}

const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const WEEKDAYS = "MO,TU,WE,TH,FR";
const REPEAT_RULE = { daily: true, weekdays: true, weekly: true };
export const REPEATS = ["none", "daily", "weekdays", "weekly"];
export function repeatRule(repeat, date) {
  if (repeat === "daily") return "RRULE:FREQ=DAILY";
  if (repeat === "weekdays") return `RRULE:FREQ=WEEKLY;BYDAY=${WEEKDAYS}`;
  if (repeat === "weekly") return `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[parseYmd(date).getDay()]}`;
  return null;
}
export function repeatOf(recurrence) {
  const rule = [].concat(recurrence || []).find((l) => /^RRULE:/i.test(String(l)));
  if (!rule) return "none";
  const p = Object.fromEntries(String(rule).slice(6).split(";").map((kv) => kv.split("=")).map(([k, v]) => [String(k).toUpperCase(), String(v || "").toUpperCase()]));
  const extra = Object.keys(p).filter((k) => !["FREQ", "BYDAY", "WKST"].includes(k));
  if (extra.length) return "custom";
  if (p.FREQ === "DAILY" && !p.BYDAY) return "daily";
  if (p.FREQ === "WEEKLY" && p.BYDAY === WEEKDAYS) return "weekdays";
  if (p.FREQ === "WEEKLY" && (!p.BYDAY || BYDAY.includes(p.BYDAY))) return "weekly";
  return "custom";
}
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function repeatWords(repeat, date) {
  if (repeat === "daily") return "Every day";
  if (repeat === "weekdays") return "Every weekday (Mon–Fri)";
  if (repeat === "weekly") return date ? `Every week on ${DAY_NAMES[parseYmd(date).getDay()]}` : "Every week";
  if (repeat === "custom") return "Repeats (set in Google Calendar)";
  return "Doesn't repeat";
}
export function seriesForm(form, { seriesDate, shift = 0 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(seriesDate || "")) return form;
  const date = addDays(seriesDate, shift);
  const span = form.endDate && form.endDate > form.date ? daysBetween(form.date, form.endDate) : 0;
  return { ...form, date, endDate: span ? addDays(date, span) : undefined };
}

export function meetLink(g) {
  if (g?.hangoutLink) return g.hangoutLink;
  const v = (g?.conferenceData?.entryPoints || []).find((e) => e.entryPointType === "video");
  return v?.uri || null;
}

export function normEvent(g, cal = {}, mine = []) {
  const me = new Set(mine.map((e) => String(e).toLowerCase()));
  const allDay = !!g.start?.date;
  const self = (g.attendees || []).find((a) => a.self || me.has(String(a.email || "").toLowerCase()));
  const p = g.extendedProperties?.private || {};
  const out = {
    id: g.id, calendarId: cal.id || "primary", calendar: cal.name || "", color: cal.color || null,
    title: g.summary || "(no title)", allDay,
    location: g.location || "", description: String(g.description || "").slice(0, 4000),
    meet: meetLink(g), link: g.htmlLink || null, status: g.status || "confirmed",
    organizer: g.organizer?.displayName || g.organizer?.email || "",
    mine: !!(g.organizer?.self || me.has(String(g.organizer?.email || "").toLowerCase()) || (cal.primary && !g.organizer)),
    editable: !!cal.writable,
    myAnswer: self?.responseStatus || null,
    guests: (g.attendees || []).filter((a) => !a.resource).map((a) => ({ email: a.email, name: a.displayName || "", answer: a.responseStatus || "needsAction", self: !!(a.self || me.has(String(a.email || "").toLowerCase())), organizer: !!a.organizer })),
    osEventId: p.tenplus_source === OS_SOURCE ? p.tenplus_event_id || null : null,
    series: g.recurringEventId || (g.recurrence ? g.id : null),
    repeat: g.recurrence ? repeatOf(g.recurrence) : null,
  };
  if (allDay) { out.date = g.start.date; out.last = addDays(g.end?.date || addDays(g.start.date, 1), -1); if (out.last < out.date) out.last = out.date; }
  else { out.start = new Date(g.start?.dateTime).getTime(); out.end = new Date(g.end?.dateTime || g.start?.dateTime).getTime(); }
  return out;
}

export const osEventsToSync = (events = []) => events.filter((e) => e && e.id && e.event_date && e.status !== "cancelled");

export function osEventBody(e) {
  const last = e.end_date && e.end_date >= e.event_date ? e.end_date : e.event_date;
  const status = { consideration: "Considering", scheduled: "Budgeted", confirmed: "Confirmed", completed: "Completed" }[e.status] || "";
  return {
    summary: `${e.name || "Event"}${e.status === "consideration" ? " (considering)" : ""}`,
    start: { date: String(e.event_date).slice(0, 10) },
    end: { date: addDays(last, 1) },
    location: e.location || "",
    description: `TenPlus event${status ? ` · ${status}` : ""} — from the OS (Sales & Marketing › Events). Change it there; this copy follows.`,
    transparency: "transparent",
    extendedProperties: { private: { tenplus_source: OS_SOURCE, tenplus_event_id: String(e.id) } },
  };
}
export function osEventView(e) {
  const b = osEventBody(e);
  return { id: `os:${e.id}`, os: true, osEventId: String(e.id), calendarId: "os", calendar: "TenPlus Events", title: b.summary, allDay: true,
    date: b.start.date, last: addDays(b.end.date, -1), location: e.location || "", description: "", status: e.status || "", guests: [], mine: true, editable: false };
}

const same = (a, b) => a.summary === b.summary && a.start.date === b.start.date && a.end.date === b.end.date
  && (a.location || "") === (b.location || "") && (a.description || "") === (b.description || "") && (a.transparency || "opaque") === (b.transparency || "opaque");

export function planOsSync(osEvents = [], googleEvents = []) {
  const want = new Map(osEventsToSync(osEvents).map((e) => [String(e.id), osEventBody(e)]));
  const have = new Map();
  const remove = [];
  for (const g of googleEvents) {
    if (g.status === "cancelled") continue;
    const id = g.extendedProperties?.private?.tenplus_event_id;
    if (!id || !want.has(id) || have.has(id)) { remove.push(g.id); continue; }
    have.set(id, g);
  }
  const insert = [], update = [];
  for (const [id, body] of want) {
    const g = have.get(id);
    if (!g) insert.push(body);
    else if (!same(body, { ...g, start: { date: g.start?.date }, end: { date: g.end?.date } })) update.push({ id: g.id, body });
  }
  return { insert, update, remove };
}

export function weekDays(anchor) {
  const d = parseYmd(anchor);
  const start = ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
export function monthDays(anchor) {
  const d = parseYmd(anchor);
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const start = ymd(new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay()));
  const lastOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const weeks = Math.ceil((first.getDay() + lastOfMonth.getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}
export function rangeFor(days) {
  return { timeMin: parseYmd(days[0]).toISOString(), timeMax: parseYmd(addDays(days[days.length - 1], 1)).toISOString() };
}
export function shiftAnchor(anchor, view, dir) {
  if (view === "week") return addDays(anchor, 7 * dir);
  const d = parseYmd(anchor);
  return ymd(new Date(d.getFullYear(), d.getMonth() + dir, 1));
}

export function onDay(ev, day) {
  if (ev.allDay) return ev.date <= day && ev.last >= day;
  const s = parseYmd(day).getTime(), e = parseYmd(addDays(day, 1)).getTime();
  return ev.start < e && (ev.end > s || ev.start >= s);
}
export const inAllDayLane = (ev) => ev.allDay || ev.end - ev.start >= DAY;

export function allDayBars(events, days) {
  const first = days[0], last = days[days.length - 1];
  const bars = events.filter(inAllDayLane).map((ev) => {
    const a = ev.allDay ? ev.date : ymd(ev.start);
    const b = ev.allDay ? ev.last : ymd(ev.end - 1);
    if (b < first || a > last) return null;
    const s = a < first ? first : a, e = b > last ? last : b;
    return { ev, col: daysBetween(first, s), span: daysBetween(s, e) + 1, clipStart: a < first, clipEnd: b > last };
  }).filter(Boolean).sort((x, y) => x.col - y.col || y.span - x.span || x.ev.title.localeCompare(y.ev.title));
  const rows = [];
  for (const bar of bars) {
    let r = rows.findIndex((end) => end <= bar.col);
    if (r < 0) { r = rows.length; rows.push(0); }
    rows[r] = bar.col + bar.span;
    bar.row = r;
  }
  return bars;
}

export function dayLayout(events, day) {
  const s0 = parseYmd(day).getTime(), s1 = parseYmd(addDays(day, 1)).getTime();
  const items = events.filter((ev) => !inAllDayLane(ev) && onDay(ev, day)).map((ev) => {
    const a = Math.max(ev.start, s0), b = Math.min(Math.max(ev.end, ev.start + 15 * 60000), s1);
    return { ev, top: Math.round((a - s0) / 60000), height: Math.max(15, Math.round((b - a) / 60000)) };
  }).sort((x, y) => x.top - y.top || y.height - x.height);
  let cluster = [], clusterEnd = -1;
  const flush = () => { const n = Math.max(...cluster.map((c) => c.col)) + 1; cluster.forEach((c) => { c.cols = n; }); cluster = []; };
  for (const it of items) {
    if (cluster.length && it.top >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.top + c.height > it.top).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    it.col = col;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.top + it.height);
  }
  if (cluster.length) flush();
  return items;
}

const tzShort = (timeZone) => {
  try { return new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || ""; } catch { return ""; }
};
const hm = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "");
const dayWords = (d) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function whenText(ev, timeZone) {
  if (ev.allDay) {
    const a = parseYmd(ev.date), b = parseYmd(ev.last || ev.date);
    return ev.last && ev.last !== ev.date ? `${dayWords(a)} – ${dayWords(b)} · all day` : `${dayWords(a)} · all day`;
  }
  const a = new Date(ev.start), b = new Date(ev.end);
  const tz = timeZone ? ` ${tzShort(timeZone)}` : "";
  if (ymd(a) !== ymd(b)) return `${dayWords(a)}, ${hm(a)} – ${dayWords(b)}, ${hm(b)}${tz}`;
  const ampmA = a.getHours() < 12, ampmB = b.getHours() < 12;
  const startTxt = ampmA === ampmB ? hm(a).replace(/\s?(AM|PM)$/, "") : hm(a);
  return `${dayWords(a)} · ${startTxt} – ${hm(b)}${tz}`;
}

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function inviteHtml(ev, timeZone) {
  const rep = ev.repeat && ev.repeat !== "none" ? ` · ${repeatWords(ev.repeat, ev.allDay ? ev.date : ymd(ev.start)).replace(/^Every/, "every")}` : "";
  const lines = [`<b>${esc(ev.title)}</b> — ${esc(whenText(ev, timeZone))}${esc(rep)}`];
  if (ev.meet) lines.push(`Google Meet: <a href="${esc(ev.meet)}">${esc(ev.meet.replace(/^https?:\/\//, ""))}</a>`);
  if (ev.location) lines.push(esc(ev.location));
  return `<div>${lines.join("<br>")}</div><div><br></div>`;
}

export const INVITE_FILE = "invite.ics";
const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsParam = (s) => String(s || "").replace(/["\r\n]/g, "").replace(/[;:,]/g, " ").trim();
const icsUtc = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function icsLocal(d, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}`;
}
function icsFold(line) {
  const enc = new TextEncoder();
  const out = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}
export function inviteIcs(g, { organizerName = "", now = Date.now() } = {}) {
  if (!g || !g.start) return "";
  const org = g.organizer?.email || g.creator?.email || "";
  const meet = meetLink(g);
  const rules = [].concat(g.recurrence || []).filter((l) => /^(RRULE|EXDATE|RDATE)[:;]/i.test(String(l)));
  const tz = rules.length && g.start.timeZone ? g.start.timeZone : null;
  const when = g.start.date
    ? [`DTSTART;VALUE=DATE:${g.start.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${String(g.end?.date || addDays(g.start.date, 1)).replace(/-/g, "")}`]
    : tz
      ? [`DTSTART;TZID=${tz}:${icsLocal(g.start.dateTime, tz)}`, `DTEND;TZID=${(g.end?.timeZone || tz)}:${icsLocal(g.end?.dateTime || g.start.dateTime, g.end?.timeZone || tz)}`]
      : [`DTSTART:${icsUtc(g.start.dateTime)}`, `DTEND:${icsUtc(g.end?.dateTime || g.start.dateTime)}`];
  const person = (a, stat) => `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=${stat};RSVP=${stat === "ACCEPTED" ? "FALSE" : "TRUE"}${a.displayName ? `;CN=${icsParam(a.displayName)}` : ""}:mailto:${a.email}`;
  const guests = (g.attendees || []).filter((a) => a.email && !a.resource && String(a.email).toLowerCase() !== org.toLowerCase());
  const desc = [g.description || "", meet ? `Join with Google Meet: ${meet}` : ""].filter(Boolean).join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//TenPlus//TenPlus OS//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    ...when,
    ...rules,
    `DTSTAMP:${icsUtc(now)}`,
    org ? `ORGANIZER${organizerName ? `;CN=${icsParam(organizerName)}` : ""}:mailto:${org}` : null,
    `UID:${g.iCalUID || `${g.id}@google.com`}`,
    org ? person({ email: org, displayName: organizerName }, "ACCEPTED") : null,
    ...guests.map((a) => person(a, "NEEDS-ACTION")),
    meet ? `X-GOOGLE-CONFERENCE:${meet}` : null,
    g.created ? `CREATED:${icsUtc(g.created)}` : null,
    desc ? `DESCRIPTION:${icsText(desc)}` : null,
    g.updated ? `LAST-MODIFIED:${icsUtc(g.updated)}` : null,
    `LOCATION:${icsText(g.location || "")}`,
    `SEQUENCE:${Number(g.sequence) || 0}`,
    "STATUS:CONFIRMED",
    `SUMMARY:${icsText(g.summary || "")}`,
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter((l) => l !== null);
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

export const startPassed = (form, now = Date.now()) => !!form && !form.allDay && /^\d{4}-\d{2}-\d{2}$/.test(form.date || "") && /^\d{2}:\d{2}$/.test(form.start || "")
  && new Date(`${form.date}T${form.start}:00`).getTime() < now;

export const ANSWERS = { accepted: "Going", tentative: "Maybe", declined: "Not going", needsAction: "No answer yet" };

export function headline(all = [], { now = Date.now(), days = [] } = {}) {
  const today = ymd(now);
  const todays = all.filter((e) => onDay(e, today));
  const next = all.filter((e) => !e.allDay && e.end > now && e.myAnswer !== "declined").sort((a, b) => a.start - b.start)[0] || null;
  const meetings = all.filter((e) => !e.os && !e.allDay && days.some((d) => onDay(e, d))).length;
  return { today, todays, next, meetings };
}

export const SOON_MIN = 15;
export function upcoming(all = [], { now = Date.now(), hours = 3 } = {}) {
  const until = now + hours * 3600000;
  return all
    .filter((e) => !inAllDayLane(e) && e.myAnswer !== "declined" && e.end > now && e.start < until)
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((ev) => {
      const mins = Math.ceil((ev.start - now) / 60000);
      return { ev, mins, state: ev.start <= now ? "now" : mins <= SOON_MIN ? "soon" : "later" };
    });
}


export function doneText(ev, how) {
  if (how?.changed) return "Event updated";
  if (how?.invited) return `Created — invites sent to ${how.invited} ${how.invited === 1 ? "guest" : "guests"}${ev?.meet ? " with a Meet link" : ""}`;
  return `Created${ev?.meet ? " with a Meet link" : ""}`;
}

export const shiftView = (anchor, view, dir) => (view === "day" ? addDays(anchor, dir) : shiftAnchor(anchor, view, dir));

export const GROUP_MAX = 10;
export const GROUP_IDS_MAX = 20;
const lc = (s) => String(s || "").trim().toLowerCase();

export function normGroups(raw) {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v || "[]"); } catch { v = []; } }
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const g of v) {
    const name = String(g?.name || "").trim().slice(0, 40);
    if (!name || out.some((x) => lc(x.name) === lc(name))) continue;
    const ids = [];
    for (const id of [].concat(g.ids || [])) {
      const s = String(id || "").trim();
      if (s && s.length <= 200 && !ids.some((x) => lc(x) === lc(s))) ids.push(s);
    }
    out.push({ name, ids: ids.slice(0, GROUP_IDS_MAX), shown: g.shown !== false, color: typeof g.color === "string" && /^#[0-9a-f]{3,8}$/i.test(g.color) ? g.color : null });
    if (out.length >= GROUP_MAX) break;
  }
  return out;
}

export const BADGE_MIN = 30;
export function soonCount(all = [], { now = Date.now(), minutes = BADGE_MIN } = {}) {
  const until = now + minutes * 60000;
  return all.filter((e) => !e.os && !inAllDayLane(e) && e.myAnswer !== "declined" && e.start > now && e.start <= until).length;
}
export function ownCalendars(calendars = [], groups = []) {
  const inGroup = new Set(normGroups(groups).flatMap((g) => g.ids.map(lc)));
  return calendars.filter((c) => c?.id && (c.primary || (c.writable && !c.added && !c.group && !inGroup.has(lc(c.id)))));
}

export function setGroup(groups, name, patch = {}, { remove = false } = {}) {
  const list = normGroups(groups);
  const i = list.findIndex((g) => lc(g.name) === lc(name));
  if (remove) return i < 0 ? list : list.filter((_, j) => j !== i);
  const base = i < 0 ? { name: String(name || "").trim(), ids: [], shown: true, color: null } : list[i];
  const next = { ...base, ...(patch.ids ? { ids: patch.ids } : {}), ...(patch.shown != null ? { shown: !!patch.shown } : {}), ...(patch.color !== undefined ? { color: patch.color } : {}) };
  return normGroups(i < 0 ? [...list, next] : list.map((g, j) => (j === i ? next : g)));
}

export function withGroups(calendars = [], groups = []) {
  let list = calendars.map((c) => ({ ...c }));
  for (const g of normGroups(groups)) {
    const color = g.color || list.find((c) => g.ids.some((id) => lc(id) === lc(c.id)))?.color || null;
    for (const id of g.ids) {
      const at = list.findIndex((c) => lc(c.id) === lc(id));
      if (at >= 0 && list[at].primary) continue;
      if (at >= 0 && list[at].group) continue;
      if (at >= 0) list[at] = { ...list[at], group: g.name, color: color || list[at].color };
      else list.push({ id, name: id, color, primary: false, writable: false, shown: true, added: false, group: g.name });
    }
  }
  return list;
}

export function isCalShown(c, shown = {}, groups = []) {
  if (c.group) {
    const g = normGroups(groups).find((x) => lc(x.name) === lc(c.group));
    return (g ? g.shown : true) && (shown[c.id] ?? true);
  }
  return shown[c.id] ?? c.shown;
}

export function calendarRows(calendars = [], groups = []) {
  const gs = normGroups(groups);
  const rows = [];
  const seen = new Set();
  for (const c of calendars) {
    if (!c.group) { rows.push({ kind: "cal", cal: c }); continue; }
    const key = lc(c.group);
    if (seen.has(key)) continue;
    seen.add(key);
    const group = gs.find((g) => lc(g.name) === key) || { name: c.group, ids: [], shown: true, color: null };
    const members = calendars.filter((x) => lc(x.group) === key);
    rows.push({ kind: "group", group: { ...group, color: group.color || members[0]?.color || null }, members });
  }
  return rows;
}

export const SNAP_MIN = 15;
export const canMove = (ev) => !!(ev && !ev.os && ev.mine && ev.editable);

export function moveTimed(ev, day, startMin) {
  const len = Math.max(0, (ev.end || ev.start) - ev.start);
  const m = Math.max(0, Math.min(24 * 60 - SNAP_MIN, Math.round(startMin / SNAP_MIN) * SNAP_MIN));
  const d = parseYmd(day);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return { start: d.getTime(), end: d.getTime() + len };
}
export function shiftTimed(ev, days) {
  const a = new Date(ev.start);
  return moveTimed(ev, addDays(ymd(a), days), a.getHours() * 60 + a.getMinutes());
}
export const shiftAllDay = (ev, days) => ({ date: addDays(ev.date, days), last: addDays(ev.last || ev.date, days) });

export function moveBody(ev, to, timeZone) {
  if (ev.allDay) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to?.date || "") || to.date === ev.date) return null;
    const last = to.last && to.last >= to.date ? to.last : to.date;
    return { start: { date: to.date }, end: { date: addDays(last, 1) } };
  }
  if (!Number.isFinite(to?.start) || !Number.isFinite(to?.end) || to.end < to.start) return null;
  if (to.start === ev.start) return null;
  const tz = timeZone || "America/Los_Angeles";
  return { start: { dateTime: new Date(to.start).toISOString(), timeZone: tz }, end: { dateTime: new Date(to.end).toISOString(), timeZone: tz } };
}
export const otherGuests = (ev) => (ev?.guests || []).filter((g) => !g.self && !g.organizer);
export const movedEvent = (ev, to) => (ev.allDay ? { ...ev, date: to.date, last: to.last || to.date } : { ...ev, start: to.start, end: to.end });

export const CLAUDE_MEETINGS_URL = "https://claude.ai/meetings";
export const isGoogleMeet = (url) => /^https:\/\/meet\.google\.com\//i.test(String(url || ""));
export const claudeCanJoin = (ev, now = Date.now()) =>
  !!(ev && !ev.os && !ev.allDay && isGoogleMeet(ev.meet) && Number.isFinite(ev.end) && ev.end > now && ev.myAnswer !== "declined");

export const canAddMeet = (ev, now = Date.now()) =>
  !!(ev && !ev.os && ev.mine && ev.editable && !ev.allDay && !ev.meet && Number.isFinite(ev.end) && ev.end > now);
export const claudeAddable = (ev, now = Date.now()) => claudeCanJoin(ev, now) || canAddMeet(ev, now);
export const addMeetBody = (requestId) => ({ conferenceData: { createRequest: { requestId: requestId || `tenplus-${Date.now().toString(36)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } });
