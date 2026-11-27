import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Tile, TileRow, Segmented, Button, Skeleton, Flag, Pill } from "../ui";
import MoreInfo from "../MoreInfo";
import CalendarEventForm, { formFromEvent } from "./CalendarEventForm";
import CalendarGroupRow from "./CalendarGroupRow";
import useCalendar, { loadPref as load, keepPref as keep } from "./useCalendar";
import { mailCall } from "../../lib/mailApi";
import { DAY, ymd, parseYmd, addMinutes, weekDays, monthDays, shiftAnchor, onDay, inAllDayLane, allDayBars, dayLayout, defaultSlot, whenText, headline, doneText, ANSWERS, claudeAddable, canMove, moveTimed, shiftTimed, shiftAllDay, moveBody, otherGuests, movedEvent } from "../../lib/calendar";

const VIEW_KEY = "tenplus_cal_view";
const HOUR = 48;
const hourLabel = (h) => (h === 0 ? "" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);
const dragged = { at: 0 };
const wasDragged = () => Date.now() - dragged.at < 300;
function pressDrag(e, { onMove, onDrop, onCancel }) {
  if (e.button !== 0) return;
  const x0 = e.clientX, y0 = e.clientY;
  let on = false;
  const off = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("keydown", key, true); document.body.style.cursor = ""; };
  const move = (m) => {
    if (!on && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
    if (!on) document.body.style.cursor = "grabbing";
    on = true;
    m.preventDefault();
    onMove(m, m.clientX - x0, m.clientY - y0);
  };
  const up = (u) => { off(); if (on) { dragged.at = Date.now(); onDrop(u, u.clientX - x0, u.clientY - y0); } };
  const key = (k) => { if (k.key === "Escape" && on) { k.stopPropagation(); off(); dragged.at = Date.now(); onCancel(); } };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("keydown", key, true);
}
const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / DAY);

export const timeOf = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "");

export default function MailCalendar({ C, notify }) {
  const [view, setView] = useState(() => (load(VIEW_KEY, "week") === "month" ? "month" : "week"));
  const [anchor, setAnchor] = useState(() => ymd(Date.now()));
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [adding, setAdding] = useState("");
  const [hideScopeNote, setHideScopeNote] = useState(() => load("tenplus_cal_scope_note", false));
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 760);
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.innerWidth >= 1100);
  const [now, setNow] = useState(Date.now());
  const [monthDrag, setMonthDrag] = useState(null);

  useEffect(() => { const f = () => { setNarrow(window.innerWidth < 760); setWide(window.innerWidth >= 1100); }; window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => keep(VIEW_KEY, view), [view]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(id); }, []);

  const days = useMemo(() => (view === "week" ? weekDays(anchor) : monthDays(anchor)), [view, anchor]);
  const [moved, setMoved] = useState({});
  const [ask, setAsk] = useState(null);
  const { boot, bootErr, data, loadErr, all: fetched, cals, rows, isShown, showOs, tz, loadEvents, rsvp: answer, addClaude, toggle, toggleGroup, addToGroup, removeFromGroup, addCalendar, removeCalendar, setOsSync } = useCalendar({ C, days, notify });

  const newAt = (at, allDay) => {
    const slot = defaultSlot(Date.now(), at);
    setForm({ init: { title: "", allDay: !!allDay, date: slot.date, endDate: slot.date, start: slot.start, end: addMinutes(slot.start, 30), meet: true, guests: [] } });
  };
  const done = (ev, how) => {
    setForm(null);
    setOpen(null);
    notify?.(doneText(ev, how));
    loadEvents();
  };
  const rsvp = async (ev, response) => { const r = await answer(ev, response); if (r) setOpen(r); };

  const all = useMemo(() => fetched.map((e) => moved[e.id] || e), [fetched, moved]);
  const commitMove = async (ev, to, tell) => {
    setAsk(null);
    const back = ev.allDay ? { date: ev.date, last: ev.last } : { start: ev.start, end: ev.end };
    const after = movedEvent(ev, to);
    setMoved((m) => ({ ...m, [ev.id]: after }));
    try {
      await mailCall("cal_move", { calendarId: ev.calendarId, eventId: ev.id, event: { allDay: ev.allDay, date: ev.date, start: ev.start }, to, timeZone: tz, sendInvites: tell });
      notify?.(`Moved to ${whenText(after, ev.allDay ? null : tz)}${tell ? " — guests told" : ""}`, "teal", tell ? undefined : { label: "Undo", run: () => commitMove(after, back, false) });
      await loadEvents();
    } catch (e) { notify?.(`Couldn't move "${ev.title}": ${e.message}`, "rose"); }
    setMoved((m) => { const n = { ...m }; delete n[ev.id]; return n; });
  };
  const moveEvent = (ev, to) => {
    if (!canMove(ev) || !moveBody(ev, to, tz)) return;
    if (otherGuests(ev).length) setAsk({ ev, to });
    else commitMove(ev, to, false);
  };

  if (bootErr) return <Flag C={C} tone="amber">{bootErr}</Flag>;

  const { today, todays, next, meetings } = headline(all, { now, days });
  const osIn = (data?.os || []).length;
  const label = view === "week"
    ? (() => { const a = parseYmd(days[0]), b = parseYmd(days[6]); return a.getMonth() === b.getMonth() ? `${a.toLocaleDateString("en-US", { month: "long", day: "numeric" })} – ${b.getDate()}, ${b.getFullYear()}` : `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`; })()
    : parseYmd(anchor).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const chipStyle = (ev) => ({
    background: `color-mix(in srgb, ${ev.color || C.tealDot} ${C.mode === "light" ? 18 : 28}%, ${C.card})`,
    borderLeft: `3px solid ${ev.color || C.tealDot}`, color: C.text,
    textDecoration: ev.myAnswer === "declined" ? "line-through" : "none", opacity: ev.myAnswer === "declined" ? 0.6 : 1,
  });

  const toolbar = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <Button C={C} onClick={() => setAnchor(ymd(Date.now()))}>Today</Button>
      <Button C={C} onClick={() => setAnchor((a) => shiftAnchor(a, view, -1))} aria-label={view === "week" ? "Previous week" : "Previous month"}>‹</Button>
      <Button C={C} onClick={() => setAnchor((a) => shiftAnchor(a, view, 1))} aria-label={view === "week" ? "Next week" : "Next month"}>›</Button>
      <strong style={{ fontSize: 17, marginLeft: 4, flex: 1, minWidth: 160 }}>{label}</strong>
      <Segmented C={C} label="Calendar view" value={view} onChange={setView} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
      <Button C={C} kind="primary" onClick={() => newAt(null)}>+ Event</Button>
    </div>
  );

  const week = () => {
    if (narrow) return agenda();
    const bars = allDayBars(all, days);
    const lanes = bars.reduce((n, b) => Math.max(n, b.row + 1), 0);
    const cols = "52px repeat(7, minmax(0, 1fr))";
    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: cols, borderBottom: "1px solid " + C.border }}>
          <span />
          {days.map((d) => {
            const x = parseYmd(d), on = d === today;
            return (
              <div key={d} style={{ textAlign: "center", padding: "8px 0 6px" }}>
                <div style={{ fontSize: 12.5, color: on ? C.tealText : C.faint, fontWeight: 700 }}>{x.toLocaleDateString("en-US", { weekday: "short" })}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: on ? C.bg : C.text, background: on ? C.tealDot : "transparent", borderRadius: 999, width: 34, height: 34, lineHeight: "34px", margin: "2px auto 0" }}>{x.getDate()}</div>
              </div>
            );
          })}
        </div>
        <AllDayLane C={C} cols={cols} lanes={lanes} bars={bars} chipStyle={chipStyle} onOpen={setOpen} onNew={() => newAt(null, true)} onMove={moveEvent} />
        <TimeGrid C={C} days={days} today={today} now={now} cols={cols} all={all} chipStyle={chipStyle} onOpen={setOpen} onNew={(at) => newAt(at)} onMove={moveEvent} />
      </div>
    );
  };

  const agenda = () => (
    <div>
      {days.map((d, i) => {
        const evs = all.filter((e) => onDay(e, d)).sort((a, b) => (b.allDay - a.allDay) || ((a.start || 0) - (b.start || 0)));
        const x = parseYmd(d);
        return (
          <div key={d} style={{ borderTop: i ? "1px solid " + C.border : "none", padding: "10px 16px", display: "flex", gap: 12 }}>
            <div style={{ width: 46, flex: "none", textAlign: "center" }}>
              <div style={{ fontSize: 12.5, color: d === today ? C.tealText : C.faint, fontWeight: 700 }}>{x.toLocaleDateString("en-US", { weekday: "short" })}</div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>{x.getDate()}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
              {!evs.length && <button onClick={() => newAt(new Date(x.getFullYear(), x.getMonth(), x.getDate(), 9).getTime())} style={{ border: "none", background: "none", color: C.faint, font: "inherit", fontSize: 14, textAlign: "left", padding: "8px 0", cursor: "pointer" }}>Nothing — add one</button>}
              {evs.map((e) => (
                <button key={e.id} onClick={() => setOpen(e)} style={{ ...chipStyle(e), border: "none", borderLeft: chipStyle(e).borderLeft, borderRadius: 8, font: "inherit", textAlign: "left", padding: "8px 10px", cursor: "pointer", minHeight: 44 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{e.title}</div>
                  <div style={{ fontSize: 12.5, color: C.text2 }}>{inAllDayLane(e) ? "All day" : `${timeOf(e.start)} – ${timeOf(e.end)}`}{e.meet ? " · Meet" : ""}{e.location ? ` · ${e.location}` : ""}</div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  const month = () => {
    const m = parseYmd(anchor).getMonth();
    const press = (e, ev, from) => {
      if (!canMove(ev)) return;
      const cellAt = (p) => document.elementFromPoint(p.clientX, p.clientY)?.closest?.("[data-mday]")?.dataset.mday || null;
      pressDrag(e, {
        onMove: (p) => setMonthDrag({ id: ev.id, day: cellAt(p) }),
        onDrop: (p) => {
          setMonthDrag(null);
          const to = cellAt(p), n = to ? daysBetween(from, to) : 0;
          if (n) moveEvent(ev, ev.allDay ? shiftAllDay(ev, n) : shiftTimed(ev, n));
        },
        onCancel: () => setMonthDrag(null),
      });
    };
    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", borderBottom: "1px solid " + C.border }}>
          {days.slice(0, 7).map((d) => <div key={d} style={{ fontSize: 12.5, color: C.faint, fontWeight: 700, textAlign: "center", padding: "8px 0" }}>{parseYmd(d).toLocaleDateString("en-US", { weekday: "short" })}</div>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
          {days.map((d, i) => {
            const x = parseYmd(d);
            const evs = all.filter((e) => onDay(e, d)).sort((a, b) => (inAllDayLane(b) - inAllDayLane(a)) || ((a.start || 0) - (b.start || 0)) || a.title.localeCompare(b.title));
            const max = narrow ? 2 : 3;
            return (
              <div key={d} data-mday={d} onClick={(e) => { if (e.target === e.currentTarget && !wasDragged()) newAt(new Date(x.getFullYear(), x.getMonth(), x.getDate(), 9).getTime()); }}
                style={{ minHeight: narrow ? 74 : 112, borderTop: i >= 7 ? "1px solid " + C.border : "none", borderLeft: i % 7 ? "1px solid " + C.border : "none", padding: 4, background: x.getMonth() !== m ? C.inset : "transparent", minWidth: 0, cursor: "pointer",
                  outline: monthDrag?.day === d ? `2px dashed ${C.tealDot}` : "none", outlineOffset: -2 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: d === today ? C.bg : x.getMonth() !== m ? C.faint : C.text, background: d === today ? C.tealDot : "transparent", borderRadius: 999, width: 24, height: 24, lineHeight: "24px", textAlign: "center", marginBottom: 2, pointerEvents: "none" }}>{x.getDate()}</div>
                {evs.slice(0, max).map((e) => (
                  <button key={e.id} onClick={() => { if (!wasDragged()) setOpen(e); }} onPointerDown={(p) => press(p, e, d)} title={e.title} data-movable={canMove(e) ? "" : undefined}
                    style={{ ...(inAllDayLane(e) ? chipStyle(e) : { color: C.text }), display: "block", width: "100%", border: "none", borderLeft: inAllDayLane(e) ? chipStyle(e).borderLeft : "none", background: inAllDayLane(e) ? chipStyle(e).background : "transparent", borderRadius: 5, font: "inherit", fontSize: 12, fontWeight: 600, textAlign: "left", padding: "2px 6px", marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: canMove(e) ? "grab" : "pointer",
                      opacity: monthDrag?.id === e.id ? 0.4 : chipStyle(e).opacity, touchAction: canMove(e) ? "none" : undefined }}>
                    {!inAllDayLane(e) && <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 99, background: e.color || C.tealDot, marginRight: 5 }} />}
                    {!inAllDayLane(e) && !narrow ? <span style={{ color: C.text2 }}>{timeOf(e.start)} </span> : null}{e.title}
                  </button>
                ))}
                {evs.length > max && <button onClick={() => { setAnchor(d); setView("week"); }} style={{ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 12, fontWeight: 700, padding: "0 6px", cursor: "pointer" }}>+{evs.length - max} more</button>}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const sidebar = (
    <Card C={C} title="Calendars" style={{ minWidth: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {!boot && <Skeleton C={C} rows={3} />}
        {rows.map((r) => (r.kind === "group" ? (
          <CalendarGroupRow key={"g:" + r.group.name} C={C} group={r.group} members={r.members} isShown={isShown} toggle={toggle} toggleGroup={toggleGroup} addToGroup={addToGroup} removeFromGroup={removeFromGroup} />
        ) : ((c) => (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 34 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0, cursor: "pointer", fontSize: 14 }}>
              <input type="checkbox" checked={isShown(c)} onChange={(e) => toggle(c.id, e.target.checked)} style={{ accentColor: c.color || C.tealDot }} />
              <span style={{ width: 10, height: 10, borderRadius: 3, background: c.color || C.tealDot, flex: "none" }} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: c.primary ? 700 : 500 }} title={c.id}>{c.primary ? "You" : c.name}</span>
            </label>
            {c.added && !c.primary && <button onClick={() => removeCalendar(c.id)} aria-label={`Remove calendar ${c.name}`} title="Stop showing" style={{ border: "none", background: "none", color: C.faint, cursor: "pointer", width: 26, height: 26 }}>✕</button>}
          </div>
        ))(r.cal)))}
        {boot && <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 34, cursor: "pointer", fontSize: 14 }}>
          <input type="checkbox" checked={showOs} onChange={(e) => toggle("os", e.target.checked)} style={{ accentColor: C.violetDot }} />
          <span style={{ width: 10, height: 10, borderRadius: 3, background: C.violetDot, flex: "none" }} />
          <span>TenPlus Events</span>
        </label>}
        {Object.entries(data?.errors || {}).filter(([id]) => cals.some((c) => c.id === id)).map(([id, msg]) => (
          <Flag key={id} C={C} tone="amber" onDismiss={() => toggle(id, false)} style={{ marginTop: 6 }}>{(boot?.calendars || []).find((c) => c.id === id)?.name || id}: {msg}</Flag>
        ))}
        <form onSubmit={async (e) => { e.preventDefault(); if (await addCalendar(adding)) setAdding(""); }} style={{ marginTop: 8 }}>
          <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="+ Add a calendar (email)" aria-label="Add a calendar by its address"
            style={{ width: "100%", boxSizing: "border-box", background: "transparent", border: "none", borderBottom: "1px solid " + C.border, color: C.text, font: "inherit", fontSize: 13.5, padding: "6px 0" }} />
        </form>
        <MoreInfo style={{ fontSize: 12.5, color: C.text2, marginTop: 6 }}>Add anyone's calendar by their address (dylan@mytenplus.com) — it shows once they've shared it with you. Ticks are remembered in this browser. A group (▸) is several calendars as one row: its tick is kept in the OS, so your phone follows it; unfold it to tick its calendars one by one or add another.</MoreInfo>
        {boot && <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 12, paddingTop: 12, borderTop: "1px solid " + C.border, cursor: "pointer", fontSize: 13.5, lineHeight: 1.4 }}>
          <input type="checkbox" checked={!!boot.osEvents} onChange={(e) => setOsSync(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Put the OS's Events on my Google Calendar</span>
        </label>}
        {boot && <MoreInfo style={{ fontSize: 12.5, color: C.text2, marginTop: 4 }}>Every event on Sales & Marketing › Events that isn't cancelled goes on your own Google Calendar as an all-day event (one day or several), marked free so it never blocks a meeting. Change an event there and its copy follows within minutes; cancel or delete it and the copy goes. Untick to take every copy back off.</MoreInfo>}
      </div>
    </Card>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <TileRow min={200}>
        <Tile C={C} value={data ? todays.length : "–"} label="Today" sub={todays.slice(0, 3).map((e) => e.title).join(" · ") || "Nothing on"} onClick={() => setAnchor(today)} />
        <Tile C={C} value={next ? timeOf(next.start) : "–"} label={next ? `Next: ${next.title}` : "Next up"} sub={next ? `${parseYmd(ymd(next.start)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}${next.meet ? " · Meet" : ""}` : "Nothing coming in this view"} tone="teal" onClick={() => next && setOpen(next)} />
        <Tile C={C} value={data ? meetings : "–"} label={view === "week" ? "Meetings this week" : "Meetings this month"} />
        <Tile C={C} value={data ? osIn : "–"} label="TenPlus events in view" tone="violet" sub={boot?.osEvents ? "On your Google Calendar too" : "Shown here only"} />
      </TileRow>
      {boot && boot.listScope === false && !hideScopeNote && (
        <Flag C={C} tone="amber" onDismiss={() => { setHideScopeNote(true); keep("tenplus_cal_scope_note", true); }}>Reconnect Google once (profile menu, top right) to list every calendar you subscribe to. Until then: your own, plus any you add by address.</Flag>
      )}
      <div style={{ display: "grid", gridTemplateColumns: wide ? "minmax(0, 1fr) 240px" : "minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Card C={C} flush title={toolbar} style={{ minWidth: 0 }}>
          {loadErr && <div style={{ padding: "14px 20px", color: C.rose, fontSize: 14 }}>{loadErr}</div>}
          {!data && !loadErr && <div style={{ padding: 20 }}><Skeleton C={C} rows={8} /></div>}
          {data && (view === "week" ? week() : month())}
        </Card>
        {sidebar}
      </div>

      {open && <EventDetail C={C} ev={open} tz={tz} onClose={() => setOpen(null)} onRsvp={rsvp}
        onAddClaude={async () => { const r = await addClaude(open); if (r) setOpen(r); }}
        onEdit={() => { setForm({ init: formFromEvent(open), event: open }); setOpen(null); }} />}
      {ask && <MoveAsk C={C} ask={ask} tz={tz} onCancel={() => setAsk(null)} onMove={(tell) => commitMove(ask.ev, ask.to, tell)} />}
      {form && <CalendarEventForm C={C} init={form.init} event={form.event} timeZone={tz}
        onDone={done} onClose={() => setForm(null)} onDeleted={() => { setForm(null); notify?.("Event deleted"); loadEvents(); }} />}
    </div>
  );
}

function AllDayLane({ C, cols, lanes, bars, chipStyle, onOpen, onNew, onMove }) {
  const lane = useRef(null);
  const [drag, setDrag] = useState(null);
  const colW = () => { const r = lane.current?.getBoundingClientRect(); return r ? (r.width - 52) / 7 : 100; };
  return (
    <div ref={lane} style={{ display: "grid", gridTemplateColumns: cols, gridTemplateRows: `repeat(${Math.max(1, lanes)}, 26px)`, gap: "3px 0", padding: "4px 0", borderBottom: "1px solid " + C.border, minHeight: 30 }}
      onDoubleClick={(e) => { if (e.target === e.currentTarget) onNew(); }}>
      <span style={{ gridColumn: 1, gridRow: 1, fontSize: 12, color: C.faint, alignSelf: "center", textAlign: "right", paddingRight: 8 }}>all day</span>
      {bars.map((b) => {
        const key = b.ev.id + b.col, movable = canMove(b.ev), n = drag?.key === key ? drag.n : 0;
        return (
          <button key={key} onClick={() => { if (!wasDragged()) onOpen(b.ev); }} title={b.ev.title} data-movable={movable ? "" : undefined}
            onPointerDown={(e) => movable && pressDrag(e, {
              onMove: (_, dx) => setDrag({ key, n: Math.round(dx / colW()) }),
              onDrop: (_, dx) => { setDrag(null); const k = Math.round(dx / colW()); if (k) onMove(b.ev, shiftAllDay(b.ev, k)); },
              onCancel: () => setDrag(null),
            })}
            style={{ ...chipStyle(b.ev), gridColumn: `${b.col + 2} / span ${b.span}`, gridRow: b.row + 1, margin: "0 3px", border: "none", borderLeft: chipStyle(b.ev).borderLeft, borderRadius: 6, font: "inherit", fontSize: 12.5, fontWeight: 700, textAlign: "left", padding: "0 8px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              cursor: movable ? (drag?.key === key ? "grabbing" : "grab") : "pointer", touchAction: movable ? "none" : undefined,
              transform: n ? `translateX(${n * colW()}px)` : undefined, boxShadow: drag?.key === key ? C.shadowLoud : undefined, position: "relative", zIndex: drag?.key === key ? 2 : undefined }}>
            {b.clipStart ? "‹ " : ""}{b.ev.title}{b.clipEnd ? " ›" : ""}
          </button>
        );
      })}
    </div>
  );
}

function TimeGrid({ C, days, today, now, cols, all, chipStyle, onOpen, onNew, onMove }) {
  const scroller = useRef(null);
  const grid = useRef(null);
  const [drag, setDrag] = useState(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = HOUR * 7.5; }, []);
  const press = (e, ev) => {
    if (!canMove(ev)) return;
    const chipTop = e.currentTarget.getBoundingClientRect().top;
    const grab = e.clientY - chipTop;
    const spot = (p) => {
      const sc = scroller.current?.getBoundingClientRect();
      if (sc && p.clientY < sc.top + 28) scroller.current.scrollTop -= 14;
      else if (sc && p.clientY > sc.bottom - 28) scroller.current.scrollTop += 14;
      const colsEl = [...(grid.current?.querySelectorAll("[data-day]") || [])];
      if (!colsEl.length) return null;
      const rects = colsEl.map((c) => c.getBoundingClientRect());
      let i = rects.findIndex((r) => p.clientX >= r.left && p.clientX < r.right);
      if (i < 0) i = p.clientX < rects[0].left ? 0 : rects.length - 1;
      const min = Math.round(((p.clientY - grab - rects[i].top) / HOUR * 60) / 15) * 15;
      return { id: ev.id, day: colsEl[i].dataset.day, min: Math.max(0, Math.min(24 * 60 - 15, min)) };
    };
    pressDrag(e, {
      onMove: (p) => setDrag(spot(p)),
      onDrop: (p) => { const at = spot(p); setDrag(null); if (at) onMove(ev, moveTimed(ev, at.day, at.min)); },
      onCancel: () => setDrag(null),
    });
  };
  const dragged = drag && all.find((e) => e.id === drag.id);
  const ghost = dragged && moveTimed(dragged, drag.day, drag.min);
  const n = new Date(now);
  const nowTop = (n.getHours() * 60 + n.getMinutes()) / 60 * HOUR;
  return (
    <div ref={scroller} style={{ height: "min(640px, 62vh)", overflowY: "auto", position: "relative" }}>
      <div ref={grid} style={{ display: "grid", gridTemplateColumns: cols, position: "relative", height: HOUR * 24 }}>
        <div style={{ position: "relative" }}>
          {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ position: "absolute", top: h * HOUR - 8, right: 8, fontSize: 12, color: C.faint }}>{hourLabel(h)}</span>)}
        </div>
        {days.map((d) => {
          const items = dayLayout(all, d);
          const x = parseYmd(d);
          return (
            <div key={d} data-day={d}
              onClick={(e) => {
                if (e.target !== e.currentTarget || wasDragged()) return;
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const mins = Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR * 2) * 30));
                onNew(new Date(x.getFullYear(), x.getMonth(), x.getDate(), Math.floor(mins / 60), mins % 60).getTime());
              }}
              style={{ position: "relative", borderLeft: "1px solid " + C.border, cursor: "pointer",
                backgroundImage: `repeating-linear-gradient(to bottom, ${C.border} 0, ${C.border} 1px, transparent 1px, transparent ${HOUR}px)` }}>
              {items.map(({ ev, top, height, col, cols: k }) => (
                <button key={ev.id} onClick={() => { if (!wasDragged()) onOpen(ev); }} onPointerDown={(e) => press(e, ev)} title={`${ev.title} · ${timeOf(ev.start)} – ${timeOf(ev.end)}`} data-movable={canMove(ev) ? "" : undefined}
                  style={{ ...chipStyle(ev), position: "absolute", top: top / 60 * HOUR + 1, height: Math.max(20, height / 60 * HOUR - 2), left: `calc(${(col / k) * 100}% + 2px)`, width: `calc(${100 / k}% - 4px)`,
                    border: "none", borderLeft: chipStyle(ev).borderLeft, borderRadius: 6, font: "inherit", textAlign: "left", padding: "2px 6px", overflow: "hidden", cursor: canMove(ev) ? "grab" : "pointer", boxSizing: "border-box",
                    touchAction: canMove(ev) ? "none" : undefined, ...(drag?.id === ev.id ? { opacity: 0.35 } : {}) }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: height > 40 ? "normal" : "nowrap", lineHeight: 1.25 }}>{ev.title}</div>
                  {height >= 45 && <div style={{ fontSize: 12, color: C.text2 }}>{timeOf(ev.start)} – {timeOf(ev.end)}{ev.meet ? " · Meet" : ""}</div>}
                </button>
              ))}
              {ghost && drag.day === d && (
                <div aria-hidden data-ghost style={{ ...chipStyle(dragged), position: "absolute", top: drag.min / 60 * HOUR + 1, height: Math.max(20, (ghost.end - ghost.start) / 60000 / 60 * HOUR - 2), left: 2, right: 2, borderRadius: 6, padding: "2px 6px", boxSizing: "border-box", boxShadow: C.shadowLoud, pointerEvents: "none", zIndex: 3, overflow: "hidden" }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{dragged.title}</div>
                  <div style={{ fontSize: 12, color: C.text2 }}>{timeOf(ghost.start)} – {timeOf(ghost.end)}</div>
                </div>
              )}
              {d === today && <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top: nowTop, height: 2, background: C.roseFill, pointerEvents: "none" }}><span style={{ position: "absolute", left: -5, top: -4, width: 10, height: 10, borderRadius: 99, background: C.roseFill }} /></div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MoveAsk({ C, ask, tz, onCancel, onMove }) {
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onCancel]);
  const { ev, to } = ask;
  const n = otherGuests(ev).length;
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{ position: "fixed", inset: 0, zIndex: 956, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="Move this event" style={{ width: "min(440px, 100%)", background: C.card, borderRadius: 16, boxShadow: C.shadowLoud, border: "1px solid " + C.border, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 17 }}>Move “{ev.title}”?</h3>
          <div style={{ fontSize: 14, color: C.text2, marginTop: 6 }}>To {whenText(movedEvent(ev, to), ev.allDay ? null : tz)}. It has {n} {n === 1 ? "guest" : "guests"} — should Google email them the new time?</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <Button C={C} onClick={onCancel}>Cancel</Button>
          <Button C={C} onClick={() => onMove(false)}>Move, don't email</Button>
          <Button C={C} kind="primary" onClick={() => onMove(true)}>Move and email guests</Button>
        </div>
      </div>
    </div>
  );
}

export function EventDetail({ C, ev, tz, onClose, onRsvp, onEdit, onAddClaude }) {
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const guests = ev.guests || [];
  const asGuest = ev.myAnswer && !ev.mine;
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 955, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label={ev.title} style={{ width: "min(520px, 100%)", maxHeight: "88vh", overflowY: "auto", background: C.card, borderRadius: 16, boxShadow: C.shadowLoud, border: "1px solid " + C.border }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "16px 18px 8px" }}>
          <span style={{ width: 12, height: 12, borderRadius: 4, background: ev.color || C.tealDot, marginTop: 7, flex: "none" }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 19, lineHeight: 1.3 }}>{ev.title}</h3>
            <div style={{ fontSize: 14, color: C.text2, marginTop: 4 }}>{whenText(ev, ev.allDay ? null : tz)}</div>
            {ev.series && <div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>↻ Repeating event</div>}
          </div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 36, height: 36, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ padding: "6px 18px 16px 40px", display: "flex", flexDirection: "column", gap: 10, fontSize: 14 }}>
          {(ev.meet || (onAddClaude && claudeAddable(ev))) && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {ev.meet && <a href={ev.meet} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}><Button C={C} kind="primary" tabIndex={-1}>Join Google Meet</Button></a>}
              {onAddClaude && claudeAddable(ev) && <Button C={C} disabled={adding} onClick={async () => { setAdding(true); await onAddClaude(); setAdding(false); }}>{adding ? "Adding a Meet link…" : "Add Claude ↗"}</Button>}
              {onAddClaude && claudeAddable(ev) && <MoreInfo inline style={{ fontSize: 12.5, color: C.text2 }}>Opens Claude Meetings: pick this meeting and press Add, and Claude joins the call and takes notes (auto-join, if it's on, does this by itself). The OS can't send Claude itself. A meeting with no Google Meet link gets one first (nobody is emailed) — Claude only joins Google Meet. For an in-person meeting, join that Meet on your laptop or phone in the room, mic on and speaker off, and Claude hears the room; everyone it hears goes in the notes under your name. Tell the room Claude is taking notes and get their OK first — Washington and Florida require everyone's consent to record. Claude may wait in the call's lobby until you let it in. Its notes reach /brief afterwards.</MoreInfo>}
            </div>
          )}
          {ev.meet && <span style={{ fontSize: 12.5, color: C.text2, marginTop: -4 }}>{ev.meet.replace(/^https?:\/\//, "")}</span>}
          {ev.location && <div>📍 {ev.location}</div>}
          <div style={{ fontSize: 13, color: C.text2 }}>{ev.os ? "TenPlus Events (the OS)" : ev.calendar || "Your calendar"}{ev.organizer && !ev.mine ? ` · organized by ${ev.organizer}` : ""}</div>
          {guests.length > 0 && (
            <div>
              <div style={{ fontSize: 12.5, color: C.faint, fontWeight: 700, marginBottom: 4 }}>{guests.length} {guests.length === 1 ? "guest" : "guests"}</div>
              {guests.map((g) => (
                <div key={g.email} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0" }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={g.email}>{g.name || g.email}{g.self ? " (you)" : ""}{g.organizer ? " · organizer" : ""}</span>
                  <Pill C={C} tone={g.answer === "accepted" ? "teal" : g.answer === "declined" ? "rose" : g.answer === "tentative" ? "amber" : undefined}>{ANSWERS[g.answer] || g.answer}</Pill>
                </div>
              ))}
            </div>
          )}
          {ev.description && <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", background: C.inset, borderRadius: 10, padding: "10px 12px", fontSize: 13.5, maxHeight: 220, overflowY: "auto" }}>{ev.description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")}</div>}
          {asGuest && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, color: C.text2 }}>Going?</span>
              <Segmented C={C} label="Your answer" value={ev.myAnswer} onChange={(v) => onRsvp(ev, v)} options={[{ value: "accepted", label: "Yes" }, { value: "tentative", label: "Maybe" }, { value: "declined", label: "No" }]} />
            </div>
          )}
          {ev.os && <div style={{ fontSize: 13, color: C.text2 }}>Change it on Sales & Marketing › Events — the calendar follows.</div>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
            {!ev.os && ev.mine && ev.editable && <Button C={C} onClick={onEdit}>Edit</Button>}
            {ev.link && <a href={ev.link} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, color: C.text2, alignSelf: "center" }}>Open in Google Calendar ↗</a>}
          </div>
        </div>
      </div>
    </div>
  );
}
