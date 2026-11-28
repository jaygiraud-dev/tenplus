const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { CHAT_MODEL, CHAT_SYSTEM, CHAT_SCHEMA, chatMessages, normalizeChat } = require("../../src/lib/contentChat.js");

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return resp(405, { error: "POST only" }, cors);
  const user = await requireAuth(event);
  if (!user || user.service) return resp(401, { error: "Sign in first" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Bad JSON" }, cors); }
  const id = body.card_id;
  if (!id) return resp(400, { error: "No card" }, cors);
  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, ANTHROPIC_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const say = (text, extra = {}) => sb.from("content_chat").insert({ card_id: id, role: "claude", text, ...extra });

  try {
    const { data: card } = await sb.from("content_cards").select("id, title, workspace, reference, plan, review").eq("id", id).maybeSingle();
    if (!card) return resp(404, { error: "Card not found" }, cors);
    const { data: rows } = await sb.from("content_chat").select("role, author, text, error, created_at").eq("card_id", id).order("created_at", { ascending: true }).limit(200);
    const messages = chatMessages(rows || [], card);
    if (!messages) return resp(200, { ok: true, nothing: true }, cors);
    if (!ANTHROPIC_API_KEY) throw new Error("Claude isn't set up (ANTHROPIC_API_KEY)");
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({
      model: CHAT_MODEL, max_tokens: 2500, system: CHAT_SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: CHAT_SCHEMA } },
      messages,
    });
    let raw = null;
    try { raw = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch {  }
    const out = normalizeChat(raw, card);
    if (!out) throw new Error("Claude's answer came back empty");
    const { error } = await say(out.text, { suggestions: out.suggestions.length ? out.suggestions : null });
    if (error) throw new Error(error.message);
    return resp(200, { ok: true }, cors);
  } catch (e) {
    try { await say(`I couldn't answer that: ${String(e.message || e).slice(0, 200)}. Send it again in a minute.`, { error: true }); } catch {  }
    return resp(502, { error: String(e.message || e) }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
