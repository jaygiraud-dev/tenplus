const { b64url, toMime } = require("./gmail-mime");
const { plainText } = require("./gmail-account");
const AI = require("./outreach-ai");
const O = require("../../../src/lib/outreach.js");
const R = require("../../../src/lib/raise.js");
const CR = require("../../../src/lib/creators.js");

const DAY = 86400000;
const META = ["From", "To", "Subject", "Message-ID", "Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence"];

async function pressList(sb, audience = "press") {
  if (audience === "creator") {
    const { data } = await sb.from("creators").select("*");
    return CR.rosterFrom(data || []);
  }
  const { data } = await sb.from("tenplus").select("tasks").eq("id", 4).maybeSingle();
  try { return JSON.parse(data?.tasks || "{}")[O.pitchKind(audience).listKey] || []; } catch { return []; }
}

async function creatorSent(sb, row) {
  if (O.pitchAudienceOf(row) !== "creator") return;
  const { data: c } = await sb.from("creators").select("id,stage").eq("id", row.pr_id).maybeSingle();
  const to = CR.stageFromPitch(c, { status: "sent" });
  if (to) await sb.from("creators").update({ stage: to, stage_why: "Invite email sent", updated_by: "Claude" }).eq("id", c.id).eq("stage", c.stage);
}

async function draftPressPitch({ sb, gmail, from, entry, tpl, who, counts, mailbox, audience = "press" }) {
  const K = O.pitchKind(audience);
  const to = K.email(entry);
  if (!to) throw new Error(audience === "creator" ? "No email on their Creators card" : "No email on the press list");
  const e = O.renderEmail(tpl, O.nextSubjectKey(tpl, counts), K.vars(entry), audience);
  if (e.missing.length) throw new Error(`Nothing to fill ${e.missing.map((m) => `{{${m}}}`).join(", ")}`);
  if (!e.subject) throw new Error("Empty subject line");
  const raw = b64url(toMime({ to, from, subject: e.subject, body: e.text, html: e.html }));
  const { data: d } = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw } } });
  const row = {
    audience: O.pitchAudienceOf({ audience }), pr_id: String(entry.id), to_email: to, contact: K.contact(entry).slice(0, 200), outlet: K.org(entry).slice(0, 200),
    group_label: K.group(entry).slice(0, 80), mailbox, template_id: tpl.id, subject_key: e.subject_key, subject: e.subject,
    body_html: e.html, body_text: e.text, gmail_draft_id: d.id, gmail_thread_id: d.message?.threadId || null, status: "drafted", drafted_by: who,
  };
  const { data: made, error } = await sb.from("press_pitches").insert(row).select("id,pr_id,status").single();
  if (error) {
    await gmail.users.drafts.delete({ userId: "me", id: d.id }).catch(() => {});
    throw new Error(/one_per_template|duplicate/.test(error.message) ? "Already has this pitch" : error.message);
  }
  if (e.subject_key) counts[e.subject_key] = (counts[e.subject_key] || 0) + 1;
  return made;
}

async function syncPressPitches({ sb, gmail, me, mailbox, now = new Date(), limit = 40 }) {
  const out = { checked: 0, sent: 0, replies: 0, discarded: 0 };
  const since = new Date(now.getTime() - 30 * DAY).toISOString();
  const { data: rows, error } = await sb.from("press_pitches").select("*").eq("mailbox", mailbox)
    .or(`status.eq.drafted,and(status.eq.sent,reply_at.is.null,sent_at.gte.${since})`)
    .order("checked_at", { ascending: true, nullsFirst: true }).limit(limit);
  if (error) throw new Error(error.message);
  const mine = String(me || "").toLowerCase();
  for (const row of rows || []) {
    out.checked++;
    let msgs = null;
    if (row.gmail_thread_id) {
      try {
        const { data } = await gmail.users.threads.get({ userId: "me", id: row.gmail_thread_id, format: "metadata", metadataHeaders: META });
        msgs = (data?.messages || []).map(R.normGmailMessage);
      } catch (err) {
        if (Number(err?.code || err?.response?.status) !== 404) throw err;
      }
    }
    const patch = { checked_at: now.toISOString() };
    if (row.status === "drafted") {
      const st = O.pressThreadState(msgs);
      if (st.state === "sent") { Object.assign(patch, { status: "sent", sent_at: st.sent_at, gmail_message_id: st.message_id, gmail_draft_id: null }); out.sent++; }
      else if (st.state === "discarded") { Object.assign(patch, { status: "discarded", gmail_draft_id: null }); out.discarded++; }
      await sb.from("press_pitches").update(patch).eq("id", row.id);
      if (patch.status !== "sent") continue;
      row.status = "sent"; row.sent_at = patch.sent_at;
      await creatorSent(sb, row).catch((e) => console.error("creators: stage after sent failed:", e?.message || e));
    }
    const sentAt = Date.parse(row.sent_at);
    const reply = (msgs || []).filter((m) => !m.labelIds.includes("SENT") && !m.labelIds.includes("DRAFT") && m.internalDate > sentAt - 60000
      && !(mine && String(m.headers.from || "").toLowerCase().includes(mine))).sort((a, b) => a.internalDate - b.internalDate)[0];
    if (!reply) { await sb.from("press_pitches").update({ checked_at: now.toISOString() }).eq("id", row.id); continue; }
    const { data: full } = await gmail.users.messages.get({ userId: "me", id: reply.id, format: "full" });
    const text = plainText(full.payload);
    let label = { label: null };
    try { label = await AI.classifyReply({ audience: O.pitchAudienceOf(row), sentSubject: row.subject, sentText: row.body_text, replyText: text, message: R.normGmailMessage(full) }); }
    catch (err) { console.error("press: labelling a reply failed:", err?.message || err); label = O.classifyHeuristic(R.normGmailMessage(full), text) || label; }
    await sb.from("press_pitches").update({
      checked_at: now.toISOString(), status: "replied", reply_at: new Date(reply.internalDate).toISOString(), reply_message_id: reply.id,
      reply_snippet: O.replySnippet(text) || null, outcome_suggested: label.label || null,
    }).eq("id", row.id);
    out.replies++;
  }
  return out;
}

module.exports = { pressList, draftPressPitch, syncPressPitches };
