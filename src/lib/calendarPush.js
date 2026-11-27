import { inAllDayLane } from "./calendar.js";

export const REMIND_MIN = 30;

export const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function validSubscription(sub) {
  const endpoint = String(sub?.endpoint || "");
  let u;
  try { u = new URL(endpoint); } catch { return null; }
  if (u.protocol !== "https:" || !PUSH_HOSTS.some((re) => re.test(u.hostname))) return null;
  const p256dh = String(sub?.keys?.p256dh || ""), auth = String(sub?.keys?.auth || "");
  const b64 = /^[A-Za-z0-9_-]+=*$/;
  if (endpoint.length > 1000 || !b64.test(p256dh) || !b64.test(auth) || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

export const reminderKey = (ev) => `${String(ev.title || "").trim().toLowerCase()}|${ev.start}`;

export function dueReminders(events = [], { now = Date.now(), minutes = REMIND_MIN, sent = new Set() } = {}) {
  const until = now + minutes * 60000;
  const seen = new Set();
  return events
    .filter((e) => e && !e.os && !inAllDayLane(e) && e.myAnswer !== "declined" && e.status !== "cancelled"
      && Number.isFinite(e.start) && e.start > now && e.start <= until)
    .sort((a, b) => a.start - b.start)
    .filter((e) => { const k = reminderKey(e); if (seen.has(k) || sent.has(k)) return false; seen.add(k); return true; });
}

const clock = (ms, timeZone) => {
  try { return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: timeZone || undefined }).format(ms); }
  catch { return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(ms); }
};

export function reminderPayload(ev, { now = Date.now(), timeZone = null, badge = 1 } = {}) {
  const mins = Math.max(1, Math.round((ev.start - now) / 60000));
  const where = ev.meet ? " · Google Meet" : ev.location ? ` · ${String(ev.location).slice(0, 60)}` : "";
  return {
    title: String(ev.title || "Meeting").slice(0, 120),
    body: `In ${mins} min · ${clock(ev.start, timeZone)}${where}`,
    tag: reminderKey(ev).slice(0, 120),
    url: "/scan?tab=calendar",
    badge: Math.max(1, badge | 0),
  };
}

export const goneStatus = (code) => code === 404 || code === 410;

export function keyBytes(b64url) {
  const s = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = typeof atob === "function" ? atob(pad) : Buffer.from(pad, "base64").toString("binary");
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
