
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v.trim() : "");
export const HISTORY_MAX = 25;
const PEOPLE = ["dylan", "hendra"];

export function brollEdit(script, index, text, by, now = new Date().toISOString()) {
  const sc = isObj(script) ? script : {};
  const broll = isObj(sc.broll) ? sc.broll : {};
  const prev = str(broll[index]);
  const next = str(text);
  if (prev === next) return null;
  const meta = isObj(sc.broll_meta) ? sc.broll_meta : {};
  const hist = isObj(sc.broll_history) ? sc.broll_history : {};
  const old = isObj(meta[index]) ? meta[index] : {};
  const list = Array.isArray(hist[index]) ? hist[index] : [];
  const nextHist = prev ? [...list, { text: prev, by: old.by || null, at: old.at || null }].slice(-HISTORY_MAX) : list;
  const nextBroll = { ...broll };
  if (next) nextBroll[index] = next; else delete nextBroll[index];
  return {
    ...sc,
    broll: nextBroll,
    broll_meta: { ...meta, [index]: { by: PEOPLE.includes(by) ? by : null, at: now } },
    broll_history: { ...hist, [index]: nextHist },
    updated_at: now,
  };
}

export const brollMetaOf = (script, index) => (isObj(script?.broll_meta) && isObj(script.broll_meta[index]) ? script.broll_meta[index] : null);
export const brollHistoryOf = (script, index) => {
  const l = isObj(script?.broll_history) && Array.isArray(script.broll_history[index]) ? script.broll_history[index] : [];
  return l.filter((x) => isObj(x) && str(x.text)).slice().reverse();
};

const NAME = { dylan: "Dylan", hendra: "Hendra" };
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
export function editedLine(meta) {
  if (!isObj(meta) || !meta.at) return "";
  const who = NAME[meta.by];
  return [who ? `Last edited by ${who}` : "Last edited", when(meta.at)].filter(Boolean).join(" · ");
}
export const versionLine = (v) => [NAME[v.by] || "Someone", when(v.at)].filter(Boolean).join(" · ");
