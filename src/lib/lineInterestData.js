import { interestRow, isEmptyRow } from "./lineInterest.js";
import { allRows } from "./pageRows.js";

export const INTEREST_TABLE = "account_line_interest";
export const isMissingTable = (err) =>
  !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(err.message || ""));

export async function loadAccountInterest(supabase, accountId) {
  const { data, error } = await supabase.from(INTEREST_TABLE).select("*").eq("account_id", accountId);
  if (error) { if (isMissingTable(error)) return { rows: [], missing: true }; throw new Error(error.message); }
  return { rows: (data || []).filter((r) => r.account_id === accountId), missing: false };
}

export async function loadInterest(supabase) {
  const [ir, ac, sr] = await Promise.all([
    supabase.from(INTEREST_TABLE).select("*"),
    allRows(() => supabase.from("crm_accounts").select("id,name,account_type,state,city,stage").order("id")),
    supabase.from("state_rules").select("*"),
  ]);
  if (ir.error && !isMissingTable(ir.error)) throw new Error(ir.error.message);
  if (ac.error) throw new Error(ac.error.message);
  return { rows: ir.error ? [] : ir.data || [], accounts: ac.data || [], rules: sr.data || [], missing: !!ir.error };
}

export async function saveInterest(supabase, input, { by = null, existing = undefined } = {}) {
  const row = interestRow(input);
  let have = existing;
  if (have === undefined) {
    const { data, error } = await supabase.from(INTEREST_TABLE).select("*").eq("account_id", row.account_id).eq("line", row.line);
    if (error) throw new Error(error.message);
    have = (data || []).find((r) => r.account_id === row.account_id && r.line === row.line) || null;
  }
  const stamp = new Date().toISOString();
  if (isEmptyRow(row)) {
    if (have?.id) { const { error } = await supabase.from(INTEREST_TABLE).delete().eq("id", have.id); if (error) throw new Error(error.message); }
    return null;
  }
  if (have?.id) {
    const { error } = await supabase.from(INTEREST_TABLE).update({ level: row.level, cases: row.cases, note: row.note, via: row.via, updated_at: stamp }).eq("id", have.id);
    if (error) throw new Error(error.message);
    return { ...have, ...row, updated_at: stamp };
  }
  const { data, error } = await supabase.from(INTEREST_TABLE).insert({ ...row, created_by: by || null, updated_at: stamp }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export function watchInterest(supabase, onChange) {
  if (!supabase?.channel) return () => {};
  const ch = supabase.channel("account-line-interest")
    .on("postgres_changes", { event: "*", schema: "public", table: INTEREST_TABLE }, onChange)
    .subscribe();
  return () => { try { supabase.removeChannel(ch); } catch {  } };
}
