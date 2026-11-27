import { useEffect, useState } from "react";
import "../../styles/gantt-directions.css";
import InboundRoadmap from "./InboundRoadmap";
import { loadRun1Inbound } from "../../lib/run1Inbound";

const KEY = "tenplus_inbound_open";
const OPEN_EVENT = "tenplus:run1-inbound";
export function openRun1Inbound() {
  try { localStorage.setItem(KEY, "1"); } catch {  }
  setTimeout(() => window.dispatchEvent(new Event(OPEN_EVENT)), 50);
}

export default function Run1InboundSection({ supabase }) {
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
  return (
    <div className="gd tv-enter" id="run1-inbound">
      <div className="gd-wrap" style={{ paddingBottom: 0 }}>
        {run1?.tl
          ? <InboundRoadmap tl={run1.tl} open={open} onToggle={toggle} production={run1.production} />
          : <div className="stage" style={{ marginBottom: 16, padding: "16px 24px" }}><div className="gd-bar" style={{ margin: 0 }}><h3>Run 1 inbound</h3><span className="meta">{run1?.error ? `Couldn't load — ${run1.error}` : "Loading…"}</span></div></div>}
      </div>
    </div>
  );
}
