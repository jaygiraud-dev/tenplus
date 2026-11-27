import { useMemo, useState } from "react";
import { Card, Button, Pill } from "../ui.jsx";
import { capacityOf, personLoad, suggestMoves, moveToNextWeek, weekStart, weekKey, hoursIn, workNow, SIZES } from "../../lib/workload.js";
import { priorityOf } from "../../lib/taskAgenda.js";

const NAME = { dylan: "Dylan", hendra: "Hendra" };
const INDENT = "clamp(0px, calc(10vw - 30px), 66px)";
const h = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 2) / 2) + "h";

function Bar({ C, load, cap }) {
  const max = Math.max(load, cap) * 1.08 || 1;
  const fits = Math.min(load, cap), extra = Math.max(0, load - cap);
  const overTone = extra > cap * 0.2 ? C.roseFill : C.amberDot;
  return (
    <div aria-hidden="true" style={{ position: "relative", height: 10, borderRadius: 6, background: C.inset, overflow: "hidden", flex: 1, minWidth: 120, display: "flex" }}>
      <div style={{ width: (100 * fits) / max + "%", height: "100%", background: C.teal, transition: "width 500ms" }} />
      <div style={{ width: (100 * extra) / max + "%", height: "100%", background: overTone, transition: "width 500ms" }} />
      <div title="Capacity" style={{ position: "absolute", top: 0, bottom: 0, left: (100 * cap) / max + "%", width: 2, background: C.text }} />
    </div>
  );
}

function CapacityEdit({ C, person, cap, onSet }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(cap.how === "set" ? String(cap.hours) : "");
  const save = () => { setEditing(false); const n = Number(v); onSet(person, v.trim() === "" ? null : Number.isFinite(n) && n > 0 ? n : null); };
  const how = cap.how === "set" ? "set by you" : cap.how === "learned" ? "learned from the last 3 weeks" : "a starting guess until 3 weeks of ticked projects";
  if (editing) return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      <input autoFocus type="number" min="1" max="80" value={v} placeholder={String(cap.hours)} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(false); }}
        aria-label={"Project hours a week for " + NAME[person]} style={{ width: 64, padding: "4px 6px", fontSize: 14, background: C.inputBg, color: C.text, border: "1px solid " + C.border, borderRadius: 6 }} />
      <span style={{ fontSize: 12.5, color: C.faint }}>h a week · empty = learn it</span>
    </span>
  );
  return (
    <button onClick={() => setEditing(true)} title={"Capacity: " + how + ". Click to change."}
      style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 12.5, color: C.faint, cursor: "pointer", textDecoration: "underline dotted", textAlign: "left" }}>
      ~{cap.hours}h a week ({how})
    </button>
  );
}

export default function WorkloadCard({ C, tasks, people, capacity = {}, onSetCapacity, onPatch, onEdit }) {
  const real = Date.now();
  const now = workNow(real);
  const ahead = now !== real;
  const ws = weekStart(now), nws = ws + 7 * 86400000 + 3 * 3600000;
  const rows = useMemo(() => people.map((p) => {
    const cap = capacityOf(tasks, p, capacity, now);
    const load = personLoad(tasks, p, ws, now);
    const next = personLoad(tasks, p, weekStart(nws), now);
    const sug = suggestMoves(tasks, p, cap.hours, now);
    const unsized = tasks.filter((t) => (t.o === p || t.o === "both") && (t.s || "todo") !== "done" && !SIZES[t.size] && hoursIn(t, ws, ws + 7 * 86400000, now) > 0).length;
    return { p, cap, load, next, sug, unsized };
  }), [tasks, people, capacity]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return null;

  return (
    <Card C={C} title={ahead ? "Next week's workload" : "This week's workload"} style={{ marginBottom: 8 }}>
      <div style={{ display: "grid", gap: 18 }}>
        {rows.map(({ p, cap, load, next, sug, unsized }) => {
          const over = load - cap.hours;
          return (
            <div key={p} data-person={p}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: 15, fontWeight: 800, color: C.text, minWidth: 54 }}>{NAME[p] || p}</span>
                <Bar C={C} load={load} cap={cap.hours} />
                <span style={{ fontSize: 14, color: C.text, whiteSpace: "nowrap" }}>
                  <b>{h(load)}</b> of ~{cap.hours}h
                  {over >= 1 ? <span style={{ color: over > cap.hours * 0.2 ? C.rose : C.amber, fontWeight: 700 }}> · {h(over)} over</span> : <span style={{ color: C.teal, fontWeight: 700 }}> · fits</span>}
                </span>
              </div>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 4, paddingLeft: INDENT, fontSize: 12.5, color: C.faint }}>
                <span>{ahead ? "The week after" : "Next week"} {h(next)}</span>
                <CapacityEdit C={C} person={p} cap={cap} onSet={onSetCapacity} />
                {unsized > 0 && <span>{unsized} {unsized === 1 ? "project has" : "projects have"} no size, counted as half a day</span>}
              </div>
              {sug.moves.length > 0 && (
                <div style={{ marginTop: 10, marginLeft: INDENT, background: C.inset, borderRadius: 10, padding: "10px 14px" }}>
                  <div style={{ fontSize: 13.5, color: C.text2, marginBottom: 6 }}>
                    To fit the week, these could wait a week{sug.covered ? "" : " — and it would still be about " + h(Math.max(0, over - sug.moves.reduce((s, m) => s + m.hours, 0))) + " over; the rest is High or holds up other work"}:
                  </div>
                  {sug.moves.map(({ task, hours }) => (
                    <div key={task.id} data-suggest={task.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "6px 0", borderTop: "1px solid " + C.border }}>
                      {onEdit
                        ? <button type="button" data-workload-open={task.id} onClick={() => onEdit(task.id)} title="Open this project" style={{ flex: 1, minWidth: 180, fontSize: 14, color: C.text, fontWeight: 600, textAlign: "left", background: "none", border: "none", padding: 0, cursor: "pointer", textDecoration: "underline", textDecorationColor: C.border || "currentColor", textUnderlineOffset: 3, fontFamily: "inherit" }}>{task.name} ›</button>
                        : <span style={{ flex: 1, minWidth: 180, fontSize: 14, color: C.text, fontWeight: 600 }}>{task.name}</span>}
                      {priorityOf(task) === "low" ? <Pill C={C}>Low</Pill> : null}
                      <span style={{ fontSize: 12.5, color: C.text2, whiteSpace: "nowrap" }}>{h(hours)} {ahead ? "next week" : "this week"}</span>
                      <Button C={C} onClick={() => onPatch(task.id, moveToNextWeek(task, now))} style={{ fontSize: 13, padding: "6px 12px", minHeight: 34 }}>{ahead ? "Move to the week after" : "Move to next week"}</Button>
                      <button onClick={() => onPatch(task.id, { keep_wk: weekKey(now) })} style={{ background: "none", border: "none", color: C.text2, font: "inherit", fontSize: 13, cursor: "pointer", padding: "6px 4px" }}>Keep</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
