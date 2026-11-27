
const { createClient } = require("@supabase/supabase-js");
const { timingSafeEqual } = require("crypto");

module.exports = async function requireAuth(event, { allowServiceKey = false, allowRaiseKey = false } = {}) {
  const header = event.headers["authorization"] || event.headers["Authorization"] || "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY, TENPLUS_AGENT_KEY, TENPLUS_RAISE_KEY } = process.env;
  if (allowRaiseKey && TENPLUS_RAISE_KEY && TENPLUS_RAISE_KEY.length >= 32 && sameSecret(token, TENPLUS_RAISE_KEY)) {
    return { id: "raise-agent", email: null, service: true, agent: true, raise: true };
  }
  if (allowServiceKey && SUPABASE_SERVICE_KEY && sameSecret(token, SUPABASE_SERVICE_KEY)) {
    return { id: "service-role", email: null, service: true };
  }
  if (allowServiceKey && TENPLUS_AGENT_KEY && TENPLUS_AGENT_KEY.length >= 32 && sameSecret(token, TENPLUS_AGENT_KEY)) {
    return { id: "agent", email: null, service: true, agent: true };
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data: { user }, error } = await sb.auth.getUser(token);
  if (error || !user) return null;
  return user;
};

function sameSecret(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
