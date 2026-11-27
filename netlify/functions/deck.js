
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

const { render: renderDeck } = require("../../src/lib/deckRender.js");


const SCALER_OPEN = '<div id="deck-scaler">';
const SECTION_SPLIT = /(?=<section data-label=)/;

function splitSections(html) {
  const open = html.indexOf(SCALER_OPEN);
  if (open < 0) return null;
  const from = open + SCALER_OPEN.length;
  const closeAt = html.indexOf("</section></div></div>", from);
  if (closeAt < 0) return null;
  const bodyEnd = closeAt + "</section>".length;
  const sections = html.slice(from, bodyEnd).split(SECTION_SPLIT).filter(Boolean);
  if (!sections.length || !sections.every((s) => s.startsWith("<section data-label="))) return null;
  return { head: html.slice(0, from), sections, tail: html.slice(bodyEnd) };
}

const slideIdOf = (section) => (section.match(/data-slide-id="([^"]+)"/) || [])[1] || null;

function renumber(section, position) {
  const pad = String(position).padStart(2, "0");
  return section
    .replace(/(<section [^>]*?data-screen-label=")[^"]*(")/, `$1${pad}$2`)
    .replace(/(<span[^>]*\sdata-slide-no[^>]*>)[^<]*(<\/span>)/, `$1${pad}$2`);
}

function applyOrder(html, slideIds) {
  const split = splitSections(html);
  if (!split) return { html, reordered: false };
  const byId = new Map();
  for (const s of split.sections) {
    const id = slideIdOf(s);
    if (id) byId.set(id, s);
  }
  if (byId.size !== split.sections.length) return { html, reordered: false };

  const seen = new Set();
  const ordered = [];
  for (const id of slideIds || []) {
    if (byId.has(id) && !seen.has(id)) { seen.add(id); ordered.push(byId.get(id)); }
  }
  for (const s of split.sections) {
    const id = slideIdOf(s);
    if (!seen.has(id)) { seen.add(id); ordered.push(s); }
  }
  const numbered = ordered.map((s, i) => renumber(s, i + 1));
  const changed = numbered.some((s, i) => s !== split.sections[i]);
  return { html: split.head + numbered.join("") + split.tail, reordered: changed };
}

async function loadSlideOrder() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/deck_slide_order?id=eq.live&select=slide_ids`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const ids = rows && rows[0] && rows[0].slide_ids;
    return Array.isArray(ids) && ids.length ? ids : null;
  } catch {
    return null;
  }
}

function render(template, payload) {
  return renderDeck(template, payload.data || {});
}

exports.handler = async (event) => {
  const token =
    (event.path || "").split("/").filter(Boolean).pop() ||
    (event.queryStringParameters || {}).token;

  const deny = (code, msg) => ({
    statusCode: code,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    body: `<!doctype html><meta name="robots" content="noindex"><title>TenPlus</title>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B1F30;color:#FFFFFF;font-family:system-ui,sans-serif">
<div style="text-align:center"><div style="font-size:15px">${msg}</div>
<div style="font-size:12px;opacity:.5;margin-top:8px">Contact hendra@mytenplus.com</div></div></body>`,
  });

  if (!token || token === "deck") return deny(404, "This link isn’t valid.");
  if (!SUPABASE_URL || !SERVICE_KEY) return deny(500, "Deck is not configured.");

  let payload;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/deck_view`, {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    if (!res.ok) return deny(500, "Couldn’t load the deck.");
    payload = await res.json();
  } catch {
    return deny(500, "Couldn’t load the deck.");
  }

  if (!payload) return deny(404, "This link has expired or been revoked.");

  let template;
  try {
    template = readFileSync(join(__dirname, "deck-template.html"), "utf8");
  } catch {
    return deny(500, "Deck template missing from the deploy.");
  }

  const order = await loadSlideOrder();
  const { html: sequenced, reordered } = order ? applyOrder(template, order) : { html: template, reordered: false };

  const { html, filled, missing } = render(sequenced, payload);
  if (missing.length) console.warn(`deck: ${missing.length} unfilled slot(s) fell back to template text:`, missing.join(", "));

  return {
    statusCode: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "X-Deck-Filled": String(filled),
      "X-Deck-Order": reordered ? "custom" : "template",
    },
    body: html,
  };
};
