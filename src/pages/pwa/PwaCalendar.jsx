import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CalendarEventForm, { formFromEvent } from "../../components/mail/CalendarEventForm";
import useCalendar, { loadPref, keepPref } from "../../components/mail/useCalendar";
import CalendarGroupRow from "../../components/mail/CalendarGroupRow";
import { timeOf } from "../../components/mail/MailCalendar";
import { ymd, parseYmd, addMinutes, weekDays, monthDays, shiftView, onDay, inAllDayLane, dayLayout, defaultSlot, whenText, headline, doneText, ANSWERS, claudeAddable } from "../../lib/calendar";
import { Screen, Sheet, Toast, TAP, iconBtn, field } from "./kit";
import { usePush, PushPrompt, PushRow } from "./PushReminders";

const VIEW_KEY = "tenplus_pwa_cal_view";
const VIEWS = [{ id: "day", label: "Day" }, { id: "week", label: "Week" }, { id: "month", label: "Month" }];
const HOUR = 52;
const hourLabel = (h) => (h === 0 ? "" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`);
const dayName = (d, o = { weekday: "short", month: "short", day: "numeric" }) => parseYmd(d).toLocaleDateString("en-US", o);
const at9 = (d) => { const x = parseYmd(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate(), 9).getTime(); };
const byTime = (a, b) => (inAllDayLane(b) - inAllDayLane(a)) || ((a.start || 0) - (b.start || 0)) || String(a.title).localeCompare(String(b.title));

export default function PwaCalendar({ C, active }) {
  const [view, setView] = useState(() => { const v = loadPref(VIEW_KEY, "day"); return VIEWS.some((x) => x.id === v) ? v : "day"; });
  const [anchor, setAnchor] = useState(() => ymd(Date.now()));
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [cals, setCals] = useState(false);
  const [toast, setToast] = useState(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => keepPref(VIEW_KEY, view), [view]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(id); }, []);
  useEffect(() => { if (!toast) return undefined; const id = setTimeout(() => setToast(null), 3500); return () => clearTimeout(id); }, [toast]);
  const notify = useCallback((msg, t) => setToast({ msg, t, k: Date.now() }), []);

  const days = useMemo(() => monthDays(anchor), [anchor.slice(0, 7)]); // eslint-disable-line react-hooks/exhaustive-deps
  const cal = useCalendar({ C, days, notify, active });
  const push = usePush();
  const { boot, bootErr, data, loadErr, all, tz, loadEvents } = cal;
  const week = useMemo(() => weekDays(anchor), [anchor]);
  const { today, todays, next, meetings } = headline(all, { now, days: week });
  const thisWeek = week.includes(today);

  const newAt = (at, allDay) => {
    const slot = defaultSlot(Date.now(), at);
    setForm({ init: { title: "", allDay: !!allDay, date: slot.date, endDate: slot.date, start: slot.start, end: addMinutes(slot.start, 30), meet: true, guests: [] } });
  };
  const done = (ev, how) => { setForm(null); setOpen(null); notify(doneText(ev, how)); loadEvents(); };
  const goDay = (d) => { setAnchor(d); setView("day"); };

  const chip = (ev) => ({
    background: `color-mix(in srgb, ${ev.color || C.tealDot} ${C.mode === "light" ? 18 : 28}%, ${C.card})`,
    border: "none", borderLeft: `3px solid ${ev.color || C.tealDot}`, color: C.text, font: "inherit", textAlign: "left", cursor: "pointer",
    textDecoration: ev.myAnswer === "declined" ? "line-through" : "none", opacity: ev.myAnswer === "declined" ? 0.6 : 1, WebkitTapHighlightColor: "transparent",
  });
  const EventRow = ({ e }) => (
    <button onClick={() => setOpen(e)} style={{ ...chip(e), display: "block", width: "100%", boxSizing: "border-box", borderRadius: 10, padding: "9px 12px", minHeight: TAP }}>
      <div style={{ fontSize: 15, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</div>
      <div style={{ fontSize: 12.5, color: C.text2, marginTop: 1 }}>{inAllDayLane(e) ? "All day" : `${timeOf(e.start)} – ${timeOf(e.end)}`}{e.meet ? " · Meet" : ""}{e.location ? ` · ${e.location}` : ""}</div>
    </button>
  );
  const Nothing = ({ d }) => (
    <button onClick={() => newAt(at9(d))} style={{ border: "none", background: "none", color: C.faint, font: "inherit", fontSize: 14.5, textAlign: "left", padding: "10px 0", minHeight: TAP, cursor: "pointer" }}>Nothing — add one</button>
  );

  const label = view === "day" ? dayName(anchor, { weekday: "long", month: "short", day: "numeric" })
    : view === "week" ? (() => { const a = parseYmd(week[0]), b = parseYmd(week[6]); return a.getMonth() === b.getMonth() ? `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.getDate()}` : `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`; })()
    : parseYmd(anchor).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const dayView = () => {
    const evs = all.filter((e) => onDay(e, anchor));
    const lane = evs.filter(inAllDayLane).sort(byTime);
    return (
      <div>
        {lane.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>{lane.map((e) => <EventRow key={e.id} e={e} />)}</div>}
        <DayGrid C={C} day={anchor} today={today} now={now} all={all} chip={chip} onOpen={setOpen} onNew={newAt} />
      </div>
    );
  };

  const weekView = () => (
    <div>
      <DayStrip C={C} days={week} today={today} anchor={anchor} all={all} onPick={goDay} />
      {week.map((d) => {
        const evs = all.filter((e) => onDay(e, d)).sort(byTime);
        return (
          <div key={d} style={{ display: "flex", gap: 12, padding: "10px 0", borderTop: "1px solid " + C.border }}>
            <button onClick={() => goDay(d)} aria-label={`Open ${dayName(d, { weekday: "long", month: "long", day: "numeric" })}`}
              style={{ width: 44, flex: "none", textAlign: "center", border: "none", background: "none", font: "inherit", color: C.text, padding: 0, cursor: "pointer", alignSelf: "flex-start" }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: d === today ? C.tealText : C.faint }}>{dayName(d, { weekday: "short" })}</div>
              <div style={{ fontSize: 21, fontWeight: 800, color: d === today ? C.tealText : C.text }}>{parseYmd(d).getDate()}</div>
            </button>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              {evs.length ? evs.map((e) => <EventRow key={e.id + d} e={e} />) : <Nothing d={d} />}
            </div>
          </div>
        );
      })}
    </div>
  );

  const monthView = () => {
    const m = parseYmd(anchor).getMonth();
    const picked = all.filter((e) => onDay(e, anchor)).sort(byTime);
    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
          {days.slice(0, 7).map((d) => <div key={d} style={{ fontSize: 12, fontWeight: 700, color: C.faint, textAlign: "center", padding: "2px 0 6px" }}>{dayName(d, { weekday: "narrow" })}</div>)}
          {days.map((d) => {
            const x = parseYmd(d), evs = all.filter((e) => onDay(e, d)).sort(byTime);
            const isPicked = d === anchor, isToday = d === today, out = x.getMonth() !== m;
            return (
              <button key={d} onClick={() => (isPicked ? goDay(d) : setAnchor(d))} aria-label={`${dayName(d, { weekday: "long", month: "long", day: "numeric" })}${evs.length ? `, ${evs.length} ${evs.length === 1 ? "event" : "events"}` : ""}`} aria-pressed={isPicked}
                style={{ height: 52, border: "none", background: "none", font: "inherit", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "4px 0", WebkitTapHighlightColor: "transparent" }}>
                <span style={{ width: 32, height: 32, borderRadius: 99, lineHeight: "32px", textAlign: "center", fontSize: 15.5, fontWeight: isPicked || isToday ? 800 : 600,
                  background: isPicked ? (isToday ? C.tealDot : C.text) : "transparent", color: isPicked ? C.bg : isToday ? C.tealText : out ? C.faint : C.text }}>{x.getDate()}</span>
                <span style={{ display: "flex", gap: 3, height: 6 }}>{evs.slice(0, 3).map((e) => <span key={e.id} style={{ width: 6, height: 6, borderRadius: 99, background: e.color || C.tealDot, opacity: out ? 0.5 : 1 }} />)}</span>
              </button>
            );
          })}
        </div>
        <div style={{ borderTop: "1px solid " + C.border, marginTop: 6, paddingTop: 10 }}>
          <button onClick={() => goDay(anchor)} style={{ display: "flex", width: "100%", alignItems: "center", border: "none", background: "none", font: "inherit", color: C.text, padding: "4px 0 8px", cursor: "pointer" }}>
            <strong style={{ flex: 1, textAlign: "left", fontSize: 15 }}>{dayName(anchor, { weekday: "long", month: "long", day: "numeric" })}</strong>
            <span style={{ fontSize: 13.5, color: C.text2, fontWeight: 700 }}>Day ›</span>
          </button>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{picked.length ? picked.map((e) => <EventRow key={e.id} e={e} />) : <Nothing d={anchor} />}</div>
        </div>
      </div>
    );
  };

  if (bootErr) return <div role="alert" style={{ background: C.amberTint, border: "1px solid " + C.amberLine, color: C.amber, borderRadius: 12, padding: "12px 14px", fontSize: 14 }}>{bootErr}</div>;

  return (
    <div>
      <PushPrompt C={C} push={push} />
      {}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginBottom: 14 }}>
        <MiniTile C={C} label="Today" value={data ? todays.length : "–"} sub={todays.length ? todays.slice(0, 2).map((e) => e.title).join(" · ") : data ? "Nothing on" : ""} onClick={() => goDay(today)} />
        <MiniTile C={C} label="Next up" value={next ? <>{timeOf(next.start).replace(/ [AP]M$/, "")}<span style={{ fontSize: 13, fontWeight: 700, marginLeft: 3 }}>{timeOf(next.start).slice(-2)}</span></> : "–"} sub={next ? `${ymd(next.start) === today ? "" : dayName(ymd(next.start), { weekday: "short" }) + " · "}${next.title}` : data ? "Nothing coming" : ""} tone="teal" onClick={() => next && setOpen(next)} />
        <MiniTile C={C} label={thisWeek ? "Meetings this week" : "Meetings that week"} value={data ? meetings : "–"} onClick={() => setView("week")} />
      </div>

      {}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <div role="tablist" aria-label="Calendar view" style={{ display: "flex", flex: 1, background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: 3 }}>
          {VIEWS.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)}
              style={{ flex: 1, height: 36, border: "none", borderRadius: 9, background: view === v.id ? C.card : "transparent", boxShadow: view === v.id ? C.shadow : "none", color: view === v.id ? C.text : C.text2, font: "inherit", fontSize: 14.5, fontWeight: view === v.id ? 800 : 700, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>{v.label}</button>
          ))}
        </div>
        <button onClick={() => setCals(true)} aria-label="Calendars" title="Calendars" style={{ ...iconBtn(C), border: "1px solid " + C.border, background: C.card, width: 42, height: 42 }}><CalendarsIcon C={C} /></button>
        <button onClick={() => newAt(view === "day" && anchor !== today ? at9(anchor) : null)} aria-label="New event" title="New event" style={{ ...iconBtn(C), background: C.roseFill, color: "#fff", width: 42, height: 42, fontSize: 24, fontWeight: 400 }}>+</button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 2, marginBottom: 8 }}>
        <button onClick={() => setAnchor((a) => shiftView(a, view, -1))} aria-label={`Previous ${view}`} style={{ ...iconBtn(C), fontSize: 24 }}>‹</button>
        <strong style={{ flex: 1, textAlign: "center", fontSize: 16.5, color: C.text }}>{label}</strong>
        <button onClick={() => setAnchor((a) => shiftView(a, view, 1))} aria-label={`Next ${view}`} style={{ ...iconBtn(C), fontSize: 24 }}>›</button>
        <button onClick={() => setAnchor(today)}
          style={{ height: 34, padding: "0 12px", borderRadius: 999, border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>Today</button>
      </div>

      <div style={{ background: C.card, borderRadius: 16, boxShadow: C.shadow, border: "1px solid " + C.border, padding: view === "day" ? "10px 10px 6px" : "8px 12px 10px" }}>
        {loadErr && <div role="alert" style={{ color: C.rose, fontSize: 14, padding: "8px 2px" }}>{loadErr}</div>}
        {!data && !loadErr && <div aria-label="Loading" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 4 }}>{[0, 1, 2, 3].map((i) => <div key={i} className="tv-skeleton" style={{ height: 44, borderRadius: 10, background: C.inset }} />)}</div>}
        {data && (view === "day" ? dayView() : view === "week" ? weekView() : monthView())}
      </div>

      {cals && <CalendarsSheet C={C} cal={cal} push={push} onClose={() => setCals(false)} />}
      {open && <EventScreen C={C} ev={open} tz={tz} onClose={() => setOpen(null)}
        onRsvp={async (v) => { const r = await cal.rsvp(open, v); if (r) setOpen(r); }}
        onAddClaude={async () => { const r = await cal.addClaude(open); if (r) setOpen(r); }}
        onEdit={() => { setForm({ init: formFromEvent(open), event: open }); setOpen(null); }} />}
      {form && <CalendarEventForm C={C} sheet init={form.init} event={form.event} timeZone={tz}
        onDone={done} onClose={() => setForm(null)} onDeleted={() => { setForm(null); notify("Event deleted"); loadEvents(); }} />}
      <Toast C={C} toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

function MiniTile({ C, label, value, sub, tone, onClick }) {
  return (
    <button onClick={onClick} style={{ minWidth: 0, textAlign: "left", background: tone === "teal" ? C.tealTint : C.card, border: "1px solid " + (tone === "teal" ? C.tealLine : C.border), borderRadius: 14, boxShadow: C.shadow,
      padding: "10px 10px 9px", font: "inherit", color: C.text, cursor: "pointer", WebkitTapHighlightColor: "transparent", display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: tone === "teal" ? C.tealText : C.text2, lineHeight: 1.25, minHeight: 30 }}>{label}</span>
      <span style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{value}</span>
      <span style={{ fontSize: 12, color: C.text2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", minHeight: 15 }}>{sub}</span>
    </button>
  );
}

function DayStrip({ C, days, today, anchor, all, onPick }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", paddingBottom: 6 }}>
      {days.map((d) => {
        const x = parseYmd(d), n = all.filter((e) => onDay(e, d)).length, on = d === anchor;
        return (
          <button key={d} onClick={() => onPick(d)} aria-label={`${x.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}, ${n} ${n === 1 ? "event" : "events"}`}
            style={{ border: "none", background: "none", font: "inherit", padding: "4px 0", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, WebkitTapHighlightColor: "transparent" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: d === today ? C.tealText : C.faint }}>{x.toLocaleDateString("en-US", { weekday: "narrow" })}</span>
            <span style={{ width: 32, height: 32, lineHeight: "32px", borderRadius: 99, textAlign: "center", fontSize: 15.5, fontWeight: 800, background: on ? (d === today ? C.tealDot : C.text) : "transparent", color: on ? C.bg : d === today ? C.tealText : C.text }}>{x.getDate()}</span>
            <span style={{ width: 5, height: 5, borderRadius: 99, background: n ? C.text2 : "transparent" }} />
          </button>
        );
      })}
    </div>
  );
}

function DayGrid({ C, day, today, now, all, chip, onOpen, onNew }) {
  const scroller = useRef(null);
  const n = new Date(now);
  const nowMin = n.getHours() * 60 + n.getMinutes();
  const items = dayLayout(all, day);
  useEffect(() => {
    if (!scroller.current) return;
    const first = items[0]?.top;
    const mins = day === today ? Math.max(0, nowMin - 60) : first != null ? Math.max(0, first - 30) : 7.5 * 60;
    scroller.current.scrollTop = mins / 60 * HOUR;
  }, [day]); // eslint-disable-line react-hooks/exhaustive-deps -- once per day shown
  const x = parseYmd(day);
  return (
    <div ref={scroller} style={{ height: "min(60dvh, 560px)", overflowY: "auto", WebkitOverflowScrolling: "touch", position: "relative" }}>
      <div style={{ display: "grid", gridTemplateColumns: "48px minmax(0, 1fr)", height: HOUR * 24, position: "relative" }}>
        <div style={{ position: "relative" }}>
          {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ position: "absolute", top: h * HOUR - 8, right: 8, fontSize: 12, color: C.faint, whiteSpace: "nowrap" }}>{hourLabel(h)}</span>)}
        </div>
        <div data-day={day} aria-label={`Hours of ${day}`}
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
            const mins = Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR * 2) * 30));
            onNew(new Date(x.getFullYear(), x.getMonth(), x.getDate(), Math.floor(mins / 60), mins % 60).getTime());
          }}
          style={{ position: "relative", borderLeft: "1px solid " + C.border, cursor: "pointer",
            backgroundImage: `repeating-linear-gradient(to bottom, ${C.border} 0, ${C.border} 1px, transparent 1px, transparent ${HOUR}px)` }}>
          {items.map(({ ev, top, height, col, cols: k }) => (
            <button key={ev.id} onClick={() => onOpen(ev)} title={`${ev.title} · ${timeOf(ev.start)} – ${timeOf(ev.end)}`}
              style={{ ...chip(ev), position: "absolute", top: top / 60 * HOUR + 1, height: Math.max(24, height / 60 * HOUR - 2), left: `calc(${(col / k) * 100}% + 3px)`, width: `calc(${100 / k}% - 6px)`,
                borderRadius: 8, padding: "3px 8px", overflow: "hidden", boxSizing: "border-box" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: height > 40 ? "normal" : "nowrap", lineHeight: 1.25 }}>{ev.title}</div>
              {height >= 40 && <div style={{ fontSize: 12, color: C.text2 }}>{timeOf(ev.start)} – {timeOf(ev.end)}{ev.meet ? " · Meet" : ""}</div>}
            </button>
          ))}
          {day === today && <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top: nowMin / 60 * HOUR, height: 2, background: C.roseFill, pointerEvents: "none" }}><span style={{ position: "absolute", left: -5, top: -4, width: 10, height: 10, borderRadius: 99, background: C.roseFill }} /></div>}
        </div>
      </div>
    </div>
  );
}

function CalendarsSheet({ C, cal, push, onClose }) {
  const { boot, data, cals, rows, isShown, showOs, toggle, toggleGroup, addToGroup, removeFromGroup, addCalendar, removeCalendar, setOsSync } = cal;
  const [adding, setAdding] = useState("");
  const [hideScope, setHideScope] = useState(() => loadPref("tenplus_cal_scope_note", false));
  const row = { display: "flex", alignItems: "center", gap: 12, minHeight: TAP, cursor: "pointer", fontSize: 15.5, color: C.text, flex: 1, minWidth: 0 };
  const box = (color) => ({ width: 22, height: 22, accentColor: color, flex: "none", margin: 0 });
  return (
    <Sheet C={C} title="Calendars" onClose={onClose}>
      {!boot && <div style={{ color: C.text2, fontSize: 14, padding: "8px 0" }}>Loading…</div>}
      {rows.map((r) => (r.kind === "group" ? (
        <CalendarGroupRow key={"g:" + r.group.name} C={C} phone group={r.group} members={r.members} isShown={isShown} toggle={toggle} toggleGroup={toggleGroup} addToGroup={addToGroup} removeFromGroup={removeFromGroup} />
      ) : ((c) => (
        <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <label style={row}>
            <input type="checkbox" checked={isShown(c)} onChange={(e) => toggle(c.id, e.target.checked)} style={box(c.color || C.tealDot)} />
            <span style={{ width: 12, height: 12, borderRadius: 4, background: c.color || C.tealDot, flex: "none" }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: c.primary ? 800 : 600 }}>{c.primary ? "You" : c.name}</span>
          </label>
          {c.added && !c.primary && <button onClick={() => removeCalendar(c.id)} aria-label={`Remove calendar ${c.name}`} style={iconBtn(C)}>✕</button>}
        </div>
      ))(r.cal)))}
      {boot && (
        <label style={row}>
          <input type="checkbox" checked={showOs} onChange={(e) => toggle("os", e.target.checked)} style={box(C.violetDot)} />
          <span style={{ width: 12, height: 12, borderRadius: 4, background: C.violetDot, flex: "none" }} />
          <span style={{ fontWeight: 600 }}>TenPlus Events</span>
        </label>
      )}
      {Object.entries(data?.errors || {}).filter(([id]) => cals.some((c) => c.id === id)).map(([id, msg]) => (
        <div key={id} role="alert" style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.amberTint, border: "1px solid " + C.amberLine, color: C.amber, borderRadius: 12, padding: "8px 4px 8px 12px", fontSize: 13.5, margin: "6px 0" }}>
          <span style={{ flex: 1 }}>{(boot?.calendars || []).find((c) => c.id === id)?.name || id}: {msg}</span>
          <button onClick={() => toggle(id, false)} aria-label="Hide this calendar" style={{ ...iconBtn(C), width: 32, height: 32, color: C.amber }}>✕</button>
        </div>
      ))}
      {boot && boot.listScope === false && !hideScope && (
        <div role="alert" style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.amberTint, border: "1px solid " + C.amberLine, color: C.amber, borderRadius: 12, padding: "8px 4px 8px 12px", fontSize: 13.5, margin: "6px 0" }}>
          <span style={{ flex: 1 }}>Reconnect Google once on the desktop to list every calendar you subscribe to. Until then: your own, plus any you add by address.</span>
          <button onClick={() => { setHideScope(true); keepPref("tenplus_cal_scope_note", true); }} aria-label="Dismiss" style={{ ...iconBtn(C), width: 32, height: 32, color: C.amber }}>✕</button>
        </div>
      )}
      <form onSubmit={async (e) => { e.preventDefault(); if (await addCalendar(adding)) setAdding(""); }} style={{ display: "flex", gap: 8, margin: "10px 0 4px" }}>
        <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a calendar (email)" aria-label="Add a calendar by its address" type="email" inputMode="email" autoCapitalize="off" style={field(C)} />
        <button type="submit" disabled={!adding.trim()} style={{ flex: "none", height: TAP, padding: "0 16px", borderRadius: 12, border: "none", background: adding.trim() ? C.text : C.inset, color: adding.trim() ? C.bg : C.faint, font: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>Add</button>
      </form>
      {boot && (
        <label style={{ ...row, alignItems: "flex-start", gap: 12, paddingTop: 12, marginTop: 8, borderTop: "1px solid " + C.border, fontSize: 14.5, lineHeight: 1.4 }}>
          <input type="checkbox" checked={!!boot.osEvents} onChange={(e) => setOsSync(e.target.checked)} style={{ ...box(C.violetDot), marginTop: 1 }} />
          <span>Put the OS's Events on my Google Calendar</span>
        </label>
      )}
      <PushRow C={C} push={push} />
    </Sheet>
  );
}

function EventScreen({ C, ev, tz, onClose, onRsvp, onEdit, onAddClaude }) {
  const [adding, setAdding] = useState(false);
  const guests = ev.guests || [];
  const asGuest = ev.myAnswer && !ev.mine;
  const pill = (a) => ({ accepted: [C.tealTint, C.tealText], declined: [C.roseTint, C.rose], tentative: [C.amberTint, C.amber] }[a] || [C.inset, C.text2]);
  return (
    <Screen C={C} title="Event" label="Event" onBack={onClose}
      right={!ev.os && ev.mine && ev.editable ? <button onClick={onEdit} style={{ ...iconBtn(C), width: "auto", padding: "0 10px", color: C.rose, fontSize: 16, fontWeight: 700 }}>Edit</button> : null}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <span style={{ width: 14, height: 14, borderRadius: 4, background: ev.color || C.tealDot, marginTop: 7, flex: "none" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 21, lineHeight: 1.3, color: C.text }}>{ev.title}</h2>
          <div style={{ fontSize: 15, color: C.text2, marginTop: 4 }}>{whenText(ev, ev.allDay ? null : tz)}</div>
          {ev.series && <div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>↻ Repeating event</div>}
          <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>{ev.os ? "TenPlus Events (the OS)" : ev.calendar || "Your calendar"}{ev.organizer && !ev.mine ? ` · organized by ${ev.organizer}` : ""}</div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 16, fontSize: 15, color: C.text }}>
        {ev.meet && (
          <a href={ev.meet} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 48, borderRadius: 12, background: C.roseFill, color: "#fff", fontWeight: 800, textDecoration: "none", fontSize: 16 }}>Join Google Meet</a>
        )}
        {onAddClaude && claudeAddable(ev) && (
          <button disabled={adding} onClick={async () => { setAdding(true); await onAddClaude(); setAdding(false); }}
            style={{ height: 48, borderRadius: 12, border: "1px solid " + C.border, background: C.card, color: C.text, fontWeight: 800, font: "inherit", fontSize: 16, cursor: "pointer" }}>{adding ? "Adding a Meet link…" : "Add Claude ↗"}</button>
        )}
        {onAddClaude && claudeAddable(ev) && !ev.meet && <div style={{ fontSize: 13, color: C.text2, marginTop: -6 }}>Adds a Meet link first. In person: join it on this phone in the room, mic on, and Claude listens. Ask everyone first.</div>}
        {ev.location && <div>📍 {ev.location}</div>}
        {asGuest && (
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text2, marginBottom: 6 }}>Going?</div>
            <div style={{ display: "flex", gap: 8 }}>
              {[["accepted", "Yes"], ["tentative", "Maybe"], ["declined", "No"]].map(([v, l]) => (
                <button key={v} onClick={() => onRsvp(v)} aria-pressed={ev.myAnswer === v}
                  style={{ flex: 1, height: TAP, borderRadius: 12, border: "1px solid " + (ev.myAnswer === v ? C.text : C.border), background: ev.myAnswer === v ? C.text : C.card, color: ev.myAnswer === v ? C.bg : C.text, font: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>{l}</button>
              ))}
            </div>
          </div>
        )}
        {guests.length > 0 && (
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text2, marginBottom: 4 }}>{guests.length} {guests.length === 1 ? "guest" : "guests"}</div>
            {guests.map((g) => {
              const [bg, fg] = pill(g.answer);
              return (
                <div key={g.email} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 36 }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name || g.email}{g.self ? " (you)" : ""}{g.organizer ? " · organizer" : ""}</span>
                  <span style={{ fontSize: 12.5, fontWeight: 700, background: bg, color: fg, borderRadius: 999, padding: "3px 10px", flex: "none" }}>{ANSWERS[g.answer] || g.answer}</span>
                </div>
              );
            })}
          </div>
        )}
        {ev.description && <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", background: C.inset, borderRadius: 12, padding: "10px 12px", fontSize: 14.5 }}>{ev.description.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")}</div>}
        {ev.os && <div style={{ fontSize: 14, color: C.text2 }}>Change it on Sales & Marketing › Events — the calendar follows.</div>}
        {ev.link && <a href={ev.link} target="_blank" rel="noreferrer" style={{ fontSize: 14.5, color: C.text2 }}>Open in Google Calendar ↗</a>}
      </div>
    </Screen>
  );
}

function CalendarsIcon({ C }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="13" height="13" rx="2.5" stroke={C.text2} strokeWidth="1.7" />
      <path d="M8 21h10.5A2.5 2.5 0 0 0 21 18.5V9" stroke={C.text2} strokeWidth="1.7" strokeLinecap="round" />
      <path d="M3 9.5h13" stroke={C.text2} strokeWidth="1.7" />
    </svg>
  );
}

