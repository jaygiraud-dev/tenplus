
import { splitDue } from "./subtaskDue.js";

export const DAY_MS = 86400000;
export const dayOf = (ts) => { const x = new Date(ts); return Math.round(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / DAY_MS); };
export const dateOfDay = (n) => new Date(n * DAY_MS);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const fmtDay = (n) => { const d = dateOfDay(n); return MON[d.getUTCMonth()] + " " + d.getUTCDate(); };
export const monthShort = (i) => MON[i];

export function checks(notes) {
  let done = 0, total = 0, next = "";
  for (const raw of String(notes || "").split("\n")) {
    const l = raw.trim();
    if (/^[☑✓✅]\s/.test(l)) { total++; done++; }
    else if (/^□\s/.test(l)) { total++; if (!next) next = splitDue(l.replace(/^□\s*/, "")).text; }
  }
  return { done, total, next };
}

export function taskView(t, today) {
  const a = dayOf(t.start ?? t.end);
  const b = Math.max(a, dayOf((t.end ?? t.start) - (t.event ? DAY_MS : 0)));
  const s = t.s || "todo";
  const done = s === "done";
  const late = !done && b < today ? today - b : 0;
  const st = done ? "done" : s === "blocked" ? "block" : s === "waiting" ? "wait" : late ? "late" : s === "in_progress" ? "prog" : "todo";
  const c = checks(t.n);
  return { id: t.id, name: t.name || "Untitled", ws: t.ws, o: t.o || "", a, b, late, st, done, sub: c.done, subs: c.total, next: c.next, ms: !!t.ms, crit: !!t.crit, event: !!t.event };
}

export const badgeText = (v) => v.st === "block" ? "Blocked" : v.st === "late" ? v.late + "d late"
  : v.st === "wait" ? "Waiting" + (v.late ? " · " + v.late + "d over" : "") : v.st === "prog" ? "In progress" : "";
export function dueText(v, today) {
  if (v.b < today) return v.late + "d late";
  if (v.b === today) return "Due today";
  if (v.b - today < 7) return "Due " + DOW[dateOfDay(v.b).getUTCDay()];
  return "Due " + fmtDay(v.b);
}
export const RANK = { block: 0, late: 1, wait: 2, prog: 3, todo: 4, done: 5 };

export function packRows(items, gap = 10, maxRows = Infinity) {
  const ends = [], rows = [];
  for (const it of items) {
    let r = ends.findIndex((end) => end <= it.x - gap);
    if (r < 0) {
      if (ends.length < maxRows) { r = ends.length; ends.push(0); }
      else r = ends.indexOf(Math.min(...ends));
    }
    ends[r] = Math.max(ends[r], it.x + it.ext);
    rows.push(r);
  }
  return { rows, count: ends.length };
}

const NOT_RUN1 = /\b(inspire|upbeat|kratom)\b/i;
const SHIP = /\b(3pl|metro\s?logistics|shipping|packing tape|fulfil+ment|tax setup)\b/i;
const COMMIT = /\b(commit to production|dexter|lab tests?|coa|kava|kalani|supplement|panels?|labels?|formula|reg review)\b/i;
const MATERIALS = /\b(order|orders|po|pos|quote|freight|pails?|monk fruit|sugar|citric|concentrates?|materials|cans|juice|flavou?rs?)\b/i;
export function stationOf(v) {
  if (v.done || v.event || NOT_RUN1.test(v.name)) return null;
  if (SHIP.test(v.name)) return "ship";
  if (v.ws !== "product") return null;
  if (COMMIT.test(v.name)) return "commit";
  if (MATERIALS.test(v.name)) return "mat";
  return null;
}

export const STATIONS = [
  { k: "here", n: "You are here" },
  { k: "mat", n: "Materials ordered" },
  { k: "commit", n: "Committed to Good Spring" },
  { k: "ship", n: "Ready to ship" },
  { k: "land", n: "Materials land", note: "Every PO delivers by production − 7 days." },
  { k: "prod", n: "Production", note: "Good Spring Bev Co, Lakeside FL." },
];

export function run1Line(views, { today, prod }) {
  const land = prod - 7;
  const S = STATIONS.map((s) => ({ ...s, f: [] }));
  const at = Object.fromEntries(S.map((s) => [s.k, s]));
  for (const v of views) {
    const k = stationOf(v);
    if (!k || (v.b > prod && !v.crit)) continue;
    at[k].f.push(v);
  }
  let prev = today;
  for (const s of S) {
    s.f.sort((p, q) => RANK[p.st] - RANK[q.st] || p.b - q.b);
    s.d = s.k === "here" ? today : s.k === "land" ? land : s.k === "prod" ? prod
      : s.f.length ? Math.max(...s.f.map((t) => t.b)) : prev;
    s.late = s.f.filter((t) => t.st === "late" || t.st === "block").length;
    s.wait = s.f.filter((t) => t.st === "wait").length;
    prev = s.d;
  }
  const line = S.flatMap((s) => s.f);
  return {
    stations: S, line, ids: new Set(line.map((t) => t.id)),
    lateN: line.filter((t) => t.st === "late" || t.st === "block").length,
    waitN: line.filter((t) => t.st === "wait").length,
  };
}

export function dayToX(day, stationDays, centres) {
  if (day <= stationDays[0]) return centres[0];
  for (let i = 1; i < stationDays.length; i++) {
    if (day <= stationDays[i]) return centres[i - 1] + (centres[i] - centres[i - 1]) * (day - stationDays[i - 1]) / Math.max(1, stationDays[i] - stationDays[i - 1]);
  }
  return centres[centres.length - 1];
}
export function spread(xs, min = 18) {
  const out = [];
  for (const x of xs) out.push(out.length && x < out[out.length - 1] + min ? out[out.length - 1] + min : x);
  return out;
}
