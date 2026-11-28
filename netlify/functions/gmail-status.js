
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "GET" && event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  if (event.httpMethod === "POST") {
    let body;
    try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }
    if (body.action === "disconnect" && (body.account === "hendra" || body.account === "dylan")) {
      const keys = [
        `gmail_refresh_token_${body.account}`,
        `gmail_email_${body.account}`,
        `gmail_connected_at_${body.account}`,
        `gmail_scopes_${body.account}`,
      ];
      const { error } = await supabase.from("settings").delete().in("key", keys);
      if (error) return resp(500, { error: error.message });
      return resp(200, { ok: true, account: body.account });
    }
    return resp(400, { error: "Unknown action" });
  }

  const { data } = await supabase.from("settings").select("key, value").in("key", [
    "gmail_refresh_token_hendra", "gmail_email_hendra", "gmail_connected_at_hendra", "gmail_scopes_hendra",
    "gmail_refresh_token_dylan", "gmail_email_dylan", "gmail_connected_at_dylan", "gmail_scopes_dylan",
    "last_inbox_scan_at",
  ]);
  const s = {};
  (data || []).forEach((r) => { s[r.key] = r.value; });

  const NEEDED = {
    drafting:  "https://www.googleapis.com/auth/gmail.compose",
    inbox:     "https://www.googleapis.com/auth/gmail.readonly",
    archiving: "https://www.googleapis.com/auth/gmail.modify",
    drive:     "https://www.googleapis.com/auth/drive",
    calendar:  "https://www.googleapis.com/auth/calendar.events",
    calendars: "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  };
  const grants = (who) => {
    const raw = s[`gmail_scopes_${who}`];
    if (!s[`gmail_refresh_token_${who}`]) return null;
    if (!raw) return { known: false };
    const have = raw.split(/\s+/);
    const missing = Object.entries(NEEDED).filter(([, sc]) => !have.includes(sc)).map(([k]) => k);
    return { known: true, missing };
  };

  return resp(200, {
    hendra:   { connected: !!s.gmail_refresh_token_hendra,   email: s.gmail_email_hendra   || null, connected_at: s.gmail_connected_at_hendra   || null, scopes: grants("hendra") },
    dylan: { connected: !!s.gmail_refresh_token_dylan, email: s.gmail_email_dylan || null, connected_at: s.gmail_connected_at_dylan || null, scopes: grants("dylan") },
    last_scan_at: s.last_inbox_scan_at || null,
    google_client_id: process.env.GOOGLE_CLIENT_ID || null,
  });
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
