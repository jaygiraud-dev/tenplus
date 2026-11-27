import { useEffect, useRef, useState } from "react";

export const reducedMotion = () => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

export function parseFigure(v) {
  if (typeof v === "number") return Number.isFinite(v) ? { pre: "", num: v, dec: String(v).split(".")[1]?.length || 0, post: "", sep: false } : null;
  const s = String(v ?? "");
  const m = s.match(/^([^\d−-]*?)([−-]?)([\d,]*\d(?:\.\d+)?)([^\d]*)$/);
  if (!m || /\d/.test(m[1]) || /\d/.test(m[4])) return null;
  const digits = m[3];
  const num = Number(digits.replace(/,/g, "")) * (m[2] ? -1 : 1);
  if (!Number.isFinite(num)) return null;
  return { pre: m[1], neg: m[2], num, dec: (digits.split(".")[1] || "").length, post: m[4], sep: digits.includes(",") };
}
export function formatFigure(f, x) {
  const abs = Math.abs(x);
  const body = f.sep ? abs.toLocaleString("en-US", { minimumFractionDigits: f.dec, maximumFractionDigits: f.dec }) : abs.toFixed(f.dec);
  return `${f.pre}${x < 0 ? (f.neg || "-") : ""}${body}${f.post}`;
}

export function useCountUp(value) {
  const [shown, setShown] = useState(() => (parseFigure(value) && !reducedMotion() ? formatFigure(parseFigure(value), 0) : value));
  const [flash, setFlash] = useState(false);
  const prev = useRef(null);
  useEffect(() => {
    const f = parseFigure(value);
    const before = prev.current;
    prev.current = value;
    if (!f || reducedMotion()) { setShown(value); return; }
    const from = before == null ? 0 : parseFigure(before)?.num;
    if (before != null && (from == null || before === value)) { setShown(value); return; }
    if (before != null) { setFlash(true); setTimeout(() => setFlash(false), 60); }
    const dur = before == null ? 600 : 400;
    const t0 = performance.now();
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(k >= 1 ? value : formatFigure(f, from + (f.num - from) * e));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return { shown, flash };
}

export function useChanged(value) {
  const prev = useRef(value);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (prev.current !== value) { setChanged(true); const t = setTimeout(() => setChanged(false), 560); prev.current = value; return () => clearTimeout(t); }
  }, [value]);
  return changed;
}

export function celebrate(el, colors = ["#EDFF70", "#3FB86A", "#D7262B", "#5FA8DA", "#E39A4A"]) {
  if (!el || reducedMotion() || typeof document === "undefined") return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 26; i++) {
    const s = document.createElement("span");
    Object.assign(s.style, { position: "fixed", left: "0", top: "0", width: "7px", height: "10px", borderRadius: i % 3 ? "2px" : "50%", background: colors[i % colors.length], pointerEvents: "none", zIndex: 99999 });
    document.body.appendChild(s);
    const a = Math.random() * Math.PI * 2, v = 50 + Math.random() * 90, dx = Math.cos(a) * v, dy = Math.sin(a) * v * 0.7 - 30, rot = Math.random() * 540 - 270;
    const anim = s.animate([
      { transform: `translate(${cx}px,${cy}px) rotate(0)`, opacity: 1 },
      { transform: `translate(${cx + dx}px,${cy + dy}px) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${cx + dx * 1.15}px,${cy + dy + 50}px) rotate(${rot}deg) scale(.6)`, opacity: 0 },
    ], { duration: 700 + Math.random() * 200, easing: "cubic-bezier(.2,.8,.2,1)", fill: "forwards" });
    anim.onfinish = () => s.remove();
  }
}
