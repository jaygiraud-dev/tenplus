
const Anthropic = require("@anthropic-ai/sdk");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const Q = require("../../src/lib/quickTask.js");

const MODEL = "claude-haiku-5-5";

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return resp(405, { error: "POST only" }, cors);
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Sign in first" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Bad JSON" }, cors); }
  const text = String(body.text || "").trim().slice(0, 1500);
  if (!text) return resp(400, { error: "Nothing was typed" }, cors);
  const c = body.context || {};
  const ctx = {
    today: String(c.today || "").slice(0, 40), me: ["dylan", "hendra"].includes(c.me) ? c.me : "dylan",
    workstreams: c.workstreams && typeof c.workstreams === "object" ? c.workstreams : {},
    projects: (Array.isArray(c.projects) ? c.projects : []).slice(0, 160),
  };
  const input = { text, due: String(body.due || "").slice(0, 10), start: String(body.start || "").slice(0, 10), me: ctx.me };
  if (!process.env.ANTHROPIC_API_KEY) return resp(200, { decision: Q.fallbackDecision(input), note: "ANTHROPIC_API_KEY not set" }, cors);

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({
      model: MODEL, max_tokens: 1200, system: Q.QUICK_SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: Q.QUICK_SCHEMA } },
      messages: [{ role: "user", content: JSON.stringify({ ...ctx, typed: text, due: input.due || "no date", start: input.start || "none" }) }],
    });
    const out = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    let raw = null;
    try { raw = JSON.parse(out); } catch {  }
    return resp(200, { decision: Q.normalizeQuick(raw, ctx, input) }, cors);
  } catch (e) {
    return resp(200, { decision: Q.fallbackDecision(input), note: `Couldn't sort it: ${e.message || e}` }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
