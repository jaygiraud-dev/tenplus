const C = require("../../../src/lib/contentResults.js");

const BASE = "https://app.metricool.com/api";
const configured = () => !!(process.env.METRICOOL_API_TOKEN && process.env.METRICOOL_USER_ID);

async function fetchJson(url) {
  const res = await fetch(url, { method: "GET", headers: { "X-Mc-Auth": process.env.METRICOOL_API_TOKEN, Accept: "application/json" } });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch {  }
  if (!res.ok) {
    const why = (json && (json.message || json.error || json.detail)) || text.slice(0, 160) || "no reason given";
    const err = new Error(`Metricool ${res.status}: ${String(why).split(process.env.METRICOOL_API_TOKEN).join("…").slice(0, 240)}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

async function pull(platform, window, pulledAt) {
  const net = C.NETWORKS[platform];
  const qs = new URLSearchParams({ blogId: String(net.brand), userId: process.env.METRICOOL_USER_ID, from: window.from, to: window.to, timezone: "UTC" });
  let url = `${BASE}${net.path}?${qs}`;
  const byUrl = new Map();
  for (let i = 0; url; i++) {
    if (i >= C.MAX_PAGES) throw new Error(`Metricool ${platform}: more than ${C.MAX_PAGES} pages`);
    const j = await fetchJson(url);
    for (const r of C.normaliseRows(platform, j, pulledAt)) byUrl.set(r.post_url, r);
    const next = C.nextUrl(j.page, BASE);
    if (next) { const u = new URL(next); u.searchParams.set("userId", process.env.METRICOOL_USER_ID); if (!u.searchParams.has("blogId")) u.searchParams.set("blogId", String(net.brand)); url = u.toString(); }
    else url = null;
  }
  return [...byUrl.values()];
}

module.exports = { configured, pull };
