
const L = require("../../../src/lib/mailbox.js");
const { paced, mapLimit } = require("./gmail-pace.js");

const header = (headers, name) => {
  const h = (headers || []).find((x) => String(x.name).toLowerCase() === name.toLowerCase());
  return h ? String(h.value || "") : "";
};

const dec = (data) => Buffer.from(String(data || ""), "base64url").toString("utf8");

function leaves(payload) {
  const out = [];
  const walk = (p) => { if (!p) return; if (p.parts?.length) p.parts.forEach(walk); else out.push(p); };
  walk(payload);
  return out;
}

function readMessage(m) {
  const p = m.payload || {};
  const h = p.headers || [];
  const parts = leaves(p);
  const textPart = parts.find((x) => x.mimeType === "text/plain" && x.body?.data && !x.filename);
  const htmlPart = parts.find((x) => x.mimeType === "text/html" && x.body?.data && !x.filename);
  const attachments = [], inline = [];
  let icsPart = null;
  for (const x of parts) {
    const cid = header(x.headers, "Content-ID").replace(/[<>]/g, "");
    if (x.mimeType === "text/calendar") { icsPart = x; continue; }
    if (x.filename && x.body?.attachmentId) {
      const disp = header(x.headers, "Content-Disposition");
      const item = { attachmentId: x.body.attachmentId, partId: x.partId || null, filename: x.filename, mimeType: x.mimeType, size: x.body.size || 0, cid: cid || null };
      if (cid && /^inline/i.test(disp) && /^image\//.test(x.mimeType)) inline.push(item);
      else attachments.push(item);
      if (/\.ics$/i.test(x.filename) && !icsPart) icsPart = x;
    }
  }
  return {
    id: m.id,
    threadId: m.threadId,
    labelIds: m.labelIds || [],
    date: Number(m.internalDate) || Date.parse(header(h, "Date")) || 0,
    from: header(h, "From"),
    to: header(h, "To"),
    cc: header(h, "Cc"),
    bcc: header(h, "Bcc"),
    replyTo: header(h, "Reply-To"),
    subject: header(h, "Subject"),
    messageId: header(h, "Message-ID") || header(h, "Message-Id"),
    references: header(h, "References"),
    snippet: L.snippetText(m.snippet),
    text: textPart ? dec(textPart.body.data) : "",
    html: htmlPart ? dec(htmlPart.body.data) : "",
    attachments,
    inline,
    icsPart: icsPart ? { data: icsPart.body?.data || null, attachmentId: icsPart.body?.attachmentId || null } : null,
    listUnsubscribe: header(h, "List-Unsubscribe"),
    precedence: header(h, "Precedence"),
    autoSubmitted: header(h, "Auto-Submitted"),
  };
}

async function attachmentData(gmail, messageId, attachmentId) {
  const { data } = await gmail.users.messages.attachments.get({ userId: "me", messageId, id: attachmentId });
  return String(data.data || "").replace(/-/g, "+").replace(/_/g, "/");
}

async function getThread(gmail, id) {
  const { data } = await gmail.users.threads.get({ userId: "me", id, format: "full" });
  const msgs = (data.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT")).map(readMessage);
  let budget = 6;
  for (const m of msgs) {
    for (const img of m.inline) {
      let shown = false;
      if (m.html.includes(`cid:${img.cid}`) && img.size <= 250000 && budget-- > 0) {
        try {
          const b64 = await attachmentData(gmail, m.id, img.attachmentId);
          m.html = m.html.split(`cid:${img.cid}`).join(`data:${img.mimeType};base64,${b64}`);
          shown = true;
        } catch {  }
      }
      if (!shown) m.attachments.push(img);
    }
    if (m.icsPart) {
      try {
        const raw = m.icsPart.data ? dec(m.icsPart.data) : Buffer.from(await attachmentData(gmail, m.id, m.icsPart.attachmentId), "base64").toString("utf8");
        m.invite = L.parseIcs(raw);
      } catch { m.invite = null; }
    }
    delete m.icsPart;
    delete m.inline;
  }
  return { id: data.id, historyId: data.historyId, messages: msgs, unread: (data.messages || []).some((m) => (m.labelIds || []).includes("UNREAD")) };
}

const META = ["From", "To", "Subject", "Date", "Content-Type"];

async function listThreads(gmail, { folder = "INBOX", q = "", pageToken, account = "", tabs = true } = {}) {
  if (L.isSearch(q)) return listPage(gmail, { folder: "SEARCH", q, pageToken, account, tabs });
  if (folder === "DRAFT") return listDrafts(gmail, { q, pageToken });
  if (folder === "UNREAD") {
    const ids = await unreadThreadIds(gmail, q, tabs);
    const at = Math.max(0, parseInt(pageToken, 10) || 0);
    const page = ids.slice(at, at + 25);
    const rows = (await mapLimit(page, 5, (id) => rowFor(gmail, { id }, folder))).filter((r) => r && r.inboxUnread);
    return { rows, nextPageToken: at + 25 < ids.length ? String(at + 25) : null };
  }
  return listPage(gmail, { folder, q, pageToken, account, tabs });
}

async function unreadThreadIds(gmail, q = "", tabs = true) {
  const query = [L.inboxQ(tabs), String(q || "").trim()].filter(Boolean).join(" ");
  const { data } = await paced(() => gmail.users.messages.list({ userId: "me", labelIds: ["INBOX", "UNREAD"], q: query || undefined, maxResults: 500, fields: "messages(threadId)" }));
  return [...new Set((data.messages || []).map((m) => m.threadId).filter(Boolean))];
}

async function listPage(gmail, { folder, q, pageToken, account, tabs = true }) {
  const f = L.folderQuery(folder, q, { tabs });
  const params = { userId: "me", maxResults: 25, q: f.q || undefined, pageToken: pageToken || undefined };
  if (f.labelIds) params.labelIds = f.labelIds;
  if (folder === "TRASH" || f.anywhere) params.includeSpamTrash = true;
  const { data } = await paced(() => gmail.users.threads.list(params));
  const rows = await mapLimit(data.threads || [], 5, (t) => cachedRow(gmail, t, folder, account));
  return { rows: rows.filter(Boolean), nextPageToken: data.nextPageToken || null };
}

const ROWS = new Map();
const ROW_V = 2;
async function cachedRow(gmail, t, folder, account) {
  if (!account) return rowFor(gmail, t, folder);
  const k = `${ROW_V}|${account}|${folder}|${t.id}`, hit = ROWS.get(k);
  if (hit && t.historyId && hit.h === t.historyId) return hit.row;
  const row = await rowFor(gmail, t, folder);
  if (row && t.historyId) {
    if (ROWS.size > 2000) ROWS.delete(ROWS.keys().next().value);
    ROWS.set(k, { h: t.historyId, row });
  }
  return row;
}

async function rowFor(gmail, t, folder) {
  try {
    const { data: th } = await paced(() => gmail.users.threads.get({ userId: "me", id: t.id, format: "metadata", metadataHeaders: META }));
    const msgs = (th.messages || []).filter((m) => !(m.labelIds || []).includes("DRAFT") || folder === "DRAFT");
    const all = th.messages || [];
    const last = msgs[msgs.length - 1] || all[all.length - 1];
    const first = all[0];
    const labels = [...new Set(all.flatMap((m) => m.labelIds || []))];
    const people = [...new Set(msgs.map((m) => L.displayName(L.parseAddresses(header(m.payload?.headers, "From"))[0])).filter(Boolean))];
    return {
      id: t.id,
      subject: header(first?.payload?.headers, "Subject") || "(no subject)",
      from: header(last?.payload?.headers, "From"),
      to: header(last?.payload?.headers, "To"),
      people,
      snippet: L.snippetText(last?.snippet || t.snippet),
      date: Number(last?.internalDate) || 0,
      count: msgs.length,
      unread: all.some((m) => (m.labelIds || []).includes("UNREAD")),
      inboxUnread: L.unreadInInbox(all),
      starred: labels.includes("STARRED"),
      hasDraft: labels.includes("DRAFT"),
      attachment: L.hasAttachment(msgs),
      labelIds: labels,
    };
  } catch { return null; }
}

async function listDrafts(gmail, { q = "", pageToken } = {}) {
  const { data } = await gmail.users.drafts.list({ userId: "me", maxResults: 25, q: q || undefined, pageToken: pageToken || undefined });
  const rows = await Promise.all((data.drafts || []).map(async (d) => {
    try {
      const { data: dr } = await gmail.users.drafts.get({ userId: "me", id: d.id, format: "metadata" });
      const m = dr.message || {};
      const hs = m.payload?.headers || [];
      return { id: m.threadId, draftId: d.id, messageId: m.id, subject: header(hs, "Subject") || "(no subject)", to: header(hs, "To"), from: header(hs, "From"),
        people: L.parseAddresses(header(hs, "To")).map(L.displayName), snippet: L.snippetText(m.snippet), date: Number(m.internalDate) || 0, count: 1, unread: false, starred: false, isDraft: true, attachment: L.hasAttachment([m]), labelIds: m.labelIds || [] };
    } catch { return null; }
  }));
  return { rows: rows.filter(Boolean), nextPageToken: data.nextPageToken || null };
}

async function getDraft(gmail, draftId) {
  const { data } = await gmail.users.drafts.get({ userId: "me", id: draftId, format: "full" });
  const m = readMessage(data.message || {});
  const { references, messageId: _own, ...rest } = m;
  const inReplyTo = header(data.message?.payload?.headers, "In-Reply-To");
  return { draftId, ...rest, inReplyTo, references };
}

async function sendAs(gmail) {
  try {
    const { data } = await gmail.users.settings.sendAs.list({ userId: "me" });
    const list = data.sendAs || [];
    const main = list.find((s) => s.isDefault) || list.find((s) => s.isPrimary) || list[0] || {};
    return { email: main.sendAsEmail || null, name: main.displayName || "", signature: main.signature || "", aliases: list.map((s) => String(s.sendAsEmail || "").toLowerCase()).filter(Boolean) };
  } catch { return { email: null, name: "", signature: "", aliases: [] }; }
}

async function labelList(gmail) {
  const { data } = await gmail.users.labels.list({ userId: "me" });
  return (data.labels || []).filter((l) => l.type === "user" && !L.SYSTEM_LABELS.has(l.id))
    .map((l) => ({ id: l.id, name: l.name, color: l.color?.backgroundColor || null, text: l.color?.textColor || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function counts(gmail, { tabs = true } = {}) {
  const get = async (id) => { try { return (await gmail.users.labels.get({ userId: "me", id })).data; } catch { return {}; } };
  const unread = async () => { try { return (await unreadThreadIds(gmail, "", tabs)).length; } catch { return 0; } };
  const [inboxUnread, draft] = await Promise.all([unread(), get("DRAFT")]);
  return { inboxUnread, drafts: draft.messagesTotal || 0 };
}

module.exports = { header, readMessage, attachmentData, getThread, listThreads, listDrafts, getDraft, sendAs, labelList, counts };
