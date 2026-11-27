#!/usr/bin/env node
process.env.TZ = "America/Los_Angeles";
import { readFileSync } from "node:fs";
const P = await import("../src/lib/calendarPush.js");

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`✗ ${name}\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); }
  else console.log(`✓ ${name}`);
};

const now = new Date(2026, 10, 24, 13, 0).getTime();
const at = (min) => now + min * 60000;
const ev = (id, startMin, extra = {}) => ({ id, calendarId: "hendra@mytenplus.com", title: id, start: at(startMin), end: at(startMin + 30), allDay: false, ...extra });

const events = [
  ev("on now", -5), ev("in 10", 10), ev("in 30", 30), ev("in 31", 31),
  ev("declined", 15, { myAnswer: "declined" }), ev("cancelled", 15, { status: "cancelled" }),
  ev("os", 15, { os: true }), { id: "allday", title: "allday", allDay: true, date: "2026-11-24", last: "2026-11-24" },
  ev("in 10", 10, { calendarId: "hendra.personal@example.com" }),
];
eq("due: starting within 30 min, once each — not on now, later, declined, cancelled, the OS's Events or all-day", P.dueReminders(events, { now }).map((e) => [e.title, e.calendarId]), [["in 10", "hendra@mytenplus.com"], ["in 30", "hendra@mytenplus.com"]]);
eq("due: never one already sent", P.dueReminders(events, { now, sent: new Set([P.reminderKey(ev("in 10", 10))]) }).map((e) => e.title), ["in 30"]);
eq("due: a meeting moved to a new time is reminded again", P.reminderKey(ev("Call", 10)) === P.reminderKey(ev("Call", 20)), false);

const pay = P.reminderPayload(ev("Pallet call", 25, { meet: "https://meet.google.com/x" }), { now, timeZone: "America/Los_Angeles", badge: 2 });
eq("payload: title, minutes to go, its time, Meet, the badge count, opens Calendar", [pay.title, pay.body, pay.badge, pay.url], ["Pallet call", "In 25 min · 1:25 PM · Google Meet", 2, "/scan?tab=calendar"]);
eq("payload: a place when there's no Meet", P.reminderPayload(ev("Coffee", 20, { location: "Good Spring" }), { now, timeZone: "America/New_York" }).body, "In 20 min · 4:20 PM · Good Spring");

const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
eq("subscription: an iPhone's (web.push.apple.com) is kept", !!P.validSubscription({ endpoint: "https://web.push.apple.com/QGx", keys }), true);
eq("subscription: Chrome's and Firefox's too", [!!P.validSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }), !!P.validSubscription({ endpoint: "https://updates.push.services.mozilla.com/wpush/v2/x", keys })], [true, true]);
eq("subscription: any other host, http, or bad keys is refused", [
  P.validSubscription({ endpoint: "https://evil.example/push", keys }), P.validSubscription({ endpoint: "http://web.push.apple.com/x", keys }),
  P.validSubscription({ endpoint: "https://web.push.apple.com.evil.example/x", keys }), P.validSubscription({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: "<script>", auth: "a" } }),
  P.validSubscription(null)], [null, null, null, null, null]);
eq("gone: 404 and 410 mean the phone turned reminders off", [P.goneStatus(404), P.goneStatus(410), P.goneStatus(500)], [true, true, false]);
eq("key bytes: base64url → 65-byte public key", P.keyBytes(keys.p256dh).length, 65);

const fn = readFileSync(new URL("../netlify/functions/push.js", import.meta.url), "utf8");
eq("push.js: signed-in person or Netlify's tick, nothing else (no service key)", [/requireAuth\(event\)/.test(fn), /isScheduledTick\(event\)/.test(fn), /allowServiceKey/.test(fn)], [true, true, false]);
eq("push.js: a person reaches only their own account's phones", /accountFor\(sb, user\)/.test(fn) && !/body\.account/.test(fn), true);
eq("push.js: reads only their own calendars (ownCalendars), never sends email", [/ownCalendars/.test(fn), /messages\.send|drafts\.send|sendMail/.test(fn)], [true, false]);
const toml = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
eq("netlify.toml: push-tick every 5 minutes; sw.js never cached", [/\[functions\."push-tick"\]\s*\n\s*schedule = "\*\/5 \* \* \* \*"/.test(toml), /for = "\/sw\.js"[\s\S]{0,80}max-age=0/.test(toml)], [true, true]);
const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
eq("sw.js: shows the notification and sets the badge; no fetch handler (never serves from a cache)", [/showNotification/.test(sw), /setAppBadge/.test(sw), /addEventListener\("fetch"/.test(sw)], [true, true, false]);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\ncalendar-push: all passed");
