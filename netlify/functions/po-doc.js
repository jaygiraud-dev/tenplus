
const { createClient } = require("@supabase/supabase-js");
const requireAuth = require("./_lib/requireAuth");
const { buildPoDocument } = require("./_lib/po-document");

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return resp(204, "");
  if (event.httpMethod !== "POST") return resp(405, { error: "Method not allowed" });

  const user = await requireAuth(event);
  if (!user) return resp(401, { error: "Not signed in" });

  let body;
  try { body = JSON.parse(event.body || "{}"); } catch { return resp(400, { error: "Invalid JSON" }); }
  const { po_id } = body;
  if (!po_id) return resp(400, { error: "po_id required" });

  const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return resp(500, { error: "Supabase env vars missing" });
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

  let po = null;
  try {
    const { data: found, error: poErr } = await supabase
      .from("purchase_orders").select("*").eq("id", po_id).single();
    if (poErr || !found) return resp(404, { error: "PO not found", detail: poErr?.message });
    po = found;

    const { supplier, pdf, email, vendorName, filename } = await buildPoDocument(supabase, po);

    return resp(200, {
      po_number: po.po_number,
      vendor_name: vendorName,
      filename,
      pdf_base64: Buffer.from(pdf).toString("base64"),
      vendor: supplier ? {
        id: supplier.id,
        name: supplier.name,
        contact_name: supplier.contact?.name || null,
        email: email.to || null,
        order_method: supplier.order_method || null,
        order_url: supplier.order_url || null,
      } : null,
      email,
    });
  } catch (err) {
    return resp(502, { error: "PO document failed", detail: err.message || String(err), po_number: po?.po_number || null, vendor_name: po?.vendor_name || null });
  }
};

function resp(status, bodyObj) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
    body: typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj),
  };
}
