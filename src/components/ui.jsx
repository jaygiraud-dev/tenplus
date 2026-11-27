
import { useState, useRef, useLayoutEffect } from "react";
import { useCountUp, useChanged } from "../lib/motion";

export function tone(C, t) {
  switch (t) {
    case "rose":   return { fg: C.rose, dot: C.roseFill, tint: C.roseTint, line: C.roseLine, soft: C.roseSoft, solid: C.roseFill, on: "#FFFFFF" };
    case "amber":  return { fg: C.amber, dot: C.amberDot, tint: C.amberTint, line: C.amberLine, soft: C.amber, solid: C.amberDot, on: "#0B1F30" };
    case "teal":   return { fg: C.tealText, dot: C.tealDot, tint: C.tealTint, line: C.tealLine, soft: C.tealText, solid: "#267A41", on: "#FFFFFF" };
    case "gold":   return { fg: C.goldText, dot: C.goldText, tint: C.goldTint, line: C.border, soft: C.goldText, solid: "#E2F74B", on: "#0B1F30" };
    case "violet": return { fg: C.violet, dot: C.violetDot, tint: C.violetTint, line: C.border, soft: C.violet, solid: "#055787", on: "#FFFFFF" };
    default:       return { fg: C.text, dot: C.faint, tint: C.inset, line: C.border, soft: C.text2, solid: C.text, on: C.bg };
  }
}

export function accent(C) {
  return {
    fg: C.acc || C.text, dot: C.accDot || C.faint, tint: C.accTint || C.inset, line: C.accLine || C.border,
    solid: C.accSolid || C.text, on: C.accOn || C.bg,
  };
}

export const NUM = { fontVariantNumeric: "tabular-nums" };
export const DISPLAY = "'Inter', Georgia, serif";

export function PageHeader({ C, eyebrow, title, info, right, style }) {
  return (
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 24, ...style }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        {eyebrow && <div style={{ fontSize: 14, color: accent(C).fg, fontWeight: 700 }}>{eyebrow}</div>}
        <h1 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 32, fontWeight: 700, letterSpacing: "-0.01em", lineHeight: 1.15, color: C.text, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span aria-hidden="true" style={{ width: 6, height: 28, borderRadius: 3, background: accent(C).dot, flex: "none" }} />
          {title}{info}
        </h1>
      </div>
      {right && <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{right}</div>}
    </header>
  );
}

export function Card({ C, title, right, children, flush, style, bodyStyle, id, tone: t }) {
  const a = accent(C), k = t ? tone(C, t) : null;
  const head = !!(title || right);
  return (
    <section id={id} style={{ background: C.card, borderStyle: "solid", borderWidth: head ? "4px 1px 1px" : "1px", borderColor: head ? `${k ? k.dot : a.dot} ${C.border} ${C.border}` : C.border, borderRadius: 16, boxShadow: C.shadow, overflow: "hidden", minWidth: 0, ...style }}>
      {head && (
        <div style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {typeof title === "string" ? <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 19, fontWeight: 600, color: k ? k.fg : C.text }}>{title}</h2> : title}
          {right}
        </div>
      )}
      <div className={flush ? "tv-stagger" : undefined} style={{ padding: flush ? 0 : (title || right) ? "0 20px 18px" : "18px 20px", ...bodyStyle }}>{children}</div>
    </section>
  );
}

export function CardTitle({ C, dot, children }) {
  return (
    <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 19, fontWeight: 600, color: C.text, display: "flex", alignItems: "center", gap: 8 }}>
      {dot && <span style={{ width: 8, height: 8, borderRadius: "50%", background: dot, flex: "none" }} />}
      {children}
    </h2>
  );
}

function useFitScale(key) {
  const box = useRef(null);
  const measure = useRef(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => {
      const room = box.current?.clientWidth, need = measure.current?.offsetWidth;
      if (!room || !need) return;
      const next = Math.min(1, room / need);
      setScale((s) => (Math.abs(s - next) < 0.01 ? s : next));
    };
    fit();
    document.fonts?.ready?.then(fit);
    if (typeof ResizeObserver === "undefined" || !box.current) return;
    const ro = new ResizeObserver(fit);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [key]);
  return { box, measure, scale };
}

export function Tile({ C, value, unit, label, sub, tone: t, loud, onClick, selected, children }) {
  const k = tone(C, t);
  const Tag = onClick ? "button" : "div";
  const { shown, flash } = useCountUp(value);
  const base = loud ? 46 : 38;
  const { box, measure, scale } = useFitScale(String(value) + "|" + (unit || "") + "|" + base);
  const size = Math.max(20, Math.floor(base * scale));
  return (
    <Tag onClick={onClick} aria-pressed={onClick && selected != null ? !!selected : undefined} className={onClick ? "tv-lift" : undefined} style={{
      textAlign: "left", font: "inherit", cursor: onClick ? "pointer" : "default",
      background: loud ? k.solid : C.card,
      borderStyle: "solid", borderWidth: "5px 1px 1px", borderColor: loud ? k.solid : `${t ? k.dot : accent(C).dot} ${C.border} ${C.border}`,
      borderRadius: 16, padding: "16px 20px 18px", boxShadow: (selected ? `0 0 0 2px ${t ? k.dot : accent(C).dot}, ` : "") + (loud ? C.shadowLoud : C.shadow),
      display: "flex", flexDirection: "column", gap: 5, color: loud ? k.on : C.text, minWidth: 0,
    }}>
      <div ref={box} style={{ position: "relative", fontSize: size, fontWeight: 800, lineHeight: 1, color: loud ? k.on : t ? k.fg : C.text, letterSpacing: "-0.01em", whiteSpace: "nowrap", ...NUM }}>
        <span className={"tv-flash" + (flash ? " tv-hot" : "")} style={{ background: flash ? C.goldTint : "transparent", boxShadow: flash ? `0 0 0 4px ${C.goldTint}` : "0 0 0 4px transparent" }}>{shown}</span>{unit && <span style={{ fontSize: Math.max(12, Math.round(18 * size / base)), color: loud ? k.on : C.text2, fontWeight: 700, marginLeft: 6 }}>{unit}</span>}
        <span aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", visibility: "hidden", pointerEvents: "none" }}>
          <span ref={measure} style={{ display: "inline-block", fontSize: base, whiteSpace: "nowrap" }}>
            {value}{unit && <span style={{ fontSize: 18, fontWeight: 700, marginLeft: 6 }}>{unit}</span>}
          </span>
        </span>
      </div>
      <div style={{ fontSize: 16, fontWeight: 800 }}>{label}</div>
      {children}
      {sub && <div style={{ fontSize: 13.5, fontWeight: loud ? 700 : 400, color: loud ? k.on : C.text2 }}>{sub}</div>}
    </Tag>
  );
}

export function TileRow({ children, min = 240, max, style }) {
  const cols = max ? `repeat(auto-fill, minmax(min(100%, ${min}px), ${max}px))` : `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`;
  return (
    <section style={{ display: "grid", gridTemplateColumns: cols, gap: 16, marginBottom: 24, ...style }}>
      {children}
    </section>
  );
}

export function Pill({ C, tone: t, children, strong, style }) {
  const k = tone(C, t);
  const moved = useChanged(t);
  return (
    <span className={moved ? "tv-pulse" : undefined} style={{ transition: "background-color 220ms, color 220ms", display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: strong ? 800 : 700, color: t ? k.fg : C.text2, background: k.tint, border: "1px solid " + (t ? k.line : C.border), padding: "3px 10px", borderRadius: 999, whiteSpace: "nowrap", ...style }}>
      {t && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: k.dot, flex: "none" }} />}
      {children}
    </span>
  );
}

export function Dot({ color, size = 10 }) {
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: "50%", background: color, flex: "none", display: "inline-block" }} />;
}

export function Flag({ C, tone: t = "amber", children, onDismiss, style }) {
  const k = tone(C, t);
  const [leaving, setLeaving] = useState(false);
  const dismiss = () => { setLeaving(true); setTimeout(() => onDismiss?.(), 170); };
  return (
    <div className={leaving ? "tv-out" : undefined} style={{ display: "flex", alignItems: "center", gap: 10, background: k.tint, border: "1px solid " + k.line, borderRadius: 12, padding: "8px 6px 8px 14px", fontSize: 14, color: k.fg, ...style }}>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {onDismiss && <button onClick={dismiss} aria-label="Dismiss" title="Dismiss"
        style={{ border: "none", background: "transparent", color: k.fg, font: "inherit", fontSize: 15, fontWeight: 700, width: 32, height: 32, borderRadius: 8, cursor: "pointer", flex: "none" }}>✕</button>}
    </div>
  );
}

export function Row({ C, tone: t, title, sub, meta, action, onClick, first }) {
  const k = tone(C, t);
  return (
    <div onClick={onClick} style={{ padding: "13px 20px", display: "flex", gap: 14, alignItems: "center", borderTop: first ? "none" : "1px solid " + C.border, flexWrap: "wrap", cursor: onClick ? "pointer" : "default" }}>
      {t && <Dot color={k.dot} />}
      <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{title}</div>
        {sub && <div style={{ fontSize: 13.5, color: C.text2 }}>{sub}</div>}
      </div>
      {meta && <span style={{ fontSize: 12.5, color: C.faint }}>{meta}</span>}
      {action}
    </div>
  );
}

export function Button({ C, kind = "quiet", children, style, ...rest }) {
  const base = { font: "inherit", fontSize: 14, fontWeight: 800, padding: "9px 16px", borderRadius: 10, minHeight: 40, cursor: "pointer", whiteSpace: "nowrap" };
  const k = kind === "primary" ? { background: C.text, color: C.bg, border: "none" }
    : kind === "act" ? { background: C.roseFill, color: "#fff", border: "none" }
    : { background: C.inset, color: C.text, border: "1px solid " + C.border, fontWeight: 700 };
  return <button {...rest} style={{ ...base, ...k, ...style }}>{children}</button>;
}

export function Segmented({ C, options, value, onChange, label, quiet }) {
  return (
    <div role="group" aria-label={label} style={{ display: "inline-flex", background: quiet ? "transparent" : C.card, border: "1px solid " + C.border, borderRadius: quiet ? 999 : 12, padding: quiet ? 2 : 4, gap: quiet ? 2 : 4 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={on}
            style={quiet
              ? { border: "none", background: on ? C.inset : "transparent", color: on ? C.text : C.text2, font: "inherit", fontSize: 13, fontWeight: on ? 800 : 600, padding: "5px 12px", borderRadius: 999, minHeight: 28, cursor: "pointer", boxShadow: on ? `inset 0 0 0 1px ${C.borderLight || C.border}` : "none" }
              : { border: "none", background: on ? accent(C).solid : "transparent", color: on ? accent(C).on : C.text2, font: "inherit", fontSize: 14, fontWeight: on ? 800 : 700, padding: "7px 15px", borderRadius: 9, minHeight: 36, cursor: "pointer" }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function StackBar({ C, parts, height = 10 }) {
  const total = parts.reduce((s, p) => s + (p.n || 0), 0);
  return (
    <div className="tv-fill" style={{ display: "flex", height, borderRadius: 999, overflow: "hidden", gap: 2, background: C.inset }}>
      {total > 0 && parts.filter((p) => p.n > 0).map((p, i) => <span key={i} style={{ flex: p.n, background: p.color }} />)}
    </div>
  );
}

export function SeeAll({ C, children = "See all", onClick }) {
  return <button onClick={onClick} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 14, fontWeight: 700, color: accent(C).fg, cursor: "pointer" }}>{children} ›</button>;
}

export function Skeleton({ C, rows = 3 }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span className="tv-skel" style={{ width: 22, height: 22, borderRadius: "50%", background: C.inset }} />
          <span className="tv-skel" style={{ flex: 1, height: 12, background: C.inset }} />
          <span className="tv-skel" style={{ width: 70, height: 12, background: C.inset }} />
        </div>
      ))}
    </div>
  );
}
