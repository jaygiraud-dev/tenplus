#!/usr/bin/env node
import { buildJournal, balances, trialBalance, unbalancedEntries, balanceSheetFrom, pnlFrom, suspenseItems, debitAccountFor, inventoryAccountFor, accountEntries } from "../src/lib/ledger.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const CASH = new Set(["us-bank", "default-1", "dylan-2222"]);
const line = (o) => ({ status: "confirmed", source: "csv", source_account_id: "us-bank", ...o });

eq("categories debit the right account", [
  debitAccountFor("Inventory Build", "Inventory Build"), debitAccountFor("G&A - Software", "G&A"), debitAccountFor("R&D - Formulation", "R&D"),
  debitAccountFor("GTM - Events", "GTM"), debitAccountFor("Ignore", "Ignore"), debitAccountFor("CapEx - Equipment", null),
  debitAccountFor("Founder Loan Repayment", null), debitAccountFor(null, null), debitAccountFor("COGS - Freight", "COGS"),
], ["inventory", "ga", "rnd", "sm", "suspense", "equipment", "due_loans", "suspense", "cogs"]);

const events = [
  { id: "loan", kind: "shareholder_cash_loan", status: "closed", closed_date: "2026-10-10", actual_amount: 50000, expected_amount: 50000, label: "Founder loan", terms: { rate_spread_pct: 3 } },
  { id: "dj", kind: "founder_deferral", status: "closed", label: "Deferred salary — Hendra 2026", terms: { from_ym: "2026-01", to_ym: "2026-12", monthly_amount: 10000, rate_spread_pct: 3 } },
];
const credits = [
  { id: "c1", date: "2026-10-09", amount: 49980, kind: "financing", source_account_id: "us-bank", description: "WIRE TRANSFER DEPOSIT" },
  { id: "c2", date: "2026-10-21", amount: 9103.5, kind: "returned_payment", source_account_id: "us-bank" },
  { id: "c3", date: "2026-11-03", amount: 180.94, kind: "refund", source_account_id: "default-1" },
];
const txns = [
  line({ id: "t1", date: "2026-10-07", amount: 36, category: "G&A - Banking & Payment Fees", bucket: "G&A" }),
  line({ id: "t2", date: "2026-10-19", amount: 9103.5, category: "Ignore", bucket: "Ignore" }),
  line({ id: "t3", date: "2026-10-28", amount: 9103.5, category: "Inventory Build", bucket: "Inventory Build" }),
  line({ id: "t4", date: "2026-11-02", amount: 394.89, category: "G&A - Travel & Lodging", bucket: "G&A", source_account_id: "default-1" }),
  line({ id: "t5", date: "2026-11-06", amount: 905, status: "imported", category: null, bucket: null, source_account_id: "default-1" }),
  line({ id: "t6", date: "2026-11-05", amount: 1398.43, source: "invoice", category: "Inventory Build", bucket: "Inventory Build" }),
  line({ id: "t7", date: "2026-10-30", amount: 243.64, source: "receipt", category: "GTM - Events", bucket: "GTM", source_account_id: "default-3" }),
  line({ id: "t8", date: "2026-09-01", amount: 9923.98, category: "Ignore", bucket: "Ignore", source_account_id: "cibc-chequing" }),
  line({ id: "t9", date: "2026-10-27", amount: 500, source: "meta", category: "GTM - Digital Ads", bucket: "GTM", source_account_id: null }),
  line({ id: "t10", date: "2026-11-07", amount: 12, status: "imported", source_account_id: "default-3" }),
];
const receipts = [{ id: "r1", type: "invoice", status: "pending", date: "2026-11-11", amount: 1183, vendor: "Fintons", invoice_number: "SO-1", category: "Inventory Build", bucket: "Inventory Build" }];
const J = buildJournal({ txns, credits, events, receipts, cashAccounts: CASH, asOf: "2026-11-16", primePct: 4.45 });

eq("every entry balances", unbalancedEntries(J).length, 0);
eq("the trial balance is zero", trialBalance(J), 0);
const loanEntry = J.find((e) => e.ref === "loan" && e.source === "financing");
eq("the $50,000 loan: $49,980 cash, $20 bank fee, $50,000 owed", loanEntry.lines.map((l) => [l.acct, l.dr, l.cr]), [["cash", 4998000, 0], ["ga", 2000, 0], ["due_loans", 0, 5000000]]);
eq("the deposit isn't posted a second time", J.filter((e) => e.ref === "c1").length, 0);
const b = balances(J, { to: "2026-11-16" });
eq("cash = deposit + credits − every statement debit − outstanding", b.cash / 100, Math.round((49980 + 9103.5 + 180.94 - 36 - 9103.5 - 9103.5 - 394.89 - 905 - 1398.43) * 100) / 100);
eq("the ACH that came back nets to zero in suspense; the uncategorised $905 waits there", b.suspense / 100, 905);
eq("inventory at cost: the wire, the open Fintons bill and the outstanding ACH", b.inventory / 100, 9103.5 + 1398.43 + 1183);
eq("Hendra's card is owed back; his own spending and unreviewed lines are not the company's", b.due_expenses / 100, -243.64);
eq("an open invoice is owed to the vendor", b.ap / 100, -1183);
eq("a refund lowers G&A", J.find((e) => e.ref === "c3").lines.map((l) => l.acct), ["cash", "ga"]);
eq("ad syncs post nothing", J.some((e) => e.ref === "t9"), false);

const bs = balanceSheetFrom(J, "2026-11-16");
eq("the balance sheet ties by construction", bs.difference, 0);
eq("owed to founders = the loan + Hendra's card", bs.dueToShareholders, 50243.64);
const sal = bs.liabilities.find((l) => l.acct === "deferred_salaries").amount;
eq("deferred salary through October's month-end (November not yet earned in full)", sal, 100000);
const pnl = pnlFrom(J, { from: "2026-01-01", to: "2026-11-16" });
eq("the P&L carries founder salary and interest", [pnl.salaries, pnl.interest > 0], [100000, true]);
eq("net income = −(every expense − income)", pnl.netIncome, Math.round(-(pnl.ga + pnl.sm + pnl.rnd + pnl.salaries + pnl.interest + pnl.cogs - pnl.revenue - pnl.otherIncome) * 100) / 100);
eq("accumulated deficit on the sheet = the P&L since inception", bs.equity.find((e) => e.acct === "retained").amount, pnlFrom(J, { from: "2000-01-01", to: "2026-11-16" }).netIncome);
eq("suspense lists what needs a decision", suspenseItems(J, "2026-11-16").map((s) => s.amount).sort((a, c) => a - c), [-9103.5, 905, 9103.5]);

const J2 = buildJournal({ txns: [line({ id: "a", date: "2026-10-12", amount: 100, category: "G&A - Software", bucket: "G&A" })], cashAccounts: CASH, reading: { as_of: "2026-10-31", amount: 400 }, asOf: "2026-10-31" });
const b2 = balances(J2, { to: "2026-10-31" });
eq("cash equals the bank reading", b2.cash / 100, 400);
eq("the $500 the lines don't explain is named, not hidden", b2.opening / 100, -500);
eq("a loan with no deposit on the statement waits in suspense", balances(buildJournal({ events: [events[0]], asOf: "2026-10-31" })).suspense / 100, 50000);

const CARDS = [{ id: "cansupply", name: "CanSupply", type: "packaging" }, { id: "good_spring", name: "Good Spring Bev Co", type: "copack" },
  { id: "echo_logistics", name: "Echo Global Logistics", type: "freight" }, { id: "kalani", name: "Kalani", type: "ingredient" },
  { id: "nv_nutra", name: "NV Nutra / Monterey Bay Herb Co.", type: undefined }, { id: "northwind_naturals", name: "Northwind Naturals (NWN)" }];
eq("inventory class from the vendor card", ["CanSupply", "Good Spring Bev Co", "Echo Global Logistics", "Kalani Global Limited", "NV Nutra", "Northwind Naturals", "Someone New"].map((v) => inventoryAccountFor(v, CARDS)),
  ["inv_packaging", "prepaid_copack", "inv_freight", "inv_ingredients", "inv_ingredients", "inv_ingredients", "inventory"]);
const J3 = buildJournal({
  txns: [line({ id: "cs", date: "2026-11-10", amount: 5970.34, category: "Inventory Build", bucket: "Inventory Build", vendor: "CanSupply" }),
         line({ id: "gl", date: "2026-11-12", amount: 6730.82, category: "Inventory Build", bucket: "Inventory Build", vendor: "Good Spring Bev Co" })],
  vendorCards: CARDS, cashAccounts: CASH, asOf: "2026-11-16",
  adjustments: [{ id: "a1", date: "2026-11-10", memo: "CanSupply deposit", lines: [{ acct: "deposits", dr: 308 }, { acct: "inv_packaging", cr: 308 }] },
                { id: "bad", date: "2026-11-10", memo: "unbalanced", lines: [{ acct: "deposits", dr: 1 }, { acct: "inv_packaging", cr: 2 }] },
                { id: "gone", date: "2026-11-10", memo: "reversed", reversed_at: "2026-11-11", lines: [{ acct: "deposits", dr: 5 }, { acct: "inv_packaging", cr: 5 }] }] });
const b3 = balances(J3, { to: "2026-11-16" });
eq("cans less the refundable deposit; the deposit on its own line; co-packing prepaid", [b3.inv_packaging / 100, b3.deposits / 100, b3.prepaid_copack / 100], [5662.34, 308, 6730.82]);
eq("an unbalanced or reversed adjustment never posts", J3.filter((e) => e.source === "adjustment").map((e) => e.ref), ["a1"]);
eq("a balance-sheet line opens onto its entries", accountEntries(J3, "inv_packaging", "2026-11-16").map((e) => e.amount).sort((a, c) => a - c), [-308, 5970.34]);
eq("still balanced", trialBalance(J3), 0);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\nledger: all passed");
