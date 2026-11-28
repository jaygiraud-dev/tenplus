import { useEffect, useRef, useState } from "react";
import { openGoogleConsent, CONSENT_SUMMARY } from "../lib/googleAuth";
import { authFetch } from "../lib/authFetch";
import MoreInfo from "./MoreInfo";



export default function UserMenu({ currentUser, ownerMap, C, onSignOut, onTeam = null }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);
  const panelRef = useRef(null);

  const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); } catch { return ""; } };
  const fmtAgo = (iso) => {
    if (!iso) return "never";
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60)        return "just now";
    if (diff < 3600)      return Math.floor(diff / 60) + "m ago";
    if (diff < 86400)     return Math.floor(diff / 3600) + "h ago";
    return Math.floor(diff / 86400) + "d ago";
  };

  const loadStatus = async () => {
    try {
      const r = await authFetch("/.netlify/functions/gmail-status");
      if (r.ok) setStatus(await r.json());
    } catch {  }
  };

  useEffect(() => { loadStatus(); }, []);
  useEffect(() => { if (open) loadStatus(); }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (!panelRef.current) return;
      if (panelRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const startOAuth = async (account) => {
    let clientId = status?.google_client_id;
    if (!clientId) {
      try {
        const r = await authFetch("/.netlify/functions/gmail-status");
        if (r.ok) {
          const s = await r.json();
          setStatus(s);
          clientId = s.google_client_id;
        }
      } catch {  }
    }
    if (!clientId) {
      alert("GOOGLE_CLIENT_ID is not set in Netlify env vars. Add it and redeploy first.");
      return;
    }
    setBusy(account);
    openGoogleConsent({ clientId, account, onClosed: () => { setBusy(null); loadStatus(); } });
  };

  const disconnect = async (account) => {
    const who = account === "hendra" ? "Hendra" : "Dylan";
    if (!confirm(`Disconnect ${who}'s Google account from TenPlus?\n\nInbox scanning and vendor-email drafting stop working for ${who} until it's reconnected.`)) return;
    setBusy(account);
    try {
      await authFetch("/.netlify/functions/gmail-status", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect", account }),
      });
    } catch {  }
    setBusy(null);
    loadStatus();
  };

  if (!currentUser) return null;
  const me = ownerMap[currentUser] || { label: String(currentUser || "?").replace(/^./, (c) => c.toUpperCase()), color: "#86909A" };

  return (
    <div ref={panelRef} style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((p) => !p)}
        title={`Signed in as ${me.label} — open menu`}
        className="avatar"
        style={{ background: me.color }}
      >
        {me.label[0]}
      </button>
      {open && (
        <div style={{
          position: "absolute",
          right: 0,
          top: "calc(100% + 6px)",
          minWidth: 260,
          background: C.card,
          border: `1px solid ${C.border}`,
          borderRadius: 8,
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
          zIndex: 1500,
          padding: 12,
          fontFamily: "'Inter','Inter',sans-serif",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, paddingBottom: 10, borderBottom: `1px solid ${C.border}` }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: me.color, color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14.5, fontWeight: 700 }}>{me.label[0]}</div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>{me.label}</div>
              <div style={{ fontSize: 12, color: C.muted }}>Signed in to TenPlus</div>
            </div>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 8 }}>
            Google Accounts
          </div>

          {["hendra", "dylan"].map((acct) => {
            const acctStatus = status?.[acct] || {};
            const email = acctStatus.email || null;
            const connected = !!acctStatus.connected;
            const sc = acctStatus.scopes;
            const label = ownerMap[acct]?.label || acct;
            return (
              <div key={acct} style={{ marginBottom: 8, padding: 8, background: C.inputBg, borderRadius: 5 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{label}</div>
                    <div style={{ fontSize: 12, color: connected ? "#4ECDC4" : "#FF6B6B", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 5 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: connected ? "#4ECDC4" : "#FF6B6B", flexShrink: 0 }} />
                      {connected ? `Connected${email ? ` · ${email}` : ""}${acctStatus.connected_at ? ` · since ${fmtDate(acctStatus.connected_at)}` : ""}` : "Not connected"}
                    </div>
                    {connected && sc?.known && sc.missing.length > 0 && (
                      <div style={{ fontSize: 12, color: C.yellow, marginTop: 2, lineHeight: 1.35 }}>
                        Re-authorize to enable {sc.missing.join(" + ")}
                      </div>
                    )}
                    {connected && sc && sc.known === false && (
                      <div style={{ fontSize: 12, color: C.muted, marginTop: 2, lineHeight: 1.35 }}>
                        Connected before permissions were recorded. Re-authorize once to confirm inbox + Drive access.
                      </div>
                    )}
                  </div>
                  {!connected && (
                    <button onClick={() => startOAuth(acct)} disabled={busy === acct}
                      style={{ background: C.accent, color: C.accentOn, border: `1px solid ${C.accent}`, borderRadius: 4, padding: "5px 11px", fontSize: 12, fontWeight: 600, cursor: busy === acct ? "wait" : "pointer", whiteSpace: "nowrap", opacity: busy === acct ? 0.6 : 1, fontFamily: "inherit" }}>
                      {busy === acct ? "…" : "Connect"}
                    </button>
                  )}
                  {connected && (
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <button onClick={() => startOAuth(acct)} disabled={busy === acct} title="Sign in to Google again (fixes expired or missing permissions)"
                        style={{ background: "transparent", color: C.muted, border: "none", padding: "5px 2px", fontSize: 12, cursor: busy === acct ? "wait" : "pointer", fontFamily: "inherit", textDecoration: "underline", whiteSpace: "nowrap" }}>
                        {busy === acct ? "…" : "Re-authorize"}
                      </button>
                      <button onClick={() => disconnect(acct)} disabled={busy === acct} title={`Disconnect ${label}'s Google account from TenPlus`}
                        style={{ background: "transparent", color: C.muted, border: "none", padding: "5px 2px", fontSize: 12, cursor: busy === acct ? "wait" : "pointer", fontFamily: "inherit", textDecoration: "underline", whiteSpace: "nowrap" }}>
                        Disconnect
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <MoreInfo style={{ color: C.muted, marginTop: 4, marginBottom: 10 }}>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 10, lineHeight: 1.4 }}>
              {CONSENT_SUMMARY}
            </div>
            <div style={{ fontSize: 12, color: C.muted }}>
              Inbox scan runs every Monday · last run {fmtAgo(status?.last_scan_at)} · run it now from Expenses › Setup.
            </div>
          </MoreInfo>

          {onTeam && (
            <button
              onClick={() => { setOpen(false); onTeam(); }}
              style={{ width: "100%", marginBottom: 8, background: C.accent, color: C.accentOn, border: "none", borderRadius: 4, padding: "8px 10px", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}
            >
              Team &amp; access
            </button>
          )}
          <button
            onClick={() => { setOpen(false); onSignOut(); }}
            style={{
              width: "100%",
              background: "transparent",
              color: "#FF6B6B",
              border: `1px solid #FF6B6B40`,
              borderRadius: 4,
              padding: "6px 10px",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            Sign out of TenPlus
          </button>
        </div>
      )}
    </div>
  );
}
