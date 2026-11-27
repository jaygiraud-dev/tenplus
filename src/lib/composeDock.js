import { useSyncExternalStore } from "react";

let items = [];
const subs = new Set();
const done = new Set();
const emit = () => { items = [...items]; subs.forEach((f) => f()); };

export function openCompose(init, { mine = [] } = {}) {
  const key = init.key || Date.now();
  const same = init.draftId ? items.find((x) => x.init.draftId === init.draftId) : null;
  items = items.map((x) => ({ ...x, minimized: true }));
  if (same) items = items.map((x) => (x === same || x.key === same.key ? { ...x, minimized: false } : x));
  else items.push({ key, init: { ...init, key }, minimized: false, mine });
  emit();
}
export function setMinimized(key, minimized) {
  items = items.map((x) => (x.key === key ? { ...x, minimized } : minimized ? x : { ...x, minimized: true }));
  emit();
}
export function closeCompose(key, how = "closed") {
  const it = items.find((x) => x.key === key);
  items = items.filter((x) => x.key !== key);
  emit();
  if (it) done.forEach((f) => f(how, it));
}
export function onComposeDone(f) { done.add(f); return () => done.delete(f); }

const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const useComposeDock = () => useSyncExternalStore(subscribe, () => items, () => items);
export const _reset = () => { items = []; emit(); };
