import { useEffect, useMemo, useState } from "react";
import { Button } from "../ui";
import { filesCall, downloadB64 } from "../../lib/mailApi";
import { fileSize } from "../../lib/mailFiles";
import { previewKind, previewMime, b64ToBytes, bytesToText, parseCsv, readXlsx, PREVIEW_MAX_BYTES } from "../../lib/filePreview";

export default function FilePreview({ C, file, onClose, onDownload, sheet = false }) {
  const kind = previewKind(file.filename, file.mime);
  const [b64, setB64] = useState(file.content_base64 || null);
  const [error, setError] = useState("");
  const tooBig = !b64 && file.size > PREVIEW_MAX_BYTES;

  useEffect(() => {
    if (b64 || tooBig) return;
    let live = true;
    filesCall("preview", { file }).then((r) => { if (live) setB64(r.content_base64); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const download = async () => {
    if (onDownload && !b64) return onDownload();
    try {
      const data = b64 || (await filesCall("preview", { file })).content_base64;
      downloadB64(data, file.filename, file.mime);
    } catch (e) { setError(e.message); }
  };

  return (
    <div onClick={onClose} role="dialog" aria-modal="true" aria-label={`Preview ${file.filename}`}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(10,12,16,0.62)", display: "flex", alignItems: "center", justifyContent: "center", padding: sheet ? 0 : 24 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: sheet ? "100%" : "min(1100px, 100%)", height: sheet ? "100dvh" : "min(88vh, 1000px)", background: C.card, borderRadius: sheet ? 0 : 16, boxShadow: C.shadowLoud, display: "flex", flexDirection: "column", overflow: "hidden", paddingTop: sheet ? "env(safe-area-inset-top)" : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid " + C.border }}>
          <strong style={{ fontSize: 15, color: C.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={file.filename}>{file.filename}</strong>
          {file.size > 0 && <span style={{ fontSize: 12.5, color: C.faint }}>{fileSize(file.size)}</span>}
          <Button C={C} onClick={download} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>Download</Button>
          <button onClick={onClose} aria-label="Close preview" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 36, height: 36, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: C.inset }}>
          {error ? <Note C={C} tone="rose">{error}</Note>
            : tooBig ? <Note C={C}>{fileSize(file.size)} is too big to show here — download it instead.</Note>
            : !kind ? <Note C={C}>No preview for this kind of file — download it to open it.</Note>
            : !b64 ? <Note C={C}>Opening…</Note>
            : <Shown C={C} kind={kind} b64={b64} file={file} onError={setError} />}
        </div>
      </div>
    </div>
  );
}

function Note({ C, children, tone }) {
  return <div role={tone ? "alert" : "status"} style={{ padding: 32, textAlign: "center", fontSize: 14, color: tone === "rose" ? C.rose : C.text2 }}>{children}</div>;
}

function Shown({ C, kind, b64, file, onError }) {
  const url = useMemo(() => (kind === "pdf" || kind === "image"
    ? URL.createObjectURL(new Blob([b64ToBytes(b64)], { type: previewMime(kind, file.mime, file.filename) })) : null), [kind, b64]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  if (kind === "pdf") return <iframe title={file.filename} src={url} style={{ width: "100%", height: "100%", border: "none", display: "block", background: "#fff" }} />;
  if (kind === "image") return <div style={{ display: "flex", justifyContent: "center", padding: 16 }}><img src={url} alt={file.filename} style={{ maxWidth: "100%", height: "auto" }} /></div>;
  if (kind === "text") return <pre style={{ margin: 0, padding: 16, fontSize: 13, lineHeight: 1.5, color: C.text, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{bytesToText(b64ToBytes(b64))}</pre>;
  if (kind === "csv") return <Table C={C} rows={parseCsv(bytesToText(b64ToBytes(b64)), file.filename)} />;
  return <Workbook C={C} b64={b64} onError={onError} />;
}

function Workbook({ C, b64, onError }) {
  const [sheets, setSheets] = useState(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    let live = true;
    readXlsx(b64ToBytes(b64)).then((s) => { if (live) setSheets(s); }).catch((e) => onError(`Couldn't read this spreadsheet (${e.message}) — download it instead.`));
    return () => { live = false; };
  }, [b64]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!sheets) return <Note C={C}>Opening…</Note>;
  return (
    <div>
      {sheets.length > 1 && (
        <div role="tablist" style={{ display: "flex", gap: 4, padding: "8px 12px 0", flexWrap: "wrap" }}>
          {sheets.map((s, i) => (
            <button key={i} role="tab" aria-selected={i === at} onClick={() => setAt(i)}
              style={{ border: "1px solid " + C.border, background: i === at ? C.card : "transparent", color: i === at ? C.text : C.text2, font: "inherit", fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: "8px 8px 0 0", cursor: "pointer" }}>{s.name}</button>
          ))}
        </div>
      )}
      <Table C={C} rows={sheets[at]?.rows || []} />
    </div>
  );
}

function Table({ C, rows }) {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  if (!rows.length || !width) return <Note C={C}>This sheet is empty.</Note>;
  const cell = { border: "1px solid " + C.border, padding: "6px 10px", fontSize: 13, color: C.text, verticalAlign: "top", whiteSpace: "pre-wrap", maxWidth: 420 };
  return (
    <div style={{ padding: 12, overflow: "auto" }}>
      <table style={{ borderCollapse: "collapse", background: C.card }}>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td style={{ ...cell, color: C.faint, fontSize: 12.5, textAlign: "right", background: C.inset }}>{i + 1}</td>
              {Array.from({ length: width }, (_, j) => <td key={j} style={{ ...cell, fontWeight: i === 0 ? 700 : 400 }}>{r[j] ?? ""}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
