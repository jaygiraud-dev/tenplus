
import { useEffect, useRef } from "react";
import { eventBudgetMode, eventCash } from "./eventBudget.js";

const r2 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n) * 100) / 100);
const r0 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n)));
const r1 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n) * 10) / 10);

export function canon(v) {
  if (v == null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
}

export function useDeckMetrics(supabase, section, data, { enabled = true, delay = 1200 } = {}) {
  const serialized = data == null ? "" : JSON.stringify(data);
  const timer = useRef(null);
  useEffect(() => {
    if (!enabled || !serialized) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const next = JSON.parse(serialized);
      const { data: row } = await supabase.from("deck_metrics").select("data").eq("section", section).maybeSingle();
      if (row && canon(row.data) === canon(next)) return;
      await supabase
        .from("deck_metrics")
        .upsert({ section, data: next, updated_at: new Date().toISOString() }, { onConflict: "section" });
    }, delay);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, section, serialized, enabled, delay]);
}


function sensitivityPayload(s) {
  if (!s || !s.price || !s.base) return {};
  const fee = s.fee ?? 0.03, H = s.horizon ?? 12, aov = s.aov, price = s.price, cogs = s.baseCogs, cac = s.cac, perOrder = s.perOrder || 0;
  const co = ({ p = price, c = cogs, cans = aov, d = 0 } = {}) => cans * (p * (1 - d) * (1 - fee) - c) - perOrder;
  const life = (rr) => (s.later ? 1 + s.later.orders : 1 + (s.stillBuying ?? H) * rr);
  const ltv = (order, rr = s.repeat) => (s.later ? order + s.later.value : order * life(rr));
  const xs = (row) => (row?.cells || []).map((c) => r1(c.x));
  const row = (label) => (s.oneWay || []).find((r) => r.label === label);
  const list = co(), realized = co({ d: s.promo }), allPromo = co({ d: s.promoDepth });
  const grid = (s.twoWay?.grid || []).map((r) => r.map(r1));
  const flat = grid.flat();
  return {
    list_per_can: r2(price), aov_cans: aov, cac, repeat_pct: r0(s.repeat * 100),
    promo_depth_pct: r0(s.promoDepth * 100), promo_pct: r1(s.promo * 100), fee_pct: r1(fee * 100), per_order_cost: r2(perOrder),
    ltv_cac_list: r1(ltv(list) / cac), contribution_per_can_list: r2(list / aov),
    list_gross_per_can: r2(price - cogs), list_gross_margin_pct: r0(((price - cogs) / price) * 100),
    revenue_per_order: r2(aov * price), cogs_per_order: r2(aov * cogs), fee_per_order: r2(aov * price * fee),
    contribution_per_order: r2(s.base), contribution_margin_pct: r0((s.base / (aov * price)) * 100), contribution_per_can: r2(s.base / aov),
    ltv_cac_base: r1(s.baseLtvCac), ltv: r0(s.ltv ?? ltv(s.base)), lifetime_orders: r2(life(s.repeat)), payback_orders: r2(cac / s.base),
    blended_per_can: r2(price * (1 - s.promo)), ltv_cac_blended: r1(ltv(realized) / cac), contribution_per_can_blended: r2(realized / aov),
    all_promo_per_can: r2(price * (1 - s.promoDepth)), ltv_cac_all_promo: r1(ltv(allPromo) / cac), contribution_per_can_all_promo: r2(allPromo / aov),
    promo_drag_per_can: r2(price * s.promo),
    one_way: {
      cac: xs(row("CAC")), cac_vals: [13, cac, 30],
      aov: xs(row("AOV")), aov_vals: [s.aovLo, aov, s.aovHi],
      repeat: xs(row("Repeat")), repeat_vals: [r0((s.repeatLo ?? 0.05) * 100), r0(s.repeat * 100), r0((s.repeatHi ?? 0.15) * 100)],
      cogs: xs(row("COGS tier")), cogs_vals: [s.loTier?.run, null, s.hiTier?.run],
      promo: xs(row("Discount")), promo_vals: [r0((s.promoLo ?? 0) * 100), r0(s.promo * 100), r0((s.promoHi ?? 0) * 100)],
    },
    two_way: grid, two_way_cac: s.twoWay?.cacRows || [], two_way_repeat: (s.twoWay?.repCols || []).map((r) => r0(r * 100)),
    path: (s.path || []).map((p) => r1(p.ltvcac)), path_aov: s.aovHi, path_tier: s.hiTier?.run,
    ltv_cac_min: flat.length ? r1(Math.min(...flat)) : null, ltv_cac_max: flat.length ? r1(Math.max(...flat)) : null,
  };
}

export function unitEconomicsPayload({ packs, mfgPerCan, msrpPerCan, kavalactonesMg = 200, canOz = 12, cogsByTier, cogsSplitAtScale = null, sensitivity }) {
  const byPack = Object.fromEntries((packs || []).map((p) => [p.pack, p]));
  const twelve = byPack["12-pack"];
  const perCan = (p) => (p && p.cans ? r2(p.sell_price / p.cans) : null);
  const twelvePerCan = perCan(twelve);
  const ladder = (packs || [])
    .filter((p) => p && p.cans > 0 && p.sell_price != null)
    .sort((a, b) => a.cans - b.cans)
    .map((p) => ({ pack: p.pack, cans: p.cans, total: r2(p.sell_price), per_can: perCan(p) }));
  const entry = ladder[0] || null;
  return {
    msrp_per_can: r2(msrpPerCan),
    mfg_cogs_per_can: r2(mfgPerCan),
    gross_per_can: r2(msrpPerCan - mfgPerCan),
    gross_margin_pct: msrpPerCan ? r0(((msrpPerCan - mfgPerCan) / msrpPerCan) * 100) : null,
    pack_ladder: ladder,
    pack_ladder_label: ladder.map((p) => p.cans).join(" · "),
    entry_pack_cans: entry?.cans ?? null,
    entry_pack_total: entry?.total ?? null,
    entry_pack_per_can: entry?.per_can ?? null,
    price_4pack_per_can: perCan(byPack["4-pack"]),
    price_8pack_per_can: perCan(byPack["8-pack"]),
    price_12pack_per_can: twelvePerCan,
    price_12pack_total: r2(twelve?.sell_price),
    per_oz: twelvePerCan != null ? r2(twelvePerCan / canOz) : null,
    kavalactones_mg: kavalactonesMg,
    price_per_100mg: twelvePerCan != null ? r2(twelvePerCan / (kavalactonesMg / 100)) : null,
    cogs_by_tier: cogsByTier || null,
    ...(() => {
      const runs = Object.keys(cogsByTier || {}).map(Number).filter((n) => n > 0);
      if (!runs.length) return {};
      const top = Math.max(...runs), c = Number(cogsByTier[top]);
      const list = ladder.length ? r2(ladder.reduce((a, p) => a + p.total, 0) / ladder.reduce((a, p) => a + p.cans, 0)) : msrpPerCan;
      return { scale_run_size: top, mfg_cogs_at_scale: r2(c), list_gross_per_can_at_scale: r2(list - c), list_gross_margin_pct_at_scale: list ? r0(((list - c) / list) * 100) : null };
    })(),
    cogs_split_at_scale: cogsSplitPayload(cogsSplitAtScale),
    ...sensitivityPayload(sensitivity),
  };
}

export function cogsSplitPayload(split) {
  if (!split) return null;
  const parts = ["ingredients", "packaging", "copack"].map((k) => [k, Number(split[k]) || 0]);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  if (!(total > 0)) return null;
  const out = {};
  let pctLeft = 100;
  parts.forEach(([k, v], i) => {
    out[k] = Math.round(v * 1000) / 1000;
    const p = i === parts.length - 1 ? pctLeft : Math.round((v / total) * 100);
    out[`${k}_pct`] = p; pctLeft -= p;
  });
  return out;
}

export function channelsPayload({ channels }) {
  const list = (channels || []).filter((c) => c.net_wholesale > 0);
  if (!list.length) return null;
  const ref =
    list.find((c) => /special/i.test(c.name || "")) ||
    [...list].sort((a, b) => (b.gross_margin_pct || 0) - (a.gross_margin_pct || 0))[0];
  return {
    reference_channel: ref.name,
    wholesale_per_can: r2(ref.net_wholesale / (ref.cans || 12)),
    wholesale_price: r2(ref.net_wholesale),
    cogs: r2(ref.cogs),
    contribution: r2(ref.gross_margin_$),
    margin_pct: ref.gross_margin_pct != null ? Math.round(ref.gross_margin_pct) : null,
  };
}

export function payrollFor(people, m) {
  const ym = `${2026 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, "0")}`;
  return (people || []).reduce((s, p) => {
    if (p.active === false) return s;
    const on = (!p.start_date || String(p.start_date).slice(0, 7) <= ym) && (!p.end_date || String(p.end_date).slice(0, 7) >= ym);
    return s + (on ? Number(p.monthly_cost) || 0 : 0);
  }, 0);
}

export function eventCashFor(events, m) {
  return (events || []).reduce((s, e) => {
    if (eventBudgetMode(e) === "off" || !e.event_date) return s;
    const [y, mo] = String(e.event_date).split("-").map(Number);
    if ((y - 2026) * 12 + mo !== m) return s;
    return s + eventCash(e);
  }, 0);
}

function pctSplit(parts, total) {
  const keys = Object.keys(parts);
  if (!total) return Object.fromEntries(keys.map((k) => [k, null]));
  const raw = keys.map((k) => (parts[k] / total) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - floors[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; floors[i] += 1; left -= 1; }
  return Object.fromEntries(keys.map((k, i) => [k, floors[i]]));
}

export function growthPayload({ rows, minCash, endAccounts, askAmount = 1_000_000, runRate, cogsPerCan, fixedOpex = 0, startCash: startCashIn, people = [], events = [], runSizeAtScale = null, cogsAtScale = null, barCansPerMonth = 0, clubCansPerMonth = 0, wsFreightPerCan = 0, d2c = null, ltvCac = null }) {
  if (!rows?.length) return null;
  const byYear = {};
  for (const r of rows) {
    const y = 2026 + Math.floor((r.m - 1) / 12);
    const b = (byYear[y] ||= { revenue: 0, d2c_cans: 0, ws_cans: 0, d2c_rev: 0, ws_rev: 0 });
    b.revenue += (r.d2cRev || 0) + (r.wsRev || 0);
    b.d2c_cans += r.d2cCans || 0;
    b.ws_cans += r.wsCans || 0;
    b.d2c_rev += r.d2cRev || 0;
    b.ws_rev += r.wsRev || 0;
  }
  const cans = rows.reduce((a, r) => a + (r.d2cCans || 0) + (r.wsCans || 0), 0);
  const d2cCans = rows.reduce((a, r) => a + (r.d2cCans || 0), 0);
  const wsCans = rows.reduce((a, r) => a + (r.wsCans || 0), 0);
  const d2cRev = rows.reduce((a, r) => a + (r.d2cRev || 0), 0);
  const wsRev = rows.reduce((a, r) => a + (r.wsRev || 0), 0);
  const startCash = startCashIn != null ? startCashIn : rows[0] ? rows[0].cash - rows[0].net : 0;
  const maxDraw = Math.max(0, startCash - minCash);
  const rollHasPeople = rows.some((r) => r.payroll != null);
  let cashP = startCash, minCashP = startCash, minCashM = null, payrollTotal = 0, eventTotal = 0;
  for (const r of rows) {
    const pay = rollHasPeople ? (r.payroll || 0) : payrollFor(people, r.m);
    const ev = rollHasPeople ? (r.eventCash || 0) : eventCashFor(events, r.m);
    payrollTotal += pay; eventTotal += ev;
    cashP += (r.net || 0) - (rollHasPeople ? 0 : pay + ev);
    if (cashP < minCashP) { minCashP = cashP; minCashM = r.m; }
  }
  const maxDrawP = Math.max(0, startCash - minCashP);
  const cogsTot = rows.reduce((a, r) => a + ((r.d2cCans || 0) + (r.wsCans || 0)) * (r.costPerCan || 0), 0);
  const feesTot = rows.reduce((a, r) => a + (r.platformFees || 0), 0);
  const freightTot = rows.reduce((a, r) => a + (r.wsFreight != null ? r.wsFreight : (r.wsCans || 0) * wsFreightPerCan), 0);
  const channelTot = feesTot + freightTot;
  const revTot = d2cRev + wsRev;
  const y27 = rows.filter((r) => 2026 + Math.floor((r.m - 1) / 12) === 2027);
  const rev27 = y27.reduce((a, r) => a + (r.d2cRev || 0) + (r.wsRev || 0), 0);
  const cogs27 = y27.reduce((a, r) => a + ((r.d2cCans || 0) + (r.wsCans || 0)) * (r.costPerCan || 0), 0);
  const eventCash = eventTotal;
  const spend = {
    production: rows.reduce((a, r) => a + (r.prodCash || 0), 0),
    growth: rows.reduce((a, r) => a + (r.adSpend || 0) + (r.seedCost || 0) + (r.wsFreight || 0), 0) + eventCash,
    team: payrollTotal,
    working: rows.reduce((a, r) => a + (r.opex != null ? r.opex : fixedOpex) + (r.contingency || 0) + (r.shrinkage || 0), 0),
  };
  const spendTot = Object.values(spend).reduce((a, b) => a + b, 0) || 1;
  const wsPerCan = wsCans ? wsRev / wsCans : null;
  const last = rows[rows.length - 1];
  const exitProfit = last
    ? (last.d2cRev || 0) + (last.wsRev || 0) - ((last.d2cCans || 0) + (last.wsCans || 0)) * (last.costPerCan || 0) - (last.platformFees || 0)
      - (last.adSpend || 0) - (last.seedCost || 0) - (last.opex != null ? last.opex : fixedOpex) - (rollHasPeople ? (last.payroll || 0) : payrollFor(people, last.m))
      - (rollHasPeople ? (last.eventCash || 0) : eventCashFor(events, last.m)) - (last.shrinkage || 0) - (last.contingency || 0)
      - (last.wsFreight != null ? last.wsFreight : (last.wsCans || 0) * wsFreightPerCan)
    : null;
  return {
    run_rate: r0(runRate),
    gm_horizon_pct: revTot ? r0(((revTot - cogsTot) / revTot) * 100) : null,
    gm_2027_pct: rev27 ? r0(((rev27 - cogs27) / rev27) * 100) : null,
    blended_contribution_pct: revTot ? r0(((revTot - cogsTot - channelTot) / revTot) * 100) : null,
    blended_contribution_per_can: cans ? r2((revTot - cogsTot - channelTot) / cans) : null,
    total_contribution: r0(revTot - cogsTot - channelTot),
    ws_freight_per_can: r2(wsFreightPerCan) || 0,
    ws_freight_total: r0(freightTot),
    d2c_rev_pct: revTot ? r0((d2cRev / revTot) * 100) : null,
    ws_rev_pct: revTot ? r0((wsRev / revTot) * 100) : null,
    ws_contribution_per_can: wsPerCan != null && cogsPerCan != null ? r2(wsPerCan - cogsPerCan) : null,
    ws_margin_pct: wsPerCan && cogsPerCan != null ? r0(((wsPerCan - cogsPerCan) / wsPerCan) * 100) : null,
    bar_revenue_24: wsPerCan != null && barCansPerMonth ? r0(barCansPerMonth * 24 * wsPerCan) : null,
    club_revenue_24: wsPerCan != null && clubCansPerMonth ? r0(clubCansPerMonth * 24 * wsPerCan) : null,
    bar_contribution_24: cogsAtScale != null && wsPerCan != null && barCansPerMonth ? r0(barCansPerMonth * 24 * (wsPerCan - cogsAtScale)) : null,
    club_contribution_24: cogsAtScale != null && wsPerCan != null && clubCansPerMonth ? r0(clubCansPerMonth * 24 * (wsPerCan - cogsAtScale)) : null,
    run_size_at_scale: runSizeAtScale || null,
    cogs_at_scale: r2(cogsAtScale),
    ws_contribution_at_scale: wsPerCan != null && cogsAtScale != null ? r2(wsPerCan - cogsAtScale - wsFreightPerCan) : null,
    ws_margin_at_scale_pct: wsPerCan && cogsAtScale != null ? r0(((wsPerCan - cogsAtScale - wsFreightPerCan) / wsPerCan) * 100) : null,
    payroll_horizon: r0(payrollTotal),
    event_spend: r0(eventCash),
    max_cash_draw_with_payroll: r0(maxDrawP),
    trough_month: minCashM,
    cash_positive_month: minCashM != null && minCashM < (rows[rows.length - 1]?.m ?? 0) ? minCashM + 1 : null,
    ask_headroom_with_payroll: maxDrawP > 0 ? r2(askAmount / maxDrawP) : null,
    spend_pct: pctSplit(spend, spendTot),
    spend: Object.fromEntries(Object.entries(spend).map(([k, v]) => [k, r0(v)])),
    exit_month_operating_profit: r0(exitProfit),
    revenue_by_year: Object.fromEntries(Object.entries(byYear).map(([y, b]) => [y, r0(b.revenue)])),
    horizon_last_month: rows[rows.length - 1]?.m ?? null,
    max_cash_draw: r0(maxDraw),
    min_cash: r0(minCash),
    ask_amount: askAmount,
    ask_headroom_x: maxDraw > 0 ? r2(askAmount / maxDraw) : null,
    horizon_cans: r0(cans),
    horizon_revenue: r0(d2cRev + wsRev),
    d2c_vol_pct: cans ? r0((d2cCans / cans) * 100) : null,
    ws_vol_pct: cans ? r0((wsCans / cans) * 100) : null,
    d2c_realized_per_can: d2cCans ? r2(d2cRev / d2cCans) : null,
    ws_realized_per_can: wsCans ? r2(wsRev / wsCans) : null,
    ws_rev_2027: r0(y27.reduce((a, r) => a + (r.wsRev || 0), 0)),
    d2c_rev_2027: r0(y27.reduce((a, r) => a + (r.d2cRev || 0), 0)),
    d2c_cans_2027: r0(y27.reduce((a, r) => a + (r.d2cCans || 0), 0)),
    d2c_orders_2027: r0(y27.reduce((a, r) => a + (r.d2cOrders || 0), 0)),
    ad_spend_2027: r0(y27.reduce((a, r) => a + (r.adSpend || 0), 0)),
    d2c_exit_run_rate: last ? r0((last.d2cRev || 0) * 12) : null,
    d2c_by_month: Object.fromEntries(y27.map((r) => [r.m, r0(r.d2cRev || 0)])),
    d2c: d2c || null,
    ltv_cac_2027: ltvCac && ltvCac.cac ? { ratio: r1(ltvCac.ratio), ltv: r0(ltvCac.ltv), cac: r2(ltvCac.cac), orders: r2(ltvCac.orders) } : null,
    wholesale_doors: r0(endAccounts?.total),
    kava_bar_doors: r0(endAccounts?.bars),
    club_doors: r0(endAccounts?.clubs),
  };
}
