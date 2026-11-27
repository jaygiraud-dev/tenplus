import MoreInfo from "../MoreInfo";

export const panelStyle = (C, extra) => ({ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14, minWidth: 0, ...extra });

export function PanelHead({ C, title, dot, info, right, count }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minWidth: 0 }}>
        {dot && <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: dot, flex: "none" }} />}
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.text }}>{title}</h2>
        {count != null && <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.inset, padding: "2px 9px", borderRadius: 999 }}>{count}</span>}
        {info && <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>{info}</MoreInfo>}
      </div>
      {right && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{right}</div>}
    </div>
  );
}

export function btnStyle(C, kind = "quiet", extra) {
  const base = { font: "inherit", fontSize: 14, fontWeight: 800, padding: "0 14px", height: 36, borderRadius: 10, cursor: "pointer", whiteSpace: "nowrap", flex: "none" };
  const k = kind === "primary" ? { background: C.text, color: C.bg, border: "none" }
    : kind === "danger" ? { background: "transparent", color: C.rose, border: `1px solid ${C.roseLine}`, fontWeight: 700 }
    : { background: C.inset, color: C.text, border: `1px solid ${C.border}`, fontWeight: 700 };
  return { ...base, ...k, ...extra };
}

export const fieldStyle = (C, extra) => ({ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, color: C.text, padding: "0 12px", height: 36, fontSize: 14, fontFamily: "inherit", outline: "none", colorScheme: C.mode === "light" ? "light" : "dark", ...extra });

export const thStyle = (C) => ({ textAlign: "left", padding: "10px 12px", fontSize: 12.5, fontWeight: 700, color: C.text2, background: C.inset, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" });
export const tdStyle = (C) => ({ padding: "10px 12px", fontSize: 14, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap", color: C.text, fontVariantNumeric: "tabular-nums" });
