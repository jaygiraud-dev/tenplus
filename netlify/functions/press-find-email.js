
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const P = require("../../src/lib/pressLookup.js");
const R = require("../../src/lib/raise.js");

const APOLLO = "https://api.apollo.io/api/v1";

exports.handler = async (event) => {
  const cors = corsHeaders(event.headers?.origin || event.headers?.Origin);
  if (event.httpMethod === "OPTIONS") return resp(204, "", cors);
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" }, cors);
  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" }, cors);

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY, APOLLO_API_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Not set up yet: this needs the database server key (SUPABASE_SERVICE_KEY) in Netlify. Press ? › Setting up the connections." }, cors);
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  const cfg = R.normConfig((await sb.from("raise_config").select("config").eq("id", 1).maybeSingle()).data?.config);
  const who = String(user.email || "").toLowerCase();
  const approvers = cfg.eligibility.approvers.map((a) => String(a).toLowerCase());
  if (approvers.length && !approvers.includes(who)) return resp(403, { error: "Only Hendra looks up emails — each lookup can cost Apollo credits" }, cors);
  if (!APOLLO_API_KEY) return resp(503, { error: "Apollo isn't connected yet — add APOLLO_API_KEY in Netlify" }, cors);

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }, cors); }
  const entry = body.entry && typeof body.entry === "object" ? body.entry : null;
  if (!entry) return resp(400, { error: "No press contact sent" }, cors);
  if (!P.pressNeedsLookup(entry)) return resp(409, { error: "Nothing to look up — it has an email, isn't a person's name, was asked lately, or declined" }, cors);
  const m = P.pressMatchBody(entry);
  if (m.error) return resp(400, { error: m.error }, cors);

  try {
    const r = await fetch(`${APOLLO}/people/match`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", "X-Api-Key": APOLLO_API_KEY },
      body: JSON.stringify(m.body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return resp(r.status === 429 ? 429 : 502, { error: `Apollo answered ${r.status}${j?.error ? ": " + j.error : ""}` }, cors);
    const found = R.apolloEmailFrom(j);
    return resp(200, { found: !!found.email, email: found.email, status: found.status, title: found.title || null, domain: m.body.domain || null }, cors);
  } catch (err) {
    return resp(502, { error: err.message }, cors);
  }
};

function resp(status, payload, cors) {
  return { statusCode: status, headers: { "Content-Type": "application/json", ...cors }, body: typeof payload === "string" ? payload : JSON.stringify(payload) };
}
