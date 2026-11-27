
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const isScheduledTick = require("./_lib/scheduledTick");
const carriers = require("./_lib/carrier-track");
const mail = require("./_lib/tracking-mail");
const { liveCarrierOf, guessCarrier } = require("../../src/lib/carriers.js");

const cors = () => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" });
const resp = (status, body) => ({ statusCode: status, headers: { ...cors(), "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });
  const user = await requireAuth(event, { allowServiceKey: true });
  const tick = !user && isScheduledTick(event);
  if (!user && !tick) return resp(401, { error: "Not signed in" });
  if (!carriers.configured()) return resp(503, { error: "No carrier keys are set — add FEDEX_API_KEY + FEDEX_SECRET_KEY and/or UPS_CLIENT_ID + UPS_CLIENT_SECRET in Netlify's environment settings." });

  let body = {};
  if (!tick) { try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); } }
  const ids = Array.isArray(body.shipment_ids) ? body.shipment_ids.map(String) : null;
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const track = (numbers) => carriers.track(numbers);

  if (body.assign) {
    try {
      const r = await mail.assign(supabase, { number: body.assign.number, vendorId: body.assign.vendor_id, poRef: body.assign.po_ref }, { track });
      return resp(200, r);
    } catch (e) { return resp(400, { error: e.message }); }
  }

  const started = Date.now();
  let found = null, filed = null;
  if (!ids && body.mail !== false) {
    try {
      const scan = await mail.scanMail(supabase, { deadline: started + (tick ? 12000 : 3500) });
      found = scan.accounts;
      filed = await mail.fileNumbers(supabase, scan.found, { track });
    } catch (e) { filed = { error: String(e?.message || e).slice(0, 160) }; }
  }

  const { data: rows, error } = await supabase.from("shipments")
    .select("id,carrier,tracking_number,status,eta,eta_source,ship_date,delivered_on")
    .not("status", "in", "(received,cancelled)");
  if (error) return resp(500, { error: error.message });
  const ships = (rows || []).filter((s) => liveCarrierOf(s) && s.tracking_number && (!ids || ids.includes(s.id)));
  let updated = 0, failed = 0;
  const results = [];
  if (ships.length) {
    const readings = await track(ships.map((s) => ({ number: s.tracking_number, carrier: liveCarrierOf(s) })));
    const now = new Date().toISOString();
    for (const s of ships) {
      const r = readings[carriers.clean(s.tracking_number)];
      if (!r || r.error) {
        failed++;
        await supabase.from("shipments").update({ tracking_error: r?.error || "Not in the carrier's answer", tracked_at: now, updated_at: now }).eq("id", s.id);
        results.push({ id: s.id, carrier: liveCarrierOf(s), error: r?.error || "not found" });
        continue;
      }
      const patch = carriers.shipmentPatch(s, r, now, guessCarrier);
      const { error: uerr } = await supabase.from("shipments").update(patch).eq("id", s.id);
      if (uerr) { failed++; results.push({ id: s.id, error: uerr.message }); continue; }
      updated++;
      results.push({ id: s.id, carrier: liveCarrierOf(s), status: patch.status, carrier_status: r.text, eta: r.eta, last_scan: r.lastScan });
    }
  }

  let stock = null;
  try { stock = await mail.autoReceive(supabase); } catch (e) { stock = { error: String(e?.message || e).slice(0, 160) }; }

  const counts = {
    checked: ships.length, updated, failed,
    found: filed && !filed.error ? filed.numbers : 0,
    added: filed && !filed.error ? (filed.attached || 0) + (filed.created || 0) : 0,
    received: stock && !stock.error ? stock.received : 0,
  };
  return resp(200, tick ? counts : { ...counts, mail: { accounts: found, filed }, stock, results });
};
