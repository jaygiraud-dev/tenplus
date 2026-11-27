import { withoutHendra } from "./contentSpaces.js";
import { loadResults, loadContent } from "./contentData.js";
import { normExperiment } from "./contentPlan.js";

const DAYS = 70;
const gone = (e) => !!e && /does not exist|schema cache|PGRST205|42P01/i.test(`${e.code || ""} ${e.message || ""}`);
const guard = (p) => Promise.resolve(p).catch((error) => ({ data: [], error }));

export async function loadPlan(supabase) {
  const since = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
  const [sections, experiments, log, social, results, cards] = await Promise.all([
    guard(supabase.from("content_plan_sections").select("*").order("sort")),
    guard(supabase.from("content_experiments").select("*").order("created_at")),
    guard(supabase.from("content_plan_log").select("*").order("at", { ascending: false }).limit(200)),
    guard(supabase.from("social_daily").select("*").gte("day", since).order("day")),
    guard(loadResults(supabase)),
    guard(supabase.from("content_cards").select("id, title, schedule, reference, accounts")),
  ]);
  return {
    sections: sections.data || [], experiments: experiments.data || [], log: log.data || [],
    notSetUp: gone(sections.error) || gone(experiments.error),
    error: [sections, experiments, log].map((r) => r?.error).find((e) => e && !gone(e)) || null,
    social: social.data || [], results: Array.isArray(results) ? results : [], cards: withoutHendra(cards.data),
  };
}

export async function loadIdeaCards(supabase, fallback = []) {
  try {
    const r = await loadContent(supabase);
    if (!r.error && Array.isArray(r.cards)) return withoutHendra(r.cards);
  } catch {  }
  return fallback;
}

const stamp = (by, why) => ({ ...(by ? { updated_by: by } : {}), change_why: why ? String(why) : null });

export async function saveSection(supabase, key, patch, { by, why } = {}) {
  const body = {};
  for (const k of ["title", "body", "targets"]) if (k in patch) body[k] = patch[k];
  return supabase.from("content_plan_sections").update({ ...body, ...stamp(by, why) }).eq("key", key).select().maybeSingle();
}
export async function addExperiment(supabase, input, { by, why } = {}) {
  const { errors, row } = normExperiment(input);
  if (errors.length) return { data: null, error: { message: "Needs " + errors.join("; ") } };
  return supabase.from("content_experiments").insert({ ...row, ...stamp(by, why) }).select().maybeSingle();
}
export async function patchExperiment(supabase, id, patch, { by, why } = {}) {
  return supabase.from("content_experiments").update({ ...patch, ...stamp(by, why) }).eq("id", id).select().maybeSingle();
}
export const dismissDecide = (supabase, e) => supabase.from("content_experiments").update({ flag_dismissed_for: e.end_on }).eq("id", e.id);
