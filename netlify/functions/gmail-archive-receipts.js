
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const { INVOICE_QUERY } = require("./_lib/receipt-search");

const MODIFY_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const DEFAULT_DAYS = 120;
const MAX_LISTED = 2000;
const MAX_DETAILED = 80;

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
  const dryRun = body.dry_run !== false;
  const days = Number(body.days) > 0 ? Math.min(Number(body.days), 730) : DEFAULT_DAYS;

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { data: rows } = await supabase.from("settings").select("key, value")
    .in("key", [`gmail_refresh_token_${account}`, `gmail_email_${account}`, `gmail_scopes_${account}`]);
  const s = {}; (rows || []).forEach((r) => { s[r.key] = r.value; });
  const refreshToken = s[`gmail_refresh_token_${account}`];
  if (!refreshToken) return resp(400, { error: `No Gmail connection for ${account}. Connect Google from the profile menu.` });
  const scopes = String(s[`gmail_scopes_${account}`] || "").split(/\s+/).filter(Boolean);
  const canArchive = scopes.length ? scopes.includes(MODIFY_SCOPE) : null;

  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: refreshToken });
  const gmail = google.gmail({ version: "v1", auth: oauth });

  const after = Math.floor((Date.now() - days * 86400000) / 1000);
  const listIds = async (q) => {
    const ids = [];
    let pageToken;
    do {
      const r = await gmail.users.messages.list({ userId: "me", q, maxResults: 500, pageToken });
      (r.data.messages || []).forEach((m) => ids.push(m.id));
      pageToken = r.data.nextPageToken;
    } while (pageToken && ids.length < MAX_LISTED);
    return ids;
  };

  try {
    const unread = await listIds(`in:inbox is:unread after:${after}`);
    const receiptLike = new Set(await listIds(`in:inbox is:unread (${INVOICE_QUERY}) after:${after}`));

    const booked = new Map();
    const seen = new Set();
    for (let i = 0; i < unread.length; i += 100) {
      const slice = unread.slice(i, i + 100);
      const [{ data: rec }, { data: sc }] = await Promise.all([
        supabase.from("receipts").select("gmail_message_id, vendor, amount, currency, date, status, type").in("gmail_message_id", slice),
        supabase.from("scanned_emails").select("gmail_message_id").in("gmail_message_id", slice),
      ]);
      (rec || []).forEach((r) => booked.set(r.gmail_message_id, r));
      (sc || []).forEach((r) => seen.add(r.gmail_message_id));
    }

    const bookedIds = unread.filter((id) => booked.has(id));
    const unbookedIds = unread.filter((id) => receiptLike.has(id) && !booked.has(id));

    const detail = async (id) => {
      const { data } = await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["From", "Subject", "Date"] });
      const h = Object.fromEntries((data.payload?.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
      return { id, thread_id: data.threadId, from: h.from || "", subject: h.subject || "", date: h.date || "", scanned: seen.has(id) };
    };
    const unbooked = [];
    const toDetail = unbookedIds.slice(0, MAX_DETAILED);
    for (let i = 0; i < toDetail.length; i += 10) {
      unbooked.push(...await Promise.all(toDetail.slice(i, i + 10).map(detail)));
    }

    const report = {
      account, email: s[`gmail_email_${account}`] || null, window_days: days, dry_run: dryRun,
      unread_total: unread.length,
      booked: bookedIds.map((id) => ({ id, ...pick(booked.get(id)) })),
      unbooked: {
        seen: unbooked.filter((m) => m.scanned),
        unscanned: unbooked.filter((m) => !m.scanned),
        total: unbookedIds.length,
        truncated: unbookedIds.length > MAX_DETAILED,
      },
      can_archive: canArchive,
      archived: 0,
    };
    if (dryRun) return resp(200, report);

    if (canArchive === false) {
      return resp(409, { ...report, error: `Archiving needs Gmail's "modify" permission, which ${account}'s connection predates. Reconnect Google from the profile menu (one consent) and run this again. Nothing was changed.` });
    }
    for (let i = 0; i < bookedIds.length; i += 1000) {
      await gmail.users.messages.batchModify({
        userId: "me",
        requestBody: { ids: bookedIds.slice(i, i + 1000), removeLabelIds: ["INBOX", "UNREAD"] },
      });
    }
    report.archived = bookedIds.length;
    return resp(200, report);
  } catch (err) {
    const msg = err?.errors?.[0]?.message || err?.message || String(err);
    const scopeProblem = /insufficient|scope|forbidden|permission/i.test(msg);
    return resp(scopeProblem ? 409 : 502, {
      error: scopeProblem
        ? `Gmail refused: ${msg}. Reconnect Google from the profile menu so the token carries the "modify" permission, then run this again.`
        : `Gmail archive failed: ${msg}`,
    });
  }
};

const pick = (r) => r ? { vendor: r.vendor, amount: r.amount, currency: r.currency, date: r.date, status: r.status, type: r.type } : {};

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}
