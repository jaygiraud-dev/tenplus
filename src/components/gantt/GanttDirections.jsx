import { useState } from "react";
import "../../styles/gantt-directions.css";
import GanttRoadmap from "./GanttRoadmap";
import GanttCountdown from "./GanttCountdown";

const KEY = "tenplus_gantt_style";
export const GANTT_STYLES = [
  { k: "a", l: "Roadmap", b: "A" },
  { k: "b", l: "Run 1", b: "B" },
  { k: "classic", l: "Classic" },
];
export function useGanttStyle() {
  const [style, setStyle] = useState(() => { try { return localStorage.getItem(KEY) || "a"; } catch { return "a"; } });
  const set = (s) => { setStyle(s); try { localStorage.setItem(KEY, s); } catch {  } };
  return [GANTT_STYLES.some((x) => x.k === style) ? style : "a", set];
}

export function GanttStyleSwitch({ style, onChange, compact }) {
  return (
    <div className="gd" style={compact ? { display: "flex", justifyContent: "center", padding: "8px 0" } : undefined}>
      <div className="seg" role="tablist" aria-label="Gantt view">
        {GANTT_STYLES.map((s) => (
          <button key={s.k} role="tab" aria-selected={style === s.k} className={style === s.k ? "on" : ""} onClick={() => onChange(s.k)}>
            {s.b && <b>{s.b}</b>}{s.l}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function GanttDirections({ style, onChange, onAdd, ...props }) {
  return (
    <div className="gd tv-enter">
      <div className="gd-wrap">
        <div className="gd-bar" style={{ justifyContent: "center" }}>
          <GanttStyleSwitch style={style} onChange={onChange} />
          {onAdd && <button className="gd-add" onClick={onAdd} aria-label="New project" title="New project">+</button>}
        </div>
        {style === "b" ? <GanttCountdown {...props} /> : <GanttRoadmap {...props} />}
      </div>
    </div>
  );
}
