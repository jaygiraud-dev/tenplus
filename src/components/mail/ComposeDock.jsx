import { useEffect, useRef, useState } from "react";
import MailCompose from "./MailCompose";
import { useComposeDock, setMinimized, closeCompose } from "../../lib/composeDock";
import { usePane, composeBox } from "../../lib/paneSize";

const BAR_W = 280, GAP = 12, EDGE = 16;

export default function ComposeDock({ C }) {
  const items = useComposeDock();
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const notify = (msg, t = "teal") => {
    clearTimeout(timer.current);
    setToast({ msg, t, k: Date.now() });
    timer.current = setTimeout(() => setToast(null), 3800);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const [vw, setVw] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  useEffect(() => { const f = () => setVw(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  const [size] = usePane("compose");
  const open = items.some((x) => !x.minimized);
  const box = composeBox(size, vw, typeof window === "undefined" ? 1000 : window.innerHeight);
  const start = open ? box.right + box.w + GAP : EDGE;
  let bar = 0;
  return (
    <>
      {items.map((x) => {
        const right = x.minimized ? start + (bar++) * (BAR_W + GAP) : undefined;
        return (
          <MailCompose key={x.key} C={C} init={x.init} mine={x.mine} notify={notify}
            minimized={x.minimized} dockRight={right} onMinimize={(m) => setMinimized(x.key, m)}
            onClose={() => closeCompose(x.key, "closed")}
            onSent={() => { closeCompose(x.key, "sent"); notify("Sent"); }} />
        );
      })}
      {toast && <div key={toast.k} className="tv-toast" role="status" style={{ position: "fixed", left: 24, bottom: 24, zIndex: 950, background: toast.t === "rose" ? C.roseFill : C.text, color: toast.t === "rose" ? "#fff" : C.bg, borderRadius: 12, padding: "11px 16px", fontSize: 14, fontWeight: 700, boxShadow: C.shadowLoud, maxWidth: "min(520px, calc(100vw - 48px))", display: "flex", gap: 10, alignItems: "center" }}>
        <span>{toast.msg}</span>
        <button onClick={() => setToast(null)} aria-label="Dismiss" style={{ border: "none", background: "none", color: "inherit", cursor: "pointer", fontSize: 13 }}>✕</button>
      </div>}
    </>
  );
}
