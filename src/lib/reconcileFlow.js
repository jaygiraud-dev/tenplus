import { supabase } from "./supabase";
import { getModelMonth, parseBankStatement, splitStatement, detectCSVFormat, parseCSVWithMapping, syntheticHeaders, cardFromRow } from "./receiptUtils";
import { creditKind, creditsToAdd } from "./cashActuals.js";
import { bucketFromCategory } from "./categories";
import { loadCategoryRules, categorize, rememberVendorCategory } from "./categoryRules";
import { normalizeText } from "./categorize";
import { loadCards, csvSignatureOf, findCardBySignature, rememberSignatureForCard } from "./cardRegistry";
import { snapshotMonths, receiptRestorePatch, rulesToDelete } from "./importUndo";
import { lineKey } from "./personalReview";
import { US_BANK_ID, isUsBankFile } from "./bankAccounts";

const LAST_IMPORT_KEY = "tenplus_last_import";

export async function parseCsv(file, { card = null } = {}) {
  const cards = await loadCards();
  const detected = await detectCSVFormat(file);
  const sig = csvSignatureOf({ filename: file.name, headers: detected.headers });
  const usBank = !card && isUsBankFile(detected.rawRows, file.name)
    ? (cards.find((c) => c.id === US_BANK_ID) || cards.find((c) => c.in_cash_now && c.last4) || null)
    : null;
  const guessed = usBank || findCardBySignature(sig);
  const useCard = guessed || card;
  if (guessed) rememberSignatureForCard(guessed.id, sig);
  if (!detected.known) {
    if (!useCard && !rowsCarryCards(detected.rawRows, cards)) return { needsCard: true, sig, detected };
    return { needsMapping: true, headers: detected.headers, rawRows: detected.rawRows, guess: detected.guess, headerless: !!detected.headerless, sig, card: useCard };
  }
  const { rows, credits } = await parseBankStatement(file, cards);
  if (!useCard && rows.length && rows.every((r) => r.source_account_id)) return { rows, credits, card: null, perRow: true };
  if (!useCard) return { needsCard: true, sig, detected };
  return { rows: tagRows(rows, useCard), credits: tagRows(credits, useCard), card: useCard };
}

function rowsCarryCards(rawRows, cards) {
  const sample = (rawRows || []).slice(0, 5);
  return sample.length > 0 && sample.every((r) => cardFromRow(r, cards));
}

export async function parseCsvWithMapping(file, mapping, card, sig, { headerless = false, allowUntagged = false } = {}) {
  const cards = await loadCards();
  const Papa = (await import("papaparse")).default;
  const fullRows = await new Promise((resolve, reject) => {
    Papa.parse(file, { header: !headerless, skipEmptyLines: true, complete: (r) => resolve(r.data), error: reject });
  });
  const keyed = headerless
    ? fullRows.map((a) => Object.fromEntries(syntheticHeaders(a.length).map((h, i) => [h, a[i] ?? ""])))
    : fullRows;
  const { rows: rawRows, credits } = splitStatement(parseCSVWithMapping(keyed, mapping, cards));
  if (!rawRows.length && !credits.length) throw new Error("No rows could be read with that mapping. Check that the Amount column holds numbers and the Date column holds dates.");
  if (sig && card) rememberSignatureForCard(card.id, sig);
  if (!card && !allowUntagged && !rawRows.every((r) => r.source_account_id)) throw new Error("Some lines don't name a card. Pick a default card in the mapper.");
  return { rows: card ? tagRows(rawRows, card) : rawRows, credits: card ? tagRows(credits, card) : credits, card, perRow: rawRows.every((r) => r.source_account_id) };
}

const tagRows = (rows, card) => rows.map((r) => ({
  ...r,
  source_account_id: r.source_account_id || card?.id || null,
  booked_currency: r.booked_currency || card?.home_currency || card?.currency || "CAD",
}));

const txKey = (date, description, amount) =>
  `${date}|${(description || "").trim().toUpperCase()}|${(parseFloat(amount) || 0).toFixed(2)}`;

export async function importRows(rows, card, { credits = [], ignoreKeys = null } = {}) {
  const freshCredits = await newCredits(credits, card);
  const months = [...new Set(rows.map((r) => getModelMonth(r.date)))];
  let existing = new Set();
  if (months.length) {
    const { data, error } = await supabase.from("transactions").select("date, description, amount").in("month", months).in("status", ["confirmed", "imported"]);
    if (error) throw error;
    existing = new Set((data || []).map((t) => txKey(t.date, t.description, t.amount)));
  }
  const fresh = rows.filter((r) => !existing.has(txKey(r.date, r.description, r.amount)));
  const skipped = rows.length - fresh.length;
  let batchId = null;
  if (fresh.length || freshCredits.length) {
    const rMonths = snapshotMonths(months);
    const [{ data: snapTx }, { data: snapRc }, { data: snapRules }] = await Promise.all([
      supabase.from("transactions").select("*").in("month", months),
      supabase.from("receipts").select("*").in("month", rMonths),
      supabase.from("category_rules").select("*"),
    ]);
    const { data: batch, error: bErr } = await supabase.from("import_batches").insert({
      card_id: card?.id || null,
      label: card ? `${card.label}${card.last4 ? ` ····${card.last4}` : ""}` : null,
      months: months.length ? months : [...new Set(freshCredits.map((r) => getModelMonth(r.date)))], line_count: fresh.length, skipped,
      snapshot: { transactions: snapTx || [], receipts: snapRc || [], rules: snapRules || [] },
    }).select("id").single();
    if (bErr) throw bErr;
    batchId = batch.id;
  }
  if (fresh.length) {
    const aside = (r) => !!ignoreKeys && ignoreKeys.has(lineKey(r.date, r.description, r.amount));
    const toInsert = fresh.map((r) => ({
      import_batch_id: batchId,
      date: r.date,
      description: r.description,
      amount: parseFloat(r.amount) || 0,
      month: getModelMonth(r.date),
      source: "csv",
      status: aside(r) ? "confirmed" : "imported",
      ...(r.merchant_category ? { notes: `Card category: ${r.merchant_category}` } : {}),
      ...(aside(r) ? { category: "Ignore", bucket: "Ignore", vendor: r.description, notes: `Not TenPlus: set aside when this file was imported${r.merchant_category ? ` (card category: ${r.merchant_category})` : ""}` } : {}),
      booked_currency: r.booked_currency || card?.home_currency || "CAD",
      source_account_id: r.source_account_id || card?.id || null,
      original_amount: r.original_amount ?? null,
      original_currency: r.original_currency ?? null,
      effective_fx_rate: r.effective_fx_rate ?? null,
    }));
    const { error } = await supabase.from("transactions").insert(toInsert);
    if (error) throw error;
  }
  if (freshCredits.length) {
    const { error } = await supabase.from("bank_credits").insert(freshCredits.map((c) => ({ ...c, import_batch_id: batchId })));
    if (error) throw error;
  }
  const match = fresh.length ? await runMatch({ months }) : { autoMatched: 0, autoBooked: 0, review: 0, noReceipt: 0 };
  const cardsSeen = [...new Set(fresh.map((r) => r.source_account_id).filter(Boolean))];
  const summary = {
    at: new Date().toISOString(),
    months,
    card: card ? { id: card.id, label: card.label, last4: card.last4, several: cardsSeen.length > 1 } : (cardsSeen.length ? { id: null, label: `${cardsSeen.length} card${cardsSeen.length === 1 ? "" : "s"}`, last4: "", several: true } : null),
    imported: fresh.length,
    credits: freshCredits.length,
    creditsTotal: Math.round(freshCredits.reduce((s, c) => s + c.amount, 0) * 100) / 100,
    skipped,
    batchId,
    ...match,
  };
  if (batchId) await supabase.from("import_batches").update({ summary: { autoMatched: match.autoMatched, autoBooked: match.autoBooked, review: match.review, noReceipt: match.noReceipt, credits: freshCredits.length, creditsTotal: summary.creditsTotal } }).eq("id", batchId);
  try { localStorage.setItem(LAST_IMPORT_KEY, JSON.stringify(summary)); } catch {  }
  return summary;
}

async function newCredits(credits, card) {
  if (!credits?.length) return [];
  const shaped = credits.map((c) => ({
    date: c.date,
    description: c.description,
    amount: Math.round((parseFloat(c.amount) || 0) * 100) / 100,
    source_account_id: c.source_account_id || card?.id || null,
    kind: creditKind(c.description),
  })).filter((c) => c.date && c.amount > 0);
  if (!shaped.length) return [];
  const shift = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const dates = shaped.map((c) => c.date).sort();
  const { data, error } = await supabase.from("bank_credits").select("id, date, description, amount, source_account_id, import_batch_id")
    .gte("date", shift(dates[0], -5)).lte("date", shift(dates[dates.length - 1], 5));
  if (error) { if (/bank_credits/.test(error.message || "")) return []; throw error; }
  const { add, confirm } = creditsToAdd(shaped, data || []);
  for (const c of confirm) {
    const { error: e } = await supabase.from("bank_credits").update({ date: c.date, description: c.description }).eq("id", c.id);
    if (e) throw e;
  }
  return add;
}

export async function listImportBatches() {
  const { data } = await supabase.from("import_batches")
    .select("id, created_at, card_id, label, months, line_count, skipped, summary, undone_at")
    .order("created_at", { ascending: false }).limit(50);
  return data || [];
}

export async function undoImport(batchId) {
  const { data: b, error } = await supabase.from("import_batches").select("*").eq("id", batchId).single();
  if (error || !b) throw error || new Error("Import not found");
  if (b.undone_at) return { alreadyUndone: true };
  const snap = b.snapshot || {};
  const out = { deleted: 0, linesRestored: 0, receiptsRestored: 0, rulesDeleted: 0 };

  const { data: mine } = await supabase.from("transactions").select("id").eq("import_batch_id", batchId);
  const mineIds = (mine || []).map((t) => t.id);
  if (mineIds.length) { await supabase.from("transactions").delete().in("id", mineIds); out.deleted = mineIds.length; }
  { const { data: cr } = await supabase.from("bank_credits").delete().eq("import_batch_id", batchId).select("id"); out.creditsDeleted = (cr || []).length; }

  const snapTx = snap.transactions || [];
  if (snapTx.length) {
    const { error: e } = await supabase.from("transactions").upsert(snapTx, { onConflict: "id" });
    if (e) throw e;
    out.linesRestored = snapTx.length;
  }

  const snapRc = snap.receipts || [];
  if (snapRc.length) {
    const { data: cur } = await supabase.from("receipts").select("id, status, matched_transaction_id, currency, amount_usd, exchange_rate, paid_from").in("id", snapRc.map((r) => r.id));
    const curBy = Object.fromEntries((cur || []).map((r) => [r.id, r]));
    for (const r of snapRc) {
      const patch = receiptRestorePatch(r, curBy[r.id]);
      if (!patch) continue;
      await supabase.from("receipts").update(patch).eq("id", r.id);
      out.receiptsRestored += 1;
    }
  }

  const snapRules = snap.rules || [];
  const { data: curRules } = await supabase.from("category_rules").select("id");
  const drop = rulesToDelete(snapRules, curRules || []);
  if (drop.length) { await supabase.from("category_rules").delete().in("id", drop); out.rulesDeleted = drop.length; }
  if (snapRules.length) await supabase.from("category_rules").upsert(snapRules, { onConflict: "id" });

  await supabase.from("import_batches").update({ undone_at: new Date().toISOString() }).eq("id", batchId);
  try { const last = JSON.parse(localStorage.getItem(LAST_IMPORT_KEY) || "null"); if (last?.batchId === batchId) localStorage.removeItem(LAST_IMPORT_KEY); } catch {  }
  return out;
}

export function lastImportSummary() {
  try { return JSON.parse(localStorage.getItem(LAST_IMPORT_KEY) || "null"); } catch { return null; }
}
export function dismissImportSummary() {
  try { localStorage.removeItem(LAST_IMPORT_KEY); } catch {  }
}

let inflight = Promise.resolve();
export function runMatch(opts = {}) {
  const run = inflight.then(() => runMatchNow(opts));
  inflight = run.catch(() => {});
  return run;
}

async function runMatchNow({ months = null } = {}) {
  const out = { autoMatched: 0, autoBooked: 0, review: 0, noReceipt: 0, looked: 0, changed: 0 };
  let q = supabase.from("transactions")
    .select("id, date, description, amount, booked_currency, source_account_id, month, source, status, receipt_id, category, bucket, auto_booked, rejected_receipt_ids, original_amount, original_currency, suggested_receipt_id, match_confidence, match_note")
    .eq("source", "csv").is("receipt_id", null).in("status", ["imported", "confirmed"]);
  if (months?.length) q = q.in("month", months);
  const { data: all, error } = await q;
  if (error) throw error;
  const txns = (all || []).filter((t) => t.bucket !== "Ignore" && t.category !== "Ignore");
  if (!txns.length) return out;
  out.looked = txns.length;

  const txMonths = [...new Set(txns.flatMap((t) => [t.month - 1, t.month, t.month + 1]))];
  const rulesP = loadCategoryRules();
  const recurringP = loadRecurringMemory(txns);
  const cards = await loadCards();
  const { data: receipts } = await supabase.from("receipts")
    .select("id, date, vendor, amount, currency, category, image_url, status, paid_from, card_last4, type, matched_transaction_id")
    .in("month", txMonths)
    .or("and(status.in.(unmatched,booked),type.in.(receipt,other,contract)),and(status.eq.paid,type.in.(invoice,quote),matched_transaction_id.is.null)");

  let results = [];
  try {
    const res = await fetch("/.netlify/functions/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bankTransactions: txns.map((t) => ({ ...t, _db_id: t.id })),
        receipts: receipts || [],
        cards: cards.map((c) => ({ id: c.id, last4: c.last4, former_last4: c.former_last4 || [], home_currency: c.home_currency || c.currency || "USD" })),
      }),
    });
    if (!res.ok) throw new Error(`reconcile ${res.status}`);
    results = (await res.json()).results || [];
  } catch (e) {
    console.warn("match failed:", e.message);
    return out;
  }

  const [rules, recurring] = await Promise.all([rulesP, recurringP]);
  const now = new Date().toISOString();
  const writes = [];
  const was = new Map(txns.map((t) => [t.id, t]));

  for (const row of results) {
    const t = row.transaction;
    const id = t._db_id || t.id;
    if (!id) continue;
    if (row.status === "matched" && row.match && row.confidence === "high") {
      await confirmMatch({ id, ...t }, row.match, { fxInfo: row.fxInfo, cards });
      out.autoMatched++; out.changed++;
      continue;
    }
    if (row.match || row.status === "ambiguous") {
      const cand = row.match || null;
      const patch = {
        suggested_receipt_id: cand?.id || null,
        match_confidence: row.status === "ambiguous" ? "ambiguous" : "medium",
        match_note: matchNote(row),
      };
      const before = was.get(id);
      if (!before || before.suggested_receipt_id !== patch.suggested_receipt_id || before.match_confidence !== patch.match_confidence || before.match_note !== patch.match_note) {
        writes.push(supabase.from("transactions").update({ ...patch, matched_at: now }).eq("id", id));
        out.changed++;
      }
      out.review++;
      continue;
    }
    if (t.status === "confirmed") continue;
    const rec = recurring.get(recurringKey(t.description, t.amount));
    const rule = rec ? null : categorize([t.description], rules);
    const cat = rec?.category || rule?.category || null;
    if (cat && cat !== "Ignore") {
      out.changed++;
      writes.push(supabase.from("transactions").update({
        vendor: t.description,
        category: cat,
        bucket: bucketFromCategory(cat),
        status: "confirmed",
        receipt_id: null,
        auto_booked: true,
        match_confidence: "none",
        match_note: rec ? `recurring · same as ${rec.when}` : `rule “${rule.keyword}”`,
        matched_at: now,
      }).eq("id", id));
      out.autoBooked++;
    } else if (cat === "Ignore") {
      writes.push(ignoreBankLine({ id }));
      out.changed++;
    } else {
      const before = was.get(id);
      if (!before || before.suggested_receipt_id || before.match_confidence !== "none" || before.match_note) {
        writes.push(supabase.from("transactions").update({ suggested_receipt_id: null, match_confidence: "none", match_note: null, matched_at: now }).eq("id", id));
        out.changed++;
      }
      out.noReceipt++;
    }
  }
  await Promise.all(writes);
  return out;
}

function matchNote(row) {
  if (row.status === "ambiguous") return "two receipts fit equally well";
  const fx = row.fxInfo;
  if (fx?.mid && fx.implied) return `FX rate ${fx.implied.toFixed(3)} vs mid ${fx.mid.toFixed(3)}`;
  if (row.tipFlag) return "bank amount is higher (tip?)";
  if (row.amountDiff != null && row.amountDiff > 0.02) return `amount differs by ${row.amountDiff.toFixed(2)}`;
  if (row.dateDiff != null && row.dateDiff > 2) return `${Math.round(row.dateDiff)} days apart`;
  return "vendor name is close, not exact";
}

const recurringKey = (desc, amt) => `${normalizeText(desc)}|${Math.round((parseFloat(amt) || 0) * 100)}`;
async function loadRecurringMemory(txns) {
  const map = new Map();
  const descs = [...new Set(txns.map((t) => normalizeText(t.description)).filter(Boolean))];
  if (!descs.length) return map;
  const { data } = await supabase.from("transactions")
    .select("description, amount, category, month, date")
    .eq("status", "confirmed")
    .not("category", "is", null)
    .neq("category", "Ignore")
    .order("date", { ascending: false })
    .limit(2000);
  for (const t of data || []) {
    const k = recurringKey(t.description, t.amount);
    if (!map.has(k) && descs.includes(normalizeText(t.description))) map.set(k, { category: t.category, when: t.date });
  }
  return map;
}

export async function confirmMatch(tx, receipt, { fxInfo = null, cards = null } = {}) {
  const cat = receipt.category || tx.category || null;
  const cardList = cards || (await loadCards());
  const card = cardList.find((c) => c.id === tx.source_account_id) || null;
  const txPatch = {
    vendor: receipt.vendor || tx.description,
    category: cat,
    bucket: cat ? bucketFromCategory(cat) : null,
    receipt_id: receipt.id,
    status: "confirmed",
    suggested_receipt_id: null,
    match_confidence: "high",
    match_note: null,
    matched_at: new Date().toISOString(),
    auto_booked: false,
    original_currency: fxInfo?.rCur || null,
    original_amount: fxInfo ? (parseFloat(receipt.amount) || null) : null,
    effective_fx_rate: fxInfo?.effectiveFxRate || null,
  };
  const { error } = await supabase.from("transactions").update(txPatch).eq("id", tx.id);
  if (error) throw error;
  const isInvoice = receipt.type === "invoice" || receipt.type === "quote";
  const rPatch = isInvoice
    ? { matched_transaction_id: tx.id, ...(receipt.status !== "paid" ? { status: "paid", paid_date: receipt.paid_date || tx.date || null } : {}) }
    : { status: "matched", matched_transaction_id: tx.id };
  if (card?.paid_from && !receipt.paid_from) rPatch.paid_from = card.paid_from;
  const booked = (tx.booked_currency || "").toUpperCase();
  const rAmt = Math.abs(parseFloat(receipt.amount) || 0), tAmt = Math.abs(parseFloat(tx.amount) || 0);
  const close = (a, b) => Math.abs(a - b) <= Math.max(0.02, a * 0.005);
  const rCur = (receipt.currency || "USD").toUpperCase();
  let trueCur = null;
  if (rAmt > 0 && booked && close(rAmt, tAmt)) trueCur = booked;
  else if (rAmt > 0 && tx.original_amount && tx.original_currency && close(rAmt, parseFloat(tx.original_amount))) trueCur = tx.original_currency.toUpperCase();
  else if (fxInfo?.rCur && fxInfo.original) trueCur = fxInfo.rCur.toUpperCase();
  if (trueCur && trueCur !== rCur) {
    rPatch.currency = trueCur;
    const rate = trueCur === "USD" ? 1 : await usdRate(trueCur, tx.date || receipt.date);
    rPatch.amount_usd = rate ? Math.round(rAmt * rate * 100) / 100 : null;
    rPatch.exchange_rate = rate;
  }
  await supabase.from("receipts").update(rPatch).eq("id", receipt.id);
  await supabase.from("transactions").delete().eq("receipt_id", receipt.id).in("source", ["receipt", "invoice"]).neq("id", tx.id);
  if (cat) rememberVendorCategory(receipt.vendor || tx.description, cat);
}

export async function usdRate(from, date) {
  try {
    const r = await fetch("/.netlify/functions/fx-rate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, to: "USD", date }) });
    if (!r.ok) return null;
    return (await r.json())?.rate || null;
  } catch { return null; }
}

export async function rejectSuggestion(tx) {
  const rejected = [...new Set([...(tx.rejected_receipt_ids || []), tx.suggested_receipt_id].filter(Boolean))];
  await supabase.from("transactions").update({ suggested_receipt_id: null, match_confidence: "none", match_note: null, rejected_receipt_ids: rejected }).eq("id", tx.id);
}

export async function bookBankLine(tx, category) {
  const cat = category || tx.category || "G&A - Other";
  const { error } = await supabase.from("transactions").update({
    vendor: tx.vendor || tx.description,
    category: cat,
    bucket: bucketFromCategory(cat),
    receipt_id: null,
    status: "confirmed",
    suggested_receipt_id: null,
    match_confidence: "none",
    auto_booked: false,
  }).eq("id", tx.id);
  if (error) throw error;
  if (category) rememberVendorCategory(tx.description, cat, { bank: true });
}

export async function ignoreBankLine(tx) {
  const { error } = await supabase.from("transactions").update({
    category: "Ignore", bucket: "Ignore", status: "confirmed", receipt_id: null, suggested_receipt_id: null, match_confidence: "none",
  }).eq("id", tx.id);
  if (error) throw error;
}

export async function bookReceiptAsExpense(r) {
  const amt = Math.abs(parseFloat(r.amount) || 0);
  if (amt <= 0) throw new Error("This receipt has no amount to book.");
  if (!getModelMonth(r.date) || getModelMonth(r.date) < 1) throw new Error(`This receipt is dated ${r.date} — fix the date before booking it.`);
  const cat = r.category || "G&A - Other";
  const { data: already } = await supabase.from("transactions").select("id").eq("receipt_id", r.id).limit(1);
  if (already?.length) { await supabase.from("receipts").update({ status: "booked", matched_transaction_id: already[0].id }).eq("id", r.id).eq("status", "unmatched"); return already[0].id; }
  const { data: ins, error } = await supabase.from("transactions").insert({
    date: r.date,
    description: r.vendor || "Receipt expense",
    vendor: r.vendor || null,
    amount: amt,
    category: cat,
    bucket: bucketFromCategory(cat),
    month: r.month || getModelMonth(r.date),
    status: "confirmed",
    source: "receipt",
    receipt_id: r.id,
    booked_currency: r.currency || null,
    source_account_id: r.paid_from || null,
  }).select("id").single();
  if (error) throw error;
  await supabase.from("receipts").update({ status: "booked", matched_transaction_id: ins.id }).eq("id", r.id);
  return ins.id;
}

export async function unlinkReceipt(tx) {
  if (tx.receipt_id) await supabase.from("receipts").update({ status: "unmatched", matched_transaction_id: null }).eq("id", tx.receipt_id);
  await supabase.from("transactions").update({ receipt_id: null, status: "imported", match_confidence: null, suggested_receipt_id: null }).eq("id", tx.id);
}

export async function rerunMonth(month, cardId = null) {
  let q = supabase.from("transactions").select("id, receipt_id").eq("month", month).eq("source", "csv");
  q = cardId ? q.eq("source_account_id", cardId) : q.is("source_account_id", null);
  const { data: txns } = await q;
  const ids = (txns || []).map((t) => t.id);
  const rids = (txns || []).map((t) => t.receipt_id).filter(Boolean);
  if (rids.length) await supabase.from("receipts").update({ status: "unmatched", matched_transaction_id: null }).in("id", rids);
  if (ids.length) await supabase.from("transactions").update({ status: "imported", receipt_id: null, suggested_receipt_id: null, match_confidence: null, match_note: null, auto_booked: false, rejected_receipt_ids: [] }).in("id", ids);
  return runMatch({ months: [month] });
}

export async function discardMonth(month, cardId = null) {
  let q = supabase.from("transactions").select("id, receipt_id").eq("month", month).eq("source", "csv");
  q = cardId ? q.eq("source_account_id", cardId) : q.is("source_account_id", null);
  const { data: txns } = await q;
  const ids = (txns || []).map((t) => t.id);
  const rids = (txns || []).map((t) => t.receipt_id).filter(Boolean);
  if (rids.length) await supabase.from("receipts").update({ status: "unmatched", matched_transaction_id: null }).in("id", rids);
  if (ids.length) await supabase.from("transactions").delete().in("id", ids);
  return ids.length;
}

export async function saveReceiptEdit(row, patch) {
  const attempt = { ...patch };
  if ("category" in attempt && attempt.category) {
    attempt.category_source = "user";
    rememberVendorCategory(patch.vendor ?? row?.vendor, attempt.category);
  }
  for (let i = 0; i < 6; i++) {
    const { error } = await supabase.from("receipts").update(attempt).eq("id", row.id);
    if (!error) {
      const txPatch = {};
      if ("category" in attempt && attempt.category) { txPatch.category = attempt.category; txPatch.bucket = bucketFromCategory(attempt.category); }
      if (Object.keys(txPatch).length) await supabase.from("transactions").update(txPatch).eq("receipt_id", row.id);
      const phPatch = {};
      if ("amount" in attempt)   phPatch.amount = attempt.amount;
      if ("currency" in attempt) phPatch.booked_currency = attempt.currency;
      if ("paid_from" in attempt) phPatch.source_account_id = attempt.paid_from || null;
      if (Object.keys(phPatch).length) await supabase.from("transactions").update(phPatch).eq("receipt_id", row.id).in("source", ["receipt", "invoice"]);
      if (attempt.status === "unmatched" && row.status === "pending") await matchAfterReceiptSave(attempt.date || row.date, row.id);
      return attempt;
    }
    const col = (error.message || "").match(/Could not find the '([^']+)' column/)?.[1];
    if (col && col in attempt) { delete attempt[col]; continue; }
    throw new Error(error.message);
  }
  return attempt;
}

let sessionStreak = 0;
export async function matchAfterReceiptSave(dateISO, receiptId = null) {
  try { await runMatch({ months: [getModelMonth(dateISO)] }); } catch {  }
  if (!receiptId) return null;
  try {
    let { data: r } = await supabase.from("receipts").select("id, type, vendor, amount, currency, date, month, category, status, paid_from, matched_transaction_id").eq("id", receiptId).single();
    if (!r) return null;
    if (r.status === "unmatched" && (r.type === "receipt" || r.type == null) && (parseFloat(r.amount) || 0) > 0) {
      try { await bookReceiptAsExpense(r); r = { ...r, status: "booked" }; } catch {  }
    }
    let line = null;
    if (r.status === "matched") {
      const { data: t } = await supabase.from("transactions").select("id, date, description, amount, booked_currency, source_account_id").eq("receipt_id", r.id).eq("source", "csv").limit(1);
      line = t?.[0] || null;
    }
    sessionStreak += 1;
    return { status: r.status, vendor: r.vendor, amount: r.amount, currency: r.currency, date: r.date, category: r.category, line, streak: sessionStreak };
  } catch { return null; }
}
