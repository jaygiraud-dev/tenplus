const { google } = require("googleapis");

async function gmailFor(sb, account = "hendra") {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error("Google OAuth env vars missing");
  const token = (await sb.from("settings").select("value").eq("key", `gmail_refresh_token_${account}`).maybeSingle()).data?.value;
  if (!token) throw new Error(`No Gmail connection for ${account} — connect it from the profile menu`);
  const from = (await sb.from("settings").select("value").eq("key", `gmail_email_${account}`).maybeSingle()).data?.value || null;
  const oauth = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth.setCredentials({ refresh_token: token });
  return { gmail: google.gmail({ version: "v1", auth: oauth }), from, auth: oauth };
}

function plainText(payload) {
  const parts = [];
  const walk = (pt) => { if (!pt) return; parts.push(pt); for (const c of pt.parts || []) walk(c); };
  walk(payload);
  const dec = (pt) => Buffer.from(String(pt?.body?.data || ""), "base64url").toString("utf8");
  const plain = parts.find((pt) => pt.mimeType === "text/plain" && pt.body?.data);
  if (plain) return dec(plain);
  const html = parts.find((pt) => pt.mimeType === "text/html" && pt.body?.data);
  return html ? dec(html).replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&") : "";
}

const MAIL_ACCOUNTS = ["hendra", "dylan"];
async function accountFor(sb, user) {
  const email = String(user?.email || "").toLowerCase();
  if (!email) return null;
  const { data } = await sb.from("settings").select("key,value").in("key", MAIL_ACCOUNTS.map((a) => `gmail_email_${a}`));
  const row = (data || []).find((r) => String(r.value || "").toLowerCase() === email);
  return row ? row.key.replace("gmail_email_", "") : null;
}

module.exports = { gmailFor, plainText, accountFor, MAIL_ACCOUNTS };
