
const UNIT_WORDS = "gallons?|gal|kilos?|kgs?|pounds?|lbs?|lit(?:re|er)s?|grams?|drums?|pails?|cases?|bags?|totes?|units?|kg|lb|oz|ea|lt|l|g";

const CANON = (u) => {
  const t = String(u || "").toLowerCase().replace(/\.$/, "");
  if (/^gal/.test(t)) return "gal";
  if (/^(lb|pound)/.test(t)) return "lb";
  if (/^(kg|kilo)/.test(t)) return "kg";
  if (/^(g|gram)/.test(t)) return "g";
  if (/^(l|lt|lit)/.test(t)) return "L";
  if (/^oz/.test(t)) return "oz";
  if (/^drum/.test(t)) return "drum";
  if (/^pail/.test(t)) return "pail";
  if (/^case/.test(t)) return "case";
  if (/^bag/.test(t)) return "bag";
  if (/^tote/.test(t)) return "tote";
  return t;
};

function parseMeasure(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (/^\s*\$/.test(text)) return null;

  const re = new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*(${UNIT_WORDS})\\b`, "gi");
  const found = [...text.matchAll(re)].map((m) => ({
    qty: Number(m[1].replace(/,/g, "")),
    unit: CANON(m[2]),
  })).filter((m) => isFinite(m.qty) && m.qty > 0);
  if (!found.length) return null;

  const CONTAINER = ["drum", "pail", "case", "bag", "tote", "unit", "ea"];
  if (found.length > 1 && CONTAINER.includes(found[0].unit) && found[0].qty === 1) {
    return { ...found[1], container: found[0].unit };
  }
  return found[0];
}

function vendorPack(supplier, code) {
  if (!supplier) return null;
  const products = Array.isArray(supplier.products) ? supplier.products : [];
  const want = String(code || "").toLowerCase().trim();
  const product = want
    ? products.find((p) => String(p.code || "").toLowerCase().trim() === want)
    : null;

  for (const [source, raw] of [
    ["product", product?.moq],
    ["product", product?.pack_size],
    ["vendor", supplier.moq],
    ["vendor", supplier.pack_size],
  ]) {
    const text = String(raw ?? "").trim();
    if (!text) continue;
    const parsed = parseMeasure(text);
    if (parsed) return { ...parsed, text, source, matchedProduct: !!product };
    return { qty: null, unit: null, text, source, matchedProduct: !!product };
  }
  return null;
}

const IN_GRAMS = { kg: 1000, lb: 453.592, g: 1, oz: 28.3495 };

function sameMinimum(pack, bomMoq, ourUnit) {
  const theirs = IN_GRAMS[pack.unit];
  const ours = IN_GRAMS[ourUnit];
  if (!theirs || !ours) return true;
  const ratio = (pack.qty * theirs) / (bomMoq * ours);
  return ratio > 0.98 && ratio < 1.02;
}

function vendorQuantity(line, bomMoq, pack) {
  const ourQty = Number(line?.qty) || 0;
  const ourUnit = line?.unit || "";
  if (!pack) return null;

  if (pack.unit && CANON(pack.unit) === CANON(ourUnit)) return null;

  const moq = Number(bomMoq) || 0;
  const scalable = pack.qty > 0 && moq > 0 && ourQty > 0;
  if (scalable && sameMinimum(pack, moq, ourUnit)) {
    const multiples = ourQty / moq;
    const whole = Math.round(multiples);
    if (whole >= 1 && Math.abs(multiples - whole) < 0.005) {
      const qty = Math.round(pack.qty * whole * 1000) / 1000;
      return {
        qty,
        unit: pack.unit,
        label: `${qty.toLocaleString()} ${pack.unit}`,
        note: null,
      };
    }
  }

  return { qty: null, unit: null, label: null, note: `Vendor ${pack.source === "product" ? "pack" : "MOQ"}: ${pack.text}` };
}

module.exports = { parseMeasure, vendorPack, vendorQuantity };
