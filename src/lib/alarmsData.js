import { loadScoreboard, dismissPlanFlag } from "./scoreboardData.js";
import { loadContent } from "./contentData.js";
import { whoseMove } from "./contentCards.js";
import { withoutHendra } from "./contentSpaces.js";
import { planFlags } from "./planFlags.js";
import { STATE_SETTING, pruneState } from "./alarms.js";
import { isOpenBill } from "./taskList.js";

const safe = (p) => Promise.resolve(p).then((v) => v, (e) => ({ error: e }));
const json = (v) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };

export async function loadAlarmInputs(supabase) {
  const [inv, settings, notes, sales, content, lowConf, deadlines] = await Promise.all([
    safe(supabase.from("receipts").select("id,vendor,amount,amount_usd,currency,due_date,status,invoice_number,paid_from,type,matched_transaction_id").eq("type", "invoice")),
    safe(supabase.from("settings").select("key,value").in("key", ["last_weekly_scan_result", STATE_SETTING])),
    safe(supabase.from("notifications").select("id,type,title,body,target_user,source_user,created_at,payload").is("read_at", null)),
    safe(loadScoreboard(supabase)),
    safe(loadContent(supabase)),
    safe(supabase.from("receipts").select("id,vendor,amount,currency,date,confidence").eq("confidence", "low").gte("date", new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10))),
    safe(supabase.from("events").select("id,name,application_deadline,link").not("application_deadline", "is", null)),
  ]);
  const S = Object.fromEntries((settings.data || []).map((r) => [r.key, json(r.value)]));
  const now = new Date();
  const cards = content && !content.error ? withoutHendra(content.cards) : [];
  return {
    invoices: (inv.data || []).filter(isOpenBill),
    scan: S.last_weekly_scan_result || null,
    state: S[STATE_SETTING] && typeof S[STATE_SETTING] === "object" ? S[STATE_SETTING] : {},
    notes: notes.data || [],
    lowConfidence: lowConf.data || [],
    deadlines: deadlines.data || [],
    flags: sales && !sales.error ? planFlags(sales, now.toISOString(), sales.dismissed) : [],
    contentYours: cards.filter((c) => !c.archived && whoseMove(c, c.versions || [], now).who === "you").length,
  };
}

export async function setAlarmState(supabase, key, until, who, liveKeys) {
  const { data } = await supabase.from("settings").select("value").eq("key", STATE_SETTING).maybeSingle();
  const cur = json(data?.value) || {};
  const next = pruneState({ ...cur, [key]: { until, by: who || null, at: new Date().toISOString() } }, liveKeys);
  const { error } = await supabase.from("settings").upsert({ key: STATE_SETTING, value: JSON.stringify(next) }, { onConflict: "key" });
  return { error, state: next };
}
export async function unsetAlarmState(supabase, key) {
  const { data } = await supabase.from("settings").select("value").eq("key", STATE_SETTING).maybeSingle();
  const cur = json(data?.value) || {};
  delete cur[key];
  return supabase.from("settings").upsert({ key: STATE_SETTING, value: JSON.stringify(cur) }, { onConflict: "key" });
}
export { dismissPlanFlag };
export const markReviewRead = (supabase, id) => supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
