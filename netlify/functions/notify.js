
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");

const SLACK_IDS = { hendra: "SLACK_ID_HENDRA", dylan: "SLACK_ID_DYLAN" };
const mentionFor = (target) =>
  (target === "both" ? ["dylan", "hendra"] : [target]).map((t) => SLACK_IDS[t]).filter(Boolean).map((id) => `<@${id}>`).join(" ");
exports.mentionFor = mentionFor;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST")   return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return resp(400, { error: "Invalid JSON" }); }

  const { target_user, source_user, type, title, body: text, link, payload } = body;
  if (!target_user || !type) return resp(400, { error: "target_user and type are required" });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, SLACK_WEBHOOK_URL, SLACK_WEBHOOK_TASKS, URL: SITE_URL } = process.env;
  const webhook = type === "task_work" || type === "content_handoff" ? SLACK_WEBHOOK_TASKS : SLACK_WEBHOOK_URL;
  const siteUrl = SITE_URL || "https://tenplus-gtm.netlify.app";
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Supabase env vars missing" });

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  const targets = target_user === "both" ? ["dylan", "hendra"] : [target_user];
  const rows = targets.map((t) => ({
    target_user: t,
    source_user: source_user || null,
    type,
    title:   title || null,
    body:    text  || null,
    link:    link  || null,
    payload: payload || null,
  }));
  const { error: insErr } = await supabase.from("notifications").insert(rows);
  if (insErr) return resp(500, { error: "Could not save notification", detail: insErr.message });

  let slack = { ok: false, skipped: true };
  if (webhook) {
    const targetLabel = target_user === "both" ? "Dylan + Hendra" : target_user.charAt(0).toUpperCase() + target_user.slice(1);
    const from = source_user ? source_user.charAt(0).toUpperCase() + source_user.slice(1) : "Someone";
    const pieceId = payload?.piece_id;
    const taskId = payload?.task_id;
    const cardUrl = pieceId ? `${siteUrl}/?card=${pieceId}` : (taskId ? `${siteUrl}/?task=${encodeURIComponent(taskId)}` : null);
    const lines = [
      `*${title || "TenPlus notification"}*`,
      text || null,
      cardUrl ? `<${cardUrl}|${taskId && !pieceId ? "Open the task" : "Open card in dashboard"} →>` : (link ? `_${link}_` : null),
      `— from ${from}, for ${mentionFor(target_user) || targetLabel}`,
    ].filter(Boolean);
    try {
      const r = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: lines.join("\n") }),
      });
      slack = { ok: r.ok, status: r.status };
    } catch (err) {
      slack = { ok: false, error: err.message };
    }
  }

  return resp(200, { inserted: rows.length, slack });
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
