import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";


const PREFIX = "tenplus_cc:";
export const draftKey = (cardId, field) => `${PREFIX}${cardId}:${field}`;
const storeOf = () => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } };

export function readDraft(store, cardId, field) {
  try {
    const raw = store?.getItem(draftKey(cardId, field));
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d === "object" && "v" in d ? d : null;
  } catch { return null; }
}
export function writeDraft(store, cardId, field, value) {
  try { store?.setItem(draftKey(cardId, field), JSON.stringify({ v: value, at: Date.now() })); } catch {  }
}
export function clearDraft(store, cardId, field) {
  try { store?.removeItem(draftKey(cardId, field)); } catch {  }
}
export function startValue(stored, draft) {
  if (!draft) return { value: stored, restored: false };
  const same = String(draft.v ?? "").trim() === String(stored ?? "").trim();
  return same ? { value: stored, restored: false, stale: true } : { value: draft.v, restored: true };
}

let state = { pending: 0, error: false, savedAt: 0 };
const listeners = new Set();
const emit = (next) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
export const saveState = () => state;
export function subscribeSave(l) { listeners.add(l); return () => listeners.delete(l); }
export function useSaveState() { return useSyncExternalStore(subscribeSave, saveState, saveState); }
export function resetSaveState() { emit({ pending: 0, error: false, savedAt: 0 }); }
export function saveLabel(s, now = Date.now()) {
  if (s.pending > 0) return "Saving…";
  if (s.error) return "Not saved";
  if (s.savedAt && now - s.savedAt < 4000) return "✓ Saved";
  return "";
}

export function useLiveFields({ id, keys, stored, save, delay = 700 }) {
  const store = storeOf();
  const open = () => {
    const now = stored();
    const out = {}, restored = [];
    for (const k of keys) {
      const s = startValue(now[k], readDraft(store, id, k));
      if (s.stale) clearDraft(store, id, k);
      out[k] = s.value;
      if (s.restored) restored.push(k);
    }
    return { out, restored, now };
  };
  const first = useRef(null);
  if (first.current === null) first.current = open();
  const [vals, setVals] = useState(first.current.out);
  const [status, setStatus] = useState({});
  const latest = useRef(first.current.out);
  const synced = useRef({ id, ...first.current.now });
  const timers = useRef({});
  const fades = useRef({});
  const saveRef = useRef(save);
  saveRef.current = save;
  const idRef = useRef(id);

  const mark = (k, s) => {
    setStatus((x) => ({ ...x, [k]: s }));
    clearTimeout(fades.current[k]);
    if (s === "saved") fades.current[k] = setTimeout(() => setStatus((x) => ({ ...x, [k]: undefined })), 2500);
  };
  const run = useCallback(async (k) => {
    clearTimeout(timers.current[k]); delete timers.current[k];
    const cardId = idRef.current;
    const value = latest.current[k];
    if (String(value ?? "").trim() === String(synced.current[k] ?? "").trim()) { clearDraft(store, cardId, k); return; }
    mark(k, "saving");
    emit({ pending: state.pending + 1 });
    let res;
    try { res = await saveRef.current(k, value); } catch (e) { res = { error: e }; }
    if (res?.error) {
      emit({ pending: Math.max(0, state.pending - 1), error: true });
      mark(k, "error");
      return;
    }
    synced.current = { ...synced.current, [k]: value };
    if (String(latest.current[k] ?? "") === String(value ?? "")) clearDraft(store, cardId, k);
    emit({ pending: Math.max(0, state.pending - 1), error: false, savedAt: Date.now() });
    mark(k, "saved");
  }, [store]);   // eslint-disable-line react-hooks/exhaustive-deps

  const flush = useCallback((k) => {
    const list = k ? [k] : Object.keys(timers.current);
    list.forEach((x) => run(x));
  }, [run]);

  const set = (k, v) => {
    latest.current = { ...latest.current, [k]: v };
    setVals(latest.current);
    writeDraft(store, idRef.current, k, v);
    clearTimeout(timers.current[k]);
    timers.current[k] = setTimeout(() => run(k), delay);
  };

  useEffect(() => { first.current.restored.forEach((k) => run(k)); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const sig = JSON.stringify(stored());
  useEffect(() => {
    if (idRef.current !== id) {
      flush();
      idRef.current = id;
      const o = open();
      latest.current = o.out; synced.current = { id, ...o.now };
      setVals(o.out); setStatus({});
      o.restored.forEach((k) => run(k));
      return;
    }
    const now = stored();
    const changed = keys.filter((k) => String(synced.current[k] ?? "") !== String(now[k] ?? ""));
    if (!changed.length) return;
    const free = changed.filter((k) => !timers.current[k] && String(latest.current[k] ?? "") === String(synced.current[k] ?? ""));
    synced.current = { ...synced.current, ...Object.fromEntries(changed.map((k) => [k, now[k]])) };
    if (!free.length) return;
    latest.current = { ...latest.current, ...Object.fromEntries(free.map((k) => [k, now[k]])) };
    setVals(latest.current);
  }, [id, sig]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const now = () => flush();
    const vis = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", vis);
      flush();
      Object.values(fades.current).forEach(clearTimeout);
    };
  }, [flush]);

  return { vals, set, flush, status, retry: run };
}
