
const { b64url, toMime } = require("./gmail-mime");
const O = require("../../../src/lib/outreach.js");
const R = require("../../../src/lib/raise.js");
const { STAGES } = require("../../../src/lib/financing.js");
const S = require("./outreach-series");

const MAX_PER_RUN = 3;
const SERIES_PER_RUN = 10;
const DAY = 86400000;

async function deliverDue({ sb, gmail, from, now = new Date(), limit = MAX_PER_RUN, mailbox = null }) {
  const out = { sent: 0, failed: 0, deferred: 0, stopped: 0 };
  const { data: rows, error } = await sb.from("outreach_sends").select("*")
    .eq("status", "queued").lte("scheduled_at", now.toISOString()).order("scheduled_at").limit(100);
  if (error) throw new Error(error.message);
  const mine = (rows || []).filter((r) => !mailbox || (r.mailbox || "hendra") === mailbox);
  const series = mine.filter((r) => r.series_step != null).slice(0, SERIES_PER_RUN);
  const oneOff = mine.filter((r) => r.series_step == null).slice(0, limit);
  for (const row of series) await deliverSeriesRow({ sb, gmail, from, row, now, out });
  if (oneOff.length) await deliverOneOff({ sb, gmail, from, rows: oneOff, now, out });
  return out;
}

async function deliverOneOff({ sb, gmail, from, rows, now, out }) {
  const since = new Date(now.getTime() - 36 * 3600000).toISOString();
  const { data: recent } = await sb.from("outreach_sends").select("sent_at,series_step").eq("status", "sent").gte("sent_at", since);
  const today = O.localDay(now, O.SEND_RULES.tz);
  let sentToday = (recent || []).filter((r) => r.series_step == null && O.localDay(r.sent_at, O.SEND_RULES.tz) === today).length;

  for (const row of rows) {
    if (!(await claim(sb, row))) continue;
    if (sentToday >= O.SEND_RULES.dailyCap) {
      const [next] = O.scheduleSlots(1, { now: new Date(O.seriesSendAt(now, 1)) });
      await sb.from("outreach_sends").update({ status: "queued", scheduled_at: next }).eq("id", row.id);
      out.deferred++;
      continue;
    }
    if (row.account_id) {
      const { data: a } = await sb.from("crm_accounts").select("email_opt_out_at").eq("id", row.account_id).maybeSingle();
      if (a?.email_opt_out_at) {
        await sb.from("outreach_sends").update({ status: "cancelled", error: "Opted out before it went" }).eq("id", row.id);
        continue;
      }
    }
    try {
      const raw = b64url(toMime({ to: row.to_email, from, subject: row.subject, body: row.body_text, html: row.body_html }));
      const { data } = await gmail.users.messages.send({ userId: "me", requestBody: { raw } });
      const sent_at = new Date().toISOString();
      await sb.from("outreach_sends").update({ status: "sent", sent_at, gmail_message_id: data.id, gmail_thread_id: data.threadId, error: null }).eq("id", row.id);
      if (row.account_id) await sb.from("crm_accounts").update({ last_contact_at: sent_at }).eq("id", row.account_id);
      sentToday++;
      out.sent++;
    } catch (err) {
      await sb.from("outreach_sends").update({ status: "failed", error: errText(err) }).eq("id", row.id);
      out.failed++;
    }
  }
}

async function deliverSeriesRow({ sb, gmail, from, row, now, out }) {
  if (!(await claim(sb, row))) return;
  const stop = async (why) => { await sb.from("outreach_sends").update({ status: "cancelled", error: why }).eq("id", row.id); out.stopped++; };
  const cards = await S.vendorCards(sb);
  const card = cards.find((c) => c.id === row.vendor_id);
  if (row.vendor_id && (!card || !O.vendorAudience([card]).length)) return stop("The vendor was retired — the series stopped");
  const { data: earlier } = await sb.from("outreach_sends").select("id,status,sent_at,reply_at,outcome,outcome_suggested,gmail_thread_id")
    .eq("vendor_id", row.vendor_id).not("series_step", "is", null).neq("id", row.id);
  const why = (earlier || []).map(O.seriesStopper).find(Boolean);
  if (why) return stop({ replied: "They replied — you have the thread", no_thanks: "They said no thanks", bounced: "Email bounced" }[why]);
  const firstSent = (earlier || []).filter((r) => r.status === "sent" && r.sent_at).map((r) => Date.parse(r.sent_at)).sort((a, b) => a - b)[0];
  if (firstSent && row.gmail_thread_id && await threadHasReply(gmail, row.gmail_thread_id, from, firstSent)) return stop("They replied — you have the thread");

  let sent = null;
  try {
    if (row.gmail_draft_id) {
      try {
        const { data } = await gmail.users.drafts.send({ userId: "me", requestBody: { id: row.gmail_draft_id } });
        sent = { id: data.id, threadId: data.threadId };
      } catch (err) {
        if (!isGone(err)) throw err;
        sent = await sentTo(gmail, row.to_email, Date.parse(row.created_at || now) - 5 * 60000);
        if (!sent) return stop("Dylan deleted the draft — the series stopped");
      }
    } else {
      const raw = b64url(toMime({ to: row.to_email, from, subject: row.subject, body: row.body_text, html: row.body_html }));
      const { data } = await gmail.users.messages.send({ userId: "me", requestBody: { raw } });
      sent = { id: data.id, threadId: data.threadId };
    }
  } catch (err) {
    await sb.from("outreach_sends").update({ status: "failed", error: errText(err) }).eq("id", row.id);
    out.failed++;
    return;
  }
  const done = { status: "sent", sent_at: new Date().toISOString(), gmail_message_id: sent.id, gmail_thread_id: sent.threadId || row.gmail_thread_id, gmail_draft_id: null, error: null };
  await sb.from("outreach_sends").update(done).eq("id", row.id);
  out.sent++;
  try {
    await S.draftNextVendorStep({ sb, gmail, from, sentRow: { ...row, ...done } });
  } catch (err) {
    await sb.from("outreach_sends").update({ error: `Email ${Number(row.series_step) + 1} wasn't drafted: ${errText(err)}` }).eq("id", row.id);
    out.failed++;
  }
}

async function deliverInvestorDue({ sb, gmail, me, now = new Date(), limit = SERIES_PER_RUN, draftNext }) {
  const out = { sent: 0, failed: 0, stopped: 0, held: 0 };
  const { data: due, error } = await sb.from("raise_touches").select("*").eq("status", "drafted").not("send_at", "is", null)
    .lte("send_at", now.toISOString()).order("send_at").limit(limit);
  if (error) { if (/send_at/.test(error.message)) return out; throw new Error(error.message); }
  if (!due?.length) return out;
  const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
  const today = now.toISOString().slice(0, 10);

  for (const t of due) {
    const { data: claimed } = await sb.from("raise_touches").update({ send_at: null }).eq("id", t.id).eq("send_at", t.send_at).eq("status", "drafted").select("id");
    if (!claimed?.length) continue;
    const back = (patch = {}) => sb.from("raise_touches").update({ send_at: t.send_at, ...patch }).eq("id", t.id);
    try { await deliverInvestorTouch({ sb, gmail, me, t, cfg, today, back, out, draftNext }); }
    catch (err) { await back({ auto_note: `Didn't send: ${errText(err)}` }); out.failed++; }
  }
  return out;
}

async function deliverInvestorTouch({ sb, gmail, me, t, cfg, today, back, out, draftNext }) {
  const stop = async (why) => {
    await sb.from("raise_touches").update({ auto_note: why }).eq("id", t.id);
    await sb.from("raise_flags").insert({ prospect_id: t.prospect_id, touch_id: t.id, code: "series_stopped", message: why });
    out.stopped++;
  };
  if (!cfg.outreach.enabled) { await back(); out.held++; return; }
  const p = (await sb.from("raise_prospects").select("*").eq("id", t.prospect_id).maybeSingle()).data;
  const ev = p?.event_id ? (await sb.from("financing_events").select("*").eq("id", p.event_id).maybeSingle()).data : null;
  if (!p) { await stop("The investor's record is gone — the series stopped"); return; }
  if (R.isDoNotContact(p, today)) { await stop(`${p.name} is do-not-contact — the series stopped. The draft is still in Dylan's Gmail.`); return; }
  if (ev && STAGES[ev.stage]?.lost) { await stop(`${p.name} ${ev.stage === "passed" ? "passed" : "was dropped"} — the series stopped. The draft is still in Dylan's Gmail.`); return; }
  const { data: theirs } = await sb.from("raise_touches").select("id,status,sent_at").eq("prospect_id", p.id);
  if ((theirs || []).some((x) => x.status === "received") || p.step === "replied") { await stop(`${p.name} replied — the series stopped; you have the thread`); return; }
  const firstSent = (theirs || []).filter((x) => x.sent_at).map((x) => Date.parse(x.sent_at)).sort((a, b) => a - b)[0];
  if (firstSent && t.gmail_thread_id && await threadHasReply(gmail, t.gmail_thread_id, me, firstSent)) { await stop(`${p.name} replied — the series stopped; you have the thread`); return; }

  let sent = null;
  try {
    const { data } = await gmail.users.drafts.send({ userId: "me", requestBody: { id: t.gmail_draft_id } });
    sent = { id: data.id, threadId: data.threadId };
  } catch (err) {
    if (!isGone(err)) { await back({ auto_note: `Didn't send: ${errText(err)}` }); out.failed++; return; }
    sent = await sentTo(gmail, t.to_email || p.email, Date.parse(t.created_at) - 5 * 60000);
    if (!sent) {
      await sb.from("raise_touches").update({ status: "discarded" }).eq("id", t.id);
      await stop(`Dylan deleted the Rapport draft to ${p.name} — the series stopped`);
      return;
    }
  }
  const sent_at = new Date().toISOString();
  await sb.from("raise_touches").update({ status: "sent", sent_at, gmail_message_id: sent.id, gmail_thread_id: sent.threadId || t.gmail_thread_id, send_at: t.send_at, auto_note: null }).eq("id", t.id);
  const step = R.stepAfterSend(p, t.kind);
  if (step) await sb.from("raise_prospects").update({ step }).eq("id", p.id);
  const patchEv = ev ? R.agentStagePatch(ev, "contacted", today) : null;
  if (patchEv) await sb.from("financing_events").update(patchEv).eq("id", ev.id);
  await sb.from("raise_audit").insert({ job: "series", actor: "series", prospect_id: p.id, action: "auto_sent", input: { touch_id: t.id, send_at: t.send_at }, output: { sent_at, series_step: t.series_step } });
  out.sent++;
  if (Number(t.series_step) < O.SERIES.steps && draftNext) {
    try {
      const r = await draftNext(sb, { prospect_id: p.id, step: Number(t.series_step) + 1, send_at: O.nextSendAt(t.send_at) });
      if (!r?.ok) await stop(`Rapport email ${Number(t.series_step) + 1} to ${p.name} wasn't drafted: ${r?.error || (r?.refused || []).map((x) => x.message).join("; ") || (r?.blocked?.length ? "held for review" : "refused")}`);
    } catch (err) { await stop(`Rapport email ${Number(t.series_step) + 1} to ${p.name} wasn't drafted: ${errText(err)}`); }
  }
}

async function claim(sb, row) {
  const { data } = await sb.from("outreach_sends").update({ status: "sending" }).eq("id", row.id).eq("status", "queued").select("id");
  return !!data?.length;
}
const isGone = (err) => [404, 400].includes(Number(err?.code || err?.response?.status)) && /not ?found|invalid|gone|deleted/i.test(errText(err) || "not found");
const errText = (err) => String(err?.errors?.[0]?.message || err?.message || err).slice(0, 500);

async function threadHasReply(gmail, threadId, me, sinceMs) {
  try {
    const { data } = await gmail.users.threads.get({ userId: "me", id: threadId, format: "metadata", metadataHeaders: ["From"] });
    const mine = String(me || "").toLowerCase();
    return (data?.messages || []).some((m) => {
      const labels = m.labelIds || [];
      const fromH = String((m.payload?.headers || []).find((h) => String(h.name).toLowerCase() === "from")?.value || "").toLowerCase();
      return !labels.includes("SENT") && !labels.includes("DRAFT") && Number(m.internalDate) > sinceMs - 60000 && !(mine && fromH.includes(mine));
    });
  } catch { return false; }
}

async function sentTo(gmail, to, sinceMs) {
  if (!to) return null;
  const q = `in:sent to:${String(to).trim()} after:${Math.floor(sinceMs / 1000)}`;
  const { data } = await gmail.users.messages.list({ userId: "me", q, maxResults: 1 });
  const m = data?.messages?.[0];
  return m ? { id: m.id, threadId: m.threadId } : null;
}

module.exports = { deliverDue, deliverInvestorDue, MAX_PER_RUN, SERIES_PER_RUN };
