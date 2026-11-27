
const SUPPLIER_DOC_ROW = 3;

const { shipToFrom } = require("./ship-to");

const norm = (s) => String(s || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]/g, "");

const PO_VENDOR_ALIAS = { packaging: "cansupply", sol_nutra: "v_1779305022410" };

function findSupplier(suppliers, po) {
  const id = PO_VENDOR_ALIAS[po.vendor_id] || po.vendor_id;
  const byId = suppliers.find((s) => s.id === id);
  if (byId) return byId;
  const want = norm(po.vendor_name);
  if (!want) return null;
  const exact = suppliers.find((s) => norm(s.name) === want);
  if (exact) return exact;
  return suppliers.find((s) => {
    const have = norm(s.name);
    return have && (have.startsWith(want) || want.startsWith(have));
  }) || null;
}

async function loadSuppliers(supabase) {
  try {
    const { data: row } = await supabase.from("acme").select("tasks").eq("id", SUPPLIER_DOC_ROW).single();
    const doc = row?.tasks ? (typeof row.tasks === "string" ? JSON.parse(row.tasks) : row.tasks) : null;
    return Array.isArray(doc?.suppliers) ? doc.suppliers : [];
  } catch { return []; }
}

const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const recipientFor = (supplier) => {
  const c = supplier?.contact || {};
  return String(c.order_email || c.email || "").trim();
};

function composeEmail(po, lines, supplier, ship = shipToFrom(null)) {
  const contact = supplier?.contact || {};
  const to = recipientFor(supplier);
  const firstName = String(contact.name || "").trim().split(/\s+/)[0];

  const items = (lines || [])
    .map((l) => {
      const ours = `${(Number(l.qty) || 0).toLocaleString()} ${l.unit || ""}`.trim();
      const qty = l.vendor_qty_label ? `${l.vendor_qty_label} (${ours})` : ours;
      const note = (l.vendor_note ? `\n      ${l.vendor_note}` : "") + (l.note ? `\n      ${l.note}` : "");
      return `  • ${l.description} — ${qty}${note}`;
    })
    .join("\n");

  const body = [
    firstName ? `Hi ${firstName},` : "Hello,",
    "",
    `Please find purchase order ${po.po_number} attached from Evergreen Elixirs US Ltd.`,
    "",
    items,
    "",
    `Order total: ${money(po.subtotal)}`,
    po.delivery_by ? `Required delivery: ${po.delivery_by}` : null,
    "",
    "Ship to:",
    ...[ship.name, ...ship.lines].map((l) => `  ${l}`),
    ...(ship.notes.length ? ["", "Delivery instructions:", ...ship.notes.map((n) => `  • ${n}`)] : []),
    "",
    `Please quote freight to ${ship.cityState || "the ship-to address"} as a separate line item on your order confirmation and invoice.`,
    "",
    "Could you please accept and confirm this order, along with the expected ship date?",
  ].filter((l) => l !== null).join("\n");

  return { to, subject: `ACME Purchase Order ${po.po_number} — ${po.vendor_name || ""}`.trim(), body };
}

module.exports = { findSupplier, loadSuppliers, composeEmail, recipientFor, PO_VENDOR_ALIAS };
