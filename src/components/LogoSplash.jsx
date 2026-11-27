import { useEffect, useState } from "react";

const KEY = "tenplus_last_active";
const THRESHOLD_MS = 2 * 60 * 60 * 1000;
const DURATION_MS = 4500;

export default function LogoSplash() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let stale = true;
    try {
      const last = Number(localStorage.getItem(KEY) || 0);
      stale = !last || Date.now() - last > THRESHOLD_MS;
    } catch {  }
    if (stale) setShow(true);

    const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch {  } };
    mark();
    const iv = setInterval(mark, 60_000);
    const onVis = () => { if (document.visibilityState === "hidden") mark(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("beforeunload", mark);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("beforeunload", mark); };
  }, []);

  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(false), DURATION_MS);
    return () => clearTimeout(t);
  }, [show]);

  if (!show) return null;
  return (
    <div className="logo-splash" onClick={() => setShow(false)}>
      <div className="logo-splash-glow" />
      <div className="logo-splash-lockup" role="img" aria-label="TenPlus OS">
        <div className="logo-splash-mark" />
        <div className="logo-splash-os" aria-hidden="true">OS</div>
      </div>
    </div>
  );
}
