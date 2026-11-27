const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const clean = (t) => (typeof t === "string" ? t.replace(/\r\n?/g, "\n").trim() : "");

export const MAX_HOOKS = 6;
export const hookLabel = (i) => String.fromCharCode(66 + i);

export function hooksOf(script) {
  const raw = isObj(script) && Array.isArray(script.hooks) ? script.hooks : [];
  return raw.filter(isObj).map((h, i) => ({ id: String(h.id || "h" + i), text: typeof h.text === "string" ? h.text : "", by: h.by || null, at: h.at || null }));
}
export const liveHooks = (script) => hooksOf(script).filter((h) => clean(h.text)).map((h, i) => ({ ...h, label: hookLabel(i), text: clean(h.text) }));

const withHooks = (script, hooks) => ({ ...(isObj(script) ? script : {}), hooks });
const newId = (at) => "h" + Date.parse(at || 0).toString(36) + Math.random().toString(36).slice(2, 6);

export function addHook(script, text, by, at) {
  const list = hooksOf(script);
  if (list.length >= MAX_HOOKS) return null;
  return withHooks(script, [...list, { id: newId(at), text: typeof text === "string" ? text : "", by: by || null, at }]);
}
export function editHook(script, id, text, by, at) {
  const list = hooksOf(script);
  const i = list.findIndex((h) => h.id === id);
  if (i < 0 || list[i].text === text) return null;
  const next = list.slice(); next[i] = { ...list[i], text, by: by || list[i].by, at };
  return withHooks(script, next);
}
export function removeHook(script, id) {
  const list = hooksOf(script);
  if (!list.some((h) => h.id === id)) return null;
  return withHooks(script, list.filter((h) => h.id !== id));
}
export function makeMain(script, id, first, by, at) {
  const s = isObj(script) ? script : {};
  const list = hooksOf(s);
  const i = list.findIndex((h) => h.id === id);
  if (i < 0 || !clean(list[i].text)) return null;
  const k = String(first);
  const lines = isObj(s.lines) ? s.lines : {};
  const old = typeof lines[k] === "string" ? lines[k] : "";
  const next = list.slice();
  if (clean(old)) next[i] = { ...list[i], text: old, by: by || null, at }; else next.splice(i, 1);
  return { ...s, lines: { ...lines, [k]: list[i].text }, hooks: next };
}
export const hooksText = (script) => liveHooks(script).map((h) => `Hook ${h.label}: ${h.text}`).join("\n");
