import { useEffect, useMemo, useState } from "react";
import "../../styles/gantt-directions.css";
import InboundRoadmap from "./InboundRoadmap";
import RunProjectArea from "./RunProjectArea";
import { loadRun1Inbound } from "../../lib/run1Inbound";
import { runProjects, areaOrder, nextRun, newRunProject, runName, taskLaneRows } from "../../lib/runProjects";

const KEY = "tenplus_inbound_open";
const OPEN_EVENT = "tenplus:run1-inbound";
export function openRun1Inbound() {
  try { localStorage.setItem(KEY, "1"); } catch {  }
  setTimeout(() => window.dispatchEvent(new Event(OPEN_EVENT)), 50);
}

export default function Run1InboundSection({ supabase, tasks = [], onPatch, onOpen, onAddRun, onAddTask }) {
  const [run1, setRun1] = useState(null);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } });
  useEffect(() => {
    let alive = true;
    loadRun1Inbound(supabase).then((r) => { if (alive) setRun1(r); }, (e) => { if (alive) setRun1({ error: e.message || String(e) }); });
    return () => { alive = false; };
  }, [supabase]);
  useEffect(() => {
    const show = () => { setOpen(true); document.getElementById("run1-inbound")?.scrollIntoView({ behavior: "smooth", block: "start" }); };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  const toggle = () => setOpen((v) => { try { localStorage.setItem(KEY, v ? "0" : "1"); } catch {  } return !v; });
  const runs = runProjects(tasks);
  const laneRun = runs.find((r) => r.inbound);
  const taskRows = useMemo(() => (laneRun ? taskLaneRows(tasks, laneRun) : []), [tasks, laneRun]);
  const lanes = run1?.tl
    ? <InboundRoadmap tl={run1.tl} taskRows={taskRows} onOpenTask={onOpen} open={open} onToggle={toggle} production={run1.production} />
    : <div className="stage" style={{ marginBottom: 16, padding: "16px 24px" }}><div className="gd-bar" style={{ margin: 0 }}><h3>Run 1 inbound</h3><span className="meta">{run1?.error ? `Couldn't load — ${run1.error}` : "Loading…"}</span></div></div>;

  const next = nextRun(runs);
  const btn = { border: "1px solid var(--text2)", background: "transparent", color: "var(--text)", borderRadius: 999, padding: "8px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
  return (
    <div className="gd tv-enter" id="run1-inbound">
      <div className="gd-wrap" style={{ paddingBottom: 0 }}>
        {}
        {!runs.length && <>{lanes}<div style={{ margin: "0 0 16px" }}><button type="button" style={btn} onClick={() => onAddRun?.(newRunProject({ no: 1 }))}>Make Run 1 a project</button></div></>}
        {areaOrder(runs).map((r) => (
          <RunProjectArea key={r.id} run={r} tasks={tasks} onPatch={onPatch} onOpen={onOpen}>{r.inbound ? lanes : null}</RunProjectArea>
        ))}
        {runs.length > 0 && (
          <div style={{ margin: "0 0 16px" }}>
            {next.can
              ? <button type="button" style={btn} onClick={() => onAddRun?.(newRunProject({ no: next.no }))}>+ Add {runName(next.no)} as its own project</button>
              : <span style={{ fontSize: 12.5, color: "var(--text2)" }}>{next.why} — close it to add {runName(next.no)}.</span>}
          </div>
        )}
      </div>
    </div>
  );
}
