export const SIGNED_DRIVERS = new Set(["startCash", "adGrowthPct", "kavaBarRampPct", "clubRampPct"]);
export const driverNum = (k, v) => { const n = Number(v) || 0; return SIGNED_DRIVERS.has(k) ? n : Math.max(0, n); };
export const driverMin = (k) => (SIGNED_DRIVERS.has(k) ? undefined : 0);
