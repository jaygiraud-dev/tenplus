import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "../ui";
import { folderLink } from "../../lib/driveShare";

export default function ShareFolderDialog({ C, folder, call, onClose }) {
  const [st, setSt] = useState(null);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  const link = st?.link || folderLink(folder.id);

  useEffect(() => {
    let live = true;
    call("share_status", { file_id: folder.id })
      .then((d) => { if (live) setSt(d); })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [folder.id, call]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const copy = async () => {
    let done = false;
    const el = inputRef.current;
    if (el) { el.focus(); el.select(); try { done = document.execCommand("copy"); } catch {  } }
    if (!done) { try { await navigator.clipboard.writeText(link); done = true; } catch {  } }
    setCopied(done ? "yes" : "select");
    setTimeout(() => setCopied(false), 2500);
  };

  const toggle = async (on) => {
    setBusy(true); setErr("");
    try { setSt(await call("share_link", { file_id: folder.id, on })); setAsk(null); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const open = st?.access === "anyone";
  return (
    <div className="tv-toast" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.35)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={`Share ${folder.name}`} onClick={(e) => e.stopPropagation()}
        style={{ width: "min(520px, 100%)", background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadowLoud, padding: "14px 18px 18px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <strong style={{ flex: 1, minWidth: 0, fontSize: 17, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Share {folder.name}</strong>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 16, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input ref={inputRef} readOnly value={link} aria-label="Folder link" onFocus={(e) => e.target.select()}
            style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: "1px solid " + C.border, background: C.inset, color: C.text, font: "inherit", fontSize: 14, padding: "9px 12px", borderRadius: 10, outline: "none" }} />
          <Button C={C} kind="primary" onClick={copy}>{copied === "yes" ? "✓ Copied" : copied === "select" ? "Press ⌘C" : "🔗 Copy link"}</Button>
        </div>

        <div style={{ marginTop: 14, fontSize: 14, color: C.text }}>
          {!st && !err ? <Skeleton C={C} rows={1} /> : st && (
            <div data-share-line style={{ fontWeight: 700 }}>{st.line}</div>
          )}
          {st && st.access === "restricted" && (
            <div style={{ fontSize: 12.5, color: C.text2, marginTop: 4 }}>The link opens for anyone who already has access. Anyone else asks you for access.</div>
          )}
        </div>

        {st && st.why && <div style={{ fontSize: 13, color: C.text2, marginTop: 10 }}>{st.why}</div>}

        {st && st.canToggle && !ask && (
          <div style={{ marginTop: 14 }}>
            {open
              ? <Button C={C} onClick={() => setAsk("off")}>Turn off link sharing</Button>
              : <Button C={C} onClick={() => setAsk("on")}>Let anyone with the link view</Button>}
          </div>
        )}

        {ask && (
          <div role="alertdialog" aria-label="Confirm sharing" style={{ marginTop: 14, padding: "12px 14px", borderRadius: 12, background: C.inset, border: "1px solid " + C.border }}>
            <div style={{ fontSize: 14, color: C.text, marginBottom: 10 }}>
              {ask === "on"
                ? <>Anyone who gets this link, including anyone it's forwarded to, can view <strong>{folder.name}</strong> and everything in it. They can't edit it. Turn it on?</>
                : <>Only people added to <strong>{folder.name}</strong> will be able to open the link. Anyone you've sent it to loses access. Turn it off?</>}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button C={C} onClick={() => setAsk(null)} disabled={busy}>Cancel</Button>
              <Button C={C} kind="primary" disabled={busy} onClick={() => toggle(ask === "on")}>
                {busy ? "Saving…" : ask === "on" ? "Turn on" : "Turn off"}
              </Button>
            </div>
          </div>
        )}

        {err && <div role="alert" style={{ marginTop: 12, padding: "8px 12px", borderRadius: 10, background: C.roseTint, color: C.rose, fontSize: 13.5 }}>{err}</div>}

        <div style={{ marginTop: 14, fontSize: 13 }}>
          <a href={link} target="_blank" rel="noreferrer" style={{ color: C.text2, fontWeight: 600 }}>Open in Drive ›</a>
        </div>
      </div>
    </div>
  );
}
