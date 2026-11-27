import { useEffect, useState } from "react";
import { Button, Segmented, Skeleton } from "../ui";
import { authFetch } from "../../lib/authFetch";
import { driveExportPlan, fmtAgo } from "../../lib/resources";

const FOLDER = "application/vnd.google-apps.folder";
const callDrive = async (action, payload = {}) => {
  const r = await authFetch("/.netlify/functions/drive", { method: "POST", body: JSON.stringify({ action, ...payload }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Drive said ${r.status}`);
  return j;
};
const kindLabel = (f) => {
  const m = f.mimeType || "";
  if (m.endsWith(".document")) return "Google Doc";
  if (m.endsWith(".presentation")) return "Slides";
  if (m.endsWith(".spreadsheet")) return "Sheet";
  if (m.endsWith(".drawing")) return "Drawing";
  if (m === "application/pdf") return "PDF";
  const ext = (f.name || "").split(".").pop();
  return ext && ext !== f.name ? ext.toUpperCase() : "File";
};

export default function DriveAddDialog({ C, onAdd, onClose }) {
  const [mode, setMode] = useState("recent");
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const [crumbs, setCrumbs] = useState([]);
  const [q, setQ] = useState("");
  const [searched, setSearched] = useState("");
  const [picked, setPicked] = useState(() => new Map());

  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const run = (p) => { setRows(null); setErr(""); p.then(setRows).catch((e) => { setErr(e.message); setRows([]); }); };
  useEffect(() => {
    if (searched) return run(callDrive("search", { q: searched }).then((d) => d.files || []));
    if (mode === "recent") return run(callDrive("recents", { limit: 60 }).then((d) => d.files || []));
    const here = crumbs[crumbs.length - 1];
    if (!here) return run(callDrive("list_drives").then((d) => (d.drives || []).map((x) => ({ id: x.id, name: x.name, mimeType: FOLDER, drive: true }))));
    run(callDrive("list_files", { parent: here.id, drive_id: here.driveId }).then((d) => d.files || []));
  }, [mode, crumbs, searched]);

  const openFolder = (f) => { setSearched(""); setQ(""); setMode("browse"); setCrumbs((c) => [...(f.drive ? [] : c), { id: f.id, name: f.name, driveId: f.drive ? f.id : c[0]?.driveId || f.id }]); };
  const toggle = (f) => setPicked((m) => { const n = new Map(m); n.has(f.id) ? n.delete(f.id) : n.set(f.id, f); return n; });

  const row = (f, i) => {
    const folder = f.mimeType === FOLDER;
    const ok = !folder && !!driveExportPlan(f.mimeType, f.name);
    const on = picked.has(f.id);
    return (
      <div key={f.id} onClick={() => (folder ? openFolder(f) : ok && toggle(f))}
        style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderTop: i ? "1px solid " + C.border : "none", cursor: folder || ok ? "pointer" : "default", opacity: folder || ok ? 1 : 0.45, background: on ? C.inset : "transparent" }}>
        {folder ? <span aria-hidden="true" style={{ width: 20, textAlign: "center", color: C.text2 }}>▸</span>
          : <input type="checkbox" checked={on} disabled={!ok} readOnly aria-label={`Pick ${f.name}`} style={{ width: 18, height: 18, accentColor: C.text, pointerEvents: "none" }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
          {!folder && <div style={{ fontSize: 12.5, color: C.faint }}>{[kindLabel(f), f.modifiedTime ? `edited ${fmtAgo(f.modifiedTime)}` : null, f.owners?.[0]?.displayName, ok ? null : "can’t become a page"].filter(Boolean).join(" · ")}</div>}
        </div>
      </div>
    );
  };

  return (
    <div className="tv-overlay" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add from Drive"
        style={{ width: "min(640px, 100%)", height: "min(80vh, 720px)", background: C.card, borderRadius: 16, boxShadow: C.shadowLoud, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 16px 12px" }}>
          <h2 style={{ margin: 0, flex: 1, fontSize: 20, fontWeight: 800, color: C.text }}>Add from Drive</h2>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text, fontSize: 18, width: 40, height: 40, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 10, padding: "0 16px 12px", flexWrap: "wrap", alignItems: "center" }}>
          <Segmented C={C} label="Show" value={searched ? "" : mode} onChange={(v) => { setSearched(""); setQ(""); setMode(v); if (v === "browse") setCrumbs([]); }}
            options={[{ value: "recent", label: "Recent" }, { value: "browse", label: "Browse" }]} />
          <form onSubmit={(e) => { e.preventDefault(); setSearched(q.trim()); }} style={{ flex: 1, minWidth: 200 }}>
            <input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setSearched(""); }} type="search" enterKeyHint="search" placeholder="Search Drive" aria-label="Search Drive"
              style={{ width: "100%", boxSizing: "border-box", font: "inherit", fontSize: 15, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 12px" }} />
          </form>
        </div>
        {!searched && mode === "browse" && crumbs.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", padding: "0 16px 10px", fontSize: 13.5 }}>
            <button onClick={() => setCrumbs([])} style={crumb(C)}>Drives</button>
            {crumbs.map((c, i) => <span key={c.id} style={{ display: "flex", gap: 6, alignItems: "center", color: C.faint }}>›<button onClick={() => setCrumbs((x) => x.slice(0, i + 1))} style={{ ...crumb(C), color: i === crumbs.length - 1 ? C.text : C.text2 }}>{c.name}</button></span>)}
          </div>
        )}
        <div style={{ flex: 1, overflowY: "auto", borderTop: "1px solid " + C.border }}>
          {err && <div style={{ padding: 16, color: C.rose, fontSize: 14 }}>{err}</div>}
          {!rows && !err && <div style={{ padding: 16 }}><Skeleton C={C} rows={6} /></div>}
          {rows && !rows.length && !err && <div style={{ padding: 16, color: C.text2, fontSize: 14 }}>{searched ? `Nothing in Drive matching “${searched}”.` : "Nothing here."}</div>}
          {rows && rows.map(row)}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderTop: "1px solid " + C.border }}>
          <span style={{ flex: 1, fontSize: 13, color: C.text2 }}>{picked.size ? [...picked.values()].map((f) => f.name).join(" · ") : "Google Docs keep their look; Slides, Sheets and PDFs are converted by Claude."}</span>
          <Button C={C} kind="primary" disabled={!picked.size} onClick={() => onAdd([...picked.values()])} style={{ opacity: picked.size ? 1 : 0.45 }}>
            {picked.size > 1 ? `Add ${picked.size}` : "Add"}
          </Button>
        </div>
      </div>
    </div>
  );
}
const crumb = (C) => ({ border: "none", background: "none", font: "inherit", fontSize: 13.5, fontWeight: 700, color: C.text2, cursor: "pointer", padding: 0 });
