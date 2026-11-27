
export const PO_ORDERED_STATUSES = ["sent", "confirmed", "received"];

export const poVendorFor = (risk) => risk.poVendorId || risk.supplierId;

export const isOrdered = (risk, orderedVendors) =>
  !!orderedVendors && orderedVendors.has(poVendorFor(risk));

export const orderedVendorSet = (pos = [], marks = []) => new Set([
  ...(pos || []).filter((p) => PO_ORDERED_STATUSES.includes(p.status)).map((p) => p.vendor_id),
  ...(marks || []).map((m) => m.vendor_id),
].filter(Boolean));

export const markVendorOrdered = (supabase, vendorId, kind = "ordered", { note = null, by = null } = {}) =>
  supabase.from("supply_order_marks").upsert({ vendor_id: vendorId, kind, note, marked_by: by, marked_at: new Date().toISOString() }, { onConflict: "vendor_id" });
