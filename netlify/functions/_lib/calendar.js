
const { google } = require("googleapis");
const K = require("../../../src/lib/calendar.js");

const calendarApi = (auth) => google.calendar({ version: "v3", auth });
const isScope = (err) => {
  const s = err?.code || err?.response?.status;
  const m = String(err?.errors?.[0]?.message || err?.message || "");
  return s === 403 && /insufficient|scope|permission/i.test(m);
};

async function getSetting(sb, key) {
  return (await sb.from("settings").select("value").eq("key", key).maybeSingle()).data?.value ?? null;
}
async function putSetting(sb, key, value) {
  const { error } = await sb.from("settings").upsert({ key, value: String(value), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}
async function extras(sb, account) {
  try { const v = JSON.parse(await getSetting(sb, `cal_extra_${account}`) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
async function groups(sb, account) {
  return K.normGroups(await getSetting(sb, `cal_groups_${account}`));
}
const osSyncOn = async (sb, account) => (await getSetting(sb, `cal_os_events_${account}`)) === "on";

async function calendars(sb, cal, account, email) {
  let list = null, listScope = true;
  try {
    const { data } = await cal.calendarList.list({ maxResults: 250, minAccessRole: "freeBusyReader" });
    list = (data.items || []).filter((c) => !c.deleted).map((c) => ({
      id: c.id, name: c.summaryOverride || c.summary || c.id, color: c.backgroundColor || null,
      primary: !!c.primary, timeZone: c.timeZone || null, writable: ["owner", "writer"].includes(c.accessRole), shown: c.primary || c.selected !== false, added: false,
    }));
  } catch (err) {
    if (!isScope(err)) throw err;
    listScope = false;
    list = [{ id: email || "primary", name: email || "Your calendar", color: null, primary: true, writable: true, shown: true, added: false }];
  }
  for (const id of await extras(sb, account)) {
    if (!list.some((c) => c.id.toLowerCase() === id.toLowerCase())) list.push({ id, name: id, color: null, primary: false, writable: false, shown: true, added: true });
    else list = list.map((c) => (c.id.toLowerCase() === id.toLowerCase() ? { ...c, added: true } : c));
  }
  list.sort((a, b) => (b.primary - a.primary) || a.name.localeCompare(b.name));
  const gs = await groups(sb, account);
  return { calendars: K.withGroups(list, gs), groups: gs, listScope };
}

async function events(cal, { calendars: cals, timeMin, timeMax, mine }) {
  const errors = {};
  const lists = await Promise.all(cals.slice(0, 20).map(async (c) => {
    try {
      const items = [];
      let pageToken;
      do {
        const { data } = await cal.events.list({ calendarId: c.id, timeMin, timeMax, singleEvents: true, orderBy: "startTime", maxResults: 250, pageToken });
        items.push(...(data.items || []));
        pageToken = data.nextPageToken;
      } while (pageToken && items.length < 1000);
      return items.filter((g) => g.status !== "cancelled").map((g) => K.normEvent(g, c, mine));
    } catch (err) {
      const s = err?.code || err?.response?.status;
      errors[c.id] = s === 404 || s === 403 ? "You can't see this calendar — ask its owner to share it with you." : String(err?.errors?.[0]?.message || err?.message || err).slice(0, 160);
      return [];
    }
  }));
  return { events: lists.flat(), errors };
}

async function create(cal, { form, sendInvites }) {
  const { body, error } = K.eventBody(form);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  const { data } = await cal.events.insert({
    calendarId: "primary", requestBody: body, conferenceDataVersion: 1,
    sendUpdates: sendInvites && body.attendees.length ? "all" : "none",
  });
  return data;
}

async function update(cal, { calendarId, eventId, form, sendInvites, series, shift = 0 }) {
  if (series) {
    const { data: master } = await cal.events.get({ calendarId: calendarId || "primary", eventId: series });
    const seriesDate = master.start?.date || String(master.start?.dateTime || "").slice(0, 10);
    form = K.seriesForm(form, { seriesDate, shift: Number(shift) || 0 });
    eventId = series;
  } else if (form.instance) form = { ...form, repeat: undefined };
  const { body, error } = K.eventBody(form);
  if (error) throw Object.assign(new Error(error), { status: 400 });
  const { data } = await cal.events.patch({
    calendarId: calendarId || "primary", eventId, requestBody: body, conferenceDataVersion: 1,
    sendUpdates: sendInvites && body.attendees.length ? "all" : "none",
  });
  return data;
}

async function seriesInfo(cal, { calendarId, seriesId }) {
  const { data } = await cal.events.get({ calendarId: calendarId || "primary", eventId: seriesId });
  return { repeat: K.repeatOf(data.recurrence), date: data.start?.date || String(data.start?.dateTime || "").slice(0, 10) };
}

async function move(cal, { calendarId, eventId, event, to, timeZone, sendInvites }) {
  const body = K.moveBody(event || {}, to, timeZone);
  if (!body) throw Object.assign(new Error("Nothing to move."), { status: 400 });
  const { data } = await cal.events.patch({
    calendarId: calendarId || "primary", eventId, requestBody: body,
    sendUpdates: sendInvites ? "all" : "none",
  });
  return data;
}

async function addMeet(cal, { calendarId, eventId }) {
  const { data } = await cal.events.patch({
    calendarId: calendarId || "primary", eventId, requestBody: K.addMeetBody(), conferenceDataVersion: 1, sendUpdates: "none",
  });
  return data;
}

async function remove(cal, { calendarId, eventId, sendInvites }) {
  await cal.events.delete({ calendarId: calendarId || "primary", eventId, sendUpdates: sendInvites ? "all" : "none" });
}

async function rsvp(cal, { calendarId, eventId, response, mine }) {
  const me = new Set(mine.map((e) => e.toLowerCase()));
  const { data: ev } = await cal.events.get({ calendarId: calendarId || "primary", eventId });
  const attendees = (ev.attendees || []).map((a) => (a.self || me.has(String(a.email).toLowerCase()) ? { ...a, responseStatus: response } : a));
  if (!attendees.some((a) => a.responseStatus === response && (a.self || me.has(String(a.email).toLowerCase())))) throw Object.assign(new Error("You aren't on this event's guest list."), { status: 409 });
  const { data } = await cal.events.patch({ calendarId: calendarId || "primary", eventId, sendUpdates: "all", requestBody: { attendees } });
  return data;
}

async function syncOsEvents(sb, cal, { on = true } = {}) {
  let os = [];
  if (on) {
    const { data, error } = await sb.from("events").select("id,name,event_date,end_date,location,status");
    if (error) throw new Error(error.message);
    os = data || [];
  }
  const have = [];
  let pageToken;
  do {
    const { data } = await cal.events.list({ calendarId: "primary", privateExtendedProperty: `tenplus_source=${K.OS_SOURCE}`, maxResults: 250, showDeleted: false, pageToken });
    have.push(...(data.items || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  const plan = K.planOsSync(os, have);
  const out = { added: 0, changed: 0, removed: 0, errors: 0 };
  const run = async (fn, key) => { try { await fn(); out[key]++; } catch (err) { out.errors++; console.error("calendar os sync:", err?.message || err); } };
  await Promise.all([
    ...plan.insert.map((b) => run(() => cal.events.insert({ calendarId: "primary", requestBody: b, sendUpdates: "none" }), "added")),
    ...plan.update.map((u) => run(() => cal.events.patch({ calendarId: "primary", eventId: u.id, requestBody: u.body, sendUpdates: "none" }), "changed")),
    ...plan.remove.map((id) => run(() => cal.events.delete({ calendarId: "primary", eventId: id, sendUpdates: "none" }), "removed")),
  ]);
  return out;
}

async function osEvents(sb, { from, to }) {
  const { data, error } = await sb.from("events").select("id,name,event_date,end_date,location,status").lte("event_date", to);
  if (error) throw new Error(error.message);
  return K.osEventsToSync(data || []).filter((e) => (e.end_date || e.event_date) >= from).map(K.osEventView);
}

module.exports = { calendarApi, calendars, events, create, update, seriesInfo, move, addMeet, remove, rsvp, syncOsEvents, osEvents, osSyncOn, extras, groups, putSetting, isScope };
