import { isRndSku, isProductionSku, productionSkus, joinBom, mlPerCan, skuLine, flavorKey, linesOf, lineMixFor, readSalesMix, blendByLine } from "../src/lib/bom.js";
import { blendedCogsPerCan } from "../src/lib/runCost.js";

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

const skus = [
  { id: "lime-hibiscus", name: "Lime HYDRATION", active: true, stage: "production" },
  { id: "pear-green-tea", name: "Pear HYDRATION", active: true },
  { id: "lime-hibiscus-inspire", name: "Lime INSPIRE", active: true, stage: "rnd" },
  { id: "retired", name: "Old SKU", active: false, stage: "production" },
];

console.log("stage");
ok(!isRndSku(skus[0]) && !isRndSku(skus[1]), "production and missing stage are not R&D");
ok(isRndSku(skus[2]), "stage 'rnd' is R&D");
ok(isProductionSku(skus[0]) && isProductionSku(skus[1]), "active production SKUs are in production");
ok(!isProductionSku(skus[2]), "an R&D SKU is never in production");
ok(!isProductionSku(skus[3]), "an inactive SKU is not in production");
ok(productionSkus(skus).map((s) => s.id).join() === "lime-hibiscus,pear-green-tea", "productionSkus keeps the two HYDRATION SKUs only");
ok(productionSkus(null).length === 0, "productionSkus tolerates no list");

console.log("joinBom carries the stage through");
const bom = [
  { sku_id: "lime-hibiscus-inspire", cost_code: "KRATOM-EXT-10", grams_per_100g: 0.0986, cost_per_100g: 0, sort_order: 16 },
  { sku_id: "lime-hibiscus", cost_code: "KAVA-ME-2.2", grams_per_100g: 2.8169, cost_per_100g: 0.157718, sort_order: 5 },
  { sku_id: "gone", cost_code: "X", grams_per_100g: 1, cost_per_100g: 0, sort_order: 1 },
];
const joined = joinBom(bom, skus.map((s) => ({ ...s, can_ml: 355, label_basis_g: 100 })));
ok(joined.length === 2 && joined[0].sku_id === "lime-hibiscus", "rows without a SKU drop; sorted by sku_id");
ok(Math.abs(joined[1].grams_per_can - 0.0986 * 3.55) < 1e-9, "kratom 0.0986 g/100 g → 0.35 g/can (35 mg mitragynine at 10%)");
ok(Math.abs(mlPerCan({ can_ml: 355, label_basis_g: 100 }) - 3.55) < 1e-12, "mlPerCan is 3.55 for a 355 mL can on a 100 g basis");
ok(joined.filter((r) => isRndSku(skus.find((s) => s.id === r.sku_id))).length === 1, "the R&D row is identifiable from its SKU");

console.log("lines and flavours");
const four = [
  { id: "lime-hibiscus", name: "Lime HYDRATION", can_ml: 355, label_basis_g: 100 },
  { id: "pear-green-tea", name: "Pear HYDRATION", can_ml: 355, label_basis_g: 100 },
  { id: "lime-hibiscus-inspire", name: "Lime INSPIRE", can_ml: 355, label_basis_g: 100 },
  { id: "pear-green-tea-inspire", name: "Pear INSPIRE", can_ml: 355, label_basis_g: 100 },
];
ok(skuLine(four[0]) === "HYDRATION" && skuLine(four[3]) === "INSPIRE" && skuLine({ name: "Mystery" }) === null, "skuLine reads the line token from the name");
ok(flavorKey(four[0]) === "lime" && flavorKey(four[2]) === "lime" && flavorKey({ name: "HYDRATION — Pear Green Tea" }) === "pear green tea", "flavorKey is the name without the line");
ok(linesOf(four).join() === "HYDRATION,INSPIRE", "linesOf lists the lines present, in order");
const run1 = { "lime-hibiscus": 6771, "pear-green-tea": 5334 };
ok(JSON.stringify(lineMixFor(run1, "HYDRATION", four)) === JSON.stringify(run1), "HYDRATION's mix is run 1 as set");
ok(JSON.stringify(lineMixFor(run1, "INSPIRE", four)) === JSON.stringify({ "lime-hibiscus-inspire": 6771, "pear-green-tea-inspire": 5334 }), "INSPIRE mirrors run 1 flavour for flavour");
ok(JSON.stringify(lineMixFor({ ...run1, "lime-hibiscus-inspire": 5334 }, "INSPIRE", four)) === JSON.stringify({ "lime-hibiscus-inspire": 5334 }), "a mix that names INSPIRE SKUs is taken as is");
ok(Object.keys(lineMixFor(run1, "UPBEAT", four)).length === 0, "a line with no SKUs has no mix");

console.log("sales mix");
ok(JSON.stringify(readSalesMix(null, ["HYDRATION", "INSPIRE"])) === JSON.stringify({ HYDRATION: 0.5, INSPIRE: 0.5 }), "no setting → equal across the lines present");
ok(JSON.stringify(readSalesMix('{"HYDRATION":3,"INSPIRE":1}', ["HYDRATION", "INSPIRE"])) === JSON.stringify({ HYDRATION: 0.75, INSPIRE: 0.25 }), "shares normalise to 1");
ok(JSON.stringify(readSalesMix('{"HYDRATION":1}', ["HYDRATION", "INSPIRE"])) === JSON.stringify({ HYDRATION: 1, INSPIRE: 0 }), "a missing line is 0 when another is set");
ok(JSON.stringify(readSalesMix("garbage", ["HYDRATION"])) === JSON.stringify({ HYDRATION: 1 }), "bad JSON → equal");
ok(Math.abs(blendByLine({ HYDRATION: 1.94, INSPIRE: 1.48 }, { HYDRATION: 0.5, INSPIRE: 0.5 }) - 1.71) < 1e-9, "50/50 of $1.94 and $1.48 is $1.71");
ok(Math.abs(blendByLine({ HYDRATION: 1.94 }, { HYDRATION: 0.5, INSPIRE: 0.5 }) - 1.94) < 1e-9, "a line with no cost drops out and the rest renormalise");
ok(blendByLine({}, { HYDRATION: 1 }) === null, "nothing to blend → null");

console.log("blendedCogsPerCan — run-costed, flavour for flavour");
const bomB = [
  { sku_id: "lime-hibiscus", cost_code: "ACT-A", ingredient: "Kava", vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: 1, grams_per_100g: 10 / 3.55, cost_per_100g: 0 },
  { sku_id: "lime-hibiscus-inspire", cost_code: "ACT-B", ingredient: "Kratom", vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: 1, grams_per_100g: 1 / 3.55, cost_per_100g: 0 },
];
const priceIndex = { "v|ACT-A": [{ min: 0, price: 10 }], "v|ACT-B": [{ min: 0, price: 2 }], "quartz|CIP-BATCH": [{ min: 0, price: 0 }] };
const tiers = [{ run_size: 1, tolling: 0, cleaning: 0 }];
const twoSkus = [four[0], four[2]];
const b = blendedCogsPerCan({ skus: twoSkus, bom: bomB, priceIndex, tiers, packaging: [], runMix: { "lime-hibiscus": 1000 }, salesMix: { HYDRATION: 0.5, INSPIRE: 0.5 }, copackerId: "quartz" });
ok(b && Math.abs(b.byLine.HYDRATION - 0.10) < 1e-9 && Math.abs(b.byLine.INSPIRE - 0.002) < 1e-9, "each line costed at the same 1,000 cans");
ok(b && Math.abs(b.perCan - 0.051) < 1e-9, "blended 50/50 → $0.051");
ok(blendedCogsPerCan({ skus: twoSkus, bom: bomB, priceIndex, tiers, packaging: [], runMix: {}, salesMix: { HYDRATION: 1 }, copackerId: "quartz" }) === null, "no run → null");

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
