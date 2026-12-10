import assert from "node:assert/strict";
import { buildPackEcon, channelPackEcon, wholesaleFromAccounts } from "../src/lib/channelEconomics.js";

const rows = [
  { pack: "12-pack", cans: 12, pack_mfg_cogs: 18, pack_inbound_freight: 1.2 },
  { pack: "24-pack", cans: 24, pack_mfg_cogs: 36, pack_inbound_freight: 2.4 },
];
const prices = { single: 7.49, "12-pack": 69.99, "24-pack": 139.98 };
const pe = buildPackEcon(rows, prices, 1.5);

assert.equal(pe.single.cans, 1);
assert.equal(pe.single.msrp, 7.49);
assert.ok(Math.abs(pe.single.cogs - (1.5 + 0.1)) < 1e-9, "a can of the 24-pack: $1.50 made + $0.10 freight");

const kava = { key: "kava_bar", margin_pct: 50, retail_margin_pct: 0, commission_pct: 0, wholesale_per_can: 3.75 };
const k1 = channelPackEcon(pe.single, kava);
assert.equal(k1.wholesale, 3.75);
assert.equal(k1.fixed, true);
assert.ok(Math.abs(k1.storeMargin - (1 - 3.75 / 7.49) * 100) < 1e-9);
assert.equal(Math.round(k1.storeMargin), 50, "≈ the 100% markup");
assert.equal(channelPackEcon(pe["24-pack"], kava).wholesale, 90);

const market = { key: "wholesale_marketplace", margin_pct: 42, retail_margin_pct: 0, commission_pct: 15, wholesale_per_can: 4.34 };
const m1 = channelPackEcon(pe.single, market);
assert.ok(Math.abs(m1.storeMargin - 42) < 0.1, "≈ 42% store margin");
const mCase = channelPackEcon(pe["24-pack"], market);
assert.ok(Math.abs(mCase.wholesale - 104.16) < 1e-9);
assert.ok(Math.abs(mCase.netWholesale - 104.16 * 0.85) < 1e-9, "Faire's 15% comes off");

assert.equal(channelPackEcon(pe.single, { ...kava, margin_pct: 10 }).wholesale, 3.75);
assert.ok(Math.abs(channelPackEcon(pe.single, { ...kava, commission_pct: 10 }).netWholesale - 3.375) < 1e-9);

const spec = { key: "specialty_retail", margin_pct: 42, retail_margin_pct: 0, commission_pct: 0 };
const s = channelPackEcon(pe["12-pack"], spec);
assert.ok(Math.abs(s.wholesale - 69.99 * 0.58) < 1e-9);
assert.equal(s.fixed, false); assert.equal(s.storeMargin, null);

const dist = { key: "distributor", margin_pct: 20, retail_margin_pct: 42, commission_pct: 0, wholesale_per_can: 3.75 };
const d = channelPackEcon(pe["12-pack"], dist);
assert.equal(d.retailerPrice, 45);
assert.equal(d.wholesale, 36);

const out = wholesaleFromAccounts({
  accounts: [{ channel_type: "kava_bar", order_pack: "24-pack", order_units: 2, order_cadence: "monthly", order_interval_months: 1, order_occurrences: 1, order_start_ym: "2026-12", order_budget_mode: "forecast" }],
  channels: [kava], packEcon: pe,
});
const month = Object.values(out)[0];
assert.equal(month.revenue, 180, "2 cases × 24 cans × $3.75");
assert.equal(month.cans, 48);

const kegOut = wholesaleFromAccounts({
  accounts: [{ channel_type: "kava_bar_keg", order_pack: "24-pack", order_units: 2, order_cadence: "monthly", order_interval_months: 1, order_occurrences: 1, order_start_ym: "2026-12", order_budget_mode: "forecast" }],
  channels: [{ key: "kava_bar_keg", pack: "keg", margin_pct: 0 }], packEcon: pe,
});
assert.deepEqual(kegOut, {}, "a keg lane books no can orders");

console.log("channel economics: ok");
