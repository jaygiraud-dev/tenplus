import { useState } from "react";
import "../../styles/gantt-directions.css";
import { runName, isClosed, progressOf, noteLines } from "../../lib/runProjects";

const foldKey = (n) => `tenplus_run_open_${n}`;
const endLabel = (t) => (Number.isFinite(t.done_at) ? new Date(t.done_at) : Number.isFinite(t.end) ? new Date(t.end) : null)?.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function RunProjectArea({ run, tasks = [], onPatch, onOpen, children }) {
  const closed = isClosed(run);
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(foldKey(run.run)); return v == null ? !closed : v === "1"; } catch { return !closed; } });
  const toggle = () => setOpen((v) => { try { localStorage.setItem(foldKey(run.run), v ? "0" : "1"); } catch {  } return !v; });
  const { done: d0, total: t0 } = progressOf(tasks, run);
  const lines = noteLines(run);
  const done = d0 + lines.filter((l) => l.done).length, total = t0 + lines.length;
  const chip = { border: "1px solid var(--line, var(--text2))", background: "transparent", color: "var(--text)", borderRadius: 999, padding: "4px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
  return (
    <div className="gd" style={{ margin: "0 0 16px" }} data-run={run.run}>
      <div className="stage">
        <div className="gd-bar" style={open ? undefined : { marginBottom: 0 }}>
          <button className="foldBtn" aria-expanded={open} onClick={toggle} title={open ? "Fold this run" : "Show this run"}><span className="caret">{open ? "▾" : "▸"}</span><h3>{runName(run.run)}</h3></button>
          <span className="meta">
            {closed ? `Closed${endLabel(run) ? ` ${endLabel(run)}` : ""}` : "Open"}
            {total ? ` · ${done} of ${total} tasks done` : " · no tasks yet"}
          </span>
          <span className="sp" />
          <button type="button" style={chip} onClick={() => onOpen(run.id)}>Open project ›</button>
          <button type="button" style={{ ...chip, marginLeft: 8 }} onClick={() => onPatch(run.id, { s: closed ? "in_progress" : "done" })}>{closed ? "Reopen run" : "Close run"}</button>
        </div>
      </div>
      {!closed && children}
    </div>
  );
}
