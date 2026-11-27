
export const STATUSES = [
  { key: "idea", label: "Idea", blurb: "On the list, nothing asked yet" },
  { key: "need_address", label: "Need address", blurb: "Waiting on their address" },
  { key: "ready_to_order", label: "Ready to order", blurb: "Make the $0 order in Shopify" },
  { key: "order_created", label: "Order created", blurb: "In Shopify, not shipped yet" },
  { key: "shipped", label: "Shipped", blurb: "On its way" },
  { key: "delivered", label: "Delivered", blurb: "In their hands" },
];
export const STATUS = Object.fromEntries(STATUSES.map((s, i) => [s.key, { ...s, rank: i }]));
export const statusLabel = (k) => STATUS[k]?.label || k || "—";
export const rank = (k) => STATUS[k]?.rank ?? -1;

export const TYPES = {
  creator: "Creator",
  friend_family: "Friends & family",
  press: "Press",
  partner: "Partner",
  retailer: "Retailer",
  event: "Event contact",
};
export const typeLabel = (k) => TYPES[k] || k || "—";
export const PACKS = ["4-pack", "8-pack", "other"];
export const CAN_COST = 2;
export const packCans = (p) => (p === "8-pack" ? 8 : p === "4-pack" ? 4 : 0);
export const REVIEW_WAIT_DAYS = 21;

const s = (v) => String(v ?? "").trim();
const DAY = 86400000;

export const hasAddress = (g) => !!(s(g?.address1) && s(g?.city) && s(g?.state) && s(g?.zip));
export const isUS = (g) => ["", "US", "USA", "UNITED STATES"].includes(s(g?.country).toUpperCase());
export function addressLines(g) {
  if (!g) return [];
  const cityLine = [s(g.city), [s(g.state), s(g.zip)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [s(g.address1), s(g.address2), cityLine, isUS(g) ? "" : s(g.country)].filter(Boolean);
}
export const addressText = (g) => addressLines(g).join(", ");

export const FAMILY_RE = /\b(family|mum|mom|mother|dad|father|sister|brother|sis|bro|aunt|auntie|uncle|cousin|grand(ma|pa|mother|father)?|nan|nana|niece|nephew|in-?law|son|daughter|step)\b/i;
export const reviewAskDefault = (howWeKnow) => !FAMILY_RE.test(s(howWeKnow));

export function statusPatch(g, to, { why = "", by = "", ship_date, delivered_at } = {}) {
  if (!STATUS[to]) throw new Error(`Unknown status: ${to}`);
  if (g.status === to) return null;
  const next = { ...g, ...(ship_date ? { ship_date } : {}), ...(delivered_at ? { delivered_at } : {}) };
  if (rank(to) >= rank("ready_to_order") && !hasAddress(next)) throw new Error("Add their full address first (street, city, state, ZIP).");
  if (rank(to) >= rank("shipped") && !next.ship_date) throw new Error("Add the ship date first.");
  if (to === "delivered" && !next.delivered_at) throw new Error("Add the delivery date first.");
  if (to === "idea" && rank(g.status) >= rank("order_created") && !s(why)) throw new Error("Say why you're moving an ordered gift back to Idea.");
  const p = { status: to, status_why: s(why) || null, updated_by: by || null };
  if (ship_date) p.ship_date = ship_date;
  if (delivered_at) p.delivered_at = delivered_at;
  return p;
}
export function addressStatus(g) {
  if (rank(g.status) >= rank("order_created")) return g.status;
  if (hasAddress(g)) return g.status === "need_address" ? "ready_to_order" : g.status;
  return g.status === "ready_to_order" ? "need_address" : g.status;
}

export function giftCost(g, postage = {}) {
  const product = g.cost_product != null ? Number(g.cost_product) || 0 : packCans(g.pack) * CAN_COST;
  const shipping = g.cost_shipping != null ? Number(g.cost_shipping) || 0 : Number(postage[g.pack]) || 0;
  return { product, shipping, total: Math.round((product + shipping) * 100) / 100 };
}

export function topBand(gifts = [], postage = {}) {
  const live = gifts;
  const by = Object.fromEntries(STATUSES.map((x) => [x.key, 0]));
  let cost = 0, forecast = 0, asked = 0, received = 0, toAsk = 0;
  for (const g of live) {
    by[g.status] = (by[g.status] || 0) + 1;
    const c = giftCost(g, postage).total;
    forecast += c;
    if (g.status !== "idea") cost += c;
    if (g.review_asked_at || g.klaviyo_added_at) asked++;
    if (g.review_received_at) received++;
    if (g.review_ask_ok) toAsk++;
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  return { total: live.length, by, ordered: by.order_created, ready: by.ready_to_order, shipped: by.shipped + by.delivered, delivered: by.delivered, cost: r2(cost), forecast: r2(forecast), asked, received, toAsk };
}

export function orderDetails(g) {
  return [
    s(g.name),
    ...addressLines(g),
    s(g.phone) ? `Phone: ${s(g.phone)}` : "",
    s(g.email) ? `Email: ${s(g.email)}` : "",
    `Pack: ${g.pack === "other" ? "see notes" : g.pack || "4-pack"}`,
    s(g.gift_note) ? `Gift note: ${s(g.gift_note)}` : "",
  ].filter(Boolean).join("\n");
}

export function yourMove(gifts = [], { today = new Date().toISOString() } = {}) {
  const t = Date.parse(today);
  const out = [];
  const need = gifts.filter((g) => g.status === "need_address");
  if (need.length) out.push({ key: "need_address", tone: "amber", title: `${need.length} need${need.length === 1 ? "s" : ""} an address`, sub: need.map((g) => g.name).join(", "), ids: need.map((g) => g.id) });
  const ready = gifts.filter((g) => g.status === "ready_to_order");
  if (ready.length) out.push({ key: "ready_to_order", tone: "rose", title: `${ready.length} pack${ready.length === 1 ? "" : "s"} ready to order in Shopify`, sub: "Make a $0 order for each (100% off code, gift note on the order). Details below to copy.", ids: ready.map((g) => g.id), details: ready });
  const abroad = gifts.filter((g) => !isUS(g) && rank(g.status) < rank("shipped"));
  if (abroad.length) out.push({ key: "not_us", tone: "amber", title: `${abroad.length} outside the US`, sub: "The site ships US only, and Canada means customs. Check before ordering.", ids: abroad.map((g) => g.id) });
  const noReview = gifts.filter((g) => g.status === "delivered" && g.delivered_at && !g.review_received_at && !g.review_asked_at && !g.klaviyo_added_at && g.review_ask_ok && t - Date.parse(g.delivered_at) >= REVIEW_WAIT_DAYS * DAY);
  if (noReview.length) out.push({ key: "no_review", tone: "amber", title: `${noReview.length} delivered ${REVIEW_WAIT_DAYS}+ days ago, no review ask`, sub: noReview.map((g) => g.name).join(", "), ids: noReview.map((g) => g.id) });
  return out;
}

const norm = (x) => s(x).toLowerCase().replace(/^@/, "");
const KIND_ORDER = { creator: 0, press: 1, retailer: 2, gift: 3 };
export function peopleFrom({ creators = [], press = [], accounts = [], gifts = [] } = {}) {
  const out = [];
  for (const c of creators) {
    if (c.stage === "dropped") continue;
    out.push({ kind: "creator", id: c.id, name: s(c.name) || (c.handle ? `@${c.handle}` : "Creator"), email: s(c.email), sub: [c.handle ? `@${c.handle}` : "", c.city].filter(Boolean).join(" · "), phone: s(c.phone), addressText: s(c.address), handle: s(c.handle) });
  }
  for (const p of press) {
    if (!s(p.contact) && !s(p.outlet)) continue;
    out.push({ kind: "press", id: String(p.id), name: s(p.contact) || s(p.outlet), email: s(p.email), sub: s(p.outlet) });
  }
  for (const a of accounts) {
    out.push({ kind: "retailer", id: a.id, name: s(a.contact_name) && !/^via /i.test(s(a.contact_name)) ? `${s(a.contact_name)} (${s(a.name)})` : s(a.name), email: s(a.email), sub: [s(a.name), [s(a.city), s(a.state)].filter(Boolean).join(", ")].filter(Boolean).join(" · "), phone: s(a.phone), account: a });
  }
  const seenGift = new Set();
  for (const g of gifts) {
    if (g.creator_id || g.press_id || g.crm_account_id) continue;
    const k = norm(g.email) || norm(g.name);
    if (seenGift.has(k)) continue;
    seenGift.add(k);
    out.push({ kind: "gift", id: g.id, name: s(g.name), email: s(g.email), sub: [typeLabel(g.recipient_type), s(g.how_we_know_them)].filter(Boolean).join(" · "), gift: g });
  }
  return out;
}
export function findPeople(q, people = [], limit = 8) {
  const t = norm(q);
  if (t.length < 2) return [];
  const words = t.split(/\s+/).filter(Boolean);
  const hit = people.filter((p) => {
    const hay = `${p.name} ${p.email} ${p.sub} ${p.handle || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const best = new Map();
  for (const p of hit.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])) {
    const k = norm(p.email) || norm(p.name);
    if (!best.has(k)) best.set(k, p);
  }
  const exact = (p) => (norm(p.name) === t || norm(p.email) === t ? 0 : norm(p.name).startsWith(t) ? 1 : 2);
  return [...best.values()].sort((a, b) => exact(a) - exact(b) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name)).slice(0, limit);
}
export const KIND_LABEL = { creator: "Creator", press: "Press", retailer: "Retail account", gift: "Gift list" };

export function linkPatch(p) {
  if (!p) return {};
  if (p.kind === "creator") return { recipient_type: "creator", creator_id: p.id, name: p.name, email: p.email || null, phone: p.phone || null };
  if (p.kind === "press") return { recipient_type: "press", press_id: p.id, name: p.name, email: p.email || null, how_we_know_them: p.sub || null };
  if (p.kind === "retailer") return { recipient_type: "retailer", crm_account_id: p.id, name: p.name, email: p.email || null, phone: p.phone || null, city: s(p.account?.city) || null, state: s(p.account?.state) || null };
  if (p.kind === "gift") {
    const g = p.gift || {};
    const keep = ["recipient_type", "name", "how_we_know_them", "email", "phone", "address1", "address2", "city", "state", "zip", "country"];
    return Object.fromEntries(keep.map((k) => [k, g[k] ?? null]));
  }
  return {};
}
export function linkedTo(g) {
  if (g.creator_id) return { kind: "creator", label: "Creator card", nav: { tab: "marketing", sub: "influencer", card: g.creator_id } };
  if (g.press_id) return { kind: "press", label: "Press list", nav: { tab: "marketing", sub: "pr" } };
  if (g.crm_account_id) return { kind: "retailer", label: "Retail account", nav: { tab: "marketing", sub: "crm" } };
  return null;
}

export function filterGifts(gifts = [], { q = "", type = "", campaign = "" } = {}) {
  const t = norm(q);
  return gifts.filter((g) => (!type || g.recipient_type === type) && (!campaign || campaign === "all" || g.campaign_id === campaign)
    && (!t || `${g.name} ${g.email} ${g.how_we_know_them} ${g.city} ${g.shopify_order_name} ${g.notes}`.toLowerCase().includes(t)));
}
export function reviewState(g) {
  if (g.review_received_at) return "Review in";
  if (g.review_asked_at || g.klaviyo_added_at) return "Asked";
  if (!g.review_ask_ok) return "Not asking";
  return rank(g.status) >= rank("shipped") ? "To ask" : "";
}

export function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  const src = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += ch;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  const [head = [], ...body] = rows.filter((r) => r.some((c) => s(c)));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [s(h), s(r[i])])));
}
const SHEET_STATUS = { "idea": "idea", "need address": "need_address", "ready to order": "ready_to_order", "order created": "order_created", "shipped": "shipped", "delivered": "delivered" };
const yes = (v) => /^(y|yes|true|ok|✓|x)$/i.test(s(v));
const no = (v) => /^(n|no|false)$/i.test(s(v));
export function sheetDate(v) {
  const t = s(v);
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; }
  const d = Date.parse(t);
  return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : null;
}
const col = (r, ...names) => { for (const n of names) for (const k of Object.keys(r)) if (k.toLowerCase().startsWith(n.toLowerCase())) return s(r[k]); return ""; };
export function sheetRowToGift(r, { campaignId = null } = {}) {
  const how = col(r, "How we know");
  const reviewCell = col(r, "Review ask");
  const pack = /8/.test(col(r, "Pack")) ? "8-pack" : /4/.test(col(r, "Pack")) || !col(r, "Pack") ? "4-pack" : "other";
  const g = {
    recipient_type: "friend_family",
    name: col(r, "Name"),
    added_by: col(r, "Added by") || null,
    how_we_know_them: how || null,
    email: col(r, "Email") || null,
    phone: col(r, "Phone") || null,
    address1: col(r, "Street", "Address") || null,
    address2: col(r, "Apt") || null,
    city: col(r, "City") || null,
    state: col(r, "State") || null,
    zip: col(r, "ZIP", "Zip", "Postal") || null,
    country: col(r, "Country") || "US",
    pack,
    gift_note: col(r, "Gift note") || null,
    review_ask_ok: yes(reviewCell) ? true : no(reviewCell) ? false : reviewAskDefault(how),
    status: SHEET_STATUS[col(r, "Status").toLowerCase()] || "idea",
    shopify_order_name: col(r, "Shopify order") || null,
    ship_date: sheetDate(col(r, "Ship date")),
    campaign_id: campaignId,
    notes: col(r, "Notes") || null,
  };
  const extra = [];
  if (pack === "other" && col(r, "Pack")) extra.push(`Pack on the sheet: ${col(r, "Pack")}`);
  const kl = col(r, "On Klaviyo");
  if (yes(kl)) g.klaviyo_added_at = new Date().toISOString();
  else if (kl && !no(kl)) extra.push(`On Klaviyo review list? ${kl}`);
  if (col(r, "Status") && !SHEET_STATUS[col(r, "Status").toLowerCase()]) extra.push(`Status on the sheet: ${col(r, "Status")}`);
  if (rank(g.status) >= rank("ready_to_order") && !hasAddress(g)) { extra.push(`Sheet said ${statusLabel(g.status)}, but the address isn't complete`); g.status = "need_address"; }
  if (rank(g.status) >= rank("shipped") && !g.ship_date) { extra.push(`Sheet said ${statusLabel(g.status)} with no ship date`); g.status = "order_created"; }
  if (g.status === "delivered" && !g.delivered_at) { g.delivered_at = g.ship_date ? `${g.ship_date}T12:00:00Z` : null; if (!g.delivered_at) g.status = "shipped"; }
  if (extra.length) g.notes = [g.notes, ...extra].filter(Boolean).join("\n");
  g.status_why = "From the Christmas sheet";
  return g;
}
export function matchPerson(g, people = []) {
  const e = norm(g.email), n = norm(g.name);
  const pool = people.filter((p) => p.kind !== "gift");
  return (e && pool.find((p) => norm(p.email) === e)) || (n && pool.find((p) => norm(p.name) === n)) || null;
}
export function importPlan(sheetRows = [], { existing = [], people = [], campaignId = null } = {}) {
  const have = new Set(existing.filter((g) => g.campaign_id === campaignId).map((g) => norm(g.name)));
  const add = [], skip = [];
  for (const r of sheetRows) {
    const g = sheetRowToGift(r, { campaignId });
    if (!g.name) { skip.push({ row: r, why: "no name" }); continue; }
    if (have.has(norm(g.name))) { skip.push({ row: r, why: "already in the OS" }); continue; }
    have.add(norm(g.name));
    const p = matchPerson(g, people);
    if (p) {
      const l = linkPatch(p);
      g.recipient_type = l.recipient_type;
      for (const k of ["creator_id", "press_id", "crm_account_id"]) if (l[k]) g[k] = l[k];
      if (!g.email && l.email) g.email = l.email;
      g.linked = `${KIND_LABEL[p.kind]}: ${p.name}`;
    }
    add.push(g);
  }
  return { add, skip };
}
