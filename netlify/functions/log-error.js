const { createClient } = require("@supabase/supabase-js");

const RATE_LIMIT = new Map();
const MAX_PER_IP = 20;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return cors(204, "");
  if (event.httpMethod !== "POST")    return cors(405, { error: "Method not allowed" });

  const ip = event.headers["x-forwarded-for"]?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  let rl = RATE_LIMIT.get(ip);
  if (!rl || now > rl.resetAt) { rl = { count: 0, resetAt: now + 5 * 60 * 1000 }; RATE_LIMIT.set(ip, rl); }
  rl.count++;
  if (rl.count > MAX_PER_IP) return cors(429, { error: "Rate limited" });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return cors(400, { error: "Bad JSON" }); }

  const { fingerprint, message, stack, url, user_handle, build } = body;
  if (!fingerprint || !message) return cors(400, { error: "fingerprint and message required" });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return cors(500, { error: "Supabase env missing" });

  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { error } = await sb.from("client_errors").insert({
    fingerprint: String(fingerprint).slice(0, 200),
    message:     String(message).slice(0, 500),
    stack:       stack   ? String(stack).slice(0, 4000)  : null,
    url:         url     ? String(url).slice(0, 500)     : null,
    user_handle: user_handle || null,
    build:       build   || null,
  });

  if (error) return cors(500, { error: "DB write failed", detail: error.message });
  return cors(200, { ok: true });
};

const cors = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
