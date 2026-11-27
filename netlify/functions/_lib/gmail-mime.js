
const b64url = (s) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function toRaw(msg) { return b64url(toMime(msg)); }

function toMime({ to, from, cc, bcc, subject, body, html, attachments, inReplyTo, references }) {
  const files = Array.isArray(attachments) ? attachments.filter(a => a && a.content_base64) : [];
  const msgId = (v) => String(v || "").replace(/[\r\n]/g, "").trim();
  const head = [
    `To: ${to}`,
    from ? `From: ${from}` : null,
    cc ? `Cc: ${cc}` : null,
    bcc ? `Bcc: ${bcc}` : null,
    `Subject: ${encodeHeader(subject || "")}`,
    msgId(inReplyTo) ? `In-Reply-To: ${msgId(inReplyTo)}` : null,
    msgId(references) ? `References: ${msgId(references)}` : null,
    "MIME-Version: 1.0",
  ].filter(Boolean);

  const wrap = (b64) => String(b64 || "").replace(/\s+/g, "").replace(/(.{76})/g, "$1\r\n");
  const bodyB64 = wrap(Buffer.from(String(body || "").replace(/\r?\n/g, "\r\n"), "utf8").toString("base64"));

  let mime;
  if (html && !files.length) {
    const alt = "tenplus_alt_" + Buffer.from(String(subject || "mail")).toString("hex").slice(0, 16);
    const htmlB64 = wrap(Buffer.from(String(html).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64"));
    mime = head.concat([`Content-Type: multipart/alternative; boundary="${alt}"`]).join("\r\n") + "\r\n\r\n" + [
      `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", bodyB64,
      `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", htmlB64,
      `--${alt}--`, "",
    ].join("\r\n");
  } else if (!files.length) {
    mime = head.concat([
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
    ]).join("\r\n") + "\r\n\r\n" + bodyB64;
  } else {
    const boundary = "tenplus_" + Buffer.from(String(subject || "po")).toString("hex").slice(0, 20);
    const alt = "tenplus_alt_" + Buffer.from(String(subject || "mail")).toString("hex").slice(0, 16);
    const htmlB64 = html ? wrap(Buffer.from(String(html).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64")) : null;
    const invite = files.find(isInvite);
    const parts = html || invite ? [
      `--${boundary}`,
      `Content-Type: multipart/alternative; boundary="${alt}"`,
      "",
      `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", bodyB64,
      ...(html ? [`--${alt}`, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", htmlB64] : []),
      ...(invite ? [`--${alt}`, 'Content-Type: text/calendar; charset="UTF-8"; method=REQUEST', "Content-Transfer-Encoding: base64", "", wrap(invite.content_base64)] : []),
      `--${alt}--`,
    ] : [
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      bodyB64,
    ];
    for (const f of files) {
      const name = String(f.filename || "attachment");
      const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
      const nameParam = ascii === name
        ? `filename="${name}"`
        : `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
      parts.push(
        `--${boundary}`,
        `Content-Type: ${f === invite ? `application/ics; name="${ascii}"` : f.mime || "application/octet-stream"}`,
        `Content-Disposition: attachment; ${nameParam}`,
        "Content-Transfer-Encoding: base64",
        "",
        wrap(f.content_base64),
      );
    }
    parts.push(`--${boundary}--`, "");
    mime = head.concat([`Content-Type: multipart/mixed; boundary="${boundary}"`]).join("\r\n")
      + "\r\n\r\n" + parts.join("\r\n");
  }

  return mime;
}

function isInvite(f) {
  if (!f || !f.content_base64) return false;
  if (!/^(text\/calendar|application\/ics)/i.test(f.mime || "") && !/\.ics$/i.test(f.filename || "")) return false;
  const text = Buffer.from(String(f.content_base64).replace(/\s+/g, ""), "base64").toString("utf8");
  return /^BEGIN:VCALENDAR/m.test(text) && /^METHOD:REQUEST\s*$/m.test(text);
}

const MAX_CHUNK_BYTES = 45;

function encodeHeader(s) {
  const str = String(s || "");
  if (/^[\x20-\x7E]*$/.test(str)) return str;

  const words = [];
  let chunk = [];
  let bytes = 0;
  for (const ch of str) {
    const n = Buffer.byteLength(ch, "utf8");
    if (bytes + n > MAX_CHUNK_BYTES) { words.push(chunk.join("")); chunk = []; bytes = 0; }
    chunk.push(ch);
    bytes += n;
  }
  if (chunk.length) words.push(chunk.join(""));

  return words.map(w => "=?UTF-8?B?" + Buffer.from(w, "utf8").toString("base64") + "?=").join("\r\n ");
}

const RAW_JSON_MAX = 3 * 1024 * 1024;
function messageArgs(mime, threadId) {
  const message = { threadId: threadId || undefined };
  if (Buffer.byteLength(mime, "utf8") <= RAW_JSON_MAX) return { message: { ...message, raw: b64url(mime) } };
  const { Readable } = require("stream");
  return { message, media: { mimeType: "message/rfc822", body: Readable.from(Buffer.from(mime, "utf8")) } };
}
async function putDraft(gmail, { draftId, mime, threadId }) {
  const { message, media } = messageArgs(mime, threadId);
  const requestBody = draftId ? { id: draftId, message } : { message };
  const { data } = draftId
    ? await gmail.users.drafts.update({ userId: "me", id: draftId, requestBody, ...(media ? { media } : {}) })
    : await gmail.users.drafts.create({ userId: "me", requestBody, ...(media ? { media } : {}) });
  return data;
}

module.exports = { b64url, toRaw, toMime, encodeHeader, putDraft, messageArgs, RAW_JSON_MAX, isInvite };
