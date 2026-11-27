
const { createClient } = require("@supabase/supabase-js");

const ACCEPTED_STATES = new Set(["hendra", "dylan"]);

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return resp(400, { error: "Invalid JSON" }); }

  const { code, state } = body;
  if (!code || !state) return resp(400, { error: "Missing code or state" });
  if (!ACCEPTED_STATES.has(state)) return resp(400, { error: `Unknown state '${state}'` });

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_KEY, URL: SITE_URL } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return resp(500, { error: "Google OAuth env vars not configured" });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY)      return resp(500, { error: "Supabase service env vars not configured" });

  const redirectUri = `${SITE_URL || "https://tenplus-gtm.netlify.app"}/auth/callback`;

  let tokenJson;
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    tokenJson = await tokenRes.json();
    if (!tokenRes.ok) return resp(502, { error: "Token exchange failed", detail: tokenJson });
  } catch (err) {
    return resp(502, { error: "Token exchange network error", detail: err.message });
  }

  if (!tokenJson.refresh_token) {
    return resp(400, {
      error: "No refresh_token returned. The user has already granted access — revoke at https://myaccount.google.com/permissions and retry with prompt=consent.",
    });
  }

  let connectedEmail = null;
  let lookupError = null;
  try {
    const profRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (profRes.ok) {
      connectedEmail = (await profRes.json()).emailAddress || null;
    } else {
      lookupError = `gmail profile ${profRes.status}`;
    }
  } catch (err) { lookupError = err.message; }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  if (!connectedEmail) {
    const { data: prev } = await supabase.from("settings").select("value")
      .eq("key", `gmail_email_${state}`).maybeSingle();
    connectedEmail = prev?.value || null;
  }

  const records = [
    { key: `gmail_refresh_token_${state}`, value: tokenJson.refresh_token },
    { key: `gmail_email_${state}`,         value: connectedEmail || "" },
    { key: `gmail_connected_at_${state}`,  value: new Date().toISOString() },
    { key: `gmail_scopes_${state}`,        value: tokenJson.scope || "" },
  ];
  const { error } = await supabase.from("settings").upsert(records, { onConflict: "key" });
  if (error) return resp(500, { error: "Could not persist refresh token", detail: error.message });

  return resp(200, { ok: true, state, email: connectedEmail, scopes: tokenJson.scope || null, email_lookup_error: lookupError });
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
