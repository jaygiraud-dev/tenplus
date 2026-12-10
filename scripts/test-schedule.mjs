import { buildSchedule } from "../src/lib/productionSchedule.js";
import { flavorRatioFor, ratioForLine, skuLine } from "../src/lib/bom.js";

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log("  ✓", msg); else { fails++; console.log("  ✗", msg); } };

const skus = [
  { id: "lime-hibiscus", name: "Lime HYDRATION", can_ml: 355, label_basis_g: 100 },
  { id: "pear-green-tea", name: "Pear HYDRATION", can_ml: 355, label_basis_g: 100 },
  { id: "lime-hibiscus-inspire", name: "Lime INSPIRE", can_ml: 355, label_basis_g: 100 },
  { id: "pear-green-tea-inspire", name: "Pear INSPIRE", can_ml: 355, label_basis_g: 100 },
];
const row = (sku, code, g, moq) => ({ sku_id: sku, cost_code: code, ingredient: code, vendor_id: "v", purchase_unit: "kg", unit_grams: 1000, moq_qty: moq, grams_per_100g: g / 3.55, cost_per_100g: 0 });
const bom = [
  row("lime-hibiscus", "JUICE-L", 10, 50), row("lime-hibiscus", "KAVA", 10, 10),
  row("pear-green-tea", "JUICE-P", 10, 50), row("pear-green-tea", "KAVA", 10, 10),
  row("lime-hibiscus-inspire", "JUICE-L", 10, 50), row("lime-hibiscus-inspire", "KRATOM", 1, 1),
  row("pear-green-tea-inspire", "JUICE-P", 10, 50), row("pear-green-tea-inspire", "KRATOM", 1, 1),
];
const priceIndex = { "v|JUICE-L": [{ min: 0, price: 10 }], "v|JUICE-P": [{ min: 0, price: 10 }], "v|KAVA": [{ min: 0, price: 100 }], "v|KRATOM": [{ min: 0, price: 200 }], "quartz|CIP-BATCH": [{ min: 0, price: 250 }] };
const tiers = [{ run_size: 1000, tolling: 0.5, cleaning: 0 }, { run_size: 4000, tolling: 0.4, cleaning: 0 }];
const run1Mix = { "lime-hibiscus": 1200, "pear-green-tea": 800 };
const salesMix = { HYDRATION: 0.5, INSPIRE: 0.5 };
const ratio = flavorRatioFor({ skus, runMix: run1Mix, salesMix });
const base = { startMonth: 0, endMonth: 12, demandFor: () => 600, leadMonths: 1, coverageMonths: 2, depositPct: 50, vendorLeadDays: { v: 21 } };
const cost = { skus, bom, priceIndex, tiers, packaging: [], rawInv0: {}, flavorRatio: ratio, copackerId: "quartz" };
const linesOfRun = (r) => [...new Set(Object.keys(r.mix).map((id) => skuLine(skus.find((s) => s.id === id))))].sort().join("+");

console.log("flavour ratio");
ok(Math.abs(Object.values(ratio).reduce((a, b) => a + b, 0) - 1) < 1e-9, "sums to 1 over the four SKUs");
ok(Math.abs(ratio["lime-hibiscus"] - 0.3) < 1e-9 && Math.abs(ratio["lime-hibiscus-inspire"] - 0.3) < 1e-9 && Math.abs(ratio["pear-green-tea-inspire"] - 0.2) < 1e-9, "each line's share split as run 1 splits its flavours (60/40)");
const r1 = flavorRatioFor({ skus, runMix: run1Mix, salesMix: { HYDRATION: 1, INSPIRE: 0 } });
ok(r1["lime-hibiscus-inspire"] === 0 && Math.abs(r1["lime-hibiscus"] - 0.6) < 1e-9, "a 100/0 sales mix is the old single-line ratio");
const onlyI = ratioForLine(ratio, "INSPIRE", skus);
ok(Object.keys(onlyI).join() === "lime-hibiscus-inspire,pear-green-tea-inspire" && Math.abs(onlyI["lime-hibiscus-inspire"] - 0.6) < 1e-9, "ratioForLine keeps one line, renormalised");
ok(ratioForLine(ratio, "UPBEAT", skus) === ratio && ratioForLine(ratio, null, skus) === ratio, "no SKUs for the line, or no line → the full ratio");

console.log("schedule");
const auto = buildSchedule({ ...base, run1Mix, cost, overrides: {} });
ok(auto.runs.length >= 3, `the demand places several runs (${auto.runs.length})`);
ok(JSON.stringify(auto.runs[0].mix) === JSON.stringify(run1Mix) && auto.runs[0].lines.join() === "HYDRATION", "run 1 is the entered HYDRATION mix");
ok(auto.runs.slice(1).every((r) => linesOfRun(r) === "HYDRATION+INSPIRE"), "auto runs make both lines");
{
  const r = auto.runs[1], tot = r.size;
  ok(Math.abs(r.mix["lime-hibiscus-inspire"] / tot - 0.3) < 0.01 && Math.abs(r.mix["pear-green-tea"] / tot - 0.2) < 0.01, "…at the sales-mix flavour ratio");
}
const pinned = buildSchedule({ ...base, run1Mix, cost, overrides: { 1: { line: "INSPIRE", orderM: 1 } } });
const r2 = pinned.runs[1];
ok(r2 && r2.lines.join() === "INSPIRE" && r2.lineOverridden, "a run pinned to INSPIRE makes only INSPIRE");
ok(r2 && Math.abs(r2.mix["lime-hibiscus-inspire"] / r2.size - 0.6) < 0.01, "…at run 1's flavour split");
ok(r2 && [1000, 4000].includes(r2.size), "…sized to a price break in total run cans (the co-packer's tiers are on the run, Hendra 2026-11-03)");
const juiceBuy = (r, code) => (r.groups.v || []).find((i) => i.cost_code === code)?.orderU || 0;
ok(juiceBuy(pinned.runs[0], "JUICE-L") === 50 && juiceBuy(pinned.runs[0], "JUICE-P") === 50, "run 1 buys whole MOQs of the juices");
const standalone = buildSchedule({ ...base, run1Mix: r2.mix, cost: { ...cost, flavorRatio: ratioForLine(ratio, "INSPIRE", skus) }, overrides: {} }).runs[0];
ok(r2.cash < standalone.cash - 1, `run 2 costs less on run 1's leftover ($${Math.round(r2.cash)} vs $${Math.round(standalone.cash)} standalone)`);
ok(!(r2.groups.v || []).some((i) => i.cost_code === "KAVA"), "…and buys no kava");
ok(pinned.runs.slice(2).every((r) => linesOfRun(r) === "HYDRATION+INSPIRE"), "runs after the pin go back to both lines");

console.log("plan assumptions: net terms for all, lowest prices");
{
  const tiered = { ...cost, priceIndex: { ...priceIndex, "v|JUICE-L": [{ min: 0, price: 10 }, { min: 1000, price: 6 }] } };
  const plain = buildSchedule({ ...base, run1Mix, cost: tiered, overrides: {} });
  const best = buildSchedule({ ...base, run1Mix, cost: tiered, overrides: {}, bestCostFrom: 4 });
  const late = (s) => s.runs.filter((r) => (r.effOrderM ?? r.orderM) >= 4);
  const early = (s) => s.runs.filter((r) => (r.effOrderM ?? r.orderM) < 4);
  ok(late(best).length > 0 && late(best).every((r, i) => r.perCan < late(plain)[i].perCan), "runs ordered from bestCostFrom cost less per can");
  ok(early(best).every((r, i) => Math.abs(r.perCan - early(plain)[i].perCan) < 1e-9), "runs ordered before it are priced as before");
  const lateRun = late(best)[0];
  const toll = lateRun.groups.quartz.find((i) => i.cost_code === "CO-PACK");
  ok(Math.abs(toll.price - 0.4) < 1e-9, "tolling at the lowest rate on file, whatever the run size");
  const net = buildSchedule({ ...base, run1Mix, cost, overrides: {}, vendorTermsFrom: { month: 4, days: 30 } });
  const pays = net.runs.flatMap((r) => r.payments.map((p) => ({ ...p, orderM: r.effOrderM ?? r.orderM, arriveM: r.arriveM, buyM: r.buyM })));
  ok(pays.filter((p) => p.orderM >= 4).every((p) => p.month === (p.kind === "copack" ? p.arriveM : p.buyM) + 1), "from the month, every vendor (Quartz too) is paid net 30 after landing — no deposit");
  ok(pays.filter((p) => p.orderM < 4 && p.kind === "copack").some((p) => p.month === p.orderM), "before it, Quartz's deposit still goes out at order");
  const tot = (s) => s.runs.reduce((a, r) => a + r.payments.reduce((b, p) => b + p.amount, 0), 0);
  ok(Math.abs(tot(net) - tot(buildSchedule({ ...base, run1Mix, cost, overrides: {} }))) < 1e-6, "terms move cash, never the amount");
}

console.log("the co-packer of record from the setting (Good Spring, GS-1042)");
{
  const sugarBom = [...bom, { ...row("lime-hibiscus", "KT9", 10, 0), vendor_id: "quartz" }, { ...row("pear-green-tea", "KT9", 10, 0), vendor_id: "quartz" }];
  const glCost = { ...cost, bom: sugarBom, copackerId: "good_spring", tiers: tiers.map((t) => ({ ...t, tolling: 0.43 })),
    priceIndex: { ...priceIndex, "quartz|KT9": [{ min: 0, price: 1 }], "good_spring|CIP-BATCH": [{ min: 0, price: 150 }] } };
  const gl = buildSchedule({ ...base, run1Mix, cost: glCost, overrides: {}, depositPct: 100 });
  const g1 = gl.runs[0];
  ok(!!g1.groups.good_spring && (g1.groups.quartz || []).every((i) => i.cost_code === "KT9"), "the co-pack is grouped under good_spring; Quartz holds only its sugar");
  const co = g1.groups.good_spring.find((i) => i.cost_code === "CO-PACK"), cl = g1.groups.good_spring.find((i) => i.cost_code === "CLEAN");
  ok(Math.abs(co.price - 0.43) < 1e-9 && cl.line === 300, "$0.43 a can and two $150 batch fees");
  const g2 = gl.runs[1];
  const cp = g2.payments.filter((p) => p.kind === "copack");
  ok(g2.arriveM > g2.effOrderM && cp.length === 1 && cp[0].vendor_id === "good_spring" && cp[0].month === g2.effOrderM, "deposit 100%: the whole co-pack is paid on the Order date");
  ok(g1.payments.some((p) => p.vendor_id === "quartz" && p.kind === "materials"), "Quartz's sugar is paid as materials");
  const half = buildSchedule({ ...base, run1Mix, cost: glCost, overrides: {}, depositPct: 50 }).runs[1].payments.filter((p) => p.kind === "copack");
  ok(half.length === 2 && half[1].month === g2.arriveM, "at 50% the balance waits for production day");
}

console.log("buy ahead to price breaks");
{
  const { breakBuy } = await import("../src/lib/runCost.js");
  const t = [{ min: 0, price: 10 }, { min: 100, price: 8 }, { min: 500, price: 6 }];
  ok(breakBuy(t, 40, 40, 30, 10, 10) === null, "no break the next months reach: order as before");
  const b = breakBuy(t, 40, 40, 600, 10, 10);
  ok(b && b.orderU === 500 && b.price === 6 && b.was === 10, "the forecast reaches 500: order 500 at $6, the highest break reached");
  ok(breakBuy(t, 40, 0, 600, 10, 10) === null, "nothing ordered this run: nothing bought ahead");
  const pi = { ...priceIndex, "v|KAVA": [{ min: 0, price: 100 }, { min: 40, price: 60 }] };
  const c = { skus, bom, priceIndex: pi, tiers, packaging: [], flavorRatio: ratio };
  const big = { ...base, demandFor: () => 2000 };
  const off = buildSchedule({ ...big, run1Mix, cost: c, overrides: {} });
  const on = buildSchedule({ ...big, run1Mix, cost: c, overrides: {}, breakAheadMonths: 6 });
  const kava = (s) => s.runs.slice(1).flatMap((r) => Object.values(r.groups).flat()).filter((i) => i.cost_code === "KAVA" && i.orderU > 0);
  ok(kava(off).every((i) => i.price === 100), "off: kava bought run by run at $100");
  ok(kava(on).some((i) => i.price === 60 && i.orderU >= 40) && on.runs.slice(1).some((r) => (r.breakBuys || []).some((b) => b.cost_code === "KAVA")), "on: a run buys 40 kg of kava at $60 and says so");
  ok(on.runs[0].breakBuys == null, "run 1 is never bought ahead");
  const held = (sch) => sch.runs.slice(1).reduce((a, r) => Math.max(a, r.carriedVal || 0), 0);
  ok(held(on) > held(off), "on: what's left after a run is valued (" + Math.round(held(on)) + " vs " + Math.round(held(off)) + " off)");
  const ix = on.runs.findIndex((x, i) => (x.carriedVal || 0) > 0 && i + 1 < on.runs.length && on.runs[i + 1].arriveM > x.arriveM);
  ok(ix >= 0 && (on.rawMatInvByMonth[on.runs[ix].arriveM] || 0) >= on.runs[ix].carriedVal - 1e-6, "...and stays in raw-material inventory after the run lands");
}

console.log("runs grow past the top break");
{
  const c = { skus, bom, priceIndex, tiers, packaging: [], flavorRatio: ratio };
  const s = buildSchedule({ ...base, demandFor: (m) => 3000 * (m + 1), run1Mix, cost: c, overrides: {} });
  ok(s.runs.some((r) => r.size > 4000), "a need above the top break makes a bigger run");
  ok(!(s.shortfallTotal > 0) || s.shortfallTotal < 3000 * 3, "demand no longer outruns supply for lack of run size");
}

console.log(fails ? `\n${fails} failing` : "\nall passing");
process.exit(fails ? 1 : 0);
