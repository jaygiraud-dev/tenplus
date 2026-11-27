import { useEffect, useState } from "react";
import { authFetch } from "../../lib/authFetch";
import { triggerGmailScan, ScanResultModal } from "./invoices";
import MoreInfo from "../MoreInfo";
import { panelStyle, PanelHead, btnStyle, fieldStyle } from "./setupKit";

const SINCE_KEY = "tenplus_scan_since";

export default function GmailScanPanel({ C, onChanged }) {
  const [since, setSince] = useState(() => {
    try { const s = localStorage.getItem(SINCE_KEY); if (s) return s; } catch {  }
    const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10);
  });
  const [status, setStatus] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");
  const [archive, setArchive] = useState(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveErr, setArchiveErr] = useState("");

  const loadStatus = async () => {
    try { const r = await authFetch("/.netlify/functions/gmail-status"); if (r.ok) setStatus(await r.json()); } catch {  }
  };
  useEffect(() => { loadStatus(); }, []);
  useEffect(() => { try { localStorage.setItem(SINCE_KEY, since); } catch {  } }, [since]);

  const [progress, setProgress] = useState(null);
  const scan = async () => {
    setScanning(true); setErr(""); setProgress(null);
    try { const data = await triggerGmailScan({ since, onProgress: setProgress }); setResult(data); onChanged?.(); loadStatus(); }
    catch (e) { setErr(e.message); if (e.partial?.new_rows?.length) { setResult(e.partial); onChanged?.(); } }
    finally { setScanning(false); setProgress(null); }
  };

  const checkInbox = async (dryRun = true) => {
    setArchiving(true); setArchiveErr("");
    try {
      const r = await authFetch("/.netlify/functions/gmail-archive-receipts", { method: "POST", body: JSON.stringify({ account: "hendra", days: 180, dry_run: dryRun }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setArchiveErr(data.error || `HTTP ${r.status}`); if (data.booked) setArchive(data); return; }
      setArchive(data);
      if (!dryRun) loadStatus();
    } catch (e) { setArchiveErr(e.message); }
    finally { setArchiving(false); }
  };

  const fmtAgo = (iso) => {
    if (!iso) return "never";
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  };
  const accounts = status ? Object.entries(status).filter(([k, v]) => v && typeof v === "object" && "connected" in v) : [];

  return (
    <section className="tv-enter" style={panelStyle(C)}>
      <PanelHead C={C} title="Gmail invoice scan" dot={C.goldText} info="Runs every Monday at 6am and whenever you press Scan. Invoices and receipts it files land in To do." />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 14, color: C.text2 }}>Scan since</span>
        <input type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSince(e.target.value)}
          style={fieldStyle(C)} />
        <button onClick={scan} disabled={scanning} style={btnStyle(C, "primary", { opacity: scanning ? 0.6 : 1, cursor: scanning ? "wait" : "pointer" })}>
          {scanning ? "Scanning…" : "Scan Gmail now"}
        </button>
        <span style={{ fontSize: 13, color: C.muted }}>
          {scanning && progress
            ? <span style={{ color: C.text }}>Round {progress.round}{progress.retry ? " (retrying)" : ""} · {progress.filed} filed · {progress.remaining} to go</span>
            : scanning ? "Listing the inbox…" : <>Last run {fmtAgo(status?.last_scan_at)}</>}
          {!scanning && accounts.map(([k, v]) => <span key={k}> · {k}: {v.connected ? "connected" : "not connected"}</span>)}
        </span>
        {err && <span style={{ fontSize: 13.5, color: C.rose }}>{err}</span>}
      </div>
      {result && <ScanResultModal C={C} result={result} onClose={() => setResult(null)} onScanAgain={scan} />}

      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button onClick={() => checkInbox(true)} disabled={archiving} style={{ padding: "6px 14px", background: "transparent", color: C.text, border: `1px solid ${C.borderLight}`, borderRadius: 4, cursor: archiving ? "wait" : "pointer", fontSize: 13, fontWeight: 700, opacity: archiving ? 0.6 : 1 }}>
            {archiving ? "Checking…" : "Check unread receipts"}
          </button>
          <MoreInfo inline style={{ fontSize: 13, color: C.muted }}>Compares what's still unread in the inbox with what's booked here. Archiving only ever takes booked receipts out of the inbox — nothing is deleted.</MoreInfo>
        </div>
        {archiveErr && <div style={{ fontSize: 13.5, color: C.rose }}>{archiveErr}</div>}
        {archive && (
          <div style={{ fontSize: 13.5, color: C.text, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span>
                <b>{archive.booked.length}</b> unread receipt{archive.booked.length === 1 ? "" : "s"} already in Expenses
                {archive.archived > 0 ? <span style={{ color: C.tealText }}> — archived ✓</span> : archive.booked.length > 0 ? " — safe to archive" : ""}
                {" · "}{archive.unread_total} unread in the last {archive.window_days} days
              </span>
              {archive.booked.length > 0 && archive.archived === 0 && (
                <button onClick={() => checkInbox(false)} disabled={archiving} style={btnStyle(C, "primary", { height: 32, cursor: archiving ? "wait" : "pointer" })}>
                  {archiving ? "Archiving…" : `Archive ${archive.booked.length}`}
                </button>
              )}
              <button onClick={() => { setArchive(null); setArchiveErr(""); }} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, opacity: 0.6 }} title="Dismiss">✕</button>
            </div>
            {archive.booked.length > 0 && (
              <div style={{ maxHeight: 160, overflowY: "auto", fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
                {archive.booked.map((b) => <div key={b.id}>{b.date} · {b.vendor || "—"} · {b.currency || "USD"} {b.amount} · {b.status}</div>)}
              </div>
            )}
            {archive.unbooked.total > 0 && (
              <div>
                <div style={{ color: C.amber, fontWeight: 700 }}>
                  {archive.unbooked.total} unread email{archive.unbooked.total === 1 ? "" : "s"} look like receipts but are not in Expenses — left in the inbox.
                  {archive.unbooked.unscanned.length > 0 && " Some were never scanned: run Scan Gmail now with an earlier date."}
                </div>
                <div style={{ maxHeight: 200, overflowY: "auto", fontSize: 12.5, color: C.muted, lineHeight: 1.5, marginTop: 3 }}>
                  {[...archive.unbooked.unscanned, ...archive.unbooked.seen].map((m) => (
                    <div key={m.id}>
                      <a href={`https://mail.google.com/mail/u/0/#all/${m.thread_id}`} target="_blank" rel="noreferrer" style={{ color: C.tealText, textDecoration: "none" }}>{m.subject || "(no subject)"}</a>
                      {" · "}{m.from}{" · "}{m.date ? new Date(m.date).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}
                      {m.scanned ? <span style={{ opacity: 0.7 }}> · scanned, judged not a receipt</span> : <span style={{ color: C.amber }}> · never scanned</span>}
                    </div>
                  ))}
                  {archive.unbooked.truncated && <div>… and more — narrow the window with a scan first.</div>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
