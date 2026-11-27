const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const C = require("../../src/lib/contentResults.js");
const api = require("./_lib/metricool");

const STATUS = "content_results_status";
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });

async function setStatus(supabase, state, message) {
  try { await supabase.from("settings").upsert({ key: STATUS, value: JSON.stringify(C.statusRow(state, message, new Date().toISOString())), updated_at: new Date().toISOString() }, { onConflict: "key" }); }
  catch {  }
}

async function sync(supabase) {
  const now = new Date();
  const pulledAt = now.toISOString();
  const window = C.pullWindow(pulledAt);
  const counts = {};
  const rows = [];
  for (const platform of ["instagram", "tiktok"]) {
    const got = await api.pull(platform, window, pulledAt);
    counts[platform] = got.length;
    rows.push(...got);
  }
  if (rows.length) {
    const { error } = await supabase.from("content_results").upsert(rows, { onConflict: C.UPSERT_KEY });
    if (error) throw new Error("upsert: " + error.message);
  }
  return { rows: rows.length, ...counts };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  if (!api.configured()) {
    await setStatus(supabase, "not_configured", C.NOT_SET);
    if (tick) return resp(200, { ok: false });
    return resp(503, { error: "Metricool isn't connected — add METRICOOL_API_TOKEN and METRICOOL_USER_ID (from the Metricool account settings) in Netlify's environment settings." });
  }
  try {
    const out = await sync(supabase);
    await setStatus(supabase, "ok", `Synced ${out.rows} posts`);
    if (tick) return resp(200, { ok: true });
    return resp(200, { ok: true, ...out });
  } catch (e) {
    const msg = String(e.message || e);
    await setStatus(supabase, "error", msg);
    if (tick) return resp(200, { ok: false });
    return resp(502, { ok: false, error: msg });
  }
};
