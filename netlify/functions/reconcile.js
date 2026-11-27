
const { cardNumbers, cardHasNumber } = require("../../src/lib/cardNumbers.js");

const DATE_WINDOW_BEFORE = 5;
const DATE_WINDOW_AFTER  = 10;
const INVOICE_WINDOW_AFTER = 45;
const LATE_PAY_DAYS = 45;
const RATE_VAR           = 0.04;
const FEE_CEIL           = 0.04;
const EXPECTED_FEE       = 0.025;
const TIP_CEIL           = 0.25;
const VENDOR_MIN         = 0.70;
const SAME_CCY_TOL_ABS   = 0.02;
const SAME_CCY_TOL_PCT   = 0.005;
const TIE_GAP            = 0.05;
const W_VENDOR = 0.40, W_AMOUNT = 0.35, W_DATE = 0.15, W_LAST4 = 0.10;

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  if (event.httpMethod !== "POST")    return { statusCode: 405, headers: cors(), body: "Method not allowed" };

  let payload;
  try { payload = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }

  const bankTransactions = Array.isArray(payload.bankTransactions) ? payload.bankTransactions : [];
  const receipts         = Array.isArray(payload.receipts) ? payload.receipts : [];
  const cards            = Array.isArray(payload.cards) ? payload.cards : [];
  const cardById = new Map(cards.map((c) => [c.id, c]));

  const txns = bankTransactions.map((t) => {
    const card = t.source_account_id ? cardById.get(t.source_account_id) : null;
    const booked = (t.booked_currency || card?.home_currency || "USD").toUpperCase();
    return { ...t, booked_currency: booked, _last4: card?.last4 || null, _numbers: cardNumbers(card) };
  });

  const pairsNeeded = new Set();
  for (const t of txns) {
    for (const r of receipts) {
      const rc = (r.currency || "USD").toUpperCase();
      if (rc !== t.booked_currency) pairsNeeded.add(`${rc}|${t.booked_currency}`);
    }
  }
  const pairRates = new Map();
  await Promise.all([...pairsNeeded].map(async (pair) => {
    const [from, to] = pair.split("|");
    const rate = await fetchFx(from, to, null);
    pairRates.set(pair, rate);
  }));
  const fxCache = { get: (k) => { const [from, to] = k.split("|"); return pairRates.get(`${from}|${to}`) || null; } };

  const claimed = new Set();
  const results = [];

  for (const t of txns) {
    const txAmt = Math.abs(parseFloat(t.amount)) || 0;
    const txDate = new Date(t.date).getTime();
    const txNormVendor = normalizeVendor(t.description);

    const cands = [];
    let nearMiss = null;
    const noteMiss = (r, vScore, dayGap, reason) => {
      if (!nearMiss || vScore > nearMiss.vScore) {
        nearMiss = { vendor: r.vendor, vScore: Math.round(vScore * 100) / 100, dayGap: Math.round(dayGap * 10) / 10, rAmt: r.amount, rCur: r.currency, reason };
      }
    };
    const rejected = Array.isArray(t.rejected_receipt_ids) ? t.rejected_receipt_ids : [];
    for (const r of receipts) {
      if (claimed.has(r.id)) continue;
      if (rejected.includes(r.id)) continue;
      const rDate = new Date(r.date).getTime();
      const dayGap = (txDate - rDate) / 86400000;
      const rNormEarly = normalizeVendor(r.vendor || "");
      let vScoreEarly = vendorScore(txNormVendor, rNormEarly);
      const invNum = String(r.invoice_number || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
      const descFlat = String(t.description || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
      const invoiceHit = invNum.length >= 5 && descFlat.includes(invNum);
      if (invoiceHit) vScoreEarly = 1;
      const windowAfter = (r.type === "invoice" || r.type === "quote") ? INVOICE_WINDOW_AFTER : DATE_WINDOW_AFTER;
      const outsideWindow = dayGap < -DATE_WINDOW_BEFORE || dayGap > windowAfter;
      if (outsideWindow && (dayGap < -DATE_WINDOW_BEFORE || dayGap > LATE_PAY_DAYS || vScoreEarly < 0.9)) { noteMiss(r, vScoreEarly, dayGap, "date_window"); continue; }
      if (r.card_last4 && t._numbers.length && !cardHasNumber({ last4: t._last4, former_last4: t._numbers }, r.card_last4)) { noteMiss(r, vScoreEarly, dayGap, `card ${r.card_last4} ≠ ${t._last4}`); continue; }
      const vScore = vScoreEarly;
      if (vScore < VENDOR_MIN) { noteMiss(r, vScore, dayGap, "vendor_score"); continue; }

      const rAmt = Math.abs(parseFloat(r.amount)) || 0;
      const rCur = (r.currency || "USD").toUpperCase();
      const sameCur = rCur === t.booked_currency;

      const unknownCcy = !t.source_account_id;
      const ocrDefaultedUsd = rCur === "USD" && t.booked_currency !== "USD" && rAmt > 0 && (() => {
        const diff = Math.abs(rAmt - txAmt);
        return diff <= Math.max(SAME_CCY_TOL_ABS, SAME_CCY_TOL_PCT * rAmt) || (txAmt > rAmt && txAmt <= rAmt * (1 + TIP_CEIL));
      })();
      const effectiveSameCur = sameCur || ocrDefaultedUsd || (unknownCcy && rAmt > 0 && (() => {
        const diff = Math.abs(rAmt - txAmt);
        return diff <= Math.max(SAME_CCY_TOL_ABS, SAME_CCY_TOL_PCT * rAmt) || (txAmt > rAmt && txAmt <= rAmt * (1 + TIP_CEIL));
      })());

      let amountOk = false, amountFit = 0, fxInfo = null;
      const origAmt = Math.abs(parseFloat(t.original_amount)) || 0;
      const origCur = (t.original_currency || "").toUpperCase();
      const nearlyEqual = (a, b) => Math.abs(a - b) <= 0.01;
      if (origAmt > 0 && rAmt > 0 && nearlyEqual(rAmt, origAmt)) {
        amountOk = true; amountFit = 1;
        fxInfo = { rCur: origCur || rCur, txCur: t.booked_currency, mid: null, implied: txAmt / rAmt, effectiveFxRate: txAmt / rAmt, original: true };
      } else if (!sameCur && rAmt > 0 && nearlyEqual(rAmt, txAmt)) {
        amountOk = true; amountFit = 1 - Math.abs(rAmt - txAmt) / Math.max(rAmt, 1);
      } else if (effectiveSameCur) {
        const diff = Math.abs(rAmt - txAmt);
        const tol  = Math.max(SAME_CCY_TOL_ABS, SAME_CCY_TOL_PCT * rAmt);
        amountOk = diff <= tol || (txAmt > rAmt && txAmt <= rAmt * (1 + TIP_CEIL));
        amountFit = amountOk ? 1 - Math.min(diff / Math.max(rAmt, 1), 1) : 0;
      } else {
        const mid = fxCache.get(`${rCur}|${t.booked_currency}|${t.date}`);
        if (rAmt > 0) {
          const implied = txAmt / rAmt;
          if (mid) {
            const lower = mid * (1 - RATE_VAR);
            const upper = mid * (1 + RATE_VAR + FEE_CEIL);
            amountOk = implied >= lower && implied <= upper;
            const center = mid * (1 + EXPECTED_FEE);
            amountFit = amountOk ? Math.max(0, 1 - Math.abs(implied - center) / mid) : 0;
            fxInfo = { rCur, txCur: t.booked_currency, mid, implied, effectiveFxRate: implied };
          } else {
            const pair = `${rCur}-${t.booked_currency}`;
            const fallbackRanges = {
              "USD-CAD": [1.30, 1.50], "CAD-USD": [0.67, 0.77],
              "EUR-CAD": [1.40, 1.60], "EUR-USD": [1.02, 1.15],
            };
            const range = fallbackRanges[pair];
            if (range) {
              amountOk = implied >= range[0] && implied <= range[1];
              amountFit = amountOk ? 0.6 : 0;
              fxInfo = { rCur, txCur: t.booked_currency, mid: null, implied, effectiveFxRate: implied };
            }
          }
        }
      }
      if (!amountOk) { noteMiss(r, vScore, dayGap, `amount (tx=${txAmt} ${t.booked_currency} vs r=${rAmt} ${rCur})`); continue; }
      if (outsideWindow && amountFit < 0.99) { noteMiss(r, vScore, dayGap, "date_window (amount not exact)"); continue; }

      const dateCloseness = Math.max(0, 1 - Math.abs(dayGap) / Math.max(windowAfter, DATE_WINDOW_BEFORE));
      const last4Match = (r.card_last4 && cardHasNumber({ last4: t._last4, former_last4: t._numbers }, r.card_last4)) ? 1 : 0;
      const score = W_VENDOR * vScore + W_AMOUNT * amountFit + W_DATE * dateCloseness + W_LAST4 * last4Match;
      const tipFlag = sameCur && txAmt > rAmt + Math.max(SAME_CCY_TOL_ABS, SAME_CCY_TOL_PCT * rAmt);

      cands.push({ r, score: invoiceHit ? score + 0.5 : score, vScore, amountFit, dateCloseness, last4Match, dayGap, fxInfo, tipFlag, sameCur, unknownCcy, invoiceHit });
    }

    cands.sort((a, b) => b.score - a.score);
    const best = cands[0] || null;
    const next = cands[1] || null;
    const ambiguous = best && next && (best.score - next.score) / (best.score || 1) < TIE_GAP;

    let confidence = null, status = "no_receipt", match = null, dateDiff = null, amountDiff = null, fxInfo = null, tipFlag = false;
    if (best && !ambiguous) {
      match = best.r;
      dateDiff = Math.abs(best.dayGap);
      amountDiff = best.sameCur ? Math.abs(Math.abs(parseFloat(best.r.amount)) - txAmt) : null;
      fxInfo = best.fxInfo;
      tipFlag = best.tipFlag;
      const tightAmount = (best.fxInfo?.original || best.invoiceHit) ? true : (best.sameCur || best.unknownCcy) ? amountDiff <= SAME_CCY_TOL_ABS : best.amountFit >= 0.99;
      if (best.vScore >= 0.9 && tightAmount) confidence = "high";
      else if (best.vScore >= 0.7 && best.amountFit >= 0.85) confidence = "medium";
      else confidence = "low";
      if (confidence === "high" || confidence === "medium") {
        status = "matched";
        claimed.add(best.r.id);
      } else {
        match = null;
      }
    } else if (ambiguous) {
      status = "ambiguous";
    }

    results.push({ transaction: t, match, confidence, status, dateDiff, amountDiff, fxInfo, tipFlag, nearMiss: status === "no_receipt" ? nearMiss : null });
  }

  const orphanReceipts = receipts.filter((r) => !claimed.has(r.id));

  const summary = {
    total: bankTransactions.length,
    matched:    results.filter((r) => r.status === "matched").length,
    high:       results.filter((r) => r.confidence === "high").length,
    medium:     results.filter((r) => r.confidence === "medium").length,
    ambiguous:  results.filter((r) => r.status === "ambiguous").length,
    no_receipt: results.filter((r) => r.status === "no_receipt").length,
    orphan_receipts: orphanReceipts.length,
  };

  return resp(200, { results, orphanReceipts, summary });
};

function normalizeVendor(s) {
  if (!s) return new Set();
  const cleaned = String(s)
    .toUpperCase()
    .replace(/\bSQ\s*\*/g, " ")
    .replace(/\bTST\s*\*/g, " ")
    .replace(/\bPAYPAL\s*\*/g, " ")
    .replace(/\bSP\s+/g, " ")
    .replace(/HTTPS?:\/\/\S+/g, " ")
    .replace(/WWW\.|\.COM|\.CA|\.ORG|\.NET|\.IO/g, " ")
    .replace(/:\s*APPROVED\b.*/g, " ")
    .replace(/\bAPPROVED\b.*?\b(PURCHASE|PAYMENT|SHOPPING|GROCERY|BUSINESS)\b/g, " ")
    .replace(/\b(APPROVED|PURCHASE|PAYMENT|SHOPPING|GROCERY|BUSINESS)\b/g, " ")
    .replace(/\b(INC|LLC|LTD|PBC|CORP|CO|PTE|GMBH|HOLDINGS|GROUP)\b\.?/g, " ")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/([A-Z])(\d)/g, "$1 $2").replace(/(\d)([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  return new Set(cleaned.split(" ").filter((w) => w.length >= 2 && !/^\d+$/.test(w)));
}

function vendorScore(a, b) {
  if (!a.size || !b.size) return 0;
  const prefixOf = (w, set) => { for (const x of set) if (x !== w && ((w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x)))) return true; return false; };
  let inter = 0;
  for (const w of a) if (b.has(w) || prefixOf(w, b)) inter++;
  const union = a.size + b.size - inter;
  if (!union) return 0;
  const containment = inter / Math.min(a.size, b.size);
  const jaccard = inter / union;
  let score = Math.max(jaccard, containment * 0.95);
  if (score < 0.9) {
    const glued = (x, y) => {
      const ys = [...y];
      for (const t of x) if (t.length >= 6 && !/^\d+$/.test(t)) {
        for (let i = 0; i < ys.length; i++) {
          let run = "";
          for (let j = i; j < ys.length; j++) { run += ys[j]; if (run === t) return true; if (!t.startsWith(run)) break; }
        }
      }
      return false;
    };
    if (glued(a, b) || glued(b, a)) score = Math.max(score, 0.92);
  }
  return score;
}

async function fetchFx(from, to, date) {
  if (from === to) return 1;
  try {
    const base = process.env.URL || process.env.DEPLOY_PRIME_URL || "https://tenplus-gtm.netlify.app";
    const r = await fetch(`${base}/.netlify/functions/fx-rate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, date: date || new Date().toISOString().slice(0, 10) }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.rate || null;
  } catch { return null; }
}

const cors = () => ({
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
});

const resp = (statusCode, body) => ({ statusCode, headers: cors(), body: JSON.stringify(body) });
