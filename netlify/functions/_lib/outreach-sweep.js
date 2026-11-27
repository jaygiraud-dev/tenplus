
const O = require("../../../src/lib/outreach.js");
const R = require("../../../src/lib/raise.js");
const AI = require("./outreach-ai");
const { plainText } = require("./gmail-account");

const DAY = 86400000;
const META = ["From", "To", "Subject", "Message-ID", "Auto-Submitted", "X-Autoreply", "X-Autorespond", "Precedence"];

async function sweepRetail({ sb, gmail, me, now = new Date(), limit = 40, mailbox = "hendra" }) {
  const out = { checked: 0, replies: 0, opted_out: 0, stopped: 0 };
  const since = new Date(now.getTime() - 30 * DAY).toISOString();
  const { data: all, error } = await sb.from("outreach_sends").select("*")
    .eq("status", "sent").gte("sent_at", since).is("reply_at", null).not("gmail_thread_id", "is", null)
    .order("reply_checked_at", { ascending: true, nullsFirst: true }).limit(limit * 4);
  if (error) throw new Error(error.message);
  const rows = (all || []).filter((r) => !mailbox || (r.mailbox || "hendra") === mailbox).slice(0, limit);
  const mine = String(me || "").toLowerCase();
  for (const row of rows || []) {
    out.checked++;
    let msgs = [];
    try {
      const { data } = await gmail.users.threads.get({ userId: "me", id: row.gmail_thread_id, format: "metadata", metadataHeaders: META });
      msgs = (data?.messages || []).map(R.normGmailMessage);
    } catch (err) {
      if (Number(err?.code || err?.response?.status) !== 404) throw err;
    }
    const sentAt = Date.parse(row.sent_at);
    const reply = msgs.filter((m) => !m.labelIds.includes("SENT") && !m.labelIds.includes("DRAFT") && m.internalDate > sentAt - 60000
      && !(mine && String(m.headers.from || "").toLowerCase().includes(mine))).sort((a, b) => a.internalDate - b.internalDate)[0];
    if (!reply) {
      await sb.from("outreach_sends").update({ reply_checked_at: now.toISOString() }).eq("id", row.id);
      continue;
    }
    const { data: full } = await gmail.users.messages.get({ userId: "me", id: reply.id, format: "full" });
    const text = plainText(full.payload);
    let label = { label: null, optOut: false };
    try { label = await AI.classifyReply({ audience: "retail", sentSubject: row.subject, sentText: row.body_text, replyText: text, message: R.normGmailMessage(full) }); }
    catch (err) { console.error("outreach: labelling a reply failed:", err?.message || err); label = O.classifyHeuristic(R.normGmailMessage(full), text) || label; }
    await sb.from("outreach_sends").update({
      reply_checked_at: now.toISOString(), reply_at: new Date(reply.internalDate).toISOString(), reply_message_id: reply.id,
      reply_snippet: O.replySnippet(text) || null, outcome_suggested: label.label || null,
    }).eq("id", row.id);
    out.replies++;
    if (row.vendor_id && row.series_step != null && O.seriesStopper({ reply_at: reply.internalDate, outcome_suggested: label.label || null })) {
      const why = label.label === "bounced" ? "Email bounced" : label.optOut || label.label === "negative" ? "They said no thanks" : "They replied — you have the thread";
      const { data: stopped } = await sb.from("outreach_sends").update({ status: "cancelled", error: why })
        .eq("vendor_id", row.vendor_id).not("series_step", "is", null).eq("status", "queued").select("id");
      out.stopped += stopped?.length || 0;
    }
    if (label.optOut && row.account_id) {
      await sb.from("crm_accounts").update({ email_opt_out_at: now.toISOString(), email_opt_out_reason: `Replied: “${O.replySnippet(text, 120)}”` }).eq("id", row.account_id).is("email_opt_out_at", null);
      await sb.from("outreach_sends").update({ status: "cancelled", error: "Opted out" }).eq("account_id", row.account_id).eq("status", "queued");
      out.opted_out++;
    }
  }
  return out;
}

module.exports = { sweepRetail };
