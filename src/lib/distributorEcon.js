import { channelPackEcon } from "./channelEconomics.js";

export const DISTRIBUTOR_CHANNEL_KEY = "distributor_keytrax";
export const TARGET_GM_KEY = "distributor_target_gm_pct";
export const MARGIN_QUOTE_KEY = "distributor_margin_quote";
export const DEFAULT_TARGET_GM = 40;

const n = (v) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));

export function floorPricePerCan({ cogsPerCan, targetGmPct = DEFAULT_TARGET_GM, commissionPct = 0 } = {}) {
  const cogs = n(cogsPerCan);
  const t = (n(targetGmPct) ?? DEFAULT_TARGET_GM) / 100;
  const c = (n(commissionPct) ?? 0) / 100;
  if (cogs == null || cogs <= 0 || t >= 1 || t < 0 || c >= 1 || c < 0) return null;
  return cogs / ((1 - t) * (1 - c));
}

export function readTargetGm(v) {
  const x = n(v);
  return x != null && x >= 0 && x < 100 ? x : DEFAULT_TARGET_GM;
}

export function marginSource(quote) {
  const q = String(quote || "").trim();
  return q ? { assumption: false, label: `Quoted: ${q}` } : { assumption: true, label: "Assumption — no distributor has quoted" };
}

export function distributorStack(pe, channel, { targetGmPct = DEFAULT_TARGET_GM } = {}) {
  const e = channelPackEcon(pe, channel);
  const cans = e.cans || 0;
  if (!cans) return null;
  const per = (x) => (x == null ? null : x / cans);
  const retailM = n(channel?.retail_margin_pct) ?? 0;
  const distM = n(channel?.margin_pct) ?? 0;
  const commission = n(channel?.commission_pct) ?? 0;
  const target = readTargetGm(targetGmPct);
  const shelf = per(e.msrp);
  const retailerPays = per(e.retailerPrice);
  const tenplusPrice = per(e.wholesale);
  const net = per(e.netWholesale);
  const cogs = per(e.cogs);
  const floor = floorPricePerCan({ cogsPerCan: cogs, targetGmPct: target, commissionPct: commission });
  const keep = (1 - retailM / 100) * (1 - distM / 100);
  const shelfAtFloor = floor != null && !e.fixed && keep > 0 ? floor / keep : null;
  return {
    pack: channel?.pack || null, cans,
    shelf, retailerPays, tenplusPrice, net, cogs,
    retailerMarginPct: e.fixed && !e.twoTier ? e.storeMargin : retailM,
    distributorMarginPct: distM, commissionPct: commission,
    tenplusGmPct: e.gmP, tenplusGmPerCan: per(e.gmD),
    targetGmPct: target, floor, shelfAtFloor,
    headroom: floor != null && tenplusPrice != null ? tenplusPrice - floor : null,
    belowFloor: floor != null && tenplusPrice != null ? tenplusPrice < floor - 1e-9 : false,
  };
}
