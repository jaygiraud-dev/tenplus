import { loadResults } from "./contentData.js";

const DAYS = 70;
const PAGE = 1000;
const gone = (e) => !!e && /does not exist|schema cache|PGRST205|42P01|PGRST204|42703|column/i.test(`${e.code || ""} ${e.message || ""}`);
const readStatus = (r) => { try { const v = r?.data?.value; return v ? JSON.parse(v) : null; } catch { return null; } };

async function all(make) {
  let rows = [];
  for (let from = 0; from < 20000; from += PAGE) {
    const r = await make().range(from, from + PAGE - 1);
    if (r.error) return { data: rows.length ? rows : [], error: r.error };
    rows = rows.concat(r.data || []);
    if (!r.data || r.data.length < PAGE) break;
  }
  return { data: rows, error: null };
}

async function loadSessions(supabase, since) {
  const cols = "day, landing_path, sessions, cart_sessions, checkout_sessions, completed_sessions";
  let r = await all(() => supabase.from("store_sessions_daily").select(cols).gte("day", since).order("day"));
  if (r.error && /column|PGRST204|42703/i.test(`${r.error.code || ""} ${r.error.message || ""}`)) {
    r = await all(() => supabase.from("store_sessions_daily").select("day, landing_path, sessions").gte("day", since).order("day"));
  }
  return r;
}

export async function loadDigital(supabase) {
  const since = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
  const guard = (p) => Promise.resolve(p).catch((error) => ({ data: [], error }));
  const [sessions, klaviyo, traffic, social, orders, cards, results, kStatus, sStatus] = await Promise.all([
    guard(loadSessions(supabase, since)),
    guard(supabase.from("klaviyo_daily").select("day, list_id, list_size, new_subscribers, form_views, form_submits").gte("day", since).order("day")),
    guard(all(() => supabase.from("store_traffic_daily").select("day, source, referrer, sessions").gte("day", since).order("day"))),
    guard(supabase.from("social_daily").select("*").gte("day", since).order("day")),
    guard(supabase.from("shopify_order_facts").select("id, created_at, is_first_order, channel, attributed_via, attributed_ref").order("created_at", { ascending: false }).limit(5000)),
    guard(supabase.from("content_cards").select("id, title, schedule")),
    guard(loadResults(supabase)),
    guard(supabase.from("settings").select("value").eq("key", "klaviyo_status").maybeSingle()),
    guard(supabase.from("settings").select("value").eq("key", "shopify_sessions_status").maybeSingle()),
  ]);
  const missing = (r) => !!r?.error && gone(r.error);
  return {
    sessions: sessions.data || [], sessionsMissing: missing(sessions), sessionsStatus: readStatus(sStatus),
    klaviyo: klaviyo.data || [], klaviyoMissing: missing(klaviyo), klaviyoStatus: readStatus(kStatus),
    traffic: traffic.data || [], trafficMissing: missing(traffic),
    social: social.data || [], socialMissing: missing(social),
    orders: orders.data || [], cards: cards.data || [], results: Array.isArray(results) ? results : [],
  };
}
