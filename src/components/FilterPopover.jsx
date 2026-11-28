import { useEffect, useRef, useState } from "react";

export default function FilterPopover({
  C, bG,
  filter, setFilter,
  ownerFilter, setOwnerFilter,
  showDone, setShowDone,
  hasDoneWorkstreams,
  workstreams,
  workstreamOrder,
  counts,
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const btnRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (ref.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isWorkstream = workstreamOrder.includes(filter);
  const quickKey = ["all", "focus", "thisweek", "in_progress", "critical", "overdue"].includes(filter) ? filter : "all";
  const wsKey = isWorkstream ? filter : "all";

  const active =
    (quickKey !== "all" ? 1 : 0) +
    (ownerFilter !== "all" ? 1 : 0) +
    (wsKey !== "all" ? 1 : 0) +
    (showDone ? 1 : 0);

  const QUICK = [
    { k: "all",         l: "All" },
    { k: "focus",       l: "◎ Focus" },
    { k: "thisweek",    l: `This Week${counts.thisWk ? ` (${counts.thisWk})` : ""}` },
    { k: "in_progress", l: `Active${counts.inProg ? ` (${counts.inProg})` : ""}` },
    { k: "critical",    l: "Critical" },
    { k: "overdue",     l: counts.overdue > 0 ? `Overdue (${counts.overdue})` : "Overdue" },
  ];
  const OWNERS = [
    { k: "all",   l: "Anyone" },
    { k: "dylan", l: "Dylan" },
    { k: "hendra",   l: "Hendra" },
  ];

  const applyQuick = (k) => {
    setFilter(k);
    setOpen(true);
  };
  const applyWS = (k) => {
    if (k === "all") {
      setFilter(isWorkstream ? "all" : filter);
    } else {
      setFilter(k);
    }
  };
  const applyOwner = (k) => setOwnerFilter(k);

  const clearAll = () => {
    setFilter("all");
    setOwnerFilter("all");
    setShowDone(false);
  };

  const chipBase = {
    fontSize: 12,
    fontWeight: 600,
    padding: "3px 8px",
    borderRadius: 3,
    background: C.card,
    border: `1px solid ${C.borderLight}`,
    color: C.text,
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    whiteSpace: "nowrap",
  };

  const chips = [];
  if (quickKey !== "all") {
    const lbl = QUICK.find((q) => q.k === quickKey)?.l;
    chips.push({ label: lbl, onClear: () => setFilter("all") });
  }
  if (ownerFilter !== "all") {
    chips.push({ label: ownerFilter === "dylan" ? "Dylan" : ownerFilter === "hendra" ? "Hendra" : ownerFilter === "both" ? "Both" : ownerFilter, onClear: () => setOwnerFilter("all") });
  }
  if (wsKey !== "all") {
    const ws = workstreams[wsKey];
    chips.push({
      label: ws?.label?.split(" ")[0] || wsKey,
      color: ws?.color,
      onClear: () => setFilter("all"),
    });
  }
  if (showDone) {
    chips.push({ label: "✓ Done shown", onClear: () => setShowDone(false) });
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative", flexWrap: "wrap" }}>
      <button
        ref={btnRef}
        onClick={() => setOpen((p) => !p)}
        style={{
          ...bG,
          padding: "4px 10px",
          fontSize: 12,
          fontWeight: 600,
          color: active > 0 ? C.accent : C.muted,
          borderColor: active > 0 ? C.accent : C.borderLight,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
        }}
        aria-label="Open filters"
      >
        <FilterIcon color={active > 0 ? C.accent : C.muted} />
        Filter
        {active > 0 && (
          <span style={{ background: C.accent, color: C.bg, fontSize: 12, fontWeight: 800, padding: "1px 5px", borderRadius: 8, lineHeight: 1.2 }}>{active}</span>
        )}
      </button>

      {}
      {chips.map((c, i) => (
        <span key={i} style={{ ...chipBase, ...(c.color ? { color: c.color, borderColor: c.color + "55" } : null) }}>
          {c.label}
          <button onClick={c.onClear} title="Remove this filter" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1, opacity: 0.7 }}>×</button>
        </span>
      ))}
      {chips.length > 1 && (
        <button onClick={clearAll} style={{ ...chipBase, color: C.muted, background: "transparent", borderStyle: "dashed", cursor: "pointer" }}>Clear all</button>
      )}

      {open && (
        <div
          ref={ref}
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            background: C.modalBg,
            border: `1px solid ${C.border}`,
            borderRadius: 6,
            padding: 12,
            width: 280,
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            zIndex: 50,
          }}
        >
          <Section C={C} title="Quick">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {QUICK.map((q) => (
                <Pill key={q.k} active={quickKey === q.k} onClick={() => applyQuick(q.k)} C={C}>
                  {q.l}
                </Pill>
              ))}
            </div>
          </Section>

          <Section C={C} title="Owner">
            <div style={{ display: "flex", gap: 4 }}>
              {OWNERS.map((o) => (
                <Pill key={o.k} active={ownerFilter === o.k} onClick={() => applyOwner(o.k)} C={C}>
                  {o.l}
                </Pill>
              ))}
            </div>
          </Section>

          <Section C={C} title="Workstream">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              <Pill active={wsKey === "all"} onClick={() => applyWS("all")} C={C}>All</Pill>
              {workstreamOrder.map((k) => {
                const ws = workstreams[k];
                const sel = wsKey === k;
                return (
                  <button
                    key={k}
                    onClick={() => applyWS(k)}
                    style={{
                      padding: "3px 8px",
                      borderRadius: 3,
                      border: `1px solid ${sel ? ws.color : C.borderLight}`,
                      background: sel ? ws.color : "transparent",
                      color: sel ? C.bg : ws.color,
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                      fontFamily: "inherit",
                    }}
                  >
                    {ws.label.split(" ")[0]}
                  </button>
                );
              })}
            </div>
          </Section>

          {hasDoneWorkstreams && (
            <Section C={C} title="View options">
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: C.text }}>
                <input
                  type="checkbox"
                  checked={!!showDone}
                  onChange={(e) => setShowDone(e.target.checked)}
                  style={{ accentColor: C.green }}
                />
                Show completed workstreams
              </label>
            </Section>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
            <button
              onClick={clearAll}
              disabled={active === 0}
              style={{ background: "none", border: "none", color: active === 0 ? C.muted : C.accent, cursor: active === 0 ? "default" : "pointer", fontSize: 13, fontWeight: 600, padding: 0, opacity: active === 0 ? 0.5 : 1 }}
            >
              Clear all
            </button>
            <button
              onClick={() => setOpen(false)}
              style={{ padding: "4px 12px", background: C.accent, color: C.bg, border: "none", borderRadius: 3, cursor: "pointer", fontSize: 13, fontWeight: 700 }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Section({ C, title, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6 }}>
        {title}
      </div>
      {children}
    </div>
  );
}

function Pill({ children, active, onClick, C }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "3px 9px",
        borderRadius: 3,
        border: `1px solid ${active ? C.accent : C.borderLight}`,
        background: active ? C.accent + "18" : "transparent",
        color: active ? C.accent : C.muted,
        cursor: "pointer",
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
        fontFamily: "inherit",
      }}
    >
      {children}
    </button>
  );
}

function FilterIcon({ color }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
      <path d="M4 5h16l-6 8v6l-4-2v-4L4 5z" stroke={color} strokeWidth="2" strokeLinejoin="round"/>
    </svg>
  );
}
