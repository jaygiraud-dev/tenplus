
export const CHANNELS = [
  { key: "creators", label: "Creators" },
  { key: "events", label: "Events" },
  { key: "paid", label: "Paid support" },
  { key: "tiktok_shop", label: "TikTok Shop" },
  { key: "press", label: "Press" },
  { key: "email", label: "Email" },
  { key: "organic_social", label: "Organic social" },
  { key: "seo", label: "Search" },
  { key: "referral", label: "Word of mouth" },
  { key: "organic", label: "Organic / unattributed" },
];
export const CHANNEL_LABEL = Object.fromEntries(CHANNELS.map((c) => [c.key, c.label]));

export const CHARGED = ["paid", "partially_paid", "partially_refunded"];
export const isCharged = (o) => CHARGED.includes(o?.financial_status) && !o?.cancelled_at && !o?.test;

export const isFreeSample = (o) => (o?.free_sample != null ? !!o.free_sample : o?.subtotal_price != null && Number(o.subtotal_price) <= 0);
export const isPurchase = (o) => isCharged(o) && !isFreeSample(o);

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const lc = (s) => String(s || "").trim().toLowerCase();

export const PACKS = [4, 8, 12, 24];
export function packOf(line) {
  const text = [line?.variant_title, line?.title, line?.name, line?.sku].filter(Boolean).join(" ");
  const m = text.match(/\b(4|8|12|24)\s*-?\s*(pack|pk|cans?|ct)\b/i) || text.match(/[-_](4|8|12|24)(?:pk|p)?\b/i);
  return m ? Number(m[1]) : null;
}

export function lineItems(o) {
  return (o?.line_items || []).map((l) => ({
    sku: l.sku || null, title: l.title || l.name || "", variant: l.variant_title || null,
    quantity: Number(l.quantity) || 0, price: num(l.price), pack: packOf(l),
    plan: planName(l), subscription: isSubscriptionPlan(planName(l)),
  }));
}

export const planName = (l) => l?.selling_plan_allocation?.selling_plan?.name || null;
export function isSubscriptionPlan(name) {
  if (!name) return false;
  if (/pre-?\s?order|deposit|pay (later|on|at)|ships? (on|in|by|from)|back-?order|reserve/i.test(name)) return false;
  return /subscri|deliver(y|ed)? every|every \d|\b(weekly|monthly|bi-?weekly|quarterly)\b|auto-?ship|recurring|\bsave\b/i.test(name);
}

export function parseLanding(landing) {
  const out = { path: null, utm: {} };
  if (!landing) return out;
  let u;
  try { u = new URL(landing, "https://mytenplus.com"); } catch { return out; }
  out.path = u.pathname;
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const v = u.searchParams.get(k);
    if (v) out.utm[k.slice(4)] = v;
  }
  return out;
}

export function surveyAnswer(o) {
  const attrs = o?.note_attributes || [];
  const hit = attrs.find((a) => /hear about|hdyhau|how did you (find|hear)|where did you hear|attribution|referr?al source/i.test(a?.name || ""));
  return hit && String(hit.value || "").trim() ? String(hit.value).trim() : null;
}

export function isSubscription(o) {
  if ((o?.line_items || []).some((l) => isSubscriptionPlan(planName(l)))) return true;
  if (/subscription/i.test(o?.source_name || "")) return true;
  return String(o?.tags || "").split(",").some((t) => /subscri/i.test(t));
}

export function buildCodeBook({ events = [], waves = [], creators = [] } = {}) {
  const book = {};
  const put = (code, channel, ref) => { const k = lc(code); if (k && !book[k]) book[k] = { channel, ref: ref || null }; };
  for (const c of creators) put(c.discountCode || c.discount_code, "creators", c.name || c.handle);
  for (const w of waves) put(w.discount_code, "creators", w.name);
  for (const e of events) put(e.discount_code, "events", e.name);
  return book;
}

const QR_PATH = /^\/(qr|pages\/qr)([-/]|$)/i;
export const isQrPath = (path) => !!path && QR_PATH.test(String(path).split("?")[0]);
export const qrRef = (path) => String(path || "").split("?")[0].replace(QR_PATH, "").replace(/^\/+/, "").toLowerCase() || null;
const UTM_RULES = [
  [(u) => /creator|influencer|affiliate|ugc/.test(`${u.source} ${u.medium}`), "creators"],
  [(u) => /tiktok.?shop/.test(u.source), "tiktok_shop"],
  [(u) => /^(cpc|ppc|paid|paid_?social|paidsocial|ads?|display|boost(ed)?|retargeting)$/.test(u.medium), "paid"],
  [(u) => /klaviyo|email|newsletter|sms/.test(`${u.source} ${u.medium}`), "email"],
  [(u) => /^(pr|press|media|podcast)$/.test(u.medium) || /press/.test(u.source), "press"],
  [(u) => /event|tasting|booth|activation/.test(`${u.source} ${u.medium}`), "events"],
  [(u) => /referr?al|share|friend/.test(`${u.source} ${u.medium}`), "referral"],
  [(u) => /^(instagram|ig|tiktok|facebook|fb|linkedin|youtube|yt|pinterest|x|twitter|threads|social)$/.test(u.source) || u.medium === "social", "organic_social"],
  [(u) => /^(google|bing|duckduckgo|chatgpt|perplexity)$/.test(u.source) || u.medium === "organic", "seo"],
];
const SURVEY_RULES = [
  [/creator|influencer|tiktoker|youtuber/i, "creators"],
  [/\bad\b|\bads\b|advert|sponsored/i, "paid"],
  [/tiktok shop/i, "tiktok_shop"],
  [/event|tasting|festival|party|club|bar\b|booth|sample/i, "events"],
  [/press|article|magazine|podcast|news|blog/i, "press"],
  [/email|newsletter|text message|sms/i, "email"],
  [/friend|family|word of mouth|partner|colleague|someone/i, "referral"],
  [/google|search|chatgpt|\bai\b|perplexity|bing/i, "seo"],
  [/tiktok|instagram|insta|\big\b|facebook|linkedin|youtube|social|pinterest|threads/i, "organic_social"],
];

export function attribute({ discount_codes = [], landing_site, survey, visit_source = null, visit_utm = null } = {}, codeBook = {}) {
  for (const c of discount_codes) {
    const hit = codeBook[lc(c)];
    if (hit) return { channel: hit.channel, via: "code", ref: hit.ref || c };
  }
  const parsed = parseLanding(landing_site);
  const path = parsed.path;
  const utm = Object.keys(parsed.utm).length ? parsed.utm : (visit_utm || {});
  const u = { source: lc(utm.source), medium: lc(utm.medium), campaign: utm.campaign || null };
  if ((path && QR_PATH.test(path)) || u.medium === "qr" || /\bqr\b/i.test(visit_source || "")) {
    const channel = /creator|influencer|affiliate/.test(`${u.source} ${lc(u.campaign)} ${lc(path)}`) ? "creators" : "events";
    return { channel, via: "qr", ref: u.campaign || (path || "").replace(QR_PATH, "").replace(/^\/+/, "") || null };
  }
  if (u.source || u.medium) {
    for (const [test, channel] of UTM_RULES) if (test(u)) return { channel, via: "utm", ref: [utm.source, utm.medium, utm.campaign].filter(Boolean).join(" / ") };
  }
  if (survey) {
    for (const [re, channel] of SURVEY_RULES) if (re.test(survey)) return { channel, via: "survey", ref: survey };
  }
  return { channel: "organic", via: "none", ref: null };
}

export function orderRow(o, { codeBook = {}, emailHash = null } = {}) {
  const lines = lineItems(o);
  const codes = [...new Set([...(o.discount_codes || []).map((d) => d.code), ...(o.discount_applications || []).filter((d) => d.type === "discount_code" && d.code).map((d) => d.code)].filter(Boolean))];
  const landing = o.landing_site || o.landing_site_ref || null;
  const visit_utm = o.visit_utm || null;
  const survey = surveyAnswer(o);
  const landingUtm = parseLanding(landing).utm;
  const utm = Object.keys(landingUtm).length ? landingUtm : (visit_utm || {});
  const att = attribute({ discount_codes: codes, landing_site: landing, survey, visit_source: o.visit_source, visit_utm }, codeBook);
  const shipping = (o.shipping_lines || []).reduce((s, l) => s + num(l.price), 0);
  const refunded = o.total_refunded != null ? num(o.total_refunded) : (o.refunds || []).reduce((s, r) => s + (r.transactions || []).filter((t) => t.kind === "refund" && t.status !== "failure").reduce((a, t) => a + num(t.amount), 0), 0);
  const customer = o.customer?.id ? `customer:${o.customer.id}` : emailHash ? `email:${emailHash}` : null;
  return {
    id: o.id, name: o.name || null,
    created_at: o.created_at, processed_at: o.processed_at || null, updated_at: o.updated_at || null, cancelled_at: o.cancelled_at || null,
    test: !!o.test, financial_status: o.financial_status || null, fulfillment_status: o.fulfillment_status || null,
    source_name: o.source_name || null, customer_key: customer, currency: o.currency || null,
    total_price: num(o.total_price), subtotal_price: num(o.subtotal_price), total_discounts: num(o.total_discounts),
    total_tax: num(o.total_tax), total_shipping: Math.round(shipping * 100) / 100, total_refunded: Math.round(refunded * 100) / 100,
    line_items: lines,
    cans: lines.reduce((s, l) => s + (l.pack ? l.pack * l.quantity : 0), 0),
    packs: [...new Set(lines.map((l) => l.pack).filter(Boolean))].sort((a, b) => a - b),
    discount_codes: codes, landing_site: landing, referring_site: o.referring_site || null,
    utm, survey, subscription: isSubscription(o),
    channel: att.channel, attributed_via: att.via, attributed_ref: att.ref,
    ...shippingOf(o.fulfillments),
  };
}

export function firstOrderIds(rows) {
  const first = new Map();
  for (const r of rows) {
    if (!r.customer_key || !isPurchase(r)) continue;
    const cur = first.get(r.customer_key);
    if (!cur || r.created_at < cur.created_at || (r.created_at === cur.created_at && Number(r.id) < Number(cur.id))) first.set(r.customer_key, r);
  }
  return new Set([...first.values()].map((r) => r.id));
}

export function nextWatermark(prev, rows) {
  const latest = rows.reduce((m, r) => (r.updated_at && (!m || r.updated_at > m) ? r.updated_at : m), prev || null);
  return latest;
}
export const BACKFILL_FROM = "2025-01-01T00:00:00Z";
export function hiddenIds(raw) {
  let list = raw;
  if (typeof raw === "string") { try { list = JSON.parse(raw); } catch { list = []; } }
  return new Set((Array.isArray(list) ? list : []).map(String));
}
export const sinceFor = (watermark) => (watermark ? new Date(Date.parse(watermark) - 3600000).toISOString() : BACKFILL_FROM);

export function shippingOf(fulfillments = []) {
  const live = (fulfillments || []).filter((f) => f && f.status !== "cancelled" && f.display_status !== "canceled" && f.display_status !== "label_voided");
  if (!live.length) return { shipped_at: null, in_transit_at: null, delivered_at: null, delivery_eta: null, delivery_status: null, tracking_company: null, tracking_number: null, tracking_url: null };
  const by = (k) => live.map((f) => f[k]).filter(Boolean).sort();
  const newest = live.slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
  const allDelivered = live.every((f) => f.delivered_at || f.display_status === "delivered");
  return {
    shipped_at: by("created_at")[0] || null,
    in_transit_at: by("in_transit_at")[0] || null,
    delivered_at: allDelivered ? (by("delivered_at").pop() || null) : null,
    delivery_eta: newest.eta || null,
    delivery_status: newest.display_status || null,
    tracking_company: newest.tracking?.company || null, tracking_number: newest.tracking?.number || null, tracking_url: newest.tracking?.url || null,
  };
}

export const PAYOUT_SCOPES = ["read_shopify_payments_payouts", "read_shopify_payments_accounts"];
export const BALANCE_QUERY = `query Balance($cursor: String, $q: String) {
  shopifyPaymentsAccount {
    balanceTransactions(first: 100, after: $cursor, query: $q) {
      pageInfo { hasNextPage endCursor }
      nodes { type test amount { amount } fee { amount } net { amount } transactionDate associatedOrder { id } associatedPayout { id status } }
    }
  }
}`;
export const PAYOUTS_QUERY = `query Payouts($q: String) {
  shopifyPaymentsAccount { payouts(first: 100, query: $q) { nodes { id issuedAt status net { amount } } } }
}`;
const legacyId = (gid) => { const m = String(gid || "").match(/(\d+)$/); return m ? Number(m[1]) : null; };
export function payoutsByOrder(transactions = [], payouts = []) {
  const issued = Object.fromEntries((payouts || []).map((p) => [p.id, p.issuedAt]));
  const by = {};
  for (const t of transactions) {
    if (!t || t.test) continue;
    const id = legacyId(t.associatedOrder?.id);
    if (!id) continue;
    const r = (by[id] ||= { id, fees: 0, net: 0, statuses: [], payout_ids: [] });
    r.fees += Number(t.fee?.amount) || 0;
    r.net += Number(t.net?.amount) || 0;
    if (t.associatedPayout?.status) r.statuses.push(String(t.associatedPayout.status).toLowerCase());
    if (t.associatedPayout?.id) r.payout_ids.push(t.associatedPayout.id);
  }
  return Object.values(by).map((r) => {
    const st = r.statuses;
    const payout_status = !st.length ? "pending" : st.every((x) => x === "paid") ? "paid"
      : st.some((x) => ["failed", "action_required"].includes(x)) ? st.find((x) => ["failed", "action_required"].includes(x))
      : st.some((x) => x === "scheduled") ? "scheduled" : "pending";
    const last = r.payout_ids[r.payout_ids.length - 1] || null;
    return { id: r.id, fees: Math.round(r.fees * 100) / 100, net: Math.round(r.net * 100) / 100, payout_status, payout_id: last, payout_date: payout_status === "paid" && last ? (issued[last] || null) : null };
  });
}

const MONEY = "shopMoney { amount }";
export const ORDERS_QUERY = `query Orders($cursor: String, $q: String) {
  orders(first: 25, after: $cursor, query: $q, sortKey: UPDATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      legacyResourceId name createdAt processedAt updatedAt cancelledAt test
      displayFinancialStatus displayFulfillmentStatus sourceName email tags currencyCode
      totalPriceSet { ${MONEY} } subtotalPriceSet { ${MONEY} } totalDiscountsSet { ${MONEY} }
      totalTaxSet { ${MONEY} } totalShippingPriceSet { ${MONEY} } totalRefundedSet { ${MONEY} }
      discountCodes
      customAttributes { key value }
      customer { legacyResourceId }
      customerJourneySummary {
        firstVisit { landingPage referrerUrl source utmParameters { source medium campaign content term } }
        lastVisit { landingPage referrerUrl source utmParameters { source medium campaign content term } }
      }
      lineItems(first: 20) { nodes { title variantTitle sku quantity originalUnitPriceSet { ${MONEY} } sellingPlan { name } } }
      fulfillments(first: 5) { createdAt deliveredAt displayStatus estimatedDeliveryAt inTransitAt status trackingInfo(first: 1) { company number url } }
    }
  }
}`;
export const ordersSearch = (since) => `updated_at:>='${since}'`;

const amt = (bag) => (bag && bag.shopMoney ? bag.shopMoney.amount : null);
export function fromGraphql(n) {
  const v = n.customerJourneySummary?.lastVisit || n.customerJourneySummary?.firstVisit || null;
  const u = v?.utmParameters || null;
  const visit_utm = u ? Object.fromEntries(["source", "medium", "campaign", "content", "term"].filter((k) => u[k]).map((k) => [k, u[k]])) : null;
  return {
    id: Number(n.legacyResourceId), name: n.name,
    created_at: n.createdAt, processed_at: n.processedAt, updated_at: n.updatedAt, cancelled_at: n.cancelledAt || null,
    test: !!n.test,
    financial_status: n.displayFinancialStatus ? String(n.displayFinancialStatus).toLowerCase() : null,
    fulfillment_status: n.displayFulfillmentStatus ? String(n.displayFulfillmentStatus).toLowerCase() : null,
    source_name: n.sourceName || null, email: n.email || null, tags: (n.tags || []).join(", "), currency: n.currencyCode || null,
    total_price: amt(n.totalPriceSet), subtotal_price: amt(n.subtotalPriceSet), total_discounts: amt(n.totalDiscountsSet),
    total_tax: amt(n.totalTaxSet), shipping_lines: [{ price: amt(n.totalShippingPriceSet) }], total_refunded: amt(n.totalRefundedSet),
    discount_codes: (n.discountCodes || []).map((code) => ({ code })),
    note_attributes: (n.customAttributes || []).map((a) => ({ name: a.key, value: a.value })),
    customer: n.customer?.legacyResourceId ? { id: Number(n.customer.legacyResourceId) } : null,
    landing_site: v?.landingPage || null, referring_site: v?.referrerUrl || null,
    visit_source: v?.source || null, visit_utm: visit_utm && Object.keys(visit_utm).length ? visit_utm : null,
    fulfillments: (n.fulfillments || []).map((f) => ({
      created_at: f.createdAt, delivered_at: f.deliveredAt || null, in_transit_at: f.inTransitAt || null, eta: f.estimatedDeliveryAt || null,
      status: f.status ? String(f.status).toLowerCase() : null, display_status: f.displayStatus ? String(f.displayStatus).toLowerCase() : null,
      tracking: (f.trackingInfo || [])[0] || null,
    })),
    line_items: (n.lineItems?.nodes || []).map((l) => ({
      title: l.title, variant_title: l.variantTitle, sku: l.sku, quantity: l.quantity, price: amt(l.originalUnitPriceSet),
      selling_plan_allocation: l.sellingPlan ? { selling_plan: { name: l.sellingPlan.name } } : null,
    })),
  };
}

export function shopHost(shop) {
  const h = String(shop || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return !h ? null : h.includes(".") ? h : `${h}.myshopify.com`;
}
