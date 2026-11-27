#!/usr/bin/env node
import {
  normEvent, financingInflows, debtSchedule, debtOutflows, accrual,
  balanceSheetFromFinancing, financingCashFlow, reconcile, monthOfYm, monthOfDate, KINDS,
  founderFundedUntil, isSpend, STAGES, stageOf, stagePatch, nextStage, ACTIVE_STAGES, normEvents,
  moneyEvents, investorsOf, roundsOf, roundRollup,
} from "../src/lib/financing.js";

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", JSON.stringify(got), "\n  want:", JSON.stringify(want)); }
  else console.log("ok  ", name);
};
const near = (name, got, want, tol = 0.51) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) { fails++; console.log("FAIL", name, "\n  got: ", got, "\n  want:", want); }
  else console.log("ok  ", name);
};

const CONTRIB = { id: "c", kind: "contribution", status: "closed", closed_date: "2026-09-01", actual_amount: 100000, counterparty: "Founders" };
const DEFER_J = { id: "dj", kind: "founder_deferral", status: "closed", counterparty: "Hendra", terms: { monthly_amount: 10000, from_ym: "2026-01", to_ym: "2026-12", rate_spread_pct: 3 } };
const DEFER_A = { ...DEFER_J, id: "da", counterparty: "Dylan" };
const RAISE = { id: "r", kind: "safe", status: "committed", expected_date: "2026-12-15", expected_amount: 250000, terms: { valuation_cap: 5000000, discount_pct: 20 } };
const MAYBE = { id: "m", kind: "priced_equity", status: "in_discussion", expected_date: "2027-03-01", expected_amount: 1000000, probability_pct: 25 };

eq("months: 2026-09 is model month 9", monthOfYm("2026-09"), 9);
eq("months: a date maps too", monthOfDate("2027-01-15"), 13);
eq("an unknown kind falls back rather than crashing", normEvent({ kind: "wishes" }).kind, "contribution");
eq("probability is clamped", normEvent({ probability_pct: 140 }).probability_pct, 100);

{
  const ev = [CONTRIB, RAISE, MAYBE];
  eq("off means nothing", financingInflows(ev, { mode: "none" }), {});
  eq("committed is the base case — the SAFE only", financingInflows(ev, { mode: "committed" }), { 12: 250000 });
  eq("the pipeline adds in at probability weight", financingInflows(ev, { mode: "all" }), { 12: 250000, 15: 250000 });
  eq("a closed event is a fact, not a forecast", financingInflows([CONTRIB], { mode: "all" }), {});
  eq("a deferral is not cash coming in",
    financingInflows([{ ...DEFER_J, status: "committed", expected_date: "2026-10-01", expected_amount: 120000 }], { mode: "all" }), {});
  eq("the horizon window is respected", financingInflows(ev, { mode: "all", to: 12 }), { 12: 250000 });
}

{
  const LOAN = { id: "l", kind: "loan", status: "closed", closed_date: "2026-10-01", actual_amount: 120000,
    terms: { rate_pct: 12, term_months: 12, first_payment_date: "2026-11-01" } };
  const s = debtSchedule(LOAN);
  eq("twelve payments", s.length, 12);
  eq("first payment is the month after close", s[0].m, 11);
  near("level payment on $120K @ 12% / 12 mo", s[0].payment, 10661.85, 1);
  near("first interest is 1% of principal", s[0].interest, 1200, 0.01);
  near("the balance clears", s[11].balance, 0, 0.01);
  near("principal sums to the loan", s.reduce((a, r) => a + r.principal, 0), 120000, 0.05);
  const io = debtSchedule({ ...LOAN, terms: { ...LOAN.terms, interest_only_months: 3 } });
  eq("interest-only months pay no principal", io.slice(0, 3).every((r) => r.principal === 0), true);
  near("and the balance still clears", io[11].balance, 0, 0.01);
  eq("a zero-rate loan is straight-line", debtSchedule({ ...LOAN, terms: { rate_pct: 0, term_months: 12, first_payment_date: "2026-11-01" } })[0].payment, 10000);
  eq("an uncommitted loan has no schedule", debtSchedule({ ...LOAN, status: "committed" }).length, 0);
  near("outflows by month carry the payment", debtOutflows([LOAN])[11], 10661.85, 1);

  const a = accrual(LOAN, { asOfMonth: 13 });
  near("outstanding principal after three payments", a.principal, 120000 - (s[0].principal + s[1].principal + s[2].principal), 0.05);
}

{
  const a = accrual(DEFER_J, { asOfMonth: 9, primePct: 7.5 });
  eq("nine months earned", a.months, 9);
  eq("principal is nine months of salary", a.principal, 90000);
  eq("the rate is prime plus the spread", a.ratePct, 10.5);
  near("interest on the growing balance, ~$3.2K by Sept", a.interest, 3230, 60);
  eq("each earned month is a P&L expense", a.expenseByMonth[5], 10000);
  eq("nothing before the start", a.expenseByMonth[0], undefined);
  const full = accrual(DEFER_J, { asOfMonth: 24, primePct: 7.5 });
  eq("stops accruing salary at the end month", full.principal, 120000);
  eq("but only twelve months are earned", full.months, 12);
}

eq("a receipt is spend", isSpend({ type: "receipt", status: "booked" }), true);
eq("a paid invoice is spend", isSpend({ type: "invoice", status: "paid", paid_date: "2026-08-01" }), true);
eq("an unpaid invoice is a payable, not spend", isSpend({ type: "invoice", status: "pending" }), false);
eq("an ignored receipt is nothing", isSpend({ type: "receipt", status: "ignored" }), false);

const RECEIPTS = [
  { type: "receipt", paid_from: "hendra_personal",      amount_usd: 266.31, date: "2026-08-10", status: "booked" },
  { type: "receipt", paid_from: "shareholder_loan",  amount_usd: 131.49, date: "2026-07-02", status: "matched" },
  { type: "receipt", paid_from: "business_checking", amount_usd: 999,    date: "2026-07-02", status: "booked" },
  { type: "invoice", paid_from: "wire",              amount_usd: 500,    date: "2026-07-15", status: "paid", paid_date: "2026-07-20" },
  { type: "invoice", paid_from: "wire",              amount_usd: 700,    date: "2026-07-15", status: "pending" },
  { type: "receipt", paid_from: "hendra_personal",      amount_usd: 50,     date: "2026-11-01", status: "booked" },
  { type: "receipt", paid_from: "hendra_personal",      amount_usd: 50,     date: "2026-08-01", status: "ignored" },
];
{
  const bs = balanceSheetFromFinancing([DEFER_J, DEFER_A, RAISE], { asOfMonth: 9, primePct: 7.5, receipts: RECEIPTS });
  eq("no outside capital has landed", bs.founderFundedUntil, null);
  eq("a committed SAFE is not on the books yet", bs.safe_notes, 0);
  eq("two founders' deferred salary, nine months each", bs.deferred_salaries, 180000);
  near("accrued interest on both", bs.accrued_interest, 6460, 120);
  near("EVERY receipt is owed back, whoever's card it went on", bs.due_to_shareholders, 266.31 + 131.49 + 999 + 500, 0.01);
  eq("four receipts counted — not the unpaid invoice, the ignored one, or the one after as-of", bs.founderFundedCount, 4);
  eq("deferred salary is an expense the deficit must carry", bs.deferredSalaryExpense, 180000);
  near("liabilities add up", bs.totalFinancingLiabilities, 180000 + bs.accrued_interest + 1896.8, 0.01);
  eq("nothing is paid-in capital", bs.contributed_capital, 0);
}
{
  const closedSafe = { ...RAISE, status: "closed", closed_date: "2026-08-01", actual_amount: 250000 };
  const bs = balanceSheetFromFinancing([closedSafe], { asOfMonth: 9, receipts: RECEIPTS });
  eq("outside capital date is the SAFE's close", bs.founderFundedUntil, "2026-08-01");
  near("before it: all spend; after it: only what a founder still paid personally",
    bs.due_to_shareholders, 131.49 + 999 + 500 + 266.31, 0.01);
  eq("the SAFE itself is a liability", bs.safe_notes, 250000);
  eq("the earliest outside close wins", founderFundedUntil([closedSafe, { kind: "loan", status: "closed", closed_date: "2026-07-01", actual_amount: 1 }]), "2026-07-01");
  eq("a founder contribution is not outside capital", founderFundedUntil([CONTRIB]), null);
}
{
  const bs = balanceSheetFromFinancing([CONTRIB], { asOfMonth: 9 });
  eq("a closed contribution, if ever recorded, is paid-in capital", bs.contributed_capital, 100000);
  const later = balanceSheetFromFinancing([{ ...RAISE, status: "closed", closed_date: "2026-12-20", actual_amount: 250000 }], { asOfMonth: 12 });
  eq("a closed SAFE is a liability, not equity", [later.safe_notes, later.contributed_capital], [250000, 0]);
  const grant = balanceSheetFromFinancing([{ kind: "grant", status: "closed", closed_date: "2026-10-01", actual_amount: 25000 }], { asOfMonth: 12 });
  eq("a grant is income, not equity and not debt", [grant.grant_income, grant.contributed_capital, grant.totalFinancingLiabilities], [25000, 0, 0]);
}

{
  const LOAN = { id: "l", kind: "loan", status: "closed", closed_date: "2026-10-01", actual_amount: 12000, terms: { rate_pct: 0, term_months: 12, first_payment_date: "2026-11-01" } };
  const cf = financingCashFlow([CONTRIB, LOAN, DEFER_J]);
  eq("the contribution shows as an inflow in September", cf.find((r) => r.m === 9).inflows.contribution, 100000);
  eq("the loan lands in October", cf.find((r) => r.m === 10).inflows.loan, 12000);
  eq("principal repayments are financing outflows", cf.find((r) => r.m === 11).outflows.principal, 1000);
  eq("net for a repayment month is negative", cf.find((r) => r.m === 11).net, -1000);
  eq("a deferral never appears — no cash moved", cf.some((r) => r.inflows.founder_deferral), false);
}

{
  const rec = reconcile({
    prevReading: { model_month: 7, amount: 2821.54 },
    reading: { model_month: 9, amount: 101800 },
    events: [CONTRIB],
    transactions: [{ date: "2026-08-15", amount_usd: 553.34, status: "confirmed" }, { date: "2026-09-02", amount_usd: 99, status: "confirmed" }],
  });
  eq("financing in between the readings", rec.financingIn, 0);
  eq("ledger spend between the readings", rec.ledgerSpend, 553.34);
  near("expected before the contribution lands", rec.expected, 2268.2, 0.01);
  near("the gap is what the ledger hasn't been told", rec.gap, 101800 - 2268.2, 0.01);
  const rec2 = reconcile({ prevReading: { model_month: 7, amount: 2821.54 }, reading: { model_month: 10, amount: 101800 }, events: [CONTRIB], transactions: [] });
  eq("a contribution inside the window is counted", rec2.financingIn, 100000);
  near("and the gap shrinks to the unrecorded spend", rec2.gap, 101800 - 102821.54, 0.01);
  eq("no earlier reading, nothing to reconcile", reconcile({ reading: { model_month: 9, amount: 1 } }), null);
}

eq("every kind names an account", Object.values(KINDS).every((k) => k.account), true);


{
  eq("a row saved before stages takes the stage its status implies", stageOf(RAISE), "docs");
  eq("closed → funded", stageOf(CONTRIB), "funded");
  eq("an unknown stage falls back the same way", stageOf({ stage: "vibes", status: "in_discussion" }), "diligence");
  eq("the stage decides the status, whatever was stored", normEvent({ kind: "safe", stage: "term_sheet", status: "committed" }).status, "in_discussion");
  eq("docs is the committed line", normEvent({ kind: "safe", stage: "docs", status: "idea" }).status, "committed");
  eq("a deferral carries no stage", normEvent(DEFER_J).stage, null);
  eq("a shareholder loan carries no stage either", normEvent({ kind: "shareholder_loan", stage: "funded", status: "closed" }).stage, null);
  const p = stagePatch({ expected_amount: 5000 }, "funded", "2026-09-21");
  eq("funding fills the close fields", [p.status, p.closed_date, p.actual_amount, p.probability_pct], ["closed", "2026-09-21", 5000, 100]);
  eq("a stage move takes the stage's default weight", stagePatch({}, "meeting", "2026-09-21").probability_pct, 15);
  eq("next stage walks the active list", [nextStage("target"), nextStage("docs"), nextStage("funded"), nextStage("passed")], ["contacted", "funded", null, null]);
  eq("every active stage forecasts; every lost stage doesn't", ACTIVE_STAGES.every((s) => !STAGES[s].lost) && STAGES.passed.lost && STAGES.dropped.lost, true);

  const lead = (stage, amount, extra = {}) => ({ kind: "priced_equity", stage, expected_date: "2027-01-10", expected_amount: amount, probability_pct: STAGES[stage].probability, ...extra });
  const ev = [lead("target", 100), lead("meeting", 1000), lead("term_sheet", 10000), lead("docs", 100000), lead("passed", 1e6), lead("dropped", 1e6, { status: "committed" })];
  eq("only docs is base case", financingInflows(ev, { mode: "committed" }), { 13: 100000 });
  eq("the weighted pipeline adds the live stages at their weight, a target at zero, and never a lost lead", financingInflows(ev, { mode: "all" }), { 13: 100000 + 7000 + 150 });
  eq("a lost lead is out even if its stored status said committed", normEvents(ev)[5].status, "lost");
}

{
  const ROUND = { id: "rd", kind: "safe", label: "Seed", status: "idea", stage: "target", expected_date: "2026-11-30", expected_amount: 1000000, terms: { valuation_cap: 5500000, discount_pct: 15 } };
  const INV = (id, stage, amount, extra = {}) => ({ id, parent_id: "rd", kind: "contribution", counterparty: id, stage, expected_amount: amount, probability_pct: STAGES[stage].probability, terms: {}, ...extra });
  const rows = [ROUND, INV("a", "docs", 250000), INV("b", "term_sheet", 100000), INV("c", "meeting", 50000, { expected_date: "2027-01-05" }),
    INV("d", "funded", 200000, { closed_date: "2026-10-15", actual_amount: 200000, terms: { valuation_cap: 6000000 } }), INV("e", "passed", 500000)];
  const ev = normEvents(rows);
  const round = ev.find((e) => e.id === "rd");
  eq("the round is a container", [round.isRound, round.stage], [true, null]);
  eq("an investor inherits the round's instrument", ev.find((e) => e.id === "a").kind, "safe");
  eq("and its terms, with its own on top", ev.find((e) => e.id === "d").terms, { valuation_cap: 6000000, discount_pct: 15 });
  eq("and the round's expected date unless it has one", [ev.find((e) => e.id === "a").expected_date, ev.find((e) => e.id === "c").expected_date], ["2026-11-30", "2027-01-05"]);
  eq("the money rows are the investors, never the round", moneyEvents(rows).map((e) => e.id), ["a", "b", "c", "d", "e"]);
  eq("investorsOf / roundsOf split the list", [investorsOf(ev, "rd").length, roundsOf(ev).map((e) => e.id)], [5, ["rd"]]);
  eq("an orphan investor is treated as a round of its own", normEvents([{ id: "x", parent_id: "gone", kind: "loan", status: "idea" }])[0].parent_id, null);
  eq("base case is the investor at docs, in the round's month", financingInflows(rows, { mode: "committed" }), { 11: 250000 });
  eq("the pipeline weights each investor; funded and passed are out", financingInflows(rows, { mode: "all" }), { 11: 250000 + 70000, 13: 7500 });
  const bs = balanceSheetFromFinancing(rows, { asOfMonth: 12 });
  eq("the funded investor's SAFE is on the books, the rest is not", bs.safe_notes, 200000);
  eq("outside capital dates from the first funded investor", bs.founderFundedUntil, "2026-10-15");
  eq("cash flow shows the investor's wire in its month", financingCashFlow(rows).find((r) => r.m === 10).inflows.safe, 200000);
  const ru = roundRollup(round, investorsOf(ev, "rd"));
  eq("the round rolls up", [ru.count, ru.live, ru.funded, ru.lost, ru.target, ru.fundedAmount, ru.committedAmount], [5, 3, 1, 1, 1000000, 200000, 250000]);
  near("weighted pipeline across the live investors", ru.weighted, 250000 + 70000 + 7500, 0.01);
  eq("a round with no investors still carries its own stage and money", moneyEvents([ROUND]).map((e) => [e.isRound, e.stage]), [[false, "target"]]);
}

{
  const loan = { id: "fl", kind: "shareholder_cash_loan", status: "committed", expected_date: "2026-09-30", expected_amount: 100000, probability_pct: 100, terms: { rate_spread_pct: 3 } };
  eq("a committed founder cash loan forecasts into runway", financingInflows([loan], { mode: "committed" })[9], 100000);
  eq("but the expense-type shareholder loan never does",
    financingInflows([{ ...loan, kind: "shareholder_loan" }], { mode: "committed" })[9], undefined);
  const closed = { ...loan, status: "closed", closed_date: "2026-09-30", actual_amount: 100000 };
  const bs = balanceSheetFromFinancing([closed], { asOfMonth: 12, primePct: 7.5 });
  eq("closed: due to shareholders carries the principal", bs.due_to_shareholders, 100000);
  near("closed: interest accrues at prime + spread", bs.accrued_interest, 100000 * (Math.pow(1 + 0.105 / 12, 3) - 1), 1);
  eq("founder money does not end the founder-funded regime", bs.founderFundedUntil, null);
  eq("the wire shows in the financing cash flow", financingCashFlow([closed]).find((r) => r.m === 9).inflows.shareholder_cash_loan, 100000);
}

console.log(fails ? "\n" + fails + " FAILURES" : "\nall passed");
process.exit(fails ? 1 : 0);
