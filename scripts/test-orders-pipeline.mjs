import assert from "node:assert/strict";
import { stageOf, orderLine, moneyOf, followUp, ordersHeadline, sortLines } from "../src/lib/ordersPipeline.js";
import { shippingOf, payoutsByOrder, fromGraphql, orderRow } from "../src/lib/shopifyOrders.js";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const base = { id: 1, created_at: "2026-12-08T10:00:00Z", financial_status: "paid", fulfillment_status: "unfulfilled", cancelled_at: null, test: false };

assert.equal(stageOf({ ...base, financial_status: "pending" }), "preorder");
assert.equal(stageOf(base), "new");
assert.equal(stageOf({ ...base, fulfillment_status: "in_progress" }), "at3pl");
assert.equal(stageOf({ ...base, fulfillment_status: "fulfilled", shipped_at: "2026-12-09T00:00:00Z" }), "shipped");
assert.equal(stageOf({ ...base, shipped_at: "2026-12-09T00:00:00Z", delivered_at: "2026-12-10T00:00:00Z" }), "delivered");
assert.equal(stageOf({ ...base, cancelled_at: "2026-12-09T00:00:00Z" }), "closed");
assert.equal(stageOf({ ...base, test: true }), "closed");
assert.equal(stageOf({ ...base, financial_status: "pending", shipped_at: "2026-12-09T00:00:00Z" }), "shipped");

assert.equal(orderLine(base, NOW).stuck, false);
assert.equal(orderLine({ ...base, created_at: "2026-12-07T10:00:00Z" }, NOW).stuck, true);
const late = orderLine({ ...base, shipped_at: "2026-12-01T00:00:00Z", fulfillment_status: "fulfilled" }, NOW);
assert.deepEqual([late.stage, late.days, late.stuck], ["shipped", 9, true]);
const failed = orderLine({ ...base, shipped_at: "2026-12-09T00:00:00Z", fulfillment_status: "fulfilled", delivery_status: "failure" }, NOW);
assert.deepEqual([failed.trouble, failed.stuck], [true, false]);
assert.equal(orderLine({ ...base, financial_status: "pending", created_at: "2026-09-06T00:00:00Z" }, NOW).stuck, false);

assert.equal(moneyOf({ ...base, financial_status: "pending" }).key, "not_charged");
assert.equal(moneyOf(base).key, "charged");
assert.equal(moneyOf({ ...base, payout_status: "scheduled" }).key, "scheduled");
assert.equal(moneyOf({ ...base, payout_status: "paid" }).label, "In the bank");
assert.equal(moneyOf({ ...base, payout_status: "failed" }).tone, "rose");

assert.equal(followUp(base, NOW), null);
assert.deepEqual(followUp({ ...base, delivered_at: "2026-12-10T00:00:00Z" }, NOW), { due: "2026-12-11T00:00:00.000Z", past: false });
assert.equal(followUp({ ...base, delivered_at: "2026-12-08T00:00:00Z" }, NOW).past, true);

const lines = [
  { ...base, id: 1, financial_status: "pending" },
  { ...base, id: 2 },
  { ...base, id: 3, fulfillment_status: "in_progress" },
  { ...base, id: 4, shipped_at: "2026-12-09T00:00:00Z", fulfillment_status: "fulfilled" },
  { ...base, id: 5, shipped_at: "2026-12-05T00:00:00Z", delivered_at: "2026-12-07T00:00:00Z", payout_status: "paid", payout_date: "2026-12-09T00:00:00Z", net: 27.82 },
  { ...base, id: 6, delivered_at: "2026-11-20T00:00:00Z", payout_status: "paid", payout_date: "2026-11-25T00:00:00Z", net: 50 },
  { ...base, id: 7, created_at: "2026-12-01T00:00:00Z" },
  { ...base, id: 8, test: true },
].map((o) => orderLine(o, NOW));
assert.deepEqual(ordersHeadline(lines, NOW), { preorder: 1, toShip: 3, onTheWay: 1, delivered7: 1, paidOut7: 27.82, paidOutOrders7: 1, needsYou: 1 });
assert.equal(sortLines(lines)[0].id, 7);

assert.equal(shippingOf([]).shipped_at, null);
const sh = shippingOf([
  { created_at: "2026-12-09T15:00:00Z", status: "success", display_status: "in_transit", in_transit_at: "2026-12-09T20:00:00Z", eta: "2026-12-12T00:00:00Z", tracking: { company: "UPS", number: "1Z9", url: "https://ups.com/1Z9" } },
  { created_at: "2026-12-08T15:00:00Z", status: "cancelled", display_status: "canceled" },
]);
assert.deepEqual(sh, { shipped_at: "2026-12-09T15:00:00Z", in_transit_at: "2026-12-09T20:00:00Z", delivered_at: null, delivery_eta: "2026-12-12T00:00:00Z", delivery_status: "in_transit", tracking_company: "UPS", tracking_number: "1Z9", tracking_url: "https://ups.com/1Z9" });
assert.equal(shippingOf([{ created_at: "2026-12-09T15:00:00Z", status: "success", display_status: "delivered", delivered_at: "2026-12-11T18:00:00Z" }]).delivered_at, "2026-12-11T18:00:00Z");
assert.equal(shippingOf([{ created_at: "a", status: "success", delivered_at: "2026-12-11T00:00:00Z" }, { created_at: "b", status: "success", display_status: "in_transit" }]).delivered_at, null);

const node = {
  legacyResourceId: "501", name: "#1020", createdAt: "2026-12-08T10:00:00Z", processedAt: "2026-12-08T10:00:00Z", updatedAt: "2026-12-09T15:00:00Z", cancelledAt: null, test: false,
  displayFinancialStatus: "PAID", displayFulfillmentStatus: "FULFILLED", tags: [], discountCodes: [], customAttributes: [], customer: { legacyResourceId: "9" },
  totalPriceSet: { shopMoney: { amount: "29.99" } }, totalShippingPriceSet: { shopMoney: { amount: "0" } }, totalRefundedSet: { shopMoney: { amount: "0" } },
  lineItems: { nodes: [{ title: "HYDRATION", variantTitle: "4-Pack", quantity: 1, originalUnitPriceSet: { shopMoney: { amount: "29.99" } } }] },
  fulfillments: [{ createdAt: "2026-12-09T15:00:00Z", deliveredAt: null, displayStatus: "IN_TRANSIT", estimatedDeliveryAt: "2026-12-12T00:00:00Z", inTransitAt: "2026-12-09T20:00:00Z", status: "SUCCESS", trackingInfo: [{ company: "UPS", number: "1Z9", url: "https://ups.com/1Z9" }] }],
};
const row = orderRow(fromGraphql(node));
assert.deepEqual([row.fulfillment_status, row.shipped_at, row.delivery_status, row.tracking_number], ["fulfilled", "2026-12-09T15:00:00Z", "in_transit", "1Z9"]);
assert.equal(orderLine({ ...row, cancelled_at: null }, NOW).stage, "shipped");
assert.equal(orderRow(fromGraphql({ ...node, fulfillments: undefined })).shipped_at, null);

const tx = (order, amount, fee, payout, status, extra = {}) => ({ type: "CHARGE", test: false, amount: { amount }, fee: { amount: fee }, net: { amount: String(Number(amount) - Number(fee)) }, transactionDate: "2026-12-08T10:00:00Z", associatedOrder: order ? { id: `gid://shopify/Order/${order}` } : null, associatedPayout: { id: payout, status }, ...extra });
const po = payoutsByOrder([
  tx(501, "29.99", "1.17", "gid://shopify/ShopifyPaymentsPayout/7", "PAID"),
  tx(502, "69.99", "2.33", "gid://shopify/ShopifyPaymentsPayout/8", "SCHEDULED"),
  tx(503, "49.99", "1.75", null, "PENDING"),
  tx(504, "10.00", "0.59", "gid://shopify/ShopifyPaymentsPayout/7", "PAID", { test: true }),
  tx(null, "-15.00", "0", "gid://shopify/ShopifyPaymentsPayout/7", "PAID", { type: "ADJUSTMENT" }),
  tx(501, "-29.99", "0", "gid://shopify/ShopifyPaymentsPayout/9", "FAILED", { type: "REFUND" }),
], [{ id: "gid://shopify/ShopifyPaymentsPayout/7", issuedAt: "2026-12-10T08:00:00Z", status: "PAID" }]);
const P = Object.fromEntries(po.map((r) => [r.id, r]));
assert.deepEqual(Object.keys(P).map(Number).sort(), [501, 502, 503]);
assert.deepEqual([P[501].payout_status, P[501].fees, P[501].net], ["failed", 1.17, -1.17]);
assert.deepEqual([P[502].payout_status, P[502].payout_date], ["scheduled", null]);
assert.equal(P[503].payout_status, "pending");
const paid = payoutsByOrder([tx(505, "29.99", "1.17", "gid://shopify/ShopifyPaymentsPayout/7", "PAID")], [{ id: "gid://shopify/ShopifyPaymentsPayout/7", issuedAt: "2026-12-10T08:00:00Z" }]);
assert.deepEqual(paid, [{ id: 505, fees: 1.17, net: 28.82, payout_status: "paid", payout_id: "gid://shopify/ShopifyPaymentsPayout/7", payout_date: "2026-12-10T08:00:00Z" }]);

console.log("orders-pipeline: all checks passed");
