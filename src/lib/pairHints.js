
const DAY = 86400000;
const STOP = new Set(["the", "inc", "llc", "ltd", "com", "www", "pos", "purchase", "visa", "debit", "card", "payment", "online", "usd", "cad", "co", "corp", "company"]);
const tokens = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w)));

const vendorOverlap = (vendor, description) => {
  const v = tokens(vendor), d = tokens(description);
  const glued = String(description || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const w of v) {
    if (d.has(w)) return true;
    if (w.length >= 4 && glued.includes(w)) return true;
  }
  return false;
};

export function pairScore(receipt, line) {
  const reasons = [];
  let score = 0;
  const rAmt = Math.abs(Number(receipt?.amount) || 0);
  const lAmt = Math.abs(Number(line?.amount) || 0);
  const rCur = String(receipt?.currency || "USD").toUpperCase();
  const lCur = String(line?.booked_currency || "CAD").toUpperCase();
  if (rAmt > 0 && lAmt > 0) {
    if (rCur === lCur && Math.abs(rAmt - lAmt) <= Math.max(0.01, rAmt * 0.005)) { score += 3; reasons.push("same amount"); }
    else if (rCur !== lCur && Math.abs(rAmt - lAmt) < 0.01) { score += 2; reasons.push(`same number, ${rCur} vs ${lCur}`); }
    else if (rCur !== lCur && receipt.amount_usd && line.amount_usd
      && Math.abs(Math.abs(receipt.amount_usd) - Math.abs(line.amount_usd)) <= Math.max(0.5, Math.abs(receipt.amount_usd) * 0.04)) { score += 2; reasons.push("same amount in USD"); }
  }
  if (receipt?.date && line?.date) {
    const d = Math.round((new Date(line.date + "T00:00:00") - new Date(receipt.date + "T00:00:00")) / DAY);
    if (d >= -5 && d <= 7) { score += 2; reasons.push(d === 0 ? "same day" : `${Math.abs(d)}d apart`); }
  }
  if (vendorOverlap(receipt?.vendor, line?.description || line?.vendor)) { score += 1; reasons.push("vendor name"); }
  return { score, level: score >= 5 ? "likely" : score >= 3 ? "possible" : null, reasons };
}

export function rankFor(picked, candidates, scoreOf) {
  return candidates
    .map((c, i) => ({ c, i, hint: scoreOf(picked, c) }))
    .sort((a, b) => b.hint.score - a.hint.score || a.i - b.i);
}
