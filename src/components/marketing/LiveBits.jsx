import { useLayoutEffect, useRef } from "react";
import { FS } from "./cardSizes";


export function SaveMark({ C, status, onRetry }) {
  if (status === "saving") return <span aria-live="polite" style={{ color: C.text2, fontWeight: 600 }}>Saving…</span>;
  if (status === "saved") return <span aria-live="polite" style={{ color: C.tealText }}>✓ Saved</span>;
  if (status === "error") return (
    <span aria-live="assertive" style={{ color: C.rose, display: "inline-flex", gap: 6, alignItems: "center" }}>
      Not saved
      <button type="button" onClick={onRetry} style={{ border: "1px solid " + C.rose, background: "transparent", color: C.rose, borderRadius: 999, font: "inherit", fontSize: FS.meta, fontWeight: 700, padding: "2px 10px", minHeight: 28, cursor: "pointer" }}>Retry</button>
    </span>
  );
  return null;
}

export function GrowArea({ value, min = 76, style, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.max(el.scrollHeight + 2, min) + "px";
  }, [value, min]);
  return <textarea ref={ref} value={value} {...rest} style={{ ...style, resize: "none", overflow: "hidden", minHeight: min, scrollMarginTop: 72, scrollMarginBottom: 120 }} />;
}
