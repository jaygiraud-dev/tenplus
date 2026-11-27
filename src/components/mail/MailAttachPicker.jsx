import { useEffect, useRef, useState } from "react";
import { Button, Segmented, Skeleton } from "../ui";
import { filesCall } from "../../lib/mailApi";
import { fileSize, refId } from "../../lib/mailFiles";
import { displayName, parseAddresses, listDate } from "../../lib/mailbox";

export default function MailAttachPicker({ C, source: start = "drive", people, threadId, have = [], onPick, onClose, sheet }) {
  const [source, setSource] = useState(start);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [picked, setPicked] = useState([]);
  const seq = useRef(0);
  const haveIds = new Set(have.map(refId));

  useEffect(() => {
    const n = ++seq.current;
    setData(null); setErr("");
    const args = source === "drive" ? { q: term, people } : { q: term, people, threadId };
    filesCall(source === "drive" ? "drive_files" : "email_files", args)
      .then((d) => { if (n === seq.current) setData(d); })
      .catch((e) => { if (n === seq.current) setErr(e.message); });
  }, [source, term, people, threadId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const on = (r) => picked.some((p) => refId(p) === refId(r));
  const toggle = (r) => setPicked((p) => (on(r) ? p.filter((x) => refId(x) !== refId(r)) : [...p, r]));

  const fileRow = (r, meta) => {
    const already = haveIds.has(refId(r));
    const ok = r.attachable !== false && !already;
    const sel = on(r);
    return (
      <button key={refId(r)} type="button" disabled={!ok} onClick={() => toggle(r)} aria-pressed={sel}
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: "none", borderTop: "1px solid " + C.border, background: sel ? C.inset : "transparent", color: C.text, font: "inherit", padding: "10px 14px", minHeight: 44, cursor: ok ? "pointer" : "default", opacity: ok ? 1 : 0.5 }}>
        <span aria-hidden style={{ width: 20, height: 20, borderRadius: 6, border: "1.5px solid " + (sel ? C.teal : C.border), background: sel ? C.teal : "transparent", color: "#fff", fontSize: 13, display: "grid", placeItems: "center", flex: "none" }}>{sel ? "✓" : ""}</span>
        {r.icon ? <img src={r.icon} alt="" width={16} height={16} style={{ flex: "none" }} /> : null}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.filename}</span>
          <span style={{ display: "block", fontSize: 12.5, color: C.faint }}>{[already ? "Already attached" : r.attachable === false ? "Can't be attached — share its link" : null, meta, r.size ? fileSize(r.size) : r.exportAs ? (r.exportAs === "application/pdf" ? "as PDF" : "as Excel") : null].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
    );
  };

  const section = (title, rows, link) => rows && rows.length > 0 && (
    <div key={title}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "12px 14px 6px", fontSize: 12.5, fontWeight: 700, color: C.faint }}>
        <span style={{ flex: 1 }}>{title}</span>
        {link && <a href={link} target="_blank" rel="noreferrer" style={{ color: C.text2, fontWeight: 600 }}>Open in Drive ›</a>}
      </div>
      {rows}
    </div>
  );

  const when = (d) => (d ? listDate(d) : "");
  let body;
  if (err) body = <div role="alert" style={{ margin: 14, padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5 }}>{err}</div>;
  else if (!data) body = <div style={{ padding: 14 }}><Skeleton C={C} rows={5} /></div>;
  else if (source === "drive") {
    const rows = [
      section(data.folder ? `${data.folder.name}'s folder` : null, (data.folder?.files || []).map((f) => fileRow(f, f.modified ? when(Date.parse(f.modified)) : null)), data.folder?.link),
      section(term ? `Drive files matching “${term}”` : "Recent in Drive", (data.files || []).map((f) => fileRow(f, [f.owner, f.modified ? when(Date.parse(f.modified)) : null].filter(Boolean).join(" · "))), null),
    ].filter(Boolean);
    body = rows.length ? rows : <Empty C={C}>{term ? "Nothing in Drive by that name." : "No files in Drive."}</Empty>;
  } else {
    const msgRows = (list) => list.flatMap((m) => m.files.map((f) => fileRow(f, [displayName(parseAddresses(m.from)[0]), m.subject, when(m.date)].filter(Boolean).join(" · "))));
    const rows = [
      section("In this conversation", msgRows(data.thread || [])),
      section(term ? `Email files matching “${term}”` : people ? "Files to and from these people" : "Recent files in your mail", msgRows(data.results || [])),
    ].filter(Boolean);
    body = rows.length ? rows : <Empty C={C}>{term ? "No email files match." : "No files in recent mail."}</Empty>;
  }

  return (
    <div className="tv-toast" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 950, background: "rgba(0,0,0,.35)", display: "flex", alignItems: sheet ? "stretch" : "center", justifyContent: "center", padding: sheet ? 0 : 16 }}>
      <div role="dialog" aria-label={source === "drive" ? "Attach from Drive" : "Attach from email"} onClick={(e) => e.stopPropagation()}
        style={{ width: sheet ? "100%" : "min(620px, 100%)", height: sheet ? "100dvh" : "min(80vh, 720px)", background: C.card, border: sheet ? "none" : "1px solid " + C.border, borderRadius: sheet ? 0 : 16, boxShadow: C.shadowLoud, display: "flex", flexDirection: "column", overflow: "hidden", paddingTop: sheet ? "env(safe-area-inset-top)" : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderBottom: "1px solid " + C.border, flexWrap: "wrap" }}>
          <Segmented C={C} label="Attach from" value={source} onChange={(v) => { setSource(v); setPicked([]); }} options={[{ value: "drive", label: "Drive" }, { value: "email", label: "Email" }]} />
          <form onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }} style={{ flex: 1, minWidth: 160 }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} type="search" enterKeyHint="search" aria-label={source === "drive" ? "Search Drive" : "Search email files"}
              placeholder={source === "drive" ? "Search Drive" : "Search email files (from:, subject:, a word)"}
              style={{ width: "100%", border: "1px solid " + C.border, background: C.inset, color: C.text, font: "inherit", fontSize: sheet ? 16 : 14, padding: "8px 12px", borderRadius: 999, outline: "none" }} />
          </form>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ flex: 1, overflowY: "auto" }}>{body}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", paddingBottom: sheet ? "max(12px, env(safe-area-inset-bottom))" : 12, borderTop: "1px solid " + C.border }}>
          <span style={{ flex: 1, fontSize: 13, color: C.text2 }}>{picked.length ? `${picked.length} selected${picked.some((p) => p.size) ? ` · ${fileSize(picked.reduce((s, p) => s + (p.size || 0), 0))}` : ""}` : "Pick one or more files"}</span>
          <Button C={C} onClick={onClose}>Cancel</Button>
          <Button C={C} kind="primary" disabled={!picked.length} onClick={() => onPick(picked)}>Attach{picked.length > 1 ? ` ${picked.length}` : ""}</Button>
        </div>
      </div>
    </div>
  );
}

function Empty({ C, children }) {
  return <div style={{ padding: "28px 14px", textAlign: "center", fontSize: 14, color: C.faint }}>{children}</div>;
}
