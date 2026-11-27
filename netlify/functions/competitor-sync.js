const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const { runSync } = require("./_lib/competitor-watch");

const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });

async function setStatus(supabase, state, message) {
  try { await supabase.from("settings").upsert({ key: "competitor_sync_status", value: JSON.stringify({ state, message: String(message || "").slice(0, 300), at: new Date().toISOString() }), updated_at: new Date().toISOString() }, { onConflict: "key" }); }
  catch {  }
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  try {
    const out = await runSync(supabase);
    await setStatus(supabase, "ok", `Checked ${out.checked} brands, ${out.flags} new flags`);
    if (tick) return resp(200, { ok: true });
    return resp(200, { ok: true, ...out });
  } catch (e) {
    const msg = String(e.message || e);
    await setStatus(supabase, "error", msg);
    if (tick) return resp(200, { ok: false });
    return resp(502, { ok: false, error: msg });
  }
};
