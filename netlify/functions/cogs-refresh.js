const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const { refreshProdCogs } = require("../../src/lib/prodCogs.js");

const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  try {
    const r = await refreshProdCogs(supabase, { by: tick ? "schedule" : (user.email || "app") });
    return tick ? resp(200, { ok: true }) : resp(200, r);
  } catch (e) {
    return tick ? resp(200, { ok: false }) : resp(502, { error: String(e?.message || e) });
  }
};
