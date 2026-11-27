
export function buildPackEcon(econRows, price, cogsPerCan = null) {
  const packMsrp = (pack, cans) =>
    price && typeof price === "object"
      ? (price[pack] != null ? Number(price[pack]) : 0)
      : (Number(price) || 0) * cans;
  const realCan = cogsPerCan != null && cogsPerCan !== "" && !isNaN(Number(cogsPerCan)) ? Number(cogsPerCan) : null;
  const byPack = {};
  for (const r of econRows || []) {
    (byPack[r.pack] = byPack[r.pack] || []).push({
      cans: Number(r.cans) || 0,
      mfg: Number(r.pack_mfg_cogs) || 0,
      inbound: Number(r.pack_inbound_freight) || 0,
    });
  }
  const m = {};
  for (const [pack, arr] of Object.entries(byPack)) {
    const cans = arr[0].cans;
    const avgInbound = arr.reduce((s, x) => s + x.inbound, 0) / arr.length;
    const mfg = realCan != null ? realCan * cans : arr.reduce((s, x) => s + x.mfg, 0) / arr.length;
    m[pack] = { cans, msrp: packMsrp(pack, cans), cogs: mfg + avgInbound, mfg, inbound: avgInbound, skus: arr.length };
  }
  const single = price && typeof price === "object" ? Number(price.single) : Number(price);
  const big = Object.values(m).sort((a, b) => b.cans - a.cans)[0];
  if (!m.single && single > 0 && big?.cans) {
    m.single = { cans: 1, msrp: single, cogs: big.cogs / big.cans, mfg: big.mfg / big.cans, inbound: big.inbound / big.cans, skus: big.skus };
  }
  return m;
}

export function channelPackEcon(pe, channel) {
  const p = pe || { cans: 0, msrp: 0, cogs: 0 };
  const retailM = (Number(channel?.retail_margin_pct) || 0) / 100;
  const distM = (Number(channel?.margin_pct) || 0) / 100;
  const comm = (Number(channel?.commission_pct) || 0) / 100;
  const fixed = Number(channel?.wholesale_per_can) > 0 ? Number(channel.wholesale_per_can) * p.cans : null;
  const twoTier = retailM > 0;
  const retailerPrice = fixed != null ? (twoTier ? fixed : p.msrp) : p.msrp * (1 - retailM);
  const wholesale = fixed != null ? (twoTier ? fixed * (1 - distM) : fixed) : retailerPrice * (1 - distM);
  const storeMargin = fixed != null && p.msrp > 0 ? (1 - fixed / p.msrp) * 100 : null;
  const netWholesale = wholesale * (1 - comm);
  const gmD = netWholesale - p.cogs;
  const gmP = netWholesale > 0 ? (gmD / netWholesale) * 100 : null;
  const takeRate = p.msrp > 0 ? (netWholesale / p.msrp) * 100 : null;
  return { msrp: p.msrp, cans: p.cans, cogs: p.cogs, retailerPrice, wholesale, netWholesale, gmD, gmP, takeRate, perCan: p.cans ? wholesale / p.cans : 0, twoTier, fixed: fixed != null, storeMargin };
}

export const BULK_CANS_PER_CASE = 24;
export const BULK_CASES_PER_PALLET = 100;
export const BULK_FREIGHT_PER_PALLET = 200;
export function bulkFreight(cans) {
  const cases = Math.ceil((Number(cans) || 0) / BULK_CANS_PER_CASE);
  const pallets = Math.max(cans > 0 ? 1 : 0, Math.ceil(cases / BULK_CASES_PER_PALLET));
  return { cases, pallets, cost: pallets * BULK_FREIGHT_PER_PALLET };
}

export function orderShipMonths(order) {
  const [y, mo] = String(order?.start_ym || "").split("-").map(Number);
  if (!y || !mo) return [];
  const base = (y - 2026) * 12 + mo;
  if (order.cadence === "once") return [base];
  const interval = order.cadence === "monthly" ? 1 : order.cadence === "quarterly" ? 3 : Math.max(1, Number(order.interval_months) || 1);
  const count = Math.max(1, Number(order.occurrences) || 1);
  const months = [];
  for (let k = 0; k < count; k++) months.push(base + interval * k);
  return months;
}

export function wholesaleByMonth({ orders = [], partners = [], channels = [], packEcon = {} } = {}) {
  const out = {};
  const add = (m, k, a) => {
    if (!m || m < 1 || m > 36 || !a) return;
    (out[m] = out[m] || { revenue: 0, cogs: 0, freight: 0, units: 0, cans: 0 });
    out[m][k] += a;
  };
  for (const o of orders) {
    if ((o.budget_mode || "forecast") === "off") continue;
    const partner = partners.find((p) => p.id === o.partner_id);
    const channel = channels.find((c) => c.id === partner?.channel_id);
    if (!channel || channel.pack === "keg") continue;
    const pe = channelPackEcon(packEcon[o.pack] || packEcon["12-pack"] || { cans: 12, msrp: 0, cogs: 0 }, channel);
    const ship = orderShipmentEconomics({ units: o.units, packEcon: pe, freightOverride: o.freight_override });
    for (const m of orderShipMonths(o)) {
      add(m, "revenue", ship.revenue); add(m, "cogs", ship.cogs); add(m, "freight", ship.freight);
      add(m, "units", Number(o.units) || 0); add(m, "cans", ship.cans);
    }
  }
  return out;
}

export function wholesaleFromAccounts({ accounts = [], channels = [], packEcon = {} } = {}) {
  const out = {};
  const add = (m, k, a) => {
    if (!m || m < 1 || m > 36 || !a) return;
    (out[m] = out[m] || { revenue: 0, cogs: 0, freight: 0, freightBilled: 0, units: 0, cans: 0 });
    out[m][k] += a;
  };
  const byKey = {};
  for (const c of channels) if (c.key) byKey[c.key] = c;
  for (const a of accounts) {
    const units = Number(a.order_units) || 0;
    if (units <= 0) continue;
    if ((a.order_budget_mode || "off") === "off") continue;
    const channel = byKey[a.channel_type];
    if (!channel || channel.pack === "keg") continue;
    const pack = a.order_pack || "12-pack";
    const pe = channelPackEcon(packEcon[pack] || packEcon["12-pack"] || { cans: 12, msrp: 0, cogs: 0 }, channel);
    const ship = orderShipmentEconomics({ units, packEcon: pe, freightOverride: a.order_freight_override });
    const absorbed = !!channel.freight_absorbed;
    const order = { start_ym: a.order_start_ym, cadence: a.order_cadence, interval_months: a.order_interval_months, occurrences: a.order_occurrences };
    for (const m of orderShipMonths(order)) {
      add(m, "revenue", ship.revenue); add(m, "cogs", ship.cogs);
      add(m, "freight", absorbed ? ship.freight : 0);
      add(m, "freightBilled", ship.freight);
      add(m, "units", units); add(m, "cans", ship.cans);
    }
  }
  return out;
}

export function orderShipmentEconomics({ units, packEcon, freightOverride }) {
  const u = Number(units) || 0;
  const netWholesale = packEcon?.netWholesale || 0;
  const cogsPerPack = packEcon?.cogs || 0;
  const cansPerPack = packEcon?.cans || 0;
  const cans = u * cansPerPack;
  const fr = bulkFreight(cans);
  const freight = freightOverride != null && freightOverride !== "" ? Number(freightOverride) : fr.cost;
  return {
    units: u, cans, revenue: u * netWholesale, cogs: u * cogsPerPack, freight,
    gross: u * (netWholesale - cogsPerPack), cases: fr.cases, pallets: fr.pallets, autoFreight: fr.cost,
  };
}
