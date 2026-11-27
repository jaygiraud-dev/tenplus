import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../ui";
import { mailCall } from "../../lib/mailApi";
import { parseAddresses } from "../../lib/mailbox";
import { addMinutes, daysBetween, eventBody, repeatWords, startPassed, ymd } from "../../lib/calendar";
import AddressInput from "./AddressInput";

export default function CalendarEventForm({ C, init, event, timeZone, onDone, onClose, onDeleted, sheet, inEmail = false }) {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";
  const [f, setF] = useState(() => ({ allDay: false, meet: true, guests: [], location: "", description: "", ...init }));
  const [guestText, setGuestText] = useState("");
  const [notify, setNotify] = useState(!inEmail);
  const [pastOk, setPastOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const series = event?.series || null;
  const [repeat, setRepeat] = useState(event ? event.repeat || "none" : init?.repeat || "none");
  const repeat0 = useRef(event ? event.repeat || "none" : null);
  const [scope, setScope] = useState("this");
  const [seriesState, setSeriesState] = useState(series && !event?.repeat ? "loading" : "ok");
  useEffect(() => {
    if (!series || event?.repeat) return;
    let live = true;
    mailCall("cal_series", { calendarId: event.calendarId, seriesId: series })
      .then((r) => { if (!live) return; const v = r.repeat || "custom"; repeat0.current = v; setRepeat(v); setSeriesState("ok"); })
      .catch(() => { if (!live) return; repeat0.current = "custom"; setRepeat("custom"); setSeriesState("ok"); });
    return () => { live = false; };
  }, [series]); // eslint-disable-line react-hooks/exhaustive-deps
  const startRef = useRef(JSON.stringify(f));
  const latest = useRef({ f, notify, repeat, scope });
  latest.current = { f, notify, repeat, scope };
  const edit = !!event;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const setStart = (v) => setF((x) => {
    const [h1, m1] = (x.start || "09:00").split(":").map(Number), [h2, m2] = (x.end || "09:30").split(":").map(Number);
    const len = Math.max(15, (h2 * 60 + m2) - (h1 * 60 + m1));
    return { ...x, start: v, end: addMinutes(v, len) };
  });
  const addGuests = (text) => {
    const found = parseAddresses(text).filter((a) => a.email);
    if (!found.length) return false;
    setF((x) => ({ ...x, guests: [...x.guests, ...found.filter((a) => !x.guests.some((g) => g.email === a.email)).map((a) => (a.name ? { email: a.email, name: a.name } : { email: a.email }))] }));
    setGuestText("");
    return true;
  };
  const withTyped = (x) => {
    const typed = parseAddresses(guestText).filter((a) => a.email && !x.guests.some((g) => g.email === a.email));
    return typed.length ? { ...x, guests: [...x.guests, ...typed] } : x;
  };

  const create = async () => {
    const form = { ...withTyped(f), timeZone: tz, repeat };
    const check = eventBody(form);
    if (check.error) { setError(check.error); return; }
    setBusy(true); setError("");
    try {
      const quiet = inEmail && !notify && shown(form).length > 0;
      const r = await mailCall("cal_create", { form, sendInvites: notify, inEmail: quiet });
      onDone?.(r.event, { invited: notify ? shown(form).length : 0, invite: quiet ? r.invite || null : null });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const closing = useRef(false);
  const close = async () => {
    if (closing.current) return;
    closing.current = true;
    if (edit) {
      const { f: now, notify: tell, repeat: rep, scope: sc } = latest.current;
      const all = !!series && sc === "all";
      const form = { ...withTyped(now), timeZone: tz, ...(series && !all ? { instance: true } : { repeat: rep }) };
      const repeatChanged = repeat0.current !== null && rep !== repeat0.current && (!series || all);
      if (JSON.stringify(withTyped(now)) !== startRef.current || repeatChanged) {
        const check = eventBody(form);
        if (check.error) { setError(check.error); closing.current = false; return; }
        setBusy(true);
        try {
          const first = JSON.parse(startRef.current);
          const r = await mailCall("cal_update", { calendarId: event.calendarId, eventId: event.id, form, sendInvites: tell,
            ...(all ? { series, shift: first.date && now.date ? daysBetween(first.date, now.date) : 0 } : {}) });
          onDone?.(r.event, { changed: true });
          return;
        } catch (e) { setError(e.message); setBusy(false); closing.current = false; return; }
      }
    }
    onClose?.();
  };
  const remove = async (all = false) => {
    const what = all ? `every day of "${f.title || "this event"}"` : series ? `this day of "${f.title || "this event"}"` : `"${f.title || "this event"}"`;
    if (!window.confirm(`Delete ${what}${shown(f).length && notify ? " and tell its guests" : ""}?`)) return;
    setBusy(true);
    try { await mailCall("cal_delete", { calendarId: event.calendarId, eventId: all ? series : event.id, sendInvites: notify }); closing.current = true; onDeleted?.(event); }
    catch (e) { setError(e.message); setBusy(false); }
  };

  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  const field = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: sheet ? 16 : 14, padding: "8px 10px", colorScheme: C.mode === "light" ? "light" : "dark" };
  const lab = { fontSize: 12.5, color: C.text2, fontWeight: 700, display: "block", marginBottom: 4 };
  const check = { display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: C.text, cursor: "pointer", minHeight: 32 };

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{ position: "fixed", inset: 0, zIndex: 960, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: sheet ? "stretch" : "center", justifyContent: "center", padding: sheet ? 0 : 16 }}>
      <div role="dialog" aria-label={edit ? "Edit event" : "New event"}
        style={{ width: sheet ? "100%" : "min(560px, 100%)", maxHeight: sheet ? "100dvh" : "min(90vh, 820px)", overflowY: "auto", background: C.card, borderRadius: sheet ? 0 : 16, boxShadow: C.shadowLoud, border: sheet ? "none" : "1px solid " + C.border, display: "flex", flexDirection: "column", paddingTop: sheet ? "env(safe-area-inset-top)" : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid " + C.border }}>
          <strong style={{ fontSize: 17, flex: 1 }}>{edit ? "Event" : "New event"}</strong>
          {edit && <span style={{ fontSize: 12.5, color: C.faint }}>{busy ? "Saving…" : "Saves when you close"}</span>}
          <button onClick={close} aria-label={edit ? "Close (saves)" : "Close"} style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 36, height: 36, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          <input autoFocus value={f.title || ""} onChange={(e) => set("title", e.target.value)} placeholder="Title" aria-label="Title"
            style={{ ...field, fontSize: sheet ? 18 : 17, fontWeight: 700, padding: "10px 12px" }} />
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <label style={{ flex: "1 1 150px" }}><span style={lab}>{f.allDay ? "From" : "Date"}</span>
              <input type="date" value={f.date || ""} onChange={(e) => setF((x) => ({ ...x, date: e.target.value, endDate: x.endDate && x.endDate < e.target.value ? e.target.value : x.endDate }))} style={field} aria-label="Date" /></label>
            {f.allDay
              ? <label style={{ flex: "1 1 150px" }}><span style={lab}>To</span>
                  <input type="date" value={f.endDate || f.date || ""} min={f.date} onChange={(e) => set("endDate", e.target.value)} style={field} aria-label="Last day" /></label>
              : <>
                  <label style={{ flex: "1 1 110px" }}><span style={lab}>Start</span>
                    <input type="time" step={300} value={f.start || ""} onChange={(e) => setStart(e.target.value)} style={field} aria-label="Start" /></label>
                  <label style={{ flex: "1 1 110px" }}><span style={lab}>End</span>
                    <input type="time" step={300} value={f.end || ""} onChange={(e) => set("end", e.target.value)} style={field} aria-label="End" /></label>
                </>}
          </div>
          {!edit && !pastOk && startPassed(f) && <div role="alert" style={{ padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5, display: "flex", gap: 8 }}>
            <span style={{ flex: 1 }}>That time has already passed — check the date.</span><button onClick={() => setPastOk(true)} aria-label="Dismiss" style={{ border: "none", background: "none", color: C.rose, cursor: "pointer" }}>✕</button></div>}
          {series && <div role="group" aria-label="Change which" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ ...lab, marginBottom: 0, marginRight: 4 }}>Change</span>
            {[["this", "This event"], ["all", "All events"]].map(([k, l]) => (
              <button key={k} onClick={() => setScope(k)} aria-pressed={scope === k}
                style={{ border: "1px solid " + (scope === k ? (C.accSolid || C.text) : C.border), background: scope === k ? (C.accSolid || C.text) : "transparent", color: scope === k ? (C.accOn || C.card) : C.text, font: "inherit", fontSize: 13.5, fontWeight: 700, borderRadius: 999, padding: "0 14px", minHeight: sheet ? 44 : 32, cursor: "pointer" }}>{l}</button>
            ))}
          </div>}
          <label><span style={lab}>Repeat</span>
            {series && scope === "this"
              ? <div style={{ fontSize: 14, color: C.text2, minHeight: 32, display: "flex", alignItems: "center" }}>{seriesState === "loading" ? "Repeats…" : `${repeatWords(repeat, f.date)} · changes here are for this day only`}</div>
              : <select value={repeat} onChange={(e) => setRepeat(e.target.value)} disabled={seriesState === "loading"} style={field} aria-label="Repeat">
                  {(series ? [] : ["none"]).concat(["daily", "weekdays", "weekly"], repeat === "custom" ? ["custom"] : []).map((k) => <option key={k} value={k}>{repeatWords(k, f.date)}</option>)}
                </select>}
          </label>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            <label style={check}><input type="checkbox" checked={!!f.allDay} onChange={(e) => setF((x) => ({ ...x, allDay: e.target.checked, endDate: x.endDate || x.date }))} /> All day</label>
            <label style={check}><input type="checkbox" checked={!!f.meet} disabled={!!f.hasMeet} onChange={(e) => set("meet", e.target.checked)} /> {f.hasMeet ? "Google Meet link ✓" : "Add a Google Meet link"}</label>
          </div>
          <div>
            <span style={lab}>Guests</span>
            <div style={{ ...field, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", padding: 6 }}>
              {f.guests.filter((g) => !g.hidden).map((g) => (
                <span key={g.email} title={g.email} style={{ display: "inline-flex", alignItems: "center", gap: 2, background: C.card, border: "1px solid " + C.border, borderRadius: 999, padding: "2px 4px 2px 10px", fontSize: 13 }}>
                  {g.name || g.email}
                  {g.answer && g.answer !== "needsAction" && <span style={{ color: C.faint, fontSize: 12, marginLeft: 4 }}>{g.answer === "accepted" ? "✓" : g.answer === "declined" ? "✕" : "?"}</span>}
                  <button onClick={() => set("guests", f.guests.filter((x) => x.email !== g.email))} aria-label={`Remove guest ${g.email}`} style={{ border: "none", background: "none", color: C.text2, cursor: "pointer", width: 22, height: 22, borderRadius: 999 }}>✕</button>
                </span>
              ))}
              <AddressInput C={C} value={guestText} onChange={setGuestText} exclude={f.guests.map((g) => g.email)}
                onPick={(c) => { setF((x) => (x.guests.some((g) => g.email === c.email) ? x : { ...x, guests: [...x.guests, c.name ? { email: c.email, name: c.name } : { email: c.email }] })); setGuestText(""); }}
                placeholder={f.guests.length ? "Add someone" : "name@company.com"} aria-label="Add guest"
                onKeyDown={(e) => { if ((e.key === "Enter" || e.key === "," || e.key === "Tab") && guestText.trim()) { if (addGuests(guestText)) e.preventDefault(); } }}
                onBlur={() => guestText.trim() && addGuests(guestText)}
                style={{ flex: "1 1 160px", minWidth: 120, border: "none", background: "transparent", color: C.text, font: "inherit", fontSize: sheet ? 16 : 14, outline: "none", padding: "4px" }} />
            </div>
          </div>
          <label><span style={lab}>Where</span>
            <input value={f.location || ""} onChange={(e) => set("location", e.target.value)} placeholder="Address or room (optional)" style={field} aria-label="Where" /></label>
          <label><span style={lab}>Notes</span>
            <textarea value={f.description || ""} onChange={(e) => set("description", e.target.value)} rows={3} style={{ ...field, resize: "vertical" }} aria-label="Notes" /></label>
          {(shown(f).length > 0 || guestText.trim()) && <label style={check}><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {edit ? "Email guests about changes" : inEmail ? "Also have Google email it separately" : "Email the invite to the guests"}</label>}
          {error && <div role="alert" style={{ padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5, display: "flex", gap: 8 }}>
            <span style={{ flex: 1 }}>{error}</span><button onClick={() => setError("")} aria-label="Dismiss" style={{ border: "none", background: "none", color: C.rose, cursor: "pointer" }}>✕</button></div>}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "12px 18px", paddingBottom: sheet ? "max(12px, env(safe-area-inset-bottom))" : 12, borderTop: "1px solid " + C.border, marginTop: "auto" }}>
          {edit
            ? <><span style={{ flex: 1, fontSize: 12.5, color: C.faint }}>{tz.replace(/_/g, " ")}</span>
                {series
                  ? <><Button C={C} onClick={() => remove(false)} disabled={busy}>Delete this event</Button><Button C={C} onClick={() => remove(true)} disabled={busy}>Delete all</Button></>
                  : <Button C={C} onClick={() => remove(false)} disabled={busy}>Delete</Button>}</>
            : <><Button C={C} kind="primary" onClick={create} disabled={busy}>{busy ? "Creating…" : !(shown(f).length || guestText.trim()) ? "Create" : notify ? "Create & send invites" : inEmail ? "Add invite to this email" : "Create"}</Button>
                <span style={{ flex: 1, fontSize: 12.5, color: C.faint }}>{inEmail && !notify && (shown(f).length || guestText.trim()) ? "Guests get it when you press Send" : "On your calendar"} · {tz.replace(/_/g, " ")}</span></>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const shown = (f) => f.guests.filter((g) => !g.hidden);

export function formFromEvent(ev) {
  const guests = ev.guests.map(({ email, name, answer, self, organizer }) => ({ email, name, answer, ...(self || organizer ? { hidden: true } : {}) }));
  const base = { title: ev.title, location: ev.location, description: ev.description, guests, meet: !!ev.meet, hasMeet: !!ev.meet };
  if (ev.allDay) return { ...base, allDay: true, date: ev.date, endDate: ev.last, start: "09:00", end: "09:30" };
  const a = new Date(ev.start), b = new Date(ev.end);
  const hm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return { ...base, allDay: false, date: ymd(a), endDate: ymd(b) !== ymd(a) ? ymd(b) : undefined, start: hm(a), end: hm(b) };
}
