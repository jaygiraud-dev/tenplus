
const { createClient } = require("@supabase/supabase-js");

const VALET_SERIES = {
  "USD-CAD": "FXUSDCAD",
  "CAD-USD": "FXCADUSD",
};

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST")    return resp(405, { error: "Method not allowed" });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }

  const from = String(body.from || "").toUpperCase();
  const to   = String(body.to   || "").toUpperCase();
  const date = String(body.date || "").slice(0, 10);
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return resp(400, { error: "from, to, and ISO date required" });
  }
  if (from === to) return resp(200, { rate: 1, source: "identity", asOf: date });

  const sb = makeSb();
  if (sb) {
    const cached = await readCache(sb, from, to, date);
    if (cached) return resp(200, cached);
  }

  let result = await tryValet(from, to, date);
  if (!result) result = await tryFrankfurter(from, to, date);
  if (!result) return resp(502, { error: "Could not fetch FX rate", from, to, date });

  if (sb) await writeCache(sb, from, to, date, result);
  return resp(200, result);
};

async function tryValet(from, to, date) {
  const series = VALET_SERIES[`${from}-${to}`];
  if (!series) return null;
  const start = isoMinusDays(date, 7);
  try {
    const url = `https://www.bankofcanada.ca/valet/observations/${series}/json?start_date=${start}&end_date=${date}`;
    const r = await fetch(url);
    if (!r.ok) return null;
    const j = await r.json();
    const obs = j?.observations || [];
    for (let i = obs.length - 1; i >= 0; i--) {
      const o = obs[i];
      const v = o?.[series]?.v;
      if (v != null) return { rate: Number(v), source: "boc-valet", asOf: o.d || date };
    }
  } catch {  }
  return null;
}

async function tryFrankfurter(from, to, date) {
  try {
    const r = await fetch(`https://api.frankfurter.app/${date}?from=${from}&to=${to}`);
    if (!r.ok) return null;
    const j = await r.json();
    const rate = j?.rates?.[to];
    if (rate == null) return null;
    return { rate: Number(rate), source: "frankfurter", asOf: j?.date || date };
  } catch { return null; }
}

function makeSb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const cacheKey = (from, to, date) => `fx_rate_${from}_${to}_${date}`;

async function readCache(sb, from, to, date) {
  try {
    const { data } = await sb.from("settings").select("value").eq("key", cacheKey(from, to, date)).maybeSingle();
    if (!data?.value) return null;
    return JSON.parse(data.value);
  } catch { return null; }
}

async function writeCache(sb, from, to, date, payload) {
  try {
    await sb.from("settings").upsert([{ key: cacheKey(from, to, date), value: JSON.stringify(payload) }], { onConflict: "key" });
  } catch {  }
}

function isoMinusDays(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function resp(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}
