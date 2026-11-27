import assert from "node:assert/strict";
import { buildPackEcon } from "../src/lib/channelEconomics.js";
import { floorPricePerCan, distributorStack, marginSource, readTargetGm, DEFAULT_TARGET_GM } from "../src/lib/distributorEcon.js";

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} ≠ ${b}`);

near(floorPricePerCan({ cogsPerCan: 1.5, targetGmPct: 40 }), 2.5, "1.50 / 0.6");
near(floorPricePerCan({ cogsPerCan: 1.5, targetGmPct: 40, commissionPct: 10 }), 1.5 / 0.6 / 0.9, "a platform fee raises the floor");
near(floorPricePerCan({ cogsPerCan: 1.5 }), 2.5, "40% by default");
assert.equal(floorPricePerCan({ cogsPerCan: null }), null);
assert.equal(floorPricePerCan({ cogsPerCan: 1.5, targetGmPct: 100 }), null);
assert.equal(DEFAULT_TARGET_GM, 40);
assert.equal(readTargetGm("35"), 35);
assert.equal(readTargetGm(null), 40);
assert.equal(readTargetGm(120), 40);

assert.deepEqual(marginSource(""), { assumption: true, label: "Assumption — no distributor has quoted" });
assert.deepEqual(marginSource(" Breakthru, 2026-12-03 "), { assumption: false, label: "Quoted: Breakthru, 2026-12-03" });

const rows = [{ pack: "4-pack", cans: 4, pack_mfg_cogs: 6, pack_inbound_freight: 0.0868 }];
const pe = buildPackEcon(rows, { single: 7.49, "4-pack": 29.96 }, 1.6545);
const ch = { key: "distributor_keytrax", pack: "4-pack", retail_margin_pct: 42, margin_pct: 25, commission_pct: 0 };
const s = distributorStack(pe["4-pack"], ch, { targetGmPct: 40 });
near(s.shelf, 7.49, "shelf / can");
near(s.retailerPays, 7.49 * 0.58, "the store pays the distributor");
near(s.tenplusPrice, 7.49 * 0.58 * 0.75, "the distributor pays TenPlus");
near(s.cogs, 1.6545 + 0.0217, "blended COGS + inbound freight");
near(s.floor, (1.6545 + 0.0217) / 0.6, "floor at 40%");
near(s.tenplusGmPct, (s.tenplusPrice - s.cogs) / s.tenplusPrice * 100, "TenPlus's margin at today's price");
near(s.headroom, s.tenplusPrice - s.floor, "headroom over the floor");
near(s.shelfAtFloor, s.floor / (0.58 * 0.75), "the shelf price the floor implies");
assert.equal(s.belowFloor, false);
assert.equal(s.retailerMarginPct, 42);
assert.equal(s.distributorMarginPct, 25);

const deep = distributorStack(pe["4-pack"], { ...ch, margin_pct: 45, retail_margin_pct: 50 }, { targetGmPct: 40 });
assert.equal(deep.belowFloor, true);
assert.ok(deep.headroom < 0);
const fee = distributorStack(pe["4-pack"], { ...ch, commission_pct: 5 }, { targetGmPct: 40 });
near(fee.net, fee.tenplusPrice * 0.95, "net after the fee");
assert.ok(fee.floor > s.floor);
assert.equal(distributorStack({ cans: 0, msrp: 0, cogs: 0 }, ch), null);

console.log("distributor econ: ok");
