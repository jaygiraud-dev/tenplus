import { authFetch } from "./authFetch";
import { normFact, slugOf } from "./competitorWatch";

const gone = (e) => !!e && /does not exist|schema cache|PGRST205|42P01/i.test(`${e.code || ""} ${e.message || ""}`);
const SHALLOW = "id, competitor_id, kind, period, observed_at, created_at, source_url, flag, flag_text, dismissed_at, summary:value->summary, baseline:value->baseline, blocked:value->blocked, reason:value->reason, checked:value->checked, title:value->>title, source:value->>source";

export async function loadCompetitors(supabase) {
  const since = new Date(Date.now() - 130 * 86400000).toISOString();
  const [comps, facts, reports, lineups, active, status] = await Promise.all([
    supabase.from("competitors").select("*").order("sort").order("name"),
    supabase.from("competitor_facts").select(SHALLOW).gte("observed_at", since).order("observed_at", { ascending: false }).limit(1500),
    supabase.from("competitor_reports").select("id, month, body, written_by, created_at").order("month", { ascending: false }).limit(12),
    supabase.from("finance_settings").select("txt").eq("key", "pack_lineups").maybeSingle(),
    supabase.from("finance_settings").select("txt").eq("key", "pack_lineup_active").maybeSingle(),
    supabase.from("settings").select("value").eq("key", "competitor_sync_status").maybeSingle(),
  ]);
  if (gone(comps.error) || gone(facts.error)) return { missing: true, competitors: [], facts: [], reports: [], lineupGet: () => null, status: null };
  if (comps.error) throw comps.error;
  if (facts.error) throw facts.error;
  const txt = { pack_lineups: lineups.data?.txt ?? null, pack_lineup_active: active.data?.txt ?? null };
  let st = null; try { st = status.data?.value ? JSON.parse(status.data.value) : null; } catch { st = null; }
  return {
    missing: false,
    competitors: comps.data || [],
    facts: (facts.data || []).map(normFact),
    reports: reports.error ? [] : reports.data || [],
    lineupGet: (k) => txt[k],
    status: st,
  };
}

export async function dismissFact(supabase, id) {
  const { error } = await supabase.from("competitor_facts").update({ dismissed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}
export async function setActive(supabase, id, active) {
  const { error } = await supabase.from("competitors").update({ active }).eq("id", id);
  if (error) throw error;
}
export async function addCompetitor(supabase, d) {
  const name = String(d.name || "").trim();
  const row = {
    slug: slugOf(name), name, grp: d.grp || "direct",
    website: (d.website || "").trim() || null, products_url: (d.products_url || "").trim() || null,
    news_query: (d.news_query || "").trim() || `"${name}" kava`, handles: { instagram: (d.instagram || "").trim() || null, tiktok: (d.tiktok || "").trim() || null },
    notes: (d.notes || "").trim() || null, sort: 200,
  };
  const { error } = await supabase.from("competitors").insert(row);
  if (error) throw error;
}
export async function checkNow() {
  const r = await authFetch("/.netlify/functions/competitor-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || `Check failed (${r.status})`);
  return `Checked ${j.checked} brands, ${j.flags} new flag${j.flags === 1 ? "" : "s"}`;
}
