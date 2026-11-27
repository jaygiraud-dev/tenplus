import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "../ui";
import { filesCall } from "../../lib/mailApi";

export default function DriveMoveDialog({ C, files, start, onMoved, onClose, sheet = false, allowCopy = false }) {
  const [mode, setMode] = useState("move");
  const copy = allowCopy && mode === "copy";
  const [at, setAt] = useState(start?.id || null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const [startName, setStartName] = useState(start?.name || null);
  useEffect(() => { if (!startName && data?.here && data.here.id === start?.id) setStartName(data.here.name); }, [data, start, startName]);

  useEffect(() => {
    const n = ++seq.current;
    setData(null); setErr("");
    filesCall("drive_folders", term ? { q: term } : { parent: at })
      .then((d) => { if (n === seq.current) setData(d); })
      .catch((e) => { if (n === seq.current) setErr(e.message); });
  }, [at, term]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const open = (id) => { setTerm(""); setQ(""); setAt(id); };
  const here = !term ? data?.here : null;
  const same = !copy && here && here.id === start?.id;
  const move = async () => {
    if (!here || same) return;
    setBusy(true); setErr("");
    try { onMoved({ ...(await filesCall(copy ? "copy_files" : "move_files", { fileIds: files.map((f) => f.id), folderId: here.id })), mode: copy ? "copy" : "move" }); }
    catch (e) { setErr(e.message); setBusy(false); }
  };

  const crumb = (label, id, last) => (
    <span key={id || "top"} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      {last ? <strong style={{ color: C.text }}>{label}</strong>
        : <button type="button" onClick={() => open(id)} style={{ border: "none", background: "transparent", color: C.text2, font: "inherit", fontSize: 13, padding: "2px 0", cursor: "pointer", textDecoration: "underline" }}>{label}</button>}
      {!last && <span style={{ color: C.faint }}>›</span>}
    </span>
  );

  let body;
  if (err && !data) body = <div role="alert" style={{ margin: 14, padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5 }}>{err}</div>;
  else if (!data) body = <div style={{ padding: 14 }}><Skeleton C={C} rows={6} /></div>;
  else if (!data.folders.length) body = <div style={{ padding: "28px 14px", textAlign: "center", fontSize: 14, color: C.faint }}>{term ? "No folder by that name." : "No folders in here."}</div>;
  else body = data.folders.map((f) => (
    <button key={f.id} type="button" onClick={() => open(f.id)}
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: "none", borderTop: "1px solid " + C.border, background: "transparent", color: C.text, font: "inherit", padding: "10px 14px", minHeight: 44, cursor: "pointer" }}>
      <span aria-hidden style={{ fontSize: 16 }}>📁</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
        {f.in && <span style={{ display: "block", fontSize: 12.5, color: C.faint }}>in {f.in}</span>}
      </span>
      <span aria-hidden style={{ color: C.faint }}>›</span>
    </button>
  ));

  const what = files.length === 1 ? files[0].name : `${files.length} files`;
  return (
    <div className="tv-toast" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.35)", display: "flex", alignItems: sheet ? "stretch" : "center", justifyContent: "center", padding: sheet ? 0 : 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Move in Drive" onClick={(e) => e.stopPropagation()}
        style={{ width: sheet ? "100%" : "min(560px, 100%)", height: sheet ? "100dvh" : "min(76vh, 680px)", background: C.card, border: sheet ? "none" : "1px solid " + C.border, borderRadius: sheet ? 0 : 16, boxShadow: C.shadowLoud, display: "flex", flexDirection: "column", overflow: "hidden", paddingTop: sheet ? "env(safe-area-inset-top)" : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px 6px" }}>
          <strong style={{ flex: 1, minWidth: 0, fontSize: 17, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={files.map((f) => f.name).join(", ")}>{copy ? "Copy" : "Move"} {what}</strong>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ padding: "0 14px 10px", fontSize: 12.5, color: C.faint, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {allowCopy && (
            <span role="radiogroup" aria-label="Move or copy" style={{ display: "inline-flex", border: "1px solid " + C.border, borderRadius: 999, overflow: "hidden" }}>
              {[["move", "Move"], ["copy", "Copy"]].map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
                  style={{ border: "none", background: mode === k ? (C.accSolid || C.text) : "transparent", color: mode === k ? (C.accOn || C.bg) : C.text2, font: "inherit", fontSize: 13, fontWeight: 700, padding: "5px 14px", cursor: "pointer" }}>{label}</button>
              ))}
            </span>
          )}
          <span>Now in {startName || "Drive"}</span>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} style={{ padding: "0 14px 10px" }}>
          <input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value.trim()) setTerm(""); }} type="search" enterKeyHint="search" aria-label="Search folders" placeholder="Search folders by name"
            style={{ width: "100%", boxSizing: "border-box", border: "1px solid " + C.border, background: C.inset, color: C.text, font: "inherit", fontSize: sheet ? 16 : 14, padding: "8px 12px", borderRadius: 999, outline: "none" }} />
        </form>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", padding: "8px 14px", fontSize: 13, color: C.text2, borderTop: "1px solid " + C.border, background: C.inset }}>
          {term ? <>Folders matching “{term}” · {crumb("Back", at, false)}</>
            : [crumb("All drives", null, !here), ...(data?.chain || []).map((c) => crumb(c.name, c.id, false)), here && crumb(here.name, here.id, true)].filter(Boolean)}
          {here && <a href={here.link} target="_blank" rel="noreferrer" style={{ marginLeft: "auto", color: C.text2, fontWeight: 600 }}>Open in Drive ›</a>}
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>{body}</div>
        {err && data && <div role="alert" style={{ margin: "0 14px 8px", padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5 }}>{err}</div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", paddingBottom: sheet ? "max(12px, env(safe-area-inset-bottom))" : 12, borderTop: "1px solid " + C.border }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: C.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {term ? `Open a folder to ${copy ? "copy" : "move"} here` : !here ? "Pick a drive" : same ? "They're already here — pick another folder" : `${copy ? "Copy" : "Move"} to ${here.name}`}
          </span>
          <Button C={C} onClick={onClose}>Cancel</Button>
          <Button C={C} kind="primary" disabled={!here || same || busy} onClick={move}>{busy ? (copy ? "Copying…" : "Moving…") : copy ? "Copy here" : "Move here"}</Button>
        </div>
      </div>
    </div>
  );
}
