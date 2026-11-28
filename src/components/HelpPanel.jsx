import { useEffect, useState } from "react";
import { helpFor, SETUP, HELP } from "../lib/helpContent";

// The ? button and the help panel for the page that's open. The panel opens by itself
// the first time a page is visited (unless that's switched off); ✕ or Esc puts it away,
// and ? brings it straight back.
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

function Section({ C, title, items, open, onToggle }) {
  return (
    <div style={{ borderTop: "1px solid " + C.border }}>
      <button type="button" onClick={onToggle} aria-expanded={open}
        style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "none", border: "none", color: C.text, font: "inherit", fontSize: 14, fontWeight: 700, padding: "10px 0", cursor: "pointer", textAlign: "left" }}>
        {title}<span style={{ color: C.muted, fontSize: 12.5 }}>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <ul style={{ margin: "0 0 10px", paddingLeft: 18, display: "grid", gap: 6 }}>
          {items.map((t, i) => <li key={i} style={{ fontSize: 13.5, lineHeight: 1.5, color: C.text2 || C.text }}>{t}</li>)}
        </ul>
      )}
    </div>
  );
}

export function HelpBody({ C, help, onSetup }) {
  const [openIds, setOpenIds] = useState(() => new Set([help.sections[0]?.id]));
  useEffect(() => { setOpenIds(new Set([help.sections[0]?.id])); }, [help.key, help.title]);
  const toggle = (id) => setOpenIds((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <>
      {help.intro && <p style={{ fontSize: 14, lineHeight: 1.5, margin: "0 0 10px", color: C.text }}>{help.intro}</p>}
      {help.sections.map((s) => <Section key={s.id} C={C} title={s.title} items={s.items} open={openIds.has(s.id)} onToggle={() => toggle(s.id)} />)}
      {help.needs?.length > 0 && (
        <div style={{ borderTop: "1px solid " + C.border, paddingTop: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, marginBottom: 6 }}>Needs set up</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {help.needs.map((n) => (
              <button key={n.id} type="button" onClick={() => onSetup?.(n.id)}
                style={{ border: "1px solid " + C.border, background: C.inset || C.card, color: C.text, borderRadius: 999, padding: "5px 10px", font: "inherit", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                {n.title} ›
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export default function HelpPanel({ C, pageKey }) {
  const page = helpFor(pageKey);
  const [open, setOpen] = useState(false);
  const [setupAt, setSetupAt] = useState(null); // null = the page's help; a section id = the setup guide
  const [auto, setAuto] = useState(() => get("tenplus_help_auto") !== "off");

  useEffect(() => {
    setSetupAt(null);
    if (!page) { setOpen(false); return; }
    const seenKey = "tenplus_help_seen_" + page.key;
    if (auto && !get(seenKey)) { set(seenKey, "1"); setOpen(true); }
    else setOpen(false);
  }, [page?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const setup = setupAt != null;
  const body = setup
    ? { key: "setup", title: SETUP.title, intro: SETUP.intro, sections: SETUP.sections, needs: [] }
    : page;
  const showSetup = (id) => setSetupAt(id || "core");
  // open the asked-for setup section first
  const ordered = setup && body
    ? { ...body, sections: [...body.sections].sort((a, b) => (a.id === setupAt ? -1 : b.id === setupAt ? 1 : 0)) }
    : body;

  return (
    <>
      <button type="button" onClick={() => { setSetupAt(null); setOpen((o) => !o); }} aria-expanded={open}
        title={page ? `How to use ${page.title}` : "Help and setup"}
        style={{ position: "fixed", right: 24, bottom: 76, zIndex: 1499, width: 36, height: 36, borderRadius: "50%", border: "none", cursor: "pointer", background: C.accent, color: C.accentOn, font: "inherit", fontSize: 17, fontWeight: 800, boxShadow: C.shadow || "0 2px 8px rgba(0,0,0,0.25)" }}>
        ?
      </button>
      {open && ordered && (
        <div role="dialog" aria-label={"Help: " + ordered.title} className="tv-enter"
          style={{ position: "fixed", right: 24, bottom: 122, zIndex: 1500, width: "min(420px, calc(100vw - 32px))", maxHeight: "min(70vh, 640px)", overflowY: "auto", background: C.card, color: C.text, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow || "0 8px 30px rgba(0,0,0,0.3)", padding: "14px 16px 12px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted }}>{setup ? "Setup guide" : "How to use this page"}</div>
              <div style={{ fontSize: 17, fontWeight: 800 }}>{ordered.title}</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close help (press ? to bring it back)" title="Close — press ? to bring it back"
              style={{ background: "none", border: "none", color: C.muted, fontSize: 18, cursor: "pointer", padding: 2, lineHeight: 1 }}>✕</button>
          </div>
          <HelpBody C={C} help={ordered} onSetup={showSetup} />
          <div style={{ borderTop: "1px solid " + C.border, marginTop: 6, paddingTop: 10, display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
            {setup
              ? (page ? <button type="button" onClick={() => setSetupAt(null)} style={linkBtn(C)}>‹ Back to {page.title}</button> : <span />)
              : <button type="button" onClick={() => showSetup("core")} style={linkBtn(C)}>Setting up the connections ›</button>}
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: C.muted, cursor: "pointer" }}>
              <input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); set("tenplus_help_auto", e.target.checked ? "on" : "off"); }} />
              Open on new pages
            </label>
          </div>
        </div>
      )}
    </>
  );
}

const linkBtn = (C) => ({ background: "none", border: "none", padding: 0, color: C.text, font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", textDecoration: "underline" });

// A section-level version: "? How this works" opens a box with one section's steps; ✕ folds it back.
export function HelpTip({ C, page, section, label = "How this works", style }) {
  const [open, setOpen] = useState(false);
  const s = HELP[page]?.sections.find((x) => x.id === section);
  if (!s) return null;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        style={{ border: "1px solid " + C.border, background: "transparent", color: C.muted, borderRadius: 999, padding: "3px 10px", font: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer", ...style }}>
        ? {label}
      </button>
    );
  }
  return (
    <div style={{ position: "relative", background: C.inset || C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 34px 8px 14px", margin: "6px 0", ...style }}>
      <button type="button" onClick={() => setOpen(false)} aria-label="Close" title="Close — press ? How this works to bring it back"
        style={{ position: "absolute", top: 6, right: 8, background: "none", border: "none", color: C.muted, fontSize: 15, cursor: "pointer" }}>✕</button>
      <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6, color: C.text }}>{s.title}</div>
      <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 5 }}>
        {s.items.map((t, i) => <li key={i} style={{ fontSize: 13.5, lineHeight: 1.5, color: C.text2 || C.text }}>{t}</li>)}
      </ul>
    </div>
  );
}
