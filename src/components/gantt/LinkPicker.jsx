import { useMemo, useRef, useState } from "react";

const SHOW = 8;

export function matchItems(items, selected, q, max = SHOW) {
  const s = String(q || "").trim().toLowerCase();
  const sel = new Set(selected);
  const pool = items.filter((i) => !sel.has(i.id));
  if (!s) return pool.slice(0, max);
  const starts = [], has = [];
  for (const i of pool) {
    const hay = (i.label + " " + (i.search || "")).toLowerCase();
    if (i.label.toLowerCase().startsWith(s)) starts.push(i);
    else if (hay.includes(s)) has.push(i);
  }
  return [...starts, ...has].slice(0, max);
}

export default function LinkPicker({ C, items = [], selected = [], onToggle, placeholder = "Search…", empty = "Nothing to link yet", label, inputStyle }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef(null);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const matches = useMemo(() => matchItems(items, selected, q), [items, selected, q]);
  const add = (id) => { onToggle(id); setQ(""); setHi(0); box.current?.focus(); };
  const key = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (open && matches[hi]) add(matches[hi].id); }
    else if (e.key === "Escape") { if (open) { e.stopPropagation(); setOpen(false); } }
    else if (e.key === "Backspace" && !q && selected.length) onToggle(selected[selected.length - 1]);
  };
  return (
    <div style={{ position: "relative" }} data-link-picker={label}>
      {selected.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
          {selected.map((id) => {
            const it = byId.get(id);
            return (
              <span key={id} data-chip={id} style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", fontSize: 12.5, fontWeight: 700, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 999, padding: "2px 4px 2px 10px" }}>
                {it?.dot && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: it.dot, flexShrink: 0 }} />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it ? it.label : "(removed)"}</span>
                {it?.meta && <span style={{ fontWeight: 400, color: C.faint || C.muted, whiteSpace: "nowrap" }}>{it.meta}</span>}
                <button type="button" onClick={() => onToggle(id)} aria-label={"Unlink " + (it ? it.label : id)}
                  style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, lineHeight: 1, padding: "2px 6px" }}>✕</button>
              </span>
            );
          })}
        </div>
      )}
      <input ref={box} value={q} placeholder={items.length ? placeholder : empty} disabled={!items.length} aria-label={label}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onKeyDown={key}
        style={inputStyle} />
      {open && items.length > 0 && (
        <div role="listbox" aria-label={label + " matches"} style={{ position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, zIndex: 30, background: C.card, border: "1px solid " + C.border, borderRadius: 10, boxShadow: C.shadowLoud || C.shadow, padding: 4, maxHeight: 300, overflowY: "auto" }}>
          {matches.length === 0
            ? <div style={{ padding: "8px 10px", fontSize: 13, color: C.muted }}>{q ? `Nothing matches “${q}”` : "Everything is already linked"}</div>
            : matches.map((m, i) => (
              <div key={m.id} role="option" aria-selected={i === hi} onMouseDown={(e) => { e.preventDefault(); add(m.id); }} onMouseEnter={() => setHi(i)}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 8, cursor: "pointer", fontSize: 13.5, color: C.text, background: i === hi ? C.inset : "transparent" }}>
                {m.dot && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: m.dot, flexShrink: 0 }} />}
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.label}</span>
                {m.meta && <span style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap" }}>{m.meta}</span>}
              </div>
            ))}
          {q === "" && items.length - selected.length > SHOW && <div style={{ padding: "6px 10px", fontSize: 12.5, color: C.muted }}>Type to search {items.length - selected.length} more</div>}
        </div>
      )}
    </div>
  );
}
