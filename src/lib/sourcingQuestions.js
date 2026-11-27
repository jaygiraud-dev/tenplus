
export const STATUSES = [
  { key: "open", label: "Open", tone: "rose" },
  { key: "asked", label: "Asked", tone: "amber" },
  { key: "answered", label: "Answered", tone: "teal" },
  { key: "decided", label: "Decided", tone: null },
  { key: "parked", label: "Parked", tone: null },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.key, s]));
export const VIA = ["show", "email", "call", "sample", "chat", "other"];
export const UNITS = ["kg", "lb", "g", "oz", "gal", "L", "pail", "each"];
const PER_KG = { kg: 1, g: 1000, lb: 2.20462, oz: 35.274 };

export function perKg(price, unit, line = null) {
  const p = Number(price);
  if (!(p > 0) || !unit) return null;
  const u = String(unit).trim().toLowerCase();
  if (PER_KG[u]) return p * PER_KG[u];
  if (line && String(line.purchase_unit || "").toLowerCase() === u && Number(line.unit_grams) > 0) return (p / Number(line.unit_grams)) * 1000;
  return null;
}

export function currentPerKg(line, prices = []) {
  if (!line) return null;
  const tiers = (prices || []).filter((p) => p.product_code === line.cost_code && (!line.vendor_id || p.vendor_id === line.vendor_id))
    .sort((a, b) => (Number(a.min_qty) || 0) - (Number(b.min_qty) || 0));
  const g = Number(line.unit_grams) || (String(line.purchase_unit || "kg").toLowerCase() === "kg" ? 1000 : 0);
  if (tiers.length && g > 0) return (Number(tiers[0].price_per_unit) / g) * 1000;
  const per100 = Number(line.cost_per_100g), g100 = Number(line.grams_per_100g);
  return per100 > 0 && g100 > 0 ? (per100 / g100) * 1000 : null;
}

export const linesFor = (q, bom = []) => (bom || []).filter((b) => q?.cost_code && b.cost_code === q.cost_code && (!q.sku_id || b.sku_id === q.sku_id));

export function canImpact(answer, q, bom = [], prices = []) {
  const out = [];
  for (const line of linesFor(q, bom)) {
    const quoted = perKg(answer?.price, answer?.unit, line);
    const cur = currentPerKg(line, prices);
    const g = Number(line.grams_per_can) || 0;
    if (quoted == null || !(g > 0)) continue;
    const now = cur != null ? (g / 1000) * cur : null;
    const then = (g / 1000) * quoted;
    out.push({ sku_id: line.sku_id, sku_name: line.sku_name || line.sku_id, gPerCan: g, now, then, delta: now != null ? then - now : null });
  }
  return out;
}

export function centsText(d) {
  if (d == null || !isFinite(d)) return "";
  const c = Math.round(d * 1000) / 10;
  if (Math.abs(c) < 0.05) return "same cost/can";
  return `${c > 0 ? "+" : "−"}${Math.abs(c).toFixed(1)}¢/can`;
}

export function sortQuestions(qs = []) {
  const rank = { open: 0, asked: 1, answered: 2, decided: 3, parked: 4 };
  return [...qs].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || (a.sort_order || 0) - (b.sort_order || 0) || (a.num || 0) - (b.num || 0));
}

export function counts(qs = []) {
  const c = Object.fromEntries(STATUSES.map((s) => [s.key, 0]));
  for (const q of qs) if (c[q.status] != null) c[q.status]++;
  return c;
}

export function currentEvent(events = [], qs = [], today = new Date()) {
  const used = new Set((qs || []).map((q) => q.event_id).filter(Boolean));
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  const day = (s) => new Date(String(s).slice(0, 10) + "T00:00:00").getTime();
  const withQ = (events || []).filter((e) => used.has(e.id));
  const upcoming = withQ.filter((e) => day(e.end_date || e.event_date) >= t.getTime() - 86400000).sort((a, b) => day(a.event_date) - day(b.event_date));
  return upcoming[0] || withQ.sort((a, b) => day(b.event_date) - day(a.event_date))[0] || null;
}

export const whomText = (ask = []) => (ask || []).map((a) => [a.name, a.booth ? `#${a.booth}` : null].filter(Boolean).join(" ")).join(" · ");

export function numbersText(a) {
  return [
    Number(a?.price) > 0 ? `$${Number(a.price).toLocaleString(undefined, { maximumFractionDigits: 4 })}${a.unit ? `/${a.unit}` : ""}` : null,
    a?.moq ? `MOQ ${a.moq}` : null,
    a?.lead_days != null && a.lead_days !== "" ? `${a.lead_days} d lead` : null,
  ].filter(Boolean).join(" · ");
}
