
import { parseTasks, redact } from "./mailTasks.js";

export const FOLDERS = [
  { id: "INBOX", label: "Inbox" },
  { id: "STARRED", label: "Starred" },
  { id: "SENT", label: "Sent" },
  { id: "DRAFT", label: "Drafts" },
  { id: "TRASH", label: "Trash" },
];

export const SORTS = [
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "unread_only", label: "Unread only" },
  { id: "starred", label: "Starred first" },
  { id: "sender", label: "Sender A–Z" },
];
export const SORT_IDS = new Set(SORTS.map((s) => s.id));

export function listSource(folder, sort) {
  return folder === "INBOX" && sort === "unread_only" ? "UNREAD" : folder;
}

const sortName = (r) => String((r.people || [])[0] || displayName(parseAddresses(r.from)[0]) || "").toLowerCase();
const byDate = (a, b) => (b.date || 0) - (a.date || 0);
export function sortRows(rows, sort = "newest") {
  const list = [...(rows || [])];
  const first = (pick) => list.sort((a, b) => (pick(b) - pick(a)) || byDate(a, b));
  switch (sort) {
    case "oldest": return list.sort((a, b) => (a.date || 0) - (b.date || 0));
    case "unread_only": return list.filter((r) => r.unread).sort(byDate);
    case "starred": return first((r) => (r.starred ? 1 : 0));
    case "sender": return list.sort((a, b) => sortName(a).localeCompare(sortName(b)) || byDate(a, b));
    default: return first((r) => (r.unread ? 1 : 0));
  }
}

export const PRIMARY_Q = "-category:promotions -category:social -category:updates -category:forums";
export const tabsOn = (value) => String(value || "").trim().toLowerCase() !== "off";
export const inboxQ = (tabs = true) => (tabs ? PRIMARY_Q : "");

export const SEARCH_Q = "-in:spam";
export const isSearch = (q) => !!String(q || "").trim();

export function folderQuery(folder = "INBOX", q = "", { tabs = true } = {}) {
  const term = String(q || "").trim();
  if (term) return { labelIds: undefined, q: `${term} ${SEARCH_Q}`, anywhere: true };
  if (folder === "UNREAD") return { labelIds: ["INBOX", "UNREAD"], q: inboxQ(tabs) };
  if (folder === "INBOX") return { labelIds: ["INBOX"], q: inboxQ(tabs) || undefined };
  return { labelIds: folder && folder !== "ALL" ? [folder] : undefined, q: "" };
}

export const unreadInInbox = (messages = []) => messages.some((m) => {
  const l = m?.labelIds || [];
  return l.includes("UNREAD") && l.includes("INBOX") && !l.includes("DRAFT");
});

export const hasAttachment = (messages = []) => messages.some((m) => {
  const hs = m?.payload?.headers || [];
  const h = hs.find((x) => String(x?.name).toLowerCase() === "content-type");
  const t = String(h?.value || m?.payload?.mimeType || "").toLowerCase().split(";")[0].trim();
  return t === "multipart/mixed" || (!!t && !t.startsWith("multipart/") && !t.startsWith("text/"));
});

export const SYSTEM_LABELS = new Set(["INBOX", "SENT", "DRAFT", "TRASH", "SPAM", "STARRED", "UNREAD", "IMPORTANT", "CHAT",
  "CATEGORY_PERSONAL", "CATEGORY_SOCIAL", "CATEGORY_PROMOTIONS", "CATEGORY_UPDATES", "CATEGORY_FORUMS",
  "YELLOW_STAR", "BLUE_STAR", "RED_STAR", "ORANGE_STAR", "GREEN_STAR", "PURPLE_STAR"]);

export const MAX_ATTACH_BYTES = 4 * 1024 * 1024;

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export function splitAddressList(header) {
  const parts = [];
  let buf = "", quoted = false, angle = 0;
  for (const ch of String(header || "")) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "<") angle++;
    else if (ch === ">") angle = Math.max(0, angle - 1);
    if ((ch === "," || ch === ";") && !quoted && !angle) { parts.push(buf); buf = ""; }
    else buf += ch;
  }
  parts.push(buf);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function parseAddresses(header) {
  const out = [];
  for (const part of splitAddressList(header)) {
    const m = part.match(EMAIL);
    if (!m) continue;
    const email = m[0].toLowerCase();
    let name = part.replace(/<[^>]*>/, "").replace(m[0], "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
    if (name.toLowerCase() === email) name = "";
    out.push({ name, email });
  }
  return out;
}

export const badAddresses = (...headers) => headers.flatMap(splitAddressList).filter((p) => !EMAIL.test(p));

export const formatAddress = (a) => (a?.name ? `${/[",<>@]/.test(a.name) ? JSON.stringify(a.name) : a.name} <${a.email}>` : a?.email || "");
export const formatAddresses = (list) => (list || []).map(formatAddress).join(", ");
export const displayName = (a) => a?.name || a?.email || "";

const uniqBy = (list, seen = new Set()) => list.filter((a) => a?.email && !seen.has(a.email) && seen.add(a.email));

export function replyRecipients(msg, me, mode = "reply") {
  if (mode === "forward") return { to: [], cc: [] };
  const mine = new Set([].concat(me || []).map((e) => String(e).toLowerCase()));
  const from = parseAddresses(msg?.from), replyTo = parseAddresses(msg?.replyTo);
  const to = parseAddresses(msg?.to), cc = parseAddresses(msg?.cc);
  const fromMe = from.some((a) => mine.has(a.email));
  const primary = fromMe ? to : (replyTo.length ? replyTo : from);
  if (mode === "reply") return { to: uniqBy(primary.filter((a) => !mine.has(a.email))), cc: [] };
  const seen = new Set(mine);
  const outTo = uniqBy([...primary, ...(fromMe ? [] : to)], seen);
  const outCc = uniqBy(cc, seen);
  return { to: outTo, cc: outCc };
}

export function replySubject(subject, mode = "reply") {
  const s = String(subject || "").trim();
  if (mode === "forward") return /^(fwd?|fw):/i.test(s) ? s : `Fwd: ${s}`;
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

const escapeHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function quoteHeader(msg, mode = "reply") {
  const when = msg?.date ? new Date(msg.date).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  if (mode === "forward") {
    return ["---------- Forwarded message ---------", `From: ${msg?.from || ""}`, `Date: ${when}`, `Subject: ${msg?.subject || ""}`, `To: ${msg?.to || ""}`, msg?.cc ? `Cc: ${msg.cc}` : null].filter(Boolean).join("\n");
  }
  return `On ${when}, ${msg?.from || ""} wrote:`;
}

export function quoteHtml(msg, mode = "reply") {
  const head = escapeHtml(quoteHeader(msg, mode)).replace(/\n/g, "<br>");
  const body = msg?.html || escapeHtml(msg?.text || "").replace(/\n/g, "<br>");
  if (mode === "forward") return `<div class="gmail_quote">${head}<br><br>${body}</div>`;
  return `<div class="gmail_quote"><div class="gmail_attr">${head}<br></div><blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex">${body}</blockquote></div>`;
}

export function replyInit(m, mode, { mine = [], signature = "", lead = "" } = {}) {
  const r = replyRecipients(m, mine, mode);
  const sig = signature ? `<div><br></div><div class="gmail_signature">${signature}</div>` : "";
  const fwd = mode === "forward";
  return {
    key: Date.now(),
    to: formatAddresses(r.to), cc: formatAddresses(r.cc),
    subject: replySubject(m.subject, mode),
    html: `${typeof lead === "string" && lead ? lead.split("\n").map((l) => `<div>${escapeHtml(l) || "<br>"}</div>`).join("") : "<div><br></div>"}${sig}<br>${quoteHtml(m, mode)}`,
    threadId: fwd ? undefined : m.threadId,
    inReplyTo: fwd ? undefined : m.messageId,
    references: fwd ? undefined : [m.references, m.messageId].filter(Boolean).join(" "),
    forwardOf: fwd && m.attachments?.length ? { messageId: m.id, attachments: m.attachments } : undefined,
  };
}

export function stripQuoted(text, max = 2000) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1] || "";
    if (/^\s*On .{0,300}wrote:\s*$/i.test(l)) break;
    if (/^\s*On .{0,200}$/i.test(l) && /wrote:\s*$/i.test(next) && !/^\s*On /i.test(next)) break;
    if (/^\s*-{2,}\s*(Original Message|Forwarded message)/i.test(l)) break;
    if (/^\s*_{8,}\s*$/.test(l)) break;
    if (/^\s*From:\s.+/i.test(l) && /^\s*(Sent|Date|To):\s/i.test(next)) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

const icsDate = (v, params = "") => {
  const m = String(v || "").match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (!h) return { allDay: true, date: `${y}-${mo}-${d}` };
  if (z) return { iso: `${y}-${mo}-${d}T${h}:${mi}:00Z` };
  const tz = (String(params).match(/TZID=([^;:]+)/) || [])[1] || null;
  return { local: `${y}-${mo}-${d}T${h}:${mi}`, tz };
};

export function parseIcs(text) {
  const raw = String(text || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  if (!/BEGIN:VEVENT/.test(raw)) return null;
  const top = raw.split("BEGIN:VEVENT")[0];
  const ev = raw.split("BEGIN:VEVENT")[1].split("END:VEVENT")[0];
  const field = (block, key) => {
    const m = block.match(new RegExp(`^${key}((?:;[^:\\n]*)?):(.*)$`, "m"));
    return m ? { params: m[1] || "", value: m[2].trim() } : null;
  };
  const unescape = (s) => String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
  const start = field(ev, "DTSTART"), end = field(ev, "DTEND"), org = field(ev, "ORGANIZER");
  return {
    method: (field(top, "METHOD")?.value || "REQUEST").toUpperCase(),
    uid: field(ev, "UID")?.value || null,
    summary: unescape(field(ev, "SUMMARY")?.value),
    location: unescape(field(ev, "LOCATION")?.value),
    start: start ? icsDate(start.value, start.params) : null,
    end: end ? icsDate(end.value, end.params) : null,
    organizer: org ? (org.value.replace(/^mailto:/i, "") || null) : null,
  };
}

export function inviteWhen(inv) {
  const fmt = (p) => {
    if (!p) return "";
    if (p.allDay) return new Date(p.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    if (p.iso) return new Date(p.iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return `${new Date(p.local).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${p.tz ? ` (${p.tz})` : ""}`;
  };
  return [fmt(inv?.start), inv?.end && !inv.end.allDay ? fmt(inv.end).replace(/^.*, /, "") : ""].filter(Boolean).join(" – ");
}

const NOISE_CATEGORIES = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS"];
const ROBOT = /(^|[._+-])(no-?reply|do-?not-?reply|donotreply|notifications?|mailer-daemon|postmaster|bounces?|alerts?|news(letter)?|marketing)([._+-]|@)/i;

export function isNoise({ labelIds = [], from = "", listUnsubscribe = "", precedence = "", autoSubmitted = "", known = false, document = false } = {}) {
  if (document) return false;
  if (labelIds.some((l) => NOISE_CATEGORIES.includes(l))) return true;
  const addr = (parseAddresses(from)[0] || {}).email || "";
  if (ROBOT.test(addr)) return true;
  if (/^auto-/i.test(String(autoSubmitted).trim())) return true;
  if (/^(bulk|list|junk)$/i.test(String(precedence).trim())) return true;
  if (labelIds.includes("CATEGORY_UPDATES") && (listUnsubscribe || !known)) return true;
  return false;
}

const DOC_WORDS = /\b(invoices?|inv\s*#|sales\s+orders?|order\s+confirmation|pro-?\s?forma|quotes?|quotations?|estimates?|statements?|purchase\s+orders?|credit\s+memos?|bills?|remittance)\b/i;
export function vendorDocument({ subject = "", attachments } = {}, vendor = null) {
  if (!vendor || !DOC_WORDS.test(String(subject || ""))) return false;
  if (!Array.isArray(attachments)) return true;
  return attachments.some((a) => /pdf/i.test(a?.mimeType || "") || /\.pdf$/i.test(a?.filename || ""));
}

export const TURN = {
  us:   { label: "Waiting on you", short: "You", tone: "rose" },
  them: { label: "Waiting on them", short: "Them", tone: "amber" },
  none: { label: "Nothing open", short: "—", tone: null },
};

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export function parseSummary(text, banned = []) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j;
  try { j = JSON.parse(m[0]); } catch { return null; }
  if (!j || !TURN[j.whose_turn]) return null;
  const asks = Array.isArray(j.open_asks) ? j.open_asks : [];
  const promised = Array.isArray(j.promised) ? j.promised : [];
  const safe = (s, n) => redact(clip(s, n), banned);
  const shipping = parseShipping(j.shipping, banned);
  return {
    whose_turn: j.whose_turn,
    last_said: safe(j.last_said, 200),
    open_asks: asks.filter((a) => a && a.what && (a.by === "us" || a.by === "them")).slice(0, 6).map((a) => ({ by: a.by, what: safe(a.what, 120) })),
    promised: promised.filter((p) => p && p.what).slice(0, 4).map((p) => ({ who: safe(p.who, 60), what: safe(p.what, 120), by_date: /^\d{4}-\d{2}-\d{2}$/.test(p.by_date || "") ? p.by_date : null })),
    tasks: parseTasks(j.tasks, banned),
    ...(shipping ? { shipping } : {}),
  };
}

const SHIP_STATUS = new Set(["none", "scheduled", "shipped", "delivered"]);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
export function parseShipping(x, banned = []) {
  if (!x || typeof x !== "object") return null;
  const status = SHIP_STATUS.has(x.status) ? x.status : "none";
  const tn = clip(x.tracking_number, 40).replace(/\s+/g, "");
  const out = {
    status,
    ship_date: ISO_DAY.test(x.ship_date || "") ? x.ship_date : "",
    eta: ISO_DAY.test(x.eta || "") ? x.eta : "",
    carrier: clip(x.carrier, 40),
    tracking_number: tn && !(banned || []).some((b) => String(b).replace(/\D/g, "") === tn.replace(/\D/g, "")) ? tn : "",
    po_ref: clip(x.po_ref, 30),
  };
  return status === "none" && !out.eta && !out.ship_date && !out.tracking_number ? null : out;
}

const CLOSER = /\b(thanks?|thank you|cheers|wonderful|amazing|great|perfect|awesome|sounds good|got it|understood|appreciate|will do|noted|have a (great|good|nice))\b/i;
export function isCloser(text, { attachments = 0 } = {}) {
  const body = [];
  for (const l of String(text || "").split("\n")) {
    if (/^\s*--\s*$/.test(l) || /^\s*(hendra|dylan)(\s+(garner|sutton))?\s*[,|·-]?.*$/i.test(l) && l.trim().length < 60) break;
    body.push(l);
  }
  const t = body.join(" ").replace(/\s+/g, " ").trim();
  if (!t || attachments > 0 || t.length > 160 || t.includes("?")) return false;
  if (/\b(standing by|waiting|wait for|look(ing)? forward|let (me|us) know|please|when you|once you|send|confirm|pricing|quote|invoice|tracking)\b/i.test(t)) return false;
  return CLOSER.test(t);
}

export const turnFromLastWord = (lastFromUs) => (lastFromUs ? "them" : "us");

export const BOARD_QUIET_DAYS = 14;
export function boardCloses(rows, { now = Date.now(), newestByVendor = {} } = {}) {
  const out = [];
  const day = 86400000;
  for (const r of rows || []) {
    if (!r || r.status !== "open" || !r.thread_id) continue;
    const t = new Date(r.last_message_at || 0).getTime();
    if (!t) continue;
    const newer = r.vendor_id ? newestByVendor[r.vendor_id] : null;
    if (newer && newer.thread_id !== r.thread_id && new Date(newer.at || 0).getTime() > t) {
      out.push({ thread_id: r.thread_id, reason: `${r.vendor_name || "This vendor"} has a newer conversation` });
      continue;
    }
    if (r.whose_turn !== "them" && now - t > BOARD_QUIET_DAYS * day) {
      out.push({ thread_id: r.thread_id, reason: `No new email in ${BOARD_QUIET_DAYS} days` });
    }
  }
  return out;
}

export function newestByVendor(rows) {
  const out = {};
  for (const r of rows || []) {
    if (!r?.vendor_id || r.status === "noise" || !r.last_message_at) continue;
    const cur = out[r.vendor_id];
    if (!cur || new Date(r.last_message_at) > new Date(cur.at)) out[r.vendor_id] = { thread_id: r.thread_id, at: r.last_message_at };
  }
  return out;
}

export function sortBoard(rows) {
  const rank = { us: 0, them: 1, none: 2 };
  return [...(rows || [])].sort((a, b) => {
    const r = (rank[a.whose_turn] ?? 2) - (rank[b.whose_turn] ?? 2);
    if (r) return r;
    const ta = new Date(a.last_message_at || 0).getTime(), tb = new Date(b.last_message_at || 0).getTime();
    return a.whose_turn === "none" ? tb - ta : ta - tb;
  });
}

export function ageText(when, now = Date.now()) {
  const t = new Date(when || 0).getTime();
  if (!t) return "";
  const h = (now - t) / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 24) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} d`;
}

export const ageTone = (when, now = Date.now()) => {
  const d = (now - new Date(when || 0).getTime()) / 86400000;
  return d > 3 ? "rose" : d > 1 ? "amber" : null;
};

export const listDate = (ms, now = Date.now()) => {
  const d = new Date(ms), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const snippetText = (s) => String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] === "#") {
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  }
  return ENTITIES[e.toLowerCase()] ?? all;
});

export const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
