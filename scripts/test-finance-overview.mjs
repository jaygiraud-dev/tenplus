#!/usr/bin/env node
import { pnlModel, pnlBounds, balanceSheet, spendCoverage, coverageKind, ageOf, STALE_AFTER_DAYS } from "../src/lib/financeStatements.js";
import { financeAlerts, lateFundingEvents } from "../src/lib/financeOverview.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};

const today = new Date(2026, 9, 9);

const txns = [
  { date: "2026-02-03", amount: 1000, bucket: "G&A - Software", status: "confirmed" },
  { date: "2026-05-10", amount: 400, bucket: "R&D - Lab", status: "confirmed" },
  { date: "2026-06-01", amount: 250, bucket: "GTM - Events", status: "confirmed" },
  { date: "2026-07-01", amount: 900, bucket: "Revenue - DTC", status: "confirmed" },
  { date: "2025-12-31", amount: 9999, bucket: "G&A - Software", status: "confirmed" },
];
const people = [{ monthly_cost: 100, start_date: "2026-09-01", active: true, payroll_key: "marketingPayroll" }];
const p = pnlModel({ txns, people, bounds: pnlBounds("ytd", today) });
eq("P&L YTD revenue", p.revenue, 900);
eq("P&L YTD G&A / R&D / S&M (payroll Sep + Oct into S&M)", [p.ga, p.rnd, p.sm], [1000, 400, 450]);
eq("P&L YTD net", p.netIncome, 900 - 1000 - 400 - 450);
eq("P&L month bounds start Oct 1", pnlBounds("month", today).start.getDate(), 1);

const bs = balanceSheet({
  txns, receipts: [{ type: "invoice", status: "pending", amount: 300, date: "2026-09-01" }], people,
  inv: [{ code: "X", vendor_id: "v", on_hand: 10 }], prices: [{ vendor_id: "v", product_code: "X", min_qty: 1, price_per_unit: 2 }],
  runs: [], econ: [], cashRow: { amount: 500, as_of: "2026-07-01" }, fs: {}, finEvents: [], asOf: "2026-10-09",
});
eq("BS cash is the bank reading, with its date", [bs.cash, bs.cashAsOf], [500, "2026-07-01"]);
eq("BS raw inventory at lowest tier", bs.rawInv, 20);
eq("BS AP = open invoices", bs.ap, 300);
eq("BS gap = assets − (liabilities + equity)", Math.round(bs.gap), Math.round(bs.totalAssets - bs.totalLE));

const offTx = [
  ...txns,
  { date: "2026-08-01", amount: 6000, category: "Inventory Build", bucket: "Inventory Build", status: "confirmed" },
  { date: "2026-08-02", amount: 1125, category: "Inventory Build", bucket: "InventoryBuild", status: "confirmed" },
  { date: "2026-08-03", amount: 200, category: "Transfer", bucket: "Transfer", status: "confirmed" },
  { date: "2026-08-04", amount: 300, category: "CapEx - Equipment", bucket: "CapEx - Equipment", status: "confirmed" },
];
const p2 = pnlModel({ txns: offTx, people, bounds: pnlBounds("ytd", today) });
eq("Inventory Build / Transfer / CapEx never land in G&A", [p2.ga, p2.cogs, p2.netIncome], [p.ga, 0, p.netIncome]);
eq("…they sit in Not on the P&L", [p2.offPnl, p2.byLine.off.length], [7625, 4]);
eq("…and not in the monthly trend", p2.months, p.months);
const bs2 = balanceSheet({ txns: offTx, receipts: [], people, inv: [], prices: [], runs: [], econ: [], cashRow: { amount: 0 }, fs: {}, finEvents: [], asOf: "2026-10-09" });
const bs1 = balanceSheet({ txns, receipts: [], people, inv: [], prices: [], runs: [], econ: [], cashRow: { amount: 0 }, fs: {}, finEvents: [], asOf: "2026-10-09" });
eq("BS deficit leaves out inventory bought", bs2.accumulatedDeficit, bs1.accumulatedDeficit);

const cov = spendCoverage(
  [
    { id: "r1", status: "unmatched", bucket: "Mystery Spend", amount: 50 },
    { id: "r2", status: "matched", bucket: "Mystery Spend", amount: 999 },
    { id: "r3", status: "unmatched", bucket: "Mystery Spend", amount: 7 },
    { id: "r4", status: "booked", bucket: "Inventory Build", amount: 1835 },
    { id: "r5", status: "unmatched", bucket: "People - Contractors - Marketing", amount: 601 },
    { id: "r6", status: "unmatched", bucket: "R&D - Sensory / Consumer Testing", amount: 135 },
  ],
  [
    { bucket: "Ignore", amount: 60674 },
    { bucket: "Inventory Build", amount: 41726 },
    { bucket: "CapEx - Equipment", amount: 4597 },
    { bucket: "COGS", category: "COGS - 3PL Fulfillment", amount: 36 },
    { bucket: "G&A - Software", amount: 10 },
    { bucket: "Mystery Spend", amount: 5, receipt_id: "r3" },
  ]
);
eq("coverage: off-P&L is never an orphan; matched receipts aren't counted twice",
  [cov.orphans.map((o) => [o.bucket, o.total]), cov.orphanTotal], [[["Mystery Spend", 55]], 55]);
eq("coverage: off-P&L listed apart", [cov.offPnl.map((o) => o.bucket).sort(), cov.offTotal], [["CapEx - Equipment", "Ignore", "Inventory Build"], 60674 + 41726 + 4597]);
eq("coverage: coarse COGS, People and R&D subs land on a line", cov.mappedTotal, 601 + 135 + 36 + 10);
eq("coverage: kinds", [coverageKind("Ignore"), coverageKind("COGS"), coverageKind("Inventory Build"), coverageKind("Something New"), coverageKind(null, "G&A - Software")], ["off", "budget", "off", "orphan", "budget"]);

eq("age of a Jul 1 reading on Oct 9", ageOf("2026-07-01", today), { days: 100, stale: true });
eq("a 35-day-old reading is not stale yet", ageOf("2026-09-04", today).stale, false);
eq("stale threshold", STALE_AFTER_DAYS, 35);

const events = [
  { id: "loan", status: "committed", expected_date: "2026-09-30", expected_amount: 100000, label: "Founder loan" },
  { id: "round", isRound: true, status: "committed", expected_date: "2026-09-01" },
  { id: "later", status: "committed", expected_date: "2026-12-01", expected_amount: 5 },
];
const late = lateFundingEvents(events, today);
eq("late funding: committed, past its date, not a round", late.map((e) => e.id), ["loan"]);

const alerts = financeAlerts({
  today,
  signals: [{ severity: "critical", msg: "Projected cash goes NEGATIVE in Mar 2027 (5 mo out). Raise or cut planned spend now." }, { severity: "neutral", msg: "x" }],
  reading: { as_of: "2026-07-01", amount: 2822 },
  invoices: [
    { id: "a", vendor: "Native Development", due_date: "2026-09-14", amount: 2272.67, invoice_number: "26136" },
    { id: "b", vendor: "NV Nutra", due_date: "2026-10-13", amount: 844 },
    { id: "c", vendor: "Later Co", due_date: "2026-11-30", amount: 1 },
  ],
  coverage: cov, bsGap: 485, needsBankLine: 3, bankNoReceipt: 2, deckChanged: ["Growth engine"], lateFunding: late,
});
eq("alerts: rose first, then amber, then grey", alerts.map((a) => a.tone), ["rose", "rose", "amber", "amber", "amber", "amber", "amber", null, null]);
eq("signal splits into title and next step", [alerts[0].title, alerts[0].sub], ["Projected cash goes NEGATIVE in Mar 2027 (5 mo out)", "Raise or cut planned spend now"]);
eq("overdue invoice names the vendor and the days", [alerts[1].title, alerts[1].sub], ["Pay Native Development — $2,273", "#26136 · 25 days overdue"]);
eq("due this week excludes later invoices", alerts.find((a) => a.key.startsWith("due7|")).sub, "NV Nutra");
eq("every alert says where it's fixed", alerts.every((a) => a.where && a.target), true);
eq("a changed number gives a new key (so a ✕ doesn't hide the new state)",
  financeAlerts({ today, bsGap: 486 }).find((a) => a.target === "balance").key !== financeAlerts({ today, bsGap: 485 }).find((a) => a.target === "balance").key, true);
eq("a fresh reading raises nothing", financeAlerts({ today, reading: { as_of: "2026-10-01", amount: 1 } }).length, 0);
eq("no reading at all is flagged", financeAlerts({ today }).map((a) => a.key), ["nobank"]);
{
  const fresh = { as_of: "2026-10-01", amount: 1 };
  const gap = financeAlerts({ today, reading: fresh, bankGap: { from: "2026-10-09", to: "2026-11-14", difference: 241.19 } });
  eq("a bank that doesn't reconcile reaches Overview, to the cent", [gap[0]?.target, gap[0]?.title], ["cash", "The bank doesn't reconcile — $241.19 more in the bank than its lines"]);
  eq("reconciled to the penny raises nothing", financeAlerts({ today, reading: fresh, bankGap: { from: "2026-10-09", to: "2026-11-14", difference: 0 } }).length, 0);
  const le = financeAlerts({ today, reading: fresh, toExplain: 3600.79 });
  eq("what the ledger can't place reaches Overview", [le[0]?.target, le[0]?.title], ["balance", "$3,600.79 in the books still to explain"]);
  eq("a ledger with nothing to explain raises nothing", financeAlerts({ today, reading: fresh, toExplain: 0 }).length, 0);
  eq("its key changes with the cents, so a ✕ hides only this version",
    gap[0].key !== financeAlerts({ today, reading: fresh, bankGap: { from: "2026-10-09", to: "2026-11-14", difference: 241.18 } })[0].key, true);
}

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nfinance-overview: all passed");
