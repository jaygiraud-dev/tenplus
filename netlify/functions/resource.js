
const R = require("../../src/lib/resources.js");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads allow-modals",
};

function message(code, msg) {
  return {
    statusCode: code,
    headers: PAGE_HEADERS,
    body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>TenPlus</title>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B1F30;color:#FFFFFF;font-family:system-ui,sans-serif;padding:20px;box-sizing:border-box">
<div style="text-align:center"><div style="font-size:15px">${msg}</div>
<div style="font-size:12.5px;opacity:.6;margin-top:8px">Contact hendra@mytenplus.com</div></div></body>`,
  };
}

async function rpc(name, args) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  return res.json();
}

const header = (event, k) => {
  const h = event.headers || {};
  return h[k] ?? h[k.toLowerCase()] ?? Object.entries(h).find(([key]) => key.toLowerCase() === k.toLowerCase())?.[1];
};

exports.handler = async (event) => {
  const token = (event.path || "").split("/").filter(Boolean).pop() || (event.queryStringParameters || {}).t || "";
  const valid = R.TOKEN_RE.test(token);

  if (event.httpMethod === "POST") {
    const done = { statusCode: 204, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }, body: "" };
    if (!valid || !SUPABASE_URL || !SERVICE_KEY) return done;
    let b;
    try { b = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "{}"); } catch { return done; }
    if (!b || typeof b.v !== "string" || !/^[0-9a-f-]{36}$/i.test(b.v)) return done;
    try { await rpc("resource_ping", { p_token: token, p_view: b.v, p_seconds: Math.round(Number(b.s) || 0) }); }
    catch (e) { console.warn("resource ping:", e.message); }
    return done;
  }
  if (event.httpMethod !== "GET" && event.httpMethod !== "HEAD") return { statusCode: 405, body: "" };

  if (!valid) return message(404, "This link isn’t valid.");
  if (!SUPABASE_URL || !SERVICE_KEY) return message(500, "This page isn’t set up yet.");
  if (event.httpMethod === "HEAD") return { statusCode: 200, headers: PAGE_HEADERS, body: "" };

  let page;
  try {
    page = await rpc("resource_open", {
      p_token: token,
      p_device: R.deviceOf(header(event, "user-agent") || ""),
      p_place: R.placeOf(header(event, "x-nf-geo")),
    });
  } catch (e) {
    console.error("resource open:", e.message);
    return message(500, "Couldn’t load this page. Try again in a minute.");
  }
  if (!page) return message(404, "This link has expired.");
  if (page.revoked) return message(410, "This link has been turned off.");

  return { statusCode: 200, headers: PAGE_HEADERS, body: R.injectTracker(page.html, { token, viewId: page.view_id }) };
};
