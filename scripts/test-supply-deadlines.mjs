#!/usr/bin/env node
import { supplyAttention, supplyRiskCount, plannedMatsDate, riskLeadDays, nameList, DAY }
  from "../src/lib/supplyDeadlines.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const day = (s) => new Date(s + "T00:00:00").getTime();
const TODAY = day("2026-09-01");
const PROD = day("2026-10-30");

const RISKS = [
  { id: "kava", supplierId: "sol_nutra", supplier: "Sol Nutraceuticals", rawLeadDays: 42, transitDays: 10 },
  { id: "hib",  supplierId: "dorfler",    supplier: "Dörfler",             rawLeadDays: 35, transitDays: 10 },
  { id: "gwd",  supplierId: "greenfield", supplier: "Greenfield",          rawLeadDays: 30, transitDays: 10 },
  { id: "vd",   supplierId: "victoria_dale", supplier: "Victoria Dale",  rawLeadDays: 14, transitDays: 10 },
  { id: "the",  supplierId: "bulk",      supplier: "BulkNutrients",    rawLeadDays: 7,  transitDays: 10 },
];
const base = { leadRisks: RISKS, supMap: {}, orderedVendors: new Set(), tasks: [], prodStart: PROD, from: TODAY };

eq("the plan comes from run 0's order date", plannedMatsDate({ 0: { orderDate: "2026-09-25" } }), day("2026-09-25"));
eq("a legacy buyDate still reads as the plan", plannedMatsDate({ 0: { buyDate: "2026-09-25" } }), day("2026-09-25"));
eq("a string key works too", plannedMatsDate({ "0": { orderDate: "2026-09-25" } }), day("2026-09-25"));
eq("no pin means no plan", plannedMatsDate({ 1: { orderDate: "2027-01-01" } }), null);
eq("junk means no plan", plannedMatsDate(null), null);

{
  const a = supplyAttention({ ...base, matsPlan: day("2026-09-25") });
  eq("only leads that can't make the run are flagged", a.infeasible.map((r) => r.id), ["kava", "hib", "gwd"]);
  eq("worst first", a.infeasible[0].shortDays, 17);
  eq("a lead that fits is not flagged", a.infeasible.some((r) => r.id === "vd"), false);
  eq("nothing is due while the planned order date is weeks away", a.dueNow.length, 0);
  eq("the badge counts the decisions, not the ingredients", supplyRiskCount(a), 3);
}

{
  const a = supplyAttention({ ...base, matsPlan: day("2026-09-25"), from: day("2026-09-20") });
  eq("the feasible vendors come due when the plan date is within the week",
    a.dueNow.map((r) => r.id), ["vd", "the"]);
  eq("the infeasible ones stay in their own bucket", a.infeasible.length, 3);
}

{
  const a = supplyAttention({ ...base, matsPlan: day("2026-09-05") });
  eq("an earlier materials order makes the long leads fit", a.infeasible.length, 0);
  eq("and they all come due, because that date is this week", a.dueNow.length, 5);
}

{
  const a = supplyAttention({ ...base, matsPlan: day("2026-08-20") });
  eq("a past planned date puts everything feasible in front of you", a.dueNow.length, 5);
  eq("nothing is infeasible from a date that early", a.infeasible.length, 0);
}

{
  const a = supplyAttention({ ...base, matsPlan: null });
  eq("only the leads whose deadline is within the week show", a.dueNow.map((r) => r.id), ["kava"]);
  eq("nothing is infeasible without a plan to judge", a.infeasible.length, 0);
}

{
  const ordered = new Set(["sol_nutra"]);
  eq("a placed purchase order clears that vendor",
    supplyAttention({ ...base, matsPlan: day("2026-09-25"), orderedVendors: ordered }).infeasible.map((r) => r.id),
    ["hib", "gwd"]);
  eq("an inactive supplier is skipped",
    supplyAttention({ ...base, matsPlan: day("2026-09-25"), supMap: { dorfler: { inactive: true } } }).infeasible.map((r) => r.id),
    ["kava", "gwd"]);
  eq("an order task already underway clears it",
    supplyAttention({
      ...base, matsPlan: day("2026-09-25"),
      leadRisks: RISKS.map((r) => r.id === "kava" ? { ...r, orderTaskId: "t1" } : r),
      tasks: [{ id: "t1", s: "in_progress" }],
    }).infeasible.map((r) => r.id), ["hib", "gwd"]);
}

eq("without a production date there is nothing to say",
  supplyAttention({ ...base, prodStart: null, matsPlan: day("2026-09-25") }).open.length, 0);

eq("a live lead in days wins over the estimate", riskLeadDays({ rawLeadDays: 42, transitDays: 10 }, { lead_time_days: 20 }), 30);
eq("a live lead in weeks is converted", riskLeadDays({ rawLeadDays: 42, transitDays: 10 }, { lead_time_weeks: 3 }), 31);
eq("no vendor record falls back to the estimate", riskLeadDays({ rawLeadDays: 42, transitDays: 10 }, null), 52);
eq("a live lead actually changes the verdict",
  supplyAttention({ ...base, matsPlan: day("2026-09-25"), supMap: { sol_nutra: { lead_time_days: 10 } } }).infeasible.map((r) => r.id),
  ["hib", "gwd"]);

eq("one vendor", nameList([{ supplier: "A" }]), "A");
eq("two vendors", nameList([{ supplier: "A" }, { supplier: "B" }]), "A and B");
eq("three fit", nameList([{ supplier: "A" }, { supplier: "B" }, { supplier: "C" }]), "A, B and C");
eq("more than three are summarised",
  nameList([{ supplier: "A" }, { supplier: "B" }, { supplier: "C" }, { supplier: "D" }]), "A, B and 2 others");

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
