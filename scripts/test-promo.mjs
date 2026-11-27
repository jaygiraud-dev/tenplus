import assert from "node:assert/strict";
import { onHand, onOrderQty, isLow, usedInWindow, promoForecastByMonth, orderCost, rollup, monthOf } from "../src/lib/promo.js";

const items = [{ id: "a", name: "Koozies", unit_cost: 1.5, reorder_point: 100 }, { id: "b", name: "Banner", unit_cost: 80, reorder_point: 0 }];
const orders = [
  { id: "o1", item_id: "a", qty: 500, unit_cost: 1.5, status: "received", received_at: "2026-09-01" },
  { id: "o2", item_id: "a", qty: 300, unit_cost: 1.4, status: "ordered", expected_at: "2026-10-15" },
  { id: "o3", item_id: "a", qty: 200, unit_cost: 1.4, status: "planned", expected_at: "2027-04-01" },
  { id: "o4", item_id: "a", qty: 999, unit_cost: 1.4, status: "cancelled", expected_at: "2026-11-01" },
  { id: "o5", item_id: "b", qty: 2, unit_cost: 80, status: "received", received_at: "2026-08-20" },
];
const usage = [
  { id: "u1", item_id: "a", qty: 200, used_at: "2026-09-05", event_id: "e1" },
  { id: "u2", item_id: "a", qty: 250, used_at: "2026-08-01" },
  { id: "u3", item_id: "a", qty: -10, used_at: "2026-09-06", purpose: "count correction" },
  { id: "u4", item_id: "b", qty: 1, used_at: "2026-09-02" },
];

assert.equal(onHand("a", orders, usage), 500 - 200 - 250 + 10);
assert.equal(onHand("b", orders, usage), 1);
assert.equal(onOrderQty("a", orders), 500);
assert.equal(orderCost(orders[1]), 420);
assert.equal(monthOf("2027-04-01"), 16);

assert.equal(isLow(items[0], 60), true);
assert.equal(isLow({ ...items[0], low_ack_qty: 60 }, 60), false);
assert.equal(isLow({ ...items[0], low_ack_qty: 60 }, 40), true);
assert.equal(isLow(items[1], 1), false);
assert.equal(isLow(items[1], 0), true);

assert.equal(usedInWindow("a", usage, "2026-09-07", 30), 200);
assert.equal(usedInWindow("a", usage, "2026-10-20", 30), 0);

const fc = promoForecastByMonth(orders);
assert.deepEqual(fc, { 10: 420, 16: 280 });

const r = rollup(items[0], orders, usage, "2026-09-07");
assert.equal(r.onHand, 60); assert.equal(r.onOrder, 500); assert.equal(r.used30, 200); assert.equal(r.low, true); assert.equal(r.value, 90);
console.log("promo: all tests passed");
