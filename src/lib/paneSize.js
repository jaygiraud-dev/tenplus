import { useEffect, useState } from "react";

export const PANES = {
  list:    { key: "tenplus_mail_list_w", def: 400, min: 260, max: 720 },
  compose: { key: "tenplus_compose_size", def: { w: 680, h: null }, min: { w: 420, h: 360 } },
};

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));

export const listMax = (row, rail = 190, gaps = 32) => Math.max(PANES.list.min, Math.min(PANES.list.max, (row || 0) - rail - gaps - 360));

export function composeBox(size, vw, vh) {
  const s = size || PANES.compose.def, m = PANES.compose.min;
  const w = clamp(s.w, Math.min(m.w, vw - 32), vw - 32);
  const h = s.h == null ? Math.min(Math.round(vh * 0.78), 760) : clamp(s.h, Math.min(m.h, vh - 24), vh - 24);
  const right = clamp(vw - w - 16, 16, 96);
  return { w, h, right };
}

const EVT = "tenplus-pane-size";
export function readPane(name) {
  const p = PANES[name];
  try {
    const raw = localStorage.getItem(p.key);
    if (raw == null) return p.def;
    const v = JSON.parse(raw);
    return typeof p.def === "number" ? (Number.isFinite(v) ? v : p.def) : (v && Number.isFinite(v.w) && (v.h == null || Number.isFinite(v.h)) ? v : p.def);
  } catch { return p.def; }
}
export function writePane(name, value) {
  try { localStorage.setItem(PANES[name].key, JSON.stringify(value)); } catch {  }
  try { window.dispatchEvent(new CustomEvent(EVT, { detail: { name, value } })); } catch {  }
}
export function resetPane(name) {
  try { localStorage.removeItem(PANES[name].key); } catch {  }
  try { window.dispatchEvent(new CustomEvent(EVT, { detail: { name, value: PANES[name].def } })); } catch {  }
}

export function usePane(name) {
  const [v, setV] = useState(() => readPane(name));
  useEffect(() => {
    const f = (e) => { if (e.detail?.name === name) setV(e.detail.value); };
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, [name]);
  return [v, (value) => writePane(name, value)];
}

export function dragFrom(e, onMove) {
  if (e.button != null && e.button !== 0) return;
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY;
  const move = (ev) => onMove(ev.clientX - x0, ev.clientY - y0);
  const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; document.body.style.userSelect = ""; };
  document.body.style.userSelect = "none";
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}
