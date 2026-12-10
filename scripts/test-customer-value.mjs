import assert from "node:assert/strict";
import { subPacks, subDelivery, subShipBox, monthsLeft, laterOrders, customerValue } from "../src/lib/customerValue.js";

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);
const lineup = [{ cans: 4, price: 29.96, share: 0.5 }, { cans: 12, price: 74.99, share: 0.5 }, { cans: 24, price: 139.98, share: 0 }];

const sp = subPacks(lineup, 30);
assert.deepEqual(sp.map((p) => p.cans), [12, 24]);
near(sp[0].share, 0.7); near(sp[1].price, 139.98);
assert.deepEqual(subPacks(lineup, 0).map((p) => p.cans), [12]);
assert.deepEqual(subPacks([], 100).map((p) => p.price), [139.98]);

const d = subDelivery(sp, 15);
near(d.cans, 0.7 * 12 + 0.3 * 24);
near(d.list, 0.7 * 74.99 + 0.3 * 139.98);
near(d.paid, d.list * 0.85);

const formats = [{ cans: 12, outbound_ship_cost: 11.96, ship_absorbed: true }, { cans: 24, outbound_ship_cost: 18, ship_absorbed: true }];
const boxes = [{ product_code: "BOX-12PK", cans_per_unit: 12, price_per_unit: 3.26 }, { product_code: "BOX-PLATE-12", cans_per_unit: 12, price_per_unit: 125 }];
const sb = subShipBox(sp, formats, boxes);
near(sb.ship, 0.7 * 11.96 + 0.3 * 18);
near(sb.box, 0.7 * 3.26 + 0.3 * 2 * 3.26);
near(subShipBox(sp, formats, [...boxes, { product_code: "BOX-24PK", cans_per_unit: 24, price_per_unit: 5 }]).box, 0.7 * 3.26 + 0.3 * 5);

near(monthsLeft(0, 12), 12); near(monthsLeft(100, 12), 1);
near(monthsLeft(8, 12), (1 - Math.pow(0.92, 12)) / 0.08);

const plain = laterOrders({ repeatRatePct: 15, custChurnPct: 8, subSharePct: 0 });
near(plain.total, monthsLeft(8, 12) * 0.15); near(plain.deliveries, 0);
const subs = laterOrders({ repeatRatePct: 15, custChurnPct: 8, subSharePct: 15, subChurnPct: 10 });
near(subs.repeats, 0.85 * monthsLeft(8, 12) * 0.15);
near(subs.deliveries, 0.15 * monthsLeft(10, 12));

const v = customerValue({ first: 10, repeat: 12, sub: 20, repeatRatePct: 15, custChurnPct: 8, subSharePct: 15, subChurnPct: 10 });
near(v.value, 10 + subs.repeats * 12 + subs.deliveries * 20);
near(v.orders, 1 + subs.total);
assert.ok(customerValue({ first: 10, repeat: 12, sub: 20, repeatRatePct: 15, custChurnPct: 8, subSharePct: 15, months: 24 }).value > v.value);
console.log("ok - customer value");
