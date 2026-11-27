#!/usr/bin/env node
import {
  newCycle, cycleTitle, bomPrefill, consumptionPlan, materialsAtRisk,
  earliestProduction, proposeRun, overridesForProposal, isOpen, MAT_BUFFER_DAYS, DAY,
} from "../src/lib/buildCycles.js";
import { normFormula, setLine } from "../src/lib/formulaGate.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const near = (name, got, want, tol = 1e-6) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", got, "\n  want:", want); }
  else console.log("ok  ", name);
};

const T = Date.UTC(2026, 8, 1);

eq("a round is titled by its number", cycleTitle({ round: 13 }), "Round 13");
eq("a label rides alongside the number", cycleTitle({ round: 13, label: "kalani swap" }), "Round 13 · kalani swap");
eq("a cycle with no round still reads sensibly", cycleTitle({}), "Round 1");

eq("a planned cycle is open", isOpen(newCycle({})), true);
eq("a cycle carries its round as a number", newCycle({ round: 13 }).round, 13);
eq("a round number is never zero or negative", [newCycle({ round: 0 }).round, newCycle({ round: -4 }).round], [1, 1]);
eq("a cycle remembers which line it belongs to", newCycle({ line: "inspire" }).line, "inspire");
eq("a revised cycle is closed", isOpen({ status: "revise" }), false);
eq("a ready cycle is closed", isOpen({ status: "ready" }), false);
eq("a shelved cycle is closed", isOpen({ status: "shelved" }), false);

const skus = [{ id: "pgt", name: "Pear Green Tea", can_ml: 355, label_basis_g: 100 }];
const bom = [
  { sku_id: "pgt", cost_code: "KAVA-30", ingredient: "Kava extract", vendor_id: "gilmore", purchase_unit: "lb", unit_grams: 453.592, grams_per_100g: 2 },
  { sku_id: "pgt", cost_code: "PEAR-JC", ingredient: "Pear juice conc", vendor_id: "northwind_naturals", purchase_unit: "lb", unit_grams: 453.592, grams_per_100g: 5 },
  { sku_id: "pgt", cost_code: null, ingredient: "Water", vendor_id: null, purchase_unit: "lb", unit_grams: 453.592, grams_per_100g: 90 },
];
const filled = bomPrefill({ skus, bom, skuIds: ["pgt"], batchCans: 24 });
eq("only coded lines are prefilled", filled.map((m) => m.code), ["KAVA-30", "PEAR-JC"]);
near("kava scales by can ml over label basis", filled[0].qty, 0.376, 0.001);
near("pear scales the same way", filled[1].qty, 0.939, 0.001);
eq("a zero batch prefills nothing", bomPrefill({ skus, bom, skuIds: ["pgt"], batchCans: 0 }).length, 0);

const cyc = { materials: [{ code: "KAVA-30", ingredient: "Kava extract", unit: "lb", qty: 0.5 }, { code: "PEAR-JC", ingredient: "Pear juice conc", unit: "lb", qty: 2 }] };
const plan = consumptionPlan(cyc, { "KAVA-30": 10, "PEAR-JC": 1 });
eq("consumption shows the before and after", [plan[0].from, plan[0].to], [10, 9.5]);
eq("a line that overdraws the ledger is flagged", [plan[0].short, plan[1].short], [false, true]);
eq("zero-quantity lines are dropped", consumptionPlan({ materials: [{ code: "X", qty: 0 }] }, {}).length, 0);

const inv = [
  { code: "KAVA-30", ingredient: "Kava extract", vendor_id: "gilmore", unit: "lb", on_hand: 10 },
  { code: "ERYTH", ingredient: "Erythritol", vendor_id: "carver", unit: "lb", on_hand: 50 },
  { code: "GONE", ingredient: "Old masking flavor", vendor_id: "saffron", unit: "lb", on_hand: 0 },
];
const risk = materialsAtRisk({ invRows: inv, bom, priceOf: (r) => ({ ERYTH: 3, "KAVA-30": 40 }[r.code] || 0) });
eq("only ingredients absent from the BOM are at risk", risk.lines.map((l) => l.code), ["ERYTH"]);
eq("dead stock is valued at its price", risk.total, 150);
eq("a zero on-hand line is not dead stock", risk.lines.some((l) => l.code === "GONE"), false);
eq("an explicitly kept code is excluded",
  materialsAtRisk({ invRows: inv, bom, priceOf: () => 3, keepCodes: ["ERYTH"] }).total, 0);

const formula = setLine(normFormula(null), "hydration", { rev: 2 });
const tasks = [
  { id: "pal",    name: "PAL",           flines: ["hydration"], s: "todo", start: T, end: T + 20 * DAY },
  { id: "labels", name: "Labels",        flines: ["hydration"], s: "done", frevs: { hydration: 2 }, start: T, end: T + 40 * DAY },
  { id: "old",    name: "Website copy",  flines: ["hydration"], s: "done", frevs: { hydration: 1 }, start: T, end: T + 30 * DAY },
  { id: "upl",    name: "UPBEAT spec",   flines: ["upbeat"], s: "todo", start: T, end: T + 60 * DAY },
  { id: "ads",    name: "Ads",           s: "todo", start: T, end: T + 90 * DAY },
];
const e = earliestProduction({ tasks, formula, line: "hydration", from: T });
eq("the latest outstanding finish for this line sets the floor", (e.date - T) / DAY, 30);
eq("work finished against the CURRENT revision does not gate", e.gating.some((t) => t.id === "labels"), false);
eq("work finished against an older revision does gate", e.gating.some((t) => t.id === "old"), true);
eq("another line's open work does not gate", e.gating.some((t) => t.id === "upl"), false);
eq("unrelated work does not gate", e.gating.some((t) => t.id === "ads"), false);
eq("UPBEAT is gated by its own work",
  (earliestProduction({ tasks, formula, line: "upbeat", from: T }).date - T) / DAY, 60);
eq("nothing outstanding means production could start today",
  earliestProduction({ tasks: [{ id: "a", s: "done" }], formula, line: "hydration", from: T }).date, T);

const prop = proposeRun({
  productionDate: T + 100 * DAY,
  orderVendors: ["northwind_naturals", "carver", "quartz"],
  leads: { northwind_naturals: 45, quartz: 14, carver: 21 }, from: T, copackerId: "quartz",
});
eq("the longest ingredient lead drives the mats date", prop.leadDays, 45);
eq("the co-packer is not an ingredient lead", prop.critical.some((c) => c.vendor_id === "quartz"), false);
eq("mats are ordered lead + buffer ahead", (prop.productionDate - prop.matsOrderBy) / DAY, 45 + MAT_BUFFER_DAYS);
eq("the run is booked on the co-packer's own lead", (prop.productionDate - prop.runOrderBy) / DAY, 14);
eq("slack is measured from today", prop.matsSlackDays, 100 - 45 - MAT_BUFFER_DAYS);
eq("a date the leads can meet is kept and the tasks set it", [prop.productionDate, prop.bound, prop.pushedDays], [T + 100 * DAY, "tasks", 0]);
eq("nothing left to order needs no lead time",
  proposeRun({ leads: { northwind_naturals: 45, quartz: 14 },  productionDate: T + 10 * DAY, orderVendors: [], from: T }).leadDays, 0);

const late = proposeRun({ leads: { northwind_naturals: 45, quartz: 14 },  productionDate: T + 10 * DAY, orderVendors: ["northwind_naturals", "kalani"], from: T });
eq("production can't beat today + longest lead + buffer", (late.productionDate - T) / DAY, 45 + MAT_BUFFER_DAYS);
eq("the materials set it", late.bound, "materials");
eq("the asked-for date is kept for display", [late.requestedDate, late.pushedDays], [T + 10 * DAY, 45 + MAT_BUFFER_DAYS - 10]);
eq("the order goes out today, not in the past", [late.orderBy, late.slackDays, late.matsSlackDays], [T, 0, 0]);
const copackBound = proposeRun({ productionDate: T, orderVendors: [], leads: { northwind_naturals: 45, quartz: 14, quartz: 30 }, from: T, copackerId: "quartz" });
const glProp = proposeRun({ productionDate: T + 100 * DAY, orderVendors: ["northwind_naturals", "quartz", "good_spring"], leads: { northwind_naturals: 45, quartz: 14, good_spring: 21, quartz: 14 }, from: T, copackerId: "good_spring" });
eq("the co-packer comes from the setting: Good Spring's lead books the run, Quartz (house stock) is a material",
  [(glProp.productionDate - glProp.runOrderBy) / DAY, glProp.critical.map((c) => c.vendor_id)], [21, ["northwind_naturals", "quartz"]]);
eq("with nothing to buy, the co-packer's booking lead sets the floor",
  [(copackBound.productionDate - T) / DAY, copackBound.bound, copackBound.slackDays], [30, "copack", 0]);

eq("one order date: the earlier of materials and co-pack", prop.orderBy, Math.min(prop.matsOrderBy, prop.runOrderBy));
const ov = overridesForProposal({ 0: { buyDate: "2026-09-07", size: 10668 }, 2: { orderDate: "2027-01-05" } }, prop);
eq("run 0 gets one pinned order date and keeps its size; the legacy buyDate goes", Object.keys(ov[0]).sort(), ["orderDate", "size"]);
eq("a pin on another run is left alone", ov[2].orderDate, "2027-01-05");

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
