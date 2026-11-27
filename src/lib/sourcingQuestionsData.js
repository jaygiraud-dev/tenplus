import { loadBom } from "./bom.js";
import { sortQuestions } from "./sourcingQuestions.js";

const must = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };

export async function loadQuestions(supabase) {
  const [qs, as, events, prices, bom] = await Promise.all([
    must(supabase.from("sourcing_questions").select("*")),
    must(supabase.from("sourcing_answers").select("*").order("created_at")),
    must(supabase.from("events").select("id,name,event_date,end_date,location,notes")),
    must(supabase.from("vendor_prices").select("vendor_id,product_code,min_qty,price_per_unit,note")),
    loadBom(supabase),
  ]);
  const by = {};
  for (const a of as || []) (by[a.question_id] ||= []).push(a);
  return {
    questions: sortQuestions((qs || []).map((q) => ({ ...q, answers: by[q.id] || [] }))),
    events: events || [], prices: prices || [], bom: bom.bom || [],
  };
}

const stamp = () => new Date().toISOString();
export const patchQuestion = (supabase, id, patch) =>
  must(supabase.from("sourcing_questions").update({ ...patch, ...(patch.status === "decided" ? { decided_at: stamp() } : {}), updated_at: stamp() }).eq("id", id));
export const addQuestion = (supabase, q) =>
  must(supabase.from("sourcing_questions").insert({ status: "open", ask_whom: [], ...q }).select().single());
export const deleteQuestion = (supabase, id) => must(supabase.from("sourcing_questions").delete().eq("id", id));

export function answerRow(a, by) {
  const said = String(a.said || "").trim();
  if (!said) return null;
  const n = (v) => (v === "" || v == null || !isFinite(Number(v)) ? null : Number(v));
  return {
    question_id: a.question_id, said,
    who: String(a.who || "").trim() || null, vendor_id: a.vendor_id || null,
    price: n(a.price), unit: n(a.price) != null ? (a.unit || null) : null,
    moq: String(a.moq || "").trim() || null, lead_days: n(a.lead_days) != null ? Math.round(n(a.lead_days)) : null,
    via: a.via || "show", captured_by: by || null,
  };
}
export const addAnswer = (supabase, a, by) => {
  const row = answerRow(a, by);
  if (!row) return Promise.resolve(null);
  return must(supabase.from("sourcing_answers").insert(row).select().single());
};
export const deleteAnswer = (supabase, id) => must(supabase.from("sourcing_answers").delete().eq("id", id));

export function watchQuestions(supabase, onChange) {
  if (!supabase?.channel) return () => {};
  const ch = supabase.channel("sourcing-questions")
    .on("postgres_changes", { event: "*", schema: "public", table: "sourcing_questions" }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "sourcing_answers" }, onChange)
    .subscribe();
  return () => { try { supabase.removeChannel(ch); } catch {  } };
}
