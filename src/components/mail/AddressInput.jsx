import { useEffect, useRef, useState } from "react";
import { mailCall } from "../../lib/mailApi";
import { suggest, lastPart, pick } from "../../lib/contacts";
import { parseAddresses } from "../../lib/mailbox";


let cache = null;
let failedAt = 0;
export function loadContacts({ retry = false } = {}) {
  if (retry && !cache && Date.now() - failedAt < 5000) return Promise.resolve(null);
  if (!cache || Date.now() - cache.at > 10 * 60000) {
    cache = { at: Date.now(), list: mailCall("contacts").then((r) => r.contacts || []).catch(() => { cache = null; failedAt = Date.now(); return null; }) };
  }
  return cache.list;
}

export default function AddressInput({ C, value, onChange, onPick, exclude = [], inputRef, style, ...rest }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const own = useRef(null);
  const ref = inputRef || own;
  const live = useRef(true);
  const fill = (opts) => loadContacts(opts).then((l) => { if (live.current && l) setList(l); });
  useEffect(() => { live.current = true; fill(); return () => { live.current = false; }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const already = [...exclude, ...parseAddresses(value).map((a) => a.email)];
  const hits = open ? suggest(list, onPick ? value : lastPart(value), { exclude: already }) : [];
  const take = (c) => {
    if (onPick) onPick(c); else onChange(pick(value, c));
    setOpen(false); setAt(0);
    ref.current?.focus();
  };

  return (
    <span style={{ position: "relative", display: "flex", flex: style?.flex || "1 1 auto", minWidth: style?.minWidth }}>
      <input ref={ref} value={value} autoComplete="off" {...rest}
        style={{ ...style, flex: "1 1 auto" }}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(0); if (!list.length) fill({ retry: true }); }}
        onKeyDown={(e) => {
          if (hits.length && e.key === "ArrowDown") { e.preventDefault(); setAt((i) => (i + 1) % hits.length); return; }
          if (hits.length && e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i - 1 + hits.length) % hits.length); return; }
          if (hits.length && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); take(hits[at] || hits[0]); return; }
          if (e.key === "Escape" && open && hits.length) { e.stopPropagation(); setOpen(false); return; }
          rest.onKeyDown?.(e);
        }}
        onBlur={(e) => { setTimeout(() => setOpen(false), 120); rest.onBlur?.(e); }} />
      {hits.length > 0 && (
        <div role="listbox" style={{ position: "absolute", top: "100%", left: 0, zIndex: 40, minWidth: 280, maxWidth: 420, marginTop: 2, background: C.card, border: "1px solid " + C.border, borderRadius: 10, boxShadow: C.shadowLoud || C.shadow, padding: 4 }}>
          {hits.map((c, i) => (
            <div key={c.email} role="option" aria-selected={i === at}
              onMouseDown={(e) => { e.preventDefault(); take(c); }} onMouseEnter={() => setAt(i)}
              style={{ padding: "7px 10px", borderRadius: 7, cursor: "pointer", background: i === at ? C.inset : "transparent", display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 14, color: C.text }}>{c.name || c.email}</span>
              {c.name && <span style={{ fontSize: 12.5, color: C.text2 }}>{c.email}</span>}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}
