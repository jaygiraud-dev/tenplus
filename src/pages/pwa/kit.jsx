import { useEffect } from "react";


export const TAP = 44;

export function Screen({ C, title, onBack, right, footer, children, label }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onBack?.(); };
    window.addEventListener("keydown", onKey);
    const html = document.documentElement, prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); html.style.overflow = prev; };
  }, [onBack]);
  return (
    <div role="dialog" aria-label={label || title || "Detail"} style={{ position: "fixed", inset: 0, zIndex: 300, background: C.bg, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 8px", paddingTop: "env(safe-area-inset-top)", minHeight: 52, borderBottom: "1px solid " + C.border, background: C.nav, flex: "none" }}>
        <button onClick={onBack} aria-label="Back" style={{ ...iconBtn(C), width: "auto", padding: "0 10px", color: C.rose, fontSize: 16, fontWeight: 700, gap: 2 }}>
          <span style={{ fontSize: 22, lineHeight: 1, marginTop: -2 }}>‹</span> Back
        </button>
        <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 800, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "center" }}>{title}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 72, justifyContent: "flex-end" }}>{right}</span>
      </div>
      <div style={{ flex: 1, overflowY: "auto", WebkitOverflowScrolling: "touch", padding: "14px 14px 24px" }}>{children}</div>
      {footer && <div style={{ flex: "none", borderTop: "1px solid " + C.border, background: C.nav, padding: "8px 10px", paddingBottom: "max(8px, env(safe-area-inset-bottom))" }}>{footer}</div>}
    </div>
  );
}

export function Sheet({ C, title, onClose, children, label }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onClose?.(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end" }}>
      <div role="dialog" aria-label={label || title} onClick={(e) => e.stopPropagation()}
        style={{ background: C.card, width: "100%", maxHeight: "85dvh", overflowY: "auto", borderRadius: "18px 18px 0 0", padding: "8px 16px", paddingBottom: "max(16px, env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        <div style={{ width: 36, height: 5, borderRadius: 3, background: C.borderLight, margin: "0 auto 8px" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <strong style={{ flex: 1, fontSize: 16, color: C.text }}>{title}</strong>
          <button onClick={onClose} aria-label="Close" style={iconBtn(C)}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const iconBtn = (C) => ({
  display: "inline-flex", alignItems: "center", justifyContent: "center", width: TAP, height: TAP, border: "none", background: "transparent",
  color: C.text2, font: "inherit", fontSize: 18, cursor: "pointer", borderRadius: 10, WebkitTapHighlightColor: "transparent", flex: "none",
});

export function ChipRow({ children, style }) {
  return (
    <div className="pwa-chips" style={{ display: "flex", gap: 8, overflowX: "auto", WebkitOverflowScrolling: "touch", padding: "2px 16px 10px", margin: "0 -16px", scrollbarWidth: "none", ...style }}>
      {children}
    </div>
  );
}

export function Chip({ C, on, onClick, children, count, tone, label }) {
  return (
    <button onClick={onClick} aria-pressed={!!on} aria-label={label}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, flex: "none", border: "1px solid " + (on ? C.text : C.border), background: on ? C.text : C.card,
        color: on ? C.bg : C.text, font: "inherit", fontSize: 14, fontWeight: on ? 800 : 700, padding: "0 14px", height: 36, borderRadius: 999, cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>
      {children}
      {count ? <span style={{ fontSize: 12.5, fontWeight: 800, color: on ? C.bg : tone === "rose" ? C.rose : C.text2 }}>{count}</span> : null}
    </button>
  );
}

export function GroupHead({ C, children, n, tone }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "18px 2px 8px" }}>
      <span style={{ fontSize: 13.5, fontWeight: 800, color: tone === "rose" ? C.rose : C.text2 }}>{children}</span>
      {n != null && <span style={{ fontSize: 12.5, fontWeight: 700, color: C.faint }}>{n}</span>}
    </div>
  );
}

export function Toast({ C, toast, onClose }) {
  if (!toast) return null;
  return (
    <div key={toast.k} className="tv-toast" role="status" style={{ position: "fixed", left: 12, right: 12, bottom: "calc(max(env(safe-area-inset-bottom), 8px) + 72px)", zIndex: 950, background: toast.t === "rose" ? C.roseFill : C.text, color: toast.t === "rose" ? "#fff" : C.bg, borderRadius: 14, padding: "12px 14px", fontSize: 14.5, fontWeight: 700, boxShadow: C.shadowLoud, display: "flex", gap: 10, alignItems: "center" }}>
      <span style={{ flex: 1 }}>{toast.msg}</span>
      {toast.action && <button onClick={toast.action.run} style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", font: "inherit", fontSize: 14.5, fontWeight: 800, textDecoration: "underline", padding: "4px 6px", minHeight: 32 }}>{toast.action.label}</button>}
      <button onClick={onClose} aria-label="Dismiss" style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", fontSize: 14, padding: 4 }}>✕</button>
    </div>
  );
}

export function Check({ C, done, onClick, label, size = 24, color }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick?.(); }} aria-label={label} aria-pressed={!!done}
      style={{ ...iconBtn(C), width: TAP, height: TAP, margin: "-10px -8px -10px -10px" }}>
      <span style={{ width: size, height: size, borderRadius: "50%", border: "2px solid " + (done ? C.tealDot : color || C.faint), background: done ? C.tealDot : "transparent", color: "#fff", fontSize: size * 0.55, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", transition: "background-color 160ms, border-color 160ms" }}>
        {done ? "✓" : ""}
      </span>
    </button>
  );
}

export const field = (C) => ({
  width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text,
  font: "inherit", fontSize: 16, padding: "10px 12px", outline: "none", WebkitAppearance: "none", appearance: "none",
});
