
const C = require("../../../src/lib/contacts.js");
const L = require("../../../src/lib/mailbox.js");
const { paced, mapLimit } = require("./gmail-pace.js");
const { putSetting } = require("./calendar.js");

const KEY = (account) => `mail_contacts_${account}`;
const SEEN = (account) => `mail_contacts_sent_seen_${account}`;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

async function readBook(sb, account) {
  const { data } = await sb.from("settings").select("value").eq("key", KEY(account)).maybeSingle();
  if (data?.value == null) return null;
  try { return JSON.parse(data.value) || {}; } catch { return {}; }
}

async function rememberPeople(sb, account, people) {
  try {
    const book = (await readBook(sb, account)) || {};
    await putSetting(sb, KEY(account), JSON.stringify(C.remember(book, people)));
  } catch {  }
}

async function sentTo(gmail, q, max) {
  const people = [];
  try {
    const { data } = await paced(() => gmail.users.messages.list({ userId: "me", q, maxResults: max, fields: "messages(id)" }));
    await mapLimit(data.messages || [], 5, async (m) => {
      try {
        const { data: msg } = await paced(() => gmail.users.messages.get({ userId: "me", id: m.id, format: "metadata", metadataHeaders: ["To", "Cc"] }));
        for (const h of msg.payload?.headers || []) people.push(...L.parseAddresses(h.value));
      } catch {  }
    });
  } catch {  }
  return people;
}

async function seed(gmail, cal) {
  const people = await sentTo(gmail, "in:sent newer_than:180d", 60);
  try {
    const { data } = await cal.events.list({ calendarId: "primary", timeMin: new Date(Date.now() - 365 * 86400000).toISOString(), timeMax: new Date().toISOString(), singleEvents: true, maxResults: 250, fields: "items(attendees(email,displayName,self))" });
    for (const e of data.items || []) for (const a of e.attendees || []) if (!a.self) people.push({ email: a.email, name: a.displayName || "" });
  } catch {  }
  return C.remember({}, people);
}

async function contacts(sb, { account, gmail, cal, mine }) {
  let book = await readBook(sb, account);
  const { data: seen } = await sb.from("settings").select("value").eq("key", SEEN(account)).maybeSingle();
  if (book == null) {
    book = await seed(gmail, cal);
    await putSetting(sb, KEY(account), JSON.stringify(book)).catch(() => {});
    await putSetting(sb, SEEN(account), String(Date.now())).catch(() => {});
  } else {
    const after = C.sentSince(seen?.value);
    if (after != null) {
      const people = await sentTo(gmail, `in:sent after:${after}`, 40);
      if (people.length) { book = C.remember(book, people); await putSetting(sb, KEY(account), JSON.stringify(book)).catch(() => {}); }
      await putSetting(sb, SEEN(account), String(Date.now())).catch(() => {});
    }
  }
  const [{ data: threads }, { data: cards }] = await Promise.all([
    sb.from("mail_threads").select("counterpart_email,counterpart_name,last_message_at").eq("account", account).neq("status", "noise").limit(1000),
    sb.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
  ]);
  const vendors = [];
  try {
    for (const s of JSON.parse(cards?.tasks || "{}").suppliers || []) {
      if (s.active === false || /inactive/i.test(s.status || "")) continue;
      for (const e of new Set((JSON.stringify(s).match(EMAIL_RE) || []).map((x) => x.toLowerCase()))) vendors.push({ email: e, name: s.name || "" });
    }
  } catch {  }
  return C.buildBook({ book, threads: threads || [], vendors, mine }).slice(0, 800).map(({ email, name }) => ({ email, name }));
}

module.exports = { contacts, rememberPeople };
