import { sizeHours } from "./workload.js";

export const KINDS = [
  { key: "content", label: "Content" },
  { key: "os", label: "OS improvements" },
  { key: "other", label: "Everything else" },
];
export const KIND_KEYS = KINDS.map((k) => k.key);
export const kindLabel = (k) => (KINDS.find((x) => x.key === k) || KINDS[2]).label;

const OS_WORDS = /\b(TenPlus OS|the OS|OS|Gantt|Dashboard|Content Studio|content module|Scoreboard|PWA|phone app|Supabase|Netlify|Claude Code)\b/;
const OS_WORDS_I = /\b(tenplus os|gantt|content studio|content module|scoreboard|pwa|phone app|supabase|netlify|claude code)\b/i;
const CONTENT_WORDS = /\b(reels?|videos?|tiktoks?|tik tok|instagram|ig|linkedin post|youtube|shorts|posts?|caption|captions|shoot|film|filming|b-?roll|carousel|cover photo|thumbnail|vlog|episode|voice-?over|content)\b/i;

export function guessKind(name) {
  const s = String(name || "");
  if (OS_WORDS.test(s) || OS_WORDS_I.test(s)) return "os";
  if (CONTENT_WORDS.test(s)) return "content";
  return "other";
}

export const kindOf = (t) => (KIND_KEYS.includes(t?.kind) ? t.kind : guessKind(t?.name));

export const CONTENT_POST_HOURS = 3;
export const HOURS_SETTING = "done_hours";
export function postHours(override) {
  const n = Number(override?.content_post);
  return Number.isFinite(n) && n > 0 ? n : CONTENT_POST_HOURS;
}

export function projectHours(t, { subsInWindow = 0, ticked = 0, total = 0, finishedInWindow = false } = {}) {
  const h = sizeHours(t);
  if (!total) return finishedInWindow ? h : 0;
  let out = h * (subsInWindow / total);
  if (finishedInWindow) out += h * Math.max(0, total - ticked) / total;
  return out;
}

const round = (h) => Math.round(h * 2) / 2;

export function timeSplit(rows = [], posts = 0, perPost = CONTENT_POST_HOURS) {
  const by = new Map(KINDS.map((k) => [k.key, { kind: k.key, label: k.label, hours: 0, projects: 0, tasks: 0, posts: 0 }]));
  for (const r of rows) {
    const b = by.get(KIND_KEYS.includes(r.kind) ? r.kind : "other");
    b.hours += r.hours || 0; b.projects += r.projects || 0; b.tasks += r.tasks || 0;
  }
  const c = by.get("content");
  c.posts = posts; c.hours += posts * perPost;
  const list = [...by.values()].map((b) => ({ ...b, hours: round(b.hours) }));
  const total = list.reduce((s, b) => s + b.hours, 0);
  return { kinds: list.map((b) => ({ ...b, share: total ? Math.round((b.hours / total) * 100) : 0 })), total };
}
