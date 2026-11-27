const { createClient } = require("@supabase/supabase-js");
const { SEED_RULES, categorize } = require("../../../src/lib/categorize.js");

async function loadRules() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return SEED_RULES;
  try {
    const sb = createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await sb.from("category_rules").select("id, keyword, category, source");
    if (error || !data) return SEED_RULES;
    return data;
  } catch {
    return SEED_RULES;
  }
}

async function recordHit(rule) {
  if (!rule?.id) return;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return;
  try {
    const sb = createClient(url, key, { auth: { persistSession: false } });
    await sb.rpc("category_rule_hit", { rule_id: rule.id });
  } catch {  }
}

module.exports = { loadRules, categorize, recordHit };
