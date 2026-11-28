
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const corsHeaders = require("./_lib/cors");
const O = require("../../src/lib/outreach.js");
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
  const { data: a } = await sb.from("crm_accounts").select("*").eq("id", String(body.account_id || "")).maybeSingle();
  if (!a) return resp(404, { error: "No such account" }, cors);
  if (!O.retailNeedsLookup(a)) return resp(409, { error: "Nothing to look up — it has an email, no website of its own, was asked lately, or opted out" }, cors);

  const domain = O.shopDomain(a);
  const call = async (path, payload) => {
    const r = await fetch(`${APOLLO}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", "X-Api-Key": APOLLO_API_KEY },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Apollo answered ${r.status}${j?.error ? ": " + j.error : ""}`), { http: r.status });
    return j;
  };

  let lookup = { source: "apollo", domain, at: new Date().toISOString(), by: who };
  let found = { email: null, status: "not_found" };
  try {
    const person = O.apolloPickPerson(await call("mixed_people/api_search", O.apolloShopSearchBody(domain)));
    if (!person) lookup.status = "no_people";
    else {
      found = R.apolloEmailFrom(await call("people/match", { id: person.id, reveal_personal_emails: false, reveal_phone_number: false }));
      lookup = { ...lookup, status: found.status, email: found.email, title: found.title || person.title, first_name: person.first_name };
    }
  } catch (err) {
    return resp(err.http === 429 ? 429 : 502, { error: err.message }, cors);
  }

  const patch = { email_lookup: lookup };
  const saved = !!found.email && !R.normEmail(a.email);
  if (saved) {
    patch.email = found.email;
    if (!String(a.contact_name || "").trim() && lookup.first_name) patch.contact_name = lookup.first_name;
  }
  let { error } = await sb.from("crm_accounts").update(patch).eq("id", a.id);
  if (error && /email_lookup/.test(error.message)) {
    delete patch.email_lookup;
    ({ error } = Object.keys(patch).length ? await sb.from("crm_accounts").update(patch).eq("id", a.id) : { error: null });
  }
  if (error) return resp(500, { error: error.message }, cors);
  return resp(200, { account_id: a.id, found: !!found.email, saved, email_status: lookup.status, email: saved ? found.email : null }, cors);
};

function resp(status, payload, cors) {
  return { statusCode: status, headers: { "Content-Type": "application/json", ...cors }, body: typeof payload === "string" ? payload : JSON.stringify(payload) };
}
