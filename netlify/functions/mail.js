
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const corsHeaders = require("./_lib/cors");
const { gmailFor, accountFor, MAIL_ACCOUNTS: ACCOUNTS } = require("./_lib/gmail-account");
const MB = require("./_lib/mailbox");
const { sendMail } = require("./_lib/mailbox-send");
const { syncAccount, touch, closeFinished } = require("./_lib/mail-crm");
const { loadRun1Pulse } = require("./_lib/pulse-data");
const { setStep } = require("./_lib/status-set");
const { reconcileTasks, closeTask, withInvoices } = require("./_lib/mail-tasks");
const MF = require("./_lib/mail-files");
const CAL = require("./_lib/calendar");
const MC = require("./_lib/mail-contacts");
const K = require("../../src/lib/calendar.js");
const F = require("../../src/lib/mailFiles.js");
const T = require("../../src/lib/mailTasks.js");
const { htmlToText } = require("./_lib/vendor-mail");
const L = require("../../src/lib/mailbox.js");

const MOVABLE = new Set(["INBOX", "UNREAD", "STARRED", "IMPORTANT"]);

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
    const out = {};
    for (const account of ACCOUNTS) {
      try {
        const g = await gmailFor(sb, account);
        const me = await MB.sendAs(g.gmail);
        out[account] = await syncAccount({ sb, gmail: g.gmail, account, me: me.aliases.length ? me.aliases : [g.from].filter(Boolean), max: 8, budgetMs: 11000 });
        out[account].forms = await kickForms(sb, account);
        if (await CAL.osSyncOn(sb, account)) out[account].calendar = await CAL.syncOsEvents(sb, CAL.calendarApi(g.auth)).catch((err) => ({ error: String(err?.message || err).slice(0, 120) }));
      } catch (err) { out[account] = { error: "not synced" }; console.error(`mail tick ${account}:`, err?.message || err); }
    }
    return resp(200, out, cors);
  }

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const account = await accountFor(sb, user);
  if (!account) return resp(403, { error: "Your Google account isn't connected to TenPlus — connect it from the profile menu (top right)." }, cors);

  let g;
  try { g = await gmailFor(sb, account); } catch (err) { return resp(409, { error: err.message }, cors); }
  const gmail = g.gmail;
  const tabs = ["boot", "list"].includes(body.action) ? L.tabsOn(await setting(sb, `mail_tabs_${account}`)) : true;

  try {
    switch (body.action) {
      case "boot": {
        const [me, labels, counts, synced, scopes] = await Promise.all([
          MB.sendAs(gmail), MB.labelList(gmail), MB.counts(gmail, { tabs }),
          setting(sb, `mail_crm_synced_at_${account}`), setting(sb, `gmail_scopes_${account}`),
        ]);
        return resp(200, { account, me: { ...me, email: me.email || g.from }, labels, counts, synced_at: synced,
          can: { calendar: /calendar/.test(scopes || ""), drive: /auth\/drive(\s|$)/.test(scopes || "") } }, cors);
      }

      case "list": {
        const out = await MB.listThreads(gmail, { folder: body.folder || "INBOX", q: body.q || "", pageToken: body.pageToken, account, tabs });
        const ids = (out.rows || []).map((r) => r.threadId || r.id).filter(Boolean);
        if (ids.length) {
          const { data: tr } = await sb.from("mail_threads").select("thread_id,tasks,last_message_at,vendor_id,counterpart_email").eq("account", account).in("thread_id", ids);
          const by = Object.fromEntries((await withInvoices(sb, tr || [])).map((r) => [r.thread_id, T.openTasks(r).map((t) => ({ ...t, thread_id: r.thread_id }))]));
          out.rows = out.rows.map((r) => ({ ...r, tasks: by[r.threadId || r.id] || [] }));
        }
        return resp(200, out, cors);
      }

      case "thread": {
        if (!body.id) return resp(400, { error: "id required" }, cors);
        const t = await MB.getThread(gmail, body.id);
        if (t.unread && !body.peek) await gmail.users.threads.modify({ userId: "me", id: body.id, requestBody: { removeLabelIds: ["UNREAD"] } });
        const { data: row } = await sb.from("mail_threads").select("*").eq("account", account).eq("thread_id", body.id).maybeSingle();
        return resp(200, { ...t, board: row ? (await withInvoices(sb, [row]))[0] : null }, cors);
      }

      case "attachment": {
        if (!body.messageId || !body.attachmentId) return resp(400, { error: "messageId and attachmentId required" }, cors);
        return resp(200, { data_b64: await MB.attachmentData(gmail, body.messageId, body.attachmentId) }, cors);
      }

      case "draft_get":
        if (!body.draftId) return resp(400, { error: "draftId required" }, cors);
        return resp(200, await MB.getDraft(gmail, body.draftId), cors);

      case "draft_save": {
        const msg = messageFrom(body);
        const out = await MF.writeDraft({ gmail, drive: driveFor(g), from: await fromLine(gmail, g.from), msg, refs: body.attachments, draftId: body.draftId || null });
        return resp(200, out, cors);
      }

      case "draft_discard":
        if (!body.draftId) return resp(400, { error: "draftId required" }, cors);
        await gmail.users.drafts.delete({ userId: "me", id: body.draftId });
        return resp(200, { ok: true }, cors);

      case "send": {
        const msg = messageFrom(body);
        const recipients = [msg.to, msg.cc, msg.bcc].flatMap((h) => L.parseAddresses(h));
        if (!recipients.length) return resp(400, { error: "Add at least one recipient." }, cors);
        const refs = F.fileRefs(body.attachments);
        if (body.forwardOf?.messageId) {
          const m = await MF.messageParts(gmail, body.forwardOf.messageId);
          const keep = new Set(body.forwardOf.attachmentIds || []);
          for (const a of m.attachments) if (!keep.size || keep.has(a.attachmentId) || keep.has(a.partId)) refs.push(F.fileRef({ kind: "gmail", messageId: m.id, ...a }));
        }
        msg.attachments = await MF.resolveFiles({ gmail, drive: driveFor(g) }, refs);
        const sent = await sendMail({ gmail, from: await fromLine(gmail, g.from), msg, draftId: body.draftId || null });
        await touch(sb, account, [sent.threadId]);
        await MC.rememberPeople(sb, account, recipients);
        await sb.from("mail_threads").update({ whose_turn: "them", last_from_us: true, last_message_at: new Date().toISOString() }).eq("account", account).eq("thread_id", sent.threadId);
        return resp(200, { ok: true, ...sent }, cors);
      }

      case "modify": {
        const ids = [].concat(body.threadIds || []).filter(Boolean);
        const ok = (l) => MOVABLE.has(l) || /^Label_/.test(l);
        const add = [].concat(body.add || []).filter(ok), remove = [].concat(body.remove || []).filter(ok);
        if (!ids.length || (!add.length && !remove.length)) return resp(400, { error: "threadIds and add/remove required" }, cors);
        await Promise.all(ids.map((id) => gmail.users.threads.modify({ userId: "me", id, requestBody: { addLabelIds: add, removeLabelIds: remove } })));
        return resp(200, { ok: true }, cors);
      }

      case "trash":
      case "untrash": {
        const ids = [].concat(body.threadIds || []).filter(Boolean);
        if (!ids.length) return resp(400, { error: "threadIds required" }, cors);
        await Promise.all(ids.map((id) => gmail.users.threads[body.action]({ userId: "me", id })));
        if (body.action === "trash") await sb.from("mail_threads").update({ status: "done" }).eq("account", account).in("thread_id", ids);
        else await touch(sb, account, ids);
        return resp(200, { ok: true }, cors);
      }

      case "label_create": {
        const name = String(body.name || "").trim().slice(0, 80);
        if (!name) return resp(400, { error: "name required" }, cors);
        const { data } = await gmail.users.labels.create({ userId: "me", requestBody: { name, labelListVisibility: "labelShow", messageListVisibility: "show" } });
        return resp(200, { id: data.id, name: data.name }, cors);
      }

      case "rsvp": {
        const response = { accept: "accepted", accepted: "accepted", maybe: "tentative", tentative: "tentative", decline: "declined", declined: "declined" }[body.response];
        if (!body.uid || !response) return resp(400, { error: "uid and response (accept | maybe | decline) required" }, cors);
        const calendar = google.calendar({ version: "v3", auth: g.auth });
        let ev;
        try {
          const { data } = await calendar.events.list({ calendarId: "primary", iCalUID: body.uid, maxResults: 1 });
          ev = data.items?.[0];
        } catch (err) {
          if (err?.code === 403 || err?.response?.status === 403) return resp(409, { error: "Calendar isn't connected yet — reconnect Google from the profile menu (it now asks for Calendar)." }, cors);
          throw err;
        }
        if (!ev) return resp(404, { error: "This invite isn't on your Google Calendar yet — open it in Calendar to answer." }, cors);
        const mine = new Set((await MB.sendAs(gmail)).aliases.concat(String(g.from || "").toLowerCase()));
        const attendees = (ev.attendees || []).map((a) => (a.self || mine.has(String(a.email).toLowerCase()) ? { ...a, responseStatus: response } : a));
        if (!attendees.some((a) => a.responseStatus === response && (a.self || mine.has(String(a.email).toLowerCase())))) return resp(409, { error: "You aren't on this invite's guest list." }, cors);
        await calendar.events.patch({ calendarId: "primary", eventId: ev.id, sendUpdates: "all", requestBody: { attendees } });
        return resp(200, { ok: true, response, link: ev.htmlLink }, cors);
      }

      case "cal_boot": {
        const cal = CAL.calendarApi(g.auth);
        const me = await MB.sendAs(gmail);
        const email = me.email || g.from;
        const on = await CAL.osSyncOn(sb, account);
        const [list, synced] = await Promise.all([
          CAL.calendars(sb, cal, account, email),
          on ? CAL.syncOsEvents(sb, cal).catch((err) => ({ error: String(err?.message || err).slice(0, 160) })) : null,
        ]);
        return resp(200, { ...list, email, mine: myAddresses(me, g), timeZone: list.calendars.find((c) => c.primary)?.timeZone || null, osEvents: on, osSync: synced }, cors);
      }

      case "cal_events": {
        const ids = [].concat(body.calendars || []).filter((x) => typeof x === "string").slice(0, 20);
        if (!body.timeMin || !body.timeMax) return resp(400, { error: "timeMin and timeMax required" }, cors);
        const cal = CAL.calendarApi(g.auth);
        const day = (iso) => new Date(iso).toISOString().slice(0, 10);
        const [got, os] = await Promise.all([
          CAL.events(cal, { calendars: ids.map((id) => ({ ...(body.meta?.[id] || {}), id })), timeMin: body.timeMin, timeMax: body.timeMax, mine: myAddresses(await MB.sendAs(gmail), g) }),
          CAL.osEvents(sb, { from: day(body.timeMin), to: day(body.timeMax) }),
        ]);
        return resp(200, { events: got.events.filter((e) => !e.osEventId), os, errors: got.errors }, cors);
      }

      case "contacts": {
        const mine = myAddresses(await MB.sendAs(gmail), g);
        return resp(200, { contacts: await MC.contacts(sb, { account, gmail, cal: CAL.calendarApi(g.auth), mine }) }, cors);
      }

      case "cal_create":
      case "cal_update": {
        if (!body.form) return resp(400, { error: "form required" }, cors);
        if (body.action === "cal_update" && !body.eventId) return resp(400, { error: "eventId required" }, cors);
        const cal = CAL.calendarApi(g.auth);
        const mine = myAddresses(await MB.sendAs(gmail), g);
        if (body.action === "cal_create") body.form.guests = [].concat(body.form.guests || []).filter((x) => !mine.includes(String(x?.email || "").toLowerCase()));
        const inEmail = body.action === "cal_create" && !!body.inEmail;
        if (inEmail) body.sendInvites = false;
        try {
          const data = body.action === "cal_create" ? await CAL.create(cal, body) : await CAL.update(cal, body);
          await MC.rememberPeople(sb, account, [].concat(body.form.guests || []).filter((x) => x && x.email && !mine.includes(String(x.email).toLowerCase())));
          const event = K.normEvent(data, { id: body.calendarId || "primary", primary: true, writable: true }, mine);
          if (!inEmail) return resp(200, { event }, cors);
          const me = await MB.sendAs(gmail);
          const ics = K.inviteIcs(data, { organizerName: me.name || "" });
          return resp(200, { event, invite: { filename: K.INVITE_FILE, mime: "application/ics", size: Buffer.byteLength(ics, "utf8"), content_base64: Buffer.from(ics, "utf8").toString("base64") } }, cors);
        } catch (err) { if (err.status) return resp(err.status, { error: err.message }, cors); throw err; }
      }

      case "cal_move": {
        if (!body.eventId || !body.to) return resp(400, { error: "eventId and to required" }, cors);
        try {
          const data = await CAL.move(CAL.calendarApi(g.auth), body);
          const event = K.normEvent(data, { id: body.calendarId || "primary", writable: true }, myAddresses(await MB.sendAs(gmail), g));
          return resp(200, { event }, cors);
        } catch (err) { if (err.status) return resp(err.status, { error: err.message }, cors); throw err; }
      }

      case "cal_add_meet": {
        if (!body.eventId) return resp(400, { error: "eventId required" }, cors);
        try {
          const data = await CAL.addMeet(CAL.calendarApi(g.auth), body);
          const event = K.normEvent(data, { id: body.calendarId || "primary", writable: true }, myAddresses(await MB.sendAs(gmail), g));
          if (!event.meet) return resp(502, { error: "Google didn't add a Meet link. Try again in a moment." }, cors);
          return resp(200, { event }, cors);
        } catch (err) { if (err.status) return resp(err.status, { error: err.message }, cors); throw err; }
      }

      case "cal_series": {
        if (!body.seriesId) return resp(400, { error: "seriesId required" }, cors);
        try { return resp(200, await CAL.seriesInfo(CAL.calendarApi(g.auth), body), cors); }
        catch (err) { const s = err?.code || err?.response?.status; if (s === 404 || s === 403) return resp(200, { repeat: "custom" }, cors); throw err; }
      }

      case "cal_delete": {
        if (!body.eventId) return resp(400, { error: "eventId required" }, cors);
        await CAL.remove(CAL.calendarApi(g.auth), body);
        return resp(200, { ok: true }, cors);
      }

      case "cal_rsvp": {
        const response = { accepted: "accepted", tentative: "tentative", declined: "declined" }[body.response];
        if (!body.eventId || !response) return resp(400, { error: "eventId and response (accepted | tentative | declined) required" }, cors);
        try {
          await CAL.rsvp(CAL.calendarApi(g.auth), { ...body, response, mine: myAddresses(await MB.sendAs(gmail), g) });
          return resp(200, { ok: true, response }, cors);
        } catch (err) { if (err.status) return resp(err.status, { error: err.message }, cors); throw err; }
      }

      case "cal_calendar_add":
      case "cal_calendar_remove": {
        const id = String(body.id || "").trim();
        if (!id || id.length > 200) return resp(400, { error: "A calendar address is required" }, cors);
        const now = await CAL.extras(sb, account);
        const next = body.action === "cal_calendar_add"
          ? [...now.filter((x) => x.toLowerCase() !== id.toLowerCase()), id].slice(-20)
          : now.filter((x) => x.toLowerCase() !== id.toLowerCase());
        await CAL.putSetting(sb, `cal_extra_${account}`, JSON.stringify(next));
        return resp(200, { ok: true, extras: next }, cors);
      }

      case "cal_group_set": {
        const name = String(body.name || "").trim();
        if (!name || name.length > 40) return resp(400, { error: "A group name (up to 40 characters) is required" }, cors);
        const patch = {};
        if (body.shown != null) patch.shown = !!body.shown;
        if (body.ids != null) {
          if (!Array.isArray(body.ids)) return resp(400, { error: "ids must be a list of calendar addresses" }, cors);
          patch.ids = body.ids.map((x) => String(x || "").trim()).filter((x) => x && x.length <= 200);
        }
        const next = K.setGroup(await CAL.groups(sb, account), name, patch, { remove: !!body.remove });
        await CAL.putSetting(sb, `cal_groups_${account}`, JSON.stringify(next));
        return resp(200, { ok: true, groups: next }, cors);
      }

      case "cal_os_events": {
        const on = !!body.on;
        await CAL.putSetting(sb, `cal_os_events_${account}`, on ? "on" : "off");
        const out = await CAL.syncOsEvents(sb, CAL.calendarApi(g.auth), { on });
        return resp(200, { ok: true, on, ...out }, cors);
      }

      case "save_to_drive": {
        if (!body.messageId) return resp(400, { error: "messageId required" }, cors);
        return resp(200, await MF.saveMessageFiles({ sb, gmail, drive: driveFor(g), messageId: body.messageId, partIds: body.partIds }), cors);
      }

      case "board": {
        const tasksErr = await reconcileTasks(sb, { account }).then(() => null, (err) => String(err?.message || err));
        await closeFinished(sb, account).catch((err) => console.error("mail close:", err?.message || err));
        const { data, error } = await sb.from("mail_threads").select("thread_id,subject,counterpart_name,counterpart_email,vendor_id,vendor_name,last_message_at,last_from_us,message_count,whose_turn,last_said,open_asks,promised,status,needs_summary,summarized_at,pipeline,tasks,error")
          .eq("account", account).eq("status", "open").not("last_message_at", "is", null).order("last_message_at", { ascending: false }).limit(300);
        if (error) throw new Error(error.message);
        return resp(200, { rows: L.sortBoard(await withInvoices(sb, data || [])), synced_at: await setting(sb, `mail_crm_synced_at_${account}`), tasks_error: tasksErr }, cors);
      }

      case "board_done": {
        if (!body.threadId) return resp(400, { error: "threadId required" }, cors);
        await sb.from("mail_threads").update({ status: "done", updated_at: new Date().toISOString() }).eq("account", account).eq("thread_id", body.threadId);
        return resp(200, { ok: true }, cors);
      }

      case "status": {
        await reconcileTasks(sb, { account }).catch((err) => console.error("mail tasks:", err?.message || err));
        const run1 = await loadRun1Pulse(sb, { account });
        return resp(200, { pipelines: [{ key: "run1", label: run1.scope === "inbox" ? "Run 1 suppliers in your mail" : "Run 1 suppliers", ...run1 }], synced_at: await setting(sb, `mail_crm_synced_at_${account}`) }, cors);
      }

      case "status_mark": {
        const vendorId = String(body.vendor_id || "");
        if (!vendorId) return resp(400, { error: "vendor_id required" }, cors);
        if (body.kind == null) await sb.from("supply_order_marks").delete().eq("vendor_id", vendorId);
        else if (["ordered", "not_needed"].includes(body.kind)) {
          const { error } = await sb.from("supply_order_marks").upsert({ vendor_id: vendorId, kind: body.kind, note: "Mail › Status", marked_by: user.email || account, marked_at: new Date().toISOString() }, { onConflict: "vendor_id" });
          if (error) throw new Error(error.message);
        } else return resp(400, { error: "kind must be ordered, not_needed or null" }, cors);
        return resp(200, { ok: true }, cors);
      }

      case "status_set": {
        try {
          const near = typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) && Math.abs(Date.parse(body.today + "T12:00:00Z") - Date.now()) < 2 * 86400000;
          const out = await setStep(sb, { vendorId: body.vendor_id, step: body.step, value: body.value, by: user.email || account, ...(near ? { today: body.today } : {}) });
          await reconcileTasks(sb, { account }).catch((err) => console.error("mail tasks:", err?.message || err));
          return resp(200, out, cors);
        } catch (err) { if (err.status) return resp(err.status, { error: err.message }, cors); throw err; }
      }

      case "link": {
        if (!body.threadId) return resp(400, { error: "threadId required" }, cors);
        const pipeline = body.pipeline === "run1" ? "run1" : null;
        await sb.from("mail_threads").update({ pipeline }).eq("account", account).eq("thread_id", body.threadId);
        return resp(200, { ok: true, pipeline }, cors);
      }

      case "flag_delete": {
        if (!body.id) return resp(400, { error: "id required" }, cors);
        await sb.from("vendor_flags").delete().eq("id", body.id);
        return resp(200, { ok: true }, cors);
      }

      case "task_done":
      case "task_dismiss": {
        if (!body.threadId || !body.taskId) return resp(400, { error: "threadId and taskId required" }, cors);
        try {
          const out = await closeTask(sb, { account, threadId: body.threadId, taskId: body.taskId, how: body.action === "task_done" ? "done" : "dismiss", by: user.email || account });
          return resp(200, out, cors);
        } catch (err) { if (err.status === 404) return resp(404, { error: err.message }, cors); throw err; }
      }

      case "ask_dismiss": {
        if (!body.threadId || typeof body.what !== "string") return resp(400, { error: "threadId and what required" }, cors);
        const { data: row, error } = await sb.from("mail_threads").select("open_asks").eq("account", account).eq("thread_id", body.threadId).maybeSingle();
        if (error) throw new Error(error.message);
        const asks = (row?.open_asks || []).filter((a) => !(a.what === body.what && (!body.by || a.by === body.by)));
        await sb.from("mail_threads").update({ open_asks: asks }).eq("account", account).eq("thread_id", body.threadId);
        return resp(200, { ok: true, left: asks.length }, cors);
      }

      case "sync": {
        const me = await MB.sendAs(gmail);
        const out = await syncAccount({ sb, gmail, account, me: me.aliases.length ? me.aliases : [g.from].filter(Boolean), max: 6, budgetMs: 6500 });
        return resp(200, out, cors);
      }

      default:
        return resp(400, { error: `Unknown action: ${body.action}` }, cors);
    }
  } catch (err) {
    if (err instanceof MF.FileError) return resp(err.status, { error: err.message }, cors);
    const msg = err?.errors?.[0]?.message || err?.message || String(err);
    const scope = /insufficient|scope/i.test(msg);
    console.error(`mail ${body.action}:`, msg);
    if (/quota exceeded|rate ?limit|too many requests/i.test(msg) || err?.code === 429) return resp(429, { error: "Gmail asked us to slow down for a minute — this refreshes on its own." }, cors);
    return resp(scope ? 409 : 500, { error: scope ? "Google needs one more permission — reconnect it from the profile menu." : msg }, cors);
  }
};

function messageFrom(b) {
  const list = (v) => (Array.isArray(v) ? L.formatAddresses(v) : String(v || ""));
  const html = String(b.html || "");
  return {
    to: list(b.to), cc: list(b.cc) || undefined, bcc: list(b.bcc) || undefined,
    subject: String(b.subject || ""),
    html: html || undefined,
    text: String(b.text || "") || htmlToText(html),
    threadId: b.threadId || undefined,
    inReplyTo: b.inReplyTo || undefined,
    references: b.references || undefined,
    attachments: [],
  };
}

const myAddresses = (me, g) => [...new Set([...(me.aliases || []), me.email, g.from].filter(Boolean).map((e) => String(e).toLowerCase()))];

const driveFor = (g) => google.drive({ version: "v3", auth: g.auth });

async function fromLine(gmail, fallback) {
  const me = await MB.sendAs(gmail);
  const email = me.email || fallback;
  return me.name ? L.formatAddress({ name: me.name, email }) : email;
}

async function kickForms(sb, account) {
  const base = process.env.URL || process.env.DEPLOY_PRIME_URL;
  if (!base) return "no site URL";
  const { data } = await sb.from("mail_threads").select("tasks").eq("account", account).contains("tasks", JSON.stringify([{ kind: "sign" }]));
  const waiting = (data || []).some((r) => T.openTasks(r).some((t) => t.kind === "sign" && (!t.form || (t.form.status === "working" && Date.now() - new Date(t.form.at || 0).getTime() > 20 * 60000))));
  if (!waiting) return "none";
  try {
    await fetch(`${base}/.netlify/functions/forms-background`, {
      method: "POST", signal: AbortSignal.timeout(4000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` },
      body: JSON.stringify({ action: "fill", account }),
    });
    return "started";
  } catch (err) { return `not started: ${String(err?.message || err).slice(0, 80)}`; }
}

async function setting(sb, key) {
  return (await sb.from("settings").select("value").eq("key", key).maybeSingle()).data?.value || null;
}

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: typeof body === "string" ? body : JSON.stringify(body) };
}
