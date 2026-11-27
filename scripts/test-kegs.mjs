import assert from "node:assert/strict";
import {
  normKeg, kegFormats, servingsPerKeg, kavaPerServing, liquidCostPerLitre, kegItemPrice, kegCost,
  kegCostsFor, kegChannelEcon, dearestKeg, isKegChannel, isLiquidRow, kegInterested, OZ_ML, DEFAULT_KEG,
} from "../src/lib/kegs.js";
import { buildPriceIndex } from "../src/lib/runCost.js";

const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} ≠ ${b}`);

const k = normKeg({});
assert.equal(k.volume_l, 20, "20 L by default");
assert.equal(k.serving_oz, 12, "a 12 oz pour — the can");
assert.equal(k.trips, 1);
assert.equal(normKeg({ trips: 0, loss_pct: 150, keg_type: "x" }).trips, 1, "a keg makes at least one trip");
assert.equal(normKeg({ loss_pct: 150 }).loss_pct, 99);
assert.equal(normKeg({ keg_type: "x" }).keg_type, "disposable");
assert.equal(kegFormats([]).length, 1, "no rows → the default keg");
assert.deepEqual(kegFormats([{ id: "b", sort_order: 2 }, { id: "a", sort_order: 1 }, { id: "c", active: false }]).map((x) => x.id), ["a", "b"]);
assert.ok(isKegChannel({ pack: "keg" }) && !isKegChannel({ pack: "single" }));

assert.equal(servingsPerKeg({ volume_l: 20, serving_oz: 12 }), Math.floor(20000 / (12 * OZ_ML)), "56 pours of 12 oz");
assert.equal(servingsPerKeg({ volume_l: 20, serving_oz: 12 }), 56);
assert.equal(servingsPerKeg({ volume_l: 20, serving_oz: 12, loss_pct: 5 }), 53, "5% left in the line");
assert.equal(servingsPerKeg({ volume_l: 20, serving_oz: 8 }), 84);
assert.equal(kavaPerServing(12), 200, "a 12 oz pour carries what the can carries");
assert.equal(kavaPerServing(8), 200 * 8 / 12);
assert.equal(kavaPerServing(6), 100);

const sku = { id: "lime-hibiscus", name: "Lime HYDRATION", stage: "production", can_ml: 355, label_basis_g: 100 };
const bom = [
  { sku_id: sku.id, cost_code: "A", vendor_id: "v1", ingredient: "A", grams_per_100g: 2, unit_grams: 1000, moq_qty: 1, order_step: 1 },
  { sku_id: sku.id, cost_code: "B", vendor_id: "v2", ingredient: "B", grams_per_100g: 1, unit_grams: 1000, moq_qty: 1, order_step: 1 },
  { sku_id: sku.id, cost_code: "C", vendor_id: "v3", ingredient: "C", grams_per_100g: 1, unit_grams: 1000, cost_per_100g: 0.05 },
  { sku_id: sku.id, cost_code: "D", vendor_id: "v4", ingredient: "D", grams_per_100g: 1, unit_grams: 1000 },
  { sku_id: sku.id, cost_code: "CAN-12", vendor_id: "cansupply", ingredient: "Can", grams_per_100g: 5, unit_grams: 1, cost_per_100g: 9 },
  { sku_id: "other", cost_code: "A", vendor_id: "v1", grams_per_100g: 50, unit_grams: 1000 },
];
assert.ok(!isLiquidRow(bom[4]) && isLiquidRow(bom[0]));
const prices = [
  { vendor_id: "v1", product_code: "A", min_qty: 0, price_per_unit: 10 },
  { vendor_id: "v2", product_code: "B", min_qty: 0, price_per_unit: 50 },
  { vendor_id: "v2", product_code: "B", min_qty: 10, price_per_unit: 40 },
  { vendor_id: "v4", product_code: "D", min_qty: 0, price_per_unit: 0, note: "ESTIMATE — not quoted" },
];
const pi = buildPriceIndex(prices);
const small = liquidCostPerLitre({ sku, bom, priceIndex: pi, runCans: 100 });
near(small.perLitre, 0.20 + 0.50 + 0.50, "A + B at the small tier + C");
assert.deepEqual(small.unpriced, ["D"], "the $0 row is listed, not costed at $0");
near(small.perCan, small.perLitre * 0.355, "the same liquid in a 355 mL can");
const big = liquidCostPerLitre({ sku, bom, priceIndex: pi, runCans: 5000 });
near(big.perLitre, 0.20 + 0.40 + 0.50, "the run's order reaches B's next tier");

const gl = [
  { vendor_id: "good_spring", product_code: "KEG-DISP-20L", min_qty: 0, price_per_unit: 0, note: "ESTIMATE — not quoted yet", label: "Disposable keg, 20 L" },
  { vendor_id: "good_spring", product_code: "KEG-FILL", min_qty: 0, price_per_unit: 0, note: "ESTIMATE — not quoted yet" },
];
const kp = kegItemPrice(gl, "good_spring", "KEG-DISP-20L");
assert.equal(kp.known, false); assert.equal(kp.price, null); assert.equal(kp.onFile, true);
assert.equal(kegItemPrice(gl, "good_spring", "NOPE").onFile, false);
const est = kegItemPrice([{ ...gl[0], price_per_unit: 30 }], "good_spring", "KEG-DISP-20L");
assert.equal(est.price, 30); assert.equal(est.estimate, true, "an ESTIMATE note is flagged");

const unknown = kegCost({ keg: {}, liquidPerL: 2.8 });
assert.equal(unknown.complete, false);
assert.deepEqual(unknown.missing, ["keg", "fill"]);
assert.equal(unknown.perKeg, null, "no cost per keg until keg and fill are priced");
assert.equal(unknown.perServing, null);
near(unknown.knownPerKeg, 56, "the liquid: 20 L × $2.80");
near(unknown.knownPerServing, 1, "$56 over 56 pours");

const full = kegCost({ keg: {}, liquidPerL: 2.8, kegPrice: 30, fillPrice: 10 });
assert.equal(full.complete, true);
near(full.perKeg, 96, "liquid $56 + keg $30 + fill $10");
near(full.perServing, 96 / 56, "per pour");
assert.equal(full.kavaMg, 200);
const ret = kegCost({ keg: { keg_type: "returnable", trips: 10 }, liquidPerL: 2.8, kegPrice: 120, fillPrice: 10 });
near(ret.kegPerFill, 12, "a returnable keg's price spread over its trips");
near(ret.perKeg, 56 + 12 + 10, "per fill");

const skus = [sku, { id: "pear", name: "Pear HYDRATION", stage: "production" }, { id: "x-ind", name: "Lime INSPIRE", stage: "production" }, { id: "r", name: "Mango HYDRATION", stage: "rnd" }];
const all = kegCostsFor({ keg: DEFAULT_KEG, skus, bom, prices: [...prices, ...gl], copackerId: "good_spring", runMix: { "lime-hibiscus": 5000, pear: 5000 } });
assert.equal(all.vendor, "good_spring");
assert.deepEqual(all.rows.map((r) => r.sku.id), ["pear", "lime-hibiscus"], "HYDRATION production SKUs only, Pear first");
near(all.rows.find((r) => r.sku.id === "lime-hibiscus").liquidPerL, 1.1, "priced at the run's cans");
assert.equal(all.rows[0].liquidPerL, 0, "a SKU with no BOM has no liquid cost");
assert.equal(all.kegPrice.known, false);
assert.equal(dearestKeg(all.rows).sku.id, "lime-hibiscus");

const lane = { key: "kava_bar_keg", pack: "keg", wholesale_per_serving: 3.75, pour_price: null };
const e = kegChannelEcon({ channel: lane, cost: full, canShelfPrice: 7.49 });
assert.equal(e.pour, 7.49, "the bar pours at the can's shelf price when none is set");
assert.equal(e.pourFromCan, true);
near(e.barMargin, (1 - 3.75 / 7.49) * 100, "the bar's margin, as on a can");
near(e.gmPerServing, 3.75 - 96 / 56, "ours per pour");
near(e.gmPerKeg, (3.75 - 96 / 56) * 56, "ours per keg");
near(e.pricePerKeg, 3.75 * 56, "the keg's price");
const eU = kegChannelEcon({ channel: lane, cost: unknown, canShelfPrice: 7.49 });
assert.equal(eU.gmPerServing, null, "no margin claimed until keg and fill are priced");
near(eU.gmKnownPerServing, 2.75, "before keg and fill");
const eN = kegChannelEcon({ channel: { pack: "keg", pour_price: 9 }, cost: full, canShelfPrice: 7.49 });
assert.equal(eN.price, null); assert.equal(eN.barMargin, null); assert.equal(eN.pour, 9); assert.equal(eN.pourFromCan, false);
assert.equal(kegChannelEcon({ channel: lane, cost: full, servingOz: 8, canShelfPrice: 7.49 }).pour, 4.99, "a smaller pour, a smaller menu price (to the cent)");

assert.equal(kegInterested([{ keg_interest: true }, { keg_interest: true, stage: "passed" }, { keg_interest: false }]).length, 1);

console.log("kegs: ok");
