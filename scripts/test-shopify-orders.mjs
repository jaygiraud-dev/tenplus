import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Module from "node:module";
import { hiddenIds, lineItems, packOf, parseLanding, surveyAnswer, isSubscription, buildCodeBook, attribute, orderRow, firstOrderIds, isCharged, isFreeSample, isPurchase, sinceFor, BACKFILL_FROM, CHANNELS } from "../src/lib/shopifyOrders.js";

assert.equal(packOf({ title: "HYDRATION — Pear Green Tea", variant_title: "4-pack" }), 4);
assert.equal(packOf({ title: "HYDRATION 12 Pack" }), 12);
assert.equal(packOf({ title: "HYDRATION", variant_title: "24 cans" }), 24);
assert.equal(packOf({ title: "Gift box", sku: "UNW-MIX-8PK" }), 8);
assert.equal(packOf({ title: "Explanation Tax Exemption Card" }), null);
assert.equal(packOf({ title: "HYDRATION 6-pack" }), null);

assert.deepEqual(parseLanding("/pages/qr-altbev?utm_source=event&utm_medium=qr&utm_campaign=altbev"), { path: "/pages/qr-altbev", utm: { source: "event", medium: "qr", campaign: "altbev" } });
assert.deepEqual(parseLanding(null), { path: null, utm: {} });

assert.equal(surveyAnswer({ note_attributes: [{ name: "gift", value: "no" }, { name: "How did you hear about us?", value: " TikTok " }] }), "TikTok");
assert.equal(surveyAnswer({ note_attributes: [] }), null);
assert.equal(isSubscription({ line_items: [{ selling_plan_allocation: { selling_plan: { name: "Subscribe & Save — every 4 weeks" } } }] }), true);
assert.equal(isSubscription({ line_items: [{ selling_plan_allocation: { selling_plan: { name: "Deliver every month" } } }] }), true);
assert.equal(isSubscription({ line_items: [{ selling_plan_allocation: { selling_plan: { name: "Pre-order" } } }] }), false);
assert.equal(isSubscription({ line_items: [{ selling_plan_allocation: { selling_plan: { name: "Preorder - pay later, ships Dec 1" } } }] }), false);
assert.equal(isSubscription({ line_items: [{ selling_plan_allocation: { selling_plan: { id: 1 } } }] }), false);
assert.deepEqual(lineItems({ line_items: [{ title: "HYDRATION", variant_title: "4-Pack", quantity: 1, selling_plan_allocation: { selling_plan: { name: "Pre-order" } } }] }).map((l) => [l.plan, l.subscription]), [["Pre-order", false]]);
assert.equal(isSubscription({ source_name: "subscription_contract", line_items: [] }), true);
assert.equal(isSubscription({ tags: "Wholesale, Subscription First Order", line_items: [] }), true);
assert.equal(isSubscription({ line_items: [{}] }), false);

const book = buildCodeBook({
  creators: [{ name: "Maya", discountCode: "MAYA15" }],
  waves: [{ name: "Creator Seeding — Wave 1", discount_code: "SEEDW1" }],
  events: [{ name: "AltBev Expo", discount_code: "ALTBEV" }, { name: "No code", discount_code: "" }],
});
assert.deepEqual(Object.keys(book).sort(), ["altbev", "maya15", "seedw1"]);
const everything = { discount_codes: ["maya15"], landing_site: "/qr-bevnet?utm_medium=qr", survey: "a friend" };
assert.deepEqual(attribute(everything, book), { channel: "creators", via: "code", ref: "Maya" });
assert.deepEqual(attribute({ ...everything, discount_codes: ["ALTBEV"] }, book), { channel: "events", via: "code", ref: "AltBev Expo" });
assert.deepEqual(attribute({ ...everything, discount_codes: ["WELCOME10-X1Y2"] }, book), { channel: "events", via: "qr", ref: "bevnet" });
assert.equal(attribute({ landing_site: "/pages/qr-maya?utm_source=creator" }, book).channel, "creators");
assert.deepEqual(attribute({ landing_site: "/products/hydration?utm_source=klaviyo&utm_medium=email&utm_campaign=bf", survey: "TikTok" }, book), { channel: "email", via: "utm", ref: "klaviyo / email / bf" });
assert.equal(attribute({ landing_site: "/?utm_source=instagram&utm_medium=paid_social" }, book).channel, "paid");
assert.equal(attribute({ landing_site: "/?utm_source=instagram&utm_medium=promo" }, book).channel, "organic_social");
assert.equal(attribute({ landing_site: "/?utm_source=tiktok" }, book).channel, "organic_social");
assert.equal(attribute({ landing_site: "/?utm_source=google&utm_medium=organic" }, book).channel, "seo");
assert.deepEqual(attribute({ landing_site: "/", survey: "Saw it on TikTok" }, book), { channel: "organic_social", via: "survey", ref: "Saw it on TikTok" });
assert.equal(attribute({ survey: "My friend Sam" }, book).channel, "referral");
assert.equal(attribute({ survey: "A creator I follow on TikTok" }, book).channel, "creators");
assert.deepEqual(attribute({ landing_site: "/collections/all" }, book), { channel: "organic", via: "none", ref: null });
assert.deepEqual(attribute({}, {}), { channel: "organic", via: "none", ref: null });
for (const c of ["creators", "events", "paid", "email", "organic"]) assert.ok(CHANNELS.some((x) => x.key === c));

const shop = (o) => ({ test: false, cancelled_at: null, currency: "USD", line_items: [], note_attributes: [], ...o });
const o1 = shop({ id: 101, name: "#1001", created_at: "2026-12-01T10:00:00-08:00", updated_at: "2026-12-01T10:00:00-08:00", financial_status: "paid",
  customer: { id: 9 }, total_price: "29.99", subtotal_price: "29.99", total_discounts: "0.00", total_tax: "0", source_name: "web",
  line_items: [{ title: "HYDRATION — Pear", variant_title: "4-pack", quantity: 1, price: "29.99", sku: "UNW-P-4" }],
  discount_codes: [{ code: "MAYA15" }], landing_site: "/products/hydration?utm_source=tiktok", shipping_lines: [{ price: "0.00" }] });
const r1 = orderRow(o1, { codeBook: book });
assert.equal(r1.customer_key, "customer:9");
assert.deepEqual([r1.cans, r1.packs, r1.channel, r1.attributed_via, r1.subscription], [4, [4], "creators", "code", false]);
assert.deepEqual(r1.utm, { source: "tiktok" });
assert.equal(orderRow(shop({ id: 1, created_at: "x" }), { emailHash: "abc" }).customer_key, "email:abc");
assert.equal(orderRow(shop({ id: 1, created_at: "x" })).customer_key, null);
const refunded = orderRow(shop({ id: 2, created_at: "x", refunds: [{ transactions: [{ kind: "refund", status: "success", amount: "10.00" }, { kind: "refund", status: "failure", amount: "99" }] }] }));
assert.equal(refunded.total_refunded, 10);

const row = (id, key, at, status = "paid", extra = {}) => ({ id, customer_key: key, created_at: at, financial_status: status, cancelled_at: null, test: false, ...extra });
const rows = [
  row(1, "customer:1", "2026-11-20T00:00:00Z", "pending"),
  row(2, "customer:1", "2026-12-03T00:00:00Z"),
  row(3, "customer:2", "2026-12-02T00:00:00Z", "partially_refunded"),
  row(4, "customer:2", "2026-12-20T00:00:00Z"),
  row(5, "customer:3", "2026-12-04T00:00:00Z", "paid", { test: true }),
  row(6, "customer:4", "2026-12-05T00:00:00Z", "paid", { cancelled_at: "2026-12-06T00:00:00Z" }),
  row(7, null, "2026-12-05T00:00:00Z"),
  row(9, "customer:5", "2026-12-07T00:00:00Z"), row(8, "customer:5", "2026-12-07T00:00:00Z"),
];
assert.deepEqual([...firstOrderIds(rows)].sort((a, b) => a - b), [2, 3, 8]);
assert.deepEqual([...firstOrderIds(rows.map((r) => (r.id === 1 ? { ...r, financial_status: "paid" } : r)))].sort((a, b) => a - b), [1, 3, 8]);
assert.equal(isCharged({ financial_status: "authorized" }), false);
assert.equal(isCharged({ financial_status: "refunded" }), false);
const freeRows = [
  row(20, "customer:9", "2026-12-01T00:00:00Z", "paid", { subtotal_price: 0, total_price: 8.5 }),
  row(21, "customer:9", "2026-12-15T00:00:00Z", "paid", { subtotal_price: 29.96 }),
  row(22, "customer:10", "2026-12-02T00:00:00Z", "paid", { subtotal_price: 0 }),
];
assert.deepEqual([...firstOrderIds(freeRows)], [21]);
assert.equal(isFreeSample({ subtotal_price: 0 }), true);
assert.equal(isFreeSample({ subtotal_price: "59.92" }), false);
assert.equal(isFreeSample({}), false);
assert.equal(isFreeSample({ free_sample: false, subtotal_price: 0 }), false);
assert.equal(isPurchase({ financial_status: "paid", subtotal_price: 0 }), false);
assert.equal(isPurchase({ financial_status: "paid", subtotal_price: 29.96 }), true);

assert.equal(sinceFor(null), BACKFILL_FROM);
assert.equal(sinceFor("2026-12-01T10:00:00.000Z"), "2026-12-01T09:00:00.000Z");

const gq = (o) => ({
  legacyResourceId: String(o.id), name: o.name || `#${o.id}`, createdAt: o.created_at, processedAt: o.created_at, updatedAt: o.updated_at,
  cancelledAt: null, test: false, displayFinancialStatus: o.status, displayFulfillmentStatus: "UNFULFILLED", sourceName: "web",
  email: o.email || null, tags: o.tags || [], currencyCode: "USD",
  totalPriceSet: { shopMoney: { amount: "29.99" } }, subtotalPriceSet: { shopMoney: { amount: "29.99" } }, totalDiscountsSet: { shopMoney: { amount: "0.0" } },
  totalTaxSet: { shopMoney: { amount: "0.0" } }, totalShippingPriceSet: { shopMoney: { amount: "5.0" } }, totalRefundedSet: { shopMoney: { amount: o.refunded || "0.0" } },
  discountCodes: o.codes || [], customAttributes: o.attrs || [], customer: o.customer ? { legacyResourceId: String(o.customer) } : null,
  customerJourneySummary: o.visit ? { firstVisit: o.firstVisit || null, lastVisit: o.visit } : null,
  lineItems: { nodes: o.lines || [] },
});
import { fromGraphql, ORDERS_QUERY, ordersSearch, shopHost } from "../src/lib/shopifyOrders.js";
const g = fromGraphql(gq({ id: 301, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", status: "PARTIALLY_REFUNDED", customer: 77, refunded: "10.00",
  attrs: [{ key: "How did you hear about us?", value: "A friend" }], tags: ["Subscription"],
  visit: { landingPage: "https://mytenplus.com/pages/qr-altbev", referrerUrl: null, source: "QR code", utmParameters: { source: "event", medium: null, campaign: "altbev", content: null, term: null } },
  lines: [{ title: "HYDRATION", variantTitle: "12-pack", sku: "UNW-12", quantity: 1, originalUnitPriceSet: { shopMoney: { amount: "69.99" } }, sellingPlan: { name: "Subscribe & Save" } }] }));
const gr = orderRow(g, { codeBook: book });
assert.deepEqual([gr.id, gr.financial_status, gr.customer_key, gr.cans, gr.subscription, gr.total_refunded, gr.total_shipping, gr.channel, gr.attributed_via],
  [301, "partially_refunded", "customer:77", 12, true, 10, 5, "events", "qr"]);
assert.deepEqual(gr.utm, { source: "event", campaign: "altbev" });
assert.equal(orderRow(fromGraphql(gq({ id: 302, created_at: "x", updated_at: "x", status: "PAID", visit: { landingPage: "https://mytenplus.com/", source: "QR code" } }))).attributed_via, "qr");
assert.equal(orderRow(fromGraphql(gq({ id: 303, created_at: "x", updated_at: "x", status: "PAID", firstVisit: { landingPage: "/?utm_source=tiktok" }, visit: { landingPage: "/?utm_source=klaviyo&utm_medium=email" } }))).channel, "email");
assert.equal(fromGraphql(gq({ id: 304, created_at: "x", updated_at: "x", status: null })).financial_status, null);
assert.equal(shopHost("tenplus"), "tenplus.myshopify.com"); assert.equal(shopHost("https://tenplus.myshopify.com/"), "tenplus.myshopify.com"); assert.equal(shopHost(""), null);
assert.equal(ordersSearch("2026-12-01T09:00:00.000Z"), "updated_at:>='2026-12-01T09:00:00.000Z'");
assert.match(ORDERS_QUERY, /sortKey: UPDATED_AT/);

const require = createRequire(import.meta.url);
const db = { settings: [], shopify_orders: [], events: [{ name: "AltBev Expo", discount_code: "ALTBEV" }], seeding_campaigns: [],
  tenplus: [{ id: 4, tasks: JSON.stringify({ influencers: [{ name: "Maya", discountCode: "MAYA15" }] }) }] };
const table = (name) => {
  const filters = [];
  const q = {
    select: () => q, eq: (k, v) => { filters.push([k, v]); return q; },
    maybeSingle: async () => ({ data: db[name].find((r) => filters.every(([k, v]) => r[k] === v)) || null, error: null }),
    upsert: async (rows, { onConflict }) => {
      for (const r of [].concat(rows)) { const i = db[name].findIndex((x) => x[onConflict] === r[onConflict]); if (i >= 0) db[name][i] = { ...db[name][i], ...r }; else db[name].push(r); }
      return { error: null };
    },
    then: (res) => res({ data: db[name], error: null }),
    update: (patch) => ({ eq: (k, v) => ({ select: async () => {
      const hit = db[name].filter((r) => r[k] === v);
      hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ id: r.id })), error: null };
    } }) }),
  };
  return q;
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@supabase/supabase-js") return { createClient: () => ({ from: table, auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) } }) };
  return realLoad.call(this, request, ...rest);
};
Object.assign(process.env, { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_KEY: "svc", SUPABASE_ANON_KEY: "anon", SHOPIFY_SHOP: "tenplus", SHOPIFY_CLIENT_ID: "cid", SHOPIFY_CLIENT_SECRET: "csecret" });
delete process.env.SHOPIFY_ACCESS_TOKEN;
let shopifyOrders = [];
const calls = [];
const PAGE = 2;
let grantedScope = "read_orders,read_customers";
const balance = [{ type: "CHARGE", test: false, amount: { amount: "59.98" }, fee: { amount: "2.04" }, net: { amount: "57.94" }, transactionDate: "2026-12-01T10:00:00Z", associatedOrder: { id: "gid://shopify/Order/202" }, associatedPayout: { id: "gid://shopify/ShopifyPaymentsPayout/7", status: "PAID" } }];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.endsWith("/admin/oauth/access_token")) {
    const p = new URLSearchParams(init.body);
    calls.push({ kind: "token", url, grant: p.get("grant_type"), id: p.get("client_id"), secret: p.get("client_secret") });
    const ok = p.get("client_secret") === "csecret";
    return { ok, status: ok ? 200 : 400, json: async () => (ok ? { access_token: "tok24h", scope: grantedScope, expires_in: 86399 } : { error: "invalid_client" }) };
  }
  const req = JSON.parse(init.body);
  if (/query Balance/.test(req.query)) { calls.push({ kind: "balance", q: req.variables.q }); return { ok: true, status: 200, json: async () => ({ data: { shopifyPaymentsAccount: { balanceTransactions: { nodes: balance, pageInfo: { hasNextPage: false, endCursor: null } } } } }), text: async () => "" }; }
  if (/query Payouts/.test(req.query)) { calls.push({ kind: "payouts", q: req.variables.q }); return { ok: true, status: 200, json: async () => ({ data: { shopifyPaymentsAccount: { payouts: { nodes: [{ id: "gid://shopify/ShopifyPaymentsPayout/7", issuedAt: "2026-12-04T08:00:00Z", status: "PAID", net: { amount: "57.81" } }] } } } }), text: async () => "" }; }
  calls.push({ kind: "graphql", url, token: init.headers["X-Shopify-Access-Token"], q: req.variables.q, cursor: req.variables.cursor });
  const since = req.variables.q.match(/>='([^']+)'/)[1];
  const list = shopifyOrders.filter((o) => o.updated_at >= since).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const start = req.variables.cursor ? Number(req.variables.cursor) : 0;
  const nodes = list.slice(start, start + PAGE).map(gq);
  const hasNextPage = start + PAGE < list.length;
  return { ok: true, status: 200, json: async () => ({ data: { orders: { nodes, pageInfo: { hasNextPage, endCursor: hasNextPage ? String(start + PAGE) : null } } } }), text: async () => "" };
};
const { handler } = require("../netlify/functions/shopify-orders.js");
const call = (body = {}) => handler({ httpMethod: "POST", headers: { authorization: "Bearer svc" }, body: JSON.stringify(body) });

shopifyOrders = [
  { id: 201, created_at: "2026-11-20T10:00:00Z", updated_at: "2026-11-20T10:00:00Z", status: "PENDING", customer: 1, lines: [{ title: "HYDRATION", variantTitle: "8-pack", quantity: 1 }] },
  { id: 202, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", status: "PAID", customer: 2, codes: ["maya15"], lines: [{ title: "HYDRATION", variantTitle: "4-pack", quantity: 2 }] },
  { id: 203, created_at: "2026-12-02T10:00:00Z", updated_at: "2026-12-02T10:00:00Z", status: "PAID", customer: null, email: "Guest@Example.com ", visit: { landingPage: "https://mytenplus.com/pages/qr-altbev" } },
];
let res = await call();
let out = JSON.parse(res.body);
assert.equal(res.statusCode, 200, res.body);
assert.deepEqual([out.fetched, out.upserted, out.more], [3, 3, false]);
assert.deepEqual([out.scopes, out.all_orders], [["read_orders", "read_customers"], false]);
assert.deepEqual(calls[0], { kind: "token", url: "https://tenplus.myshopify.com/admin/oauth/access_token", grant: "client_credentials", id: "cid", secret: "csecret" });
const gcalls = calls.filter((c) => c.kind === "graphql");
assert.equal(gcalls.length, 2);
assert.ok(gcalls.every((c) => c.token === "tok24h" && c.url.startsWith("https://tenplus.myshopify.com/admin/api/") && c.url.endsWith("/graphql.json")));
assert.equal(gcalls[0].q, ordersSearch(BACKFILL_FROM));
assert.deepEqual(gcalls.map((c) => c.cursor), [null, "2"]);
const stored = (id) => db.shopify_orders.find((r) => r.id === id);
assert.deepEqual([stored(202).channel, stored(202).attributed_ref, stored(202).cans], ["creators", "Maya", 8]);
assert.equal(stored(203).channel, "events");
assert.match(stored(203).customer_key, /^email:[0-9a-f]{32}$/);
assert.ok(!JSON.stringify(db.shopify_orders).toLowerCase().includes("example.com"), "no raw email stored");
assert.equal(db.settings.find((s) => s.key === "shopify_orders_watermark").value, "2026-12-02T10:00:00Z");
assert.deepEqual([...firstOrderIds(db.shopify_orders)].sort(), [202, 203]);

calls.length = 0;
shopifyOrders[0] = { ...shopifyOrders[0], status: "PAID", updated_at: "2026-12-05T09:00:00Z" };
out = JSON.parse((await call()).body);
assert.equal(calls.find((c) => c.kind === "graphql").q, ordersSearch("2026-12-02T09:00:00.000Z"));
assert.deepEqual([out.fetched, out.watermark], [2, "2026-12-05T09:00:00Z"]);
assert.equal(db.shopify_orders.length, 3);
assert.deepEqual([...firstOrderIds(db.shopify_orders)].sort(), [201, 202, 203]);

assert.deepEqual([...hiddenIds('["201", 202]')], ["201", "202"]);
assert.equal(hiddenIds("not json").size, 0); assert.equal(hiddenIds(null).size, 0);
db.settings.push({ key: "shopify_orders_hidden", value: JSON.stringify(["203"]) });
db.shopify_orders = db.shopify_orders.filter((r) => r.id !== 203);
out = JSON.parse((await call({ action: "backfill" })).body);
assert.deepEqual([out.fetched, out.upserted], [3, 2]);
assert.equal(db.shopify_orders.some((r) => r.id === 203), false);
db.settings = db.settings.filter((s) => s.key !== "shopify_orders_hidden");

calls.length = 0;
await call({ action: "backfill" });
assert.equal(calls.find((c) => c.kind === "graphql").q, ordersSearch(BACKFILL_FROM));

process.env.SHOPIFY_ACCESS_TOKEN = "shpat_old";
calls.length = 0;
await call();
assert.deepEqual([calls.some((c) => c.kind === "token"), calls[0].token], [false, "shpat_old"]);
delete process.env.SHOPIFY_ACCESS_TOKEN;

process.env.SHOPIFY_CLIENT_SECRET = "wrong";
calls.length = 0;
res = await call();
assert.equal(res.statusCode, 502);
assert.match(JSON.parse(res.body).error, /Shopify token 400: invalid_client/);
assert.equal(calls.filter((c) => c.kind === "graphql").length, 0);
process.env.SHOPIFY_CLIENT_SECRET = "csecret";

const keep = globalThis.fetch;
globalThis.fetch = async (url) => String(url).endsWith("/access_token")
  ? { ok: false, status: 400, text: async () => "<html><head><style>* { border:0; margin:0 }</style></head><body><p>Oauth error shop_not_permitted: Client credentials cannot be performed on this shop.</p></body></html>" }
  : keep(url);
res = await call();
assert.match(JSON.parse(res.body).error, /^Shopify token 400: Oauth error shop_not_permitted: Client credentials cannot be performed on this shop\.$/);
globalThis.fetch = keep;

const okFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => String(url).endsWith("/access_token") ? okFetch(url, init)
  : { ok: true, status: 200, json: async () => ({ errors: [{ message: "Access denied for orders field. Required access: `read_orders` access scope." }] }), text: async () => "" };
res = await call();
assert.equal(res.statusCode, 502);
assert.match(JSON.parse(res.body).error, /read_orders/);

globalThis.fetch = okFetch;
calls.length = 0;
let po = JSON.parse((await call()).body);
assert.deepEqual([po.ok, po.payouts], [true, { skipped: "needs read_shopify_payments_payouts + read_shopify_payments_accounts" }]);
assert.equal(calls.some((c) => c.kind === "balance"), false);
grantedScope = "read_orders,read_customers,read_all_orders,read_shopify_payments_payouts,read_shopify_payments_accounts";
calls.length = 0;
po = JSON.parse((await call()).body);
assert.deepEqual(po.payouts, { transactions: 1, orders: 1 });
assert.match(calls.find((c) => c.kind === "balance").q, /^processed_at:>='\d{4}-\d{2}-\d{2}'$/);
const p202 = db.shopify_orders.find((r) => r.id === 202);
assert.deepEqual([p202.fees, p202.net, p202.payout_status, p202.payout_date], [2.04, 57.94, "paid", "2026-12-04T08:00:00Z"]);
globalThis.fetch = async (url, init) => /query Balance/.test(String(init?.body || "")) ? { ok: true, status: 200, json: async () => ({ errors: [{ message: "Access denied for shopifyPaymentsAccount field." }] }), text: async () => "" } : okFetch(url, init);
po = JSON.parse((await call()).body);
assert.equal(po.ok, true); assert.match(po.payouts.error, /Access denied/);
globalThis.fetch = okFetch;
grantedScope = "read_orders,read_customers";

delete process.env.SHOPIFY_CLIENT_ID;
res = await call();
assert.equal(res.statusCode, 503);
assert.match(JSON.parse(res.body).error, /SHOPIFY_CLIENT_ID/);

console.log("shopify-orders: all checks passed");
