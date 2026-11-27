import { useEffect, useState } from "react";
import { captureKind } from "../../lib/receiptUtils";

function EmailFrame({ url, style }) {
  const [html, setHtml] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let alive = true;
    setHtml(null); setErr(null);
    fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => { if (alive) setHtml(t); })
      .catch((e) => { if (alive) setErr(e.message || "Could not load the email"); });
    return () => { alive = false; };
  }, [url]);
  if (err) return <div style={{ ...style, display: "flex", alignItems: "center", justifyContent: "center", color: "#666", fontSize: 13.5 }}>Couldn't load the email ({err}).</div>;
  if (html == null) return <div style={{ ...style, display: "flex", alignItems: "center", justifyContent: "center", color: "#666", fontSize: 13.5 }}>Loading the email…</div>;
  const doc = /<[a-z!][\s\S]*>/i.test(html) ? html : `<pre style="white-space:pre-wrap;font:13px/1.5 system-ui,sans-serif;margin:16px">${html.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}</pre>`;
  return <iframe title="email" sandbox="" srcDoc={doc} style={style} />;
}

export function DocView({ url, path, style = {}, onClick }) {
  if (!url) return null;
  const kind = captureKind(path || url);
  const frame = { width: "100%", border: "none", borderRadius: 6, background: "#fff", ...style };
  if (kind === "pdf") return <iframe src={url} title="document" onClick={onClick} style={frame} />;
  if (kind === "email") return <EmailFrame url={url} style={frame} />;
  return <img src={url} alt="" onClick={onClick} style={{ width: "100%", objectFit: "contain", borderRadius: 6, background: "#000", ...style }} />;
}

export function DocOverlay({ url, path, onClose }) {
  if (!url) return null;
  const kind = captureKind(path || url);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={(e) => e.stopPropagation()} style={kind === "image" ? {} : { width: "min(900px, 90vw)", height: "90vh" }}>
        {kind === "image"
          ? <img src={url} alt="receipt" style={{ maxWidth: "90vw", maxHeight: "90vh", borderRadius: 6, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }} />
          : <DocView url={url} path={path} style={{ height: "90vh", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }} />}
      </div>
    </div>
  );
}
