#!/usr/bin/env node
import { cashActualsFrom, fkeyFor, isCashAccount, cashAccountIds, bankFlowsFrom, bankRec, creditKind, splitStatement, looksLikeDeposit, creditsToAdd } from "../src/lib/cashActuals.js";
import { bucketFromCategory } from "../src/lib/categories.js";
import { fixReadYear } from "../src/lib/readYear.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const MAP = { "GTM - Events": "events", "G&A - Software": "gaTotal" };

eq("R&D sub-categories are R&D", [bucketFromCategory("R&D - New Product Trials"), bucketFromCategory("R&D - Compliance Testing"), bucketFromCategory("R&D")], ["R&D", "R&D", "R&D"]);
eq("invoice 26136's line (bucket = its category) lands on G&A/R&D, not nowhere", fkeyFor({ bucket: "R&D - New Product Trials", category: "R&D - New Product Trials" }, MAP), "gaTotal");
eq("granular bucket uses the map", fkeyFor({ bucket: "GTM - Events" }, MAP), "events");
eq("coarse bucket", fkeyFor({ bucket: "COGS" }, MAP), "totalCOGS");
eq("anything unknown still counts as spend", fkeyFor({ bucket: "Mystery", category: null }, MAP), "gaTotal");

const rows = [
  { month: 10, date: "2026-10-10", bucket: "R&D - New Product Trials", amount: 2272.67, vendor: "Native Development", source: "invoice" },
  { month: 10, date: "2026-10-03", bucket: "G&A", amount: 100, source: "csv" },
  { month: 10, date: "2026-10-09", bucket: "Revenue", amount: 40, source: "csv" },
  { month: 10, date: "2026-10-05", bucket: "GTM", amount: 30, source_account_id: "hendra-card" },
  { month: 9, date: "2026-09-20", bucket: "G&A", amount: 7 },
  { month: 10, date: "2026-10-04", bucket: "Ignore", amount: 999 },
];
const r = cashActualsFrom(rows, { bucketMap: MAP, cashAccounts: new Set(["default-1"]), reading: { as_of: "2026-10-09", month: 10 } });
eq("October spend by line", r.byMonth[10], { gaTotal: 2372.67, grossRevenue: 40, totalGTM: 30 });
eq("Ignore lines are left out", JSON.stringify(r.byMonth).includes("999"), false);
eq("founder-paid tracked (cash-neutral)", r.founderPaid, { 10: 30 });
eq("before the Oct 9 reading: $100 out, $40 in — handed back; the Oct 10 payment is not", r.preReading, { 10: 60 });
eq("no reading, nothing handed back", cashActualsFrom(rows, { bucketMap: MAP }).preReading, {});

const CASH = cashAccountIds([{ id: "default-1", in_cash_now: true }, { id: "default-2", in_cash_now: false }, { id: "default-3" }]);
eq("cash accounts from the registry", [...CASH], ["default-1"]);
eq("1111, the bank's own static methods and no account lower cash",
  ["default-1", "business_checking", "wire", "business_visa", null, ""].map((a) => isCashAccount(a, CASH)), [true, true, true, true, true, true]);
eq("every other card or account is a shareholder's money",
  ["default-2", "default-3", "default-4", "cibc-chequing", "hendra_personal", "dylan_personal", "shareholder_loan", "credit union_visa", "other"].map((a) => isCashAccount(a, CASH)), Array(9).fill(false));
const mixed = cashActualsFrom([
  { month: 10, date: "2026-10-12", bucket: "G&A", amount: 50, source: "receipt", source_account_id: "default-1" },
  { month: 10, date: "2026-10-12", bucket: "G&A", amount: 80, source: "receipt", source_account_id: "default-3" },
  { month: 10, date: "2026-10-12", bucket: "G&A", amount: 20, source: "receipt", source_account_id: "default-2" },
], { cashAccounts: CASH, reading: { as_of: "2026-10-09", month: 10 } });
eq("a receipt on Hendra's card is still an expense…", mixed.byMonth[10].gaTotal, 150);
eq("…but only the 1111 one comes off cash (the rest is handed back as shareholder-paid)", mixed.byMonth[10].gaTotal - mixed.founderPaid[10], 50);
eq("a shareholder-paid line is never 'in the reading'", cashActualsFrom([{ month: 10, date: "2026-10-01", bucket: "G&A", amount: 9, source: "csv", source_account_id: "default-3" }], { cashAccounts: CASH, reading: { as_of: "2026-10-09", month: 10 } }).preReading, {});

const oct = [
  { month: 10, date: "2026-10-10", bucket: "R&D", amount: 2272.67, source: "invoice", source_account_id: "default-1", cleared_by_reading: "2026-10-09" },
  { month: 10, date: "2026-10-09", bucket: "G&A", amount: 218.4, source: "receipt", source_account_id: "default-1", cleared_by_reading: "2026-10-09" },
  { month: 10, date: "2026-10-09", bucket: "R&D", amount: 106.95, source: "receipt", source_account_id: "default-1" },
];
const o = cashActualsFrom(oct, { cashAccounts: CASH, reading: { as_of: "2026-10-09", month: 10 } });
const out = Object.values(o.byMonth[10]).reduce((a, b) => a + b, 0);
eq("Oct 10: cash now = 49,711.08 − out + handed back = 49,604.13", Math.round((49711.08 - out + o.preReading[10]) * 100) / 100, 49604.13);
eq("an app-booked payment dated before the reading but not ticked still comes off", cashActualsFrom([{ month: 10, date: "2026-10-01", bucket: "G&A", amount: 5, source: "receipt" }], { reading: { as_of: "2026-10-09", month: 10 } }).preReading, {});

const T = new Date("2026-10-10T10:00:00");
eq("a scan read as two years ago gets this year (BulkNutrients 2024-10-09)", fixReadYear({ date: "2024-10-09" }, T).date, "2026-10-09");
eq("…and says so", !!fixReadYear({ date: "2024-10-09" }, T).date_note, true);
eq("a recent date is left alone", fixReadYear({ date: "2026-03-01" }, T).date, "2026-03-01");
eq("a misread late-December date goes to last year, never the future", fixReadYear({ date: "2024-12-25" }, T).date, "2025-12-25");

eq("Inventory Build is inventory, not G&A", fkeyFor({ bucket: "Inventory Build", category: "Inventory Build" }, MAP), "inventoryPO");
const BANK = new Set(["us-bank", "default-1", "dylan-2222"]);
const RD = { as_of: "2026-10-09", month: 10 };
const stmt = [
  { month: 10, date: "2026-10-07", source: "csv", status: "confirmed", bucket: "G&A", amount: 36, source_account_id: "us-bank" },
  { month: 10, date: "2026-10-15", source: "csv", status: "confirmed", bucket: "Inventory Build", amount: 8080, source_account_id: "us-bank" },
  { month: 10, date: "2026-10-19", source: "csv", status: "confirmed", bucket: "Ignore", amount: 9103.5, source_account_id: "us-bank" },
  { month: 10, date: "2026-10-28", source: "csv", status: "confirmed", bucket: "Inventory Build", amount: 9103.5, source_account_id: "us-bank" },
  { month: 11, date: "2026-11-06", source: "csv", status: "imported", bucket: null, amount: 905, source_account_id: "default-1" },
  { month: 11, date: "2026-11-05", source: "invoice", status: "confirmed", bucket: "Inventory Build", amount: 1398.43, source_account_id: "default-1" },
  { month: 11, date: "2026-11-01", source: "receipt", status: "confirmed", bucket: "G&A", amount: 38.42, source_account_id: "default-3" },
  { month: 11, date: "2026-11-01", source: "meta", status: "confirmed", bucket: "GTM", amount: 500 },
];
const credits = [{ date: "2026-10-21", amount: 9103.5, source_account_id: "us-bank", kind: "returned_payment" }];
const bf = bankFlowsFrom(stmt, credits, { cashAccounts: BANK, reading: RD });
eq("every statement debit counts, Ignore and uncategorised too; a shareholder's card and ad syncs don't", [bf.out[10], bf.out[11]], [26323, 2303.43]);
eq("credits are money in", bf.in[10], 9103.5);
eq("what cleared on or before the reading is handed back", bf.preReading[10], 36);
eq("an ACH that came back nets to zero against its credit", Math.round((bf.net[10] + bf.preReading[10]) * 100) / 100, -17183.5);
eq("a PO schedule never moves the bank roll (no PO input at all)", Object.keys(bf.net).sort(), ["10", "11"]);

const rec = bankRec({ from: { as_of: "2026-10-09", amount: 49711.08 }, to: { as_of: "2026-11-14", amount: 1284.63 }, lines: stmt, credits, cashAccounts: BANK });
eq("rec: statement = opening + credits − debits", rec.statement, Math.round((49711.08 + 9103.5 - 8080 - 9103.5 - 9103.5 - 905) * 100) / 100);
eq("rec: a payment booked in the app but not on the statement is outstanding", [rec.outstanding, rec.outstandingLines.length], [1398.43, 1]);
eq("rec: difference = closing − statement, to the penny", rec.difference, Math.round((1284.63 - rec.statement) * 100) / 100);
const tied = bankRec({ from: { as_of: "2026-10-09", amount: 100 }, to: { as_of: "2026-10-31", amount: 70.25 }, lines: [{ date: "2026-10-12", source: "csv", status: "confirmed", amount: 29.75, source_account_id: "us-bank" }], cashAccounts: BANK });
eq("rec: reconciled reads 0", tied.difference, 0);
eq("rec: a payment ticked into the closing reading is a statement debit", bankRec({ from: { as_of: "2026-10-09", amount: 100 }, to: { as_of: "2026-10-31", amount: 90 }, lines: [{ date: "2026-10-12", source: "receipt", status: "confirmed", amount: 10, cleared_by_reading: "2026-10-31", source_account_id: "us-bank" }], cashAccounts: BANK }).difference, 0);

eq("credit kinds", ["RETURN ACH DIGITAL Victoria Dale", "MERCHANT REFUND ECHO", "DEBIT PURCHASE RET - VISA STRATOSPHERE HOT", "SHOPIFY PAYOUT", "MOBILE DEPOSIT", "ONLINE TRANSFER FROM CHK 1234", "INTEREST"].map(creditKind),
  ["returned_payment", "refund", "refund", "revenue", "financing", "transfer", "other"]);
const sp = splitStatement([
  { date: "2026-10-09", amount: 49980, txType: "CREDIT", credit: true, description: "DEPOSIT" },
  { date: "2026-10-15", amount: 8080, txType: "DEBIT", credit: false },
  { date: "2026-10-20", amount: 50, txType: "PAYMENT", credit: false },
  { date: "", amount: 3, txType: "DEBIT" },
]);
eq("the importer keeps credits apart from spend", [sp.rows.length, sp.credits.length, sp.credits[0].amount], [1, 1, 49980]);

const wires = splitStatement([
  { date: "2026-11-19", amount: 49980, txType: "", credit: false, description: "WIRE TRANSFER DEPOSIT USDWIRE B V WELLS" },
  { date: "2026-11-19", amount: 7020.35, txType: "PAYMENT", credit: false, description: "WIRE TRANSFER DEPOSIT WIRE INT'L SEQ 260522B0003W" },
  { date: "2026-11-19", amount: 25, txType: "DEBIT", credit: false, description: "WIRE TRANSFER FEE" },
  { date: "2026-11-19", amount: 40, txType: "DEBIT", credit: false, description: "DEBIT PURCHASE -VISA DEPOSIT DEPOT" },
  { date: "2026-11-19", amount: 500, txType: "PAYMENT", credit: false, description: "CARD PAYMENT THANK YOU" },
]);
eq("a wire is money in even with no type column, and even typed PAYMENT", wires.credits.map((c) => c.amount), [49980, 7020.35]);
eq("wire fees and purchases stay spend; a card payment stays out", wires.rows.map((r) => r.amount), [25, 40]);
eq("looksLikeDeposit", ["WIRE TRANSFER DEPOSIT WT01", "MOBILE CHECK DEPOSIT", "INCOMING WIRE", "WIRE TRANSFER WITHDRAWAL", "DEBIT PURCHASE -VISA DEPOSIT DEPOT", "INTERNATIONAL PROCESSING FEE"].map(looksLikeDeposit),
  [true, true, true, false, false, false]);

const hand = { id: "h1", date: "2026-11-19", description: "WIRE TRANSFER DEPOSIT USDWIRE B V WELLS", amount: 49980, source_account_id: "us-bank", import_batch_id: null };
const posted = { date: "2026-11-20", description: "WIRE TRANSFER DEPOSIT WT01 REF0199 WELLS FARGO NY INT", amount: 49980, source_account_id: "us-bank" };
eq("posted wire confirms the hand-entered one", creditsToAdd([posted], [hand]), { add: [], confirm: [{ id: "h1", date: "2026-11-20", description: posted.description }] });
eq("an imported credit is matched only exactly", creditsToAdd([posted], [{ ...hand, import_batch_id: "b1" }]).add.length, 1);
eq("the same line again adds nothing", creditsToAdd([posted], [{ ...posted, id: "x", import_batch_id: "b1" }]), { add: [], confirm: [] });
eq("too far apart is a new credit", creditsToAdd([{ ...posted, date: "2026-12-01" }], [hand]).add.length, 1);
eq("another account is a new credit", creditsToAdd([{ ...posted, source_account_id: "default-1" }], [hand]).add.length, 1);
eq("two equal wires the same week: one confirms, one adds", creditsToAdd([posted, { ...posted, date: "2026-11-21" }], [hand]).add.length, 1);

if (fails) { console.log(`\n${fails} failing`); process.exit(1); }
console.log("\ncash-actuals: all passed");
