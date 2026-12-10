#!/usr/bin/env node
import { derive, normReadings, syncPlan, planDrift, impliedBurn,
         monthLabel, firstOfMonth, monthOfDate, forecastOpening } from "../src/lib/cashOnHand.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

eq("month 1 is January 2026", monthLabel(1), "Jan 2026");
eq("month 9 is September 2026", monthLabel(9), "Sep 2026");
eq("month 14 rolls into 2027", monthLabel(14), "Feb 2027");
eq("a month maps to its first day", firstOfMonth(9), "2026-09-01");
eq("a date maps back to its month", monthOfDate("2026-09-15"), 9);
eq("a 2027 date keeps counting", monthOfDate("2027-02-01"), 14);
eq("a junk date is not a month", monthOfDate("nonsense"), null);

const LIVE = [
  { model_month: 7, amount: 2821.54 },
  { model_month: 9, amount: 101800, funding_kind: "contribution", funding_amount: 100000, as_of: "2026-09-01" },
];
{
  const d = derive(LIVE);
  eq("cash on hand is the newest reading", d.cash, 101800);
  eq("the newest reading is the latest month", d.latest.model_month, 9);
  eq("anchors mirror every reading", d.anchors, { 7: 2821.54, 9: 101800 });
  eq("contributions sum into paid-in capital", d.contributed, 100000);
  eq("nothing is booked as a loan", d.notesPayable, 0);
}

{
  const d = derive([...LIVE, { model_month: 10, amount: 150000, funding_kind: "loan", funding_amount: 50000 }]);
  eq("a loan does not touch paid-in capital", d.contributed, 100000);
  eq("a loan lands in notes payable", d.notesPayable, 50000);
  eq("total funding in counts both", d.fundingIn, 150000);
  eq("cash follows the newest reading", d.cash, 150000);
}

eq("a reading with no amount is not a reading", derive([{ model_month: 5 }]).readings.length, 0);
eq("a null balance is dropped", derive([{ model_month: 5, amount: null }]).readings.length, 0);
eq("one reading per month — the last one wins",
  derive([{ model_month: 5, amount: 10 }, { model_month: 5, amount: 20 }]).anchors, { 5: 20 });
eq("readings come back in month order",
  normReadings([{ model_month: 9, amount: 1 }, { model_month: 7, amount: 2 }]).map((r) => r.model_month), [7, 9]);
eq("an unknown funding kind is ignored, and its amount with it",
  derive([{ model_month: 7, amount: 100, funding_kind: "wishes", funding_amount: 999 }]).readings[0].funding_amount, null);
eq("a reading with no statement date gets the first of its month",
  derive([{ model_month: 9, amount: 5 }]).readings[0].as_of, "2026-09-01");

{
  const p = syncPlan(LIVE);
  eq("every reading becomes an anchor", p.anchors, [{ model_month: 7, balance: 2821.54 }, { model_month: 9, balance: 101800 }]);
  eq("the balance sheet takes the newest", p.cashPosition, { amount: 101800, as_of: "2026-09-01" });
  eq("equity and debt are no longer written from a bank reading — Financing owns them", p.settings, []);
  eq("no readings means zero, not stale", syncPlan([]).cashPosition, { amount: 0, as_of: null });
}

{
  const dr = planDrift({ readings: LIVE, startCash: 102822, startMonth: 7 });
  eq("the drift is caught", dr.drifted, true);
  eq("it is measured against the reading at or before the start month", dr.basis.model_month, 7);
  eq("and it is the whole contribution", dr.delta, 100000);
  eq("the plan is the optimistic side", dr.direction, "optimistic");
}
eq("a plan that matches the bank does not nag",
  planDrift({ readings: LIVE, startCash: 2822, startMonth: 7 }).drifted, false);
eq("a rounding-sized gap does not nag",
  planDrift({ readings: LIVE, startCash: 2822, startMonth: 7, tolerance: 5 }).drifted, false);
eq("a later reading is not a discrepancy with an earlier plan start",
  planDrift({ readings: LIVE, startCash: 2822, startMonth: 7 }).basis.model_month, 7);
eq("moving the plan start forward compares against the newer reading",
  planDrift({ readings: LIVE, startCash: 101800, startMonth: 9 }).drifted, false);
eq("no plan, nothing to compare", planDrift({ readings: LIVE, startCash: null, startMonth: 7 }), null);
eq("no reading before the start month, nothing to compare",
  planDrift({ readings: LIVE, startCash: 5, startMonth: 1 }), null);

{
  const b = impliedBurn(LIVE);
  eq("burn spans the two newest readings", [b.from.model_month, b.to.model_month, b.months], [7, 9, 2]);
  eq("funding is backed out before calling it burn", Math.round(b.net), -1022);
  eq("per month", b.perMonth, -511);
}
eq("one reading is not a burn rate", impliedBurn([{ model_month: 7, amount: 1 }]), null);

eq("a month-end reading opens the next month", forecastOpening([{ as_of: "2026-10-09", amount: 49929.48 }, { as_of: "2026-11-30", amount: 47272.39 }]), { month: 12, balance: 47272.39, asOf: "2026-11-30" });
eq("a mid-month reading opens its own month", forecastOpening([{ as_of: "2026-10-09", amount: 49929.48 }]), { month: 10, balance: 49929.48, asOf: "2026-10-09" });
eq("Dec 28 counts as December's end", forecastOpening([{ as_of: "2026-12-28", amount: 1 }]).month, 13);
eq("no readings, no opening", forecastOpening([{ as_of: null, amount: 5 }]), null);

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
