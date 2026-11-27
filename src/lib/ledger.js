import { isOffPnl, bucketFromCategory } from "./categories.js";
import { moneyEvents, KINDS, accrual, eventAmount, monthOfDate, firstOfMonth } from "./financing.js";
import { isCashAccount, APP_BOOKED } from "./cashActuals.js";

export const CHART = {
  cash:              { no: "1000", name: "Cash — US Bank", type: "asset", normal: "dr" },
  inv_ingredients:   { no: "1210", name: "Inventory — ingredients", type: "asset", normal: "dr" },
  inv_packaging:     { no: "1220", name: "Inventory — cans and packaging", type: "asset", normal: "dr" },
  inv_freight:       { no: "1230", name: "Inventory — inbound freight", type: "asset", normal: "dr" },
  inventory:         { no: "1290", name: "Inventory — other materials", type: "asset", normal: "dr" },
  prepaid_copack:    { no: "1300", name: "Prepaid co-packing (becomes product cost at production)", type: "asset", normal: "dr" },
  deposits:          { no: "1400", name: "Refundable deposits", type: "asset", normal: "dr" },
  equipment:         { no: "1500", name: "Equipment", type: "asset", normal: "dr" },
  suspense:          { no: "1900", name: "Suspense — to be explained", type: "asset", normal: "dr" },
  ap:                { no: "2000", name: "Accounts payable (open invoices)", type: "liability", normal: "cr" },
  due_loans:         { no: "2100", name: "Due to shareholders — money lent", type: "liability", normal: "cr" },
  due_expenses:      { no: "2110", name: "Due to shareholders — expenses paid personally", type: "liability", normal: "cr" },
  deferred_salaries: { no: "2200", name: "Deferred founder salaries", type: "liability", normal: "cr" },
  accrued_interest:  { no: "2210", name: "Accrued interest", type: "liability", normal: "cr" },
  safe_notes:        { no: "2300", name: "SAFE notes (convert to equity)", type: "liability", normal: "cr" },
  convertible_notes: { no: "2310", name: "Convertible notes", type: "liability", normal: "cr" },
  notes_payable:     { no: "2320", name: "Notes payable (loans)", type: "liability", normal: "cr" },
  contributed:       { no: "3000", name: "Contributed capital", type: "equity", normal: "cr" },
  opening:           { no: "3900", name: "Bank money in not on record yet (import the full statement)", type: "equity", normal: "cr" },
  revenue:           { no: "4000", name: "Revenue", type: "income", normal: "cr" },
  other_income:      { no: "4900", name: "Other income", type: "income", normal: "cr" },
  cogs:              { no: "5000", name: "Cost of goods sold", type: "expense", normal: "dr" },
  rnd:               { no: "6100", name: "Research & development", type: "expense", normal: "dr" },
  sm:                { no: "6200", name: "Sales & marketing", type: "expense", normal: "dr" },
  ga:                { no: "6300", name: "General & administrative", type: "expense", normal: "dr" },
  salaries:          { no: "6400", name: "Founder salaries (deferred, unpaid)", type: "expense", normal: "dr" },
  interest:          { no: "7000", name: "Interest expense", type: "expense", normal: "dr" },
};
const PNL_TYPES = new Set(["income", "expense"]);

const KIND_ACCOUNT = {
  contribution: "contributed", priced_equity: "contributed", safe: "safe_notes",
  convertible_note: "convertible_notes", loan: "notes_payable",
  shareholder_cash_loan: "due_loans", grant: "other_income",
};
const CREDIT_ACCOUNT = {
  financing: "due_loans", transfer: "due_loans", refund: "ga", revenue: "revenue",
  returned_payment: "suspense", other: "suspense",
};

const cents = (v) => Math.round((Number(v) || 0) * 100);
const ymd = (s) => String(s || "").slice(0, 10);
const amtOf = (r) => Math.abs(parseFloat(r?.amount_usd ?? r?.amount) || 0);
const monthEnd = (m) => {
  const [y, mo] = firstOfMonth(m).split("-").map(Number);
  const d = new Date(Date.UTC(y, mo, 0));
  return d.toISOString().slice(0, 10);
};
const dayBefore = (s) => { const d = new Date(ymd(s) + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

const INV_BY_TYPE = { packaging: "inv_packaging", copack: "prepaid_copack", freight: "inv_freight", ingredient: "inv_ingredients" };
const normName = (s) => String(s || "").toLowerCase().replace(/\(.*?\)/g, " ").split("/")[0].replace(/[^a-z0-9]+/g, " ").trim();
export function inventoryAccountFor(vendorText, cards = []) {
  const v = normName(vendorText);
  if (!v) return "inventory";
  for (const c of cards || []) {
    const n = normName(c.name || c.id);
    if (!n) continue;
    const first = n.split(" ")[0];
    if (v.includes(n) || n.includes(v) || (first.length >= 5 && v.split(" ").includes(first))) {
      return INV_BY_TYPE[c.type] || "inv_ingredients";
    }
  }
  return "inventory";
}

export function debitAccountFor(category, bucket) {
  if (isOffPnl(category, bucket)) {
    const s = `${bucket || ""} ${category || ""}`.toLowerCase();
    if (/inventory/.test(s)) return "inventory";
    if (/capex|equipment/.test(s)) return "equipment";
    if (/founder loan|transfer|personal/.test(s)) return "due_loans";
    return "suspense";
  }
  if (!category && !bucket) return "suspense";
  const s = `${bucket || ""} ${category || ""} ${bucketFromCategory(category || bucket || "")}`.toLowerCase();
  if (/other income|grant|interest income|r&d credit/.test(s)) return "other_income";
  if (/revenue|sales$|^sales/.test(s)) return "revenue";
  if (/cogs|cost of goods/.test(s)) return "cogs";
  if (/r&d|research/.test(s)) return "rnd";
  if (/gtm|marketing|advertis|events|influencer|sales/.test(s)) return "sm";
  return "ga";
}

const entry = (date, memo, source, ref, pairs) => ({
  date: ymd(date), memo, source, ref,
  lines: pairs.filter(([, dr, cr]) => dr || cr).map(([acct, dr, cr]) => ({ acct, dr: dr || 0, cr: cr || 0 })),
});

function creditMatches(credit, ev) {
  if (credit.financing_event_id) return credit.financing_event_id === ev.id;
  if (!["financing", "transfer"].includes(credit.kind || "financing")) return false;
  const amt = eventAmount(ev), got = Number(credit.amount) || 0;
  if (!amt || Math.abs(amt - got) > Math.max(100, amt * 0.01)) return false;
  const evDate = ymd(ev.closed_date || ev.expected_date);
  if (!evDate) return false;
  return Math.abs((new Date(ymd(credit.date)) - new Date(evDate)) / 86400000) <= 10;
}

export function buildJournal({ txns = [], credits = [], events = [], receipts = [], cashAccounts = new Set(), reading = null, asOf, primePct = 0, vendorCards = [], adjustments = [] } = {}) {
  const J = [];
  const asOfDay = ymd(asOf || new Date().toISOString());
  const asOfMonth = monthOfDate(asOfDay) || 1;

  for (const t of txns) {
    if (!t?.date) continue;
    const company = isCashAccount(t.source_account_id, cashAccounts);
    const src = t.source || "csv";
    if (!["csv", "receipt", "invoice"].includes(src)) continue;
    const status = t.status || "confirmed";
    if (status !== "confirmed" && !(status === "imported" && src === "csv" && company)) continue;
    const amt = cents(amtOf(t));
    if (!amt) continue;
    let acct = status === "imported" ? "suspense" : debitAccountFor(t.category, t.bucket);
    const memo = t.vendor || t.description || "—";
    if (acct === "inventory") acct = inventoryAccountFor(t.vendor || t.description, vendorCards);
    if (company) {
      if (APP_BOOKED.has(src) && t.bucket === "Ignore") continue;
      J.push(entry(t.date, memo, src === "csv" ? "bank" : "booked", t.id, [[acct, amt, 0], ["cash", 0, amt]]));
    } else {
      if (acct === "suspense" || acct === "due_loans") continue;
      J.push(entry(t.date, memo, "founder", t.id, [[acct, amt, 0], ["due_expenses", 0, amt]]));
    }
  }

  const used = new Set();
  const evs = moneyEvents(events);
  for (const ev of evs) {
    const k = KINDS[ev.kind];
    if (!k) continue;
    if (k.recurring) {
      let prevInt = 0;
      const fromM = monthOfDate((ev.terms?.from_ym || "") + "-01") || 1;
      for (let m = fromM; m <= asOfMonth; m++) {
        const a = accrual(ev, { asOfMonth: m, primePct });
        const prevP = m > fromM ? accrual(ev, { asOfMonth: m - 1, primePct }).principal : 0;
        const sal = cents(a.principal - prevP), int = cents(a.interest - prevInt);
        prevInt = a.interest;
        const d = monthEnd(m);
        if (sal) J.push(entry(d, ev.label || "Deferred founder salary", "accrual", ev.id, [["salaries", sal, 0], ["deferred_salaries", 0, sal]]));
        if (int) J.push(entry(d, `Interest · ${ev.label || "deferred salary"}`, "accrual", ev.id, [["interest", int, 0], ["accrued_interest", 0, int]]));
      }
      continue;
    }
    if (ev.status !== "closed" || !k.cash) continue;
    const acct = KIND_ACCOUNT[ev.kind];
    if (!acct) continue;
    const amt = cents(eventAmount(ev));
    const date = ymd(ev.closed_date || ev.expected_date);
    if (!amt || !date) continue;
    const credit = credits.find((c) => !used.has(c) && creditMatches(c, ev));
    if (credit) {
      used.add(credit);
      const got = cents(credit.amount), fee = amt - got;
      J.push(entry(credit.date, ev.label || ev.counterparty || "Financing", "financing", ev.id, [
        ["cash", got, 0],
        ...(fee > 0 ? [["ga", fee, 0]] : []),
        [acct, 0, amt],
        ...(fee < 0 ? [["ga", 0, -fee]] : []),
      ]));
    } else {
      J.push(entry(date, `${ev.label || "Financing"} — not found on a bank statement`, "financing", ev.id, [["suspense", amt, 0], [acct, 0, amt]]));
    }
    if (k.accrues && !k.amortises) {
      let prev = 0;
      const startM = monthOfDate(date) || asOfMonth;
      for (let m = startM; m <= asOfMonth; m++) {
        const a = accrual(ev, { asOfMonth: m, primePct });
        const int = cents(a.interest - prev);
        prev = a.interest;
        if (int) J.push(entry(monthEnd(m), `Interest · ${ev.label || "loan"}`, "accrual", ev.id, [["interest", int, 0], ["accrued_interest", 0, int]]));
      }
    }
  }

  for (const c of credits) {
    if (used.has(c) || !isCashAccount(c.source_account_id, cashAccounts)) continue;
    const amt = cents(c.amount);
    if (!amt) continue;
    const acct = CREDIT_ACCOUNT[c.kind] || "suspense";
    J.push(entry(c.date, c.description || "Bank credit", "bank", c.id, [["cash", amt, 0], [acct, 0, amt]]));
  }

  for (const r of receipts) {
    if (!r || r.type !== "invoice" || r.status === "paid" || r.status === "ignored" || r.paid_date) continue;
    const amt = cents(amtOf(r));
    if (!amt || !r.date) continue;
    let acct = debitAccountFor(r.category, r.bucket);
    if (acct === "due_loans") acct = "suspense";
    if (acct === "inventory") acct = inventoryAccountFor(r.vendor, vendorCards);
    J.push(entry(r.date, `${r.vendor || "Invoice"}${r.invoice_number ? ` #${r.invoice_number}` : ""}`, "invoice", r.id, [[acct, amt, 0], ["ap", 0, amt]]));
  }

  for (const a of adjustments || []) {
    if (!a || a.reversed_at || !a.date || !Array.isArray(a.lines)) continue;
    const pairs = a.lines.filter((l) => CHART[l.acct]).map((l) => [l.acct, cents(l.dr), cents(l.cr)]);
    const net = pairs.reduce((s2, [, dr, cr]) => s2 + dr - cr, 0);
    if (net !== 0 || pairs.length < 2) continue;
    J.push(entry(a.date, a.memo, "adjustment", a.id, pairs));
  }

  if (reading?.as_of && reading.amount != null) {
    const until = ymd(reading.as_of);
    let stmt = 0;
    for (const e of J) {
      if (e.date > until) continue;
      if (!(e.source === "bank" || e.source === "financing")) {
        if (e.source !== "booked") continue;
        const t = txns.find((x) => x.id === e.ref);
        if (!t?.cleared_by_reading || ymd(t.cleared_by_reading) > until) continue;
      }
      for (const l of e.lines) if (l.acct === "cash") stmt += l.dr - l.cr;
    }
    const open = cents(reading.amount) - stmt;
    if (open) {
      const first = J.filter((e) => e.lines.some((l) => l.acct === "cash")).map((e) => e.date).sort()[0] || until;
      J.push(entry(dayBefore(first), "Bank balance before the first statement line in the OS", "opening", null,
        open > 0 ? [["cash", open, 0], ["opening", 0, open]] : [["opening", -open, 0], ["cash", 0, -open]]));
    }
  }

  return J.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function balances(journal, { from = null, to = null } = {}) {
  const out = Object.fromEntries(Object.keys(CHART).map((k) => [k, 0]));
  for (const e of journal) {
    if (to && e.date > to) continue;
    if (from && e.date < from) continue;
    for (const l of e.lines) out[l.acct] = (out[l.acct] || 0) + l.dr - l.cr;
  }
  return out;
}

export const trialBalance = (journal, opts) => Object.values(balances(journal, opts)).reduce((s, v) => s + v, 0);
export const unbalancedEntries = (journal) => journal.filter((e) => e.lines.reduce((s, l) => s + l.dr - l.cr, 0) !== 0);

const $ = (c) => Math.round(c) / 100;
const shown = (acct, bal) => $(CHART[acct]?.normal === "cr" ? -bal : bal);

export function balanceSheetFrom(journal, asOf) {
  const b = balances(journal, { to: ymd(asOf) });
  const pick = (type) => Object.keys(CHART).filter((k) => CHART[k].type === type).map((k) => ({ acct: k, ...CHART[k], amount: shown(k, b[k]) }));
  const assets = pick("asset");
  const liabilities = pick("liability");
  const equity = pick("equity");
  const netIncomeToDate = -$(Object.keys(CHART).filter((k) => PNL_TYPES.has(CHART[k].type)).reduce((s, k) => s + b[k], 0));
  equity.push({ acct: "retained", no: "3500", name: "Accumulated deficit (net income to date)", type: "equity", amount: netIncomeToDate });
  const sum = (a) => Math.round(a.reduce((s, x) => s + x.amount * 100, 0)) / 100;
  const totalAssets = sum(assets), totalLiabilities = sum(liabilities), totalEquity = sum(equity);
  return {
    asOf: ymd(asOf), assets, liabilities, equity,
    totalAssets, totalLiabilities, totalEquity,
    difference: Math.round((totalAssets - totalLiabilities - totalEquity) * 100) / 100,
    suspense: shown("suspense", b.suspense),
    dueToShareholders: shown("due_loans", b.due_loans) + shown("due_expenses", b.due_expenses),
  };
}

export function pnlFrom(journal, { from, to }) {
  const lines = {};
  for (const k of Object.keys(CHART)) if (PNL_TYPES.has(CHART[k].type)) lines[k] = { ...CHART[k], acct: k, amount: 0, entries: [] };
  const months = {};
  for (const e of journal) {
    if (e.date < ymd(from) || e.date > ymd(to)) continue;
    for (const l of e.lines) {
      const line = lines[l.acct];
      if (!line) continue;
      const v = CHART[l.acct].normal === "cr" ? l.cr - l.dr : l.dr - l.cr;
      line.amount += v;
      line.entries.push({ date: e.date, memo: e.memo, source: e.source, amount: $(v) });
      const ym = e.date.slice(0, 7);
      months[ym] = (months[ym] || 0) + (CHART[l.acct].type === "income" ? v : -v);
    }
  }
  for (const k of Object.keys(lines)) lines[k].amount = $(lines[k].amount);
  const L = (k) => lines[k].amount;
  const revenue = L("revenue"), cogs = L("cogs");
  const grossProfit = Math.round((revenue - cogs) * 100) / 100;
  const opex = Math.round((L("rnd") + L("sm") + L("ga") + L("salaries")) * 100) / 100;
  const operatingIncome = Math.round((grossProfit - opex) * 100) / 100;
  const netIncome = Math.round((operatingIncome + L("other_income") - L("interest")) * 100) / 100;
  return {
    lines, revenue, cogs, grossProfit, rnd: L("rnd"), sm: L("sm"), ga: L("ga"), salaries: L("salaries"), opex,
    operatingIncome, otherIncome: L("other_income"), interest: L("interest"), netIncome,
    months: Object.fromEntries(Object.entries(months).sort().map(([k, v]) => [k, $(v)])),
  };
}

export function accountEntries(journal, acct, asOf) {
  const out = [];
  for (const e of journal) {
    if (asOf && e.date > ymd(asOf)) continue;
    for (const l of e.lines) if (l.acct === acct) out.push({ date: e.date, memo: e.memo, source: e.source, ref: e.ref, amount: $(CHART[acct]?.normal === "cr" ? l.cr - l.dr : l.dr - l.cr) });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function suspenseItems(journal, asOf) {
  const out = [];
  for (const e of journal) {
    if (asOf && e.date > ymd(asOf)) continue;
    for (const l of e.lines) if (l.acct === "suspense") out.push({ date: e.date, memo: e.memo, source: e.source, ref: e.ref, amount: $(l.dr - l.cr) });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}
