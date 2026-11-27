
const P = require("../../../src/lib/pulse.js");
const { siteOf, SITE_KEYS } = require("../../../src/lib/inbound.js");
const { loadBom } = require("../../../src/lib/bom.js");
const { isRetired } = require("../../../src/lib/relationships.js");

const WHAT = { cansupply: "Printed cans + ends" };
const short = (list) => (list.length > 3 ? `${list.slice(0, 3).join(" · ")} +${list.length - 3}` : list.join(" · "));

async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data || []; }

const VENDOR_OWNER = "hendra";

async function loadRun1Pulse(sb, { account = VENDOR_OWNER, now = Date.now() } = {}) {
  const [doc, settings, bom, prices, pos, marks, invoices, shipments, threads, leads, flags, profile] = await Promise.all([
    q(sb.from("tenplus").select("tasks").eq("id", 3)),
    q(sb.from("finance_settings").select("key,txt").in("key", ["production_mix", "production_target_date", P.COPACKER_SETTING])),
    loadBom(sb),
    q(sb.from("vendor_prices").select("vendor_id,product_code,note")),
    q(sb.from("purchase_orders").select("vendor_id,po_number,status,order_date,delivery_by,subtotal,currency,created_at,drive_link").neq("status", "cancelled")),
    q(sb.from("supply_order_marks").select("vendor_id,kind")),
    q(sb.from("receipts").select("id,vendor,vendor_id,amount,currency,status,due_date,invoice_number,date").eq("type", "invoice").gte("date", new Date(now - 150 * 86400000).toISOString().slice(0, 10))),
    q(sb.from("shipments").select("id,vendor_id,po_id,carrier,tracking_number,tracking_url,status,eta,eta_source,carrier_status,last_scan,delivered_on,received_at,created_at,ship_to,notes,items:shipment_items(code,description)").neq("status", "cancelled")),
    q(sb.from("mail_threads").select("thread_id,subject,counterpart_name,counterpart_email,vendor_id,vendor_name,whose_turn,last_said,open_asks,promised,last_message_at,status,pipeline,tasks").eq("account", account).or(`status.eq.open,and(status.eq.done,last_message_at.gte.${new Date(now - 120 * 86400000).toISOString()})`)),
    q(sb.from("vendor_lead_times").select("vendor_id,vendor_name,lead_days")),
    q(sb.from("vendor_flags").select("id,vendor_id,message,created_at")),
    q(sb.from("company_profile").select("key,value").in("key", SITE_KEYS)),
  ]);
  if (bom.error) throw new Error(bom.error.message || String(bom.error));
  const S = Object.fromEntries(settings.map((r) => [r.key, r.txt]));
  const site = siteOf(Object.fromEntries(profile.map((r) => [r.key, r.value])));
  const copackerId = String(S[P.COPACKER_SETTING] || "").trim() || null;
  let mix = {};
  try { mix = JSON.parse(S.production_mix || "{}"); } catch {  }

  let vendorsDoc = {};
  try { vendorsDoc = JSON.parse(doc[0]?.tasks || "{}"); } catch {  }
  const retired = new Set((vendorsDoc.suppliers || []).filter((s) => s && isRetired(s)).map((s) => s.id));
  const { runCodes, ingredients, offRecipe } = P.run1Suppliers({ bom: bom.bom, mix, pos, retired, copackerId });
  const whatOf = (id) => (id === copackerId ? "Co-packer · makes Run 1" : WHAT[id] || short([...(ingredients[id] || [])]));
  const cards = {};
  for (const s of vendorsDoc.suppliers || []) {
    if (!runCodes[s.id]) continue;
    cards[s.id] = {
      id: s.id, name: s.name || s.id, payment_terms: s.payment_terms, price_tiers: s.price_tiers || null,
      documents: (vendorsDoc.documents || []).filter((d) => d.supplier_id === s.id),
      what: whatOf(s.id),
      flags: flags.filter((f) => f.vendor_id === s.id).map((f) => ({ id: f.id, message: f.message })),
      offRecipe: offRecipe.has(s.id),
    };
  }
  for (const id of Object.keys(runCodes)) {
    cards[id] ||= { id, name: (leads.find((l) => l.vendor_id === id) || {}).vendor_name || id, documents: [], what: whatOf(id), offRecipe: offRecipe.has(id), flags: flags.filter((f) => f.vendor_id === id).map((f) => ({ id: f.id, message: f.message })) };
  }

  return P.run1Pulse({
    cards, runCodes, prices, pos, marks, invoices, shipments, threads, leads,
    target: S.production_target_date || null, now, inboxOnly: account !== VENDOR_OWNER, copackerId, site,
  });
}

module.exports = { loadRun1Pulse, VENDOR_OWNER };
