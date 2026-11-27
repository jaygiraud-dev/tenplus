
export const DUP_WINDOW_DAYS = 7;
export const DUP_AMOUNT_TOLERANCE = 0.02;

export const normNumber = (n) => String(n || "").replace(/^#+/, "").trim().toLowerCase();

const dayMs = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);

export function windowOf(date, days = DUP_WINDOW_DAYS) {
  const t = dayMs(date);
  if (!Number.isFinite(t)) return null;
  const f = (ms) => new Date(ms).toISOString().slice(0, 10);
  return { lo: f(t - days * 86400000), hi: f(t + days * 86400000) };
}

export const likeEscape = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

export function duplicateReason(row, doc) {
  if (!row || !doc) return null;
  const num = normNumber(doc.invoice_number);
  if (num && normNumber(row.invoice_number) === num) return "number";
  const amt = parseFloat(doc.amount);
  const w = windowOf(doc.date);
  if (!w || !Number.isFinite(amt) || !row.date) return null;
  const d = String(row.date).slice(0, 10);
  if (d < w.lo || d > w.hi) return null;
  return Math.abs(parseFloat(row.amount) - amt) < DUP_AMOUNT_TOLERANCE ? "amount" : null;
}

export function pickDuplicates(rows, doc) {
  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    if (!r || seen.has(r.id)) continue;
    const reason = duplicateReason(r, doc);
    if (!reason) continue;
    seen.add(r.id);
    out.push({ ...r, reason });
  }
  return out;
}

export async function findDuplicateReceipts(supabase, doc, select = "id, date, vendor, amount, invoice_number") {
  const vendor = String(doc?.vendor || "").trim();
  const amt = parseFloat(doc?.amount);
  const w = windowOf(doc?.date);
  if (!vendor || !Number.isFinite(amt) || !w) return [];
  const like = `%${likeEscape(vendor.slice(0, 20))}%`;
  const num = normNumber(doc.invoice_number);
  const byAmount = supabase.from("receipts").select(select)
    .ilike("vendor", like)
    .gte("date", w.lo).lte("date", w.hi)
    .gte("amount", amt - DUP_AMOUNT_TOLERANCE).lte("amount", amt + DUP_AMOUNT_TOLERANCE)
    .limit(5);
  const byNumber = num
    ? supabase.from("receipts").select(select).ilike("vendor", like).ilike("invoice_number", likeEscape(num)).limit(5)
    : Promise.resolve({ data: [] });
  const [a, n] = await Promise.all([byAmount, byNumber]);
  return pickDuplicates([...(n.data || []), ...(a.data || [])], doc);
}

export function duplicateLine(d) {
  const amt = Number.isFinite(parseFloat(d.amount)) ? ` · $${parseFloat(d.amount).toFixed(2)}` : "";
  const num = d.invoice_number ? ` · #${d.invoice_number}` : "";
  return `${d.date} · ${d.vendor}${amt}${num}${d.reason === "number" ? " · same number" : ""}`;
}
