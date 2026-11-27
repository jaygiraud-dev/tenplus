import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mailCall } from "../../lib/mailApi";
import { ANSWERS, isCalShown, setGroup, calendarRows, CLAUDE_MEETINGS_URL } from "../../lib/calendar";
import { cachedCalBoot, putCalBoot, tickedCals, cachedCalEvents, putCalEvents, calEventsCall } from "../../lib/mailCache";

export const SHOWN_KEY = "tenplus_cal_shown";
const REFRESH = 120000;

export const loadPref = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
export const keepPref = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {  } };

export default function useCalendar({ C, days, notify, active = true }) {
  const [boot, setBoot] = useState(cachedCalBoot);
  const [bootErr, setBootErr] = useState("");
  const [shown, setShown] = useState(() => loadPref(SHOWN_KEY, {}));
  const [data, setData] = useState(() => { const b = cachedCalBoot(); return b ? cachedCalEvents(days, tickedCals(b, loadPref(SHOWN_KEY, {}))) : null; });
  const [loadErr, setLoadErr] = useState("");
  const seq = useRef(0);

  useEffect(() => keepPref(SHOWN_KEY, shown), [shown]);

  const loadBoot = useCallback(() => mailCall("cal_boot").then((b) => {
    setBoot(putCalBoot(b));
    if (b.osSync?.added || b.osSync?.removed) notify?.(`Events on your Google Calendar: ${b.osSync.added} added${b.osSync.removed ? `, ${b.osSync.removed} removed` : ""}`);
  }).catch((e) => setBootErr(e.message)), [notify]);
  const booted = useRef(false);
  useEffect(() => { if (active && !booted.current) { booted.current = true; loadBoot(); } }, [active, loadBoot]);

  const isShown = useCallback((c) => isCalShown(c, shown, boot?.groups), [shown, boot]);
  const rows = useMemo(() => calendarRows(boot?.calendars || [], boot?.groups || []), [boot]);
  const showOs = shown.os ?? true;
  const cals = useMemo(() => (boot?.calendars || []).filter(isShown), [boot, isShown]);
  const span = days[0] + "|" + days[days.length - 1];

  const loadEvents = useCallback(async () => {
    if (!boot) return;
    const my = ++seq.current;
    setLoadErr("");
    try {
      const d = await calEventsCall(days, cals);
      if (my === seq.current) setData(putCalEvents(days, cals, { ...d, key: span }));
    } catch (e) { if (my === seq.current) setLoadErr(e.message); }
  }, [boot, cals, span]); // eslint-disable-line react-hooks/exhaustive-deps -- `span` stands for `days`
  useEffect(() => { if (active) loadEvents(); }, [loadEvents, active]);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => { if (document.visibilityState === "visible") loadEvents(); }, REFRESH);
    return () => clearInterval(id);
  }, [loadEvents, active]);

  const violet = C.violetDot;
  const all = useMemo(() => [...(data?.events || []), ...(showOs ? data?.os || [] : [])].map((e) => (e.os ? { ...e, color: violet } : e)), [data, showOs, violet]);
  const tz = boot?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  const rsvp = async (ev, response) => {
    try {
      await mailCall("cal_rsvp", { calendarId: ev.calendarId, eventId: ev.id, response });
      notify?.(`Answered: ${ANSWERS[response]}`);
      loadEvents();
      return { ...ev, myAnswer: response };
    } catch (e) { notify?.(e.message, "rose"); return null; }
  };
  const addClaude = async (ev) => {
    if (ev.meet) { window.open(CLAUDE_MEETINGS_URL, "_blank", "noopener"); return ev; }
    const w = window.open("", "_blank");
    try {
      const r = await mailCall("cal_add_meet", { calendarId: ev.calendarId, eventId: ev.id });
      const out = { ...ev, meet: r.event?.meet || null, link: r.event?.link || ev.link };
      if (w && out.meet) { w.opener = null; w.location.href = CLAUDE_MEETINGS_URL; } else w?.close();
      notify?.("Meet link added — in Claude Meetings, pick this meeting and press Add");
      loadEvents();
      return out;
    } catch (e) { w?.close(); notify?.(`Couldn't add a Meet link: ${e.message}`, "rose"); return null; }
  };
  const toggle = (id, on) => setShown((s) => ({ ...s, [id]: on }));
  const addCalendar = async (address) => {
    const id = String(address || "").trim();
    if (!id) return false;
    try { await mailCall("cal_calendar_add", { id }); setShown((s) => ({ ...s, [id]: true })); await loadBoot(); return true; }
    catch (e) { notify?.(e.message, "rose"); return false; }
  };
  const removeCalendar = async (id) => {
    try { await mailCall("cal_calendar_remove", { id }); await loadBoot(); } catch (e) { notify?.(e.message, "rose"); }
  };
  const saveGroup = async (name, patch, fail) => {
    const before = boot;
    if (patch.shown != null) setBoot((b) => putCalBoot({ ...b, groups: setGroup(b?.groups, name, patch) }));
    try { await mailCall("cal_group_set", { name, ...patch }); if (patch.ids) await loadBoot(); return true; }
    catch (e) { if (patch.shown != null) setBoot(putCalBoot(before)); notify?.(fail ? `${fail}: ${e.message}` : e.message, "rose"); return false; }
  };
  const toggleGroup = (name, on) => saveGroup(name, { shown: on });
  const addToGroup = (group, address) => {
    const id = String(address || "").trim();
    if (!id) return Promise.resolve(false);
    setShown((s) => ({ ...s, [id]: true }));
    return saveGroup(group.name, { ids: [...group.ids, id] }, "Couldn't add it");
  };
  const removeFromGroup = (group, id) => saveGroup(group.name, { ids: group.ids.filter((x) => x.toLowerCase() !== id.toLowerCase()) }, "Couldn't remove it");

  const setOsSync = async (on) => {
    setBoot((b) => ({ ...b, osEvents: on }));
    try {
      const r = await mailCall("cal_os_events", { on });
      notify?.(on ? `The OS's Events are on your Google Calendar${r.added ? ` — ${r.added} added` : ""}` : `The OS's Events are off your Google Calendar${r.removed ? ` — ${r.removed} removed` : ""}`);
    } catch (e) { setBoot((b) => ({ ...b, osEvents: !on })); notify?.(e.message, "rose"); }
  };

  return { boot, bootErr, data, loadErr, all, cals, rows, isShown, showOs, tz, loadEvents, rsvp, addClaude, toggle, toggleGroup, addToGroup, removeFromGroup, addCalendar, removeCalendar, setOsSync };
}
