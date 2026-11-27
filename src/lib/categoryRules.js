import { supabase } from "./supabase";
import { SEED_RULES, matchRule, categorize, vendorKeyword, bankKeyword } from "./categorize";

export { matchRule, categorize, vendorKeyword, bankKeyword };

let cached = null;
let inflight = null;

export async function loadCategoryRules({ fresh = false } = {}) {
  if (cached && !fresh) return cached;
  if (inflight && !fresh) return inflight;
  inflight = (async () => {
    const { data, error } = await supabase
      .from("category_rules")
      .select("id, keyword, category, source, note, hits, last_hit_at, created_at")
      .order("created_at", { ascending: false });
    cached = error ? SEED_RULES.map((r) => ({ ...r, source: "seed" })) : (data || []);
    inflight = null;
    return cached;
  })();
  return inflight;
}

export function invalidateCategoryRules() { cached = null; }

export async function addCategoryRule({ keyword, category, source = "manual", note = null }) {
  const key = vendorKeyword(keyword);
  if (!key || !category) return null;
  const { data, error } = await supabase
    .from("category_rules")
    .upsert({ keyword: key, category, source, note }, { onConflict: "keyword" })
    .select()
    .single();
  if (error) { console.warn("category_rules upsert failed:", error.message); return null; }
  invalidateCategoryRules();
  return data;
}

export async function deleteCategoryRule(id) {
  const { error } = await supabase.from("category_rules").delete().eq("id", id);
  if (error) { console.warn("category_rules delete failed:", error.message); return false; }
  invalidateCategoryRules();
  return true;
}

export async function rememberVendorCategory(vendorText, category, { bank = false } = {}) {
  if (!category) return null;
  const key = bank ? bankKeyword(vendorText) : vendorKeyword(vendorText);
  if (!key || key.length < 3) return null;
  const rules = await loadCategoryRules();
  const current = matchRule(vendorText, rules);
  if (current && current.category === category) return current.rule;
  return addCategoryRule({ keyword: key, category, source: "learned" });
}

export async function suggestCategory(texts) {
  const rules = await loadCategoryRules();
  return categorize(texts, rules);
}
