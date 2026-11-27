import { useEffect, useState } from "react";


const ASSET_DIR = "/assets/";
const ASSET_RE = /\/assets\/([A-Za-z0-9_-]+\.js)/g;
const POLL_MS = 60_000;

function runningAssets() {
  try {
    return [...document.querySelectorAll('script[type="module"][src]')]
      .map((s) => new URL(s.getAttribute("src"), location.href).pathname)
      .filter((p) => p.startsWith(ASSET_DIR))
      .map((p) => p.slice(ASSET_DIR.length));
  } catch { return []; }
}

export default function UpdatePrompt({ C }) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const running = runningAssets();
    let baseline = null;
    let announced = null;
    let cancelled = false;
    let inFlight = false;
    let timer;

    const deployedAssets = async () => {
      try {
        const r = await fetch(`/?_v=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return null;
        const html = await r.text();
        const names = [...html.matchAll(ASSET_RE)].map((m) => m[1]);
        return names.length ? names : null;
      } catch { return null; }
    };

    const schedule = () => {
      if (cancelled) return;
      clearTimeout(timer);
      timer = setTimeout(check, POLL_MS);
    };

    const check = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      const names = await deployedAssets();
      inFlight = false;
      if (cancelled) return;
      if (!names) { schedule(); return; }

      const stale = running.length > 0 && running.some((n) => !names.includes(n));

      const fp = [...names].sort().join("|");
      const drifted = baseline !== null && fp !== baseline;
      if (baseline === null) baseline = fp;

      if ((stale || drifted) && fp !== announced) {
        announced = fp;
        setUpdateAvailable(true);
        setDismissed(false);
      }
      schedule();
    };

    const wake = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);

    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, []);

  if (!updateAvailable || dismissed) return null;
  return (
    <div style={{
      position: "fixed",
      top: 0, left: 0, right: 0,
      zIndex: 2000,
      background: C.accent,
      color: "#fff",
      padding: "9px 16px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 14,
      fontSize: 12,
      fontWeight: 600,
      boxShadow: "0 2px 14px rgba(0,0,0,0.35)",
      fontFamily: "'Inter','Inter',sans-serif",
    }}>
      <span>✨ A new version of TenPlus was just deployed</span>
      <button
        onClick={() => window.location.reload()}
        style={{
          background: "#fff",
          color: C.accent,
          border: "none",
          borderRadius: 4,
          padding: "5px 14px",
          fontSize: 11,
          fontWeight: 700,
          cursor: "pointer",
          letterSpacing: "0.04em",
          fontFamily: "inherit",
        }}>
        Refresh now
      </button>
      <button
        onClick={() => setDismissed(true)}
        title="Dismiss"
        style={{
          background: "transparent",
          color: "#fff",
          border: "1px solid rgba(255,255,255,0.45)",
          borderRadius: 4,
          padding: "5px 10px",
          fontSize: 10,
          cursor: "pointer",
          fontFamily: "inherit",
          letterSpacing: "0.04em",
        }}>
        Later
      </button>
    </div>
  );
}
