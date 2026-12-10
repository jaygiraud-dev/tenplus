import { useEffect, useMemo, useRef, useState } from "react";
import { readPackaging } from "../../lib/packaging";
import { buildPriceIndex, packagingLines, computeRunCost, lowestCost, copackerPackaging, readCopacker, COPACKER_SETTING } from "../../lib/runCost";
import { loadBom, productionSkus, flavorRatioFor, SALES_MIX_KEY } from "../../lib/bom";
import { buildSchedule } from "../../lib/productionSchedule";
import { readLineups, activeLineupId, blendedPerCan, avgCansPerOrder, DEFAULT_LINEUP_ID, freeShipPerOrder, boxPerOrder, boxPriceFor, boxPlates } from "../../lib/pricing";
import { subPacks, subDelivery, subShipBox, customerValue } from "../../lib/customerValue";
import { SELLING } from "../../lib/cashModel";
import { useDeckMetrics, growthPayload, payrollFor, eventCashFor } from "../../lib/deckMetrics";
import { pingModelSync, onModelSync, openGeChartWindow } from "../../lib/modelSync";
import EngineDiagram from "./EngineDiagram";
import MoreInfo from "../MoreInfo";
import { normEvents, financingInflows, debtOutflows } from "../../lib/financing";
import { Tile, TileRow } from "../ui";
import { driverNum, driverMin as minFor, MONTH_DRIVERS, shownMonth, storedMonth, doorSignings, DATE_DRIVERS, monthIso, modelMonthOf } from "../../lib/growthDrivers";
import { forecastOpening } from "../../lib/cashOnHand";
import { channelPackEcon, BULK_CANS_PER_CASE, BULK_CASES_PER_PALLET, BULK_FREIGHT_PER_PALLET } from "../../lib/channelEconomics";


const DRIVER_KEY = "growth_engine_drivers";

const MONO = "JetBrains Mono, monospace";
const FALLBACK_TIERS = [12000, 24000, 50000, 100000, 120000];
const MAX_MONTH = 36;
const SHOW_FROM = 13;
const DECK_END_M = 24;

const monShort = (m) => {
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[(m - 1) % 12]} ${String(26 + Math.floor((m - 1) / 12)).padStart(2, "0")}`;
};

const CASE_CANS = 24;
const DEFAULT_DOOR_MIX = { fl_rr_local: 50, wholesale_marketplace: 50 };

const DEFAULTS = {
  startMonth: 7, horizon: 36, startCash: 0, monthlyOpex: 1000,
  opex2027: 0,
  financingMode: "committed",
  startAdSpend: 500, adGrowthPct: 15, adStartMonth: 7,
  adSpendCap: 50000,
  adCapLater: 0, adCapLaterFrom: 0,
  creatorsRampTo: 0, creatorsRampFrom: 0, creatorsRampEnd: 0,
  custPerDoorMo: 0,
  casesPerDoorTo: 0, casesRampFrom: 0, casesRampEnd: 0,
  cac: 18,
  cacAtCap: 30,
  adHeroCans: 12,
  avgOrderCans: 7, discountPct: 20, repeatRatePct: 15, organicRefPct: 3,
  custChurnPct: 8,
  hitFullRateCreators: 25, hitScenario: "base",
  travelPerMonth: 5000, travelFromMonth: 13,
  repeatDiscPct: 0, subSharePct: 15, subDiscPct: 15, subChurnPct: 12, sub24Pct: 30,
  chShopifyPct: 50, chShopifyDiscPct: 20, chShopifyFeePct: 3, chShopifyStart: 7,
  chTiktokPct: 30, chTiktokDiscPct: 31, chTiktokFeePct: 8, chTiktokStart: 7,
  chAmazonPct: 20, chAmazonDiscPct: 25, chAmazonFeePct: 15, chAmazonStart: 9,
  creatorsPerMonth: 40, hitRatePct: 3, custPerWinner: 15, seedShipPerCreator: 5.47, seedCansPerCreator: 4, haloPct: 40, creatorStartMonth: 7,
  tiktokAffiliatePct: 10,
  affiliateStayPct: 50,
  custPerAffiliateMo: 5,
  restockCansPerAffiliate: 4,
  newKavaBarsPerMonth: 3, doorFlatMonths: 0, kavaBarRampPct: 0, doorGrowthHalfLife: 3, doorSignCap: 0, kavaBarChurnPct: 0, casesPerDoor: 10, doorFirstCases: 2, kavaBarStartMonth: 8,
  coverageMonths: 3, prodLeadDays: 52, depositPct: 50,
  damageShrinkPct: 2.5,
  contingencyPct: 5,
  wholesaleTermsDays: 90,
  vendorNetDays: 30, vendorNetFromMonth: 19, bestCostFromMonth: 0, breakAheadMonths: 6,
  wsFreightPerCan: 0,
};

const GROUPS = [
  { title: "Cash & horizon", tab: "Cash", tone: "#E2F74B", fields: [
    ["startCash", "Starting cash $ (before the first bank reading)"], ["opex2027", "Fixed opex $/mo"], ["startMonth", "Start month (1 = Jan 2027)"],
    ["travelPerMonth", "Travel $/mo (beyond events)"], ["travelFromMonth", "Travel from (blank = none)"],
  ] },
  { title: "D2C — paid acquisition", tab: "D2C ads", tone: "#7B8CDE", fields: [
    ["startAdSpend", "Start ad spend $/mo"], ["adGrowthPct", "Ad ramp %/mo"], ["adSpendCap", "Ad spend cap $/mo (0 = ads off)"], ["adCapLater", "Later ad cap $/mo (0 = same cap)"], ["adCapLaterFrom", "Later ad cap from (blank = never)"], ["adStartMonth", "Ads start month ▸"], ["cac", "CAC $ at the start spend (aim <$20)"], ["cacAtCap", "CAC $ at full spend (the cap; 0 = flat)"], ["adHeroCans", "Ad offer · cans in the pack ads sell (0 = the lineup mix)"],
    ["avgOrderCans", "Cans / order"], ["repeatRatePct", "Repeat rate %/mo"], ["custChurnPct", "Customers lost %/mo"], ["organicRefPct", "Organic referral %/mo (viral)"],
  ] },
  { title: "D2C — repeat price & subscriptions", tab: "Subscribe", tone: "#2ECC71", fields: [
    ["repeatDiscPct", "Repeat order disc off MSRP % (first order: the channel's)"],
    ["subSharePct", "Subscribe % of first orders"], ["subDiscPct", "Subscription disc %"],
    ["subChurnPct", "Subscribers cancel %/mo"], ["sub24Pct", "Subscribers on the 24-pack %"],
  ] },
  { title: "D2C — channels (price ladder)", tab: "Channels", tone: "#B57BDE", fields: [
    ["chShopifyPct", "Shopify % of orders"], ["chShopifyDiscPct", "Shopify first-order disc %"], ["chShopifyFeePct", "Shopify fee %"], ["chShopifyStart", "Shopify start month ▸"],
    ["chTiktokPct", "TikTok % of orders"], ["chTiktokDiscPct", "TikTok first-order disc %"], ["chTiktokFeePct", "TikTok fee %"], ["chTiktokStart", "TikTok start month ▸"],
    ["chAmazonPct", "Amazon % of orders"], ["chAmazonDiscPct", "Amazon first-order disc %"], ["chAmazonFeePct", "Amazon fee %"], ["chAmazonStart", "Amazon start month ▸"],
  ] },
  { title: "D2C — creators & halo", tab: "Creators", tone: "#D7262B", fields: [
    ["creatorsPerMonth", "Creators seeded / mo"], ["creatorsRampTo", "Ramp creators up to / mo (0 = no ramp)"], ["creatorsRampFrom", "Creator ramp starts (blank = none)"], ["creatorsRampEnd", "Creator ramp reaches it by"], ["hitRatePct", "Hit rate % (Base)"], ["hitFullRateCreators", "Creators / mo at the full hit rate (rest at half; 0 = all)"], ["custPerWinner", "Customers / winner"],
    ["affiliateStayPct", "Affiliates keep posting %/mo"], ["custPerAffiliateMo", "Customers / affiliate / mo"], ["restockCansPerAffiliate", "Restock cans / posting affiliate / mo"],
    ["seedCansPerCreator", "Cans / seed pack"], ["seedShipPerCreator", "Seed shipping / creator $"], ["tiktokAffiliatePct", "TikTok affiliate %"], ["haloPct", "Amazon halo %"], ["creatorStartMonth", "Creators start month ▸"],
  ] },
  { title: "Wholesale — doors (kava bars, clubs, bars, shops)", tab: "Doors", tone: "#4ECDC4", fields: [
    ["newKavaBarsPerMonth", "New doors / mo (first month)"], ["doorFlatMonths", "Months at that rate before growth"], ["kavaBarRampPct", "Signing growth %/mo (when it starts)"],
    ["doorGrowthHalfLife", "Growth halves every … months (0 = never)"], ["doorSignCap", "Most new doors / mo (0 = no limit)"], ["kavaBarChurnPct", "Door churn %/mo"],
    ["casesPerDoor", "Cases / door / mo (24 cans · $90)"], ["doorFirstCases", "Opening order: cases a door buys the month it signs (0 = a full month)"], ["casesPerDoorTo", "Ramp cases / door / mo up to (0 = flat)"], ["casesRampFrom", "Cases ramp starts (blank = none)"], ["casesRampEnd", "Cases ramp reaches it by"], ["custPerDoorMo", "New online customers / open door / mo"], ["kavaBarStartMonth", "Doors start month ▸"],
  ] },
  { title: "Operating costs & cash timing", tab: "Op costs", tone: "#C77DBB", fields: [
    ["damageShrinkPct", "Damage / spoilage % of production"], ["contingencyPct", "Contingency % of spend"],
    ["wholesaleTermsDays", "Wholesale net terms (days) — A/R lag"],
    ["vendorNetDays", "All vendors net terms (days)"], ["vendorNetFromMonth", "All vendors on net terms from (blank = never)"],
    ["breakAheadMonths", "Buy ahead to price breaks: months of forecast (0 = off)"],
    ["bestCostFromMonth", "Lowest vendor + tolling prices from (blank = never)"],
    ["wsFreightPerCan", "Wholesale freight-out $/can (0 = buyer pays)"],
  ] },
];

function ScenarioSlider({ label, sub, value, min, max, step, color, fmt, onChange, onStart, above, C }) {
  const ref = useRef(null);
  const dragging = useRef(false);
  const gesture = useRef(false);
  const raf = useRef(0);
  const pendingX = useRef(null);
  const begin = () => { if (!gesture.current) { gesture.current = true; onStart?.(); } };
  const end = () => { gesture.current = false; };
  const pct = Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
  const flush = () => {
    raf.current = 0;
    const el = ref.current; if (!el || pendingX.current == null) return;
    const r = el.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (pendingX.current - r.left) / r.width));
    onChange(Math.round((min + p * (max - min)) / step) * step);
  };
  const queue = (x) => { pendingX.current = x; if (!raf.current) raf.current = requestAnimationFrame(flush); };
  const onKey = (e) => {
    const s = e.shiftKey ? step * 5 : step;
    let d = 0;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") d = s;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") d = -s;
    else if (e.key === "Home") d = min - value;
    else if (e.key === "End") d = max - value;
    else return;
    e.preventDefault();
    begin();
    onChange(Math.min(max, Math.max(min, value + d)));
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, userSelect: "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{label} <span style={{ color: C.muted, fontWeight: 400 }}>{sub}</span></span>
        <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color }}>{fmt(value)}</span>
      </div>
      {}
      <div style={{ minHeight: 18, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>{above}</div>
      <div ref={ref} tabIndex={0} role="slider" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)}
        onPointerDown={(e) => { dragging.current = true; begin(); e.currentTarget.setPointerCapture(e.pointerId); queue(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current) queue(e.clientX); }}
        onPointerUp={() => { dragging.current = false; end(); }}
        onKeyDown={onKey}
        onBlur={end}
        style={{ position: "relative", height: 40, borderRadius: 8, background: C.bg, border: `1px solid ${C.border}`, cursor: "ew-resize", overflow: "hidden", touchAction: "none", outline: "none" }}>
        <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: `${pct * 100}%`, background: color, opacity: 0.85 }} />
        <div style={{ position: "absolute", top: 0, bottom: 0, left: `${pct * 100}%`, width: 3, transform: "translateX(-1.5px)", background: "#fff", boxShadow: "0 0 3px rgba(0,0,0,0.45)" }} />
      </div>
    </div>
  );
}

export default function GrowthEngine({ C, supabase, budgetCash, onProjection, chartOnly = false, headless = false }) {
  const [drivers, setDrivers] = useState(DEFAULTS);
  const [finEvents, setFinEvents] = useState([]);
  const [people, setPeople] = useState([]);
  const [opening, setOpening] = useState(null);
  const [channels, setChannels] = useState([]);
  const [bankByMonth, setBankByMonth] = useState({});
  const [events, setEvents] = useState([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [prices, setPrices] = useState({ perCan: 5.83, prodCogs: 1.3128, wholesalePerCan: 3.38, tiers: FALLBACK_TIERS });
  const [cost, setCost] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [feedsBudget, setFeedsBudget] = useState(false);
  const [hoverM, setHoverM] = useState(null);
  const [slidersOpen, setSlidersOpen] = useState(() => {
    try { return localStorage.getItem("tenplus_ge_sliders_open") !== "0"; } catch { return true; }
  });
  const toggleSliders = () => setSlidersOpen((o) => {
    try { localStorage.setItem("tenplus_ge_sliders_open", o ? "0" : "1"); } catch {  }
    return !o;
  });
  const [cardYear, setCardYear] = useState(() => { try { return Number(localStorage.getItem("tenplus_ge_card_year")) === 2028 ? 2028 : 2027; } catch { return 2027; } });
  const pickYear = (y) => { setCardYear(y); try { localStorage.setItem("tenplus_ge_card_year", String(y)); } catch {  } };
  const saveTimer = useRef(null);

  const toggleFeedsBudget = () => {
    const next = !feedsBudget;
    setFeedsBudget(next);
    supabase.from("finance_settings").upsert({ key: "forecast_source", txt: next ? "growth" : "scenarios", updated_at: new Date().toISOString() }, { onConflict: "key" }).then(() => {});
  };

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("finance_settings").select("key,num,txt").in("key", ["prod_cogs_per_can", "msrp_per_can", "forecast_source", "production_mix", "production_target_date", "production_run_overrides", "pack_lineup_active", "pack_lineups", SALES_MIX_KEY, DRIVER_KEY, COPACKER_SETTING]),
      supabase.from("cash_anchors").select("model_month,balance").order("model_month", { ascending: false }).limit(1),
      supabase.from("cogs_tiers").select("run_size,tolling,cleaning"),
      loadBom(supabase),
      supabase.from("vendor_prices").select("vendor_id,product_code,label,unit,min_qty,price_per_unit,cans_per_unit,sort_order"),
      supabase.from("raw_inventory").select("code,on_hand"),
      supabase.from("vendor_lead_times").select("vendor_id,payment_net_days,lead_days"),
      supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
      supabase.from("financing_events").select("*"),
      supabase.from("people").select("monthly_cost,start_date,end_date,active"),
      supabase.from("events").select("status,event_date,budget_mode,budget_forecast,cost_travel,cost_other,cost_materials,cost_shipping"),
      supabase.from("channels").select("*").order("sort_order"),
      supabase.from("pack_formats").select("cans,outbound_ship_cost,ship_absorbed"),
      supabase.from("cash_readings").select("model_month,as_of,amount").not("as_of", "is", null).order("as_of", { ascending: false }).limit(24),
    ]).then(([fs, ca, ct, sb, vp, ri, vlt, pkgRow, fev, ppl, evs, chs, pfs, rdg]) => {
      if (!alive) return;
      const chRows = (chs?.data || []).filter((c) => c.pack !== "keg" && c.status !== "retired");
      setChannels(chRows);
      const kavaCh = { data: chRows.find((c) => c.key === "kava_bar") || null };
      setOpening(forecastOpening(rdg?.data || []));
      const bank = {};
      for (const r of [...(rdg?.data || [])].reverse()) if (r.model_month != null && r.amount != null) bank[r.model_month] = Number(r.amount);
      setBankByMonth(bank);
      setFinEvents(normEvents(fev?.data || []));
      setPeople(ppl?.data || []);
      setEvents(evs?.data || []);
      const map = {}; (fs.data || []).forEach((r) => { map[r.key] = r; });
      const prodCogs = map.prod_cogs_per_can?.num != null ? Number(map.prod_cogs_per_can.num) : 1.3128;
      const tierRows = (ct.data || []);
      const tiers = tierRows.map((r) => Number(r.run_size)).filter((n) => n > 0).sort((a, b) => a - b);
      const getFS = (k) => { const r = map[k]; return r ? (r.txt ?? r.num) : null; };
      const lineups = readLineups(getFS);
      const activeId = activeLineupId(getFS);
      const activePacks = (lineups[activeId] || lineups[DEFAULT_LINEUP_ID]).packs;
      const activeBlend = blendedPerCan(activePacks);
      const activeCans = avgCansPerOrder(activePacks);
      const perCan = activeBlend > 0 ? activeBlend : (map.msrp_per_can?.num ? Number(map.msrp_per_can.num) : 6.40);
      const lineupMult = 1;
      const lineupCansPerOrder = activeCans > 0 ? activeCans : null;
      setPrices({
        perCan, prodCogs, msrpPerCan: map.msrp_per_can?.num ? Number(map.msrp_per_can.num) : 7.49,
        wholesalePerCan: Number(kavaCh?.data?.wholesale_per_can) > 0 ? Number(kavaCh.data.wholesale_per_can) : +(perCan * 0.58).toFixed(4), tiers: tiers.length ? tiers : FALLBACK_TIERS,
        lineupId: activeId, lineupMult, lineupCansPerOrder, lineupBlendedPerCan: activeBlend,
        shipPerOrder: freeShipPerOrder(activePacks, pfs?.data || []),
        boxPerOrder: boxPerOrder(activePacks, vp?.data || []), boxRows: (vp?.data || []).filter((r) => String(r.product_code || "").startsWith("BOX-")),
        boxPlates: boxPlates(vp?.data || []),
        lineupPacks: activePacks, packFormats: pfs?.data || [],
      });
      const cash = ca.data?.[0]?.balance != null ? Number(ca.data[0].balance) : DEFAULTS.startCash;
      let stored = {};
      try { if (map[DRIVER_KEY]?.txt) stored = JSON.parse(map[DRIVER_KEY].txt); } catch {  }
      setDrivers({ ...DEFAULTS, startCash: Math.round(cash), ...stored });
      setFeedsBudget(map.forecast_source?.txt === "growth");

      const skus = productionSkus(sb.skus);
      const priceIndex = buildPriceIndex(vp.data || []);
      let pkg = readPackaging([]);
      try { const raw = typeof pkgRow?.data?.tasks === "string" ? JSON.parse(pkgRow.data.tasks) : pkgRow?.data?.tasks; if (raw?.suppliers) pkg = readPackaging(raw.suppliers); } catch {  }
      const copackerId = readCopacker(map[COPACKER_SETTING]?.txt);
      const packaging = packagingLines(pkg, copackerPackaging(vp.data || [], copackerId));
      const rawInv0 = {}; (ri.data || []).forEach((r) => { rawInv0[r.code] = Number(r.on_hand) || 0; });
      let prodMix = {}; try { if (map.production_mix?.txt) prodMix = JSON.parse(map.production_mix.txt) || {}; } catch {  }
      const mixTotal = Object.values(prodMix).reduce((a, c) => a + (Number(c) || 0), 0);
      const flavorRatio = flavorRatioFor({ skus, runMix: prodMix, salesMix: map[SALES_MIX_KEY]?.txt });
      let targetMonth = null;
      const tgt = map.production_target_date?.txt;
      if (tgt) { const [ty, tmo] = String(tgt).split("-").map(Number); if (ty) targetMonth = (ty - 2026) * 12 + (tmo || 1); }
      const termsMap = {}, vendorLeads = {};
      (vlt.data || []).forEach((r) => { termsMap[r.vendor_id] = Number(r.payment_net_days) || 0; if (r.lead_days != null) vendorLeads[r.vendor_id] = Number(r.lead_days); });
      const mmOf = (ds) => { const [y, mo] = String(ds).split("-").map(Number); return y ? (y - 2026) * 12 + (mo || 1) : null; };
      let runOverrides = {};
      try {
        const raw = map.production_run_overrides?.txt ? JSON.parse(map.production_run_overrides.txt) : {};
        Object.entries(raw || {}).forEach(([i, o]) => {
          const e = {};
          const od = o?.orderDate || o?.buyDate;
          if (od) { const m = mmOf(od); if (m != null) { e.orderM = m; e.orderDate = od; } }
          if (Number(o?.size) > 0) e.size = Number(o.size);
          if (o?.line) e.line = String(o.line);
          if (Object.keys(e).length) runOverrides[i] = e;
        });
      } catch { runOverrides = {}; }
      setCost({ skus, bom: sb.bom, priceIndex, tiers: tierRows, packaging, copackerId, rawInv0, flavorRatio, terms: termsMap, vendorLeads, runOverrides, run1Mix: mixTotal > 0 ? prodMix : null, run1Total: mixTotal, targetMonth });
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [supabase, reloadKey]);

  useEffect(() => {
    let t = null;
    const off = onModelSync(() => { clearTimeout(t); t = setTimeout(() => setReloadKey((k) => k + 1), 350); });
    return () => { clearTimeout(t); off(); };
  }, []);

  useEffect(() => {
    if (!chartOnly) return;
    let last = null, stopped = false;
    const tick = async () => {
      try {
        const [a, b] = await Promise.all([
          supabase.from("finance_settings").select("updated_at").order("updated_at", { ascending: false }).limit(1),
          supabase.from("vendor_lead_times").select("updated_at").order("updated_at", { ascending: false }).limit(1),
        ]);
        const sig = (a.data?.[0]?.updated_at || "") + "|" + (b.data?.[0]?.updated_at || "");
        if (last != null && sig !== last && !stopped) setReloadKey((k) => k + 1);
        last = sig;
      } catch {  }
    };
    tick();
    const iv = setInterval(tick, 3000);
    return () => { stopped = true; clearInterval(iv); };
  }, [chartOnly, supabase]);

  const setField = (k, v) => {
    setDrivers((d) => {
      const next = { ...d, [k]: v === "" ? "" : (v && typeof v === "object") || (typeof v === "string" && Number.isNaN(Number(v))) ? v : driverNum(k, v) };
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        supabase.from("finance_settings").upsert({ key: DRIVER_KEY, txt: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" }).then(() => pingModelSync());
      }, 700);
      return next;
    });
  };

  const doorLane = useMemo(() => {
    const raw = drivers.doorMix && typeof drivers.doorMix === "object" ? drivers.doorMix : DEFAULT_DOOR_MIX;
    const lanes = Object.entries(raw).map(([key, sh]) => {
      const ch = channels.find((c) => c.key === key) || null;
      const share = Math.max(0, Number(sh) || 0);
      if (!ch) return { key, ch: null, share, gross: prices.wholesalePerCan, net: prices.wholesalePerCan, commPct: 0, freight: 0 };
      const e = channelPackEcon({ cans: 1, msrp: prices.msrpPerCan || 7.49, cogs: prices.prodCogs }, ch);
      const freight = ch.freight_absorbed ? BULK_FREIGHT_PER_PALLET / (BULK_CANS_PER_CASE * BULK_CASES_PER_PALLET) : 0;
      return { key, ch, share, gross: e.wholesale, net: e.netWholesale, commPct: Number(ch.commission_pct) || 0, freight };
    });
    const tot = lanes.reduce((a, l) => a + l.share, 0);
    const w = (f) => (tot > 0 ? lanes.reduce((a, l) => a + l.share * l[f], 0) / tot : prices.wholesalePerCan);
    return { lanes, tot, gross: w("gross"), net: w("net"), freight: tot > 0 ? w("freight") : 0 };
  }, [drivers.doorMix, channels, prices.wholesalePerCan, prices.msrpPerCan, prices.prodCogs]);
  const laneShares = (lanes) => Object.fromEntries(lanes.map((x) => [x.key, x.share]));

  const proj = useMemo(() => {
    const d = drivers, N = (k) => driverNum(k, d[k]);
    const startM = Math.max(1, N("startMonth")), endM = MAX_MONTH;
    const leadMonths = Math.max(1, Math.round(N("prodLeadDays") / 30.44));
    const cov = Math.max(1, N("coverageMonths"));
    const lineMult = prices.lineupMult || 1;
    const effAvgOrderCans = prices.lineupCansPerOrder != null ? prices.lineupCansPerOrder : N("avgOrderCans");
    const msrpCan = (prices.perCan || 0) * lineMult;
    const blendFor = (m) => {
      const real = (dk) => msrpCan * (1 - N(dk) / 100);
      const w = [
        [m >= N("chShopifyStart") ? N("chShopifyPct") : 0, real("chShopifyDiscPct"), N("chShopifyFeePct")],
        [m >= N("chTiktokStart") ? N("chTiktokPct") : 0, real("chTiktokDiscPct"), N("chTiktokFeePct")],
        [m >= N("chAmazonStart") ? N("chAmazonPct") : 0, real("chAmazonDiscPct"), N("chAmazonFeePct")],
      ];
      const tot = w.reduce((s, x) => s + x[0], 0) || 1;
      const feeOnly = w.reduce((s, x) => s + x[0] * x[2], 0) / tot;
      const tiktokRevShare = (w[1][0] * w[1][1]) / w.reduce((s, x) => s + x[0] * x[1], 0 || 1) || 0;
      return { perCan: w.reduce((s, x) => s + x[0] * x[1], 0) / tot, feePct: feeOnly, tiktokRevShare, tiktokShare: w[1][0] / tot };
    };
    const shopFirstPerCan = msrpCan * (1 - N("chShopifyDiscPct") / 100), shopFee = N("chShopifyFeePct");
    const heroCans = N("adHeroCans");
    const heroPack = heroCans > 0 ? (prices.lineupPacks || []).find((pk) => Number(pk.cans) === heroCans && Number(pk.price) > 0) : null;
    const adFirstCans = heroPack ? heroCans : effAvgOrderCans;
    const adFirstList = heroPack ? Number(heroPack.price) : effAvgOrderCans * msrpCan;
    const adFirstPaid = adFirstList * (1 - N("chShopifyDiscPct") / 100);
    const adFirstShip = heroPack ? freeShipPerOrder([{ ...heroPack, share: 1 }], prices.packFormats || []) : (prices.shipPerOrder || 0);
    const adFirstBox = heroPack ? boxPriceFor(heroCans, prices.boxRows || []) : (prices.boxPerOrder || 0);
    const repeatPerCan = msrpCan * (1 - N("repeatDiscPct") / 100);
    const subShare = Math.max(0, Math.min(1, N("subSharePct") / 100));
    const subChurn = Math.max(0, Math.min(1, N("subChurnPct") / 100));
    const subPk = subPacks(prices.lineupPacks || [], N("sub24Pct"));
    const sub = subDelivery(subPk, N("subDiscPct"));
    const { ship: subShip, box: subBox } = subShipBox(subPk, prices.packFormats, prices.boxRows);

    const cacAt = (spend) => {
      const lo = N("cac"), hi = N("cacAtCap"), s0 = N("startAdSpend"), s1 = N("adSpendCap");
      if (!(hi > lo) || !(s1 > s0)) return lo;
      return lo + (hi - lo) * Math.max(0, (spend - s0) / (s1 - s0));
    };
    const SCEN_HIT = { low: 1, high: 5 };
    const hitPct = SCEN_HIT[d.hitScenario] ?? N("hitRatePct");
    const creatorsFor = (m) => {
      const n0 = N("creatorsPerMonth"), to = N("creatorsRampTo"), a = N("creatorsRampFrom");
      if (!(to > 0) || !(a > 0) || m < a) return n0;
      const b = Math.max(a, N("creatorsRampEnd") || a);
      return m >= b ? to : n0 + (to - n0) * ((m - a + 1) / (b - a + 1));
    };
    const adCapFor = (m) => (N("adCapLater") > 0 && N("adCapLaterFrom") > 0 && m >= N("adCapLaterFrom") ? N("adCapLater") : N("adSpendCap"));
    const casesFor = (m) => {
      const c0 = N("casesPerDoor"), to = N("casesPerDoorTo"), a = N("casesRampFrom");
      if (!(to > 0) || !(a > 0) || m < a) return c0;
      const b = Math.max(a, N("casesRampEnd") || a);
      return m >= b ? to : c0 + (to - c0) * ((m - a + 1) / (b - a + 1));
    };
    const winnersFor = (hr, n = N("creatorsPerMonth")) => {
      const full = N("hitFullRateCreators") > 0 ? N("hitFullRateCreators") : n;
      return (Math.min(n, full) * hr + Math.max(0, n - full) * hr / 2) / 100;
    };
    const churnRate = Math.max(0, Math.min(1, N("custChurnPct") / 100));
    const seedBox = boxPriceFor(N("seedCansPerCreator"), prices.boxRows || []);
    const pre = [], demandByMonth = {};
    const simEndM = endM + 6;
    let pool = 0, adPool = 0, subPool = 0, doors = 0, affiliates = 0;
    for (let m = startM; m <= simEndM; m++) {
      const adOn = m >= N("adStartMonth");
      const adRaw = adOn ? N("startAdSpend") * Math.pow(1 + N("adGrowthPct") / 100, m - N("adStartMonth")) : 0;
      const adSpend = Math.max(0, Math.min(adRaw, adCapFor(m)));
      const adCac = cacAt(adSpend);
      const paidCust = (adOn && adCac > 0) ? adSpend / adCac : 0;
      const creatorOn = m >= N("creatorStartMonth");
      const nCreators = creatorsFor(m);
      const winners = creatorOn ? winnersFor(hitPct, nCreators) : 0;
      const posting = affiliates;
      const affiliateCust = posting * N("custPerAffiliateMo");
      const creatorCust = winners * N("custPerWinner") + affiliateCust;
      affiliates = posting * Math.max(0, Math.min(1, N("affiliateStayPct") / 100)) + winners;
      const haloCust = (creatorOn && m >= N("creatorStartMonth") + 3) ? (N("haloPct") / 100) * creatorCust : 0;
      const organicCust = (pool + adPool + subPool) * (N("organicRefPct") / 100);
      const doorCust = doors * N("custPerDoorMo");
      const newCust = paidCust + creatorCust + haloCust + organicCust + doorCust;
      const rr = N("repeatRatePct") / 100;
      const repeatAd = adPool * rr, repeatOther = pool * rr;
      const repeatOrders = repeatAd + repeatOther;
      const subOrders = subPool;
      adPool = adPool * (1 - churnRate) + paidCust * (1 - subShare);
      pool = pool * (1 - churnRate) + (newCust - paidCust) * (1 - subShare);
      subPool = subPool * (1 - subChurn) + newCust * subShare;
      const d2cOrders = newCust + repeatOrders + subOrders;
      const otherFirst = newCust - paidCust;
      const d2cCans = (otherFirst + repeatOrders) * effAvgOrderCans + paidCust * adFirstCans + subOrders * sub.cans;
      const { perCan: blendPerCan, feePct: blendFeePct, tiktokRevShare, tiktokShare } = blendFor(m);
      const adFirstRev = paidCust * adFirstPaid;
      const otherFirstRev = otherFirst * effAvgOrderCans * blendPerCan;
      const repeatRev = repeatOrders * effAvgOrderCans * repeatPerCan;
      const subRev = subOrders * sub.paid;
      const d2cRev = adFirstRev + otherFirstRev + repeatRev + subRev;
      const platformFees = (adFirstRev + repeatAd * effAvgOrderCans * repeatPerCan + subRev) * (shopFee / 100)
        + (otherFirstRev + repeatOther * effAvgOrderCans * repeatPerCan) * (blendFeePct / 100);
      const subShipCost = subOrders * subShip, subBoxCost = subOrders * subBox;
      const restockCans = posting * N("restockCansPerAffiliate");
      const restockShip = restockCans > 0 ? posting * (N("seedShipPerCreator") + seedBox) : 0;
      const seedShip = (creatorOn ? nCreators * (N("seedShipPerCreator") + seedBox) : 0) + restockShip;
      const tiktokAffiliate = (otherFirstRev * tiktokRevShare + repeatOther * effAvgOrderCans * repeatPerCan * tiktokShare) * (N("tiktokAffiliatePct") / 100);
      const seedCost = seedShip + tiktokAffiliate;
      const seededCans = (creatorOn ? nCreators * N("seedCansPerCreator") : 0) + restockCans;
      const newDoors = doorSignings(m, { base: N("newKavaBarsPerMonth"), start: N("kavaBarStartMonth"), growthPct: N("kavaBarRampPct"), halfLife: N("doorGrowthHalfLife"), cap: N("doorSignCap"), flatMonths: N("doorFlatMonths") });
      doors = doors * (1 - N("kavaBarChurnPct") / 100) + newDoors;
      const firstCases = N("doorFirstCases") > 0 ? Math.min(N("doorFirstCases"), casesFor(m)) : casesFor(m);
      const wsCans = ((doors - newDoors) * casesFor(m) + newDoors * firstCases) * CASE_CANS;
      const wsRev = wsCans * doorLane.net;
      const demandCans = d2cCans + wsCans + seededCans;
      demandByMonth[m] = demandCans;
      const creatorCans = (creatorCust + haloCust) * effAvgOrderCans + seededCans;
      if (m <= endM) pre.push({ m, adSpend, adCac, paidCust, subOrders, subPool, subRev, subShipCost, subBoxCost, repeatOrders, adFirstRev, seedCost, tiktokAffiliate, seededCans, newCust, d2cOrders, d2cCans, d2cRev, platformFees, wsCans, wsRev, demandCans, creatorCans,
        creatorCust, affiliateCust, haloCust, affiliates, posting, restockCans, doors, newDoors });
    }

    const firstDemandMonth = (() => { for (let m = startM; m <= endM; m++) if (demandByMonth[m] > 0) return m; return null; })();
    const run1Month = (cost?.targetMonth && cost.targetMonth >= startM && cost.targetMonth <= endM) ? cost.targetMonth : firstDemandMonth;
    let sched = { runs: [], prodCashByMonth: {}, canInvByMonth: {}, totalCash: 0, runCount: 0, biggestRun: 0 };
    const bestFrom = N("bestCostFromMonth") > 0 ? N("bestCostFromMonth") : null;
    const planTerms = {
      vendorTermsFrom: N("vendorNetDays") > 0 && N("vendorNetFromMonth") > 0 ? { month: N("vendorNetFromMonth"), days: N("vendorNetDays") } : null,
      bestCostFrom: bestFrom,
      breakAheadMonths: N("breakAheadMonths"),
    };
    if (run1Month != null && cost) {
      const demandFor = (m) => ((m < run1Month || m > simEndM) ? 0 : (demandByMonth[m] || 0));
      sched = buildSchedule({ startMonth: run1Month, endMonth: endM, demandFor, run1Mix: cost.run1Mix, cost, leadMonths, coverageMonths: cov, depositPct: N("depositPct"), terms: cost.terms || {}, overrides: cost.runOverrides || {}, vendorLeadDays: cost.vendorLeads || {}, ...planTerms });
    }
    const runMonths = sched.runs.map((r) => (r.effOrderM != null ? r.effOrderM : r.orderM));

    const orderOf = (r) => (r.effOrderM != null ? r.effOrderM : r.orderM);
    const scaleRun = sched.runs.filter((r) => orderOf(r) <= DECK_END_M).reduce((mx, r) => ((r.size || 0) > (mx?.size || 0) ? r : mx), null);
    const scaleSize = scaleRun?.size || 0;
    const scaleCost = cost && bestFrom != null && scaleRun && orderOf(scaleRun) >= bestFrom ? { ...cost, ...lowestCost(cost) } : cost;
    let cogsAtScale = null;
    if (scaleSize > 0 && cost?.skus?.length) {
      const scaleMix = {};
      for (const sk of cost.skus) { const c = Math.round((cost.flavorRatio?.[sk.id] || 0) * scaleSize); if (c > 0) scaleMix[sk.id] = c; }
      const sr = computeRunCost({ skus: scaleCost.skus, bom: scaleCost.bom, priceIndex: scaleCost.priceIndex, tiers: scaleCost.tiers, packaging: scaleCost.packaging, availInv: {}, runMix: scaleMix, copackerId: scaleCost.copackerId });
      if (sr && sr.runTotal > 0) cogsAtScale = sr.consumed / sr.runTotal;
    }

    const orderedRuns = [...sched.runs].sort((a, b) => a.arriveM - b.arriveM);
    const costPerCanByMonth = {};
    {
      let cum = 0;
      const lastPerCan = orderedRuns.length ? orderedRuns[orderedRuns.length - 1].perCan : 0;
      for (let m = startM; m <= endM; m++) {
        let acc = 0, layer = lastPerCan;
        for (const run of orderedRuns) { if (cum < acc + run.size) { layer = run.perCan; break; } acc += run.size; }
        costPerCanByMonth[m] = layer;
        cum += demandByMonth[m] || 0;
      }
    }

    const finMode = d.financingMode || "committed";
    const finIn = financingInflows(finEvents, { mode: finMode, from: startM, to: simEndM });
    const finOut = debtOutflows(finEvents, { from: startM, to: simEndM });
    const rows = [];
    const openM = opening && opening.month > startM ? opening.month : null;
    let cash = N("startCash"), firstNeg = null, minCash = openM ? Infinity : cash, totalRev = 0, totalFinIn = 0;
    const shrinkRate = N("damageShrinkPct") / 100;
    const contingRate = N("contingencyPct") / 100;
    const wsLag = Math.max(0, Math.round(N("wholesaleTermsDays") / 30));
    for (const p of pre) {
      const short = sched.shortfallByMonth?.[p.m] || 0;
      const f = short > 0 && p.demandCans > 0 ? Math.max(0, 1 - short / p.demandCans) : 1;
      p.served = f;
      p.lostRev = (p.d2cRev + p.wsRev) * (1 - f);
      if (f < 1) {
        for (const k of ["d2cRev", "wsRev", "platformFees", "d2cOrders", "subOrders", "paidCust", "subShipCost", "subBoxCost", "wsCans", "d2cCans", "adFirstRev", "subRev"]) p[k] = (p[k] || 0) * f;
      }
    }
    const wsCashByMonth = {};
    for (const p of pre) { const cm = p.m + wsLag; wsCashByMonth[cm] = (wsCashByMonth[cm] || 0) + p.wsRev; }
    let arOutstanding = 0;
    const opexFor = (m) => (m > 12 && N("opex2027") > 0 ? N("opex2027") : N("monthlyOpex"));
    let platesPaid = false;
    for (const p of pre) {
      const opex = opexFor(p.m);
      const prodCash = sched.prodCashByMonth[p.m] || 0;
      const shrinkage = shrinkRate * (p.demandCans || 0) * prices.prodCogs;
      const contingency = contingRate * (p.adSpend + p.seedCost + opex);
      const wsCash = wsCashByMonth[p.m] || 0;
      arOutstanding += p.wsRev - wsCash;
      const wsFreight = (p.wsCans || 0) * (N("wsFreightPerCan") + doorLane.freight);
      const fIn = finIn[p.m] || 0, fOut = finOut[p.m] || 0;
      totalFinIn += fIn;
      const payroll = payrollFor(people, p.m);
      const eventCash = eventCashFor(events, p.m);
      const oneOff = (p.d2cOrders || 0) - (p.subOrders || 0);
      const d2cShip = oneOff * (prices.shipPerOrder || 0) + (p.paidCust || 0) * (adFirstShip - (prices.shipPerOrder || 0)) + (p.subShipCost || 0);
      const pickPack = p.d2cOrders > 0 ? p.d2cOrders * SELLING.pickPackPerOrder + SELLING.threePLMonthly : 0;
      let d2cBox = oneOff * (prices.boxPerOrder || 0) + (p.paidCust || 0) * (adFirstBox - (prices.boxPerOrder || 0)) + (p.subBoxCost || 0);
      if (!platesPaid && (p.d2cOrders || 0) > 0) { d2cBox += prices.boxPlates || 0; platesPaid = true; }
      const travel = N("travelFromMonth") > 0 && p.m >= N("travelFromMonth") ? N("travelPerMonth") : 0;
      const net = p.d2cRev - p.platformFees - d2cShip - d2cBox - travel - pickPack - p.adSpend - p.seedCost + wsCash - wsFreight - opex - prodCash - shrinkage - contingency - payroll - eventCash + fIn - fOut;
      if (openM && p.m === openM) cash = opening.balance;
      cash += net;
      if (openM && p.m < openM && bankByMonth[p.m] != null) cash = bankByMonth[p.m];
      totalRev += p.d2cRev + p.wsRev;
      const counts = !openM || p.m >= openM;
      if (counts && cash < minCash) minCash = cash;
      if (counts && firstNeg == null && cash < 0) firstNeg = p.m;
      rows.push({ ...p, grossRev: p.d2cRev + p.wsRev, shortCans: sched.shortfallByMonth?.[p.m] || 0, prodCash, finIn: fIn, finOut: fOut, matCash: sched.matCashByMonth?.[p.m] || 0, copackCash: sched.copackCashByMonth?.[p.m] || 0, rawMatInv: sched.rawMatInvByMonth?.[p.m] || 0, shrinkage, contingency, opex, payroll, eventCash, wsCash, wsFreight, d2cShip, d2cBox, travel, pickPack, arOutstanding, net, cash, canInv: sched.canInvByMonth[p.m] || 0, costPerCan: costPerCanByMonth[p.m] || 0 });
    }
    const last = rows[rows.length - 1];
    const endAccounts = last ? { bars: last.doors, clubs: 0, total: last.doors, m: last.m } : { bars: 0, clubs: 0, total: 0, m: endM };
    const deckLast = rows.filter((r) => r.m <= DECK_END_M).pop() || last;
    const deckEndAccounts = deckLast ? { bars: deckLast.doors, clubs: 0, total: deckLast.doors, m: deckLast.m } : endAccounts;
    const deckMinCash = rows.filter((r) => r.m <= DECK_END_M && (!openM || r.m >= openM)).reduce((mn, r) => Math.min(mn, r.cash), openM ? opening.balance : N("startCash"));
    if (!isFinite(minCash)) minCash = openM ? opening.balance : N("startCash");
    const endBlend = blendFor(endM);
    const realizedAOV = effAvgOrderCans * endBlend.perCan;

    const creatorYear = (hr, from, to, aov) => {
      let aff = 0, cust = 0, spend = 0;
      const stay = Math.max(0, Math.min(1, N("affiliateStayPct") / 100));
      for (let m = startM; m <= to; m++) {
        const n = creatorsFor(m);
        const on = m >= N("creatorStartMonth");
        const w = on ? winnersFor(hr, n) : 0, posting = aff;
        const cc = w * N("custPerWinner") + posting * N("custPerAffiliateMo");
        aff = posting * stay + w;
        const halo = (on && m >= N("creatorStartMonth") + 3) ? (N("haloPct") / 100) * cc : 0;
        const restock = posting * N("restockCansPerAffiliate");
        const packs = (on ? n : 0) + (restock > 0 ? posting : 0);
        const cans = (on ? n * N("seedCansPerCreator") : 0) + restock;
        if (m >= from) { cust += cc + halo; spend += packs * (N("seedShipPerCreator") + seedBox) + cans * (prices.prodCogs || 0); }
      }
      return { cust, spend, roas: spend > 0 ? (cust * aov) / spend : 0 };
    };
    const cans = effAvgOrderCans, cogs = prices.prodCogs || 0, fee = shopFee / 100;
    const adAOV = adFirstPaid;
    const perOrder = (prices.shipPerOrder || 0) + (prices.boxPerOrder || 0) + SELLING.pickPackPerOrder;
    const life = { repeatRatePct: N("repeatRatePct"), custChurnPct: N("custChurnPct"), subSharePct: N("subSharePct"), subChurnPct: N("subChurnPct") };
    const strict = customerValue({ ...life, months: 12,
      first: adFirstPaid * (1 - fee) - adFirstCans * cogs - adFirstShip - adFirstBox - SELLING.pickPackPerOrder,
      repeat: cans * (repeatPerCan * (1 - fee) - cogs) - perOrder,
      sub: sub.paid * (1 - fee) - sub.cans * cogs - subShip - subBox - SELLING.pickPackPerOrder });
    const statsFor = (from, to) => {
      const span = rows.filter((r) => r.m >= from && r.m <= to);
      const end = span[span.length - 1] || null;
      const before = rows.find((r) => r.m === from - 1);
      const sum = (f) => span.reduce((a, r) => a + (f(r) || 0), 0);
      const peak = (f) => span.reduce((a, r) => Math.max(a, f(r) || 0), 0);
      const spanRuns = sched.runs.filter((r) => { const om = orderOf(r); return om >= from && om <= to; });
      const adSpend = sum((r) => r.adSpend), won = sum((r) => r.paidCust);
      const cac = won > 0 ? adSpend / won : null;
      const aov = effAvgOrderCans * blendFor(to).perCan;
      const cr = creatorYear(hitPct, from, to, aov);
      const shortMonths = span.filter((r) => r.shortCans > 0);
      const doorsOpened = sum((r) => r.newDoors);
      return {
        from, to, end,
        shortfall: sum((r) => r.shortCans), firstShortMonth: shortMonths[0]?.m ?? null,
        rev: sum((r) => r.grossRev), d2cRev: sum((r) => r.d2cRev), wsRev: sum((r) => r.wsRev),
        runRate: end ? end.grossRev * 12 : 0,
        d2cCans: sum((r) => r.d2cCans), wsCans: sum((r) => r.wsCans),
        endCans: end ? (end.d2cCans || 0) + (end.wsCans || 0) : 0,
        prodCash: sum((r) => r.prodCash), runCount: spanRuns.length, biggestRun: spanRuns.reduce((a, r) => Math.max(a, r.cash || 0), 0),
        rawInvPeak: peak((r) => r.rawMatInv), rawInvEnd: end?.rawMatInv || 0,
        termsFloatPeak: span.reduce((a, r) => Math.max(a, sched.termsFloatByMonth?.[r.m] || 0), 0),
        adSpend, adCac: cac, adAOV, adHeroCans: heroPack ? heroCans : 0, impliedRoas: cac ? adAOV / cac : null,
        adLtv: strict.value, adLtvOrders: strict.orders, adLtvCac: cac ? strict.value / cac : null,
        creatorCust: cr.cust, creatorSpend: cr.spend, creatorRoas: cr.roas, creatorHitPct: hitPct,
        creatorRoasLow: creatorYear(1, from, to, aov).roas, creatorRoasHigh: creatorYear(5, from, to, aov).roas,
        doorsEnd: end?.doors || 0, doorsOpened, doorsLost: Math.max(0, (before?.doors || 0) + doorsOpened - (end?.doors || 0)),
        aov, subscribersEnd: end?.subPool || 0, subRev: sum((r) => r.subRev),
      };
    };
    return {
      rows, firstNeg, minCash, totalRev, totalFinIn, finMode, totalProdCash: sched.totalCash, biggestRun: sched.biggestRun, runCount: sched.runCount, runMonths, endAccounts,
      matBuys: sched.matBuys || [],
      shortfallTotal: sched.shortfallTotal || 0,
      firstShortMonth: sched.firstShortMonth ?? null,
      termsFloatPeak: sched.termsFloatPeak || 0,
      extDemand: Array.from({ length: simEndM - endM }, (_, i) => ({ m: endM + 1 + i, cans: Math.round(demandByMonth[endM + 1 + i] || 0) })),
      scaleSize, cogsAtScale,
      runRate: last ? (last.d2cRev + last.wsRev) * 12 : 0,
      deckEndAccounts, deckMinCash, deckRunRate: deckLast ? (deckLast.d2cRev + deckLast.wsRev) * 12 : 0,
      realizedPerCan: endBlend.perCan, blendFeePct: endBlend.feePct, realizedAOV,
      statsFor,
    };
  }, [drivers, prices, cost, finEvents, people, events, opening, bankByMonth, doorLane]);
  if (import.meta.env.DEV && typeof window !== "undefined") window.__geProj = proj;

  const gfRows = useMemo(() => {
    const blendedCac = (r) => {
      const spend = (r.adSpend || 0) + (r.seedCost || 0);
      const won = r.newCust || 0;
      return won > 0 ? Math.round(spend / won) : 0;
    };
    return proj.rows.map((r) => ({
      model_month: r.m,
      d2c_orders: Math.round(r.d2cOrders), d2c_cans: Math.round(r.d2cCans), d2c_revenue: Math.round(r.d2cRev),
      wholesale_cans: Math.round(r.wsCans), wholesale_revenue: Math.round(r.wsRev),
      demand_cans: Math.round(r.demandCans),
      production_cash: Math.round(r.prodCash),
      ad_spend: Math.round(r.adSpend), mktg_spend: Math.round(r.seedCost), cac: blendedCac(r),
      shrinkage: Math.round(r.shrinkage || 0), contingency: Math.round(r.contingency || 0),
      fixed_opex: Math.round((r.opex || 0) + (r.travel || 0)),
      can_inventory: Math.round(r.canInv),
      cost_per_can: Math.round((r.costPerCan || 0) * 10000) / 10000,
    }));
  }, [proj]);

  useEffect(() => { if (loaded && onProjection) onProjection(gfRows, { wsTermsDays: Number.isFinite(Number(drivers.wholesaleTermsDays)) && drivers.wholesaleTermsDays !== "" ? Number(drivers.wholesaleTermsDays) : 90 }); }, [gfRows, loaded, onProjection, drivers.wholesaleTermsDays]);

  useEffect(() => {
    if (!loaded || chartOnly) return;
    const stamp = new Date().toISOString();
    const t = setTimeout(() => {
      supabase.from("growth_forecast").upsert(gfRows.map((r) => ({ ...r, updated_at: stamp })), { onConflict: "model_month" }).then(() => {});
      if (proj.extDemand?.length) {
        supabase.from("growth_forecast").upsert(proj.extDemand.map((e) => ({ model_month: e.m, demand_cans: e.cans, updated_at: stamp })), { onConflict: "model_month" }).then(() => {});
      }
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proj, loaded]);

  useDeckMetrics(supabase, "growth", growthPayload({
    rows: proj.rows.filter((r) => r.m <= DECK_END_M), minCash: proj.deckMinCash ?? proj.minCash, endAccounts: proj.deckEndAccounts || proj.endAccounts, runRate: proj.deckRunRate ?? proj.runRate,
    cogsPerCan: prices.prodCogs, fixedOpex: Number(drivers.monthlyOpex) || 0, startCash: Number(drivers.startCash) || 0, people, events,
    runSizeAtScale: proj.scaleSize, cogsAtScale: proj.cogsAtScale,
    wsFreightPerCan: Number(drivers.wsFreightPerCan) || 0,
    ltvCac: (() => { const y = proj.statsFor(13, 24); return y.adCac ? { ratio: y.adLtvCac, ltv: y.adLtv, cac: y.adCac, orders: y.adLtvOrders } : null; })(),
    barCansPerMonth: (Number(drivers.casesPerDoor) || 0) * CASE_CANS,
    d2c: {
      creators_per_month: driverNum("creatorsPerMonth", drivers.creatorsPerMonth), hit_rate_pct: driverNum("hitRatePct", drivers.hitRatePct), cust_per_winner: driverNum("custPerWinner", drivers.custPerWinner),
      seed_cans: driverNum("seedCansPerCreator", drivers.seedCansPerCreator), affiliate_pct: driverNum("tiktokAffiliatePct", drivers.tiktokAffiliatePct), affiliate_stay_pct: driverNum("affiliateStayPct", drivers.affiliateStayPct),
      ad_start_month: driverNum("adStartMonth", drivers.adStartMonth), start_ad_spend: driverNum("startAdSpend", drivers.startAdSpend), ad_growth_pct: driverNum("adGrowthPct", drivers.adGrowthPct), ad_cap: driverNum("adSpendCap", drivers.adSpendCap), cac: driverNum("cac", drivers.cac),
      organic_pct: driverNum("organicRefPct", drivers.organicRefPct), repeat_pct: driverNum("repeatRatePct", drivers.repeatRatePct), avg_order_cans: driverNum("avgOrderCans", drivers.avgOrderCans), halo_pct: driverNum("haloPct", drivers.haloPct),
      tiktok_pct: driverNum("chTiktokPct", drivers.chTiktokPct), amazon_pct: driverNum("chAmazonPct", drivers.chAmazonPct), shopify_pct: driverNum("chShopifyPct", drivers.chShopifyPct),
    },
  }), { enabled: loaded && !chartOnly });

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 18 };
  const inp = { width: 88, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, padding: "6px 8px", outline: "none", fontFamily: MONO, fontSize: 13.5, boxSizing: "border-box", textAlign: "right" };
  const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString();
  const big = (n) => { const a = Math.abs(Math.round(n || 0)); return a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e5 ? Math.round(a / 1e3) + "K" : a.toLocaleString(); };
  const bigMoney = (n) => (n < 0 ? "-$" : "$") + big(n);
  const bigCans = (n) => (n < 0 ? "-" : "") + big(n);
  const NN = (k) => driverNum(k, drivers[k]);
  const wsAccts = NN("newKavaBarsPerMonth");
  const setWholesale = (v) => setField("newKavaBarsPerMonth", Math.max(0, Math.round(v)));
  const driverInput = (k, style) => DATE_DRIVERS.has(k)
    ? <input type="month" min="2027-01" max="2028-12" value={monthIso(drivers[k])} onChange={(e) => setField(k, modelMonthOf(e.target.value))}
        style={{ ...style, width: 150, textAlign: "left", fontFamily: "inherit" }} aria-label={k} />
    : <input type="number" min={minFor(k)} value={shownMonth(k, drivers[k])} onChange={(e) => setField(k, storedMonth(k, e.target.value))} style={style} />;
  const monthNote = (k) => {
    if (!MONTH_DRIVERS.has(k) || DATE_DRIVERS.has(k)) return null;
    const v = Number(drivers[k]);
    return <span style={{ fontSize: 12, color: C.muted, fontFamily: MONO, whiteSpace: "nowrap" }}>{v > 0 ? monShort(v) : "off"}</span>;
  };
  const fieldsOf = (tab, skip = []) => (GROUPS.find((g) => g.tab === tab)?.fields || []).filter(([k]) => !skip.includes(k));
  const sliderDrivers = (fields, tone) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
      {fields.map(([k, label]) => (
        <label key={k} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 12.5, color: C.muted }}>
          <span style={{ flex: 1, lineHeight: 1.3 }}>{label}</span>
          {monthNote(k)}
          {driverInput(k, { ...inp, width: 72, padding: "4px 6px", fontSize: 13.5, borderColor: tone + "55" })}
        </label>
      ))}
    </div>
  );
  const signPath = (() => {
    const start = NN("kavaBarStartMonth");
    const opts = { base: NN("newKavaBarsPerMonth"), start, growthPct: NN("kavaBarRampPct"), halfLife: NN("doorGrowthHalfLife"), cap: NN("doorSignCap"), flatMonths: NN("doorFlatMonths") };
    return [0, 3, 6, 12, 24].map((k) => start + k).filter((m) => m <= (proj?.endAccounts?.m || start + 24))
      .map((m) => ({ m, n: doorSignings(m, opts) }));
  })();
  const resetScenario = () => { setField("newKavaBarsPerMonth", 9); setField("creatorsPerMonth", 50); setField("adSpendCap", 15000); };
  const shownRows = proj.rows.filter((r) => r.m >= SHOW_FROM);
  const dtcTot = shownRows.reduce((a, r) => a + r.d2cRev, 0);
  const wsTot = shownRows.reduce((a, r) => a + r.wsRev, 0);
  const revTot = dtcTot + wsTot;
  const dtcPctD = revTot ? Math.round((dtcTot / revTot) * 100) : 0;
  const diagramData = {
    dtcPct: dtcPctD, wsPct: revTot ? 100 - dtcPctD : 0, horizonRev: revTot,
    cac: NN("cac"), adGrowthPct: NN("adGrowthPct"), adSpendCap: NN("adSpendCap"),
    creators: NN("creatorsPerMonth"), hitPct: NN("hitRatePct"), custWin: NN("custPerWinner"), affiliate: NN("tiktokAffiliatePct"),
    affStay: NN("affiliateStayPct"), custAff: NN("custPerAffiliateMo"), restock: NN("restockCansPerAffiliate"),
    shopify: NN("chShopifyPct"), tiktok: NN("chTiktokPct"), amazon: NN("chAmazonPct"),
    d2cMixSum: NN("chShopifyPct") + NN("chTiktokPct") + NN("chAmazonPct"),
    d2cMixOff: Math.abs(NN("chShopifyPct") + NN("chTiktokPct") + NN("chAmazonPct") - 100) > 0.5,
    doors: NN("newKavaBarsPerMonth"), casesDoor: NN("casesPerDoor"),
    repeat: NN("repeatRatePct"), halo: NN("haloPct"), organic: NN("organicRefPct"),
    channelsLive: 3 + (NN("newKavaBarsPerMonth") > 0 ? 1 : 0) + 1,
  };
  const bc = feedsBudget ? budgetCash : null;
  let effMinCash = Infinity, effFirstNeg = null;
  shownRows.forEach((r) => { const c = bc?.[r.m]?.cash ?? r.cash; if (c < effMinCash) effMinCash = c; if (effFirstNeg == null && c < 0) effFirstNeg = r.m; });
  if (!isFinite(effMinCash)) effMinCash = proj.minCash;
  const safe = effFirstNeg == null;
  const visRows = shownRows;
  const chartRows = visRows.map((r) => (bc?.[r.m] ? { ...r, net: bc[r.m].net, cash: bc[r.m].cash } : r));

  const cashOf = (r) => (r ? (bc?.[r.m]?.cash ?? r.cash) : 0);
  const netOf = (r) => (r ? (bc?.[r.m]?.net ?? r.net) : 0);
  const hoverRow = hoverM != null ? visRows.find((r) => r.m === hoverM) : null;
  const yearFrom = (cardYear - 2026) * 12 + 1, yearTo = yearFrom + 11;
  const S = hoverRow ? proj.statsFor(hoverRow.m, hoverRow.m) : proj.statsFor(yearFrom, yearTo);
  const isMonth = !!hoverRow;
  const when = isMonth ? monShort(hoverRow.m) : String(cardYear);
  const endLbl = monShort(S.to);
  const yearRows = visRows.filter((r) => r.m >= yearFrom && r.m <= yearTo);
  let yrMin = Infinity, yrNeg = false;
  yearRows.forEach((r) => { const c = cashOf(r); if (c < yrMin) yrMin = c; if (c < 0) yrNeg = true; });
  if (!isFinite(yrMin)) yrMin = 0;
  const cashNow = cashOf(hoverRow);
  const cashSafe = isMonth ? cashNow >= 0 : !yrNeg;
  const short = S.shortfall > 0;
  const x2 = (v) => (v == null ? "—" : v.toFixed(2) + "×");
  const x1 = (v) => (v == null ? "—" : v.toFixed(1) + "×");
  const cardsGrid = (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: isMonth ? C.text : C.muted }}>
          {isMonth ? `Showing ${monShort(hoverRow.m)} — move off the chart for year end` : `Showing year end · ${cardYear}`}
        </span>
        <span style={{ display: "inline-flex", gap: 4, marginLeft: "auto" }}>
          {[2027, 2028].map((y) => {
            const on = cardYear === y;
            return <button key={y} onClick={() => pickYear(y)} title={`Year-end figures for ${y} when the cursor isn't on the chart`}
              style={{ fontSize: 12.5, fontWeight: 700, padding: "4px 10px", borderRadius: 6, cursor: "pointer", fontFamily: "inherit",
                border: `1px solid ${on ? (C.accSolid || C.text) : C.borderLight}`, background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.muted }}>{y}</button>;
          })}
        </span>
      </div>
      <TileRow min={220} style={{ margin: "8px 0 12px" }}>
        {isMonth
          ? <Tile C={C} loud={!cashSafe} tone={cashSafe ? "teal" : "rose"} value={bigMoney(cashNow)} label={`Cash balance · ${when}`} sub={`Net cash this month ${bigMoney(netOf(hoverRow))}`} />
          : <Tile C={C} loud={!cashSafe} tone={cashSafe ? "teal" : "rose"} value={bigMoney(yrMin)} label={`Min cash balance · ${when}`} sub={`${cashSafe ? "Never goes negative" : "Lowest point this year"} · ${endLbl} ${bigMoney(cashOf(S.end))}`} />}
        <Tile C={C} loud={short && cashSafe} tone={short ? "rose" : null} value={short ? bigCans(S.shortfall) : "0"} unit="cans" label={`Can't supply · ${when}`}
          sub={short ? (isMonth ? "Revenue still books these" : `First in ${monShort(S.firstShortMonth)} · revenue still books these`) : (isMonth ? "This month's demand is made" : "Every month's demand is made")} />
        <Tile C={C} tone="gold" value={bigMoney(S.rev)} label={`Revenue · ${when}`}
          sub={`DTC ${bigMoney(S.d2cRev)} · wholesale ${bigMoney(S.wsRev)} · ${endLbl} run-rate ${bigMoney(S.runRate)}/yr`} />
        <Tile C={C} value={bigCans(S.d2cCans + S.wsCans)} unit="cans" label={`Cans sold · ${when}`}
          sub={`D2C ${bigCans(S.d2cCans)} · wholesale ${bigCans(S.wsCans)}${isMonth ? "" : ` · ${endLbl} ${bigCans(S.endCans)}/mo`}`} />
        <Tile C={C} tone="gold" value={bigMoney(S.prodCash)} label={`Raw-material cash · ${when}`}
          sub={S.runCount > 0 ? `${S.runCount} run${S.runCount !== 1 ? "s" : ""} ordered · biggest ${bigMoney(S.biggestRun)}` : (isMonth ? "No run ordered this month" : "No run ordered this year")} />
      </TileRow>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        {[
          [isMonth ? `Raw-mat inventory · ${when}` : `Raw-mat inventory · peak ${when}`, money(isMonth ? S.rawInvEnd : S.rawInvPeak), "Materials bought on each run's Order date and held until the run converts them, plus what's left after a run (MOQ leftover, price-break buy-ahead) until the next run draws it down"],
          [`Vendor terms float · ${when}`, money(S.termsFloatPeak), S.termsFloatPeak > 0 ? "Cash deferred by vendor net terms vs all-prepay (peak in the period)" : "No net terms in this period — set them per vendor in the Production Planner"],
          [`Ad ROAS · ${when}`, x2(S.impliedRoas), S.adCac != null
            ? `Revenue from ad-won orders (what the customer paid, after the welcome discount) ÷ ad spend: a first order on Shopify${S.adHeroCans ? ` (the ${S.adHeroCans}-pack, the ad offer)` : ""}, $${(S.adAOV || 0).toFixed(0)}, ÷ average CAC $${S.adCac.toFixed(2)} (CAC rises from $${NN("cac")} at the start spend to $${NN("cacAtCap") || NN("cac")} at the cap) · Jake: 2-3× good, 1× b/e`
            : "No ad spend in this period"],
          [`Creator ROAS · 1st order · ${when}`, S.creatorSpend > 0 ? S.creatorRoas.toFixed(2) + "×" : "—",
            S.creatorSpend > 0
              ? `At a ${S.creatorHitPct}% hit rate: ${Math.round(S.creatorCust).toLocaleString()} customers from creators (incl. Amazon halo) × AOV $${S.aov.toFixed(0)} ÷ ${money(S.creatorSpend)} seeding (pack shipping + box + cans at COGS) · CAC $${(S.creatorSpend / Math.max(1, S.creatorCust)).toFixed(2)} · at 1%: ${S.creatorRoasLow.toFixed(1)}× · at 5%: ${S.creatorRoasHigh.toFixed(1)}×`
              : "No creators seeded in this period"],
          [`Doors open · ${isMonth ? when : `end of ${when}`}`, `${bigCans(S.doorsEnd)} doors`, `${Math.round(S.doorsOpened).toLocaleString()} opened ${isMonth ? "this month" : `in ${when}`} · ${Math.round(S.doorsLost).toLocaleString()} lost to churn`],
          [`AOV · online order · ${when}`, money(S.aov), `${(Math.round((prices.lineupCansPerOrder || 0) * 10) / 10).toLocaleString()} cans an order · set by the pack mix on Unit economics`],
          [`Subscribers · ${isMonth ? when : `end of ${when}`}`, bigCans(S.subscribersEnd), `${NN("subSharePct")}% of first orders subscribe · a ${NN("sub24Pct") >= 100 ? "24" : NN("sub24Pct") > 0 ? "12- or 24" : "12"}-pack a month at ${NN("subDiscPct")}% off · ${NN("subChurnPct")}% cancel a month · ${money(S.subRev)} of revenue ${isMonth ? "this month" : `in ${when}`}`],
          [`LTV:CAC · ${when}`, x1(S.adLtvCac), S.adCac != null
            ? `The industry standard: what a customer brings in over 12 months after every cost of serving them (discounts, platform fees, COGS, shipping, box, pick & pack), ${money(S.adLtv)} over ${(S.adLtvOrders || 0).toFixed(1)} orders, ÷ what it cost to win them (average ad CAC $${S.adCac.toFixed(2)}). 3× or better is healthy.`
            : "No ad spend in this period"],
        ].map(([k, v, info]) => (
          <div key={k} style={{ background: C.inset || C.card, borderRadius: 12, padding: "10px 14px", minWidth: 170, display: "flex", flexDirection: "column", gap: 2 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 || C.muted }}>{k}</div>
            <div style={{ fontSize: 19, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{v}</div>
            <MoreInfo style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.4 }}>{info}</MoreInfo>
          </div>
        ))}
      </div>
    </>
  );

  if (headless) return null;
  if (!loaded) return <div style={{ padding: 40, color: C.muted }}>Loading growth engine…</div>;

  if (chartOnly) return (
    <div style={{ padding: "16px 20px 30px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <h1 style={{ fontSize: 18, fontWeight: 800, color: C.text, margin: 0 }}>Growth Engine — live chart</h1>
        <MoreInfo inline style={{ fontSize: 12.5, color: C.muted }}>
          <span style={{ color: "#2ECC71" }}>●</span> auto-updates as you edit Purchasing run dates, terms, or drivers in the other window
        </MoreInfo>
      </div>
      {cardsGrid}
      <GECharts rows={chartRows} runMonths={proj.runMonths} matBuys={proj.matBuys} C={C} monShort={monShort} hoverM={hoverM} onHover={setHoverM} />
    </div>
  );

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 4 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0 }}>Growth Engine</h1>
        <button onClick={openGeChartWindow} title="Open the cards + chart in their own window — it live-updates while you edit Purchasing or the drivers here"
          style={{ fontSize: 13, fontWeight: 700, padding: "6px 12px", borderRadius: 6, cursor: "pointer", border: `1px solid ${C.borderLight}`, background: "transparent", color: C.muted, marginLeft: "auto" }}>
          ⧉ Chart window
        </button>
        <button onClick={toggleFeedsBudget} title="Switch the Budget's forecast column between this engine and the old Low/Med/High scenarios"
          style={{ fontSize: 13, fontWeight: 700, padding: "6px 12px", borderRadius: 6, cursor: "pointer",
            border: `1px solid ${feedsBudget ? "#2ECC71" : C.borderLight}`, background: feedsBudget ? "#2ECC7118" : "transparent", color: feedsBudget ? "#2ECC71" : C.muted }}>
          {feedsBudget ? "✓ Feeding the Budget forecast" : "Feed the Budget forecast →"}
        </button>
        {}
        <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: 8 }} title="Which financing events the cash roll believes. Committed is the base case; + Pipeline adds ideas and discussions at their probability. Events live on Finance › Financing.">
          <span style={{ fontSize: 12, color: C.muted, marginRight: 4 }}>Raise</span>
          {[["none", "Off"], ["committed", "Committed"], ["all", "+ Pipeline"]].map(([k, l]) => {
            const on = (drivers.financingMode || "committed") === k;
            return <button key={k} onClick={() => setField("financingMode", k)}
              style={{ fontSize: 12.5, fontWeight: 700, padding: "5px 10px", borderRadius: 6, cursor: "pointer", fontFamily: "inherit",
                border: `1px solid ${on ? "#7B8CDE" : C.borderLight}`, background: on ? "#7B8CDE22" : "transparent", color: on ? C.text : C.muted }}>{l}</button>;
          })}
          {proj.totalFinIn > 0 && <span style={{ fontSize: 12.5, color: "#7B8CDE", fontFamily: MONO, marginLeft: 6 }}>+{money(proj.totalFinIn)}</span>}
        </div>
        {}
        <div style={{ display: "flex", alignItems: "center", gap: 4, marginLeft: 8 }} title="The share of seeded creators whose post sells. Low 1% · Base = the Hit rate % box · High 5%. The whole forecast follows it.">
          <span style={{ fontSize: 12, color: C.muted, marginRight: 4 }}>Creator hit rate</span>
          {[["low", "Low 1%"], ["base", `Base ${NN("hitRatePct")}%`], ["high", "High 5%"]].map(([k, l]) => {
            const on = (drivers.hitScenario || "base") === k;
            return <button key={k} onClick={() => setField("hitScenario", k)}
              style={{ fontSize: 12.5, fontWeight: 700, padding: "5px 10px", borderRadius: 6, cursor: "pointer", fontFamily: "inherit",
                border: `1px solid ${on ? "#D7262B" : C.borderLight}`, background: on ? "#E8175D22" : "transparent", color: on ? C.text : C.muted }}>{l}</button>;
          })}
        </div>
      </div>
      {cardsGrid}

      <GECharts rows={chartRows} runMonths={proj.runMonths} matBuys={proj.matBuys} C={C} monShort={monShort} hoverM={hoverM} onHover={setHoverM} />

      {}
      <button onClick={toggleSliders} aria-expanded={slidersOpen}
        style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: "4px 0", margin: "4px 0 10px", cursor: "pointer", color: C.text, fontSize: 15, fontWeight: 700 }}>
        <span style={{ fontFamily: MONO, color: C.muted, width: 14 }}>{slidersOpen ? "▾" : "▸"}</span>
        Scenario sliders &amp; operating costs
        {!slidersOpen && <span style={{ fontSize: 12.5, fontWeight: 400, color: C.muted }}>· hidden — click to show</span>}
      </button>
      {slidersOpen && (<>
      {}
      <div style={{ ...card, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.muted }}>Scenario sliders</div>
            <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 3 }}>Drag to remodel — the cash chart + projection table below update live. Each slider's supporting drivers sit under it.</MoreInfo>
          </div>
          <button onClick={resetScenario} style={{ fontFamily: MONO, fontSize: 12.5, color: C.muted, background: "none", border: `1px solid ${C.border}`, borderRadius: 7, padding: "7px 12px", cursor: "pointer" }}>↺ reset</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 18 }}>
          <div>
            <ScenarioSlider label="Wholesale" sub="· new doors/mo" value={wsAccts} min={0} max={60} step={1} color="#4ECDC4" fmt={(v) => `${Math.round(v)}/mo`} onChange={setWholesale} C={C} />
            {}
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5, minHeight: 32 }}>
              <span style={{ color: "#4ECDC4", fontFamily: MONO }}>{NN("newKavaBarsPerMonth")}</span> doors / mo
              {NN("kavaBarRampPct") > 0 && <span> at the start, growing</span>}
              <br />
              {NN("kavaBarRampPct") !== 0 && signPath.length > 0 && (<>
                Signed a month: {signPath.map((x, i) => (
                  <span key={x.m}>{i > 0 && " → "}{monShort(x.m)} <span style={{ fontFamily: MONO, color: x.n > 1e6 ? "#D7262B" : C.text }}>{x.n > 1e6 ? "runaway" : Math.round(x.n).toLocaleString()}</span></span>
                ))}
                <br />
              </>)}
              → <span style={{ color: C.text, fontFamily: MONO, fontWeight: 700 }}>{Math.round(proj.endAccounts.total).toLocaleString()}</span> open by {monShort(proj.endAccounts.m)}
            </div>
            {sliderDrivers(fieldsOf("Doors", ["newKavaBarsPerMonth"]), "#4ECDC4")}
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 10, marginBottom: 4 }}>Sells through (Channel economics) · % of doors</div>
            {doorLane.lanes.map((l) => (
              <div key={l.key} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: C.muted, marginBottom: 4 }}>
                <span style={{ flex: 1, lineHeight: 1.3 }} title={l.ch ? `${money(l.gross * 24)} a case less ${l.commPct}% commission: TenPlus keeps $${l.net.toFixed(2)} a can` : "Not on Channel economics"}>
                  {l.ch ? l.ch.name : <span style={{ color: "#E8A217" }}>{l.key} (not found)</span>}
                  <span style={{ fontFamily: MONO, color: C.text }}> · ${l.net.toFixed(2)}</span>
                </span>
                <input type="number" min={0} value={l.share} onChange={(e) => setField("doorMix", { ...laneShares(doorLane.lanes), [l.key]: e.target.value === "" ? 0 : Number(e.target.value) })}
                  style={{ ...inp, width: 56, padding: "4px 6px", fontSize: 13.5, borderColor: "#4ECDC455" }} />
                <button onClick={() => setField("doorMix", laneShares(doorLane.lanes.filter((x) => x.key !== l.key)))}
                  title="Take this lane out" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14, padding: "0 4px", minWidth: 24 }}>✕</button>
              </div>
            ))}
            <select value="" onChange={(e) => { if (e.target.value) setField("doorMix", { ...laneShares(doorLane.lanes), [e.target.value]: 0 }); }}
              style={{ ...inp, width: "100%", textAlign: "left", fontFamily: "inherit", fontSize: 12.5, padding: "4px 6px", marginTop: 2 }}>
              <option value="">+ Add a lane…</option>
              {channels.filter((c) => !doorLane.lanes.some((l) => l.key === c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>
              {doorLane.tot > 0
                ? <>Blended: TenPlus keeps <span style={{ fontFamily: MONO, color: "#4ECDC4", fontWeight: 700 }}>${doorLane.net.toFixed(2)}</span> a can of <span style={{ fontFamily: MONO, color: C.text }}>${doorLane.gross.toFixed(2)}</span>{doorLane.freight > 0 && <> · we pay freight</>}</>
                : <span style={{ color: "#E8A217" }}>No lane has a share — priced at ${doorLane.net.toFixed(2)} a can, no commission.</span>}
            </div>
            <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>A door is any account that buys cases — kava bars, clubs, bars, shops, grocery. Each lane's price, commission and freight are its row on Retail › Channel economics, blended by share; wholesale revenue is what TenPlus keeps after commission, as the Budget books CRM orders.</MoreInfo>
          </div>
          <div>
            {(() => {
              const last = proj.rows[proj.rows.length - 1];
              const seeded = NN("creatorsPerMonth");
              const firstOrders = last ? (last.creatorCust || 0) + (last.haloCust || 0) : 0;
              const ratio = seeded > 0 ? firstOrders / seeded : 0;
              const winners = seeded * NN("hitRatePct") / 100;
              const hitCust = winners * NN("custPerWinner");
              const affCust = last?.affiliateCust || 0;
              const halo = last?.haloCust || 0;
              const above = (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, fontSize: 12.5, color: C.muted }}>
                  <span>orders / creator seeded <span style={{ opacity: 0.8 }}>· {last ? monShort(last.m) : "—"}</span></span>
                  <span style={{ fontFamily: MONO, fontSize: 14.5, fontWeight: 700, color: ratio >= 1 ? "#2ECC71" : ratio > 0 ? "#E8A217" : C.muted }}>{seeded > 0 ? ratio.toFixed(2) : "—"}</span>
                </div>
              );
              return (
                <>
                  <ScenarioSlider label="Creators" sub="· seeded/mo" value={seeded} min={0} max={300} step={1} color="#D7262B" fmt={(v) => `${Math.round(v)}/mo`} onChange={(v) => setField("creatorsPerMonth", v)} above={above} C={C} />
                  {}
                  <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5, minHeight: 32 }}>
                    <span style={{ color: "#D7262B", fontFamily: MONO }}>{winners.toFixed(1)}</span> winners/mo →{" "}
                    <span style={{ color: C.text, fontFamily: MONO, fontWeight: 700 }}>{Math.round(hitCust)}</span> customers/mo
                    {affCust > 0 && <> + <span style={{ fontFamily: MONO }}>{Math.round(affCust)}</span> from{" "}
                      <span style={{ fontFamily: MONO }}>{Math.round(last?.posting || 0)}</span> affiliates still posting
                      {(last?.restockCans || 0) > 0 && <> (restocked <span style={{ fontFamily: MONO }}>{Math.round(last.restockCans)}</span> cans)</>}</>}
                    {halo > 0 && <> + <span style={{ fontFamily: MONO }}>{Math.round(halo)}</span> Amazon halo</>}
                  </div>
                </>
              );
            })()}
            {sliderDrivers(fieldsOf("Creators", ["creatorsPerMonth"]), "#D7262B")}
          </div>
          <div>
            <ScenarioSlider label="D2C ads" sub="· peak $/mo" value={NN("adSpendCap")} min={0} max={50000} step={500} color="#7B8CDE" fmt={(v) => (v > 0 ? `$${Math.round(v / 1000)}k` : "off")} onChange={(v) => setField("adSpendCap", v)} C={C} />
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5, minHeight: 32 }}>
              {NN("adSpendCap") > 0
                ? <>${NN("startAdSpend").toLocaleString()} from {monShort(NN("adStartMonth"))}, ramping {NN("adGrowthPct")}%/mo up to the cap</>
                : <>paid ads off — no ad spend, no paid customers</>}
            </div>
            {sliderDrivers(fieldsOf("D2C ads", ["adSpendCap", "organicRefPct", "repeatRatePct", "avgOrderCans"]), "#7B8CDE")}
          </div>
          <div>
            <ScenarioSlider label="Organic" sub="· referral %/mo" value={NN("organicRefPct")} min={0} max={20} step={0.5} color="#2ECC71" fmt={(v) => `${v}%`} onChange={(v) => setField("organicRefPct", v)} C={C} />
            <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5, minHeight: 32 }}>
              % of the customer base that refers a new customer each month — no acquisition cost
            </MoreInfo>
            {sliderDrivers(fieldsOf("D2C ads").filter(([k]) => ["repeatRatePct", "avgOrderCans"].includes(k)), "#2ECC71")}
            {sliderDrivers(fieldsOf("Subscribe"), "#2ECC71")}
          </div>
        </div>
      </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, alignItems: "start" }}>
            {}
            {[GROUPS.find((g) => g.tab === "Cash"), GROUPS.find((g) => g.tab === "Op costs")].map((g) => (
              <div key={g.tab} style={card}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: g.tone, marginBottom: 10 }}>{g.title}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {g.fields.map(([k, label]) => (
                    <label key={k} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 13.5, color: C.muted }}>
                      <span style={{ flex: 1 }}>{label}</span>
                      {monthNote(k)}
                      {driverInput(k, inp)}
                    </label>
                  ))}
                </div>
                {g.tab === "Cash" && (
                  <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.border}`, lineHeight: 1.5 }}>
                    Starting cash + month are what Cash on Hand's "Match the plan to the bank" writes. Cash from a raise comes in through Financing (the Raise pills above), not here.
                  </MoreInfo>
                )}
                {g.tab === "Op costs" && (
                  <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.border}`, lineHeight: 1.5 }}>
                    Production levers (coverage, lead, deposit, mats lead) are edited on the Purchasing schedule header.
                  </MoreInfo>
                )}
              </div>
            ))}
          </div>
        </div>
      </>)}

      {}
      <EngineDiagram C={C} money={money} d={diagramData} drivers={drivers} onChange={setField} monShort={monShort} />
      {}
    </div>
  );
}

function GECharts({ rows, runMonths, matBuys, C, monShort, hoverM, onHover }) {
  const [localI, setLocalI] = useState(null);
  if (!rows || rows.length < 2) return null;
  const hoverI = onHover ? (hoverM != null && rows.findIndex((r) => r.m === hoverM) >= 0 ? rows.findIndex((r) => r.m === hoverM) : null) : localI;
  const setHoverI = (i) => (onHover ? onHover(i == null ? null : rows[i].m) : setLocalI(i));
  const W = 1200, padL = 60, padR = 26;
  const n = rows.length;
  const xAt = (i) => padL + (i * (W - padL - padR)) / (n - 1);
  const path = (vals, yFn) => vals.map((v, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yFn(v).toFixed(1)}`).join(" ");
  const niceStep = (range, target) => { const raw = (range || 1) / target; const mag = Math.pow(10, Math.floor(Math.log10(raw))); const norm = raw / mag; const s = norm >= 5 ? 5 : norm >= 2 ? 2 : 1; return s * mag; };
  const niceStepUp = (range, target) => { const raw = (range || 1) / target; const mag = Math.pow(10, Math.floor(Math.log10(raw))); const norm = raw / mag; const s = norm > 5 ? 10 : norm > 2.5 ? 5 : norm > 2 ? 2.5 : norm > 1 ? 2 : 1; return s * mag; };
  const fmt$ = (v) => { const a = Math.abs(v), s = v < 0 ? "-$" : "$"; if (a >= 1000) return s + (a / 1000).toFixed(a >= 10000 || a % 1000 < 1 ? 0 : 1) + "k"; return s + Math.round(a); };
  const fmtK = (v) => (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "k" : Math.round(v).toString());
  const lbl = { fontSize: 12, fill: C.muted, fontFamily: MONO };
  const grid = C.border;

  const aT = 28, aB = 186;
  const cash = rows.map((r) => r.cash);
  const cMax = Math.max(0, ...cash), cMin = Math.min(0, ...cash);
  const yA = (v) => aB - ((v - cMin) / ((cMax - cMin) || 1)) * (aB - aT);
  const zeroY = yA(0);
  const neg = cMin < 0;
  const cashLine = path(cash, yA);
  const cashArea = `M${xAt(0).toFixed(1)},${zeroY.toFixed(1)} ${cash.map((v, i) => `L${xAt(i).toFixed(1)},${yA(v).toFixed(1)}`).join(" ")} L${xAt(n - 1).toFixed(1)},${zeroY.toFixed(1)} Z`;
  const cStep = niceStep(cMax - cMin, 5);
  const cTicks = []; for (let t = Math.ceil(cMin / cStep) * cStep; t <= cMax + cStep / 2; t += cStep) cTicks.push(t);

  const bT = 220, bB = 330;
  const rev = rows.map((r) => r.grossRev), rMax = Math.max(1, ...rev);
  const inv = rows.map((r) => r.canInv || 0), iMax = Math.max(1, ...inv);
  const rStep = niceStepUp(rMax, 3), rTop = Math.ceil(rMax / rStep) * rStep;
  const yRev = (v) => bB - (v / rTop) * (bB - bT);
  const yInv = (v) => bB - (v / iMax) * (bB - bT);
  const invArea = `M${xAt(0).toFixed(1)},${bB} ${inv.map((v, i) => `L${xAt(i).toFixed(1)},${yInv(v).toFixed(1)}`).join(" ")} L${xAt(n - 1).toFixed(1)},${bB} Z`;
  const cansSold = rows.map((r) => (r.d2cCans || 0) + (r.wsCans || 0));
  const rTicks = []; for (let t = 0; t <= rTop + rStep / 2; t += rStep) rTicks.push(t);

  const monthIdx = {}; rows.forEach((r, i) => { monthIdx[r.m] = i; });
  const runIdx = (runMonths || []).map((m) => monthIdx[m]).filter((i) => i != null);
  const buyPts = (matBuys || []).map((b) => ({ ...b, i: monthIdx[b.m] })).filter((b) => b.i != null);
  const raisePts = rows.map((r, i) => ({ i, amount: r.finIn || 0, m: r.m })).filter((r) => r.amount > 0);
  const tick = (i) => (i % 2 === 0 || i === n - 1);

  const dtcRevTot = rows.reduce((s, r) => s + (r.d2cRev || 0), 0);
  const wsRevTot = rows.reduce((s, r) => s + (r.wsRev || 0), 0);
  const totRevAll = dtcRevTot + wsRevTot;
  const dtcPct = totRevAll > 0 ? Math.round((dtcRevTot / totRevAll) * 100) : 0;
  const wsPct = totRevAll > 0 ? 100 - dtcPct : 0;

  const calMonth = (m) => ((m - 1) % 12) + 1;
  const quarterFlags = rows.map((r, i) => ({ r, i }))
    .filter(({ r }) => calMonth(r.m) % 3 === 0)
    .map(({ r, i }) => {
      const q = Math.ceil(calMonth(r.m) / 3), yr = 26 + Math.floor((r.m - 1) / 12);
      const inQ = rows.filter((x) => x.m > r.m - 3 && x.m <= r.m);
      const total = inQ.reduce((a, x) => a + (x.grossRev || 0), 0);
      return { i, label: `Q${q}·${yr}`, total, months: inQ.length, partial: inQ.length < 3 };
    });
  const flagAt = new Set(quarterFlags.map((f) => f.i));

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "12px 14px 6px", marginBottom: 18 }}>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>Cash runway, revenue &amp; inventory</span>
        <Legend c={neg ? "#D7262B" : "#2ECC71"} label="Cash balance" C={C} />
        <Legend c="#E8A217" label="Production run" C={C} shape="dash" />
        {buyPts.length > 0 && <Legend c="#B57BDE" label="Materials buy ($ out)" C={C} shape="tri" />}
        {raisePts.length > 0 && <Legend c="#7B8CDE" label="Raise ($ in)" C={C} shape="diamond" />}
        <Legend c="#4ECDC4" label="Gross revenue" C={C} />
        <Legend c="#7B8CDE" label="Can inventory" C={C} />
        <span title="Share of gross revenue across the shown horizon" style={{ marginLeft: "auto", fontSize: 13, fontWeight: 700, fontFamily: MONO, color: C.muted }}>
          Rev mix: <span style={{ color: "#7B8CDE" }}>DTC {dtcPct}%</span> · <span style={{ color: "#4ECDC4" }}>Wholesale {wsPct}%</span>
        </span>
        <Legend c="#E2F74B" label="Cans sold (labels)" C={C} shape="num" />
        <Legend c="#4ECDC4" label="Quarterly revenue" C={C} shape="chip" />
        {rows.some((r) => r.shortCans > 0) && <Legend c="#D7262B" label="Can't supply" C={C} />}
      </div>
      <svg viewBox={`0 0 ${W} 352`} width="100%" style={{ display: "block", overflow: "visible" }}>
        {runIdx.map((i) => <line key={`r${i}`} x1={xAt(i)} y1={aT} x2={xAt(i)} y2={bB} stroke="#E8A217" strokeOpacity="0.28" strokeWidth="1.5" strokeDasharray="2 3" />)}
        {}
        {buyPts.map((b) => (
          <g key={`mb${b.i}`}>
            <path d={`M${(xAt(b.i) - 5).toFixed(1)},${aT - 4} L${(xAt(b.i) + 5).toFixed(1)},${aT - 4} L${xAt(b.i).toFixed(1)},${aT + 6} Z`} fill="#B57BDE" />
            <title>{`Materials buy — run${b.runs.length > 1 ? "s" : ""} #${b.runs.join(", #")} · ${fmt$(b.amount)}`}</title>
          </g>
        ))}

        {}
        {raisePts.map((r) => (
          <g key={`fi${r.i}`}>
            <path d={`M${xAt(r.i).toFixed(1)},${(yA(cash[r.i]) - 7).toFixed(1)} l6,7 l-6,7 l-6,-7 Z`} fill="#7B8CDE" stroke={C.card} strokeWidth="1.5" />
            {}
            <text x={xAt(r.i) + (xAt(r.i) > W - padR - 60 ? -10 : 10)} y={yA(cash[r.i]) + 20} textAnchor={xAt(r.i) > W - padR - 60 ? "end" : "start"} style={{ ...lbl, fill: "#7B8CDE", fontWeight: 700 }}>+{fmt$(r.amount)}</text>
            <title>{`Raise lands ${monShort(r.m)} · ${fmt$(r.amount)} — per the Raise toggle`}</title>
          </g>
        ))}

        {}
        {cTicks.map((t, k) => {
          const y = yA(t), isZero = Math.abs(t) < cStep / 2;
          return (
            <g key={`ca${k}`}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={isZero ? C.muted : grid} strokeOpacity={isZero ? 0.55 : 0.32} strokeDasharray={isZero ? "3 3" : "2 4"} />
              <text x={padL - 7} y={y + 3} textAnchor="end" style={{ ...lbl, fill: t < -0.5 ? "#D7262B" : C.muted }}>{fmt$(t)}</text>
            </g>
          );
        })}
        <path d={cashArea} fill={neg ? "#D7262B" : "#2ECC71"} fillOpacity="0.10" />
        <path d={cashLine} fill="none" stroke={neg ? "#D7262B" : "#2ECC71"} strokeWidth="2" />
        {rows.map((r, i) => r.cash < 0 ? <circle key={`n${i}`} cx={xAt(i)} cy={yA(r.cash)} r="2.4" fill="#D7262B" /> : null)}
        <text x={W - padR} y={aT - 5} textAnchor="end" style={{ ...lbl, fontSize: 8, fontWeight: 700 }}>Cash</text>

        {}
        {rTicks.map((t, k) => {
          const y = yRev(t);
          return (
            <g key={`rb${k}`}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={grid} strokeOpacity="0.32" strokeDasharray="2 4" />
              <text x={padL - 7} y={y + 3} textAnchor="end" style={lbl}>{fmt$(t)}</text>
            </g>
          );
        })}
        {}
        {rows.map((r, i) => (r.shortCans > 0 ? (
          <g key={`so${i}`}>
            <rect x={xAt(i) - (W - padL - padR) / (n - 1) / 2} y={bT} width={(W - padL - padR) / (n - 1)} height={bB - bT} fill="#D7262B" fillOpacity="0.13" />
            <text x={xAt(i)} y={bB - 4} textAnchor="middle" style={{ fontSize: 8, fill: "#D7262B", fontFamily: MONO, fontWeight: 700 }}>−{fmtK(r.shortCans)}</text>
            <title>{`${monShort(r.m)}: short ${Math.round(r.shortCans).toLocaleString()} cans — demand the plan can't serve`}</title>
          </g>
        ) : null))}
        <path d={invArea} fill="#7B8CDE" fillOpacity="0.14" />
        <path d={path(rev, yRev)} fill="none" stroke="#4ECDC4" strokeWidth="2.25" />
        {rows.map((r, i) => {
          const y = yRev(rev[i]), v = cansSold[i];
          return (
            <g key={`pt${i}`}>
              <circle cx={xAt(i)} cy={y} r="2.2" fill="#4ECDC4" />
              {v > 0 && !flagAt.has(i) && <text x={xAt(i)} y={y - 6} textAnchor="middle" style={{ fontSize: 8.5, fill: "#E2F74B", fontFamily: MONO, fontWeight: 700 }}>{fmtK(v)}</text>}
            </g>
          );
        })}

        {}
        {quarterFlags.map((f) => {
          const x = xAt(f.i), yPt = yRev(rev[f.i]);
          const text = `${f.label} ${fmt$(f.total)}`;
          const w = text.length * 5.1 + 10, h = 13;
          const yChip = Math.max(bT + 2, yPt - 21);
          const xChip = Math.min(Math.max(padL, x - w / 2), W - padR - w);
          return (
            <g key={`qf${f.i}`}>
              <line x1={x} y1={yPt - 3} x2={x} y2={yChip + h} stroke="#4ECDC4" strokeOpacity="0.5" strokeWidth="1" />
              <rect x={xChip} y={yChip} width={w} height={h} rx="3" fill={C.card} stroke="#4ECDC4" strokeOpacity="0.55" />
              <text x={xChip + w / 2} y={yChip + 9.3} textAnchor="middle" style={{ fontSize: 8.5, fill: "#4ECDC4", fontFamily: MONO, fontWeight: 700 }}>{text}</text>
              <title>{`${f.label} gross revenue: ${fmt$(f.total)}${f.partial ? ` (only ${f.months} month${f.months !== 1 ? "s" : ""} of this quarter are in view)` : ""}`}</title>
            </g>
          );
        })}
        <text x={padL + 2} y={bT - 5} textAnchor="start" style={{ ...lbl, fontSize: 8, fontWeight: 700 }}>Revenue / mo</text>

        {}
        {rows.map((r, i) => tick(i) ? <text key={`x${i}`} x={xAt(i)} y={bB + 13} textAnchor="middle" style={lbl}>{monShort(r.m)}</text> : null)}

        {}
        {hoverI != null && (() => {
          const r = rows[hoverI], x = xAt(hoverI);
          const lines = [
            [monShort(r.m), C.text, true],
            [`Gross rev  ${fmt$(r.grossRev)}`, "#4ECDC4"],
            [`  DTC      ${fmt$(r.d2cRev)}`, C.muted],
            [`  Whlsl    ${fmt$(r.wsRev)}`, C.muted],
            [`Cans sold  ${fmtK((r.d2cCans || 0) + (r.wsCans || 0))}`, "#E2F74B"],
            [`Can inv    ${fmtK(r.canInv || 0)}`, "#7B8CDE"],
            ...(r.shortCans > 0 ? [[`SHORT      ${fmtK(r.shortCans)}`, "#D7262B", true]] : []),
            [`Cash bal   ${fmt$(r.cash)}`, r.cash < 0 ? "#D7262B" : "#2ECC71"],
          ];
          const bw = 118, bh = lines.length * 11 + 8;
          const bx = x + 10 + bw > W - padR ? x - 10 - bw : x + 10;
          const by = Math.min(Math.max(aT, yRev(rev[hoverI]) - bh - 6), bB - bh);
          return (
            <g style={{ pointerEvents: "none" }}>
              <line x1={x} y1={aT} x2={x} y2={bB} stroke={C.muted} strokeOpacity="0.55" strokeWidth="1" />
              <circle cx={x} cy={yA(r.cash)} r="3.4" fill={neg ? "#D7262B" : "#2ECC71"} stroke={C.card} strokeWidth="1.5" />
              <circle cx={x} cy={yRev(rev[hoverI])} r="3.4" fill="#4ECDC4" stroke={C.card} strokeWidth="1.5" />
              <rect x={bx} y={by} width={bw} height={bh} rx="4" fill={C.card} stroke={C.border} />
              {lines.map(([t, col, bold], k) => (
                <text key={k} x={bx + 7} y={by + 12 + k * 11} style={{ fontSize: 8.5, fill: col, fontFamily: MONO, fontWeight: bold ? 700 : 400, whiteSpace: "pre" }}>{t}</text>
              ))}
            </g>
          );
        })()}
        <rect x={padL} y={aT} width={W - padL - padR} height={bB - aT} fill="transparent"
          onMouseLeave={() => setHoverI(null)}
          onMouseMove={(e) => {
            const svg = e.currentTarget.ownerSVGElement;
            const box = svg.getBoundingClientRect();
            const vx = ((e.clientX - box.left) / box.width) * W;
            const i = Math.round(((vx - padL) / (W - padL - padR)) * (n - 1));
            setHoverI(Math.max(0, Math.min(n - 1, i)));
          }} />
      </svg>
    </div>
  );
}

function Legend({ c, label, C, shape }) {
  const swatch =
    shape === "tri" ? <span style={{ width: 0, height: 0, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: `7px solid ${c}`, display: "inline-block" }} />
    : shape === "diamond" ? <span style={{ width: 8, height: 8, background: c, transform: "rotate(45deg)", display: "inline-block" }} />
    : shape === "dash" ? <span style={{ width: 12, height: 0, borderTop: `2px dashed ${c}`, display: "inline-block" }} />
    : shape === "num" ? <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: c }}>123</span>
    : shape === "chip" ? <span style={{ border: `1px solid ${c}`, borderRadius: 3, width: 14, height: 8, display: "inline-block" }} />
    : <span style={{ width: 10, height: 3, borderRadius: 2, background: c, display: "inline-block" }} />;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: C.muted }}>
      {swatch}{label}
    </span>
  );
}
