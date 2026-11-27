
const { b64url, toMime } = require("./gmail-mime");
const O = require("../../../src/lib/outreach.js");

async function vendorCards(sb) {
  const { data } = await sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
  try { return JSON.parse(data?.tasks || "{}").suppliers || []; } catch { return []; }
}

async function seriesTemplates(sb, audience = "vendor") {
  const { data, error } = await sb.from("outreach_templates").select("*").eq("audience", audience);
  if (error) throw new Error(error.message);
  return O.seriesTemplates(data || [], audience);
}

async function subjectCounts(sb, templateId) {
  const { data } = await sb.from("outreach_sends").select("subject_key,status").eq("template_id", templateId);
  const out = {};
  for (const r of data || []) if (r.subject_key && ["queued", "sending", "sent"].includes(r.status)) out[r.subject_key] = (out[r.subject_key] || 0) + 1;
  return out;
}

async function draftVendorEmail({ sb, gmail, from, card, tpl, scheduled_at, who, thread = null, counts = null, mailbox = O.OUTREACH_MAILBOX }) {
  const to = O.vendorEmail(card);
  if (!to) throw new Error(`${card.name || card.id} has no email on its card`);
  const c = counts || await subjectCounts(sb, tpl.id);
  const e = O.renderEmail(tpl, O.nextSubjectKey(tpl, c), O.vendorVars(card), "vendor");
  if (e.missing.length) throw new Error(`Nothing to fill ${e.missing.map((m) => `{{${m}}}`).join(", ")}`);
  if (!e.subject) throw new Error("Empty subject line");
  const subject = thread?.subject || e.subject;
  const raw = b64url(toMime({ to, from, subject, body: e.text, html: e.html, inReplyTo: thread?.inReplyTo, references: thread?.inReplyTo }));
  const { data: d } = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw, ...(thread?.threadId ? { threadId: thread.threadId } : {}) } } });
  const row = {
    template_id: tpl.id, subject_key: e.subject_key, subject, body_html: e.html, body_text: e.text,
    vendor_id: card.id, series_step: Number(tpl.series_step), mailbox, to_email: to, group_label: O.vendorTypeOf(card).slice(0, 80),
    status: "queued", scheduled_at, queued_by: who, gmail_draft_id: d.id, gmail_thread_id: d.message?.threadId || thread?.threadId || null,
  };
  const { data: made, error } = await sb.from("outreach_sends").insert(row).select("id,vendor_id,series_step,scheduled_at").single();
  if (error) {
    await gmail.users.drafts.delete({ userId: "me", id: d.id }).catch(() => {});
    throw new Error(error.message);
  }
  if (e.subject_key) c[e.subject_key] = (c[e.subject_key] || 0) + 1;
  return made;
}

async function draftNextVendorStep({ sb, gmail, from, sentRow }) {
  const step = Number(sentRow.series_step) + 1;
  if (step > O.SERIES.steps) return null;
  const card = (await vendorCards(sb)).find((c) => c.id === sentRow.vendor_id);
  if (!card || !O.vendorAudience([card]).length) throw new Error("The vendor was retired — the series stopped");
  const { steps } = await seriesTemplates(sb);
  const tpl = steps[step - 1];
  if (!tpl) throw new Error(`No template for email ${step} — add one on Templates (Sent as · email ${step})`);
  const { data: first } = await sb.from("outreach_sends").select("subject").eq("vendor_id", sentRow.vendor_id).eq("series_step", 1).eq("status", "sent").order("sent_at", { ascending: false }).limit(1).maybeSingle();
  let inReplyTo = null;
  try {
    const { data } = await gmail.users.messages.get({ userId: "me", id: sentRow.gmail_message_id, format: "metadata", metadataHeaders: ["Message-ID"] });
    inReplyTo = (data?.payload?.headers || []).find((h) => String(h.name).toLowerCase() === "message-id")?.value || null;
  } catch {  }
  const thread = { threadId: sentRow.gmail_thread_id, inReplyTo, subject: O.threadSubject(first?.subject || sentRow.subject) };
  return draftVendorEmail({ sb, gmail, from, card, tpl, thread, scheduled_at: O.nextSendAt(sentRow.scheduled_at), who: sentRow.queued_by || "series", mailbox: sentRow.mailbox || O.OUTREACH_MAILBOX });
}

async function clearStoppedDrafts({ sb, gmail, mailbox = O.OUTREACH_MAILBOX, limit = 20 }) {
  const { data } = await sb.from("outreach_sends").select("id,gmail_draft_id,mailbox").eq("status", "cancelled").not("gmail_draft_id", "is", null).limit(limit * 4);
  let cleared = 0;
  for (const r of (data || []).filter((x) => (x.mailbox || "hendra") === mailbox).slice(0, limit)) {
    try { await gmail.users.drafts.delete({ userId: "me", id: r.gmail_draft_id }); }
    catch (err) { if (Number(err?.code || err?.response?.status) !== 404) continue; }
    await sb.from("outreach_sends").update({ gmail_draft_id: null }).eq("id", r.id);
    cleared++;
  }
  return cleared;
}

module.exports = { vendorCards, seriesTemplates, subjectCounts, draftVendorEmail, draftNextVendorStep, clearStoppedDrafts };
