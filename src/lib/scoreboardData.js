import { authFetch } from "./authFetch";
import { allRows } from "./pageRows.js";

export const ORDER_COLS = "id, name, created_at, financial_status, fulfillment_status, cancelled_at, test, customer_key, total_price, cans, packs, subscription, channel, attributed_via, attributed_ref, discount_codes, charged, is_first_order, free_sample";

export async function loadSales(supabase) {
  const [orders, accounts, activities] = await Promise.all([
    supabase.from("shopify_order_facts").select(ORDER_COLS).order("created_at", { ascending: false }),
    allRows(() => supabase.from("crm_accounts").select("id, name, account_type, stage").order("id")),
    supabase.from("crm_activities").select("account_id, kind, occurred_at").eq("kind", "order"),
  ]);
  return { orders: orders.data || [], accounts: accounts.data || [], activities: activities.data || [], error: orders.error?.message || null };
}

const tableGone = (r) => !!r?.error && /does not exist|schema cache|PGRST205|42P01/i.test(`${r.error.code || ""} ${r.error.message || ""}`);
const DAILY_DAYS = 60;
const readStatus = (r) => { try { const v = r?.data?.value; return v ? JSON.parse(v) : null; } catch { return null; } };

export async function loadScoreboard(supabase) {
  const since = new Date(Date.now() - DAILY_DAYS * 86400000).toISOString().slice(0, 10);
  const [sales, spend, events, waves, ledger, tests, dismissals, wm, klaviyo, kStatus, sessions, sStatus, traffic, cResults, cStatus] = await Promise.all([
    loadSales(supabase),
    supabase.from("transactions").select("date, amount, source").in("source", ["meta", "google"]),
    supabase.from("events").select("id, name, event_date, status, cans_distributed, cost_product, cost_travel, cost_shipping, cost_other, cost_materials"),
    supabase.from("seeding_campaigns").select("id, name, campaign_date, status, seed_creators, seed_pack, cost_product, cost_shipping, cost_other, audience_type"),
    supabase.from("inventory_ledger").select("code, qty, occurred_on, created_at").ilike("code", "FG%"),
    supabase.from("channel_tests").select("*").order("sort_order"),
    supabase.from("plan_flag_dismissals").select("key"),
    supabase.from("settings").select("updated_at").eq("key", "shopify_orders_watermark").maybeSingle(),
    supabase.from("klaviyo_daily").select("day, list_size, new_subscribers, form_views, form_submits").gte("day", since).order("day"),
    supabase.from("settings").select("value").eq("key", "klaviyo_status").maybeSingle(),
    supabase.from("store_sessions_daily").select("day, landing_path, sessions").gte("day", since).order("day"),
    supabase.from("settings").select("value").eq("key", "shopify_sessions_status").maybeSingle(),
    supabase.from("store_traffic_daily").select("day, source, referrer, sessions").gte("day", since).order("day"),
    supabase.from("content_results").select("pulled_on").gte("pulled_on", since).order("pulled_on", { ascending: false }).limit(1),
    supabase.from("settings").select("value").eq("key", "content_results_status").maybeSingle(),
  ]);
  return { ...sales, spend: spend.data || [], events: events.data || [], waves: (waves.data || []).filter((w) => w.audience_type !== "gift"),
    ledger: ledger.data || [], tests: tests.data || [], shopifySyncedAt: wm?.data?.updated_at || null,
    klaviyo: klaviyo.data || [], klaviyoStatus: readStatus(kStatus), klaviyoMissing: tableGone(klaviyo),
    sessions: sessions.data || [], sessionsStatus: readStatus(sStatus), sessionsMissing: tableGone(sessions),
    contentResults: (cResults.data || []).map((r) => ({ day: r.pulled_on })), contentResultsStatus: readStatus(cStatus), contentResultsMissing: tableGone(cResults),
    traffic: traffic.data || [], trafficMissing: tableGone(traffic),
    dismissed: new Set((dismissals.data || []).map((d) => d.key)) };
}

export async function syncSources() {
  const lines = [];
  for (const [label, fn] of [["Klaviyo", "klaviyo-sync"], ["Store sessions", "shopify-sessions"]]) {
    try {
      const r = await authFetch(`/.netlify/functions/${fn}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      lines.push(r.ok && j.ok ? `${label} synced` : `${label}: ${j.unavailable || j.error || `failed (${r.status})`}`);
    } catch (e) { lines.push(`${label}: ${e.message || e}`); }
  }
  return lines;
}

export async function dismissPlanFlag(supabase, key, who) {
  const { error } = await supabase.from("plan_flag_dismissals").upsert({ key, dismissed_by: who || null, dismissed_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw error;
}
