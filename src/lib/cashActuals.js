import { bucketFromCategory } from "./categories.js";

export const COARSE_TO_FKEY = { COGS: "totalCOGS", GTM: "totalGTM", "G&A": "gaTotal", "R&D": "gaTotal", Revenue: "grossRevenue", "Inventory Build": "inventoryPO" };

export function fkeyFor(row, bucketMap = {}) {
  const b = String(row.bucket || "").trim();
  return COARSE_TO_FKEY[b] || bucketMap[b]
    || COARSE_TO_FKEY[bucketFromCategory(b)]
    || bucketMap[row.category] || COARSE_TO_FKEY[bucketFromCategory(row.category)]
    || "gaTotal";
}

const ymd = (s) => String(s || "").slice(0, 10);
export const APP_BOOKED = new Set(["receipt", "invoice"]);
export function inReading(row, reading) {
  if (!reading?.as_of) return false;
  if (APP_BOOKED.has(row.source)) return !!row.cleared_by_reading && ymd(row.cleared_by_reading) <= ymd(reading.as_of);
  return !!row.date && ymd(row.date) <= ymd(reading.as_of);
}

export const CASH_PAID_FROM = new Set(["business_checking", "wire", "business_visa"]);
export function isCashAccount(accountId, cashAccounts = new Set()) {
  if (!accountId) return true;
  return CASH_PAID_FROM.has(accountId) || cashAccounts.has(accountId);
}
export const cashAccountIds = (cards = []) => new Set((cards || []).filter((c) => c && c.in_cash_now).map((c) => c.id));

export function cashActualsFrom(rows = [], { bucketMap = {}, cashAccounts = new Set(), reading = null } = {}) {
  const byMonth = {}, detail = {}, founderPaid = {}, preReading = {};
  for (const row of rows) {
    const m = Number(row.month);
    if (!m || row.bucket === "Ignore") continue;
    const key = fkeyFor(row, bucketMap);
    const amt = Math.abs(parseFloat(row.amount_usd ?? row.amount) || 0);
    (byMonth[m] ||= {})[key] = (byMonth[m][key] || 0) + amt;
    const founder = !isCashAccount(row.source_account_id, cashAccounts);
    if (founder) founderPaid[m] = (founderPaid[m] || 0) + amt;
    ((detail[m] ||= {})[key] ||= []).push({ date: row.date, label: row.vendor || row.description || "—", category: row.category || "Uncategorized", amount: amt });
    if (!founder && reading?.as_of && m === reading.month && inReading(row, reading)) {
      preReading[m] = (preReading[m] || 0) + (key === "grossRevenue" ? -amt : amt);
    }
  }
  return { byMonth, detail, founderPaid, preReading };
}

export const monthOfYmd = (s) => {
  const [y, mo] = String(s || "").slice(0, 7).split("-").map(Number);
  return y && mo ? (y - 2026) * 12 + mo : null;
};
export function bankFlowsFrom(lines = [], credits = [], { cashAccounts = new Set(), reading = null } = {}) {
  const inBy = {}, outBy = {}, net = {}, preReading = {};
  const add = (o, m, v) => { o[m] = Math.round(((o[m] || 0) + v) * 100) / 100; };
  for (const row of lines || []) {
    if (!row || !["confirmed", "imported"].includes(row.status || "confirmed")) continue;
    if (row.source && !["csv", "receipt", "invoice"].includes(row.source)) continue;
    if (!isCashAccount(row.source_account_id, cashAccounts)) continue;
    if (APP_BOOKED.has(row.source) && row.bucket === "Ignore") continue;
    const m = Number(row.month) || monthOfYmd(row.date);
    if (!m) continue;
    const amt = Math.abs(parseFloat(row.amount_usd ?? row.amount) || 0);
    add(outBy, m, amt); add(net, m, -amt);
    if (reading?.as_of && m === reading.month && inReading(row, reading)) add(preReading, m, amt);
  }
  for (const c of credits || []) {
    if (!c || !isCashAccount(c.source_account_id, cashAccounts)) continue;
    const m = monthOfYmd(c.date);
    const amt = Math.abs(parseFloat(c.amount) || 0);
    if (!m || !amt) continue;
    add(inBy, m, amt); add(net, m, amt);
    if (reading?.as_of && m === reading.month && ymd(c.date) <= ymd(reading.as_of)) add(preReading, m, -amt);
  }
  return { in: inBy, out: outBy, net, preReading };
}

const DEPOSIT_RE = /WIRE TRANSFER DEPOSIT|INCOMING WIRE|\bWIRE (?:IN|CREDIT|DEPOSIT)\b|\bINTL? WIRE IN\b|MOBILE (?:CHECK )?DEPOSIT|BRANCH DEPOSIT|ATM DEPOSIT|ELECTRONIC DEPOSIT|COUNTER DEPOSIT|^DEPOSIT\b/i;
export function looksLikeDeposit(description = "") {
  const d = String(description || "").trim();
  return !!d && DEPOSIT_RE.test(d) && !/WITHDRAW|DEBIT PURCHASE|\bFEE\b/i.test(d);
}

export function splitStatement(mapped = []) {
  const dated = (mapped || []).filter((t) => t && t.date && t.amount > 0).map((t) => (!t.credit && looksLikeDeposit(t.description) ? { ...t, credit: true } : t));
  const usable = dated.filter((t) => t.credit || !/payment/i.test(t.txType || ""));
  return { rows: usable.filter((t) => !t.credit), credits: usable.filter((t) => t.credit) };
}

export function creditsToAdd(incoming = [], existing = [], { days = 5 } = {}) {
  const cents = (v) => Math.round((parseFloat(v) || 0) * 100);
  const words = (s) => String(s || "").trim().toUpperCase();
  const dayNum = (d) => Math.round(Date.parse(`${ymd(d)}T00:00:00Z`) / 86400000);
  const pool = (existing || []).map((e) => ({ ...e }));
  const add = [], confirm = [];
  for (const c of incoming || []) {
    const same = (e) => !e.used && (e.source_account_id || "") === (c.source_account_id || "") && cents(e.amount) === cents(c.amount);
    const exact = pool.find((e) => same(e) && ymd(e.date) === ymd(c.date) && words(e.description) === words(c.description));
    if (exact) { exact.used = true; continue; }
    const byHand = pool.find((e) => same(e) && e.id && !e.import_batch_id && Math.abs(dayNum(e.date) - dayNum(c.date)) <= days);
    if (byHand) { byHand.used = true; confirm.push({ id: byHand.id, date: c.date, description: c.description }); continue; }
    add.push(c);
  }
  return { add, confirm };
}

export function creditKind(description = "") {
  const d = String(description || "").toUpperCase();
  if (/\bRETURN(ED)?\b|\bRTN\b|\bREVERS|\bNSF\b|\bR0\d\b/.test(d)) return "returned_payment";
  if (/REFUND|PURCHASE RET\b|CREDIT VOUCHER|MERCHANT CREDIT|\bCR ADJ|ADJUSTMENT/.test(d)) return "refund";
  if (/SHOPIFY|STRIPE|SQUARE|PAYPAL|FAIRE/.test(d)) return "revenue";
  if (/TRANSFER FROM|ONLINE TRANSFER|XFER|INTERNAL TRANSFER/.test(d)) return "transfer";
  if (/WIRE|DEPOSIT|SHAREHOLDER|INCOMING|EVERGREEN/.test(d)) return "financing";
  return "other";
}

export function bankRec({ from, to = null, lines = [], credits = [], cashAccounts = new Set() } = {}) {
  if (!from?.as_of) return null;
  const after = (d) => ymd(d) > ymd(from.as_of) && (!to?.as_of || ymd(d) <= ymd(to.as_of));
  const cents = (v) => Math.round(v * 100);
  const debits = [], outstanding = [], ins = [];
  for (const row of lines || []) {
    if (!row || !["confirmed", "imported"].includes(row.status || "confirmed")) continue;
    if (row.source && !["csv", "receipt", "invoice"].includes(row.source)) continue;
    if (!isCashAccount(row.source_account_id, cashAccounts)) continue;
    if (APP_BOOKED.has(row.source)) {
      if (row.bucket === "Ignore") continue;
      const cleared = row.cleared_by_reading ? ymd(row.cleared_by_reading) : null;
      if (cleared && cleared <= ymd(from.as_of)) continue;
      if (cleared && (!to?.as_of || cleared <= ymd(to.as_of))) { debits.push(row); continue; }
      if (ymd(row.date).slice(0, 7) >= ymd(from.as_of).slice(0, 7) && (!to?.as_of || ymd(row.date) <= ymd(to.as_of))) outstanding.push(row);
      continue;
    }
    if (after(row.date)) debits.push(row);
  }
  for (const c of credits || []) if (isCashAccount(c.source_account_id, cashAccounts) && after(c.date)) ins.push(c);
  const sum = (a) => a.reduce((s, r) => s + cents(Math.abs(parseFloat(r.amount_usd ?? r.amount) || 0)), 0);
  const open = cents(Number(from.amount) || 0);
  const statement = open + sum(ins) - sum(debits);
  const book = statement - sum(outstanding);
  return {
    opening: open / 100,
    credits: sum(ins) / 100, creditLines: ins.length,
    debits: sum(debits) / 100, debitLines: debits.length,
    statement: statement / 100,
    outstanding: sum(outstanding) / 100, outstandingLines: outstanding,
    book: book / 100,
    closing: to ? cents(Number(to.amount) || 0) / 100 : null,
    difference: to ? (cents(Number(to.amount) || 0) - statement) / 100 : null,
  };
}
