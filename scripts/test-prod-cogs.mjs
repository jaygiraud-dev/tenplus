import { prodCogsFrom, shouldWrite, modelStale } from "../src/lib/prodCogs.js";
import { blendedCogsPerCan, buildPriceIndex, packagingLines, copackerPackaging } from "../src/lib/runCost.js";
import { readPackaging } from "../src/lib/packaging.js";

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

const skus = [
  { id: "lime-hibiscus", name: "Lime HYDRATION", active: true, stage: "production", can_ml: 355, label_basis_g: 100 },
  { id: "lime-hibiscus-inspire", name: "Lime INSPIRE", active: true, stage: "production", can_ml: 355, label_basis_g: 100 },
  { id: "upbeat-test", name: "Mango UPBEAT", active: true, stage: "rnd", can_ml: 355, label_basis_g: 100 },
];
const bom = [
  { sku_id: "lime-hibiscus", cost_code: "ACT-A", ingredient: "Kava", vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: 1, grams_per_100g: 10 / 3.55, cost_per_100g: 0 },
  { sku_id: "lime-hibiscus-inspire", cost_code: "ACT-B", ingredient: "Kratom", vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: 1, grams_per_100g: 1 / 3.55, cost_per_100g: 0 },
  { sku_id: "upbeat-test", cost_code: "ACT-C", ingredient: "Kanna", vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: 1, grams_per_100g: 50 / 3.55, cost_per_100g: 0 },
];
const prices = (a) => [
  { vendor_id: "v", product_code: "ACT-A", min_qty: 0, price_per_unit: a },
  { vendor_id: "v", product_code: "ACT-B", min_qty: 0, price_per_unit: 2 },
  { vendor_id: "v", product_code: "ACT-C", min_qty: 0, price_per_unit: 100 },
  { vendor_id: "gl", product_code: "CIP-BATCH", min_qty: 0, price_per_unit: 0 },
];
const tiers = [{ run_size: 1, tolling: 0, cleaning: 0 }];
const settings = { production_mix: JSON.stringify({ "lime-hibiscus": 1000 }), sales_mix: JSON.stringify({ HYDRATION: 1, INSPIRE: 1 }), copacker_vendor_id: "gl" };

console.log("prodCogsFrom — the Planner's own sum");
const a = prodCogsFrom({ skus, bom, prices: prices(10), tiers, suppliers: [], settings });
const planner = blendedCogsPerCan({ skus: skus.slice(0, 2), bom, priceIndex: buildPriceIndex(prices(10)), tiers,
  packaging: packagingLines(readPackaging([]), copackerPackaging(prices(10), "gl")), runMix: { "lime-hibiscus": 1000 }, salesMix: { HYDRATION: 0.5, INSPIRE: 0.5 }, copackerId: "gl" });
ok(a && planner && a.perCan === +planner.perCan.toFixed(5), "same figure as the Planner's blendedCogsPerCan (rounded to 5 places)");
ok(a && Object.keys(a.byLine).sort().join() === "HYDRATION,INSPIRE", "R&D SKUs are never costed");
const b = prodCogsFrom({ skus, bom, prices: prices(8), tiers, suppliers: [], settings });
ok(a && b && Math.abs((a.perCan - b.perCan) - 0.01) < 1e-9, "a $2/kg price drop on 10 g/can at a 50% sales share takes 1¢ off");
ok(prodCogsFrom({ skus, bom, prices: prices(10), tiers, suppliers: [], settings: { ...settings, production_mix: "{}" } }) === null, "no run mix → null (nothing is written)");
ok(prodCogsFrom({ skus, bom, prices: prices(10), tiers, suppliers: [], settings: { ...settings, production_mix: "garbage" } }) === null, "a broken mix → null");
ok(prodCogsFrom({ skus: [], bom, prices: prices(10), tiers, suppliers: [], settings }) === null, "no production SKUs → null");

console.log("shouldWrite — only a real change");
ok(shouldWrite(null, 1.66) === true, "nothing stored → write");
ok(shouldWrite(1.66267, 1.66267) === false, "same figure → no write");
ok(shouldWrite(1.66267, 1.66268) === true, "a 0.001¢ move → write");
ok(shouldWrite(1.66, null) === false && shouldWrite(1.66, 0) === false, "nothing worked out → never overwrite");

console.log("modelStale — forecast older than its inputs");
ok(modelStale("2026-12-08T17:00:00Z", "2026-12-08T16:00:00Z") === true, "inputs changed after the forecast was saved → stale");
ok(modelStale("2026-12-08T15:00:00Z", "2026-12-08T16:00:00Z") === false, "saved after the last change → current");
ok(modelStale(null, "2026-12-08T16:00:00Z") === false && modelStale("2026-12-08T17:00:00Z", null) === false, "a side missing → not stale (never loops)");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
