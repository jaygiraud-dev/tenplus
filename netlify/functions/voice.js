
const Anthropic = require("@anthropic-ai/sdk");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const V = require("../../src/lib/voice.js");

const MODEL = "claude-sonnet-5-5";

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return resp(405, { error: "POST only" }, cors);
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Sign in first" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Bad JSON" }, cors); }
  const transcript = String(body.transcript || "").trim().slice(0, 2000);
  if (!transcript) return resp(400, { error: "Nothing was said" }, cors);
  if (!process.env.ANTHROPIC_API_KEY) return resp(503, { error: "Voice isn't set up (ANTHROPIC_API_KEY)" }, cors);

  const c = body.context || {};
  const ctx = {
    today: String(c.today || "").slice(0, 40), me: String(c.me || "hendra").slice(0, 20),
    conversations: (Array.isArray(c.conversations) ? c.conversations : []).slice(0, 60),
    tasks: (Array.isArray(c.tasks) ? c.tasks : []).slice(0, 200),
  };

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({
      model: MODEL, max_tokens: 3000, system: V.SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: V.INTENT_SCHEMA } },
      messages: [{ role: "user", content: JSON.stringify({ ...ctx, hendra_said: transcript }) }],
    });
    if (r.stop_reason === "refusal") return resp(200, { intent: V.normalizeIntent({ action: "unknown", say: "I can't help with that one." }, ctx) }, cors);
    const text = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    let raw = null;
    try { raw = JSON.parse(text); } catch {  }
    return resp(200, { intent: V.normalizeIntent(raw, ctx) }, cors);
  } catch (e) {
    return resp(502, { error: `Couldn't work that out: ${e.message || e}` }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
