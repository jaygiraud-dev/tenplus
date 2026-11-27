const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const K = require("../../src/lib/klaviyo.js");
const api = require("./_lib/klaviyo");

const STATUS = "klaviyo_status";
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });

async function setStatus(supabase, state, message) {
  try { await supabase.from("settings").upsert({ key: STATUS, value: JSON.stringify(K.statusRow(state, message, new Date().toISOString())), updated_at: new Date().toISOString() }, { onConflict: "key" }); }
  catch {  }
}

async function sync(supabase, { days: n }) {
  const now = new Date();
  const today = now.toISOString();
  const days = K.lastDays(today, n);
  const list = await api.chooseList(process.env.KLAVIYO_LIST_ID || "");
  if (!list) throw new Error("Klaviyo has no lists");
  const metricId = await api.subscribedMetricId();
  if (!metricId) throw new Error(`Klaviyo has no "${K.SUBSCRIBED_METRIC}" metric yet`);
  const subs = await api.newSubscribers(metricId, days, list);
  const forms = await api.formSeries(days);
  const rows = K.dayRows({ days, list, listSize: list.size, subs, forms: forms.series, today, syncedAt: today });
  const { error } = await supabase.from("klaviyo_daily").upsert(rows, { onConflict: "day" });
  if (error) throw new Error("upsert: " + error.message);
  return { days: rows.length, list_id: list.id, list_size: list.size, forms: forms.series ? "read" : `not read: ${forms.why}` };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  if (!api.configured()) {
    await setStatus(supabase, "not_configured", K.NOT_SET);
    if (tick) return resp(200, { ok: false });
    return resp(503, { error: "Klaviyo isn't connected — add KLAVIYO_API_KEY (a private key with read-only lists, metrics and forms scopes) in Netlify's environment settings." });
  }
  let body = {};
  if (!tick) { try { body = JSON.parse(event.body || "{}"); } catch { body = {}; } }
  try {
    const out = await sync(supabase, { days: body.action === "backfill" ? K.BACKFILL_DAYS : K.SYNC_DAYS });
    await setStatus(supabase, "ok", out.forms.startsWith("read") ? "Synced" : `Synced; form views and submits ${out.forms}`);
    if (tick) return resp(200, { ok: true });
    return resp(200, { ok: true, ...out });
  } catch (e) {
    const msg = String(e.message || e);
    await setStatus(supabase, "error", msg);
    if (tick) return resp(200, { ok: false });
    return resp(502, { ok: false, error: msg });
  }
};
