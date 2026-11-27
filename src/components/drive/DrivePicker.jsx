import { useEffect, useState } from "react";
import { GDriveIcon } from "../icons";
import { authFetch } from "../../lib/authFetch";

const FOLDER_MIME = "application/vnd.google-apps.folder";

const callDrive = async (action, payload = {}) => {
  const r = await authFetch("/.netlify/functions/drive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

const fileIcon = (f) => {
  if (f.mimeType === FOLDER_MIME) return <GDriveIcon size={13} color="#D7262B" />;
  if ((f.mimeType || "").includes("spreadsheet"))  return "📊";
  if ((f.mimeType || "").includes("document"))     return "📄";
  if ((f.mimeType || "").includes("presentation")) return "🎬";
  if ((f.mimeType || "").includes("pdf"))          return "📕";
  if ((f.mimeType || "").startsWith("image/"))     return "🖼️";
  if ((f.mimeType || "").startsWith("video/"))     return "🎞️";
  if ((f.mimeType || "").startsWith("audio/"))     return "🎵";
  return "📎";
};

export default function DrivePicker({ C, mode = "file", onSelect, onClose }) {
  const [drives, setDrives] = useState([]);
  const [files, setFiles] = useState([]);
  const [crumbs, setCrumbs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);

  const isFolderMode = mode === "folder";

  useEffect(() => {
    callDrive("list_drives")
      .then(d => { setDrives(d.drives || []); setLoading(false); })
      .catch(e => { setError(e.message); setLoading(false); });
  }, []);

  const openDrive = async (drive) => {
    setLoading(true); setError(null); setSearchResults(null); setSearch("");
    try {
      const d = await callDrive("list_files", { parent: drive.id, drive_id: drive.id });
      setFiles(d.files || []);
      setCrumbs([{ id: drive.id, name: drive.name, driveId: drive.id }]);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const openFolder = async (folder) => {
    setLoading(true); setError(null); setSearchResults(null); setSearch("");
    const driveId = crumbs[0]?.driveId || folder.id;
    try {
      const d = await callDrive("list_files", { parent: folder.id, drive_id: driveId });
      setFiles(d.files || []);
      setCrumbs(c => [...c, { id: folder.id, name: folder.name, driveId }]);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const jumpTo = async (idx) => {
    const crumb = crumbs[idx];
    if (!crumb) return;
    setLoading(true); setError(null); setSearchResults(null); setSearch("");
    try {
      const d = await callDrive("list_files", { parent: crumb.id, drive_id: crumb.driveId });
      setFiles(d.files || []);
      setCrumbs(c => c.slice(0, idx + 1));
    } catch (e) { setError(e.message); }
    setLoading(false);
  };

  const doSearch = async () => {
    if (!search.trim()) { setSearchResults(null); return; }
    setSearchLoading(true);
    try {
      const d = await callDrive("search", { q: search.trim(), drive_id: crumbs[0]?.driveId });
      setSearchResults(d.files || []);
    } catch (e) { setError(e.message); }
    setSearchLoading(false);
  };

  const selectFile = (f) => {
    onSelect({
      driveFileId: f.id,
      filename: f.name,
      mimeType: f.mimeType,
      webViewLink: f.webViewLink || null,
    });
  };

  const saveHere = () => {
    const current = crumbs[crumbs.length - 1];
    if (!current) return;
    onSelect({ folderId: current.id, folderName: current.name, driveId: current.driveId });
  };

  const displayFiles = searchResults ?? files;
  const atRoot = crumbs.length === 0;

  const mono = { fontFamily: "JetBrains Mono, monospace" };
  const rowStyle = { display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", borderBottom: `1px solid ${C.border}`, cursor: "pointer" };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, width: "100%", maxWidth: 560, maxHeight: "80vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {}
        <div style={{ padding: "14px 16px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 10 }}>
          <GDriveIcon size={16} color="#D7262B" />
          <span style={{ ...mono, fontSize: 13, color: C.muted }}>
            {isFolderMode ? "Choose destination folder" : "Select from Google Drive"}
          </span>
          <button onClick={onClose} style={{ marginLeft: "auto", background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 18, lineHeight: 1 }}>×</button>
        </div>

        {}
        {!isFolderMode && (
          <div style={{ padding: "10px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", gap: 8 }}>
            <input
              value={search} onChange={e => setSearch(e.target.value)}
              onKeyDown={e => e.key === "Enter" && doSearch()}
              placeholder="Search Drive…"
              style={{ flex: 1, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "6px 10px", fontSize: 13.5, color: C.text, outline: "none", fontFamily: "inherit" }}
            />
            <button onClick={doSearch} disabled={searchLoading}
              style={{ background: C.accent, color: C.accentOn, border: "none", borderRadius: 4, padding: "6px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              {searchLoading ? "…" : "Search"}
            </button>
            {searchResults && <button onClick={() => { setSearchResults(null); setSearch(""); }} style={{ background: "transparent", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 4, padding: "6px 10px", fontSize: 13, cursor: "pointer" }}>✕ Clear</button>}
          </div>
        )}

        {}
        {crumbs.length > 0 && (
          <div style={{ padding: "8px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <button onClick={() => { setCrumbs([]); setFiles([]); setSearchResults(null); setSearch(""); }} style={{ ...mono, background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 12 }}>Drives</button>
            {crumbs.map((c, i) => (
              <span key={c.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ color: C.muted, fontSize: 12 }}>›</span>
                <button onClick={() => jumpTo(i)} style={{ ...mono, background: "none", border: "none", color: i === crumbs.length - 1 ? C.text : C.muted, cursor: "pointer", fontSize: 12 }}>{c.name}</button>
              </span>
            ))}
            {isFolderMode && !atRoot && (
              <button onClick={saveHere} style={{ marginLeft: "auto", background: C.accent, color: C.accentOn, border: "none", borderRadius: 4, padding: "4px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                Save here →
              </button>
            )}
          </div>
        )}

        {}
        <div style={{ overflowY: "auto", flex: 1 }}>
          {error && <div style={{ padding: 16, color: "#D7262B", fontSize: 13.5 }}>{error}</div>}
          {loading && <div style={{ padding: 24, textAlign: "center", color: C.muted, fontSize: 13.5 }}>Loading…</div>}

          {!loading && !error && atRoot && !searchResults && (
            <div>
              {drives.map(d => (
                <div key={d.id} onClick={() => openDrive(d)} style={{ ...rowStyle }}
                  onMouseEnter={e => e.currentTarget.style.background = C.cardHover}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  <GDriveIcon size={14} color="#D7262B" />
                  <span style={{ fontSize: 14.5, color: C.text }}>{d.name}</span>
                </div>
              ))}
            </div>
          )}

          {!loading && !error && !atRoot && displayFiles.map(f => {
            const isFolder = f.mimeType === FOLDER_MIME;
            const clickable = isFolder || !isFolderMode;
            return (
              <div key={f.id}
                onClick={() => {
                  if (isFolder) return openFolder(f);
                  if (!isFolderMode) return selectFile(f);
                }}
                style={{ ...rowStyle, cursor: clickable ? "pointer" : "default", opacity: isFolderMode && !isFolder ? 0.4 : 1 }}
                onMouseEnter={e => { if (clickable) e.currentTarget.style.background = C.cardHover; }}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                <span style={{ fontSize: 14, flexShrink: 0 }}>{fileIcon(f)}</span>
                <span style={{ fontSize: 14.5, color: C.text, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                {!isFolderMode && !isFolder && <span style={{ fontSize: 12, color: C.accent, ...mono, flexShrink: 0 }}>Attach →</span>}
                {isFolder && <span style={{ fontSize: 12, color: C.muted, flexShrink: 0 }}>›</span>}
              </div>
            );
          })}

          {!loading && !error && searchResults?.length === 0 && (
            <div style={{ padding: 24, textAlign: "center", color: C.muted, fontSize: 13.5 }}>No files found.</div>
          )}
          {!loading && !error && !atRoot && !searchResults && displayFiles.length === 0 && (
            <div style={{ padding: 24, textAlign: "center", color: C.muted, fontSize: 13.5 }}>This folder is empty.</div>
          )}
        </div>
      </div>
    </div>
  );
}
