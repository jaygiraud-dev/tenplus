
const requireAuth = require("./_lib/requireAuth");
const { runCopilot, supabaseService } = require("./_lib/copilot-core");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Unauthorized" });

  if (event.httpMethod === "GET") {
    const jobId = String(event.queryStringParameters?.job || "");
    if (!jobId) return resp(400, { error: "job required" });
    let sb;
    try { sb = supabaseService(); } catch (e) { return resp(500, { error: e.message }); }
    const { data, error } = await sb.from("copilot_jobs")
      .select("status,result,error,user_id").eq("id", jobId).maybeSingle();
    if (error) return resp(500, { error: error.message });
    if (!data || data.user_id !== user.id) return resp(200, { status: "unknown" });
    return resp(200, { status: data.status, ...(data.result || {}), error: data.error || undefined });
  }

  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });
  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }
  const r = await runCopilot(body);
  return resp(r.status, r.body);
};

const resp = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": process.env.URL || "https://tenplus-gtm.netlify.app",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
