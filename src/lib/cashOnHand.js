
export const MODEL_EPOCH_YEAR = 2026;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const monthLabel = (m) => {
  const i = Math.max(1, Math.round(m)) - 1;
  return MONTHS[i % 12] + " " + (MODEL_EPOCH_YEAR + Math.floor(i / 12));
};

export const monthOfDate = (iso) => {
  if (!iso) return null;
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (isNaN(d)) return null;
  return (d.getFullYear() - MODEL_EPOCH_YEAR) * 12 + d.getMonth() + 1;
};
export const firstOfMonth = (m) => {
  const i = Math.max(1, Math.round(m)) - 1;
  return `${MODEL_EPOCH_YEAR + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`;
};

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function forecastOpening(readings) {
  const rows = (readings || []).filter((r) => r && r.as_of && r.amount != null && Number.isFinite(Number(r.amount)));
  if (!rows.length) return null;
  const r = rows.reduce((a, b) => (String(b.as_of) > String(a.as_of) ? b : a));
  const m = monthOfDate(String(r.as_of).slice(0, 10));
  if (m == null) return null;
  const d = new Date(String(r.as_of).slice(0, 10) + "T00:00:00");
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return { month: d.getDate() > last - 7 ? m + 1 : m, balance: Number(r.amount), asOf: String(r.as_of).slice(0, 10) };
}


export const FUNDING_KINDS = {
  contribution: { label: "Founder / investor contribution", short: "Contribution", equity: true,
    help: "Paid-in equity. Debit cash, credit contributed capital. No repayment obligation." },
  loan:         { label: "Loan or promissory note", short: "Loan", equity: false,
    help: "A liability, not equity. Debit cash, credit notes payable — and it has to be repaid." },
};

export function normReadings(rows) {
  const byMonth = new Map();
  for (const r of rows || []) {
    const m = Math.round(Number(r?.model_month));
    if (!Number.isFinite(m) || m < 1) continue;
    if (r?.amount == null || !Number.isFinite(Number(r.amount))) continue;
    const kind = FUNDING_KINDS[r.funding_kind] ? r.funding_kind : null;
    byMonth.set(m, {
      ...r,
      model_month: m,
      amount: num(r.amount),
      funding_kind: kind,
      funding_amount: kind ? num(r.funding_amount) : null,
      as_of: r.as_of || firstOfMonth(m),
    });
  }
  return [...byMonth.values()].sort((a, b) => a.model_month - b.model_month);
}

export function derive(rows) {
  const readings = normReadings(rows);
  const anchors = {};
  let contributed = 0, notesPayable = 0;
  for (const r of readings) {
    anchors[r.model_month] = r.amount;
    if (r.funding_kind === "contribution") contributed += num(r.funding_amount);
    if (r.funding_kind === "loan") notesPayable += num(r.funding_amount);
  }
  const latest = readings.length ? readings[readings.length - 1] : null;
  return {
    readings, anchors, latest,
    cash: latest ? latest.amount : 0,
    contributed, notesPayable,
    fundingIn: contributed + notesPayable,
  };
}

export function planDrift({ readings = [], startCash = null, startMonth = null, tolerance = 1 } = {}) {
  if (startCash == null || startMonth == null) return null;
  const list = normReadings(readings).filter((r) => r.model_month <= startMonth);
  if (!list.length) return null;
  const basis = list[list.length - 1];
  const delta = Math.round(num(startCash) - basis.amount);
  return {
    basis, startCash: num(startCash), startMonth,
    delta,
    drifted: Math.abs(delta) > tolerance,
    direction: delta > 0 ? "optimistic" : delta < 0 ? "conservative" : "matched",
  };
}

export function syncPlan(rows) {
  const d = derive(rows);
  return {
    anchors: Object.entries(d.anchors).map(([m, balance]) => ({ model_month: Number(m), balance })),
    cashPosition: d.latest ? { amount: d.latest.amount, as_of: d.latest.as_of } : { amount: 0, as_of: null },
    settings: [],
  };
}

export function impliedBurn(readings) {
  const list = normReadings(readings);
  if (list.length < 2) return null;
  const a = list[list.length - 2], b = list[list.length - 1];
  const months = b.model_month - a.model_month;
  if (months <= 0) return null;
  const funded = num(b.funding_amount);
  const net = b.amount - a.amount - funded;
  return { from: a, to: b, months, net, perMonth: Math.round(net / months) };
}
