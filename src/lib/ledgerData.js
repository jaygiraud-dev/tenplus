import { buildJournal } from "./ledger.js";
import { cashAccountIds } from "./cashActuals.js";

const today = () => new Date().toISOString().slice(0, 10);

export async function loadLedger(supabase, { asOf = today() } = {}) {
  const [tx, cr, fe, rc, cards, rd, fs, vc, adj] = await Promise.all([
    supabase.from("transactions").select("id,date,amount,amount_usd,category,bucket,status,source,source_account_id,vendor,description,cleared_by_reading").in("status", ["confirmed", "imported"]),
    supabase.from("bank_credits").select("*"),
    supabase.from("financing_events").select("*"),
    supabase.from("receipts").select("id,type,status,vendor,amount,amount_usd,date,paid_date,category,bucket,invoice_number"),
    supabase.from("card_registry").select("id,in_cash_now"),
    supabase.from("cash_readings").select("as_of,amount").not("as_of", "is", null).order("as_of", { ascending: false }).limit(1),
    supabase.from("finance_settings").select("key,num").eq("key", "prime_rate_pct"),
    supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
    supabase.from("ledger_adjustments").select("*"),
  ]);
  const bad = [tx, fe, rc].find((r) => r.error);
  if (bad) throw bad.error;
  const cashAccounts = cards.error ? new Set(["default-1"]) : cashAccountIds(cards.data);
  const reading = rd.data?.[0] || null;
  let vendorCards = [];
  try {
    const raw = vc.data?.tasks;
    const d = typeof raw === "string" ? JSON.parse(raw) : raw;
    const list = Array.isArray(d) ? d : (d?.suppliers || d?.vendors || Object.values(d || {}).find(Array.isArray) || []);
    vendorCards = list.map((v) => ({ id: v.id, name: v.name, type: v.type }));
  } catch { vendorCards = []; }
  const journal = buildJournal({
    txns: tx.data || [],
    credits: cr.error ? [] : (cr.data || []),
    events: fe.data || [],
    receipts: rc.data || [],
    cashAccounts, reading, asOf,
    primePct: Number(fs.data?.[0]?.num || 0),
    vendorCards,
    adjustments: adj.error ? [] : (adj.data || []),
  });
  return { journal, reading, cashAccounts, creditsMissing: !!cr.error };
}
