import { useEffect, useRef } from "react";


const canon = (v) => {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
};

export function useAutoSave(value, save, { delay = 400, enabled = true } = {}) {
  const lastSaved = useRef(canon(value));
  const latest = useRef(value);
  const saveRef = useRef(save);
  const timer = useRef(null);
  saveRef.current = save;
  latest.current = value;

  useEffect(() => {
    if (!enabled) return;
    const key = canon(value);
    if (key === lastSaved.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      lastSaved.current = key;
      saveRef.current(value);
    }, delay);
    return () => clearTimeout(timer.current);
  }, [value, delay, enabled]);

  useEffect(() => () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      const key = canon(latest.current);
      if (key !== lastSaved.current) { lastSaved.current = key; saveRef.current(latest.current); }
    }
  }, []);

  return {
    flush: () => {
      if (!timer.current) return;
      clearTimeout(timer.current); timer.current = null;
      const key = canon(latest.current);
      if (key !== lastSaved.current) { lastSaved.current = key; saveRef.current(latest.current); }
    },
    cancel: () => {
      clearTimeout(timer.current); timer.current = null;
      lastSaved.current = canon(latest.current);
    },
  };
}

export function useCommitOnClose(value, when, commit) {
  const latest = useRef(value);
  const whenRef = useRef(when);
  const commitRef = useRef(commit);
  const cancelled = useRef(false);
  latest.current = value; whenRef.current = when; commitRef.current = commit;

  useEffect(() => () => {
    if (cancelled.current) return;
    const v = latest.current;
    if (whenRef.current(v)) commitRef.current(v);
  }, []);

  return () => { cancelled.current = true; };
}

export function onFocusLeave(e, cb) {
  const el = e.currentTarget;
  setTimeout(() => {
    if (!document.hasFocus()) return;
    if (el.isConnected && el.contains(document.activeElement)) return;
    cb();
  }, 0);
}
