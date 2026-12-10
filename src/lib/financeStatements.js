import { balanceSheetFromFinancing, monthOfDate } from "./financing.js";
import { BUCKET_TO_FKEY } from "./forecast.js";
import { isOffPnl, bucketFromCategory } from "./categories.js";
import { COARSE_TO_FKEY } from "./cashActuals.js";

const ymOf = (d) => d.getFullYear() * 12 + d.getMonth();
export const isoDay = (d) => d.toISOString().slice(0, 10);
const amtOf = (r) => Number(r.amount_usd ?? r.amount ?? 0);

export const pnlLineOf = (bucket, category) => {
  if (isOffPnl(category, bucket)) return "off";
  const s = `${bucket || ""} ${category || ""}`.toLowerCase();
  if (/revenue|sales/.test(s)) return "revenue";
  if (/cogs|cost of goods/.test(s)) return "cogs";
  if (/other income|grant|interest income|r&d credit/.test(s)) return "other_income";
  if (/r&d|research/.test(s)) return "rnd";
  if (/gtm|marketing|sales|advertis|events|influencer/.test(s)) return "sm";
  return "ga";
};

export function pnlBounds(period, today = new Date()) {
  const y = today.getFullYear(), m = today.getMonth();
  let start;
  if (period === "month") start = new Date(y, m, 1);
  else if (period === "quarter") start = new Date(y, Math.floor(m / 3) * 3, 1);
  else if (period === "ytd") start = new Date(y, 0, 1);
  else if (period === "t12") start = new Date(y, m - 11, 1);
  else start = new Date(2000, 0, 1);
  return { start, end: today };
}

export function pnlModel({ txns = [], people = [], bounds }) {
  const payrollInPeriod = (p) => {
    if (!p.active && !p.end_date) return 0;
    const cost = Number(p.monthly_cost || 0);
    if (!cost) return 0;
    const startM = p.start_date ? ymOf(new Date(p.start_date)) : ymOf(bounds.start);
    const endM = p.end_date ? ymOf(new Date(p.end_date)) : ymOf(new Date(9999, 0));
    const lo = Math.max(startM, ymOf(bounds.start));
    const hi = Math.min(endM, ymOf(bounds.end));
    return Math.max(0, hi - lo + 1) * cost;
  };
  const s = isoDay(bounds.start), e = isoDay(bounds.end);
  const rows = txns.filter((r) => r.date && r.date >= s && r.date <= e);
  const byLine = { revenue: [], cogs: [], other_income: [], rnd: [], sm: [], ga: [], off: [] };
  rows.forEach((r) => { byLine[pnlLineOf(r.bucket, r.category)].push({ ...r, amt: amtOf(r) }); });
  const sum = (arr) => arr.reduce((a, r) => a + r.amt, 0);
  const payRows = people.map((p) => ({ ...p, amt: payrollInPeriod(p) })).filter((p) => p.amt > 0);
  const smPay = payRows.filter((p) => p.payroll_key === "marketingPayroll");
  const gaPay = payRows.filter((p) => p.payroll_key !== "marketingPayroll");
  const smPayTotal = sum(smPay), gaPayTotal = sum(gaPay);

  const revenue = sum(byLine.revenue);
  const cogs = sum(byLine.cogs);
  const grossProfit = revenue - cogs;
  const rnd = sum(byLine.rnd);
  const sm = sum(byLine.sm) + smPayTotal;
  const ga = sum(byLine.ga) + gaPayTotal;
  const opex = rnd + sm + ga;
  const operatingIncome = grossProfit - opex;
  const otherIncome = sum(byLine.other_income);
  const netIncome = operatingIncome + otherIncome;
  const offPnl = sum(byLine.off);

  const months = {};
  const addM = (ym, v) => { months[ym] = (months[ym] || 0) + v; };
  rows.forEach((r) => { const l = pnlLineOf(r.bucket, r.category); if (l === "off") return; const sgn = (l === "revenue" || l === "other_income") ? 1 : -1; addM(ymOf(new Date(r.date)), sgn * amtOf(r)); });
  payRows.forEach((p) => {
    const startM = p.start_date ? ymOf(new Date(p.start_date)) : ymOf(bounds.start);
    const endM = p.end_date ? Math.min(ymOf(new Date(p.end_date)), ymOf(bounds.end)) : ymOf(bounds.end);
    for (let mi = Math.max(startM, ymOf(bounds.start)); mi <= endM; mi++) addM(mi, -Number(p.monthly_cost || 0));
  });

  return { byLine, payRows, smPay, gaPay, smPayTotal, gaPayTotal, revenue, cogs, grossProfit, rnd, sm, ga, opex, operatingIncome, otherIncome, netIncome, offPnl, months, txnCount: rows.length };
}

const bsLineOf = (bucket, category) => {
  const s = `${bucket || ""} ${category || ""}`.toLowerCase();
  if (/revenue|sales/.test(s)) return "revenue";
  if (/other income|grant|interest income|r&d credit/.test(s)) return "other_income";
  return "expense";
};

export function balanceSheet({ txns = [], receipts = [], people = [], inv = [], prices = [], runs = [], econ = [], cashRow = null, fs = {}, finEvents = [], asOf, cashAccounts = null }) {
  const cutoff = asOf;
  const cutoffM = ymOf(new Date(cutoff + "T00:00:00"));
  const priceIndex = new Map();
  prices.forEach((p) => { const k = `${p.vendor_id}|${p.product_code}`; if (!priceIndex.has(k)) priceIndex.set(k, []); priceIndex.get(k).push([Number(p.min_qty || 0), Number(p.price_per_unit || 0)]); });
  priceIndex.forEach((a) => a.sort((x, y) => x[0] - y[0]));
  const mfgByS = {}; econ.forEach((e) => { if (mfgByS[e.sku_id] == null) mfgByS[e.sku_id] = Number(e.mfg_cogs_per_can || 0); });

  let expenses = 0, revenue = 0;
  txns.forEach((r) => {
    if (!r.date || r.date > cutoff) return;
    if (isOffPnl(r.category, r.bucket)) return;
    const l = bsLineOf(r.bucket, r.category);
    if (l === "revenue" || l === "other_income") revenue += amtOf(r); else expenses += amtOf(r);
  });
  let payroll = 0;
  people.forEach((p) => {
    const cost = Number(p.monthly_cost || 0); if (!cost) return;
    if (!p.start_date) return;
    const startM = ymOf(new Date(p.start_date));
    const endM = p.end_date ? ymOf(new Date(p.end_date)) : cutoffM;
    const hi = Math.min(endM, cutoffM);
    if (hi >= startM) payroll += (hi - startM + 1) * cost;
  });
  const fin = balanceSheetFromFinancing(finEvents, { receipts, asOfMonth: monthOfDate(cutoff) || 1, primePct: Number(fs.prime_rate_pct?.num || 0), cashAccounts });
  const openingDeficit = Number(fs.opening_deficit?.num || 0);
  const netLoss = expenses + payroll + fin.deferredSalaryExpense + fin.interestExpense - revenue - fin.grant_income;
  const accumulatedDeficit = openingDeficit + netLoss;

  let rawInv = 0;
  inv.forEach((r) => {
    const oh = Number(r.on_hand || 0); if (oh <= 0) return;
    const arr = priceIndex.get(`${r.vendor_id}|${r.code}`);
    rawInv += oh * (arr && arr.length ? arr[0][1] : 0);
  });
  let fgInv = 0;
  runs.forEach((r) => { if (/complet/i.test(r.status || "")) fgInv += Number(r.cans || 0) * (mfgByS[r.sku_id] || 0); });
  const inventory = rawInv + fgInv;

  const ap = receipts.filter((r) => r.type === "invoice" && r.status !== "paid" && r.status !== "ignored" && !r.paid_date)
    .reduce((a, r) => a + amtOf(r), 0);

  const cash = Number(cashRow?.amount || 0);
  const contributed = fin.contributed_capital;
  const notesPayable = fin.notes_payable;
  const totalAssets = cash + inventory;
  const totalLiab = ap + fin.totalFinancingLiabilities;
  const equity = contributed - accumulatedDeficit;
  const totalLE = totalLiab + equity;
  const gap = totalAssets - totalLE;

  return { cash, cashAsOf: cashRow?.as_of || null, rawInv, fgInv, inventory, totalAssets, ap, notesPayable, totalLiab, contributed, accumulatedDeficit, equity, totalLE, gap, expenses, payroll, revenue, fin };
}

export const RECEIPT_HAS_LINE = new Set(["matched", "booked", "paid"]);
export function coverageKind(bucket, category) {
  if (isOffPnl(category, bucket)) return "off";
  const b = String(bucket || category || "").trim();
  const line = COARSE_TO_FKEY[b] || BUCKET_TO_FKEY[b] || COARSE_TO_FKEY[bucketFromCategory(b)];
  return line ? "budget" : "orphan";
}
export function spendCoverage(receipts = [], txns = []) {
  const agg = {};
  const withLine = new Set(txns.map((t) => t.receipt_id).filter(Boolean));
  const add = (bucket, category, a) => {
    const key = bucket || category;
    if (!key) return;
    (agg[key] ||= { bucket: key, total: 0, n: 0, kind: coverageKind(bucket, category) });
    agg[key].total += a; agg[key].n += 1;
  };
  for (const r of receipts) {
    if (RECEIPT_HAS_LINE.has(r.status) || (r.id && withLine.has(r.id))) continue;
    add(r.bucket, r.category, Number(r.amount_usd ?? r.amount) || 0);
  }
  for (const t of txns) add(t.bucket, t.category, Number(t.amount_usd ?? t.amount) || 0);
  const buckets = Object.values(agg).sort((a, b) => b.total - a.total);
  const sum = (xs) => xs.reduce((a, b) => a + b.total, 0);
  const orphans = buckets.filter((b) => b.kind === "orphan");
  const offPnl = buckets.filter((b) => b.kind === "off");
  return {
    buckets, orphans, offPnl,
    orphanTotal: sum(orphans), offTotal: sum(offPnl),
    mappedTotal: sum(buckets.filter((b) => b.kind === "budget")),
  };
}

export const STALE_AFTER_DAYS = 35;
export function ageOf(isoDate, today = new Date()) {
  if (!isoDate) return null;
  const d = new Date(String(isoDate).slice(0, 10) + "T00:00:00");
  if (isNaN(d)) return null;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((t - d) / 86400000);
  return { days, stale: days > STALE_AFTER_DAYS };
}
