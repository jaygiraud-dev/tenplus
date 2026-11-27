
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const { vendorAddressBook, vendorQuery, matchSupplier, cleanBody, readPayload } = require("./_lib/vendor-mail");

const FIRST_LOOKBACK_MS = 2 * 86400000;
const MAX_DEFAULT = 20;
const MAX_CAP = 40;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event, { allowServiceKey: true });
  if (!user) return resp(401, { error: "Not signed in" });

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return resp(500, { error: "Google OAuth env vars missing" });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Supabase env vars missing" });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }
  const account = body.account === "dylan" ? "dylan" : "hendra";
  const ackKey = `vendor_mail_ack_ts_${account}`;
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  const { data: rows } = await supabase.from("settings").select("key, value")
    .in("key", [`gmail_refresh_token_${account}`, `gmail_email_${account}`, ackKey]);
  const s = {}; (rows || []).forEach((r) => { s[r.key] = r.value; });
  const acked = Number(s[ackKey]) || 0;

  if (body.ack_ts != null) {
    const ts = Number(body.ack_ts);
    if (!Number.isFinite(ts) || ts <= 0 || ts > Date.now() + 60000) return resp(400, { error: "ack_ts must be a past time in ms" });
    const next = Math.max(acked, ts);
    const { error } = await supabase.from("settings").upsert({ key: ackKey, value: String(next) }, { onConflict: "key" });
    if (error) return resp(500, { error: `Could not save the watermark: ${error.message}` });
    return resp(200, { ok: true, account, acked_through: new Date(next).toISOString() });
  }

  const refreshToken = s[`gmail_refresh_token_${account}`];
  if (!refreshToken) return resp(400, { error: `No Gmail connection for ${account}. Connect Google from the profile menu.` });
  const mailbox = s[`gmail_email_${account}`] || null;

  const { data: doc } = await supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle();
  let suppliers = [];
  try { suppliers = JSON.parse(doc?.tasks || "{}").suppliers || []; } catch {  }
  const book = vendorAddressBook(suppliers);

  const since = body.since ? Date.parse(body.since) : (acked || Date.now() - FIRST_LOOKBACK_MS);
  if (!Number.isFinite(since)) return resp(400, { error: "since must be an ISO date" });
  const q = vendorQuery(book, since / 1000);
  if (!q) return resp(200, { account, mailbox, messages: [], more: false, note: "No vendor addresses on the Vendors cards." });
  const max = Math.min(Math.max(Number(body.max) || MAX_DEFAULT, 1), MAX_CAP);

  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: refreshToken });
  const gmail = google.gmail({ version: "v1", auth: oauth });

  try {
    const ids = [];
    let pageToken;
    do {
      const r = await gmail.users.messages.list({ userId: "me", q, maxResults: 100, pageToken });
      (r.data.messages || []).forEach((m) => ids.push(m.id));
      pageToken = r.data.nextPageToken;
    } while (pageToken && ids.length < 200);

    const read = async (id) => {
      const { data } = await gmail.users.messages.get({ userId: "me", id, format: "full" });
      const h = Object.fromEntries((data.payload?.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
      const { text, attachments } = readPayload(data.payload);
      const who = matchSupplier(h.from, book);
      return {
        id, thread_id: data.threadId, ts: Number(data.internalDate) || 0,
        date: h.date || "", from: h.from || "", to: h.to || "", cc: h.cc || "", subject: h.subject || "",
        supplier_id: who?.id || null, supplier_name: who?.name || null,
        attachments, body: cleanBody(text), snippet: data.snippet || "",
        gmail_link: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(mailbox || "")}#all/${data.threadId}`,
      };
    };
    const all = [];
    for (let i = 0; i < ids.length; i += 10) all.push(...await Promise.all(ids.slice(i, i + 10).map(read)));
    const fresh = all.filter((m) => m.ts > since && m.supplier_id).sort((a, b) => a.ts - b.ts);
    const messages = fresh.slice(0, max);
    return resp(200, {
      account, mailbox, since: new Date(since).toISOString(),
      messages, more: fresh.length > messages.length,
      ack_ts: messages.length ? messages[messages.length - 1].ts : null,
    });
  } catch (err) {
    const msg = err?.errors?.[0]?.message || err?.message || String(err);
    return resp(/insufficient|scope|forbidden|permission|invalid_grant/i.test(msg) ? 409 : 502,
      { error: `Gmail refused: ${msg}. If this says invalid_grant or scope, reconnect Google from the OS profile menu.` });
  }
};

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}
