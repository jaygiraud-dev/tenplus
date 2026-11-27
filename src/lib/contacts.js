
const low = (e) => String(e || "").trim().toLowerCase();
const okEmail = (e) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(e);
const NOREPLY = /(^|[._+-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounce|postmaster)([._+-]|@)/i;

export function remember(book, people, now = Date.now(), cap = 600) {
  const out = { ...(book || {}) };
  for (const p of people || []) {
    const e = low(p?.email);
    if (!okEmail(e) || NOREPLY.test(e)) continue;
    const was = out[e] || { n: 0 };
    out[e] = { name: p.name || was.name || "", n: (was.n || 0) + 1, at: now };
  }
  const keys = Object.keys(out);
  if (keys.length <= cap) return out;
  return Object.fromEntries(keys.sort((a, b) => score(out[b], now) - score(out[a], now)).slice(0, cap).map((k) => [k, out[k]]));
}

export function score(c, now = Date.now()) {
  const days = Math.max(0, (now - (Number(c?.at) || 0)) / 86400000);
  return (Number(c?.n) || 0) * (days < 30 ? 3 : days < 120 ? 2 : 1) + (days < 7 ? 2 : 0);
}

export const REFRESH_DAYS = 7;
export function sentSince(lastMs, now = Date.now(), { every = REFRESH_DAYS, cap = 180 } = {}) {
  const last = Number(lastMs) || 0;
  if (last && now - last < every * 86400000) return null;
  return Math.floor(Math.max(last, now - cap * 86400000) / 1000);
}

export function buildBook({ book = {}, threads = [], vendors = [], mine = [], now = Date.now() }) {
  const me = new Set((mine || []).map(low));
  const all = new Map();
  const add = (email, name, s, at = 0) => {
    const e = low(email);
    if (!okEmail(e) || me.has(e) || NOREPLY.test(e)) return;
    const cur = all.get(e) || { email: e, name: "", score: 0, at: 0 };
    all.set(e, { email: e, name: cur.name || name || "", score: cur.score + s, at: Math.max(cur.at, at) });
  };
  for (const [e, c] of Object.entries(book || {})) add(e, c.name, score(c, now) + 5, c.at);
  for (const t of threads || []) add(t.counterpart_email, t.counterpart_name, 1, new Date(t.last_message_at || 0).getTime());
  for (const v of vendors || []) add(v.email, v.name, 0.5);
  return [...all.values()].sort((a, b) => b.score - a.score || b.at - a.at);
}

export const lastPart = (text) => String(text || "").split(/[,;]/).pop().trim();

export function suggest(list, typed, { exclude = [], n = 6 } = {}) {
  const q = low(typed);
  if (!q) return [];
  const skip = new Set((exclude || []).map(low));
  const hit = (c) => c.email.startsWith(q) || c.email.split("@")[1]?.startsWith(q)
    || low(c.name).split(/[\s.'-]+/).some((w) => w && w.startsWith(q)) || low(c.name).startsWith(q);
  return (list || []).filter((c) => !skip.has(c.email) && hit(c)).slice(0, n);
}

export function pick(text, c) {
  const parts = String(text || "").split(/[,;]/);
  parts.pop();
  const done = parts.map((p) => p.trim()).filter(Boolean);
  const who = c.name && !/[",<>]/.test(c.name) ? `${c.name} <${c.email}>` : c.email;
  return [...done, who].join(", ") + ", ";
}
