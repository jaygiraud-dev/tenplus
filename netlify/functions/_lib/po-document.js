
const { renderPoPdf } = require("./po-pdf");
const { findSupplier, loadSuppliers, composeEmail } = require("./po-email");
const { vendorPack, vendorQuantity } = require("./vendor-units");
const { loadShipTo } = require("./ship-to");
const COPACK_SERVICE_CODES = new Set(require("../../../src/lib/poBuild.js").COPACK_SERVICE_CODES);

async function buildPoDocument(supabase, po) {
  const { data: lines, error: lerr } = await supabase
    .from("po_line_items").select("*").eq("po_id", po.id).order("sort_order");
  if (lerr) throw new Error(`PO lines didn't load — ${lerr.message}`);

  const supplier = findSupplier(await loadSuppliers(supabase), po);

  const keyOf = (l) => l.inv_code || l.code;
  const codes = [...new Set((lines || []).map(keyOf).filter(Boolean))];
  const bomMoq = {};
  if (codes.length) {
    const { data: bom } = await supabase
      .from("bom_items").select("cost_code, moq_qty").in("cost_code", codes);
    (bom || []).forEach((b) => { if (bomMoq[b.cost_code] == null) bomMoq[b.cost_code] = b.moq_qty; });
  }
  const priced = (lines || []).map((l) => {
    if (COPACK_SERVICE_CODES.has(l.code)) return l;
    const v = vendorQuantity(l, bomMoq[keyOf(l)], vendorPack(supplier, l.code));
    if (!v) return l;
    const vendorUnitPrice = v.qty > 0 ? (Number(l.line_total) || 0) / v.qty : null;
    return { ...l, vendor_qty_label: v.label, vendor_unit: v.unit, vendor_unit_price: vendorUnitPrice, vendor_note: v.note };
  });

  const vendorName = supplier?.name || po.vendor_name || "Vendor";
  const doc = { ...po, vendor_name: vendorName };
  const shipTo = await loadShipTo(supabase);
  const pdf = await renderPoPdf(doc, priced, shipTo);
  const email = composeEmail(doc, priced, supplier, shipTo);
  return { supplier, priced, pdf, email, vendorName, filename: `${po.po_number} — ${vendorName}.pdf` };
}

module.exports = { buildPoDocument };
