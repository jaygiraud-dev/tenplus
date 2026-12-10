import { supabase } from "./supabase";
import { getModelMonth } from "./receiptUtils";
import { loadCategoryRules } from "./categoryRules";

const shift = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

export async function loadReviewContext(rows) {
  const dates = rows.map((r) => r.date).filter(Boolean).sort();
  const months = [...new Set(rows.map((r) => getModelMonth(r.date)))];
  const [ex, hist, rc, rules] = await Promise.all([
    months.length ? supabase.from("transactions").select("date, description, amount").in("month", months).in("status", ["confirmed", "imported"]) : { data: [] },
    supabase.from("transactions").select("description, category").eq("status", "confirmed").not("category", "is", null).order("date", { ascending: false }).limit(3000),
    dates.length ? supabase.from("receipts").select("id, vendor, amount, amount_usd, date, category, status").in("status", ["unmatched", "booked"]).gte("date", shift(dates[0], -10)).lte("date", shift(dates[dates.length - 1], 10)) : { data: [] },
    loadCategoryRules(),
  ]);
  for (const r of [ex, hist, rc]) if (r.error) throw r.error;
  return { existing: ex.data || [], history: hist.data || [], receipts: rc.data || [], rules };
}
