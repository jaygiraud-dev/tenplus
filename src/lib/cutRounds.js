
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const str = (v, max = 4000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function geminiFromText(text, { model = null, at = null } = {}) {
  const t = str(text, 8000);
  if (!t) return null;
  const ready = (t.match(/ready to post\W{0,3}\s*(yes|no)\b/i) || [])[1];
  const score = (name) => { const m = t.match(new RegExp(`\\b${name}\\b\\W{0,3}\\s*(\\d{1,2}(?:\\.\\d)?)\\s*(?:/\\s*10)?`, "i")); return m ? Number(m[1]) : null; };
  const scores = {};
  for (const k of ["hook", "pacing", "audio", "story", "overall"]) { const v = score(k); if (v != null && v <= 10) scores[k] = v; }
  return { text: t, ready: ready ? ready.toLowerCase() === "yes" : null, scores, overall: scores.overall ?? null, model: str(model, 80), at: at || null };
}

export function geminiOf(version) {
  const g = version?.gemini;
  if (!g) return { checked: false, ready: null, overall: null, text: null, model: null };
  if (typeof g === "string") return { ...geminiOf({ gemini: geminiFromText(g) }), checked: true };
  if (!isObj(g)) return { checked: false, ready: null, overall: null, text: null, model: null };
  const overall = Number.isFinite(Number(g.overall)) ? Number(g.overall) : Number.isFinite(Number(g.scores?.overall)) ? Number(g.scores.overall) : null;
  return { checked: true, ready: typeof g.ready === "boolean" ? g.ready : null, overall, text: str(g.text) || str(g.note), model: str(g.model, 80) };
}

export function roundsOf(card) {
  const r = isObj(card?.review) ? card.review : {};
  const kept = Array.isArray(r.rounds) ? r.rounds.filter(isObj) : [];
  const all = [...kept];
  if (r.status && r.status !== "review" && r.at) all.push({ status: r.status, note: r.note || null, asks: r.asks || [], version: r.version || null, at: r.at });
  return all.map((x, i) => ({ n: i + 1, status: x.status, note: x.note || null, asks: Array.isArray(x.asks) ? x.asks.filter(Boolean) : [], version: x.version || null, at: x.at || null }));
}

export function reviewPatch(stored, status, note, asks, version, now = new Date().toISOString()) {
  const r = isObj(stored) ? stored : {};
  const rounds = Array.isArray(r.rounds) ? r.rounds.filter(isObj) : [];
  if (r.status && r.status !== "review" && r.at) rounds.push({ status: r.status, note: r.note || null, asks: r.asks || [], version: r.version || null, at: r.at });
  const next = { ...r, status, at: now, note: note || null, asks: asks || [], version: version || null, rounds };
  if (!rounds.length) delete next.rounds;
  return next;
}

export function openAsks(card) {
  const r = isObj(card?.review) ? card.review : {};
  if (r.status !== "changes") return [];
  const asks = (Array.isArray(r.asks) ? r.asks : []).map((a) => str(a, 600)).filter(Boolean);
  return asks.length ? asks : [str(r.note, 600)].filter(Boolean);
}

export function cutStats(card) {
  const vs = Array.isArray(card?.versions) ? card.versions : [];
  return { cuts: vs.length, unchecked: vs.filter((v) => !geminiOf(v).checked).length, rounds: roundsOf(card).filter((x) => x.status === "changes").length };
}

const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
export function cutPath(card, label, fileName) {
  const ext = (String(fileName || "").match(/\.(mp4|mov|m4v)$/i) || [, "mp4"])[1].toLowerCase();
  const base = slug(card?.studio_id) || String(card?.id || "card").slice(0, 8);
  return `${base}/${slug(label) || "cut"}.${ext}`;
}
