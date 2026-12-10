
import { computeRunCost, lowestCost, copackKey, runSizes } from "./runCost.js";
import { skuLine, ratioForLine } from "./bom.js";

export function buildSchedule({ startMonth, endMonth, demandFor, run1Mix, cost, leadMonths, coverageMonths, depositPct, terms = {}, matLeadMonths = 0, overrides = {}, vendorLeadDays = {}, vendorTermsFrom = null, bestCostFrom = null, breakAheadMonths = 0 }) {
  const empty = { runs: [], prodCashByMonth: {}, matCashByMonth: {}, copackCashByMonth: {}, rawMatInvByMonth: {}, canInvByMonth: {}, shortfallByMonth: {}, shortfallTotal: 0, firstShortMonth: null, matBuys: [], termsFloatPeak: 0, totalCash: 0, runCount: 0, biggestRun: 0 };
  if (!cost || !(cost.skus || []).length) return empty;
  const coV = copackKey(cost.copackerId);
  const tierSizesFor = () => runSizes(cost.tiers);
  const tierSizes = tierSizesFor(cost.flavorRatio);
  if (!tierSizes.length) return empty;
  const lineOverride = (idx) => { const ov = overrides[idx] || overrides[String(idx)] || {}; return ov.line ? String(ov.line) : null; };
  const ratioFor = (idx) => ratioForLine(cost.flavorRatio, lineOverride(idx), cost.skus);
  const linesIn = (mix) => [...new Set(Object.keys(mix || {}).filter((id) => Number(mix[id]) > 0).map((id) => skuLine(cost.skus.find((s) => s.id === id))).filter(Boolean))];
  const lead = Math.max(1, Math.round(leadMonths || 1));
  const cov = Math.max(1, Math.round(coverageMonths || 1));
  const depFrac = Math.min(1, Math.max(0, (depositPct == null ? 50 : depositPct) / 100));
  const dmd = (m) => Math.max(0, demandFor(m) || 0);
  const demandSum = (a, b) => { let t = 0; for (let m = a; m < b; m++) t += dmd(m); return t; };
  const mixForCans = (cans, ratio = cost.flavorRatio) => { const mm = {}; for (const s of cost.skus) { const c = Math.round((ratio?.[s.id] || 0) * cans); if (c > 0) mm[s.id] = c; } return mm; };
  const sizeOverride = (idx) => { const ov = overrides[idx] || overrides[String(idx)] || {}; const n = Number(ov.size); return n > 0 ? n : null; };
  const scaleMix = (mix, cans) => { const tot = Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0) || 1; const mm = {}; for (const [id, c] of Object.entries(mix)) { const v = Math.round((Number(c) || 0) * cans / tot); if (v > 0) mm[id] = v; } return mm; };
  const best = bestCostFrom != null ? { ...cost, ...lowestCost(cost) } : null;
  const ahead = Math.max(0, Math.round(Number(breakAheadMonths) || 0));
  const price = (availInv, runMix, orderM = null, forwardCans = 0) => {
    const c = best && orderM != null && orderM >= bestCostFrom ? best : cost;
    return computeRunCost({ skus: c.skus, bom: c.bom, priceIndex: c.priceIndex, tiers: c.tiers, packaging: c.packaging, availInv, runMix, copackerId: cost.copackerId || null, forwardCans });
  };
  const breakLines = (r) => Object.values(r.groups || {}).flat().filter((i) => i.breakBuy).map((i) => ({ cost_code: i.cost_code, ingredient: i.ingredient, v: i.v, ...i.breakBuy }));

  let rawInv = { ...(cost.rawInv0 || {}) };
  let stock = 0, lastOrderM = -99, biggestRun = 0;
  const arrivals = {}, canInvByMonth = {}, shortfallByMonth = {}, runs = [];

  const MAT_BUFFER_DAYS = 7;
  const mmOfDate = (ds) => { const [y, mo] = String(ds).split("-").map(Number); return y ? (y - 2026) * 12 + (mo || 1) : null; };
  const addDaysIso = (ds, n) => { const d = new Date(ds + "T00:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const matLeadDaysFor = (groups) => {
    let mx = 0;
    for (const [v, items] of Object.entries(groups || {})) {
      if (v === coV) continue;
      if (!items.some((it) => it.orderU > 0)) continue;
      mx = Math.max(mx, Number(vendorLeadDays[v]) || 21);
    }
    return mx;
  };
  const adjustedArrival = (idx, autoArriveM, groups) => {
    const ov = overrides[idx] || overrides[String(idx)] || {};
    const matDays = matLeadDaysFor(groups);
    let arriveM = autoArriveM, landsDate = null;
    if (ov.orderM != null) {
      arriveM = Math.max(arriveM, Number(ov.orderM) + lead);
      if (ov.orderDate) {
        const d = addDaysIso(ov.orderDate, matDays + MAT_BUFFER_DAYS);
        const m2 = mmOfDate(d);
        if (m2 >= arriveM && m2 > autoArriveM) { arriveM = Math.max(arriveM, m2); landsDate = d; }
      } else {
        arriveM = Math.max(arriveM, Number(ov.orderM) + Math.max(1, Math.round((matDays + MAT_BUFFER_DAYS) / 30.44)));
      }
    }
    return { arriveM, landsDate, matDays };
  };
  const unitCost = {};
  const landRun = (orderM, arriveM, r, trigger, mix) => {
    rawInv = { ...rawInv, ...r.leftoverInv };
    for (const rows of Object.values(r.groups || {})) for (const row of rows) {
      if (row.perSku) { for (const x of Object.values(row.perSku)) if (x.inv_code) unitCost[x.inv_code] = Number(x.price ?? row.price) || 0; }
      else if (row.cost_code) unitCost[row.cost_code] = Number(row.price) || 0;
    }
    const carriedVal = Object.entries(rawInv).reduce((a, [k, q]) => a + Math.max(0, Number(q) || 0) * (unitCost[k] || 0), 0);
    arrivals[arriveM] = (arrivals[arriveM] || 0) + r.runTotal;
    runs.push({ orderM, arriveM, size: r.runTotal, cash: r.cash, perCan: r.runTotal ? r.consumed / r.runTotal : 0, groups: r.groups, trigger, mix, lines: linesIn(mix), carriedVal });
    biggestRun = Math.max(biggestRun, r.cash);
    lastOrderM = orderM;
  };

  const haveMix = run1Mix && Object.values(run1Mix).some((c) => Number(c) > 0);
  const size0 = sizeOverride(0);
  const firstMix = size0 ? (haveMix ? scaleMix(run1Mix, size0) : mixForCans(size0))
    : haveMix ? run1Mix : mixForCans(tierSizes.find((t) => t >= Math.max(demandSum(startMonth, startMonth + cov), 1)) || tierSizes[tierSizes.length - 1]);
  const r1 = price(rawInv, firstMix);
  if (!r1) return empty;
  {
    const adj = adjustedArrival(0, startMonth, r1.groups);
    landRun(startMonth, adj.arriveM, r1, null, firstMix);
    runs[0].landsDate = adj.landsDate;
    runs[0].matLeadDaysMax = adj.matDays;
  }

  for (let m = startMonth; m <= endMonth; m++) {
    const placeRun = (orderM, arriveM, floorNeed) => {
      const need = Math.max(demandSum(arriveM, arriveM + cov), floorNeed, 1);
      const ratio = ratioFor(runs.length), sizes = tierSizesFor(ratio);
      const top = sizes[sizes.length - 1];
      const size = sizeOverride(runs.length) || sizes.find((t) => t >= need) || (need > top ? Math.ceil(need / 1000) * 1000 : top);
      const mixR = mixForCans(size, ratio);
      const fwdCans = ahead > 0 ? Math.max(0, demandSum(arriveM, arriveM + ahead) - size) : 0;
      const r = price(rawInv, mixR, orderM, fwdCans);
      if (!r) return;
      const adj = adjustedArrival(runs.length, arriveM, r.groups);
      landRun(orderM, adj.arriveM, r, m, mixR);
      runs[runs.length - 1].breakBuys = breakLines(r);
      runs[runs.length - 1].landsDate = adj.landsDate;
      runs[runs.length - 1].matLeadDaysMax = adj.matDays;
      lastOrderM = m;
    };
    {
      const idx = runs.length;
      const ov = overrides[idx] || overrides[String(idx)] || {};
      if (ov.orderM != null && Number(ov.orderM) <= m) placeRun(Number(ov.orderM), Math.max(m, Number(ov.orderM) + lead), 0);
    }
    const avail = stock + (arrivals[m] || 0);
    const need = dmd(m);
    const served = Math.min(avail, need);
    if (need - served > 0.5) shortfallByMonth[m] = Math.round(need - served);
    stock = avail - served;
    const safety = demandSum(m + 1, m + 1 + lead);
    const arrivingSoon = Object.keys(arrivals).some((am) => Number(am) > m);
    if (stock < safety && !arrivingSoon && m - lastOrderM >= 1) placeRun(m, m + lead, safety);
    canInvByMonth[m] = Math.max(0, Math.round(stock));
  }

  const netMonths = (v) => Math.round((Number(terms[v]) || 0) / 30.44);
  const prodCashByMonth = {}, matCashByMonth = {}, copackCashByMonth = {}, rawMatInvByMonth = {};
  const cashZeroByMonth = {};
  const book = (map, m, amt) => { if (amt) map[m] = (map[m] || 0) + amt; };
  const prepayEvents = (amt, o, dl) =>
    (o === dl || depFrac >= 1) ? [[o, amt]] : depFrac <= 0 ? [[dl, amt]] : [[o, amt * depFrac], [dl, amt * (1 - depFrac)]];
  runs.forEach((run, i) => {
    const ov = overrides[i] || overrides[String(i)] || {};
    const effOrderM = ov.orderM != null ? Number(ov.orderM) : run.orderM;
    const buyM = effOrderM;
    run.buyM = buyM;
    run.effOrderM = effOrderM;
    run.buyOverridden = ov.orderM != null;
    run.orderOverridden = ov.orderM != null;
    run.sizeOverridden = sizeOverride(i) != null;
    run.lineOverridden = lineOverride(i) != null;
    run.payments = [];
    let matCash = 0;
    for (const [v, items] of Object.entries(run.groups)) {
      const amt = items.reduce((s, it) => s + (it.line || 0), 0);
      if (!amt) continue;
      const isCopack = v === coV;
      const o = effOrderM;
      const dl = isCopack ? run.arriveM : buyM;
      const nAll = vendorTermsFrom && effOrderM >= vendorTermsFrom.month ? Math.round((Number(vendorTermsFrom.days) || 0) / 30.44) : 0;
      const n = Math.max(netMonths(v), nAll);
      const events = n > 0 ? [[dl + n, amt]] : prepayEvents(amt, o, dl);
      for (const [m, a] of events) {
        book(prodCashByMonth, m, a);
        book(isCopack ? copackCashByMonth : matCashByMonth, m, a);
        run.payments.push({ vendor_id: v, amount: a, month: m, kind: isCopack ? "copack" : "materials" });
      }
      for (const [m, a] of prepayEvents(amt, o, dl)) book(cashZeroByMonth, m, a);
      if (!isCopack) matCash += amt;
    }
    run.matCash = matCash;
    for (let m = buyM; m < run.arriveM; m++) book(rawMatInvByMonth, m, matCash);
  });
  runs.forEach((run, i) => {
    const until = i + 1 < runs.length ? runs[i + 1].arriveM : endMonth + 1;
    for (let m = run.arriveM; m < until && m <= endMonth; m++) book(rawMatInvByMonth, m, run.carriedVal || 0);
  });

  let termsFloatPeak = 0;
  const termsFloatByMonth = {};
  {
    let cum = 0, cum0 = 0;
    const months = [...new Set([...Object.keys(prodCashByMonth), ...Object.keys(cashZeroByMonth)].map(Number))].sort((a, b) => a - b);
    for (const m of months) {
      cum += prodCashByMonth[m] || 0;
      cum0 += cashZeroByMonth[m] || 0;
      termsFloatPeak = Math.max(termsFloatPeak, cum0 - cum);
      termsFloatByMonth[m] = cum0 - cum;
    }
  }

  const matBuys = (() => {
    const byM = {};
    runs.forEach((run, i) => {
      if (!(run.matCash > 0)) return;
      const b = (byM[run.buyM] = byM[run.buyM] || { m: run.buyM, amount: 0, runs: [] });
      b.amount += run.matCash;
      b.runs.push(i + 1);
    });
    return Object.values(byM).sort((a, b) => a.m - b.m);
  })();

  const shortMonths = Object.keys(shortfallByMonth).map(Number).sort((a, b) => a - b);
  return {
    runs, prodCashByMonth, matCashByMonth, copackCashByMonth, rawMatInvByMonth, canInvByMonth,
    shortfallByMonth,
    shortfallTotal: shortMonths.reduce((a, m) => a + shortfallByMonth[m], 0),
    firstShortMonth: shortMonths.length ? shortMonths[0] : null,
    matBuys, termsFloatPeak, termsFloatByMonth,
    totalCash: runs.reduce((a, r) => a + r.cash, 0), runCount: runs.length, biggestRun,
  };
}
