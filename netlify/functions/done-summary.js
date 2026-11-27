const Anthropic = require("@anthropic-ai/sdk");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { SUMMARY_SYSTEM, SUMMARY_SCHEMA, normalizeSummary } = require("../../src/lib/doneRecap.js");

const MODEL = "claude-sonnet-5-5";

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return resp(405, { error: "POST only" }, cors);
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Sign in first" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Bad JSON" }, cors); }
  const digest = body.digest;
  if (!digest || typeof digest !== "object") return resp(400, { error: "No recap sent" }, cors);
  const text = JSON.stringify(digest);
  if (text.length > 60000) return resp(413, { error: "Recap too big" }, cors);
  if (!process.env.ANTHROPIC_API_KEY) return resp(503, { error: "The summary isn't set up (ANTHROPIC_API_KEY)" }, cors);

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({
      model: MODEL, max_tokens: 1500, system: SUMMARY_SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SUMMARY_SCHEMA } },
      messages: [{ role: "user", content: text }],
    });
    const out = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    let raw = null;
    try { raw = JSON.parse(out); } catch {  }
    const summary = normalizeSummary(raw);
    if (!summary) return resp(502, { error: "The summary came back empty — try again" }, cors);
    return resp(200, { summary }, cors);
  } catch (e) {
    return resp(502, { error: `Couldn't write the summary: ${e.message || e}` }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
