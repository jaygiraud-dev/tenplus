
import { vendorKeyword } from "./categorize.js";

const NEVER = new Set(["other", "unpaid", ""]);

export function sameVendor(a, b) {
  const ka = vendorKeyword(a), kb = vendorKeyword(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  if (short.length < 4) return false;
  return ` ${long} `.includes(` ${short} `);
}

export function standingCardFor(vendor, cards) {
  if (!vendorKeyword(vendor) || !Array.isArray(cards)) return null;
  const key = vendorKeyword(vendor);
  let loose = null;
  for (const c of cards) {
    for (const v of Array.isArray(c?.vendors) ? c.vendors : []) {
      if (vendorKeyword(v) === key) return { paidFrom: c.id, vendor: v, from: "rule" };
      if (!loose && sameVendor(vendor, v)) loose = { paidFrom: c.id, vendor: v, from: "rule" };
    }
  }
  return loose;
}

export function vendorsMove(cards, cardId, vendor) {
  const name = String(vendor || "").trim();
  if (!name || !vendorKeyword(name)) return [];
  const out = [];
  for (const c of cards || []) {
    const list = Array.isArray(c.vendors) ? c.vendors : [];
    const kept = list.filter((v) => !sameVendor(name, v) || (c.id === cardId && vendorKeyword(v) === vendorKeyword(name)));
    const next = c.id === cardId && !kept.some((v) => sameVendor(name, v)) ? [...kept, name] : kept;
    if (next.length !== list.length || next.some((v, i) => v !== list[i])) out.push({ id: c.id, vendors: next });
  }
  return out;
}

export function lastCardFor(vendor, rows, { validIds = null, excludeId = null } = {}) {
  if (!vendorKeyword(vendor)) return null;
  const ok = (v) => v && !NEVER.has(v) && (!validIds || validIds.has(v));
  const paid = (rows || [])
    .filter((r) => r && r.id !== excludeId && sameVendor(vendor, r.vendor))
    .map((r) => ({ ...r, via: ok(r.bank_account) ? r.bank_account : ok(r.paid_from) ? r.paid_from : null }))
    .filter((r) => r.via);
  if (!paid.length) return null;
  paid.sort((x, y) => String(y.date || "").localeCompare(String(x.date || "")) || String(y.created_at || "").localeCompare(String(x.created_at || "")));
  const top = paid[0];
  return { paidFrom: top.via, date: top.date || null, vendor: top.vendor, uses: paid.filter((r) => r.via === top.via).length, from: "history" };
}

export function searchWord(vendor) {
  const words = vendorKeyword(vendor).split(" ").filter((w) => w.length >= 3);
  return words.sort((a, b) => b.length - a.length)[0] || "";
}

const likeEscape = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

export async function lastCardForVendor(supabase, vendor, { validIds = null, excludeId = null } = {}) {
  const word = searchWord(vendor);
  if (!word) return null;
  try {
    const { data, error } = await supabase
      .from("receipts")
      .select("id, vendor, date, created_at, paid_from, matched_transaction_id")
      .ilike("vendor", `%${likeEscape(word)}%`)
      .order("date", { ascending: false })
      .limit(200);
    if (error || !data?.length) return null;
    const rows = data.filter((r) => sameVendor(vendor, r.vendor));
    const ids = rows.map((r) => r.id).slice(0, 100);
    if (ids.length) {
      const { data: lines } = await supabase
        .from("transactions")
        .select("receipt_id, source_account_id")
        .eq("source", "csv")
        .in("receipt_id", ids);
      const acct = new Map((lines || []).filter((l) => l.source_account_id).map((l) => [l.receipt_id, l.source_account_id]));
      for (const r of rows) if (acct.has(r.id)) r.bank_account = acct.get(r.id);
    }
    return lastCardFor(vendor, rows, { validIds, excludeId });
  } catch {
    return null;
  }
}

export async function cardForVendor(supabase, vendor, { cards = [], validIds = null, excludeId = null } = {}) {
  const rule = standingCardFor(vendor, cards);
  if (rule && (!validIds || validIds.has(rule.paidFrom))) return rule;
  return lastCardForVendor(supabase, vendor, { validIds, excludeId });
}

export function historyNote(hit, label) {
  if (!hit) return "";
  if (hit.from === "rule") return `${label ? `${label} — ` : ""}${hit.vendor} is always paid with this card`;
  const d = hit.date ? new Date(`${String(hit.date).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "";
  const who = String(hit.vendor || "").replace(/,?\s+(inc|llc|ltd|pbc|corp)\.?$/i, "").trim();
  return `${label ? `${label} — ` : ""}same as the last ${who} payment${d ? ` (${d})` : ""}`;
}
