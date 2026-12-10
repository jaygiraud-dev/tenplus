import { useEffect, useRef, useState } from "react";
import { DC } from "../../lib/theme";
import { saveCoverShot } from "../../lib/contentData";
import { filmingSteps, filmGotKey, readGot, toggleGot } from "../../lib/contentView";
import { FS } from "./cardSizes";

const K = DC;
const LINE = 30, NOTE = 16, TAP = 56;

const loadGot = (id) => { try { return readGot(window.localStorage.getItem(filmGotKey(id))); } catch { return []; } };
const storeGot = (id, got) => { try { window.localStorage.setItem(filmGotKey(id), JSON.stringify(got)); } catch {  } };

export default function FilmingView({ card, supabase, onClose, onPatched, setError }) {
  const steps = filmingSteps(card);
  const lineSteps = steps.filter((s) => s.kind === "line");
  const [at, setAt] = useState(0);
  const [got, setGot] = useState(() => loadGot(card.id));
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverDone, setCoverDone] = useState(null);
  const box = useRef(null);
  const step = steps[Math.min(at, steps.length - 1)];
  const last = at >= steps.length - 1;
  const next = () => (last ? onClose() : setAt((i) => Math.min(i + 1, steps.length - 1)));
  const back = () => setAt((i) => Math.max(i - 1, 0));

  useEffect(() => {
    let lock = null, off = false;
    const ask = async () => {
      try { if (!off && navigator.wakeLock && document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen"); } catch { lock = null; }
    };
    const vis = () => { if (document.visibilityState === "visible") ask(); };
    ask();
    document.addEventListener("visibilitychange", vis);
    return () => { off = true; document.removeEventListener("visibilitychange", vis); try { lock?.release(); } catch {  } };
  }, []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = prev; };
  }, []);
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });   // eslint-disable-line react-hooks/exhaustive-deps

  const touch = useRef(null);
  const onTouchStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : back)();
  };
  const onTap = (e) => {
    if (e.target.closest("button, a, input, label, summary")) return;
    if (window.getSelection && String(window.getSelection())) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX > r.left + r.width / 2) next(); else back();
  };

  const tick = (index) => { const n = toggleGot(got, index); setGot(n); storeGot(card.id, n); };
  const done = coverDone == null ? !!(step.kind === "cover" && step.done) : coverDone;
  const setCover = async (v) => {
    if (!supabase) return;
    setCoverBusy(true); setCoverDone(v);
    const res = await saveCoverShot(supabase, card.id, "done", v, card);
    setCoverBusy(false);
    if (res?.error) { setCoverDone(null); setError?.(res.error.message || "Could not save the cover tick"); }
    else onPatched?.(card.id, res.patch);
  };

  const nGot = lineSteps.filter((l) => got.includes(l.index)).length;
  const head = step.kind === "line" ? `${step.n} of ${step.total} · ${nGot} filmed` : `${nGot} of ${lineSteps.length} filmed`;
  const meta = { fontSize: FS.body, fontWeight: 700, color: K.text2, margin: 0 };
  const body = { fontSize: NOTE, lineHeight: 1.5, color: K.text, margin: 0 };
  const list = (items) => <ul style={{ ...body, paddingLeft: 22, display: "grid", gap: 8 }}>{items.map((t, i) => <li key={i} style={{ whiteSpace: "pre-wrap" }}>{t}</li>)}</ul>;
  const part = (title, items) => items.length > 0 && <div style={{ display: "grid", gap: 6 }}><h3 style={meta}>{title}</h3>{list(items)}</div>;
  const btn = { font: "inherit", fontSize: NOTE, fontWeight: 700, minHeight: TAP, borderRadius: 14, cursor: "pointer", padding: "0 16px" };
  const quietBtn = { ...btn, background: K.card, color: K.text, border: "1px solid " + K.borderLight };
  const gotIt = step.kind === "line" && got.includes(step.index);

  let middle;
  if (step.kind === "before") {
    middle = (
      <div style={{ display: "grid", gap: 20 }}>
        <h2 style={{ fontSize: 22, fontWeight: 800, color: K.text, margin: 0 }}>Before you film</h2>
        {part("BTS photos", step.bts ? [step.bts] : [])}
        {part("Get ready", step.ready)}
        {part("How to do it", step.how)}
        {part(step.shotsLabel || "Shot list", step.shots)}
        {part("When you film", step.rules)}
      </div>
    );
  } else if (step.kind === "line") {
    middle = (
      <div style={{ display: "grid", gap: 20, alignContent: "center", minHeight: "100%" }}>
        <p data-testid="filming-where" style={meta}>{[step.where, step.beat].filter(Boolean).join(" · ")}</p>
        {step.line
          ? <p data-testid="filming-line" style={{ fontSize: LINE, fontWeight: 700, lineHeight: 1.3, color: K.text, margin: 0, whiteSpace: "pre-wrap" }}>{step.line}</p>
          : <p data-testid="filming-line" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3, color: K.text2, margin: 0 }}>No line written for this beat yet.{step.job ? <span style={{ display: "block", fontSize: NOTE, fontWeight: 500, marginTop: 8 }}>Its job: {step.job}</span> : null}</p>}
        {step.note && <p data-testid="filming-camera" style={{ ...body, color: K.text2 }}><b style={{ color: K.text }}>Camera while you say it:</b> {step.note}</p>}
        {Array.isArray(step.hooks) && step.hooks.length > 0 && (
          <div data-testid="filming-hooks" style={{ display: "grid", gap: 10, borderTop: "1px solid " + K.borderLight, paddingTop: 16 }}>
            <p style={{ ...meta, fontWeight: 700, color: K.text }}>Also film these hooks, one take each (trial reels):</p>
            {step.hooks.map((h) => <p key={h.label} style={{ ...body, color: K.text, margin: 0 }}><b>Hook {h.label}:</b> {h.text}</p>)}
          </div>
        )}
        <p style={{ ...meta, borderTop: "1px solid " + K.borderLight, paddingTop: 16, fontWeight: 600, lineHeight: 1.5 }}>
          {step.cutaway
            ? <><b style={{ color: K.text }}>Extra B-roll, a separate shot (no talking){step.cutawayLen ? `, ${step.cutawayLen}` : ""}:</b> {step.cutaway}{step.cutawayFrom === "claude" ? " · Claude's idea" : ""}</>
            : "No extra B-roll: this line is all you."}
        </p>
      </div>
    );
  } else if (step.kind === "broll") {
    middle = (
      <div style={{ display: "grid", gap: 16 }}>
        <h2 style={{ fontSize: 22, fontWeight: 800, color: K.text, margin: 0 }}>B-roll to grab</h2>
        <p style={{ ...body, color: K.text2 }}>Film these in one go, after the lines. Silent, a few seconds each.</p>
        <ol style={{ ...body, paddingLeft: 0, listStyle: "none", display: "grid", gap: 12 }}>
          {step.items.map((c) => (
            <li key={c.n} style={{ display: "flex", gap: 12 }}>
              <span style={{ flex: "none", width: 24, fontWeight: 800, color: K.violet }}>{c.n}</span>
              <span>{c.text}{c.from === "claude" ? <span style={{ color: K.text2 }}> · Claude's idea</span> : null}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  } else {
    middle = (
      <div style={{ display: "grid", gap: 16 }}>
        <h2 style={{ fontSize: 22, fontWeight: 800, color: K.text, margin: 0 }}>Cover photo</h2>
        {step.title && <p style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.3, color: K.text, margin: 0 }}>“{step.title}”</p>}
        <p style={body}>{step.shot ? step.shot.charAt(0).toUpperCase() + step.shot.slice(1) : ""}</p>
        {step.framing && <p style={{ ...body, color: K.text2 }}>Framing: {step.framing}</p>}
        {step.light && <p style={{ ...body, color: K.text2 }}>Light: {step.light}</p>}
        <label style={{ display: "flex", gap: 12, alignItems: "center", minHeight: TAP, fontSize: NOTE, fontWeight: 700, color: K.text, cursor: supabase ? "pointer" : "default" }}>
          <input type="checkbox" data-testid="filming-cover-taken" checked={done} disabled={coverBusy || !supabase} onChange={(e) => setCover(e.target.checked)} style={{ width: 24, height: 24, accentColor: K.tealDot, flex: "none" }} />
          Cover photo taken
        </label>
      </div>
    );
  }

  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Filming view" data-testid="filming-view" className="tv-fade"
      style={{ position: "fixed", inset: 0, zIndex: 2000, background: K.bg, color: K.text, display: "flex", flexDirection: "column", fontFamily: "inherit", outline: "none",
        paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div style={{ flex: "none", padding: "8px 8px 0", display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" onClick={onClose} style={{ font: "inherit", fontSize: FS.row, fontWeight: 800, color: K.text, background: "none", border: "none", minHeight: 44, minWidth: 72, padding: "0 8px", cursor: "pointer", textAlign: "left" }}>✕ Done</button>
        <span data-testid="filming-count" style={{ flex: 1, textAlign: "center", fontSize: FS.body, fontWeight: 700, color: K.text2 }}>{head}</span>
        <span style={{ width: 72 }} />
      </div>
      <div aria-hidden="true" style={{ flex: "none", display: "flex", gap: 4, padding: "8px 16px 0" }}>
        {lineSteps.map((l) => (
          <span key={l.index} style={{ flex: "1 1 0", height: 4, borderRadius: 4, background: step.kind === "line" && step.index === l.index ? K.text : got.includes(l.index) ? K.tealText : K.borderLight }} />
        ))}
      </div>
      <div onClick={onTap} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
        style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", padding: "24px 24px 8px", width: "100%", maxWidth: 720, margin: "0 auto", boxSizing: "border-box" }}>
        {middle}
      </div>
      <div style={{ flex: "none", padding: "12px 16px 20px", display: "grid", gap: 10, width: "100%", maxWidth: 720, margin: "0 auto", boxSizing: "border-box" }}>
        {step.kind === "line" && (
          <button type="button" aria-pressed={gotIt} data-testid="filming-got-it" onClick={() => tick(step.index)}
            style={{ ...btn, fontWeight: 800, border: "none", background: gotIt ? K.tealDot : K.text, color: gotIt ? K.text : K.bg }}>
            {gotIt ? "✓ Got it" : "Got it"}
          </button>
        )}
        <div style={{ display: "flex", gap: 10 }}>
          <button type="button" onClick={back} disabled={at === 0} style={{ ...quietBtn, flex: "1 1 0", opacity: at === 0 ? 0.45 : 1 }}>‹ Back</button>
          <button type="button" data-testid="filming-next" onClick={next} style={{ ...quietBtn, flex: "1 1 0", ...(last ? { background: K.text, color: K.bg, border: "none", fontWeight: 800 } : null) }}>{last ? "Done" : "Next ›"}</button>
        </div>
      </div>
    </div>
  );
}
