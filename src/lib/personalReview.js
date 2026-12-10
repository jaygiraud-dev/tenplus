import { normalizeText, categorize } from "./categorize.js";

const OFF = new Set(["Ignore", "Personal", "Transfer"]);
export const BUSINESS_CARD_CATEGORY = /software|advertis|marketing|shipping|courier|postal|freight|office|stationery|printing|professional|legal|account|consult|telecom|internet|computer|airline|air carrier|lodging|hotel|parking|taxi|ride share|transport|trade show|conference|wholesale|packaging/i;
const cents = (n) => Math.round((parseFloat(n) || 0) * 100);

export const lineKey = (date, description, amount) =>
  `${date}|${(description || "").trim().toUpperCase()}|${(parseFloat(amount) || 0).toFixed(2)}`;

export function rawLast4(raw) {
  const cells = Object.values(raw || {}).map((v) => String(v ?? "").trim()).filter(Boolean);
  for (let i = cells.length - 1; i >= 0; i--) {
    const m = /(\d{4})\D*$/.exec(cells[i]);
    if (m && !/^\d{4}-\d{2}-\d{2}$/.test(cells[i]) && !/[./]\d{2,4}$/.test(cells[i])) return m[1];
  }
  return "";
}

const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
const near = (a, b, lo, hi) => { const x = (dayMs(b) - dayMs(a)) / 86400000; return x >= lo && x <= hi; };

function receiptFor(row, receipts) {
  for (const r of receipts || []) {
    if (!r.date || !row.date) continue;
    if (!near(r.date, row.date, -7, 7)) continue;
    const amounts = [r.amount, r.amount_usd].filter((x) => x != null).map(cents);
    const want = [row.amount, row.original_amount].filter((x) => x != null).map(cents);
    if (amounts.some((a) => want.some((w) => Math.abs(a - w) <= 2))) return r;
  }
  return null;
}

function historyMap(history) {
  const m = new Map();
  for (const h of history || []) {
    const k = normalizeText(h.description);
    if (!k || !h.category) continue;
    const e = m.get(k) || { business: 0, personal: 0, category: null };
    if (OFF.has(h.category)) e.personal++;
    else { e.business++; e.category = e.category || h.category; }
    m.set(k, e);
  }
  return m;
}

export function classifyLines(rows, ctx = {}) {
  const existing = new Set((ctx.existing || []).map((t) => lineKey(t.date, t.description, t.amount)));
  const hist = historyMap(ctx.history);
  return (rows || []).map((row) => {
    const key = lineKey(row.date, row.description, row.amount);
    const out = { ...row, key };
    if (existing.has(key)) return { ...out, verdict: "dupe", reason: "Already in the OS", checked: false };
    const r = receiptFor(row, ctx.receipts);
    if (r) {
      return { ...out, verdict: "tenplus", receipt_id: r.id, category: r.category || null, checked: true,
        reason: `Receipt: ${r.vendor || "receipt"} ${Number(r.amount).toFixed(2)} on ${r.date}` };
    }
    const mc = String(row.merchant_category || "").trim();
    const tag = mc ? ` · card category: ${mc}` : "";
    const h = hist.get(normalizeText(row.description));
    if (h && h.business > 0) return { ...out, verdict: "tenplus", category: h.category, checked: true, reason: `Booked before as ${h.category}` };
    if (h && h.personal > 0) return { ...out, verdict: "personal", checked: false, reason: `You set this vendor aside before${tag}` };
    const rule = categorize([row.description], ctx.rules || []);
    if (rule && rule.category && !OFF.has(rule.category)) {
      return { ...out, verdict: "maybe", category: rule.category, checked: false, reason: `Keyword “${rule.keyword}” → ${rule.category}${tag}` };
    }
    if (mc && BUSINESS_CARD_CATEGORY.test(mc)) return { ...out, verdict: "maybe", checked: false, reason: `Card category “${mc}” often means business` };
    return { ...out, verdict: "personal", checked: false, reason: `No receipt, history or rule${tag}` };
  });
}

export const VERDICT_ORDER = ["tenplus", "maybe", "personal", "dupe"];
export const VERDICT_LABEL = {
  tenplus: "Looks like TenPlus",
  maybe: "Maybe — a keyword says business, nothing else does",
  personal: "Looks personal — will be set aside",
  dupe: "Already in the OS — skipped",
};

export function reviewTotals(rows) {
  const t = { tenplus: 0, set_aside: 0, dupe: 0, tenplusTotal: 0 };
  for (const r of rows || []) {
    if (r.verdict === "dupe") { t.dupe++; continue; }
    if (r.checked) { t.tenplus++; t.tenplusTotal += Number(r.amount) || 0; } else t.set_aside++;
  }
  t.tenplusTotal = Math.round(t.tenplusTotal * 100) / 100;
  return t;
}

export function importPlan(rows) {
  const live = (rows || []).filter((r) => r.verdict !== "dupe");
  const ignoreKeys = new Set(live.filter((r) => !r.checked).map((r) => r.key));
  return { rows: live, ignoreKeys };
}

export function needsReview(rows, card, cards = []) {
  if (!rows || !rows.length) return false;
  const byId = new Map((cards || []).map((c) => [c.id, c]));
  return rows.every((r) => {
    const id = r.source_account_id || card?.id || null;
    if (!id) return true;
    const c = byId.get(id);
    return !!c && !c.in_cash_now;
  });
}
