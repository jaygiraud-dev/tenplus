const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const { reviewSystemFor, REVIEW_SCHEMA, reviewInput, normalizeReview } = require("../../src/lib/scriptReview.js");
const { FORMAT_SYSTEM, FORMAT_SCHEMA, formatInput, normalizeFormat } = require("../../src/lib/linkedinPost.js");

const MODEL = "claude-sonnet-5-5";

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

  const read = async () => {
    const { data, error } = await sb.from("content_cards").select("id, title, workspace, reference, plan, format_id, destinations").eq("id", id).maybeSingle();
    if (error || !data) throw new Error(error?.message || "Card not found");
    return data;
  };
  const writeScript = async (extra) => {
    const row = await read();
    const plan = row.plan && typeof row.plan === "object" ? row.plan : {};
    const script = plan.script && typeof plan.script === "object" ? plan.script : {};
    await sb.from("content_cards").update({ plan: { ...plan, script: { ...script, ...extra } } }).eq("id", id);
  };

  if (body.mode === "format") {
    const writeFormat = async (extra) => {
      const row = await read();
      const plan = row.plan && typeof row.plan === "object" ? row.plan : {};
      const format = plan.format && typeof plan.format === "object" ? plan.format : {};
      await sb.from("content_cards").update({ plan: { ...plan, format: { ...format, ...extra } } }).eq("id", id);
    };
    try {
      if (!ANTHROPIC_API_KEY) throw new Error("Claude isn't set up here (ANTHROPIC_API_KEY)");
      const card = await read();
      const input = formatInput(card);
      if (!input.references.length) throw new Error("No reference posts to go on yet");
      const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
      const r = await anthropic.messages.create({
        model: MODEL, max_tokens: 800, system: FORMAT_SYSTEM,
        output_config: { effort: "low", format: { type: "json_schema", schema: FORMAT_SCHEMA } },
        messages: [{ role: "user", content: JSON.stringify(input) }],
      });
      const out = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
      let raw = null;
      try { raw = JSON.parse(out); } catch {  }
      const review = normalizeFormat(raw, card);
      if (!review) throw new Error("The recommendation came back empty");
      await writeFormat({ review, review_error: null });
      return resp(200, { ok: true }, cors);
    } catch (e) {
      try { await writeFormat({ review_error: { at: new Date().toISOString(), message: String(e.message || e).slice(0, 200) } }); } catch {  }
      return resp(502, { error: String(e.message || e) }, cors);
    }
  }

  try {
    if (!ANTHROPIC_API_KEY) throw new Error("The review isn't set up (ANTHROPIC_API_KEY)");
    const card = await read();
    const input = reviewInput(card);
    if (!input.beats.some((b) => b.mine)) throw new Error("No lines to review yet");
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const r = await anthropic.messages.create({
      model: MODEL, max_tokens: 3000, system: reviewSystemFor(card),
      output_config: { effort: "medium", format: { type: "json_schema", schema: REVIEW_SCHEMA } },
      messages: [{ role: "user", content: JSON.stringify(input) }],
    });
    const out = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    let raw = null;
    try { raw = JSON.parse(out); } catch {  }
    const review = normalizeReview(raw, card);
    if (!review) throw new Error("The review came back empty");
    await writeScript({ review, review_error: null });
    return resp(200, { ok: true }, cors);
  } catch (e) {
    try { await writeScript({ review_error: { at: new Date().toISOString(), message: String(e.message || e).slice(0, 200) } }); } catch {  }
    return resp(502, { error: String(e.message || e) }, cors);
  }
};

function resp(statusCode, body, cors = {}) {
  return { statusCode, headers: { "Content-Type": "application/json", ...cors }, body: JSON.stringify(body) };
}
