const G = require("../../../src/lib/gifts.js");
const KW = require("./klaviyo-write");
const { flowIsLive } = require("../../../src/lib/klaviyo.js");

const ORDER_DAYS = 120;
const BY = "Shopify sync";
const PER_RUN = 8;

async function saveStatus(supabase, status) {
  await supabase.from("settings").upsert({ key: G.REVIEW_STATUS_KEY, value: JSON.stringify(status), updated_at: new Date().toISOString() }, { onConflict: "key" });
}

async function matchOrders(supabase) {
  const since = new Date(Date.now() - ORDER_DAYS * 86400000).toISOString();
  const [gr, or] = await Promise.all([
    supabase.from("gifts").select("id,name,status,status_at,created_at,updated_at,email_hash,address1,city,state,zip,shopify_order_id,shopify_order_name,matched_via,ship_date,delivered_at").neq("status", "idea"),
    supabase.from("shopify_orders").select("id,name,email_hash,created_at,cancelled_at,test,subtotal_price,shipped_at,delivered_at").gte("created_at", since),
  ]);
  if (gr.error) throw new Error("gifts: " + gr.error.message);
  if (or.error) throw new Error("orders: " + or.error.message);
  const have = new Set((or.data || []).map((o) => String(o.name)));
  const extra = [...new Set((gr.data || []).map((g) => g.shopify_order_name).filter((n) => n && !have.has(n)))];
  let orders = or.data || [];
  if (extra.length) {
    const ex = await supabase.from("shopify_orders").select("id,name,email_hash,created_at,cancelled_at,test,subtotal_price,shipped_at,delivered_at").in("name", extra);
    if (!ex.error) orders = orders.concat(ex.data || []);
  }
  const plan = G.orderMatchPlan(gr.data || [], orders);
  const moved = [], failed = [];
  for (const u of plan.updates) {
    const { error } = await supabase.from("gifts").update({ ...u.patch, updated_by: BY }).eq("id", u.id);
    if (error) failed.push(`${u.name}: ${error.message}`); else moved.push(`${u.name}: ${u.why}`);
  }
  return { matched: moved.length, moved, failed, unlinked: plan.unlinked.length };
}

async function reviewAsks(supabase) {
  const { data, error } = await supabase.from("gifts").select("id,name,email,status,review_ask_ok,klaviyo_added_at").in("status", ["shipped", "delivered"]);
  if (error) throw new Error("gifts: " + error.message);
  const queue = G.reviewQueue(data || []);
  const at = new Date().toISOString();
  if (!queue.length) { await saveStatus(supabase, { state: KW.configured() ? "ok" : "no_key", message: null, waiting: 0, at }); return { state: "nothing_waiting" }; }
  if (!KW.configured()) { await saveStatus(supabase, { state: "no_key", message: "Klaviyo write key not set", waiting: queue.length, at }); return { state: "no_key", waiting: queue.length }; }
  let status;
  try { status = await KW.flowStatus(process.env.KLAVIYO_REVIEW_FLOW_ID || G.REVIEW_FLOW_ID); }
  catch (e) { await saveStatus(supabase, { state: "error", message: String(e.message || e).slice(0, 200), waiting: queue.length, at }); return { state: "error", waiting: queue.length }; }
  if (!flowIsLive(status)) {
    await saveStatus(supabase, { state: "flow_not_live", message: `Review flow is ${status || "unknown"}`, waiting: queue.length, at });
    return { state: "flow_not_live", flow: status, waiting: queue.length };
  }
  let added = 0; const errors = [];
  for (const g of queue.slice(0, PER_RUN)) {
    try {
      await KW.addToList(process.env.KLAVIYO_REVIEW_LIST_ID || G.REVIEW_LIST_ID, { email: g.email, first_name: G.firstName(g.name) });
      const { error: e2 } = await supabase.from("gifts").update({ klaviyo_added_at: new Date().toISOString(), updated_by: BY }).eq("id", g.id);
      if (e2) errors.push(`${g.name}: ${e2.message}`); else added++;
    } catch (e) { errors.push(`${g.name}: ${String(e.message || e).slice(0, 160)}`); }
  }
  const state = errors.length ? "error" : "ok";
  await saveStatus(supabase, { state, message: errors.join("; ").slice(0, 300) || null, waiting: queue.length - added, added, at });
  return { state, added, errors };
}

async function runGiftMatch(supabase) {
  const out = {};
  try { out.orders = await matchOrders(supabase); } catch (e) { out.orders = { error: String(e.message || e).slice(0, 200) }; }
  try { out.review = await reviewAsks(supabase); } catch (e) { out.review = { error: String(e.message || e).slice(0, 200) }; }
  return out;
}

module.exports = { runGiftMatch, matchOrders, reviewAsks };
