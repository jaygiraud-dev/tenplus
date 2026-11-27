
const FWD_PREFIX = /^\s*(?:(?:fwd?|fw|tr|wg)\s*:\s*)+/i;

const FWD_MARK = /(?:-{2,}\s*forwarded message\s*-{2,}|begin forwarded message\s*:?|-{2,}\s*original message\s*-{2,}|forwarded message)/i;
const FIELD = (name) => new RegExp(`\\b${name}\\s*:\\s*([^\\n]+?)\\s*(?=\\b(?:From|Date|Sent|Subject|To|Cc|Reply-To)\\s*:|$)`, "i");

function stripForwardPrefix(subject) {
  return String(subject || "").replace(FWD_PREFIX, "").trim();
}

function parseForward({ subject = "", bodyText = "" } = {}) {
  const subj = String(subject || "");
  const text = String(bodyText || "");
  const bySubject = FWD_PREFIX.test(subj);
  const m = FWD_MARK.exec(text);
  if (!bySubject && !m) return { forwarded: false, from: null, date: null, subject: null };

  const start = m ? m.index + m[0].length : 0;
  const block = text.slice(start, start + 1500);
  const from = (FIELD("From").exec(block) || [])[1] || null;
  const date = (FIELD("(?:Date|Sent)").exec(block) || [])[1] || null;
  const origSubject = (FIELD("Subject").exec(block) || [])[1] || null;
  return {
    forwarded: true,
    from: from && /@|</.test(from) ? from.trim() : (from ? from.trim() : null),
    date: date ? date.trim() : null,
    subject: origSubject ? origSubject.trim() : (bySubject ? stripForwardPrefix(subj) : null),
  };
}

const INLINE_MAX_BYTES = 12 * 1024;
function rankAttachments(attachments = [], { hasBody = false } = {}) {
  const score = (a) => {
    const pdf = /pdf/i.test(a.mimeType || "");
    const inline = a.disposition === "inline" || (!!a.contentId && a.disposition !== "attachment");
    if (pdf) return 3;
    if (!inline) return 2;
    return 1;
  };
  return attachments
    .filter((a) => !(hasBody && score(a) === 1 && (Number(a.size) || 0) > 0 && Number(a.size) < INLINE_MAX_BYTES))
    .map((a) => ({ ...a, inline: score(a) === 1 }))
    .sort((a, b) => score(b) - score(a));
}

const PAID_SIGNAL = /\bcharged\s*:|\bamount\s+(?:paid|charged)\b|\bpayment\s+received\b|\bthank(?:s| you) for your (?:purchase|payment|order)\b|\bpaid\s+(?:on|with|by|via)\b|\bsuccessfully\s+(?:paid|charged)\b|\bautomatically\s+charged\b|\bcharged\s+to\s+(?:your\s+)?(?:card|payment|credit)\b|\bpayment\s+method\s+on\s+file\b|\bauto.?pay\b|\bauto.?charged\b|\breceipt\s+(?:for|of)\s+(?:your\s+)?payment\b/i;
const looksPaid = (...texts) => texts.some((t) => PAID_SIGNAL.test(String(t || "")));

module.exports = { parseForward, stripForwardPrefix, rankAttachments, looksPaid, PAID_SIGNAL };
