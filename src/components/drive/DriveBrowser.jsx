import { useCallback, useEffect, useRef, useState } from "react";
import { GDriveIcon } from "../icons";
import { PageHeader, Tile, TileRow, Card, Button, Segmented, Skeleton, Flag, SeeAll, accent, DISPLAY } from "../ui";
import MoreInfo from "../MoreInfo";
import { authFetch } from "../../lib/authFetch";
import DriveMoveDialog from "../mail/DriveMoveDialog";
import ShareFolderDialog from "./ShareFolderDialog";


const FOLDER_MIME = "application/vnd.google-apps.folder";
const CHUNK = 3 * 1024 * 1024;

const callDrive = async (action, payload = {}) => {
  const r = await authFetch("/.netlify/functions/drive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const parts = [j.error, j.detail].filter(Boolean);
    throw new Error(parts.join(" — ") || `HTTP ${r.status}`);
  }
  return j;
};

const fileIcon = (f, C) => {
  if (f.mimeType === FOLDER_MIME) return <GDriveIcon size={16} color={accent(C).dot} />;
  if ((f.mimeType || "").includes("spreadsheet")) return "📊";
  if ((f.mimeType || "").includes("document"))    return "📄";
  if ((f.mimeType || "").includes("presentation"))return "🎬";
  if ((f.mimeType || "").includes("pdf"))         return "📕";
  if ((f.mimeType || "").startsWith("image/"))    return "🖼️";
  if ((f.mimeType || "").startsWith("video/"))    return "🎞️";
  if ((f.mimeType || "").startsWith("audio/"))    return "🎵";
  return "📎";
};

const formatBytes = (n) => {
  if (!n) return "";
  const num = Number(n);
  if (!isFinite(num) || num <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let v = num, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
};

const formatDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60)         return "just now";
  if (diff < 3600)       return Math.floor(diff / 60) + "m ago";
  if (diff < 86400)      return Math.floor(diff / 3600) + "h ago";
  if (diff < 86400 * 7)  return Math.floor(diff / 86400) + "d ago";
  return d.toISOString().slice(0, 10);
};

export default function DriveBrowser({ C }) {
  const [view, setView] = useState("drives");
  const [drives, setDrives] = useState([]);
  const [crumbs, setCrumbs] = useState([]);
  const [files, setFiles] = useState([]);
  const [recents, setRecents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [renameId, setRenameId] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [dropRow, setDropRow] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [moving, setMoving] = useState(null);
  const [moved, setMoved] = useState(null);
  const fileInputRef = useRef(null);

  const currentDriveId = crumbs[0]?.driveId || null;
  const currentParent  = crumbs[crumbs.length - 1]?.id || null;

  const loadDrives = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const j = await callDrive("list_drives");
      setDrives(j.drives || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  const loadRecents = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const j = await callDrive("recents", { limit: 30 });
      setRecents(j.files || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  const loadFolder = useCallback(async (parent, driveId) => {
    setLoading(true); setError(null);
    try {
      const j = await callDrive("list_files", { parent, drive_id: driveId });
      setFiles(j.files || []);
    } catch (e) { setError(e.message); setFiles([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadDrives(); loadRecents(); }, [loadDrives, loadRecents]);

  useEffect(() => {
    if (view !== "folder" || !currentParent) return;
    loadFolder(currentParent, currentDriveId);
  }, [view, currentParent, currentDriveId, loadFolder]);

  const openDrive = (d) => {
    const root = { id: d.id, name: d.name, driveId: d.kind === "shared" ? d.id : null };
    setCrumbs([root]);
    setView("folder");
  };

  const openFolder = (f) => {
    setCrumbs((p) => [...p, { id: f.id, name: f.name, driveId: currentDriveId }]);
  };

  const goCrumb = (idx) => {
    setCrumbs((p) => p.slice(0, idx + 1));
  };

  const backToDrives = () => {
    setCrumbs([]);
    setView("drives");
  };

  const jumpToParentOf = async (f) => {
    if (!f.parents || !f.parents[0]) { window.open(f.webViewLink, "_blank"); return; }
    try {
      const j = await callDrive("breadcrumbs", { file_id: f.id });
      const chain = j.chain || [];
      const ancestors = chain.slice(0, -1);
      if (!ancestors.length) { window.open(f.webViewLink, "_blank"); return; }
      const driveId = ancestors[0].driveId || null;
      setCrumbs(ancestors.map((a, i) => ({ id: a.id, name: a.name, driveId: i === 0 ? driveId : null })));
      setView("folder");
    } catch { window.open(f.webViewLink, "_blank"); }
  };

  const uploadFiles = async (fileList, parent = currentParent) => {
    if (!parent) { setError("Open a folder first to upload"); return; }
    const arr = Array.from(fileList || []);
    if (!arr.length) return;
    for (let i = 0; i < arr.length; i++) {
      const file = arr[i];
      setUploadProgress({ name: file.name, idx: i + 1, total: arr.length });
      try {
        const b64Of = (blob) => new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result.split(",")[1]);
          r.onerror = reject;
          r.readAsDataURL(blob);
        });
        const mime = file.type || "application/octet-stream";
        if (file.size <= CHUNK) {
          await callDrive("upload", { filename: file.name, mime, data_b64: await b64Of(file), parent, drive_id: currentDriveId });
        } else {
          let session = null;
          for (let start = 0; start < file.size; start += CHUNK) {
            const chunk_b64 = await b64Of(file.slice(start, start + CHUNK));
            setUploadProgress({ name: file.name, idx: i + 1, total: arr.length, pct: Math.round((start / file.size) * 100) });
            const out = session
              ? await callDrive("continue_chunked_upload", { session_url: session, chunk_b64, start_byte: start, total_size: file.size })
              : await callDrive("start_chunked_upload", { filename: file.name, mime, parent_folder_id: parent, total_size: file.size, chunk_b64, start_byte: start });
            session = out.session_url;
          }
        }
      } catch (e) {
        setError(`Upload of ${file.name} failed: ${e.message}`);
        break;
      }
    }
    setUploadProgress(null);
    loadFolder(currentParent, currentDriveId);
    loadRecents();
  };

  const mkdir = async () => {
    const name = prompt("New folder name:");
    if (!name) return;
    try {
      await callDrive("mkdir", { name: name.trim(), parent: currentParent, drive_id: currentDriveId });
      loadFolder(currentParent, currentDriveId);
    } catch (e) { setError(e.message); }
  };

  const startRename = (f) => { setRenameId(f.id); setRenameValue(f.name); };
  const commitRename = async () => {
    if (!renameId || !renameValue.trim()) { setRenameId(null); return; }
    try {
      await callDrive("rename", { file_id: renameId, name: renameValue.trim() });
      setFiles((p) => p.map((x) => x.id === renameId ? { ...x, name: renameValue.trim() } : x));
    } catch (e) { setError(e.message); }
    finally { setRenameId(null); }
  };

  const trash = async (f) => {
    if (!confirm(`Move "${f.name}" to Drive trash?\n\nThis is recoverable from drive.google.com for 30 days.`)) return;
    try {
      await callDrive("delete", { file_id: f.id });
      setFiles((p) => p.filter((x) => x.id !== f.id));
      loadRecents();
    } catch (e) { setError(e.message); }
  };

  const runSearch = async (e) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true); setError(null); setLoading(true);
    try {
      const j = await callDrive("search", { q, drive_id: currentDriveId });
      setFiles(j.files || []);
      setView("folder");
      setCrumbs((p) => p.length ? [...p, { id: "__search__", name: `Search: "${q}"`, driveId: currentDriveId }] : [{ id: "__search__", name: `Search: "${q}"`, driveId: null }]);
    } catch (e) { setError(e.message); }
    finally { setSearching(false); setLoading(false); }
  };


  const openFile = (f) => window.open(f.webViewLink, "_blank");
  const startMove = (f) => setMoving({ file: { id: f.id, name: f.name, folder: f.mimeType === FOLDER_MIME }, start: f.parents?.[0] ? { id: f.parents[0], name: crumbs.length && view === "folder" ? crumbs[crumbs.length - 1].name : null } : null });
  const doneMove = (r) => {
    setMoving(null);
    const name = (r.moved || r.copied || [])[0]?.name || "The file";
    setMoved({ text: `${r.mode === "copy" ? "Copied" : "Moved"} ${name} to ${r.folder}`, link: r.folder_link });
    loadRecents();
    if (view === "folder" && currentParent) loadFolder(currentParent, currentDriveId);
  };
  const inFolder = view === "folder" && !!currentParent && currentParent !== "__search__";
  const shared = drives.filter((d) => d.kind !== "personal").length;
  const editedToday = recents.filter((f) => f.modifiedTime && Date.now() - new Date(f.modifiedTime).getTime() < 86400000).length;
  const here = crumbs[crumbs.length - 1];

  const latest = useRef({});
  latest.current = { inFolder, here, uploadFiles };
  useEffect(() => {
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
    let hide = null;
    const off = () => { clearTimeout(hide); setDragOver(false); setDropRow(null); };
    const onOver = (e) => {
      if (!hasFiles(e)) return;
      if (e.defaultPrevented && !e.tenplusDriveRow) { off(); return; }
      e.preventDefault();
      const { inFolder, here } = latest.current;
      const into = e.tenplusDriveRow || (inFolder ? here : null);
      e.dataTransfer.dropEffect = into ? "copy" : "none";
      setDragOver(into ? into.name || "this folder" : true);
      setDropRow(e.tenplusDriveRow?.id || null);
      clearTimeout(hide);
      hide = setTimeout(off, 250);
    };
    const onDropAny = (e) => {
      if (!hasFiles(e)) return;
      if (e.defaultPrevented && !e.tenplusDriveRow) { off(); return; }
      e.preventDefault(); off();
      const { inFolder, here, uploadFiles } = latest.current;
      const into = e.tenplusDriveRow || (inFolder ? here : null);
      if (!into) { setError("Open a folder first, then drop the files into it."); return; }
      const dropped = [...e.dataTransfer.files].filter((f) => f.type || f.size);
      if (!dropped.length) { setError("Drop files, not folders — Drive uploads files one folder at a time."); return; }
      uploadFiles(dropped, into.id);
    };
    window.addEventListener("dragenter", onOver);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDropAny);
    return () => { clearTimeout(hide); window.removeEventListener("dragenter", onOver); window.removeEventListener("dragover", onOver); window.removeEventListener("drop", onDropAny); };
  }, []);
  const markRow = (f) => (e) => { e.nativeEvent.tenplusDriveRow = { id: f.id, name: f.name }; };

  return (
    <div style={{ position: "relative" }}>
      {dragOver && (
        <div aria-hidden style={{ position: "fixed", inset: 10, zIndex: 1400, borderRadius: 16, border: `2px dashed ${accent(C).dot}`, pointerEvents: "none", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 24 }}>
          <span data-drop-label style={{ background: C.card, border: `1px solid ${C.border}`, boxShadow: "0 8px 30px rgba(0,0,0,0.35)", borderRadius: 12, padding: "12px 20px", fontSize: 16, fontWeight: 800, color: C.text, textAlign: "center" }}>
            {typeof dragOver === "string" ? `↑ Drop to upload to ${dragOver}` : "Open a folder first, then drop the files into it"}
          </span>
        </div>
      )}
      <PageHeader C={C} title="Files"
        info={<MoreInfo inline>TenPlus's Google Drive, through your own Google sign-in: open a drive, then its folders; drop files anywhere on the page to upload them to the folder you're in, or onto a folder in the list to put them in it. 🔗 Share copies the folder's link, and can open it to anyone with the link (it asks first). Rename and trash work on the file in Drive (trash is recoverable from drive.google.com for 30 days).</MoreInfo>}
        right={
          <form onSubmit={runSearch} style={{ display: "flex", gap: 8 }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={currentDriveId ? "Search this drive…" : "Search all drives…"}
              aria-label="Search Drive"
              style={{ background: C.card, border: `1px solid ${C.border}`, color: C.text, borderRadius: 10, padding: "9px 14px", minHeight: 40, boxSizing: "border-box", font: "inherit", fontSize: 14, outline: "none", width: 240 }}
            />
            <Button C={C} kind="primary" type="submit" disabled={searching} style={{ opacity: searching ? 0.5 : 1 }}>{searching ? "Searching…" : "Search"}</Button>
          </form>
        } />

      {uploadProgress && <Flag C={C} tone="amber" style={{ marginBottom: 16 }}>Uploading {uploadProgress.idx} of {uploadProgress.total}: {uploadProgress.name}{uploadProgress.pct != null ? ` — ${uploadProgress.pct}%` : ""}…</Flag>}
      {error && <Flag C={C} tone="rose" onDismiss={() => setError(null)} style={{ marginBottom: 16 }}>{error}</Flag>}
      {moved && <Flag C={C} tone="teal" onDismiss={() => setMoved(null)} style={{ marginBottom: 16 }}>{moved.text}{moved.link && <> · <a href={moved.link} target="_blank" rel="noreferrer" style={{ color: "inherit", fontWeight: 700 }}>Open folder ›</a></>}</Flag>}
      {sharing && <ShareFolderDialog C={C} folder={sharing} call={callDrive} onClose={() => setSharing(null)} />}
      {moving && <DriveMoveDialog C={C} files={[moving.file]} start={moving.start} allowCopy={!moving.file.folder} onMoved={doneMove} onClose={() => setMoving(null)} />}

      <TileRow min={200}>
        <Tile C={C} value={drives.length} label="Drives" sub={`${shared} shared`} onClick={backToDrives} selected={view === "drives"} />
        <Tile C={C} value={recents.length} label="Recently changed" sub={editedToday ? `${editedToday} today` : "none today"} onClick={() => { setView("recents"); loadRecents(); }} selected={view === "recents"} />
      </TileRow>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <Segmented C={C} label="View" value={view === "recents" ? "recents" : "drives"}
          onChange={(v) => { if (v === "recents") { setView("recents"); loadRecents(); } else backToDrives(); }}
          options={[{ value: "drives", label: "All drives" }, { value: "recents", label: "Recents" }]} />
      </div>

      {loading && <Card C={C}><Skeleton C={C} rows={6} /></Card>}

      {!loading && view === "drives" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <Card C={C} title="Drives">
            {drives.length === 0 ? (
              <Empty C={C}>No drives this account can open. Reconnect Google on Mail to give the OS Drive access.</Empty>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,220px),1fr))", gap: 12 }}>
                {drives.map((d) => (
                  <button key={d.id} onClick={() => openDrive(d)} className="tv-lift" style={driveCard(C)}>
                    <span style={{ width: 40, height: 40, borderRadius: 10, background: C.card, border: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <GDriveIcon size={20} color={accent(C).dot} />
                    </span>
                    <span style={{ fontWeight: 700, color: C.text, fontSize: 15, marginTop: 10 }}>{d.name}</span>
                    <span style={{ fontSize: 12.5, color: C.faint, marginTop: 2 }}>{d.kind === "personal" ? "Your own drive" : "Shared drive"}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card C={C} title="Recently changed" flush
            right={recents.length > 15 ? <SeeAll C={C} onClick={() => { setView("recents"); loadRecents(); }}>See all {recents.length}</SeeAll> : null}>
            {recents.length === 0
              ? <div style={{ padding: "0 20px 18px" }}><Empty C={C}>Nothing changed lately.</Empty></div>
              : <FileList files={recents.slice(0, 15)} C={C} onOpenFile={openFile} onOpenFolder={null} onJumpTo={jumpToParentOf} onMove={startMove} compact />}
          </Card>
        </div>
      )}

      {!loading && view === "recents" && (
        <Card C={C} title="Recently changed" flush>
          {recents.length === 0
            ? <div style={{ padding: "0 20px 18px" }}><Empty C={C}>Nothing changed lately.</Empty></div>
            : <FileList files={recents} C={C} onOpenFile={openFile} onOpenFolder={null} onJumpTo={jumpToParentOf} onMove={startMove} />}
        </Card>
      )}

      {!loading && view === "folder" && (
        <Card C={C} flush
          title={
            <nav aria-label="Folder path" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
              <button onClick={backToDrives} style={crumbBtn(C)}>All drives</button>
              {crumbs.map((c, i) => {
                const last = i === crumbs.length - 1;
                return (
                  <span key={c.id + i} style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <span aria-hidden="true" style={{ color: C.faint, fontSize: 15 }}>›</span>
                    {last
                      ? <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 19, fontWeight: 600, color: C.text }}>{c.name}</h2>
                      : <button onClick={() => goCrumb(i)} style={crumbBtn(C)}>{c.name}</button>}
                  </span>
                );
              })}
            </nav>
          }
          right={here?.id !== "__search__" && (
            <div style={{ display: "flex", gap: 8 }}>
              <input ref={fileInputRef} type="file" multiple onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} style={{ display: "none" }} />
              <Button C={C} onClick={() => fileInputRef.current?.click()}>↑ Upload</Button>
              <Button C={C} onClick={mkdir}>+ Folder</Button>
              <Button C={C} onClick={() => setSharing({ id: here.id, name: here.name })}>🔗 Share</Button>
            </div>
          )}>
          {files.length === 0 ? (
            <div style={{ padding: "0 20px 18px" }}><Empty C={C}>{here?.id === "__search__" ? "Nothing matches." : "This folder is empty. Drop files here, or ↑ Upload."}</Empty></div>
          ) : (
            <FileList
              files={files}
              C={C}
              renameId={renameId}
              renameValue={renameValue}
              setRenameValue={setRenameValue}
              onCommitRename={commitRename}
              onStartRename={startRename}
              onTrash={trash}
              onOpenFile={openFile}
              onOpenFolder={openFolder}
              onMove={here?.id === "__search__" ? null : startMove}
              onDropMark={here?.id === "__search__" ? null : markRow}
              dropRow={dropRow}
            />
          )}
        </Card>
      )}
    </div>
  );
}

function FileList({ files, C, renameId, renameValue, setRenameValue, onCommitRename, onStartRename, onTrash, onOpenFile, onOpenFolder, onJumpTo, onMove, onDropMark, dropRow, compact }) {
  return (
    <div>
      {files.map((f, i) => {
        const isFolder = f.mimeType === FOLDER_MIME;
        const isRenaming = renameId === f.id;
        const meta = [formatDate(f.modifiedTime), !isFolder && formatBytes(f.size), f.owners?.[0]?.displayName].filter(Boolean).join(" · ");
        return (
          <div
            key={f.id}
            {...(isFolder && onDropMark ? { onDragEnter: onDropMark(f), onDragOver: onDropMark(f), onDrop: onDropMark(f), "data-drop-folder": f.id } : {})}
            style={{ display: "flex", alignItems: "center", gap: 14, padding: compact ? "10px 20px" : "13px 20px", borderTop: `1px solid ${C.border}`, cursor: "pointer",
              ...(dropRow === f.id ? { background: C.inset, boxShadow: `inset 0 0 0 2px ${accent(C).dot}` } : {}) }}
            onMouseEnter={(e) => { e.currentTarget.style.background = C.inset; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
            onClick={() => {
              if (isRenaming) return;
              if (isFolder && onOpenFolder) onOpenFolder(f);
              else onOpenFile?.(f);
            }}
          >
            <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 9, background: C.inset, border: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, lineHeight: 1, flexShrink: 0 }}>{fileIcon(f, C)}</span>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              {isRenaming ? (
                <input
                  autoFocus
                  value={renameValue}
                  aria-label="Name"
                  onChange={(e) => setRenameValue(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => { if (e.key === "Enter") onCommitRename(); if (e.key === "Escape") onCommitRename(); }}
                  onBlur={onCommitRename}
                  style={{ width: "100%", boxSizing: "border-box", background: C.card, border: `1px solid ${accent(C).line}`, color: C.text, borderRadius: 8, padding: "5px 8px", font: "inherit", fontSize: 15, fontWeight: 700, outline: "none" }}
                />
              ) : (
                <div style={{ color: C.text, fontSize: 15, fontWeight: isFolder ? 700 : 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {f.name}
                </div>
              )}
              {!compact && meta && <div style={{ fontSize: 12.5, color: C.faint }}>{meta}</div>}
            </div>
            {compact && f.modifiedTime && <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap" }}>{formatDate(f.modifiedTime)}</span>}
            {onJumpTo && !isFolder && (
              <button onClick={(e) => { e.stopPropagation(); onJumpTo(f); }} title="Open its folder here" aria-label={`Open the folder of ${f.name}`} style={iconBtn(C)}>↗</button>
            )}
            {onMove && !isRenaming && (
              <button onClick={(e) => { e.stopPropagation(); onMove(f); }} title={isFolder ? "Move to another folder" : "Move or copy to another folder"} aria-label={`Move ${f.name}`}
                style={{ background: C.inset, border: `1px solid ${C.border}`, color: C.text, cursor: "pointer", font: "inherit", fontSize: 13, fontWeight: 700, padding: "6px 12px", borderRadius: 8, flex: "none", whiteSpace: "nowrap" }}>Move</button>
            )}
            {onStartRename && !isRenaming && (
              <button onClick={(e) => { e.stopPropagation(); onStartRename(f); }} title="Rename" aria-label={`Rename ${f.name}`} style={iconBtn(C)}>✎</button>
            )}
            {onTrash && !isRenaming && (
              <button onClick={(e) => { e.stopPropagation(); onTrash(f); }} title="Move to Drive trash" aria-label={`Move ${f.name} to Drive trash`} style={{ ...iconBtn(C), color: C.rose }}>✕</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Empty({ children, C }) {
  return (
    <div style={{ fontSize: 14, color: C.text2, padding: "18px 16px", background: C.inset, borderRadius: 12, textAlign: "center" }}>
      {children}
    </div>
  );
}

const crumbBtn = (C) => ({
  background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700,
  color: C.text2, cursor: "pointer", whiteSpace: "nowrap",
});
const iconBtn = (C) => ({
  background: "none", border: "none", color: C.text2, cursor: "pointer", font: "inherit",
  fontSize: 15, width: 36, height: 36, borderRadius: 8, flex: "none",
});
const driveCard = (C) => ({
  background: C.inset,
  border: `1px solid ${C.border}`,
  borderRadius: 12,
  padding: "14px 16px",
  cursor: "pointer",
  textAlign: "left",
  font: "inherit",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
});
