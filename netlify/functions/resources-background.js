
const Anthropic = require("@anthropic-ai/sdk");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const R = require("../../src/lib/resources.js");

const MODEL = "claude-sonnet-5-5";

const PROMPT = `Convert this PDF into the HTML body of a clean web page that reads like the document.

Rules:
- Keep every word of the document's own text, in its order. Never summarise, shorten, reword or add.
- Structure only: <h1> for the document title (once), <h2>–<h4> for its headings, <p>, <ul>/<ol>/<li>, <table> with <thead>/<tbody> for tables, <blockquote>, <strong>, <em>, <a href> for links that are in the document.
- Leave out running page headers, footers and page numbers.
- A chart or picture: one <p><em>[Figure: what it shows, in a few words]</em></p> where it sits.
- No <html>, <head>, <body>, <style>, <script>, classes, ids or inline styles.
Answer with the HTML only — no code fences, nothing before or after it.`;

const resp = (code, body, cors) => ({ statusCode: code, headers: { ...cors, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event);
  if (!user || user.agent || user.service) return resp(401, { error: "Not signed in" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const id = String(body.id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return resp(400, { error: "id required" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, ANTHROPIC_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const fail = async (msg) => {
    await sb.from("company_resources").update({ convert_status: "error", convert_error: String(msg).slice(0, 300) }).eq("id", id);
    return resp(200, { ok: false, error: msg }, cors);
  };
  if (!ANTHROPIC_API_KEY) return fail("ANTHROPIC_API_KEY is not set");

  const { data: row, error } = await sb.from("company_resources").select("id,title,pending_b64,convert_status").eq("id", id).maybeSingle();
  if (error) return resp(500, { error: error.message }, cors);
  if (!row) return resp(404, { error: "Not found" }, cors);
  if (!row.pending_b64) return fail("The PDF isn't stored any more — add the file again");
  await sb.from("company_resources").update({ convert_status: "converting", convert_error: null }).eq("id", id);

  try {
    const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });
    const msg = await anthropic.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: row.pending_b64 } },
        { type: "text", text: PROMPT },
      ] }],
    }).finalMessage();
    if (msg.stop_reason === "refusal") return fail("Claude wouldn't convert this file");
    let html = (msg.content || []).filter((c) => c.type === "text").map((c) => c.text).join("").trim();
    html = html.replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/, "").trim();
    html = html.replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, "").replace(/\son\w+="[^"]*"/gi, "").replace(/javascript:/gi, "");
    if (!html) return fail("The PDF had no text to convert (a scan?)");
    const truncated = msg.stop_reason === "max_tokens";
    const page = R.wrapPage({ title: row.title, body: html + (truncated ? "\n<p><em>[The rest of this document was too long to convert.]</em></p>" : "") });
    const { error: e2 } = await sb.from("company_resources").update({
      html: page, summary: R.summaryFrom(html), pending_b64: null, convert_status: "done",
      convert_error: truncated ? "Long document: the end was cut off" : null,
    }).eq("id", id);
    if (e2) throw new Error(e2.message);
    return resp(200, { ok: true, truncated }, cors);
  } catch (e) {
    console.error("resources convert:", e?.message || e);
    return fail(e?.message || "Conversion failed");
  }
};
