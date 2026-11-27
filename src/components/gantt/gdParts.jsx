import { useEffect, useRef, useState } from "react";
import { badgeText } from "../../lib/ganttDirections";

const P = {
  product: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 14h9",
  brand: "M12 3l1.8 4.6L18.5 9.5l-4.7 1.9L12 16l-1.8-4.6L5.5 9.5l4.7-1.9zM18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z",
  tech: "M3 5h18v11H3zM8 20h8M12 16v4",
  events: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  affiliates: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.3 2.9-6 6.5-6s6.5 2.7 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.4.8 3.5 2.9 3.5 5.5",
  growth: "M3 17l6-6 4 4 8-8M15 7h6v6",
  finance: "M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.6 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3",
  check: "M4 12.5l5 5L20 6.5",
  flag: "M5 21V4M5 4h12l-2.5 4L17 12H5",
  dot: "M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
};
export const Icon = ({ k, style }) => <svg className="ico" viewBox="0 0 24 24" style={style}><path d={P[k] || P.dot} /></svg>;

export function Avatars({ o }) {
  if (!o) return null;
  return (
    <span className="avs">
      {(o === "hendra" || o === "both") && <span className="av j">H</span>}
      {(o === "dylan" || o === "both") && <span className="av a">D</span>}
    </span>
  );
}
export const avatarCount = (o) => (o === "both" ? 2 : o ? 1 : 0);

export function Badge({ v }) {
  const t = badgeText(v);
  return t ? <span className={"badge " + v.st}>{t}</span> : null;
}

export function Ring({ v }) {
  if (!v.subs) return null;
  const r = 19, c = 2 * Math.PI * r, p = v.sub / v.subs;
  const col = v.st === "late" || v.st === "block" ? "var(--roseFill)" : v.st === "wait" ? "var(--amberDot)" : "var(--tealDot)";
  return (
    <span className="ring">
      <svg viewBox="0 0 46 46">
        <circle cx="23" cy="23" r={r} fill="none" stroke="var(--border)" strokeWidth="4" />
        <circle cx="23" cy="23" r={r} fill="none" stroke={col} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(c * p).toFixed(1)} ${c.toFixed(1)}`} />
      </svg>
      <span>{v.sub}/{v.subs}</span>
    </span>
  );
}

let ctx = null;
export function textWidth(s, font = "800 14px Inter, system-ui, sans-serif") {
  if (typeof document === "undefined") return String(s).length * 8;
  if (!ctx) ctx = document.createElement("canvas").getContext("2d");
  ctx.font = font;
  return ctx.measureText(String(s)).width;
}
export const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function tipOf(v, fmtDay) {
  return [v.name, `${fmtDay(v.a)} → ${fmtDay(v.b)}`, badgeText(v), v.subs ? `${v.sub}/${v.subs} tasks` : "", v.next ? `Next: ${v.next}` : ""].filter(Boolean).join("\n");
}

export function useFolded(storageKey) {
  const [folded, setFolded] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storageKey) || "[]")); } catch { return new Set(); }
  });
  const toggle = (k) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    try { localStorage.setItem(storageKey, JSON.stringify([...next])); } catch {  }
    return next;
  });
  return [folded, toggle];
}

export function FoldChip({ folded, onToggle, children }) {
  return (
    <div className="lchip fold" role="button" tabIndex={0} aria-expanded={!folded} title={folded ? "Show this section" : "Fold this section"}
      onClick={onToggle} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}>
      {children}
      <span className="caret">{folded ? "▸" : "▾"}</span>
    </div>
  );
}
