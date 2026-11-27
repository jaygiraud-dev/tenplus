#!/usr/bin/env node
import { buildPoLines, poChecks, poTiming, runChecks, cardProductFor, inventoryCodeFor, isOpenPo, tierRow, stockLines, minBatchFor }
  from "../src/lib/poBuild.js";
import { computeRunCost, buildPriceIndex, packagingLines, orderQtyFor, copackFor, runSizes, perArtwork, copackerPackaging, copackerPackagingFor, cipPerBatchFor, readCopacker, copackKey, blendedCogsPerCan, DEFAULT_CIP_PER_BATCH } from "../src/lib/runCost.js";
import { readPackaging, packPriceAt } from "../src/lib/packaging.js";
import { joinBom } from "../src/lib/bom.js";
import { priceUnconfirmed } from "../src/lib/vendorOutreach.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const skus = [
  { id: "lime-hibiscus", name: "Lime HYDRATION", can_ml: 355, label_basis_g: 100 },
  { id: "pear-green-tea", name: "Pear HYDRATION", can_ml: 355, label_basis_g: 100 },
];
const mix = { "lime-hibiscus": 5000, "pear-green-tea": 5000 };
const bom = joinBom([
  { sku_id: "lime-hibiscus", cost_code: "KAVA-ME-2.2", vendor_product_code: "KAVA-ME-2.2", ingredient: "Kava", vendor_id: "kalani", purchase_unit: "kg", unit_grams: 1000, moq_qty: 100, grams_per_100g: 2.8169014 },
  { sku_id: "pear-green-tea", cost_code: "KAVA-ME-2.2", vendor_product_code: "KAVA-ME-2.2", ingredient: "Kava", vendor_id: "kalani", purchase_unit: "kg", unit_grams: 1000, moq_qty: 100, grams_per_100g: 2.8169014 },
  { sku_id: "lime-hibiscus", cost_code: "LYJC30F-001-PA47", vendor_product_code: "LYJC30F-001-PA47", ingredient: "Lime Juice Concentrate", vendor_id: "greenfield", purchase_unit: "lb", unit_grams: 453.592, moq_qty: 100, grams_per_100g: 0.3 },
  { sku_id: "lime-hibiscus", cost_code: "LEJC40F-L001-PA51", vendor_product_code: "LEJC40F-L001-PA51", ingredient: "Lemon Juice Concentrate", vendor_id: "greenfield", purchase_unit: "lb", unit_grams: 453.592, moq_qty: 100, grams_per_100g: 1.6 },
], skus);
const prices = [
  { vendor_id: "kalani", product_code: "KAVA-ME-2.2", min_qty: 0, price_per_unit: 66, note: "List" },
  { vendor_id: "kalani", product_code: "KAVA-ME-2.2", min_qty: 100, price_per_unit: 55.99, note: "Quoted 2026-09-09" },
  { vendor_id: "greenfield", product_code: "LYJC30F-001-PA47", min_qty: 0, price_per_unit: 4, note: "ESTIMATE — awaiting Greenfield quote" },
  { vendor_id: "greenfield", product_code: "LEJC40F-L001-PA51", min_qty: 0, price_per_unit: 2.8, note: "ESTIMATE — awaiting Greenfield quote" },
  { vendor_id: "quartz", product_code: "CIP-BATCH", min_qty: 0, price_per_unit: 250, note: "" },
  { vendor_id: "quartz", product_code: "ONBOARD-SKU", min_qty: 0, price_per_unit: 200, note: "" },
];
const tiers = [{ run_size: 5334, tolling: 0.55 }, { run_size: 10667, tolling: 0.40 }];
const packaging = packagingLines({ can: { price: 0.305, moq: 7084 }, end: { price: 0.05265, moq: 560 } });
const run = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(prices), tiers, packaging, availInv: {}, runMix: mix, copackerId: "quartz" });

const q = buildPoLines({ vendor: "quartz", items: run.groups.quartz, skus, mix, prices, onboardSkus: 2, copackerId: "quartz" });
eq("Quartz PO has one tolling line per SKU, CIP, onboarding", q.map((l) => l.code), ["TOLLING", "TOLLING", "CIP-BATCH", "ONBOARD-SKU"]);
eq("each tolling line is that SKU's cans at the run's tier", q.filter((l) => l.code === "TOLLING").map((l) => [l.qty, l.unit_price, l.line_total]), [[5000, 0.55, 2750], [5000, 0.55, 2750]]);
eq("the tolling lines name the flavour", q[0].description.includes("Lime HYDRATION") && q[1].description.includes("Pear HYDRATION"), true);
eq("CIP is 2 batches at $250, not 10,000", [q[2].qty, q[2].unit, q[2].line_total], [2, "batch", 500]);
eq("onboarding is $200 × 2 SKUs", [q[3].qty, q[3].line_total], [2, 400]);
eq("no onboarding once Quartz has had a PO", buildPoLines({ vendor: "quartz", items: run.groups.quartz, skus, mix, prices, onboardSkus: 0, copackerId: "quartz" }).map((l) => l.code), ["TOLLING", "TOLLING", "CIP-BATCH"]);
eq("tolling + CIP lines add up to the run's co-pack cost", q.slice(0, 3).reduce((a, l) => a + l.line_total, 0), run.coTotal);

const p = buildPoLines({ vendor: "packaging", items: run.groups.packaging, skus, mix, prices });
eq("cans are listed per artwork, ends as one line", p.map((l) => [l.code, l.qty]), [["12oz-sleek", 7084], ["12oz-sleek", 7084], ["state-end-gold", 10080]]);
eq("the can lines name the artwork", p.slice(0, 2).map((l) => l.description.endsWith("artwork")), [true, true]);
eq("the can split sums to the pooled order", p[0].qty + p[1].qty, run.groups.packaging.find((i) => i.cost_code === "CAN-12").orderU);
eq("received cans go back to planner stock codes", p.map((l) => inventoryCodeFor(l)), ["CAN-12", "CAN-12", "END-12"]);
const uneven = buildPoLines({ vendor: "packaging", items: [{ cost_code: "CAN-12", ingredient: "Can", orderU: 14168, unit: "ea", price: 0.305, line: 14168 * 0.305 }], skus, mix: { "lime-hibiscus": 3000, "pear-green-tea": 7000 }, prices });
eq("an uneven mix splits by share and still sums", [uneven[0].qty, uneven[1].qty, uneven[0].qty + uneven[1].qty], [4250, 9918, 14168]);

const k = buildPoLines({ vendor: "kalani", items: run.groups.kalani, skus, mix, prices });
eq("kava: 100 kg at the 100 kg tier, no note", [k[0].code, k[0].qty, k[0].unit_price, k[0].note], ["KAVA-ME-2.2", 100, 55.99, null]);
const g = buildPoLines({ vendor: "greenfield", items: run.groups.greenfield, skus, mix, prices });
eq("an ESTIMATE price is marked to be confirmed", g.every((l) => /to be confirmed/.test(l.note || "")), true);
eq("the tier row is the one the order quantity reaches", tierRow(prices, "kalani", "KAVA-ME-2.2", 100).price_per_unit, 55.99);
eq("Dörfler's 'awaiting written confirmation' counts as unconfirmed", priceUnconfirmed("USD 93.53/kg. AWAITING WRITTEN CONFIRMATION — Hendra queried"), true);
eq("a real quote is confirmed", priceUnconfirmed("Quoted 2026-09-09 at $0.002545/mg"), false);

const greenfieldCard = { id: "greenfield", name: "Greenfield Associates", products: [{ code: "TAJC60F-L001-PA53" }, { code: "LEJC40F-L001-PA51" }] };
const gc = poChecks({ vendor: "greenfield", lines: g, card: greenfieldCard });
eq("the lime code missing from the card blocks Greenfield", gc.blockers.length === 1 && gc.blockers[0].startsWith("LYJC30F-001-PA47"), true);
eq("both estimate lines are counted", gc.unconfirmed, 2);
eq("no card at all blocks", poChecks({ vendor: "kalani", lines: k, card: null }).blockers.length, 1);
eq("an inactive vendor blocks", poChecks({ vendor: "kalani", lines: k, card: { name: "Kalani", inactive: true, products: [{ code: "KAVA-ME-2.2" }] } }).blockers.length, 1);
eq("a matched card and a real price pass", poChecks({ vendor: "kalani", lines: k, card: { name: "Kalani", products: [{ code: "KAVA-ME-2.2" }] } }), { blockers: [], unconfirmed: 0 });
eq("a $0 line blocks", poChecks({ vendor: "quartz", lines: [{ code: "TOLLING", description: "x", unit_price: 0 }], card: null, copackerId: "quartz" }).blockers.length, 1);
eq("card match: a code in the description counts (check:moq's rule)", !!cardProductFor({ products: [{ code: "", description: "Ginger juice 30103" }, { code: "X" }] }, "30103"), true);
eq("card match: a sole product counts", !!cardProductFor({ products: [{ code: "THEA1KG" }] }, "BS-LTHEANINE"), true);
eq("card match: a stale code against several products fails", !!cardProductFor({ products: [{ code: "SFF-256917" }, { code: "SFF-256918" }] }, "SFF-210751"), false);

const runPayments = [
  { vendor_id: "kalani", amount: 5599, freight: 0, due: "2026-09-29" },
  { vendor_id: "quartz", amount: 3000, freight: 0, due: "2026-09-29" },
  { vendor_id: "quartz", amount: 3000, freight: 0, due: "2026-11-20" },
  { vendor_id: "greenfield", amount: 1150, freight: 150, due: "2026-09-29" },
];
const kt = poTiming({ vendor: "kalani", runPayments, pinDate: "2026-09-29", today: "2026-09-29", runDate: "2026-11-20", subtotal: 5599 });
eq("materials: dated the run's Order date, paid then, delivered a week before production", kt, { order_date: "2026-09-29", delivery_by: "2026-11-13", payments: [{ amount: 5599, due: "2026-09-29" }], payment_due: "2026-09-29" });
const qt = poTiming({ vendor: "quartz", runPayments, pinDate: "2026-09-29", today: "2026-09-29", runDate: "2026-11-20", subtotal: 6400, copackerId: "quartz" });
eq("Quartz: deposit + onboarding on the Order date, balance on production day", qt.payments, [{ amount: 3400, due: "2026-09-29" }, { amount: 3000, due: "2026-11-20" }]);
eq("Quartz's deliver-by is the production day", qt.delivery_by, "2026-11-20");
const late = poTiming({ vendor: "quartz", runPayments, pinDate: "2026-09-29", today: "2026-10-02", runDate: "2026-11-20", subtotal: 6000, copackerId: "quartz" });
eq("a pinned date in the past: the PO is dated today and order-date payments move with it", [late.order_date, late.payments.map((x) => x.due)], ["2026-10-02", ["2026-10-02", "2026-11-20"]]);
eq("inbound freight isn't on the PO's payments (it isn't on the PO)", poTiming({ vendor: "greenfield", runPayments, pinDate: "2026-09-29", today: "2026-09-29", runDate: "2026-11-20", subtotal: 1000 }).payments, [{ amount: 1000, due: "2026-09-29" }]);
eq("no pinned date: today", poTiming({ vendor: "kalani", runPayments: [], pinDate: null, today: "2026-10-05", runDate: null, subtotal: 10 }), { order_date: "2026-10-05", delivery_by: null, payments: [{ amount: 10, due: "2026-10-05" }], payment_due: "2026-10-05" });

eq("no step = whole MOQs, as before", orderQtyFor(57.7, 266.7, 0), 266.7);
eq("Greenfield 53 lb pails: 84.8 lb needed → 2 pails", orderQtyFor(84.8, 53, 53), 106);
eq("ginger: 80 lb minimum, then 40 lb pails", [orderQtyFor(70, 80, 40), orderQtyFor(93.7, 80, 40), orderQtyFor(159, 80, 40)], [80, 120, 160]);
eq("kava: 100 kg minimum, then by the kg", [orderQtyFor(99.99, 100, 1), orderQtyFor(121.06, 100, 1)], [100, 122]);
eq("an exact multiple isn't rounded up a step by float noise", orderQtyFor(106.00000001 - 0.00000001, 53, 53), 106);
eq("nothing needed orders nothing", orderQtyFor(0, 53, 53), 0);
const stepped = computeRunCost({ skus, bom: joinBom(bom.map((r) => r.vendor_id === "greenfield" ? { ...r, moq_qty: 53, order_step: 53 } : r), skus), priceIndex: buildPriceIndex(prices), tiers, packaging, availInv: {}, runMix: mix, copackerId: "quartz" });
eq("the run costing orders Greenfield by the pail (lime 11.7 lb → 1 pail, lemon 62.6 lb → 2)", stepped.groups.greenfield.map((i) => i.orderU), [53, 106]);

const pkg = readPackaging([{ id: "cansupply", products: [
  { code: "12oz-sleek", unit_price: 0.305, moq_each: 4554, order_step: 1, price_tiers: [{ min: 0, price: 0.328 }, { min: 20000, price: 0.305 }] },
  { code: "state-end-gold", unit_price: 0.05265, moq_each: 560 } ] }]);
eq("the card's price break is read", [packPriceAt(pkg.can, 12106), packPriceAt(pkg.can, 20000)], [0.328, 0.305]);
const exact = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(prices), tiers, packaging: packagingLines(pkg), availInv: {}, runMix: { "lime-hibiscus": 6772, "pear-green-tea": 5334 } });
const cans = exact.groups.packaging.find((i) => i.cost_code === "CAN-12"), ends = exact.groups.packaging.find((i) => i.cost_code === "END-12");
eq("cans are ordered to the exact count, at the under-20K price", [cans.orderU, cans.price], [12106, 0.328]);
eq("ends still come by the sleeve", ends.orderU, 22 * 560);
eq("the can PO splits the exact count per artwork", buildPoLines({ vendor: "packaging", items: exact.groups.packaging, skus, mix: { "lime-hibiscus": 6772, "pear-green-tea": 5334 }, prices }).filter((l) => l.code === "12oz-sleek").map((l) => l.qty), [6772, 5334]);

eq("layer rounding: 21.08 layers → 21, 21.4 → 22, 13.38 → 13, 10.54 → 11", [orderQtyFor(10667, 4554, 506, 0.4), orderQtyFor(21.4 * 506, 4554, 506, 0.4), orderQtyFor(6771, 4554, 506, 0.4), orderQtyFor(5334, 4554, 506, 0.4)], [21 * 506, 22 * 506, 13 * 506, 11 * 506]);
eq("…never under the 4,554 (9-layer) minimum", orderQtyFor(1000, 4554, 506, 0.4), 4554);
eq("without roundUpAt a step still rounds up", orderQtyFor(10667, 4554, 506), 22 * 506);
const lay = readPackaging([{ id: "cansupply", products: [
  { code: "12oz-sleek", unit_price: 0.305, moq_each: 4554, order_step: 506, step_round_up_at: 0.4, price_tiers: [{ min: 0, price: 0.328 }, { min: 20000, price: 0.305 }] },
  { code: "state-end-gold", unit_price: 0.05265, moq_each: 560, order_step: 560 } ] }]);
eq("the card's layer rule is read", [lay.can.step, lay.can.roundUpAt], [506, 0.4]);
const gal1000 = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(prices), tiers, packaging: packagingLines(lay), availInv: {}, runMix: { "lime-hibiscus": 10667, "pear-green-tea": 10667 }, copackerId: "quartz" });
const c1000 = gal1000.groups.packaging.find((i) => i.cost_code === "CAN-12");
eq("1,000 gal each: 21 layers = 10,626 cans per artwork", [c1000.perSku["lime-hibiscus"].orderU, c1000.perSku["pear-green-tea"].orderU], [10626, 10626]);
eq("…each artwork under 20,000, so $0.328 — not $0.305 on the 21,252 total", [c1000.perSku["lime-hibiscus"].price, c1000.price], [0.328, 0.328]);
eq("the run fills the cans it has: 21,252, batched for 21,334", [gal1000.runTotal, gal1000.batchTotal], [21252, 21334]);
const tol = gal1000.groups.quartz.find((i) => i.cost_code === "CO-PACK");
eq("tolling stays at the batch's 1,000-gal tier, charged on cans filled", [tol.perSku["lime-hibiscus"].rate, tol.perSku["lime-hibiscus"].cans, tol.orderU], [0.40, 10626, 21252]);
eq("ends are bought for the cans filled (38 sleeves)", gal1000.groups.packaging.find((i) => i.cost_code === "END-12").orderU, 38 * 560);
const big = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(prices), tiers, packaging: packagingLines(lay), availInv: {}, runMix: { "lime-hibiscus": 21334, "pear-green-tea": 5334 } });
const cBig = big.groups.packaging.find((i) => i.cost_code === "CAN-12");
eq("one artwork over 20,000 gets $0.305, the other stays $0.328", [cBig.perSku["lime-hibiscus"].price, cBig.perSku["pear-green-tea"].price], [0.305, 0.328]);
eq("a round-up keeps the spare cans in that artwork's own stock", [big.leftoverInv["CAN-12|pear-green-tea"], big.leftoverInv["CAN-12|lime-hibiscus"]], [11 * 506 - 5334, 0]);
const next = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(prices), tiers, packaging: packagingLines(lay), availInv: big.leftoverInv, runMix: { "lime-hibiscus": 5334, "pear-green-tea": 5334 } });
const cNext = next.groups.packaging.find((i) => i.cost_code === "CAN-12");
eq("…and the next run of that flavour draws on it; the other artwork can't", [cNext.perSku["pear-green-tea"].oh, cNext.perSku["lime-hibiscus"].oh], [11 * 506 - 5334, 0]);
const poCans = buildPoLines({ vendor: "packaging", items: gal1000.groups.packaging, skus, mix: {}, prices }).filter((l) => l.code === "12oz-sleek");
eq("the can PO lists each artwork in whole layers, at its own price", poCans.map((l) => [l.qty, l.unit_price, l.description.endsWith("(21 layers)")]), [[10626, 0.328, true], [10626, 0.328, true]]);
eq("…received into each artwork's own stock", poCans.map((l) => l.inv_code), ["CAN-12|lime-hibiscus", "CAN-12|pear-green-tea"]);
eq("copackFor without fills is unchanged", copackFor({ tiers, perSkuCans: { a: 10667 } }).tolling, 10667 * 0.40);
eq("perArtwork prices each SKU on its own count", perArtwork({ tiers: [{ min: 0, price: 0.328 }, { min: 20000, price: 0.305 }], moq: 0, step: 1 }, { a: 20000, b: 1000 }).line, 20000 * 0.305 + 1000 * 0.328);

const renum = buildPoLines({ vendor: "saffron", items: [{ cost_code: "SFF-210751", vendor_code: "SFF-256917", ingredient: "Cochin Ginger Ext Nat WONF", orderU: 40, moq: 40, unit: "lb", price: 14, line: 560 }], skus, mix, prices: [{ vendor_id: "saffron", product_code: "SFF-210751", min_qty: 0, price_per_unit: 14, note: "ESTIMATE" }] });
eq("the PO prints Saffron's current code", renum[0].code, "SFF-256917");
eq("…with the formula code in the description", renum[0].description, "Cochin Ginger Ext Nat WONF (formula ref SFF-210751)");
eq("…the price note is found under the cost code", /to be confirmed/.test(renum[0].note || ""), true);
eq("…and stock is received under the cost code", renum[0].inv_code, "SFF-210751");

const nwnLine = [{ code: "213601", description: "Pear", unit_price: 7.13, line_total: 1901.57 }];
eq("NWN's $2,500 order minimum blocks a $1,902 PO", poChecks({ vendor: "northwind_naturals", lines: nwnLine, card: { name: "NWN", order_min_usd: 2500, products: [{ code: "213601" }] } }).blockers, ["NWN's order minimum is $2,500 — this PO is $1,902."]);
eq("a PO over the minimum passes", poChecks({ vendor: "northwind_naturals", lines: [{ ...nwnLine[0], line_total: 4000 }], card: { name: "NWN", order_min_usd: 2500, products: [{ code: "213601" }] } }).blockers, []);
eq("a per-item minimum checks each line", poChecks({ vendor: "saffron", lines: [{ code: "A", description: "a", unit_price: 14, line_total: 560 }, { code: "B", description: "b", unit_price: 10, line_total: 400 }], card: { name: "Saffron", line_min_usd: 500, products: [{ code: "A" }, { code: "B" }] } }).blockers.length, 1);
const minRow = [...prices, { vendor_id: "quartz", product_code: "MIN-BATCH", unit: "can", min_qty: 5334, price_per_unit: 0 }];
eq("a co-packer's MIN-BATCH row is its minimum per flavour", minBatchFor(minRow, "quartz"), 5334);
eq("5,000 cans of a flavour is under that minimum", runChecks({ mix: { "lime-hibiscus": 5000, "pear-green-tea": 5334 }, skus, prices: minRow, copackerId: "quartz", copackerName: "Quartz Canning" }), ["Quartz Canning's minimum batch is 5,334 cans per flavour — Lime HYDRATION is set to 5,000."]);
eq("5,334 of each meets it", runChecks({ mix: { "lime-hibiscus": 5334, "pear-green-tea": 5334 }, skus, prices: minRow, copackerId: "quartz" }), []);
eq("no MIN-BATCH row, no minimum (Good Spring quoted none)", runChecks({ mix: { "lime-hibiscus": 1000 }, skus, prices: minRow, copackerId: "good_spring" }), []);

eq("the setting is read and trimmed; blank is none", [readCopacker(" good_spring "), readCopacker(""), readCopacker(null)], ["good_spring", null, null]);
eq("no co-packer: the co-pack sits under a key that is no vendor", copackKey(null), "copacker");
const glPrices = [...prices,
  { vendor_id: "good_spring", product_code: "CIP-BATCH", unit: "batch", min_qty: 0, price_per_unit: 150, note: "Production time for batching (GS-1042)" },
  { vendor_id: "good_spring", product_code: "PAKLINE-4", label: "PakLine 4-pack handle", unit: "can", min_qty: 0, price_per_unit: 0.05, cans_per_unit: 1, sort_order: 2 },
  { vendor_id: "good_spring", product_code: "TRAY-24", label: "24-count case tray", unit: "case", min_qty: 0, price_per_unit: 0.65, cans_per_unit: 24, sort_order: 3 },
  { vendor_id: "good_spring", product_code: "PALLET-WRAP", label: "Pallet + shrink wrap", unit: "pallet", min_qty: 0, price_per_unit: 20, cans_per_unit: 4992, sort_order: 4 }];
const glTiers = [{ run_size: 0, tolling: 0.48 }, { run_size: 12000, tolling: 0.43 }, { run_size: 24000, tolling: 0.38 }, { run_size: 50000, tolling: 0.35 }, { run_size: 100000, tolling: 0.31 }, { run_size: 120000, tolling: 0.28 }];
const rate = (mix) => copackFor({ tiers: glTiers, perSkuCans: mix }).blendedRate;
eq("tolling is the tier of the run's TOTAL cans: GS-1042's 5,352 + 6,792 = 12,144 → $0.43 (per flavour it'd be $0.48)", rate({ a: 5352, b: 6792 }), 0.43);
eq("under 12,000 in the run → $0.48 (the 0 row is the floor)", rate({ a: 5000, b: 5000 }), 0.48);
eq("each break starts its tier: 24,000 → $0.38, 50,000 → $0.35, 100,000 → $0.31, 120,000 → $0.28", [rate({ a: 12000, b: 12000 }), rate({ a: 25000, b: 25000 }), rate({ a: 50000, b: 50000 }), rate({ a: 60000, b: 60000 })], [0.38, 0.35, 0.31, 0.28]);
eq("…49,999 is still $0.38; four SKUs count together", [rate({ a: 49999 }), rate({ a: 6000, b: 6000, c: 6000, d: 6000 })], [0.38, 0.38]);
eq("every flavour carries the run's rate", Object.values(copackFor({ tiers: glTiers, perSkuCans: { a: 20000, b: 4000 } }).perSku).map((x) => x.rate), [0.38, 0.38]);
eq("runSizes: the breaks are the run sizes, never the 0 row", runSizes(glTiers), [12000, 24000, 50000, 100000, 120000]);
const glCoPkg = copackerPackaging(glPrices, "good_spring");
eq("the co-packer's packaging is its rows with cans_per_unit", glCoPkg.map((p) => [p.code, p.cansPerUnit, p.price]), [["PAKLINE-4", 1, 0.05], ["TRAY-24", 24, 0.65], ["PALLET-WRAP", 4992, 20]]);
eq("…and only the co-packer's", copackerPackaging(glPrices, "quartz"), []);
const glMix = { "pear-green-tea": 5352, "lime-hibiscus": 6792 };
const gl = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(glPrices), tiers: glTiers, packaging: packagingLines(lay, glCoPkg), availInv: {}, runMix: glMix, copackerId: "good_spring" });
eq("the co-pack sits under the setting's co-packer, not Quartz", [!!gl.groups.good_spring, !!gl.groups.quartz], [true, false]);
const glCo = gl.groups.good_spring.find((i) => i.cost_code === "CO-PACK"), glClean = gl.groups.good_spring.find((i) => i.cost_code === "CLEAN");
eq("GS-1042's run: $0.43 tolling on every can (12,144 in the run)", [glCo.price, glCo.orderU, Math.round(glCo.line * 100) / 100], [0.43, 12144, 5221.92]);
eq("a $150 batch fee per SKU (2 batches = $300)", [glClean.orderU, glClean.price, glClean.line], [2, 150, 300]);
eq("cipPerBatchFor reads the co-packer's row, else the default", [cipPerBatchFor(buildPriceIndex(glPrices), "good_spring"), cipPerBatchFor({}, "good_spring")], [150, DEFAULT_CIP_PER_BATCH]);
const glPk = Object.fromEntries(gl.groups.good_spring.filter((i) => i.packaging).map((i) => [i.cost_code, [i.orderU, Math.round(i.line * 100) / 100]]));
eq("PakLine handles, trays and pallets for 12,144 cans: 12,144 · 506 trays · 3 pallets", glPk, { "PAKLINE-4": [12144, 607.2], "TRAY-24": [506, 328.9], "PALLET-WRAP": [3, 60] });
eq("…used up by the run: in COGS, nothing carried", [gl.leftoverInv["TRAY-24"], gl.leftoverInv["PALLET-WRAP"]], [undefined, undefined]);
const glNoPkg = computeRunCost({ skus, bom, priceIndex: buildPriceIndex(glPrices), tiers: glTiers, packaging: packagingLines(lay), availInv: {}, runMix: glMix, copackerId: "good_spring" });
eq("COGS/can includes the pack-out (+$996.10 on 12,144 cans)", Math.round((gl.consumed - glNoPkg.consumed) * 100) / 100, 996.1);
eq("copackerPackagingFor gives the same per-can figure Unit Economics shows", Math.round(copackerPackagingFor(glCoPkg, 12144).total * 100) / 100, 996.1);
const glPo = buildPoLines({ vendor: "good_spring", items: gl.groups.good_spring, skus, mix: glMix, prices: glPrices, onboardSkus: 2, copackerId: "good_spring" });
eq("Good Spring's PO: tolling per SKU, batch fees, its packaging — no onboarding (none quoted)", glPo.map((l) => l.code), ["TOLLING", "TOLLING", "CIP-BATCH", "PAKLINE-4", "TRAY-24", "PALLET-WRAP"]);
eq("…adding up to what the run pays Good Spring", Math.round(glPo.reduce((a, l) => a + l.line_total, 0) * 100) / 100, Math.round(gl.groups.good_spring.reduce((a, i) => a + i.line, 0) * 100) / 100);
eq("Quartz is no co-packer here: its PO would be a materials PO", buildPoLines({ vendor: "quartz", items: [{ cost_code: "KT9", ingredient: "Sugar", orderU: 117, moq: 0, unit: "lb", price: 0.55, line: 64.35 }], skus, mix, prices, copackerId: "good_spring" }).map((l) => l.code), ["KT9"]);
eq("the co-packer's PO skips the card-code check", poChecks({ vendor: "good_spring", lines: glPo, card: null, copackerId: "good_spring" }).blockers, []);
const glPay = poTiming({ vendor: "good_spring", runPayments: [{ vendor_id: "good_spring", amount: 6517.92, freight: 0, due: "2026-10-21" }], pinDate: "2026-10-21", today: "2026-10-21", runDate: "2026-11-20", subtotal: 6517.92, copackerId: "good_spring" });
eq("deposit 100%: the whole co-pack on the Order date; deliver-by is production day", [glPay.payments, glPay.delivery_by], [[{ amount: 6517.92, due: "2026-10-21" }], "2026-11-20"]);
const qPo = { vendor_id: "quartz", lines: [{ code: "TOLLING", qty: 5000 }, { code: "CIP-BATCH", qty: 2 }, { code: "ONBOARD-SKU", qty: 2 }, { code: "KT9", qty: 117 }] };
eq("receiving Quartz's old co-pack PO adds no tolling to stock, only real goods", stockLines(qPo, "good_spring").map((l) => l.code), ["KT9"]);
eq("nothing on the co-packer's own PO is stock", stockLines({ vendor_id: "good_spring", lines: glPo }, "good_spring"), []);
const glBlend = blendedCogsPerCan({ skus, bom, priceIndex: buildPriceIndex(glPrices), tiers: glTiers, packaging: packagingLines(lay, glCoPkg), runMix: glMix, salesMix: { HYDRATION: 1 }, copackerId: "good_spring" });
eq("the blended COGS/can is the run's own when it is one line", Math.round(glBlend.perCan * 1e6), Math.round(gl.consumed / gl.runTotal * 1e6));

eq("draft / sent / confirmed are open; received / cancelled are not", ["draft", "sent", "confirmed", "received", "cancelled"].map((status) => isOpenPo({ status })), [true, true, true, false, false]);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
