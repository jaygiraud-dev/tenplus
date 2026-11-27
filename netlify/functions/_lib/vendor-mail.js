
const PERSONAL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com",
  "icloud.com", "me.com", "aol.com", "protonmail.com", "proton.me", "msn.com",
]);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const domainOf = (email) => String(email || "").toLowerCase().split("@")[1] || "";
const siteDomain = (url) => {
  const m = String(url || "").toLowerCase().trim().match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/);
  return m ? m[1] : "";
};

function vendorAddressBook(suppliers = [], { retired = false } = {}) {
  const addresses = new Map();
  const domains = new Map();
  for (const s of suppliers || []) {
    if (!s || !s.id || isInactive(s) !== retired) continue;
    const who = { id: s.id, name: s.name || s.id };
    const emails = [...new Set((JSON.stringify(s).match(EMAIL_RE) || []).map((e) => e.toLowerCase()))];
    for (const e of emails) {
      addresses.set(e, who);
      const d = domainOf(e);
      if (d && !PERSONAL_DOMAINS.has(d) && !domains.has(d)) domains.set(d, who);
    }
    const web = siteDomain(s.website);
    if (web && !PERSONAL_DOMAINS.has(web) && !domains.has(web)) domains.set(web, who);
  }
  return { addresses, domains };
}

const isInactive = (s) => s.inactive === true || s.inactive === "true" || s.sourcing === "ruled_out";

function retiredAddressBook(suppliers = []) {
  const active = vendorAddressBook(suppliers);
  const book = vendorAddressBook(suppliers, { retired: true });
  for (const k of [...book.addresses.keys()]) if (active.addresses.has(k)) book.addresses.delete(k);
  for (const k of [...book.domains.keys()]) if (active.domains.has(k)) book.domains.delete(k);
  return book;
}

function vendorQuery(book, afterSec) {
  const terms = [...book.domains.keys()];
  for (const [addr] of book.addresses) if (PERSONAL_DOMAINS.has(domainOf(addr))) terms.push(addr);
  if (!terms.length) return null;
  return `from:(${terms.join(" OR ")}) after:${Math.floor(afterSec)} -in:sent -in:chats -in:spam -in:trash`;
}

function matchSupplier(fromHeader, book) {
  const addr = (String(fromHeader || "").match(EMAIL_RE) || [""])[0].toLowerCase();
  if (!addr) return null;
  if (book.addresses.has(addr)) return book.addresses.get(addr);
  let d = domainOf(addr);
  while (d && d.includes(".")) {
    if (!PERSONAL_DOMAINS.has(d) && book.domains.has(d)) return book.domains.get(d);
    d = d.slice(d.indexOf(".") + 1);
  }
  return null;
}

function htmlToText(html) {
  return String(html || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"');
}

const QUOTE_MARKERS = [
  /^On .{4,200}wrote:\s*$/m,
  /^-{2,}\s*Original Message\s*-{2,}/mi,
  /^-{5,}\s*Forwarded message/mi,
  /^From:\s.+\n(?:Sent|Date):\s.+/mi,
  /^_{10,}\s*$/m,
];
function cleanBody(text, max = 4000) {
  let t = String(text || "").replace(/\r\n?/g, "\n");
  let cut = t.length;
  for (const re of QUOTE_MARKERS) { const m = t.match(re); if (m && m.index > 0 && m.index < cut) cut = m.index; }
  t = t.slice(0, cut)
    .split("\n").filter((l) => !/^\s*>/.test(l)).join("\n")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > max ? t.slice(0, max).trimEnd() + " …" : t;
}

function readPayload(payload) {
  let plain = "", html = "";
  const files = [];
  const dec = (b64) => Buffer.from(String(b64 || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const walk = (p) => {
    if (!p) return;
    if (p.filename) files.push(p.filename);
    else if (p.mimeType === "text/plain" && p.body?.data && !plain) plain = dec(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = dec(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  return { text: plain || htmlToText(html), attachments: files };
}

module.exports = {
  retiredAddressBook, vendorAddressBook, vendorQuery, matchSupplier, cleanBody, htmlToText, readPayload, PERSONAL_DOMAINS };
