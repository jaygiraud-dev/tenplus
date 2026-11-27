import { loadBom } from "./bom.js";
import { run1Suppliers, cardIdOf, COPACKER_SETTING } from "./pulse.js";
import { poTimeline } from "./poTimeline.js";
import { siteOf, SITE_KEYS } from "./inbound.js";
import { isRetired, poVendorIds } from "./relationships.js";
import { LEAD_FALLBACK, VENDOR_NAME } from "./vendorLeads.js";
import { CONFIRMED_KEY, productionDateState } from "./productionDate.js";

export async function loadRun1Inbound(supabase, { now = Date.now() } = {}) {
  const [bom, settings, pos, marks, shipments, leads, doc, profile] = await Promise.all([
    loadBom(supabase),
    supabase.from("finance_settings").select("key,txt").in("key", ["production_mix", "production_target_date", CONFIRMED_KEY, COPACKER_SETTING]),
    supabase.from("purchase_orders").select("id,vendor_id,po_number,status,order_date,created_at").neq("status", "cancelled"),
    supabase.from("supply_order_marks").select("vendor_id,kind,marked_at"),
    supabase.from("shipments").select("id,vendor_id,po_id,carrier,tracking_number,tracking_url,status,ship_date,eta,eta_source,carrier_status,last_scan,delivered_on,received_at,created_at,ship_to,notes,items:shipment_items(code,description)"),
    supabase.from("vendor_lead_times").select("vendor_id,vendor_name,lead_days"),
    supabase.from("tenplus").select("tasks").eq("id", 3),
    supabase.from("company_profile").select("key,value").in("key", SITE_KEYS),
  ]);
  const err = bom.error || settings.error || pos.error || shipments.error;
  if (err) throw new Error(err.message || String(err));
  const S = Object.fromEntries((settings.data || []).map((r) => [r.key, r.txt]));
  const copacker = String(S[COPACKER_SETTING] || "").trim() || null;
  const site = siteOf(Object.fromEntries((profile.data || []).map((r) => [r.key, r.value])));
  let mix = {};
  try { mix = JSON.parse(S.production_mix || "{}"); } catch {  }
  let cards = [];
  try { cards = JSON.parse(doc.data?.[0]?.tasks || "{}").suppliers || []; } catch {  }
  const retired = new Set(cards.filter((c) => c && isRetired(c)).map((c) => c.id));
  const { runCodes, ingredients } = run1Suppliers({ bom: bom.bom, mix, pos: pos.data || [], retired, copackerId: copacker });
  const nameOf = (id) => cards.find((c) => c.id === id)?.name || (leads.data || []).find((l) => l.vendor_id === id)?.vendor_name || VENDOR_NAME[id] || id;
  const leadRow = (id) => poVendorIds(id).map((k) => (leads.data || []).find((l) => l.vendor_id === k)).find(Boolean);
  const leadOf = (id) => leadRow(id)?.lead_days ?? poVendorIds(id).map((k) => LEAD_FALLBACK[k]).find((x) => x != null) ?? 30;
  const ids = Object.keys(runCodes).filter((id) => id !== copacker);
  const card = (x) => ({ ...x, vendor_id: cardIdOf(x.vendor_id) });
  const tl = poTimeline({
    vendors: ids.map((id) => ({ id, name: nameOf(id), lead: leadOf(id), codes: runCodes[id] || [] })),
    copacker: copacker && runCodes[copacker] ? { id: copacker, name: "Co-packer booking", lead: leadOf(copacker) } : null,
    pos: (pos.data || []).map(card), marks: (marks.data || []).map(card), shipments: (shipments.data || []).map(card),
    target: S.production_target_date || null, today: now, site,
  });
  const what = Object.fromEntries(ids.map((id) => [id, id === "cansupply" ? "Printed cans + ends" : [...(ingredients[id] || [])].join(" · ")]));
  const production = productionDateState(S, copacker ? nameOf(copacker) : null);
  return { tl, what, site, copacker, production };
}
