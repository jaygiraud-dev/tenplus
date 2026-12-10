const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");

const MODEL_BASE_YEAR = 2026;
const modelMonth = (dateStr) => { const d = new Date(dateStr + "T00:00:00"); return (d.getFullYear() - MODEL_BASE_YEAR) * 12 + d.getMonth() + 1; };
const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Content-Type": "application/json" });
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function upsertSpend(supabase, rows) {
  if (!rows.length) return;
  const { error } = await supabase.from("transactions").upsert(rows, { onConflict: "external_id" });
  if (error) throw new Error("upsert: " + error.message);
}

async function syncMeta(supabase) {
  const token = process.env.META_ACCESS_TOKEN;
  const acct = process.env.META_AD_ACCOUNT_ID;
  if (!token || !acct) return { platform: "meta", configured: false };
  const ver = process.env.META_API_VERSION || "v26.0";
  const acctId = String(acct).startsWith("act_") ? acct : "act_" + acct;
  const url = `https://graph.facebook.com/${ver}/${acctId}/insights?level=account&fields=spend&time_increment=1&date_preset=last_90d&limit=500&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || json.error) throw new Error("Meta: " + (json.error?.message || res.status));
  const rows = (json.data || [])
    .filter((d) => Number(d.spend) > 0)
    .map((d) => ({
      external_id: `meta_${d.date_start}`,
      date: d.date_start,
      description: `Meta Ads spend ${d.date_start}`,
      vendor: "Meta",
      amount: round2(d.spend),
      category: "GTM - Digital Ads",
      bucket: "GTM - Digital Ads - Meta",
      month: modelMonth(d.date_start),
      source: "meta",
      status: "confirmed",
    }));
  await upsertSpend(supabase, rows);
  return { platform: "meta", configured: true, days: rows.length, spend: round2(rows.reduce((s, r) => s + r.amount, 0)) };
}

function googleAdsError(json) {
  const body = Array.isArray(json) ? json[0] : json;
  const err = body && body.error;
  if (!err) return JSON.stringify(json).slice(0, 300);
  const why = (err.details || [])
    .flatMap((d) => d.errors || [])
    .map((e) => Object.values(e.errorCode || {}).join("/") + (e.message ? ": " + e.message : ""))
    .filter(Boolean);
  return [err.status || err.code, err.message, ...why].filter(Boolean).join(" · ").slice(0, 600);
}

async function syncGoogle(supabase) {
  const dev = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const cid = process.env.GOOGLE_ADS_CLIENT_ID;
  const cs = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const rt = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const cust = process.env.GOOGLE_ADS_CUSTOMER_ID;
  if (!cid || !cs || !rt || !cust) return { platform: "google", configured: false };
  const tokRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cid, client_secret: cs, refresh_token: rt, grant_type: "refresh_token" }),
  });
  const tok = await tokRes.json();
  if (!tok.access_token) throw new Error("Google token: " + (tok.error_description || JSON.stringify(tok).slice(0, 160)));
  const custId = String(cust).replace(/-/g, "");
  const headers = { Authorization: "Bearer " + tok.access_token, "Content-Type": "application/json" };
  if (dev) headers["developer-token"] = dev;
  const login = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  if (login) headers["login-customer-id"] = String(login).replace(/-/g, "");
  const ymd = (d) => d.toISOString().slice(0, 10);
  const today = new Date();
  const from = ymd(new Date(today.getTime() - 89 * 86400000));
  const query = `SELECT segments.date, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${from}' AND '${ymd(today)}'`;
  const gVer = process.env.GOOGLE_ADS_API_VERSION || "v26";
  const res = await fetch(`https://googleads.googleapis.com/${gVer}/customers/${custId}/googleAds:searchStream`, {
    method: "POST", headers, body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error("Google Ads: " + googleAdsError(json));
  const results = (Array.isArray(json) ? json : [json]).flatMap((x) => x.results || []);
  const byDate = {};
  for (const r of results) {
    const date = r.segments?.date;
    const cost = Number(r.metrics?.costMicros || 0) / 1e6;
    if (date) byDate[date] = (byDate[date] || 0) + cost;
  }
  const rows = Object.entries(byDate)
    .filter(([, v]) => v > 0)
    .map(([date, cost]) => ({
      external_id: `google_${date}`,
      date,
      description: `Google Ads spend ${date}`,
      vendor: "Google Ads",
      amount: round2(cost),
      category: "GTM - Digital Ads",
      bucket: "GTM - Digital Ads - Google",
      month: modelMonth(date),
      source: "google",
      status: "confirmed",
    }));
  await upsertSpend(supabase, rows);
  return { platform: "google", configured: true, days: rows.length, spend: round2(rows.reduce((s, r) => s + r.amount, 0)) };
}

exports.handler = async (event) => {
  if (event && event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  const user = await requireAuth(event || { headers: {} });
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return { statusCode: 401, headers: cors(), body: JSON.stringify({ error: "Not signed in" }) };
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  const results = [];
  const errors = [];
  for (const fn of [syncMeta, syncGoogle]) {
    try { results.push(await fn(supabase)); }
    catch (e) { errors.push(String(e.message || e)); }
  }
  const anyConfigured = results.some((r) => r.configured);
  if (tick) return { statusCode: 200, headers: cors(), body: JSON.stringify({ ok: errors.length === 0 }) };
  return {
    statusCode: 200,
    headers: cors(),
    body: JSON.stringify({
      ok: errors.length === 0,
      configured: anyConfigured,
      message: anyConfigured ? undefined : "No ad platform configured — set META_* and/or GOOGLE_ADS_* env vars.",
      results, errors,
    }),
  };
};
