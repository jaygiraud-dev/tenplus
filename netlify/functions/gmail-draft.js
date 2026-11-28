
const { google } = require("googleapis");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const { collectVendorForms, formsNote } = require("./_lib/vendor-forms");
const { b64url, toMime } = require("./_lib/gmail-mime");

const MAX_DRAFTS = 50;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST")    return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event, { allowServiceKey: true });
  if (!user) return resp(401, { error: "Not signed in" });

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return resp(500, { error: "Google OAuth env vars missing" });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY)     return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }

  const account = body.account === "dylan" ? "dylan" : "hendra";
  const drafts  = Array.isArray(body.drafts) ? body.drafts : [];
  if (!drafts.length)               return resp(400, { error: "drafts[] required" });
  if (drafts.length > MAX_DRAFTS)   return resp(400, { error: `Too many drafts (${drafts.length}); max ${MAX_DRAFTS}` });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { data: row } = await supabase.from("settings").select("value")
    .eq("key", `gmail_refresh_token_${account}`).maybeSingle();
  const refreshToken = row?.value;
  if (!refreshToken) return resp(400, { error: `No Gmail connection for ${account}. Connect via Payables → Connect Gmail.` });

  const { data: emailRow } = await supabase.from("settings").select("value")
    .eq("key", `gmail_email_${account}`).maybeSingle();
  const from = emailRow?.value || null;

  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: refreshToken });
  const gmail = google.gmail({ version: "v1", auth: oauth });
  let drive;
  const driveClient = () => (drive === undefined ? (drive = typeof google.drive === "function" ? google.drive({ version: "v3", auth: oauth }) : null) : drive);

  const results = [];
  for (const d of drafts) {
    const to = String(d.to || "").trim();
    if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      results.push({ to, ok: false, error: "Missing or malformed recipient" });
      continue;
    }
    try {
      let attachments = Array.isArray(d.attachments) ? d.attachments : [];
      let bodyText = d.body;
      let forms = null;
      if (d.vendor_forms?.supplier_id) {
        try { forms = await collectVendorForms({ supabase, drive: driveClient(), supplierId: d.vendor_forms.supplier_id }); }
        catch (e) { forms = { attachments: [], attached: [], skipped: [{ title: "Vendor forms", reason: e.message || String(e) }] }; }
        if (forms.attachments.length) {
          attachments = [...attachments, ...forms.attachments];
          bodyText = `${String(bodyText || "").replace(/\s+$/, "")}\n\n${formsNote(forms.attached)}`;
        }
      }
      const mime = toMime({ to, from, cc: d.cc, bcc: d.bcc, subject: d.subject, body: bodyText, html: d.html, attachments,
        inReplyTo: d.in_reply_to, references: d.references || d.in_reply_to });
      const thread = d.thread_id ? { threadId: String(d.thread_id) } : {};
      const big = Buffer.byteLength(mime, "utf8") > 4 * 1024 * 1024;
      const args = big
        ? { userId: "me", requestBody: { message: thread }, media: { mimeType: "message/rfc822", body: mime } }
        : { userId: "me", requestBody: { message: { raw: b64url(mime), ...thread } } };
      const { data } = d.draft_id
        ? await gmail.users.drafts.update({ ...args, id: d.draft_id })
        : await gmail.users.drafts.create(args);
      results.push({ to, ok: true, draft_id: data.id, message_id: data.message?.id, replaced: !!d.draft_id,
        ...(forms ? { attached: forms.attached, forms_skipped: forms.skipped } : {}) });
    } catch (err) {
      const msg = err?.errors?.[0]?.message || err?.message || String(err);
      const hint = /insufficient|scope|forbidden|permission/i.test(msg)
        ? " — the stored token predates the gmail.compose scope; reconnect via Payables → Connect Gmail"
        : "";
      results.push({ to, ok: false, error: msg + hint });
    }
  }

  const created = results.filter(r => r.ok).length;
  return resp(200, { account, from, created, failed: results.length - created, results });
};

function resp(status, payload) {
  return {
    statusCode: status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  };
}
