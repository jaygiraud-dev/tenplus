import { normEvents, investorsOf, roundRollup } from "./financing.js";
import { normConfig } from "./raise.js";
import { roundTiers, tierFill, openTier } from "./safeTiers.js";
import { derive } from "./cashOnHand.js";
import { loadRun1Inbound } from "./run1Inbound.js";
import { loadScoreboard } from "./scoreboardData.js";
import { loadContent } from "./contentData.js";
import { withoutHendra } from "./contentSpaces.js";
import { loadPlan } from "./contentPlanData.js";
import { RANGES_SETTING, seenKey, pinsKey, ranges } from "./vitalSigns.js";
import { campaignStatus } from "./outreach.js";

const safe = (p) => Promise.resolve(p).then((v) => v, (e) => ({ error: e }));
const json = (v) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };

export function pickRound(events, cfg) {
  const rounds = events.filter((e) => e.isRound);
  const set = cfg?.round_event_id && events.find((e) => e.id === cfg.round_event_id);
  if (set) return set;
  return rounds.filter((r) => r.status !== "closed" && r.status !== "lost" && investorsOf(events, r.id).length)
    .sort((a, b) => (Number(b.expected_amount) || 0) - (Number(a.expected_amount) || 0))[0] || null;
}

export async function loadRaise(supabase, today) {
  const [cfg, fin, links] = await Promise.all([
    supabase.from("raise_config").select("config").eq("id", 1).maybeSingle(),
    supabase.from("financing_events").select("*"),
    supabase.from("deck_links").select("id,event_id,view_count,last_viewed_at,revoked"),
  ]);
  if (fin.error) return { error: fin.error };
  const events = normEvents(fin.data || []);
  const round = pickRound(events, normConfig(cfg.data?.config));
  if (!round) return { round: null, links: links.data || [] };
  const investors = investorsOf(events, round.id);
  const rollup = roundRollup(round, investors);
  const tiers = roundTiers(round);
  return {
    round, investors, rollup, links: links.data || [],
    raised: (rollup.fundedAmount || 0) + (rollup.committedAmount || 0),
    tiers: tiers.length ? tierFill(tiers, investors) : [],
    openTier: tiers.length ? openTier(tiers, investors, today) : null,
    startedAt: round.created_at || null,
  };
}

export async function loadDashboard(supabase, { account } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const [pulse, readings, settings, raise, run1, sales, content, plan, roster, events, invoices, vendorSends, touches, creators, metrics] = await Promise.all([
    safe(supabase.from("deck_metrics").select("data,updated_at").eq("section", "cash_pulse").maybeSingle()),
    safe(supabase.from("cash_readings").select("*")),
    safe(supabase.from("settings").select("key,value").in("key", [RANGES_SETTING, seenKey(account), pinsKey(account)])),
    safe(loadRaise(supabase, today)),
    safe(loadRun1Inbound(supabase)),
    safe(loadScoreboard(supabase)),
    safe(loadContent(supabase)),
    safe(loadPlan(supabase)),
    safe(supabase.from("tenplus").select("tasks").eq("id", 4).maybeSingle()),
    safe(supabase.from("events").select("id, name, event_date, end_date, status, plan_key")),
    safe(supabase.from("receipts").select("id,vendor,amount,amount_usd,due_date,status,invoice_number").eq("type", "invoice")),
    safe(supabase.from("outreach_sends").select("vendor_id,series_step,status,scheduled_at,reply_at,outcome,outcome_suggested").not("vendor_id", "is", null)),
    safe(supabase.from("raise_touches").select("prospect_id,kind,status,send_at,sent_at,created_at,auto_note,series_step")),
    safe(supabase.from("creators").select("stage,stage_at,posts,orders")),
    safe(supabase.from("deck_metrics").select("section,data,updated_at").in("section", ["growth", "unit_economics"])),
  ]);
  const M = Object.fromEntries((Array.isArray(metrics.data) ? metrics.data : []).map((r) => [r.section, r]));
  const S = Object.fromEntries(((settings.data || [])).map((r) => [r.key, json(r.value)]));
  return {
    pulse: pulse.data?.data || null, pulseAt: pulse.data?.updated_at || null,
    growth: M.growth?.data || null, growthAt: M.growth?.updated_at || null,
    unitEcon: M.unit_economics?.data || null, unitEconAt: M.unit_economics?.updated_at || null,
    reading: Array.isArray(readings.data) ? derive(readings.data).latest : null,
    ranges: ranges(S[RANGES_SETTING]),
    seen: S[seenKey(account)] || null,
    pins: Array.isArray(S[pinsKey(account)]) ? S[pinsKey(account)] : [],
    raise: raise.error ? { error: raise.error } : raise,
    run1: run1.error ? { error: run1.error } : run1,
    sales: sales.error ? { error: sales.error } : sales,
    content: content.error ? { error: content.error } : { ...content, cards: withoutHendra(content.cards) },
    plan: plan.error ? { error: plan.error } : plan,
    roster: { ...(json(roster.data?.tasks) || {}), creators: Array.isArray(creators.data) ? creators.data : null },
    events: Array.isArray(events.data) ? events.data : [],
    invoices: (invoices.data || []).filter((r) => r.status !== "paid" && r.status !== "ignored"),
    campaigns: campaignStatus({ vendorSends: Array.isArray(vendorSends.data) ? vendorSends.data : [], investorTouches: Array.isArray(touches.data) ? touches.data : [] }),
  };
}

export const saveSetting = (supabase, key, value) =>
  supabase.from("settings").upsert({ key, value: JSON.stringify(value) }, { onConflict: "key" });
