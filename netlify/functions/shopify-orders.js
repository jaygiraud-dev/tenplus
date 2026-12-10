const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const S = require("../../src/lib/shopifyOrders.js");
const { configured, accessToken, gql } = require("./_lib/shopify-auth");
const { runGiftMatch } = require("./_lib/gift-match");

const WATERMARK = "shopify_orders_watermark";
const HIDDEN = "shopify_orders_hidden";
const BUDGET_MS = 7000;
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const resp = (code, body) => ({ statusCode: code, headers: cors(), body: JSON.stringify(body) });
const hashEmail = (e) => (e ? crypto.createHash("sha256").update(String(e).trim().toLowerCase()).digest("hex").slice(0, 32) : null);

async function readJson(supabase, key) {
  const { data } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}

async function codeBook(supabase) {
  const [ev, sc, roster, cr] = await Promise.all([
    supabase.from("events").select("name, discount_code"),
    supabase.from("seeding_campaigns").select("name, discount_code"),
    supabase.from("tenplus").select("tasks").eq("id", 4).maybeSingle(),
    supabase.from("creators").select("name, handle, discount_code"),
  ]);
  let creators = Array.isArray(cr.data) ? cr.data : [];
  try { const doc = typeof roster.data?.tasks === "string" ? JSON.parse(roster.data.tasks) : roster.data?.tasks; creators = [...creators, ...(doc?.influencers || [])]; } catch {  }
  return S.buildCodeBook({ events: ev.data || [], waves: sc.data || [], creators });
}

async function fetchPage({ shop, ver, token, since, cursor }) {
  const res = await fetch(`https://${shop}/admin/api/${ver}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ query: S.ORDERS_QUERY, variables: { cursor: cursor || null, q: S.ordersSearch(since) } }),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  if (body.errors && body.errors.length) throw new Error("Shopify: " + body.errors.map((e) => e.message).join("; ").slice(0, 300));
  const conn = body.data && body.data.orders;
  return { orders: (conn && conn.nodes || []).map(S.fromGraphql), next: conn && conn.pageInfo && conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null };
}

const PAYOUT_DAYS = 60;
async function syncPayouts(supabase, conn, scopes, started) {
  if (scopes && !S.PAYOUT_SCOPES.every((s) => scopes.includes(s))) return { skipped: "needs " + S.PAYOUT_SCOPES.filter((s) => !scopes.includes(s)).join(" + ") };
  const since = new Date(Date.now() - PAYOUT_DAYS * 86400000).toISOString().slice(0, 10);
  const txns = [];
  let cursor = null;
  do {
    const d = await gql(conn, S.BALANCE_QUERY, { cursor, q: `processed_at:>='${since}'` });
    const c = d.shopifyPaymentsAccount && d.shopifyPaymentsAccount.balanceTransactions;
    if (!c) break;
    txns.push(...(c.nodes || []));
    cursor = c.pageInfo && c.pageInfo.hasNextPage ? c.pageInfo.endCursor : null;
  } while (cursor && Date.now() - started < BUDGET_MS);
  const pd = await gql(conn, S.PAYOUTS_QUERY, { q: `issued_at:>='${since}'` });
  const rows = S.payoutsByOrder(txns, (pd.shopifyPaymentsAccount && pd.shopifyPaymentsAccount.payouts && pd.shopifyPaymentsAccount.payouts.nodes) || []);
  let updated = 0;
  for (const r of rows) {
    const { id, ...patch } = r;
    const { data, error } = await supabase.from("shopify_orders").update(patch).eq("id", id).select("id");
    if (error) throw new Error("payouts: " + error.message);
    updated += (data || []).length;
  }
  return { transactions: txns.length, orders: updated };
}

async function sync(supabase, { since, started = Date.now() }) {
  const shop = S.shopHost(process.env.SHOPIFY_SHOP);
  const ver = process.env.SHOPIFY_API_VERSION || "2026-07";
  const { token, scopes } = await accessToken(shop);
  const book = await codeBook(supabase);
  const hidden = S.hiddenIds(await readJson(supabase, HIDDEN));
  let fetched = 0, upserted = 0, watermark = await readJson(supabase, WATERMARK), more = false;
  let cursor = null, first = true;
  while (first || cursor) {
    first = false;
    const { orders, next } = await fetchPage({ shop, ver, token, since, cursor });
    fetched += orders.length;
    const all = orders.map((o) => ({ ...S.orderRow(o, { codeBook: book, emailHash: o.customer?.id ? null : hashEmail(o.email || o.contact_email) }), email_hash: hashEmail(o.email || o.contact_email), synced_at: new Date().toISOString() }));
    const rows = all.filter((r) => !hidden.has(String(r.id)));
    if (all.length) {
      watermark = S.nextWatermark(watermark, all);
      await supabase.from("settings").upsert({ key: WATERMARK, value: watermark, updated_at: new Date().toISOString() }, { onConflict: "key" });
    }
    if (rows.length) {
      const { error } = await supabase.from("shopify_orders").upsert(rows, { onConflict: "id" });
      if (error) throw new Error("upsert: " + error.message);
      upserted += rows.length;
    }
    cursor = next;
    if (cursor && Date.now() - started > BUDGET_MS) { more = true; break; }
  }
  let payouts;
  if (!more) {
    try { payouts = await syncPayouts(supabase, { shop, ver, token }, scopes, started); }
    catch (e) { payouts = { error: String(e.message || e).slice(0, 300) }; }
  }
  const gifts = more ? undefined : await runGiftMatch(supabase);
  return { fetched, upserted, watermark, more, payouts, gifts, scopes, all_orders: scopes ? scopes.includes("read_all_orders") : null };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (!event || event.httpMethod !== "POST") return resp(405, { error: "POST only" });
  const user = await requireAuth(event, { allowServiceKey: true });
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  if (!configured()) {
    return resp(503, { error: "Shopify isn't connected — add SHOPIFY_SHOP, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (a Dev Dashboard app with read_orders + read_customers) in Netlify's environment settings." });
  }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  let body = {};
  if (!tick) { try { body = JSON.parse(event.body || "{}"); } catch { body = {}; } }
  try {
    if (body.action === "gifts") return resp(200, { ok: true, gifts: await runGiftMatch(supabase) });
    const watermark = body.action === "backfill" ? null : await readJson(supabase, WATERMARK);
    const out = await sync(supabase, { since: S.sinceFor(watermark) });
    if (tick) return resp(200, { ok: true });
    return resp(200, { ok: true, ...out });
  } catch (e) {
    if (tick) return resp(200, { ok: false });
    return resp(502, { ok: false, error: String(e.message || e) });
  }
};
