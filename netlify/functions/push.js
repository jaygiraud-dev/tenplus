
const { createClient } = require("@supabase/supabase-js");
const webpush = require("web-push");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const corsHeaders = require("./_lib/cors");
const { gmailFor, accountFor, MAIL_ACCOUNTS: ACCOUNTS } = require("./_lib/gmail-account");
const MB = require("./_lib/mailbox");
const CAL = require("./_lib/calendar");
const K = require("../../src/lib/calendar.js");
const P = require("../../src/lib/calendarPush.js");

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  if (tick) {
    try { return resp(200, await remindAll(sb), cors); }
    catch (err) { console.error("push tick:", err?.message || err); return resp(200, { error: "not run" }, cors); }
  }

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const account = await accountFor(sb, user);
  if (!account) return resp(403, { error: "Reminders are for Hendra's and Dylan's own calendars" }, cors);

  try {
    switch (body.action) {
      case "key": return resp(200, { publicKey: (await vapid(sb)).publicKey }, cors);
      case "subscribe": {
        const sub = P.validSubscription(body.subscription);
        if (!sub) return resp(400, { error: "That isn't a push subscription from a phone or browser" }, cors);
        const { error } = await sb.from("push_subscriptions").upsert({
          ...sub, account, user_agent: String(event.headers?.["user-agent"] || "").slice(0, 300), last_error: null,
        }, { onConflict: "endpoint" });
        if (error) throw error;
        return resp(200, { ok: true }, cors);
      }
      case "unsubscribe": {
        const endpoint = String(body.endpoint || "");
        if (endpoint) await sb.from("push_subscriptions").delete().eq("account", account).eq("endpoint", endpoint);
        return resp(200, { ok: true }, cors);
      }
      case "status": {
        const { data } = await sb.from("push_subscriptions").select("endpoint").eq("account", account);
        const rows = data || [];
        return resp(200, { on: !!body.endpoint && rows.some((r) => r.endpoint === body.endpoint), phones: rows.length }, cors);
      }
      case "test": {
        let q = sb.from("push_subscriptions").select("*").eq("account", account);
        if (body.endpoint) q = q.eq("endpoint", String(body.endpoint));
        const { data } = await q;
        if (!data?.length) return resp(409, { error: "Reminders aren't on for this phone yet" }, cors);
        const sent = await sendAll(sb, data, {
          title: "Meeting reminders are on",
          body: `You'll get one ${P.REMIND_MIN} minutes before each of your meetings.`,
          tag: "tenplus-test", url: "/scan?tab=calendar",
        });
        return resp(200, sent, cors);
      }
      default: return resp(400, { error: "Unknown action" }, cors);
    }
  } catch (err) {
    console.error("push:", err?.message || err);
    return resp(500, { error: "Reminders aren't working right now — try again in a minute" }, cors);
  }
};

async function vapid(sb) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY };
  const read = async () => (await sb.from("push_vapid").select("public_key, private_key").eq("id", 1).maybeSingle()).data;
  let row = await read();
  if (!row) {
    const k = webpush.generateVAPIDKeys();
    await sb.from("push_vapid").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
    row = await read();
  }
  if (!row) throw new Error("push_vapid not readable — run migration 20261124120000");
  return { publicKey: row.public_key, privateKey: row.private_key };
}

async function sendAll(sb, subs, payload) {
  const keys = await vapid(sb);
  const vapidDetails = { subject: process.env.VAPID_SUBJECT || process.env.URL || "https://tenplus-gtm.netlify.app", publicKey: keys.publicKey, privateKey: keys.privateKey };
  let sent = 0, gone = 0, failed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { vapidDetails, TTL: 1800, urgency: "high" });
      sent++;
      await sb.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), last_error: null }).eq("endpoint", s.endpoint);
    } catch (err) {
      if (P.goneStatus(err?.statusCode)) { gone++; await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint); }
      else { failed++; await sb.from("push_subscriptions").update({ last_error: `${err?.statusCode || ""} ${String(err?.body || err?.message || err).slice(0, 200)}`.trim() }).eq("endpoint", s.endpoint); }
    }
  }));
  return { sent, gone, failed };
}

async function remindAll(sb, now = Date.now()) {
  const { data: subs, error } = await sb.from("push_subscriptions").select("*");
  if (error) throw error;
  await sb.from("push_sent").delete().lt("sent_at", new Date(now - 3 * 86400000).toISOString());
  const out = {};
  for (const account of ACCOUNTS) {
    const mine = (subs || []).filter((s) => s.account === account);
    if (!mine.length) continue;
    try { out[account] = await remindOne(sb, account, mine, now); }
    catch (err) { out[account] = { error: "not checked" }; console.error(`push ${account}:`, err?.message || err); }
  }
  return out;
}

async function remindOne(sb, account, subs, now) {
  const g = await gmailFor(sb, account);
  const cal = CAL.calendarApi(g.auth);
  const list = await CAL.calendars(sb, cal, account, g.from);
  const own = K.ownCalendars(list.calendars, list.groups);
  const me = await MB.sendAs(g.gmail).catch(() => ({ aliases: [] }));
  const addresses = [...(me.aliases || []), g.from].filter(Boolean);
  const { events } = await CAL.events(cal, { calendars: own, timeMin: new Date(now).toISOString(), timeMax: new Date(now + (P.REMIND_MIN + 1) * 60000).toISOString(), mine: addresses });
  const { data: sentRows } = await sb.from("push_sent").select("key").eq("account", account);
  const due = P.dueReminders(events, { now, sent: new Set((sentRows || []).map((r) => r.key)) });
  if (!due.length) return { due: 0 };
  const { data: claimed } = await sb.from("push_sent")
    .upsert(due.map((ev) => ({ account, key: P.reminderKey(ev) })), { onConflict: "account,key", ignoreDuplicates: true })
    .select("key");
  const mineNow = new Set((claimed || []).map((r) => r.key));
  const timeZone = list.calendars.find((c) => c.primary)?.timeZone || null;
  const badge = K.soonCount(events, { now, minutes: P.REMIND_MIN });
  let sent = 0;
  for (const ev of due.filter((e) => mineNow.has(P.reminderKey(e)))) {
    const r = await sendAll(sb, subs, P.reminderPayload(ev, { now, timeZone, badge }));
    sent += r.sent;
  }
  return { due: due.length, sent };
}

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: typeof body === "string" ? body : JSON.stringify(body) };
}
