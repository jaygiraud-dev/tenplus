
export const CANSUPPLY_ID = "cansupply";
export const PACK_CODES = { can: "12oz-sleek", end: "state-end-gold" };
const DEFAULTS = { can: { price: 0.30, moq: 5000 }, end: { price: 0.05, moq: 500 } };

export function readPackaging(suppliers) {
  const cs = (suppliers || []).find((s) => s.id === CANSUPPLY_ID);
  const prodByCode = (code) => (cs?.products || []).find((p) => p.code === code);
  const one = (which) => {
    const p = prodByCode(PACK_CODES[which]);
    const def = DEFAULTS[which];
    const tiers = Array.isArray(p?.price_tiers)
      ? p.price_tiers.map((t) => ({ min: Number(t.min) || 0, price: Number(t.price) || 0 })).filter((t) => t.price > 0).sort((a, b) => a.min - b.min)
      : null;
    return {
      code: PACK_CODES[which],
      price: p && p.unit_price != null && p.unit_price !== "" ? Number(p.unit_price) : def.price,
      moq: p && p.moq_each != null && p.moq_each !== "" ? Number(p.moq_each) : def.moq,
      step: p && Number(p.order_step) > 0 ? Number(p.order_step) : 0,
      roundUpAt: p && Number(p.step_round_up_at) > 0 ? Number(p.step_round_up_at) : null,
      tiers: tiers && tiers.length ? tiers : null,
    };
  };
  return { can: one("can"), end: one("end") };
}

export function packPriceAt(item, qty) {
  const tiers = item?.tiers;
  if (!tiers || !tiers.length) return item?.price || 0;
  let p = tiers[0].price;
  for (const t of tiers) if (qty >= t.min) p = t.price;
  return p;
}

export function packagingPerCan(pkg, qty) {
  return qty == null
    ? (pkg?.can?.price || 0) + (pkg?.end?.price || 0)
    : packPriceAt(pkg?.can, qty) + packPriceAt(pkg?.end, qty);
}
