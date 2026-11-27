
const SUFFIX = /\s+\b(inc|llc|ltd|pbc|pte|pty|opco|co|corp|incorporated|plc|gmbh|sa|srl|sro|labs)\b/gi;

export function canonVendor(name) {
  if (!name) return "";
  return name
    .toLowerCase()
    .replace(/\s*\(.*\)\s*$/, "")
    .replace(/[.,]/g, "")
    .replace(SUFFIX, "")
    .replace(/\s+/g, " ")
    .trim();
}

const monthIndex = (d) => { const x = new Date(d); return x.getUTCFullYear() * 12 + x.getUTCMonth(); };
const usd = (r) => Number(r.amount_usd ?? r.amount) || 0;

export function vendorMonthlyCosts(receipts, { minMonths = 2, nowMonthIndex = null } = {}) {
  const groups = {};
  for (const r of receipts || []) {
    const canon = canonVendor(r.vendor);
    if (!canon || !r.date) continue;
    const g = (groups[canon] ||= { vendor: r.vendor, canon, months: new Set(), total: 0, first: r.date, last: r.date });
    g.months.add(monthIndex(r.date));
    g.total += usd(r);
    if (r.date < g.first) g.first = r.date;
    if (r.date > g.last) g.last = r.date;
    if (r.vendor && r.vendor.length < g.vendor.length) g.vendor = r.vendor;
  }
  return Object.values(groups)
    .map((g) => {
      const idxs = [...g.months];
      const monthsSeen = idxs.length;
      const span = Math.max(...idxs) - Math.min(...idxs) + 1;
      const lastIdx = Math.max(...idxs);
      return {
        vendor: g.vendor,
        canon: g.canon,
        monthsSeen,
        span,
        total: g.total,
        avgActive: g.total / monthsSeen,
        runRate: g.total / span,
        first: g.first,
        last: g.last,
        recurring: monthsSeen >= minMonths,
        stale: nowMonthIndex != null && lastIdx < nowMonthIndex - 1,
      };
    })
    .sort((a, b) => b.runRate - a.runRate);
}

const SOFTWARE_RE = /software|saas|subscription/i;

export function softwareRunRate(receipts, { nowMonthIndex = null } = {}) {
  const soft = (receipts || []).filter((r) => SOFTWARE_RE.test(r.category || ""));
  const vendors = vendorMonthlyCosts(soft, { nowMonthIndex });
  const recurring = vendors.filter((v) => v.recurring && !v.stale);
  const oneOff = vendors.filter((v) => !v.recurring);
  const stale = vendors.filter((v) => v.recurring && v.stale);
  const monthly = recurring.reduce((s, v) => s + v.runRate, 0);
  return { monthly, recurring, oneOff, stale, vendors };
}

export function monthIndexOf(d = new Date()) { return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
