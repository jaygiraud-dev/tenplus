
import { freeShipPerOrder, boxPriceFor } from "./pricing.js";

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));

export function subPacks(lineupPacks, pct24 = 30) {
  const find = (n) => (lineupPacks || []).find((p) => Number(p.cans) === n);
  const p12 = find(12), p24 = find(24), s24 = clamp01(pct24 / 100);
  return [
    { id: "12-pack", cans: 12, price: Number(p12?.price) || 74.99, share: 1 - s24 },
    { id: "24-pack", cans: 24, price: Number(p24?.price) || 139.98, share: s24 },
  ].filter((p) => p.share > 0);
}

export function subDelivery(packs, discPct = 15) {
  const t = (packs || []).reduce((a, p) => a + p.share, 0) || 1;
  const cans = (packs || []).reduce((a, p) => a + (p.share / t) * p.cans, 0);
  const list = (packs || []).reduce((a, p) => a + (p.share / t) * p.price, 0);
  return { cans, list, paid: list * (1 - clamp01(discPct / 100)) };
}

export function subShipBox(packs, packFormats, boxRows) {
  const t = (packs || []).reduce((a, p) => a + p.share, 0) || 1;
  const ship = freeShipPerOrder(packs || [], packFormats || []);
  const box = (packs || []).reduce((a, p) => {
    const own = boxPriceFor(p.cans, boxRows || []);
    const b12 = boxPriceFor(12, boxRows || []);
    return a + (p.share / t) * (own || (p.cans > 12 && b12 ? Math.ceil(p.cans / 12) * b12 : 0));
  }, 0);
  return { ship, box };
}

export function monthsLeft(lostPct, months = 12) {
  const l = clamp01(lostPct / 100);
  let s = 0;
  for (let k = 0; k < months; k++) s += Math.pow(1 - l, k);
  return s;
}

export function laterOrders({ repeatRatePct, custChurnPct, subSharePct = 0, subChurnPct = 12, months = 12 }) {
  const s = clamp01(subSharePct / 100), rr = Math.max(0, Number(repeatRatePct) || 0) / 100;
  const repeats = (1 - s) * monthsLeft(custChurnPct, months) * rr;
  const deliveries = s * monthsLeft(subChurnPct, months);
  return { repeats, deliveries, total: repeats + deliveries };
}

export function customerValue({ first, repeat, sub, repeatRatePct, custChurnPct, subSharePct = 0, subChurnPct = 12, months = 12 }) {
  const o = laterOrders({ repeatRatePct, custChurnPct, subSharePct, subChurnPct, months });
  return { value: first + o.repeats * repeat + o.deliveries * sub, orders: 1 + o.total, ...o };
}
