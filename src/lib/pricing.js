
export const PACK_CANS = { single: 1, "4-pack": 4, "6-pack": 6, "8-pack": 8, "12-pack": 12, "24-pack": 24 };
export const PACK_PRICE_KEY = { single: "price_single", "4-pack": "price_4pack", "6-pack": "price_6pack", "8-pack": "price_8pack", "12-pack": "price_12pack", "24-pack": "price_24pack" };

export function readPackPrices(get, perCan = 7.49) {
  const num = (k) => { const v = get?.(k); return v != null && v !== "" && !isNaN(Number(v)) ? Number(v) : null; };
  const pc = Number(perCan) || 0;
  const out = { single: num("price_single") ?? pc };
  for (const [pack, cans] of Object.entries(PACK_CANS)) {
    if (pack === "single") continue;
    out[pack] = num(PACK_PRICE_KEY[pack]) ?? pc * cans;
  }
  return out;
}

export function perCanFromPacks(packPrices) {
  for (const pack of ["4-pack", "12-pack", "6-pack"]) {
    const v = packPrices?.[pack];
    if (v != null && PACK_CANS[pack]) return Number(v) / PACK_CANS[pack];
  }
  return 0;
}

export const DEFAULT_LINEUPS = {
  "4_8_12": {
    label: "4 · 8 · 12 · 24",
    packs: [
      { id: "4-pack", cans: 4, price: 29.96, share: 0.45 },
      { id: "8-pack", cans: 8, price: 49.99, share: 0.27 },
      { id: "12-pack", cans: 12, price: 69.99, share: 0.18 },
      { id: "24-pack", cans: 24, price: 139.99, share: 0.1 },
    ],
  },
};

export const DEFAULT_LINEUP_ID = "4_8_12";

export function readLineups(get) {
  const raw = get?.("pack_lineups");
  let parsed = null;
  if (typeof raw === "string" && raw.trim()) {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  } else if (raw && typeof raw === "object") {
    parsed = raw;
  }
  const mergePacks = (defPacks, storedPacks) => {
    if (!storedPacks || !storedPacks.length) return defPacks;
    const byId = {};
    storedPacks.forEach((p) => { if (p && p.id) byId[p.id] = p; });
    const merged = defPacks.map((dp) => (byId[dp.id]
      ? { ...dp, price: Number(byId[dp.id].price ?? dp.price), share: Number(byId[dp.id].share ?? dp.share) }
      : { ...dp, share: 0 }));
    storedPacks.forEach((sp) => { if (sp?.id && !defPacks.some((dp) => dp.id === sp.id)) merged.push(sp); });
    return merged;
  };
  const out = {};
  for (const id of Object.keys(DEFAULT_LINEUPS)) {
    out[id] = { label: DEFAULT_LINEUPS[id].label, packs: mergePacks(DEFAULT_LINEUPS[id].packs, parsed?.[id]?.packs) };
  }
  if (parsed) for (const id of Object.keys(parsed)) if (!out[id] && parsed[id]?.packs?.length) out[id] = { label: parsed[id].label || id, packs: parsed[id].packs };
  return out;
}

export function activeLineupId(get) {
  const v = get?.("pack_lineup_active");
  const id = typeof v === "string" && v.trim() ? v.trim() : DEFAULT_LINEUP_ID;
  return id;
}

export function activeLineup(get) {
  const lineups = readLineups(get);
  let id = activeLineupId(get);
  if (!lineups[id]) id = DEFAULT_LINEUP_ID;
  return { id, label: lineups[id].label, packs: lineups[id].packs };
}

export function isDefaultLineup(get) {
  return activeLineupId(get) === DEFAULT_LINEUP_ID;
}

function shareTotal(packs) {
  const t = (packs || []).reduce((s, p) => s + (Number(p.share) || 0), 0);
  return t > 0 ? t : 1;
}

const isBox = (r) => String(r?.product_code || "").startsWith("BOX-") && !String(r.product_code).startsWith("BOX-PLATE-");
export function boxPriceFor(cans, rows) {
  const p = (rows || []).filter((r) => isBox(r) && Number(r.cans_per_unit) === Number(cans) && Number(r.price_per_unit) > 0).map((r) => Number(r.price_per_unit));
  return p.length ? Math.min(...p) : 0;
}
export function boxPerOrder(packs, rows) {
  const t = shareTotal(packs);
  return (packs || []).reduce((s, p) => s + ((Number(p.share) || 0) / t) * boxPriceFor(p.cans, rows), 0);
}
export function boxPlates(rows) {
  return (rows || []).filter((r) => String(r?.product_code || "").startsWith("BOX-PLATE-")).reduce((s, r) => s + (Number(r.price_per_unit) || 0), 0);
}

export function avgCansPerOrder(packs) {
  const t = shareTotal(packs);
  return (packs || []).reduce((s, p) => s + (Number(p.share) || 0) * (Number(p.cans) || 0), 0) / t;
}

export function avgRevPerOrder(packs) {
  const t = shareTotal(packs);
  return (packs || []).reduce((s, p) => s + (Number(p.share) || 0) * (Number(p.price) || 0), 0) / t;
}

export function blendedPerCan(packs) {
  const cans = avgCansPerOrder(packs);
  return cans > 0 ? avgRevPerOrder(packs) / cans : 0;
}

export function freeShipPerOrder(packs, packFormats) {
  const t = shareTotal(packs);
  return (packs || []).reduce((s, p) => {
    const pf = (packFormats || []).find((x) => Number(x.cans) === Number(p.cans));
    const cost = pf?.ship_absorbed ? Number(pf.outbound_ship_cost) || 0 : 0;
    return s + ((Number(p.share) || 0) / t) * cost;
  }, 0);
}

export function shipFreePatch(row, on) {
  return { ship_absorbed: !!on, shipping_charged: on ? 0 : Number(row?.outbound_ship_cost) || 0 };
}
