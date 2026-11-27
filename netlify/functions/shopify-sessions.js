const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const S = require("../../src/lib/shopifySessions.js");
const { configured, accessToken, gql } = require("./_lib/shopify-auth");
const { shopHost } = require("../../src/lib/shopifyOrders.js");

const STATUS = "shopify_sessions_status";
const QUERY = "query Sessions($q: String!) { shopifyqlQuery(query: $q) { parseErrors tableData { columns { name dataType displayName } rows } } }";
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });

async function setStatus(supabase, state, message) {
  try { await supabase.from("settings").upsert({ key: STATUS, value: JSON.stringify(S.statusRow(state, message, new Date().toISOString())), updated_at: new Date().toISOString() }, { onConflict: "key" }); }
  catch {  }
}

async function ask(conn, q, parse = S.parseShopifyql) {
  try { return parse(await gql(conn, QUERY, { q })); }
  catch (e) { return { error: String(e.message || e) }; }
}

async function sync(supabase) {
  const shop = shopHost(process.env.SHOPIFY_SHOP);
  const ver = process.env.SHOPIFY_API_VERSION || "2026-07";
  const { token } = await accessToken(shop);
  const conn = { shop, ver, token };
  let funnel = "read";
  let totals = await ask(conn, S.funnelTotalsQuery());
  if (totals.error) {
    funnel = `not read: ${totals.error}`;
    totals = await ask(conn, S.totalsQuery());
    if (totals.error) return { unavailable: totals.error };
  }
  const pages = await ask(conn, S.pagesQuery());
  let rows = S.sessionRows(totals.rows, pages.error ? [] : pages.rows).map((r) => ({ ...r, synced_at: new Date().toISOString() }));
  if (rows.length) {
    let { error } = await supabase.from("store_sessions_daily").upsert(rows, { onConflict: "day,landing_path" });
    if (error && S.missingColumn(error) && funnel === "read") {
      funnel = "not read: columns not created yet (migration not run)";
      rows = S.withoutFunnel(rows);
      ({ error } = await supabase.from("store_sessions_daily").upsert(rows, { onConflict: "day,landing_path" }));
    }
    if (error) throw new Error("upsert: " + error.message);
  }
  let traffic = "read", trafficCount = 0;
  const src = await ask(conn, S.trafficQuery(), S.parseTraffic);
  if (src.error) traffic = `not read: ${src.error}`;
  else {
    const trows = S.trafficRows(src.rows).map((r) => ({ ...r, synced_at: new Date().toISOString() }));
    trafficCount = trows.length;
    if (trows.length) {
      try {
        const { error } = await supabase.from("store_traffic_daily").upsert(trows, { onConflict: "day,source,referrer" });
        if (error) traffic = `not read: ${/does not exist|schema cache|PGRST205|42P01/i.test(`${error.code || ""} ${error.message}`) ? "table not created yet (migration not run)" : error.message}`;
      } catch (e) { traffic = `not read: ${String(e.message || e)}`; }
    }
  }
  return { days: totals.rows.length, rows: rows.length, funnel, qr_pages: pages.error ? `not read: ${pages.error}` : "read", traffic, traffic_rows: trafficCount };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event);
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  if (!configured()) {
    return resp(503, { error: "Shopify isn't connected — add SHOPIFY_SHOP, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (the Dev Dashboard app, with read_reports added) in Netlify's environment settings." });
  }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  try {
    const out = await sync(supabase);
    if (out.unavailable) {
      await setStatus(supabase, "unavailable", S.unavailable(out.unavailable));
      return tick ? resp(200, { ok: false }) : resp(200, { ok: false, unavailable: S.unavailable(out.unavailable), needs: S.SCOPE_NOTE });
    }
    const notes = [out.funnel !== "read" && `store funnel ${out.funnel}`, out.qr_pages !== "read" && `QR pages ${out.qr_pages}`, out.traffic !== "read" && `traffic by source ${out.traffic}`].filter(Boolean);
    await setStatus(supabase, "ok", notes.length ? `Synced; ${notes.join("; ")}` : "Synced");
    return tick ? resp(200, { ok: true }) : resp(200, { ok: true, ...out });
  } catch (e) {
    const msg = String(e.message || e);
    await setStatus(supabase, "error", msg);
    return tick ? resp(200, { ok: false }) : resp(502, { ok: false, error: msg });
  }
};
