export const SIGNED_DRIVERS = new Set(["startCash", "adGrowthPct", "kavaBarRampPct", "clubRampPct"]);
export const driverNum = (k, v) => { const n = Number(v) || 0; return SIGNED_DRIVERS.has(k) ? n : Math.max(0, n); };
export const driverMin = (k) => (SIGNED_DRIVERS.has(k) || MONTH_DRIVERS.has(k) ? undefined : 0);

export const MONTH_DRIVERS = new Set(["startMonth", "adStartMonth", "chShopifyStart", "chTiktokStart", "chAmazonStart", "creatorStartMonth", "kavaBarStartMonth", "vendorNetFromMonth", "bestCostFromMonth", "travelFromMonth", "adCapLaterFrom", "creatorsRampFrom", "creatorsRampEnd", "casesRampFrom", "casesRampEnd"]);
export const OFF_AT_ZERO = new Set(["vendorNetFromMonth", "bestCostFromMonth", "travelFromMonth", "adCapLaterFrom", "creatorsRampFrom", "creatorsRampEnd", "casesRampFrom", "casesRampEnd"]);
export const GE_MONTH_SHIFT = 12;
export const shownMonth = (k, v) => {
  if (!MONTH_DRIVERS.has(k) || v === "" || v == null) return v ?? "";
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (OFF_AT_ZERO.has(k) && n <= 0) return "";
  return n - GE_MONTH_SHIFT;
};
export const storedMonth = (k, typed) => {
  if (!MONTH_DRIVERS.has(k)) return typed;
  if (typed === "" || typed == null) return OFF_AT_ZERO.has(k) ? 0 : "";
  const n = Number(typed);
  return Number.isFinite(n) ? n + GE_MONTH_SHIFT : typed;
};

export function doorSignings(m, { base = 0, start = 1, growthPct = 0, halfLife = 0, cap = 0, flatMonths = 0 } = {}) {
  if (!(m >= start) || !(base > 0)) return 0;
  let n = base;
  const flat = Math.max(1, Math.round(flatMonths) || 0);
  for (let j = flat; j <= m - start; j++) {
    const t = j - flat;
    const g = growthPct * (halfLife > 0 ? Math.pow(0.5, t / halfLife) : 1);
    n *= Math.max(0, 1 + g / 100);
    if (cap > 0 && n >= cap) return cap;
    if (n > 1e9) return n;
  }
  return cap > 0 ? Math.min(n, cap) : n;
}

export const DATE_DRIVERS = new Set(["vendorNetFromMonth", "bestCostFromMonth", "travelFromMonth", "adCapLaterFrom", "creatorsRampFrom", "creatorsRampEnd", "casesRampFrom", "casesRampEnd"]);
export const monthIso = (m) => {
  const n = Math.round(Number(m));
  if (!(n > 0)) return "";
  return `${2026 + Math.floor((n - 1) / 12)}-${String(((n - 1) % 12) + 1).padStart(2, "0")}`;
};
export const modelMonthOf = (iso) => {
  const x = /^(\d{4})-(\d{2})$/.exec(String(iso || ""));
  if (!x) return 0;
  const m = (Number(x[1]) - 2026) * 12 + Number(x[2]);
  return m > 0 ? m : 0;
};
