import { useState } from "react";

const MARGIN_KEYS = ["color", "margin", "marginTop", "marginBottom", "marginLeft", "marginRight", "marginBlock", "marginInline", "alignSelf", "gridColumn", "flex"];

const BTN = {
  background: "none", border: "none", padding: 0, margin: 0, font: "inherit",
  fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", lineHeight: 1.4,
  color: "inherit", opacity: 0.6, cursor: "pointer", whiteSpace: "nowrap",
  verticalAlign: "baseline", textTransform: "none",
};

export default function MoreInfo({ children, style, inline = false, label = "More info", btnStyle }) {
  const [open, setOpen] = useState(false);
  const Tag = inline ? "span" : "div";
  const toggle = (e) => { e.stopPropagation(); e.preventDefault(); setOpen((o) => !o); };
  if (!open) {
    const outer = {};
    for (const k of MARGIN_KEYS) if (style && style[k] != null) outer[k] = style[k];
    if (inline) outer.marginLeft = outer.marginLeft ?? 6;
    return (
      <Tag style={outer}>
        <button type="button" className="more-info-btn" style={btnStyle ? { ...BTN, ...btnStyle } : BTN} aria-expanded="false" onClick={toggle}>ⓘ {label}</button>
      </Tag>
    );
  }
  return (
    <Tag style={style}>
      {children}{" "}
      <button type="button" className="more-info-btn" style={btnStyle ? { ...BTN, ...btnStyle } : BTN} aria-expanded="true" onClick={toggle}>Less</button>
    </Tag>
  );
}
