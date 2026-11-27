
export const SELLING = {
  processingPct: 0.029,
  processingPerOrder: 0.30,
  returnsPct: 0.02,
  pickPackPerOrder: 1.25,
  threePLMonthly: 105,
};

export function sellingCashCost({
  revenue = 0, sixPacks = 0, twelvePacks = 0,
  out6 = 0, ful6 = 0, out12 = 0, ful12 = 0,
} = {}) {
  const orders = sixPacks + twelvePacks;
  const processing = revenue * SELLING.processingPct + orders * SELLING.processingPerOrder;
  const returns = revenue * SELLING.returnsPct;
  const outbound = sixPacks * out6 + twelvePacks * out12;
  const fulfil = sixPacks * ful6 + twelvePacks * ful12;
  return { processing, returns, outbound, fulfil, total: processing + returns + outbound + fulfil };
}

export function rollForward({ fromMonth, toMonth, startBalance = 0, anchorAt, netFlowFor } = {}) {
  const start = {}, end = {};
  let cash = Number(startBalance) || 0;
  for (let m = fromMonth; m <= toMonth; m++) {
    if (anchorAt) { const a = anchorAt(m); if (a != null) cash = Number(a); }
    start[m] = Math.round(cash);
    cash += Number(netFlowFor ? netFlowFor(m) : 0) || 0;
    end[m] = Math.round(cash);
  }
  return { start, end };
}

export function firstBelow(endByMonth, threshold, fromMonth, toMonth) {
  const get = Array.isArray(endByMonth) ? (m) => endByMonth[m - fromMonth]?.ending ?? endByMonth[m - fromMonth] : (m) => endByMonth[m];
  for (let m = fromMonth; m <= toMonth; m++) {
    const v = get(m);
    if (v != null && v < threshold) return m;
  }
  return null;
}
