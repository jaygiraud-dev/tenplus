
import { roundTiers, tierOf, tieredTerms } from "./safeTiers.js";
import { isCashAccount } from "./cashActuals.js";
export const MODEL_EPOCH_YEAR = 2026;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

export const monthOfDate = (iso) => {
  if (!iso) return null;
  const d = new Date(String(iso).slice(0, 10) + "T00:00:00");
  if (isNaN(d)) return null;
  return (d.getFullYear() - MODEL_EPOCH_YEAR) * 12 + d.getMonth() + 1;
};
export const monthOfYm = (ym) => {
  const m = /^(\d{4})-(\d{2})$/.exec(ym || "");
  return m ? (Number(m[1]) - MODEL_EPOCH_YEAR) * 12 + Number(m[2]) : null;
};
export const monthLabel = (m) => {
  const i = Math.max(1, Math.round(m)) - 1;
  return MONTHS[i % 12] + " " + (MODEL_EPOCH_YEAR + Math.floor(i / 12));
};
export const firstOfMonth = (m) => {
  const i = Math.max(1, Math.round(m)) - 1;
  return `${MODEL_EPOCH_YEAR + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`;
};

export const STATUSES = {
  idea:          { label: "Idea",          order: 0, forecast: true,  pipeline: true },
  in_discussion: { label: "In discussion", order: 1, forecast: true,  pipeline: true },
  committed:     { label: "Committed",     order: 2, forecast: true,  pipeline: false },
  closed:        { label: "Closed",        order: 3, forecast: false, pipeline: false },
  lost:          { label: "Lost",          order: 4, forecast: false, pipeline: false },
};

export const STAGES = {
  target:     { label: "Target",      status: "idea",          probability: 0,   help: "On the list. No contact yet — never counts in the pipeline." },
  contacted:  { label: "Contacted",   status: "idea",          probability: 5,   help: "Intro or cold outreach sent, waiting to hear back." },
  meeting:    { label: "Meeting",     status: "idea",          probability: 15,  help: "First call or pitch booked or done." },
  diligence:  { label: "Diligence",   status: "in_discussion", probability: 35,  help: "Deck and data room out, follow-up questions, references." },
  term_sheet: { label: "Term sheet",  status: "in_discussion", probability: 70,  help: "Verbal yes or term sheet in hand, amount agreed. Not binding, so not yet base case." },
  docs:       { label: "Docs & wire", status: "committed",     probability: 100, help: "Subscription agreement signed, wire pending. Counts in full in the base-case runway." },
  funded:     { label: "Funded",      status: "closed",        probability: 100, help: "Money in the bank. This is the journal entry." },
  passed:     { label: "Passed",      status: "lost",          probability: 0,   lost: true, help: "They said no. Keep the reason." },
  dropped:    { label: "Dropped",     status: "lost",          probability: 0,   lost: true, help: "We walked away, or they went quiet." },
};
export const STAGE_ORDER = Object.keys(STAGES);
export const ACTIVE_STAGES = STAGE_ORDER.filter((s) => !STAGES[s].lost);
const STATUS_TO_STAGE = { idea: "target", in_discussion: "diligence", committed: "docs", closed: "funded", lost: "dropped" };
export const stageOf = (e) => (e && STAGES[e.stage] ? e.stage : STATUS_TO_STAGE[STATUSES[e?.status] ? e.status : "idea"]);
export const nextStage = (stage) => {
  const i = ACTIVE_STAGES.indexOf(stage);
  return i < 0 || i === ACTIVE_STAGES.length - 1 ? null : ACTIVE_STAGES[i + 1];
};
export function stagePatch(e, stage, today) {
  const st = STAGES[stage]; if (!st) return {};
  const patch = { stage, status: st.status, probability_pct: st.probability, stage_changed_at: today || null };
  if (stage === "funded") { patch.closed_date = e?.closed_date || today || null; patch.actual_amount = e?.actual_amount ?? e?.expected_amount ?? null; }
  return patch;
}

export const KINDS = {
  contribution: {
    label: "Founder / owner contribution", side: "equity", account: "contributed_capital", cash: true,
    terms: [], help: "Paid-in equity. No repayment obligation.",
  },
  priced_equity: {
    label: "Priced equity round", side: "equity", account: "contributed_capital", cash: true,
    terms: ["pre_money", "price_per_share", "shares"], help: "Common or preferred stock at an agreed valuation. Paid-in capital + APIC.",
  },
  safe: {
    label: "SAFE", side: "liability", account: "safe_notes", cash: true,
    terms: ["valuation_cap", "discount_pct", "post_money", "mfn"],
    help: "Carried as a liability until it converts (the conservative GAAP read under ASC 480). Converts at the cap or the discount, whichever gives the investor more.",
  },
  convertible_note: {
    label: "Convertible note", side: "liability", account: "convertible_notes", cash: true, accrues: true,
    terms: ["rate_pct", "maturity_months", "valuation_cap", "discount_pct"],
    help: "Debt until conversion. Interest accrues to the balance; principal + accrued interest convert.",
  },
  loan: {
    label: "Loan / promissory note", side: "liability", account: "notes_payable", cash: true, accrues: true, amortises: true,
    terms: ["rate_pct", "term_months", "first_payment_date", "interest_only_months"],
    help: "Repayable. Principal repayments are financing outflows; interest is an operating expense.",
  },
  shareholder_loan: {
    label: "Shareholder loan (founder paid an expense)", side: "liability", account: "due_to_shareholders", cash: false,
    terms: ["rate_spread_pct"],
    help: "A founder covered a company expense personally. The company owes it back. No cash came in — the expense was paid, so this is a liability, not funding.",
  },
  shareholder_cash_loan: {
    label: "Shareholder loan (cash lent to the company)", side: "liability", account: "due_to_shareholders", cash: true, accrues: true,
    terms: ["rate_spread_pct", "rate_pct"],
    help: "A founder wires money into the company account as a loan. Cash IN (it forecasts into runway like any raise) and a liability due to shareholders; interest accrues at prime + spread (or a fixed rate). Founder money, so it does not end the founder-funded regime.",
  },
  founder_deferral: {
    label: "Deferred founder salary", side: "liability", account: "deferred_salaries", cash: false, accrues: true, recurring: true,
    terms: ["monthly_amount", "from_ym", "to_ym", "rate_spread_pct"],
    help: "Salary earned but not paid. Each month adds to what the company owes and hits the P&L as an expense — no cash moves until it's paid out. Interest accrues at prime + spread.",
  },
  grant: {
    label: "Grant", side: "income", account: "grant_income", cash: true,
    terms: ["conditions"], help: "Other income on the P&L once the conditions are met. Not equity, not debt.",
  },
};

export const TERM_FIELDS = {
  pre_money:            { label: "Pre-money valuation $", type: "number" },
  price_per_share:      { label: "Price / share $", type: "number" },
  shares:               { label: "Shares issued", type: "number" },
  valuation_cap:        { label: "Valuation cap $", type: "number" },
  discount_pct:         { label: "Discount %", type: "number" },
  post_money:           { label: "Post-money SAFE", type: "boolean" },
  mfn:                  { label: "Most-favoured-nation", type: "boolean" },
  rate_pct:             { label: "Interest rate % / yr", type: "number" },
  maturity_months:      { label: "Maturity (months)", type: "number" },
  term_months:          { label: "Term (months)", type: "number" },
  first_payment_date:   { label: "First payment", type: "date" },
  interest_only_months: { label: "Interest-only months", type: "number" },
  monthly_amount:       { label: "Monthly amount $", type: "number" },
  from_ym:              { label: "From (YYYY-MM)", type: "month" },
  to_ym:                { label: "To (YYYY-MM)", type: "month" },
  rate_spread_pct:      { label: "Spread over prime %", type: "number" },
  conditions:           { label: "Conditions", type: "text" },
};

export const ACCOUNTS = {
  safe_notes:          { label: "SAFE notes (convert to equity)", side: "liability" },
  convertible_notes:   { label: "Convertible notes", side: "liability" },
  notes_payable:       { label: "Notes payable (loans)", side: "liability" },
  due_to_shareholders: { label: "Due to shareholders", side: "liability" },
  deferred_salaries:   { label: "Deferred founder salaries", side: "liability" },
  accrued_interest:    { label: "Accrued interest", side: "liability" },
  contributed_capital: { label: "Contributed capital (paid-in)", side: "equity" },
  grant_income:        { label: "Grant income", side: "income" },
};

export function normEvent(e, parent) {
  if (!e || typeof e !== "object") return null;
  if (parent) {
    const tier = tierOf(e, roundTiers(parent));
    e = { ...e, kind: parent.kind, terms: tieredTerms(parent.terms, tier, e.terms),
      expected_date: e.expected_date || tier?.close_by || parent.expected_date, round_label: parent.label || KINDS[parent.kind]?.label || "",
      tier_name: tier ? tier.name : null };
  }
  const kind = KINDS[e.kind] ? e.kind : "contribution";
  const staged = !KINDS[kind].recurring && KINDS[kind].cash;
  const stage = staged ? stageOf(e) : null;
  const status = stage ? STAGES[stage].status : (STATUSES[e.status] ? e.status : "idea");
  const terms = e.terms && typeof e.terms === "object" && !Array.isArray(e.terms) ? e.terms : {};
  return {
    ...e, kind, stage, status, terms,
    expected_amount: e.expected_amount == null ? null : num(e.expected_amount),
    actual_amount: e.actual_amount == null ? null : num(e.actual_amount),
    probability_pct: Math.max(0, Math.min(100, num(e.probability_pct, 100))),
  };
}
export function normEvents(rows) {
  const list = (rows || []).filter((r) => r && typeof r === "object");
  const byId = Object.fromEntries(list.map((r) => [r.id, r]));
  const childCount = {};
  for (const r of list) if (r.parent_id && byId[r.parent_id]) childCount[r.parent_id] = (childCount[r.parent_id] || 0) + 1;
  const out = [];
  for (const r of list) {
    const parent = r.parent_id ? byId[r.parent_id] : null;
    const n = normEvent(r, parent);
    if (!n) continue;
    if (parent) n.parent_id = parent.id; else if (n.parent_id) n.parent_id = null;
    n.isRound = !!childCount[r.id];
    if (n.isRound) n.stage = null;
    out.push(n);
  }
  return out;
}
export const investorsOf = (events, roundId) => events.filter((e) => e.parent_id === roundId);
export const roundsOf = (events) => events.filter((e) => !e.parent_id);
export const moneyEvents = (events) => normEvents(events).filter((e) => !e.isRound);

export function roundRollup(round, investors) {
  const live = investors.filter((i) => STATUSES[i.status].forecast);
  const funded = investors.filter((i) => i.status === "closed");
  const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
  return {
    count: investors.length, live: live.length, funded: funded.length,
    lost: investors.filter((i) => i.status === "lost").length,
    target: num(round?.expected_amount),
    fundedAmount: sum(funded, eventAmount),
    committedAmount: sum(live.filter((i) => i.status === "committed"), eventAmount),
    weighted: sum(live, (i) => eventAmount(i) * (i.status === "committed" ? 1 : i.probability_pct / 100)),
    byStage: Object.fromEntries(STAGE_ORDER.map((st) => [st, investors.filter((i) => i.stage === st).length])),
  };
}

export const eventAmount = (e) => (e.status === "closed" ? num(e.actual_amount ?? e.expected_amount) : num(e.expected_amount));
export const eventMonth = (e) => monthOfDate(e.status === "closed" ? (e.closed_date || e.expected_date) : e.expected_date);

export function financingInflows(events, { mode = "committed", from = 1, to = 60 } = {}) {
  const out = {};
  if (mode === "none") return out;
  for (const e of moneyEvents(events)) {
    if (!STATUSES[e.status].forecast || !KINDS[e.kind].cash) continue;
    if (e.status !== "committed" && mode !== "all") continue;
    const m = eventMonth(e);
    if (m == null || m < from || m > to) continue;
    const w = e.status === "committed" ? 1 : e.probability_pct / 100;
    out[m] = (out[m] || 0) + num(e.expected_amount) * w;
  }
  return out;
}

export function debtSchedule(e) {
  const ev = normEvent(e);
  if (!ev || ev.isRound || !KINDS[ev.kind].amortises || ev.status !== "closed") return [];
  const P = eventAmount(ev);
  const rate = num(ev.terms.rate_pct) / 100 / 12;
  const term = Math.max(1, Math.round(num(ev.terms.term_months, 12)));
  const io = Math.max(0, Math.round(num(ev.terms.interest_only_months)));
  const start = monthOfDate(ev.terms.first_payment_date) ?? ((eventMonth(ev) ?? 1) + 1);
  const rows = [];
  let bal = P;
  const amortMonths = Math.max(1, term - io);
  const pmt = rate > 0 ? (bal * rate) / (1 - Math.pow(1 + rate, -amortMonths)) : bal / amortMonths;
  for (let i = 0; i < term && bal > 0.005; i++) {
    const interest = bal * rate;
    let principal = i < io ? 0 : Math.min(bal, pmt - interest);
    if (i === term - 1) principal = bal;
    bal -= principal;
    rows.push({ m: start + i, interest: r2(interest), principal: r2(principal), payment: r2(interest + principal), balance: r2(bal) });
  }
  return rows;
}
const r2 = (v) => Math.round(v * 100) / 100;

export function debtOutflows(events, { from = 1, to = 60 } = {}) {
  const out = {};
  for (const e of moneyEvents(events)) {
    for (const r of debtSchedule(e)) {
      if (r.m < from || r.m > to) continue;
      out[r.m] = (out[r.m] || 0) + r.payment;
    }
  }
  return out;
}

export function accrual(e, { asOfMonth, primePct = 0 } = {}) {
  const ev = normEvent(e);
  if (!ev || ev.isRound) return { principal: 0, interest: 0, balance: 0, months: 0, expenseByMonth: {} };
  const k = KINDS[ev.kind];
  const ratePct = ev.terms.rate_pct != null ? num(ev.terms.rate_pct)
    : ev.terms.rate_spread_pct != null ? primePct + num(ev.terms.rate_spread_pct) : 0;
  const mr = ratePct / 100 / 12;

  if (k.recurring) {
    const fromM = monthOfYm(ev.terms.from_ym) ?? eventMonth(ev) ?? 1;
    const toM = Math.min(monthOfYm(ev.terms.to_ym) ?? asOfMonth, asOfMonth);
    const monthly = num(ev.terms.monthly_amount);
    let principal = 0, interest = 0;
    const expenseByMonth = {};
    for (let m = fromM; m <= toM; m++) {
      interest += (principal + interest) * mr;
      principal += monthly;
      expenseByMonth[m] = monthly;
    }
    return { principal: r2(principal), interest: r2(interest), balance: r2(principal + interest), months: Math.max(0, toM - fromM + 1), expenseByMonth, ratePct };
  }

  if (ev.status !== "closed") return { principal: 0, interest: 0, balance: 0, months: 0, expenseByMonth: {}, ratePct };
  const P = eventAmount(ev);
  const startM = eventMonth(ev) ?? asOfMonth;
  if (k.amortises) {
    const sched = debtSchedule(ev).filter((r) => r.m <= asOfMonth);
    const paidPrincipal = sched.reduce((s, r) => s + r.principal, 0);
    const paidInterest = sched.reduce((s, r) => s + r.interest, 0);
    return { principal: r2(P - paidPrincipal), interest: 0, balance: r2(P - paidPrincipal), months: Math.max(0, asOfMonth - startM), expenseByMonth: Object.fromEntries(sched.map((r) => [r.m, r.interest])), ratePct, paidPrincipal: r2(paidPrincipal), paidInterest: r2(paidInterest) };
  }
  if (k.accrues) {
    const months = Math.max(0, asOfMonth - startM);
    const balance = P * Math.pow(1 + mr, months);
    return { principal: P, interest: r2(balance - P), balance: r2(balance), months, expenseByMonth: {}, ratePct };
  }
  return { principal: P, interest: 0, balance: P, months: Math.max(0, asOfMonth - startM), expenseByMonth: {}, ratePct };
}

export const OUTSIDE_CAPITAL = new Set(["priced_equity", "safe", "convertible_note", "loan", "grant"]);
export const FOUNDER_PAID = new Set(["shareholder_loan", "hendra_personal", "dylan_personal", "founder_personal"]);
function shareholderPaid(paidFrom, cashAccounts) {
  if (!cashAccounts) return FOUNDER_PAID.has(paidFrom);
  return !isCashAccount(paidFrom, cashAccounts);
}

export function founderFundedUntil(events) {
  let first = null;
  for (const e of moneyEvents(events)) {
    if (e.status !== "closed" || !OUTSIDE_CAPITAL.has(e.kind)) continue;
    const d = e.closed_date || e.expected_date;
    if (d && (first == null || d < first)) first = d;
  }
  return first;
}

export const isSpend = (r) => r && r.status !== "ignored" &&
  (r.type === "receipt" || r.type === "other" || r.type == null || ((r.type === "invoice" || r.type === "quote") && !!r.paid_date));

export function balanceSheetFromFinancing(events, { receipts = [], asOfMonth, primePct = 0, cashAccounts = null } = {}) {
  const acc = Object.fromEntries(Object.keys(ACCOUNTS).map((k) => [k, 0]));
  let deferredExpense = 0, interestExpense = 0;
  const cutoff = firstOfMonth(asOfMonth + 1);

  for (const e of moneyEvents(events)) {
    const k = KINDS[e.kind];
    const a = accrual(e, { asOfMonth, primePct });
    if (k.recurring) {
      acc.deferred_salaries += a.principal;
      acc.accrued_interest += a.interest;
      deferredExpense += a.principal; interestExpense += a.interest;
      continue;
    }
    if (e.status !== "closed") continue;
    const m = eventMonth(e);
    if (m != null && m > asOfMonth) continue;
    if (k.side === "equity") acc.contributed_capital += eventAmount(e);
    else if (k.side === "income") acc.grant_income += eventAmount(e);
    else if (k.account === "notes_payable") { acc.notes_payable += a.principal; interestExpense += a.paidInterest || 0; }
    else if (k.account === "convertible_notes") { acc.convertible_notes += a.principal; acc.accrued_interest += a.interest; interestExpense += a.interest; }
    else if (k.account === "safe_notes") acc.safe_notes += eventAmount(e);
    else if (k.account === "due_to_shareholders") {
      acc.due_to_shareholders += eventAmount(e);
      if (k.accrues) { acc.accrued_interest += a.interest; interestExpense += a.interest; }
    }
  }

  const outsideFrom = founderFundedUntil(events);
  let founderPaid = 0, founderFundedCount = 0;
  for (const r of receipts) {
    if (!isSpend(r)) continue;
    if (r.date && r.date >= cutoff) continue;
    const beforeOutside = outsideFrom == null || !r.date || r.date < outsideFrom;
    if (!beforeOutside && !shareholderPaid(r.paid_from, cashAccounts)) continue;
    founderPaid += num(r.amount_usd ?? r.amount);
    founderFundedCount += 1;
  }
  acc.due_to_shareholders += founderPaid;

  const liabilities = acc.safe_notes + acc.convertible_notes + acc.notes_payable + acc.due_to_shareholders + acc.deferred_salaries + acc.accrued_interest;
  return {
    ...Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, r2(v)])),
    founderPaid: r2(founderPaid),
    founderFundedCount,
    founderFundedUntil: outsideFrom,
    totalFinancingLiabilities: r2(liabilities),
    deferredSalaryExpense: r2(deferredExpense),
    interestExpense: r2(interestExpense),
  };
}

export function financingCashFlow(events, { from, to } = {}) {
  const rows = {};
  const touch = (m) => (rows[m] = rows[m] || { m, inflows: {}, outflows: {}, net: 0 });
  for (const e of moneyEvents(events)) {
    const k = KINDS[e.kind];
    if (e.status === "closed" && k.cash) {
      const m = eventMonth(e);
      if (m != null && (from == null || m >= from) && (to == null || m <= to)) {
        const r = touch(m); r.inflows[e.kind] = (r.inflows[e.kind] || 0) + eventAmount(e); r.net += eventAmount(e);
      }
    }
    for (const s of debtSchedule(e)) {
      if ((from != null && s.m < from) || (to != null && s.m > to)) continue;
      const r = touch(s.m); r.outflows.principal = (r.outflows.principal || 0) + s.principal; r.net -= s.principal;
      r.outflows.interest = (r.outflows.interest || 0) + s.interest;
    }
  }
  return Object.values(rows).sort((a, b) => a.m - b.m);
}

export function reconcile({ prevReading, reading, events = [], transactions = [], primeIgnored } = {}) {
  if (!prevReading || !reading) return null;
  const a = prevReading.model_month, b = reading.model_month;
  if (b <= a) return null;
  const fin = financingCashFlow(events, { from: a, to: b - 1 });
  const finIn = fin.reduce((s, r) => s + Object.values(r.inflows).reduce((x, y) => x + y, 0), 0);
  const finOut = fin.reduce((s, r) => s + (r.outflows.principal || 0) + (r.outflows.interest || 0), 0);
  let spend = 0;
  for (const t of transactions) {
    const m = monthOfDate(t.date);
    if (m == null || m < a || m >= b) continue;
    if (t.status && t.status !== "confirmed") continue;
    spend += num(t.amount_usd ?? t.amount);
  }
  const expected = num(prevReading.amount) + finIn - finOut - spend;
  return {
    fromMonth: a, toMonth: b, opening: num(prevReading.amount), financingIn: r2(finIn), financingOut: r2(finOut),
    ledgerSpend: r2(spend), expected: r2(expected), bank: num(reading.amount), gap: r2(num(reading.amount) - expected),
  };
}
