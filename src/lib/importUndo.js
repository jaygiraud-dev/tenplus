
export function snapshotMonths(months) {
  const s = new Set();
  for (const m of months || []) { const n = Number(m); if (!n) continue; s.add(n); if (n > 1) s.add(n - 1); if (n < 36) s.add(n + 1); }
  return [...s].sort((a, b) => a - b);
}

export const RECEIPT_RESTORE_FIELDS = ["status", "matched_transaction_id", "currency", "amount_usd", "exchange_rate", "paid_from"];

export function receiptRestorePatch(snap, current) {
  if (!snap || !current) return null;
  const patch = {};
  for (const k of RECEIPT_RESTORE_FIELDS) {
    const a = snap[k] ?? null, b = current[k] ?? null;
    if (String(a) !== String(b)) patch[k] = a;
  }
  return Object.keys(patch).length ? patch : null;
}

export function rulesToDelete(snapRules, currentRules) {
  const had = new Set((snapRules || []).map((r) => r.id));
  return (currentRules || []).filter((r) => !had.has(r.id)).map((r) => r.id);
}
