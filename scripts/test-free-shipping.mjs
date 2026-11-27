import assert from "node:assert/strict";
import { freeShipPerOrder, shipFreePatch, DEFAULT_LINEUPS } from "../src/lib/pricing.js";

const formats = [
  { cans: 4, outbound_ship_cost: 5.47, ship_absorbed: false },
  { cans: 8, outbound_ship_cost: 5.67, ship_absorbed: false },
  { cans: 12, outbound_ship_cost: 5.67, ship_absorbed: true },
  { cans: 24, outbound_ship_cost: 6.25, ship_absorbed: true },
];
const packs = DEFAULT_LINEUPS["4_8_12"].packs;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

near(freeShipPerOrder(packs, formats), 0.18 * 5.67 + 0.10 * 6.25);
near(freeShipPerOrder([{ cans: 4, share: 1 }], formats), 0);
near(freeShipPerOrder([{ cans: 12, share: 2 }, { cans: 4, share: 2 }], formats), 5.67 / 2);
const eightFree = formats.map((f) => (f.cans === 8 ? { ...f, ship_absorbed: true } : f));
near(freeShipPerOrder(packs, eightFree), 0.27 * 5.67 + 0.18 * 5.67 + 0.10 * 6.25);
near(freeShipPerOrder(packs, []), 0);
near(freeShipPerOrder([], formats), 0);
near(freeShipPerOrder([{ cans: 6, share: 1 }], formats), 0);

assert.deepEqual(shipFreePatch(formats[1], true), { ship_absorbed: true, shipping_charged: 0 });
assert.deepEqual(shipFreePatch(formats[2], false), { ship_absorbed: false, shipping_charged: 5.67 });
assert.deepEqual(shipFreePatch({}, false), { ship_absorbed: false, shipping_charged: 0 });

console.log("free-shipping: all passed");
