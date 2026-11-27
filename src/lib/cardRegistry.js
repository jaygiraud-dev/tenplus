
import { supabase } from "./supabase";
import { cardForNumber, renumbered } from "./cardNumbers";
import { vendorsMove } from "./vendorCard";

const DEFAULT_CARDS = [
  { id: "us-bank",   last4: "",     label: "US Bank account",     owner: "company", home_currency: "USD", csv_signatures: [], in_cash_now: true },
  { id: "default-1", last4: "1111", label: "Company Visa",        owner: "company", home_currency: "USD", csv_signatures: [], in_cash_now: true, vendors: ["Anthropic", "Netlify"] },
  { id: "322db88e-a87a-430d-a1ae-1e707dc7f433", last4: "8956", label: "Dylan US Bank Visa", owner: "dylan", home_currency: "USD", csv_signatures: [], in_cash_now: true },
  { id: "default-2", last4: "2567", label: "Credit Union Visa",         owner: "company", home_currency: "CAD", csv_signatures: [] },
  { id: "default-3", last4: "4444", former_last4: ["3333"], label: "Hendra Personal Visa", owner: "hendra", home_currency: "CAD", csv_signatures: [] },
  { id: "default-4", last4: "9653", label: "Dylan Personal Visa",  owner: "dylan",   home_currency: "USD", csv_signatures: [] },
];

function normalize(row) {
  return {
    id: row.id,
    last4: row.last4 || "",
    former_last4: Array.isArray(row.former_last4) ? row.former_last4 : [],
    vendors: Array.isArray(row.vendors) ? row.vendors : [],
    label: row.label || "",
    owner: row.owner || "company",
    home_currency: row.home_currency || "USD",
    csv_signatures: Array.isArray(row.csv_signatures) ? row.csv_signatures : [],
    in_cash_now: !!row.in_cash_now,
  };
}

let _cache = null;
const LS_KEY = "tenplus_card_registry";
const LS_MIGRATED_KEY = "tenplus_card_registry_migrated";

async function migrateFromLocalStorage() {
  if (localStorage.getItem(LS_MIGRATED_KEY)) return;
  try {
    const stored = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (!Array.isArray(stored) || stored.length === 0) { localStorage.setItem(LS_MIGRATED_KEY, "1"); return; }
    const rows = stored.map((c, i) => ({
      id: c.id || crypto.randomUUID(),
      last4: c.last4 || "",
      label: c.label || "",
      owner: c.owner || "company",
      home_currency: c.home_currency || c.currency || "USD",
      sort_order: i,
    }));
    await supabase.from("card_registry").upsert(rows, { onConflict: "id" });
    localStorage.setItem(LS_MIGRATED_KEY, "1");
  } catch {
  }
}

export async function loadCards() {
  await migrateFromLocalStorage();
  try {
    const { data, error } = await supabase
      .from("card_registry")
      .select("*")
      .order("sort_order", { ascending: true });
    if (error) throw error;
    _cache = (data || []).map(normalize);
    return _cache;
  } catch {
    if (!_cache) _cache = DEFAULT_CARDS;
    return _cache;
  }
}

export function getCards() {
  return _cache || DEFAULT_CARDS;
}

export async function saveCard(card) {
  const prev = (_cache || []).find((c) => c.id === card.id);
  const nums = prev ? renumbered(prev, card.last4) : { last4: card.last4, former_last4: card.former_last4 || [] };
  const row = {
    id: card.id,
    last4: nums.last4,
    former_last4: nums.former_last4,
    vendors: (Array.isArray(card.vendors) ? card.vendors : []).map((v) => String(v).trim()).filter(Boolean),
    label: card.label,
    owner: card.owner,
    home_currency: card.currency || card.home_currency || "USD",
    sort_order: card.sort_order || 0,
    in_cash_now: !!card.in_cash_now,
  };
  await supabase.from("card_registry").upsert(row, { onConflict: "id" });
  await loadCards();
}

export async function rememberVendorCard(vendor, cardId) {
  try {
    const cards = _cache || (await loadCards());
    if (!cards.some((c) => c.id === cardId)) return;
    const changes = vendorsMove(cards, cardId, vendor);
    for (const ch of changes) await supabase.from("card_registry").update({ vendors: ch.vendors }).eq("id", ch.id);
    if (changes.length) await loadCards();
  } catch {  }
}

export async function deleteCard(id) {
  await supabase.from("card_registry").delete().eq("id", id);
  if (_cache) _cache = _cache.filter((c) => c.id !== id);
}

export function saveCards(cards) {
}

export function findCardByLast4(last4) {
  if (!last4) return null;
  return cardForNumber(getCards(), last4);
}

export function findCardById(id) {
  if (!id) return null;
  return getCards().find((c) => c.id === id) || null;
}

export function newCard() {
  return {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    last4: "", label: "", owner: "company",
    home_currency: "USD", csv_signatures: [],
  };
}

export function csvSignatureOf({ filename, headers }) {
  const headerFp = (headers || []).map((h) => String(h || "").trim().toLowerCase()).filter(Boolean).sort().join("|");
  const fileLast4Match = String(filename || "").match(/(?<!\d)(\d{4})(?!\d)/);
  const fileLast4 = fileLast4Match ? fileLast4Match[1] : null;
  return { headerFp, fileLast4, filename: String(filename || "") };
}

export function findCardBySignature(sig) {
  if (!sig) return null;
  const cards = getCards();
  if (sig.fileLast4) {
    const byLast4 = cardForNumber(cards, sig.fileLast4);
    if (byLast4) return byLast4;
  }
  for (const c of cards) {
    if (!Array.isArray(c.csv_signatures)) continue;
    for (const s of c.csv_signatures) {
      if (s.headerFp && sig.headerFp && s.headerFp === sig.headerFp) return c;
      if (s.filenameHint && sig.filename && sig.filename.toLowerCase().includes(s.filenameHint.toLowerCase())) return c;
    }
  }
  for (const c of cards) {
    const tok = String(c.label || "").split(/\s+/)[0]?.toLowerCase();
    if (tok && sig.filename && sig.filename.toLowerCase().includes(tok)) return c;
  }
  return null;
}

export function rememberSignatureForCard(cardId, sig) {
  const cards = getCards();
  const i = cards.findIndex((c) => c.id === cardId);
  if (i < 0) return;
  const sigs = Array.isArray(cards[i].csv_signatures) ? cards[i].csv_signatures : [];
  const exists = sigs.some((s) => s.headerFp === sig.headerFp && s.filenameHint === sig.filenameHint);
  if (exists) return;
  const hint = String(sig.filename || "")
    .toLowerCase().replace(/\.[^.]+$/, "").replace(/[\d_\-\.\/\\]+/g, " ").trim().split(/\s+/)[0] || null;
  sigs.push({ headerFp: sig.headerFp || null, filenameHint: hint });
  cards[i] = { ...cards[i], csv_signatures: sigs };
}
