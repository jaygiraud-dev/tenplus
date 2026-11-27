
export const COMPANY = {
  legal: "Your Company Inc.",
  dba: "TenPlus",
  street: "",
  cityStateZip: "",
  country: "United States",
  ein: "",
  site: "",
};

const SKU_LABEL = {
  "pear-green-tea": "HYDRATION — Pear Green Tea",
  "lime-hibiscus": "HYDRATION — Lime Hibiscus",
  "pear-green-tea-inspire": "INSPIRE — Pear Green Tea (kratom, R&D)",
  "lime-hibiscus-inspire": "INSPIRE — Lime Hibiscus (kratom, R&D)",
};

const VENDOR_ALIAS = { sol_nutra: "v_1779305022410" };

const GUESS   = /ESTIMATE|ASSUMED/i;
const DERIVED = /BOM-derived|≈|pending refresh|needs re-add|needs (a )?(vendor )?quote|awaiting (written )?confirmation/i;
const MOQ_TBD = /MOQ TBD/i;

export const priceUnconfirmed = (note) => GUESS.test(note || "") || DERIVED.test(note || "");


const COA_RE = /\b(coa|c\.o\.a\.?|certificates? of analysis)\b/i;
const STOP = new Set(["the","and","for","with","nat","natural","type","organic","flavor","flavour","extract","clean","label","juice","concentrate","brix"]);
const tokens = str => String(str || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w));

export function findCoa(docs, supplierId, item) {
  const mine = (docs || []).filter(d => d.supplier_id === supplierId && (COA_RE.test(d.title || "") || COA_RE.test(d.notes || "")));
  if (!mine.length) return null;
  const code = String(item.code || "").toLowerCase();
  const want = tokens(item.ingredient);
  return mine.find(d => {
    const hay = ((d.title || "") + " " + (d.notes || "")).toLowerCase();
    if (code && hay.includes(code)) return true;
    const shared = want.filter(w => hay.includes(w));
    return shared.length >= 2;
  }) || null;
}

const money = n => "$" + (Number.isInteger(n) ? n : n.toFixed(n < 1 ? 3 : 2));
const qty   = n => (n == null ? "?" : String(Math.round(n * 100) / 100));

function bulletFor(item) {
  const { guess, derived, moqTbd } = item.flags;
  let line = `• ${item.ingredient} — SKU ${item.code || "n/a"}`;
  line += ` — MOQ ${moqTbd ? "please confirm" : qty(item.moq) + " " + item.unit}`;
  if (item.price == null)  line += " — price: please quote";
  else if (guess)          line += ` — ${money(item.price)}/${item.priceUnit} (indicative only — we don't have your quote on file; please quote)`;
  else if (derived)        line += ` — ${money(item.price)}/${item.priceUnit} (from an older quote — please confirm or update)`;
  else                     line += ` — ${money(item.price)}/${item.priceUnit}`;
  if (item.tiers.length) {
    line += "\n     volume tiers on file: " +
      item.tiers.map(t => `${qty(t.min)}${t.unit}+ at ${money(t.price)}/${t.unit}`).join("; ");
  }
  line += `\n     for: ${item.skus.join(" and ")}`;
  return line;
}

export function buildBody({ contactName, items, sender, productionWhen }) {
  const first = (contactName || "").split(/[\s,]/)[0] || "there";
  const needCoa = items.filter(i => !i.coa);
  const coaAsk = needCoa.length
    ? `\n\n3. Could you also send the current Certificate of Analysis for ${
        needCoa.length === items.length
          ? (items.length === 1 ? "this item" : "these items")
          : needCoa.map(i => i.ingredient).join(", ")
      }? We don't have one on file, and our co-packer is cGMP certified — they need a current CoA for every incoming ingredient to clear it through their QA checks before we can run.`
    : "";
  return `Hi ${first},

I'm ${sender.name} at TenPlus (${COMPANY.legal}), a canned kava beverage brand based in Springfield, WA. We're scheduling our first production run for ${productionWhen} at our co-packer in Denver, CO, and we'd like to place an order with you for the following:

${items.map(bulletFor).join("\n\n")}

Quantities: we're finalising the run size now, so please assume at least the MOQ on each line unless you're able to release less.

${needCoa.length ? "Three" : "Two"} things would help us a lot:

1. Please confirm the pricing and MOQ above are current as we have them, or send corrections — several of these came off older quotes.

2. If you can release a smaller quantity than the MOQ for a first run, or turn an order around faster than your standard lead time, please tell us. Both change how we schedule, and we'd rather plan around your real numbers than our assumptions.${coaAsk}

We'll send over a completed credit application to open the account. If you'd rather we use your own form, reply with it attached and we'll turn it around the same day.

Our details for your records:

${COMPANY.legal} (DBA ${COMPANY.dba})
${COMPANY.street}
${COMPANY.cityStateZip}
${COMPANY.country}
EIN ${COMPANY.ein}
${COMPANY.site}

Thanks very much,

${sender.name}
TenPlus
${sender.email}
${COMPANY.site}`;
}

export function buildVendorEmails({ bom, prices, suppliers, documents, sender, skus, productionWhen = "the end of September" }) {
  const byVendor = new Map();
  const rnd = new Set((skus || []).filter((s) => String(s.stage || "production") === "rnd").map((s) => s.id));

  for (const b of bom || []) {
    if (rnd.has(b.sku_id)) continue;
    const vid = VENDOR_ALIAS[b.vendor_id] || b.vendor_id;
    const sup = (suppliers || []).find(s => s.id === vid);
    if (!sup || sup.inactive) continue;
    if (!byVendor.has(sup.id)) byVendor.set(sup.id, { supplier: sup, items: new Map() });
    const V = byVendor.get(sup.id);
    const key = b.vendor_product_code || b.ingredient;
    if (!V.items.has(key)) {
      V.items.set(key, {
        ingredient: b.ingredient, code: b.vendor_product_code, costCode: b.cost_code, unit: b.purchase_unit,
        moq: b.moq_qty, skus: [], notes: [],
      });
    }
    const it = V.items.get(key);
    const label = SKU_LABEL[b.sku_id] || b.sku_id;
    if (!it.skus.includes(label)) it.skus.push(label);
    if (b.note && !it.notes.includes(b.note)) it.notes.push(b.note);
  }

  for (const V of byVendor.values()) {
    for (const it of V.items.values()) {
      const rows = (prices || []).filter(p =>
        (VENDOR_ALIAS[p.vendor_id] || p.vendor_id) === V.supplier.id && p.product_code === (it.costCode || it.code));
      const base = rows.find(r => !r.min_qty) || rows[0] || null;
      it.price     = base ? base.price_per_unit : null;
      it.priceUnit = base ? base.unit : it.unit;
      it.tiers     = rows.filter(r => r.min_qty > 0).sort((a, b) => a.min_qty - b.min_qty)
                         .map(r => ({ min: r.min_qty, price: r.price_per_unit, unit: r.unit }));
      const note = (base?.note || "") + " " + it.notes.join(" ");
      it.flags = { guess: base ? GUESS.test(note) : true, derived: DERIVED.test(note), moqTbd: MOQ_TBD.test(note) || it.moq == null };
      it.coa = findCoa(documents, V.supplier.id, it);
    }
  }

  return [...byVendor.values()]
    .map(V => {
      const items = [...V.items.values()].sort((a, b) => a.ingredient.localeCompare(b.ingredient));
      const contact = V.supplier.contact || {};
      return {
        vendorId: V.supplier.id,
        name: V.supplier.name,
        to: contact.order_email || contact.email || "",
        contactName: contact.name || "",
        items,
        subject: "TenPlus — end of September production run: order + pricing/MOQ confirmation",
        body: buildBody({ contactName: contact.name, items, sender, productionWhen }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
