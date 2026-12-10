import { copackFor, runSizes, orderQtyFor, perArtwork, CANS_PER_GALLON, DEFAULT_CIP_PER_BATCH, copackerPackaging, copackerPackagingFor, readCopacker, copackKey, COPACKER_SETTING } from "../../lib/runCost";
import { VENDOR_NAME } from "../../lib/vendorLeads";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { readPackaging, packagingPerCan, packPriceAt } from "../../lib/packaging";
import { loadBom, productionSkus, skuLine, linesOf, lineMixFor, readSalesMix, blendByLine, SALES_MIX_KEY } from "../../lib/bom";
import { readPackPrices, PACK_PRICE_KEY, perCanFromPacks, readLineups, activeLineupId, blendedPerCan, avgCansPerOrder, DEFAULT_LINEUP_ID, DEFAULT_LINEUPS, freeShipPerOrder, shipFreePatch, boxPerOrder, boxPriceFor } from "../../lib/pricing";
import { subPacks, subDelivery, subShipBox, customerValue } from "../../lib/customerValue";
import { usePublishSnapshot } from "../../lib/pageSnapshot";
import { useDeckMetrics, unitEconomicsPayload } from "../../lib/deckMetrics";
import { pingModelSync } from "../../lib/modelSync";
import MoreInfo from "../MoreInfo";
import KegCard from "./KegCard";


const money = (n, dp = 2) =>
  n == null || isNaN(n) ? "—" : `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (n) => (n == null || isNaN(n) ? "—" : `${Number(n).toFixed(1)}%`);

const FALLBACK_TIERS = [
  { run_size: 0,      tolling: 0.48, cleaning: 0, ingredient_discount: 0.00 },
  { run_size: 12000,  tolling: 0.43, cleaning: 0, ingredient_discount: 0.00 },
  { run_size: 24000,  tolling: 0.38, cleaning: 0, ingredient_discount: 0.00 },
  { run_size: 50000,  tolling: 0.35, cleaning: 0, ingredient_discount: 0.20 },
  { run_size: 100000, tolling: 0.31, cleaning: 0, ingredient_discount: 0.20 },
  { run_size: 120000, tolling: 0.28, cleaning: 0, ingredient_discount: 0.20 },
];
const runLabel = (n) => (n >= 1000 ? `${n / 1000}K` : String(n));

export default function UnitEconomics({ C, supabase, mix: mixProp, setMix: setMixProp, embedded = false, headless = false }) {
  const [runSize, setRunSize] = useState(0);
  const [planTotal, setPlanTotal] = useState(0);
  const [tiers, setTiers] = useState(FALLBACK_TIERS);
  const [editTiers, setEditTiers] = useState(false);
  const [vprices, setVprices] = useState([]);
  const [copacker, setCopacker] = useState(null);
  const [perCanLever, setPerCanLever] = useState(7.49);
  const [packPrices, setPackPrices] = useState(null);
  const [priceBuf, setPriceBuf] = useState({});
  const [saveErr, setSaveErr] = useState(null);
  const [packFormats, setPackFormats] = useState([]);

  const [pkgPrice, setPkgPrice] = useState(() => readPackaging([]));
  const PACKAGING = [
    { label: "12 oz can", perCan: 1, moq: pkgPrice.can.moq, step: pkgPrice.can.step, roundUpAt: pkgPrice.can.roundUpAt, price: pkgPrice.can.price, item: pkgPrice.can, perArtwork: true },
    { label: "Can end",   perCan: 1, moq: pkgPrice.end.moq, step: pkgPrice.end.step, price: pkgPrice.end.price, item: pkgPrice.end },
  ];
  const [bom, setBom] = useState([]);
  const [adders, setAdders] = useState([]);
  const [econ, setEcon] = useState([]);
  const [skuId, setSkuId] = useState(null);
  const [mixState, setMixState] = useState({});
  const [salesMix, setSalesMix] = useState({});
  const mix = mixProp !== undefined ? mixProp : mixState;
  const setMix = setMixProp || setMixState;
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [showBom, setShowBom] = useState(false);
  const [gDrivers, setGDrivers] = useState({});
  const [geLtv, setGeLtv] = useState(null);
  const [ueTab, setUeTab] = useState("pricing");
  const [lineups, setLineups] = useState(DEFAULT_LINEUPS);
  const [activeLine, setActiveLine] = useState(DEFAULT_LINEUP_ID);
  const [lineBuf, setLineBuf] = useState({});

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const [b, a, e, t, v, fs, pf] = await Promise.all([
        loadBom(supabase),
        supabase.from("sku_cogs").select("*").order("sort_order"),
        supabase.from("unit_economics").select("*"),
        supabase.from("cogs_tiers").select("*").order("sort_order"),
        supabase.from("vendor_prices").select("*"),
        supabase.from("finance_settings").select("key,num,txt").in("key", ["msrp_per_can", ...Object.values(PACK_PRICE_KEY), "production_mix", "growth_engine_drivers", "pack_lineup_active", "pack_lineups", SALES_MIX_KEY, COPACKER_SETTING]),
        supabase.from("pack_formats").select("id, cans, outbound_ship_cost, shipping_charged, ship_absorbed"),
        supabase.from("deck_metrics").select("data").eq("section", "growth").maybeSingle().then((r) => { setGeLtv(r?.data?.data?.ltv_cac_2027 || null); return r; }, () => null),
      ]);
      if (!alive) return;
      const firstErr = b.error || a.error || e.error;
      if (firstErr) { setErr(firstErr.message); setLoading(false); return; }
      const prodSkus = productionSkus(b.skus), prod = new Set(prodSkus.map((s) => s.id));
      const prodBom = b.bom.filter((r) => prod.has(r.sku_id));
      setBom([...prodBom].sort((x, y) => y.cost_per_can - x.cost_per_can)); setAdders(a.data || []); setEcon((e.data || []).filter((r) => prod.has(r.sku_id)));
      setPackFormats(pf.data || []);
      if (t.data && t.data.length) setTiers(t.data);
      if (v.data) setVprices(v.data);
      const fsMap = Object.fromEntries((fs?.data || []).map((r) => [r.key, r.num]));
      try { const gd = (fs?.data || []).find((r) => r.key === "growth_engine_drivers")?.txt; if (gd) setGDrivers(JSON.parse(gd) || {}); } catch {  }
      const perCan = fsMap.msrp_per_can != null ? Number(fsMap.msrp_per_can) : 7.49;
      setPerCanLever(perCan);
      setPackPrices(readPackPrices((k) => fsMap[k], perCan));
      const fsGet = (k) => { const r = (fs?.data || []).find((x) => x.key === k); return r ? (r.txt ?? r.num) : null; };
      setLineups(readLineups(fsGet));
      setActiveLine(activeLineupId(fsGet));
      setCopacker(readCopacker(fsGet(COPACKER_SETTING)));
      setSalesMix(readSalesMix(fsGet(SALES_MIX_KEY), linesOf(prodSkus)));
      const skuIds = [...new Set([...(e.data || []).filter((r) => prod.has(r.sku_id)), ...prodBom].map((r) => r.sku_id))];
      const firstSku = skuIds[0] || null;
      setSkuId((cur) => cur || (skuIds.length > 1 ? "__combined__" : firstSku));
      let seedMix = null;
      try {
        const pm = (fs?.data || []).find((r) => r.key === "production_mix")?.txt;
        if (pm) { const o = JSON.parse(pm); if (o && typeof o === "object") seedMix = o; }
      } catch {  }
      if (mixProp === undefined) setMixState((cur) => (Object.keys(cur).length ? cur : (seedMix || Object.fromEntries(skuIds.map((id) => [id, 5000])))));
      const planned = Object.values(seedMix || {}).reduce((s, n) => s + (Number(n) || 0), 0);
      setPlanTotal(planned);
      setRunSize((cur) => cur || planned || 5000);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    supabase.from("tenplus").select("tasks").eq("id", 3).single().then(({ data }) => {
      if (!alive || !data?.tasks) return;
      try { const raw = typeof data.tasks === "string" ? JSON.parse(data.tasks) : data.tasks; setPkgPrice(readPackaging(raw.suppliers)); } catch {  }
    });
    return () => { alive = false; };
  }, [supabase]);

  const [kavaCoa, setKavaCoa] = useState(null);
  useEffect(() => {
    let alive = true;
    supabase.from("vendor_coa").select("*").eq("vendor_id", "kalani").order("created_at", { ascending: false }).then(({ data }) => {
      if (!alive || !data?.length) return;
      setKavaCoa({ ...data[0], sources: data.length });
    });
    return () => { alive = false; };
  }, [supabase]);
  usePublishSnapshot("kava_coa", kavaCoa ? {
    vendor: "Kalani", lot: kavaCoa.lot, product: kavaCoa.product || "",
    chemotype: kavaCoa.chemotype, noble: kavaCoa.species_noble, botanical: kavaCoa.botanical_name,
    total_kavalactones_pct: kavaCoa.total_kavalactones, flavokavain_b_pct: kavaCoa.flavokavain_b,
    labs_confirming: kavaCoa.sources,
  } : null);

  const skus = useMemo(() => {
    const m = new Map();
    econ.forEach((r) => m.set(r.sku_id, r.sku_name));
    bom.forEach((r) => { if (!m.has(r.sku_id)) m.set(r.sku_id, r.sku_name); });
    return [...m.entries()].map(([id, name]) => ({ id, name }));
  }, [econ, bom]);

  const lines = useMemo(() => linesOf(skus), [skus]);
  const runLine = useMemo(() => {
    const named = Object.entries(mix).filter(([, c]) => Number(c) > 0).map(([id]) => skuLine(skus.find((s) => s.id === id))).filter(Boolean);
    return named[0] || lines[0] || "HYDRATION";
  }, [mix, skus, lines]);
  const runSkus = useMemo(() => skus.filter((s) => skuLine(s) === runLine), [skus, runLine]);

  const skuBom = useMemo(() => bom.filter((r) => r.sku_id === skuId), [bom, skuId]);
  const skuAdders = useMemo(() => adders.filter((r) => r.sku_id === skuId), [adders, skuId]);
  const packs = useMemo(
    () => econ.filter((r) => r.sku_id === skuId).sort((a, b) => a.cans - b.cans),
    [econ, skuId]
  );

  const sortedTiers = useMemo(() => [...tiers].sort((a, b) => a.run_size - b.run_size), [tiers]);

  const priceIndex = useMemo(() => {
    const m = new Map();
    vprices.forEach((p) => {
      const k = `${p.vendor_id}|${p.product_code}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push([Number(p.min_qty || 0), Number(p.price_per_unit || 0)]);
    });
    m.forEach((arr) => arr.sort((a, b) => a[0] - b[0]));
    return m;
  }, [vprices]);
  const priceFor = (vendorId, code, qty) => {
    const arr = priceIndex.get(`${vendorId}|${code}`);
    if (!arr || !arr.length) return null;
    let price = arr[0][1];
    for (const [mn, pr] of arr) if (qty >= mn) price = pr;
    return price;
  };
  const coV = copackKey(copacker);
  const coName = VENDOR_NAME[coV] || coV;
  const cipPerBatch = priceFor(coV, "CIP-BATCH", 1) ?? DEFAULT_CIP_PER_BATCH;
  const coPkg = useMemo(() => copackerPackaging(vprices, copacker), [vprices, copacker]);
  const tier = useMemo(() => {
    const co = copackFor({ tiers: sortedTiers, perSkuCans: { [skuId || "sku"]: runSize }, cipPerBatch });
    return { tolling: co.blendedRate, cleaning: co.cipPerCan, gallons: runSize / CANS_PER_GALLON };
  }, [sortedTiers, runSize, skuId, cipPerBatch]);
  const orderQty = (r, run) => {
    const gpc = Number(r.grams_per_can || 0), ug = Number(r.unit_grams || 0), moq = Number(r.moq_qty || 0);
    if (!(ug > 0)) return 0;
    const needed = (run * gpc) / ug;
    return moq > 0 ? orderQtyFor(needed, moq, r.order_step) : needed;
  };
  const ingCostPerCan = (r, run) => {
    const gpc = Number(r.grams_per_can || 0), ug = Number(r.unit_grams || 0);
    if (r.vendor_id && r.cost_code && ug > 0) {
      const price = priceFor(r.vendor_id, r.cost_code, orderQty(r, run));
      if (price != null) return (gpc / ug) * price;
    }
    return Number(r.cost_per_can || 0);
  };

  const stack = useMemo(() => {
    const curLine = skuLine(skus.find((s) => s.id === skuId));
    const isKava = (r) => /kava|kratom/i.test(r.ingredient || "");
    const kava = skuBom.filter(isKava).reduce((s, r) => s + ingCostPerCan(r, runSize), 0);
    const otherIng = skuBom.filter((r) => !isKava(r)).reduce((s, r) => s + ingCostPerCan(r, runSize), 0);
    const pack = packagingPerCan(pkgPrice, runSize);
    const coPack = copackerPackagingFor(coPkg, runSize).perCan;
    const tolling = Number(tier.tolling || 0);
    const cleaning = Number(tier.cleaning || 0);
    const rows = [
      { label: curLine === "INSPIRE" ? "Kratom (active · 35mg MIT)" : "Kava (active · 200mg KL)", value: kava, tone: C.accent },
      { label: "Other ingredients", value: otherIng },
      { label: "Packaging (can + end)", value: pack },
      ...(coPkg.length ? [{ label: `Pack-out from ${coName} (${coPkg.map((p) => p.item).join(", ")})`, value: coPack }] : []),
      { label: "Tolling / co-pack (per can)", value: tolling },
      { label: `Batch fee ($${cipPerBatch}/batch ÷ run)`, value: cleaning },
    ];
    const total = kava + otherIng + pack + coPack + tolling + cleaning;
    return { rows, total, kavaShare: total ? (kava / total) * 100 : 0 };
  }, [skuBom, skuAdders, tier, runSize, priceIndex, C.accent, pkgPrice, skus, skuId, coPkg, coName, cipPerBatch]);

  const outlayFor = (run) => {
    let ing = 0, consumed = 0;
    skuBom.forEach((r) => {
      const gpc = Number(r.grams_per_can || 0), ug = Number(r.unit_grams || 0), moq = Number(r.moq_qty || 0);
      if (!(ug > 0) || !(moq > 0)) return;
      const needed = (run * gpc) / ug;
      const ordered = orderQtyFor(needed, moq, r.order_step);
      const price = priceFor(r.vendor_id, r.cost_code, ordered) || 0;
      ing += ordered * price;
      consumed += needed * price;
    });
    let pkg = 0;
    PACKAGING.forEach((p) => {
      const ordered = orderQtyFor(run * p.perCan, p.moq, p.step, p.roundUpAt), price = packPriceAt(p.item, ordered);
      pkg += ordered * price;
      consumed += run * p.perCan * price;
    });
    const cp = copackerPackagingFor(coPkg, run);
    pkg += cp.total; consumed += cp.total;
    const total = ing + pkg;
    return { ing, pkg, total, consumed, inventory: total - consumed };
  };
  const outlays = useMemo(() => sortedTiers.map((t) => ({ run: t.run_size, ...outlayFor(t.run_size) })), [sortedTiers, skuBom, priceIndex, pkgPrice, coPkg]); // eslint-disable-line react-hooks/exhaustive-deps

  const combined = skuId === "__combined__";

  const coPackFor = (cansBy, filled = null) => {
    const co = copackFor({ tiers: sortedTiers, perSkuCans: cansBy, filledCans: filled, cipPerBatch });
    return { tolling: co.blendedRate, cleaning: co.cipPerCan, tolling$: co.tolling, cip$: co.cip, batches: co.batches, perSku: co.perSku };
  };

  const computeBuild = (mixObj) => {
    const cansBy = {}; Object.entries(mixObj).forEach(([id, c]) => { cansBy[id] = Number(c) || 0; });
    const totalCans = Object.values(cansBy).reduce((a, b) => a + b, 0);
    const perSku = {}; Object.keys(cansBy).forEach((id) => { perSku[id] = 0; });
    const agg = {};
    bom.forEach((r) => {
      const cans = cansBy[r.sku_id] || 0;
      if (!cans) return;
      const key = `${r.vendor_id || ""}|${r.cost_code}`;
      if (!agg[key]) agg[key] = { ingredient: r.ingredient, vendor_id: r.vendor_id, code: r.cost_code, ug: Number(r.unit_grams) || 0, moq: Number(r.moq_qty) || 0, step: Number(r.order_step) || 0, unit: r.purchase_unit, grams: 0, skus: new Set(), rows: [] };
      agg[key].grams += (Number(r.grams_per_can) || 0) * cans;
      agg[key].skus.add(r.sku_id);
      agg[key].rows.push({ sku_id: r.sku_id, gpc: Number(r.grams_per_can) || 0, cost_per_can: Number(r.cost_per_can) || 0, cans });
    });
    let ingCash = 0, ingConsumed = 0;
    const lines = Object.values(agg).map((a) => {
      const priced = a.ug > 0 && a.vendor_id && a.code ? priceFor(a.vendor_id, a.code, a.moq > 0 ? orderQtyFor(a.grams / a.ug, a.moq, a.step) : a.grams / a.ug) : null;
      if (priced == null) {
        const consumed = a.rows.reduce((s, r) => s + r.cost_per_can * r.cans, 0);
        a.rows.forEach((r) => { perSku[r.sku_id] += r.cost_per_can * r.cans; });
        ingCash += consumed; ingConsumed += consumed;
        return { ingredient: a.ingredient, shared: a.skus.size > 1, static: true, neededU: null, orderU: null, unit: a.unit, price: null, cash: consumed, consumed, carried: 0 };
      }
      const neededU = a.grams / a.ug;
      const orderU = a.moq > 0 ? orderQtyFor(neededU, a.moq, a.step) : neededU;
      const cash = orderU * priced, consumed = neededU * priced;
      a.rows.forEach((r) => { perSku[r.sku_id] += (r.gpc * r.cans / a.ug) * priced; });
      ingCash += cash; ingConsumed += consumed;
      return { ingredient: a.ingredient, shared: a.skus.size > 1, static: false, neededU, orderU, unit: a.unit, price: priced, cash, consumed, carried: cash - consumed };
    }).sort((x, y) => y.cash - x.cash);
    const canP = PACKAGING.find((p) => p.perArtwork);
    const art = canP ? perArtwork(canP.item, Object.fromEntries(Object.entries(cansBy).map(([id, c]) => [id, c * canP.perCan]))) : null;
    const filledBy = {}; Object.keys(cansBy).forEach((id) => { filledBy[id] = art?.perSku[id] ? art.perSku[id].filled : cansBy[id]; });
    const filledTotal = Object.values(filledBy).reduce((a, b) => a + b, 0);
    let pkgCash = art ? art.line : 0, pkgConsumed = art ? art.consumed : 0;
    if (art) Object.entries(art.perSku).forEach(([id, x]) => { perSku[id] += x.filled * x.price; });
    PACKAGING.filter((p) => !p.perArtwork).forEach((p) => {
      const ordered = orderQtyFor(filledTotal * p.perCan, p.moq, p.step, p.roundUpAt), price = packPriceAt(p.item, ordered);
      pkgCash += ordered * price;
      pkgConsumed += filledTotal * p.perCan * price;
      Object.keys(filledBy).forEach((id) => { perSku[id] += filledBy[id] * p.perCan * price; });
    });
    const cp = copackerPackagingFor(coPkg, filledTotal);
    pkgCash += cp.total; pkgConsumed += cp.total;
    Object.keys(filledBy).forEach((id) => { perSku[id] += filledBy[id] * cp.perCan; });
    const co = coPackFor(cansBy, filledBy);
    const coCash = co.tolling$ + co.cip$;
    Object.keys(cansBy).forEach((id) => { perSku[id] += filledBy[id] * (co.perSku[id]?.rate || 0) + (cansBy[id] > 0 ? cipPerBatch : 0); });
    const cash = ingCash + pkgCash + coCash;
    const consumed = ingConsumed + pkgConsumed + coCash;
    return {
      totalCans: filledTotal, batchCans: totalCans, lines, cash, consumed, carried: cash - consumed,
      ingCash, pkgCash, coCash, coTier: co, ingConsumed, pkgConsumed,
      blendedPerCan: filledTotal ? consumed / filledTotal : 0,
      perSku: Object.keys(cansBy).map((id) => ({ id, cans: filledBy[id], batch: cansBy[id], consumed: perSku[id], perCan: filledBy[id] ? perSku[id] / filledBy[id] : 0 })),
    };
  };

  const build = useMemo(() => (combined ? computeBuild(mix) : null), [combined, mix, bom, priceIndex, tiers, pkgPrice, coPkg, cipPerBatch]); // eslint-disable-line react-hooks/exhaustive-deps

  const blendedAt = (mixObj) => {
    const per = {};
    for (const l of lines) { const m = lineMixFor(mixObj, l, skus); if (Object.keys(m).length) per[l] = computeBuild(m); }
    return { per, perCan: blendByLine(Object.fromEntries(Object.entries(per).map(([l, b]) => [l, b.blendedPerCan])), salesMix) };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lineBlend = useMemo(() => blendedAt(mix), [lines, mix, skus, salesMix, bom, priceIndex, tiers, pkgPrice, coPkg, cipPerBatch]);
  const lineBuilds = lineBlend.per;
  const blendedNow = lineBlend.perCan;

  const mixSeeded = useRef(false);
  const lastMixSaved = useRef(null);
  useEffect(() => {
    if (embedded || mixProp !== undefined || loading || !combined) return;
    const json = JSON.stringify(mix);
    if (!mixSeeded.current) { mixSeeded.current = true; lastMixSaved.current = json; return; }
    if (json === lastMixSaved.current) return;
    const t = setTimeout(() => {
      lastMixSaved.current = json;
      const stamp = new Date().toISOString();
      const writes = [supabase.from("finance_settings").upsert({ key: "production_mix", txt: json, updated_at: stamp }, { onConflict: "key" })];
      const cogs = blendedNow != null && blendedNow > 0 ? +blendedNow.toFixed(5) : (build && build.totalCans > 0 ? +(build.consumed / build.totalCans).toFixed(5) : null);
      if (cogs != null && isFinite(cogs) && cogs > 0) {
        writes.push(supabase.from("finance_settings").upsert({ key: "prod_cogs_per_can", num: cogs, updated_at: stamp }, { onConflict: "key" }));
      }
      Promise.all(writes).then((rs) => {
        const err = rs.find((r) => r?.error);
        if (err) console.error("plan save", err.error); else pingModelSync();
      });
      setPlanTotal(Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0));
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mix, build, blendedNow, combined, loading, embedded, mixProp, supabase]);
  const salesSeeded = useRef(false);
  const lastSalesSaved = useRef(null);
  useEffect(() => {
    if (embedded || loading || !Object.keys(salesMix).length) return;
    const json = JSON.stringify(salesMix);
    if (!salesSeeded.current) { salesSeeded.current = true; lastSalesSaved.current = json; return; }
    if (json === lastSalesSaved.current) return;
    const t = setTimeout(() => {
      lastSalesSaved.current = json;
      const stamp = new Date().toISOString();
      const writes = [supabase.from("finance_settings").upsert({ key: SALES_MIX_KEY, txt: json, updated_at: stamp }, { onConflict: "key" })];
      if (blendedNow != null && isFinite(blendedNow) && blendedNow > 0) {
        writes.push(supabase.from("finance_settings").upsert({ key: "prod_cogs_per_can", num: +blendedNow.toFixed(5), updated_at: stamp }, { onConflict: "key" }));
      }
      Promise.all(writes).then((rs) => {
        const err = rs.find((r) => r?.error);
        if (err) console.error("sales mix save", err.error); else pingModelSync();
      });
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesMix, blendedNow, loading, embedded, supabase]);
  const separate = useMemo(() => {
    if (!combined) return null;
    const runs = Object.entries(mix).filter(([, c]) => Number(c) > 0).map(([id, c]) => computeBuild({ [id]: c }));
    return runs.reduce((a, r) => ({ cash: a.cash + r.cash, consumed: a.consumed + r.consumed }), { cash: 0, consumed: 0 });
  }, [combined, mix, bom, priceIndex, tiers]);
  const skuName = (id) => skus.find((s) => s.id === id)?.name || id;

  const tierTotals = useMemo(() => runSizes(sortedTiers), [sortedTiers]);
  const DECK_RUN_SIZES = [12000, 24000, 50000, 100000, 213334];
  const costAtTotal = (n) => {
    const total = Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0);
    if (!total) return null;
    const scaled = {};
    Object.entries(mix).forEach(([id, c]) => { scaled[id] = Math.round((Number(c) || 0) * (n / total)); });
    const b = computeBuild(scaled);
    const { per } = blendedAt(scaled);
    per[runLine] = b;
    const bl = (f) => blendByLine(Object.fromEntries(Object.entries(per).map(([l, x]) => [l, f(x)])), salesMix);
    const per1 = (f) => bl((x) => (x.totalCans ? f(x) / x.totalCans : 0));
    const split = { ingredients: per1((x) => x.ingConsumed), packaging: per1((x) => x.pkgConsumed), copack: per1((x) => x.coCash) };
    return { run: n, cash: bl((x) => x.cash), consumed: bl((x) => x.consumed), carried: bl((x) => x.carried), perCan: bl((x) => x.blendedPerCan), cans: b.totalCans, split,
      byLine: Object.fromEntries(Object.entries(per).map(([l, x]) => [l, x.blendedPerCan])) };
  };
  const runSizeRows = useMemo(() => {
    if (!combined) return [];
    const total = Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0);
    if (!total) return [];
    const sizes = tierTotals.map((n) => ({ run_size: n }));
    return sizes.map((t) => {
      const scaled = {};
      Object.entries(mix).forEach(([id, c]) => { scaled[id] = Math.round((Number(c) || 0) * (t.run_size / total)); });
      const b = computeBuild(scaled);
      const perSkuGal = Object.values(scaled).filter((c) => c > 0).map((c) => c / CANS_PER_GALLON);
      return { run: t.run_size, cash: b.cash, consumed: b.consumed, carried: b.carried, perCan: b.blendedPerCan, cans: b.totalCans,
        gallons: b.batchCans / CANS_PER_GALLON, perSkuGal };
    });
  }, [combined, sortedTiers, tierTotals, mix, bom, priceIndex, tiers]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const deckCogsByRun = useMemo(() => (combined ? DECK_RUN_SIZES.map((n) => costAtTotal(n)).filter(Boolean) : []), [combined, mix, bom, priceIndex, tiers, pkgPrice, cipPerBatch, salesMix, lines, skus, coPkg]);
  const scaleRow = deckCogsByRun.length ? deckCogsByRun[deckCogsByRun.length - 1] : null;
  const scaleCogs = scaleRow ? scaleRow.perCan : null;
  const pickRun = (runSize) => {
    const total = Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0) || 1;
    setMix((m) => { const n = {}; Object.entries(m).forEach(([id, c]) => { n[id] = Math.round((Number(c) || 0) * (runSize / total)); }); return n; });
  };

  const SENS_FEE = 0.03, SENS_HORIZON = 12;
  const buildSensitivity = () => {
    const linePacks = (lineups[activeLine] || lineups[DEFAULT_LINEUP_ID] || DEFAULT_LINEUPS[DEFAULT_LINEUP_ID]).packs;
    const price = blendedPerCan(linePacks) || (packPrices?.["4-pack"] != null ? Number(packPrices["4-pack"]) / 4 : perCanLever);
    const baseCogs = scaleCogs ?? (combined && build ? (blendedNow ?? build.blendedPerCan) : stack.total);
    const cac = Number(geLtv?.cac) || Number(gDrivers.cac) || 20;
    const aov = avgCansPerOrder(linePacks) || (Number(gDrivers.avgOrderCans) || 7);
    const repeat = (Number(gDrivers.repeatRatePct) || 9) / 100;
    const CH = ["Shopify", "Tiktok", "Amazon"];
    const chW = CH.map((c) => Math.max(0, Number(gDrivers[`ch${c}Pct`]) || 0));
    const chSum = chW.reduce((a, w) => a + w, 0);
    const chAvg = (k) => CH.reduce((a, c, i) => a + chW[i] * (Number(gDrivers[`ch${c}${k}`]) || 0), 0) / chSum / 100;
    const legacyPromo = ((Number(gDrivers.discountPct) || 20) / 100) * ((gDrivers.promoParticipationPct != null ? Number(gDrivers.promoParticipationPct) : 35) / 100);
    const hasShop = gDrivers.chShopifyDiscPct != null && gDrivers.chShopifyDiscPct !== "";
    const promo = hasShop ? (Number(gDrivers.chShopifyDiscPct) || 0) / 100 : chSum > 0 ? chAvg("DiscPct") : legacyPromo;
    const fee = hasShop ? (Number(gDrivers.chShopifyFeePct) || 0) / 100 : chSum > 0 ? chAvg("FeePct") : SENS_FEE;
    const repeatDisc = Math.max(0, Number(gDrivers.repeatDiscPct ?? 0) || 0) / 100;
    const promoMax = chSum > 0 ? Math.max(...CH.map((c, i) => (chW[i] > 0 ? Number(gDrivers[`ch${c}DiscPct`]) || 0 : 0))) / 100 : promo;
    const promoLo = Math.max(0, Math.round(promo * 100 - 5) / 100), promoHi = Math.round(promo * 100 + 5) / 100;
    const lineupLabel = lineups[activeLine]?.label || activeLine;
    const aov1 = Math.round(aov * 10) / 10;
    const aovLo = Math.max(2, Math.round(aov * 0.75));
    const aovHi = Math.round(aov * 1.25);
    const shipPerOrder = freeShipPerOrder(linePacks, packFormats) + boxPerOrder(linePacks, vprices);
    const fulfil = econ.filter((r) => r.pack_fulfillment != null);
    const fulfilPerOrder = fulfil.length ? fulfil.reduce((a, r) => a + Number(r.pack_fulfillment || 0), 0) / fulfil.length : 0;
    const perOrder = shipPerOrder + fulfilPerOrder;
    const perCanContribution = price * (1 - promo) * (1 - fee) - baseCogs;
    const tierRows = (combined && runSizeRows.length ? runSizeRows.map((r) => ({ run: r.run, perCan: r.perCan }))
      : outlays.map((o) => ({ run: o.run, perCan: o.run ? o.consumed / o.run : 0 })))
      .filter((t) => t.perCan > 0).sort((a, b) => a.run - b.run);
    if (!price || !baseCogs || !tierRows.length) return null;
    const loTier = tierRows[0], hiTier = tierRows[tierRows.length - 1];

    const co = ({ p = price, cogs = baseCogs, cans = aov, ship = perOrder, d = 0 }) => cans * (p * (1 - d) * (1 - fee) - cogs) - ship;
    const lostPct = Math.max(0, Math.min(1, (Number(gDrivers?.custChurnPct ?? 8) || 0) / 100));
    const stillBuying = Array.from({ length: SENS_HORIZON }, (_, k) => Math.pow(1 - lostPct, k)).reduce((a, b) => a + b, 0);
    const subPk = subPacks(linePacks, gDrivers.sub24Pct ?? 30);
    const sub = subDelivery(subPk, gDrivers.subDiscPct ?? 15);
    const { ship: subShip, box: subBox } = subShipBox(subPk, packFormats, vprices);
    const coSub = (cogs = baseCogs) => sub.paid * (1 - fee) - sub.cans * cogs - subShip - subBox - fulfilPerOrder;
    const life0 = { custChurnPct: lostPct * 100, subSharePct: Number(gDrivers.subSharePct ?? 15) || 0, subChurnPct: Number(gDrivers.subChurnPct ?? 12) || 0, months: SENS_HORIZON };
    const heroCans = Number(gDrivers.adHeroCans ?? 12) || 0;
    const heroPk = heroCans > 0 ? linePacks.find((pk) => Number(pk.cans) === heroCans && Number(pk.price) > 0) : null;
    const heroFirst = (cogs = baseCogs, d = promo) => Number(heroPk.price) * (1 - d) * (1 - fee) - heroCans * cogs
      - freeShipPerOrder([{ ...heroPk, share: 1 }], packFormats) - boxPriceFor(heroCans, vprices) - fulfilPerOrder;
    const firstOrder = ({ cans, cogs = baseCogs, d = promo } = {}) => (heroPk && cans == null ? heroFirst(cogs, d) : co({ cans: cans ?? aov, cogs, d }));
    const valueFor = ({ cans, cogs = baseCogs, d = promo, rr = repeat } = {}) => customerValue({ ...life0, repeatRatePct: rr * 100,
      first: firstOrder({ cans, cogs, d }), repeat: co({ cans, cogs, d: repeatDisc }), sub: coSub(cogs) });
    const ltvFor = (o) => valueFor(o).value;
    const cell = (rr, c) => ltvFor({ rr }) / c;

    const base = firstOrder({ d: promo });
    const baseValue = valueFor();
    const baseLtvCac = baseValue.value / cac;
    const fmtx = (v) => v.toFixed(1) + "×";
    const cx = (v, sub, x, isBase = false) => ({ v, sub: sub + " · " + fmtx(x), x, base: isBase });

    const repeatLo = Math.max(0.01, Math.round(repeat * 100 * (2 / 3)) / 100);
    const repeatHi = Math.max(repeatLo + 0.01, Math.round(repeat * 100 * (5 / 3)) / 100);
    const pct = (r) => (r * 100).toFixed(0) + "%";
    const oneWay = [
      { label: "CAC", unit: "", cells: [
        cx("$13", (13 / base).toFixed(2) + " ord", ltvFor() / 13),
        cx("$" + cac, (cac / base).toFixed(2) + " ord", ltvFor() / cac, true),
        cx("$30", (30 / base).toFixed(2) + " ord", ltvFor() / 30) ] },
      { label: "AOV", unit: "cans/order", cells: [
        cx(String(aovLo), money(co({ cans: aovLo, d: promo }), 2), ltvFor({ cans: aovLo }) / cac),
        cx(String(aov1), money(base, 2), ltvFor() / cac, true),
        cx(String(aovHi), money(co({ cans: aovHi, d: promo }), 2), ltvFor({ cans: aovHi }) / cac) ] },
      { label: "Repeat", unit: "/mo", cells: [
        cx(pct(repeatLo), "LTV " + money(ltvFor({ rr: repeatLo }), 0), ltvFor({ rr: repeatLo }) / cac),
        cx(pct(repeat), "LTV " + money(ltvFor(), 0), ltvFor() / cac, true),
        cx(pct(repeatHi), "LTV " + money(ltvFor({ rr: repeatHi }), 0), ltvFor({ rr: repeatHi }) / cac) ] },
      { label: "COGS tier", unit: "", cells: [
        cx(runLabel(loTier.run), money(co({ cogs: loTier.perCan, d: promo }), 2), ltvFor({ cogs: loTier.perCan }) / cac),
        cx("current", money(base, 2), ltvFor() / cac, true),
        cx(runLabel(hiTier.run), money(co({ cogs: hiTier.perCan, d: promo }), 2), ltvFor({ cogs: hiTier.perCan }) / cac) ] },
      { label: "Discount", unit: "off list", cells: [
        cx(pct(promoLo), money(co({ d: promoLo }), 2), ltvFor({ d: promoLo }) / cac),
        cx(pct(promo), money(base, 2), ltvFor() / cac, true),
        cx(pct(promoHi), money(co({ d: promoHi }), 2), ltvFor({ d: promoHi }) / cac) ] },
    ];

    const cacRows = [13, cac, 30], repCols = [repeatLo, repeat, repeatHi];
    const twoWay = { cacRows, repCols, grid: cacRows.map((c) => repCols.map((rr) => cell(rr, c))) };

    const path = [
      { label: "Base", note: pct(promo) + " off the first order", ltvcac: ltvFor() / cac },
      { label: "+ Promo discipline", note: "no welcome discount", ltvcac: ltvFor({ d: 0 }) / cac },
      { label: "+ AOV to " + aovHi + " cans", note: "bundle / free-ship", ltvcac: ltvFor({ d: 0, cans: aovHi }) / cac },
      { label: "+ " + runLabel(hiTier.run) + " COGS tier", note: "scale production", ltvcac: ltvFor({ d: 0, cans: aovHi, cogs: hiTier.perCan }) / cac },
    ];

    return { heroCans: heroPk ? heroCans : 0, cacFromForecast: !!Number(geLtv?.cac), price, baseCogs, scaleRun: scaleRow ? scaleRow.run : null, cac, aov: aov1, aovLo, aovHi, loTier, hiTier, perCanContribution, lineupLabel, repeat, repeatLo, repeatHi, promo, promoDepth: promoMax, promoLo, promoHi, perOrder, shipPerOrder, fulfilPerOrder, stillBuying, base, baseLtvCac,
      later: { value: baseValue.value - base, orders: baseValue.orders - 1 }, ltv: baseValue.value, repeatDisc,
      sub: { share: life0.subSharePct, disc: Number(gDrivers.subDiscPct ?? 15) || 0, churn: life0.subChurnPct, cans: sub.cans, paid: sub.paid, value: coSub() }, oneWay, twoWay, path, fmtx, fee, horizon: SENS_HORIZON };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sensitivity = useMemo(() => buildSensitivity(), [packPrices, perCanLever, combined, build, stack.total, gDrivers, runSizeRows, outlays, lineups, activeLine, scaleCogs, scaleRow, packFormats, econ, vprices, geLtv]);

  const prettyVendor = (v, name) => name || String(v || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const bomAll = useMemo(() => {
    const relevant = combined ? Object.keys(mix).filter((id) => Number(mix[id]) > 0) : (skuId ? [skuId] : []);
    const cansOf = (id) => (combined ? (Number(mix[id]) || 0) : runSize);
    const totalCans = relevant.reduce((a, id) => a + cansOf(id), 0);
    if (!totalCans || !bom.length) return null;
    const agg = {};
    bom.forEach((r) => {
      if (!relevant.includes(r.sku_id)) return;
      const key = `${r.vendor_id || ""}|${r.cost_code}`;
      if (!agg[key]) agg[key] = { ingredient: r.ingredient, vendor_id: r.vendor_id, vendor_name: r.vendor_name, code: r.cost_code, unit: r.purchase_unit, unit_grams: Number(r.unit_grams) || 0, moq: Number(r.moq_qty) || 0, step: Number(r.order_step) || 0, skus: new Set(), grams: 0, staticCash: 0, priced: !!(r.vendor_id && r.cost_code && Number(r.unit_grams) > 0) };
      agg[key].skus.add(r.sku_id);
      agg[key].grams += (Number(r.grams_per_can) || 0) * cansOf(r.sku_id);
      agg[key].staticCash += (Number(r.cost_per_can) || 0) * cansOf(r.sku_id);
    });
    const ingredients = Object.values(agg).map((a) => {
      const neededU = a.unit_grams > 0 ? a.grams / a.unit_grams : 0;
      const orderU = a.moq > 0 ? orderQtyFor(neededU, a.moq, a.step) : neededU;
      const price = a.priced ? priceFor(a.vendor_id, a.code, orderU || a.moq) : null;
      const consumed = price != null ? neededU * price : a.staticCash;
      return { ...a, neededU, orderU, price, consumed, perCan: consumed / totalCans, shared: a.skus.size > 1 };
    }).sort((x, y) => y.perCan - x.perCan);
    const ingTotal = ingredients.reduce((a, r) => a + r.perCan, 0);
    const packRows = PACKAGING.map((p) => {
      const price = p.perArtwork
        ? (() => { const a = perArtwork(p.item, Object.fromEntries(relevant.map((id) => [id, cansOf(id) * p.perCan]))); return a.filled ? a.consumed / a.filled : a.price; })()
        : packPriceAt(p.item, orderQtyFor(totalCans * p.perCan, p.moq, p.step, p.roundUpAt));
      return { ingredient: p.label, vendor_id: "cansupply", vendor_name: "CanSupply", unit: "ea", moq: p.moq, price, perCan: p.perCan * price };
    });
    for (const l of copackerPackagingFor(coPkg, totalCans).lines) {
      packRows.push({ ingredient: l.item, vendor_id: coV, vendor_name: coName, unit: l.unit, moq: 0, price: l.price, perCan: l.line / totalCans });
    }
    const packTotal = packRows.reduce((a, r) => a + r.perCan, 0);
    const co = coPackFor(combined ? mix : { [skuId]: totalCans });
    const coRows = [
      { ingredient: "Tolling / canning (per can)", vendor_id: coV, vendor_name: coName, unit: "can", moq: 0, price: co.tolling, perCan: co.tolling },
      { ingredient: "Batch fee (one per SKU)", vendor_id: coV, vendor_name: coName, unit: "batch", moq: 0, price: cipPerBatch, perCan: co.cleaning },
    ];
    const coTotal = co.tolling + co.cleaning;
    const vendors = new Set([...ingredients.filter((i) => i.perCan > 0).map((i) => i.vendor_id || i.ingredient), "cansupply", coV]);
    return { ingredients, packRows, coRows, ingTotal, packTotal, coTotal, total: ingTotal + packTotal + coTotal, totalCans, vendorCount: vendors.size, ingCount: ingredients.length };
  }, [bom, mix, combined, skuId, runSize, priceIndex, pkgPrice, tiers, coPkg, coV, coName, cipPerBatch]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveTier = (run_size, field, raw) => {
    const val = raw === "" ? 0 : parseFloat(raw);
    if (isNaN(val)) return;
    setTiers((prev) => prev.map((t) => (t.run_size === run_size ? { ...t, [field]: val } : t)));
    supabase.from("cogs_tiers").update({ [field]: val, updated_at: new Date().toISOString() })
      .eq("run_size", run_size).then(({ error }) => { if (error) console.error("cogs_tiers save failed:", error); });
  };
  const saveCip = (val) => {
    const v = Math.max(0, Number(val) || 0);
    supabase.from("vendor_prices").update({ price_per_unit: v, updated_at: new Date().toISOString() })
      .eq("vendor_id", coV).eq("product_code", "CIP-BATCH").then(({ error }) => { if (error) console.error("Batch fee save failed:", error); });
    setVprices((prev) => prev.map((p) => (p.vendor_id === coV && p.product_code === "CIP-BATCH" ? { ...p, price_per_unit: v } : p)));
  };

  const saveSetting = (key, num) =>
    supabase.from("finance_settings").upsert({ key, num, updated_at: new Date().toISOString() }, { onConflict: "key" })
      .then(({ error }) => {
        if (error) { console.error("price save failed", key, error); setSaveErr(`${key} did not save — ${error.message}`); }
        else setSaveErr((e) => (e && e.startsWith(key) ? null : e));
      });

  const prices = packPrices || readPackPrices(() => null, perCanLever);
  const priceFull = (pack, cans) => (prices[pack] != null ? Number(prices[pack]) : perCanLever * cans);
  const savePackPrice = (pack, v) => {
    const n = v === "" || v == null ? 0 : parseFloat(v);
    if (isNaN(n)) return;
    setPackPrices((p) => ({ ...(p || {}), [pack]: n }));
    const key = PACK_PRICE_KEY[pack];
    if (!key) return;
    saveSetting(key, n);
    if (pack === "4-pack") {
      saveSetting("msrp_per_can", n / 4);
    }
  };
  const msrpPerCan = perCanFromPacks(prices) || perCanLever;

  const mfgPerCanNow = combined && build ? (blendedNow ?? build.blendedPerCan) : stack.total;
  const activePacks = (lineups[activeLine] || lineups[DEFAULT_LINEUP_ID] || DEFAULT_LINEUPS[DEFAULT_LINEUP_ID]).packs;
  const activeBlendedPerCan = blendedPerCan(activePacks);
  const activeCansPerOrder = avgCansPerOrder(activePacks);
  const shareSum = activePacks.reduce((s, p) => s + (Number(p.share) || 0), 0);
  const persistLineups = (next) => {
    setLineups(next);
    supabase.from("finance_settings").upsert({ key: "pack_lineups", txt: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" })
      .then(({ error }) => { if (error) console.error("pack_lineups save", error); });
  };
  const setShipsFree = (row, on) => {
    if (!row?.id) return;
    const patch = shipFreePatch(row, on);
    setPackFormats((rows) => rows.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
    supabase.from("pack_formats").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id)
      .then(({ error }) => {
        if (error) {
          setPackFormats((rows) => rows.map((r) => (r.id === row.id ? row : r)));
          setSaveErr("free shipping: " + error.message);
        } else { setSaveErr(null); pingModelSync(); }
      });
  };
  const editPack = (lineId, packId, field, rawVal) => {
    const n = rawVal === "" || rawVal == null ? 0 : parseFloat(rawVal);
    if (isNaN(n)) return;
    const val = field === "share" ? n / 100 : n;
    const cur = lineups[lineId] || DEFAULT_LINEUPS[lineId];
    const next = { ...lineups, [lineId]: { ...cur, packs: cur.packs.map((p) => (p.id === packId ? { ...p, [field]: val } : p)) } };
    persistLineups(next);
    if (field === "price") {
      const legacyKey = PACK_PRICE_KEY[packId];
      if (legacyKey) saveSetting(legacyKey, val);
      if (packId === "4-pack") saveSetting("msrp_per_can", val / 4);
    }
  };

  const packsAdj = useMemo(() => packs.map((p) => {
    const mfg = stack.total;
    const price = priceFull(p.pack, p.cans);
    const cogs = mfg * p.cans + Number(p.pack_inbound_freight || 0) + Number(p.pack_fulfillment || 0) + Number(p.pack_outbound_ship || 0);
    const contribution = price - cogs;
    const margin = price ? (contribution / price) * 100 : null;
    return { ...p, price_full: price, mfg_cogs_per_can: mfg, pack_mfg_cogs: mfg * p.cans, pack_total_cogs: cogs, contribution_full: contribution, margin_pct_full: margin };
  }), [packs, stack.total, packPrices, perCanLever]);

  const pricingPacks = useMemo(() => {
    const byPack = {};
    econ.forEach((r) => { (byPack[r.pack] = byPack[r.pack] || []).push(r); });
    const avg = (arr, f) => (arr.length ? arr.reduce((a, r) => a + Number(f(r) || 0), 0) / arr.length : 0);
    const mfgPerCan = combined && build ? (blendedNow ?? build.blendedPerCan) : stack.total;
    return Object.entries(byPack).map(([pack, arr]) => {
      const cans = Number(arr[0].cans) || 0;
      const price = prices[pack] != null ? Number(prices[pack]) : perCanLever * cans;
      const cogs = mfgPerCan * cans + avg(arr, (r) => r.pack_inbound_freight) + avg(arr, (r) => r.pack_fulfillment);
      const pf = packFormats.find((x) => Number(x.cans) === cans);
      const shipCost = pf ? Number(pf.outbound_ship_cost) || 0 : 0;
      const shipAbsorbed = pf ? !!pf.ship_absorbed : false;
      const shipCharged = pf && pf.shipping_charged != null ? Number(pf.shipping_charged) : shipCost;
      const shipMargin = shipAbsorbed ? -shipCost : (shipCharged - shipCost);
      const contribution = price - cogs + shipMargin;
      return { pack, cans, price, cogs, contribution, margin: price ? (contribution / price) * 100 : null, mfgPerCan, is_primary: arr.some((r) => r.is_primary), shipCost, shipCharged, shipMargin, shipAbsorbed };
    }).sort((a, b) => a.cans - b.cans);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [econ, packPrices, perCanLever, build, blendedNow, stack.total, combined, packFormats]);

  const r2 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n) * 100) / 100);
  useDeckMetrics(supabase, "unit_economics", unitEconomicsPayload({
    packs: pricingPacks.map((p) => ({ pack: p.pack, cans: p.cans, sell_price: p.price })),
    mfgPerCan: pricingPacks[0]?.mfgPerCan,
    msrpPerCan: perCanLever,
    cogsByTier: deckCogsByRun.length
      ? Object.fromEntries(deckCogsByRun.map((r) => [r.run, Math.round(r.perCan * 100) / 100]))
      : null,
    cogsSplitAtScale: scaleRow?.split || null,
    sensitivity,
  }));

  usePublishSnapshot("unit_economics", {
    screen: "Unit Economics (pricing & per-pack contribution)",
    mfg_cogs_per_can: r2(pricingPacks[0]?.mfgPerCan),
    packs: pricingPacks.map((p) => ({
      pack: p.pack,
      cans: p.cans,
      sell_price: r2(p.price),
      landed_cogs: r2(p.cogs),
      ship_charged: r2(p.shipCharged),
      ship_cost: r2(p.shipCost),
      ship_margin: r2(p.shipMargin),
      contribution: r2(p.contribution),
      margin_pct: p.margin != null ? Math.round(p.margin * 10) / 10 : null,
    })),
  });

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 18 };
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted };

  if (headless) return null;
  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading unit economics…</div>;
  if (err) return (
    <div style={{ padding: 24 }}>
      <div style={{ ...card, borderColor: "#E8175D55" }}>
        <div style={{ color: "#D7262B", fontWeight: 700, marginBottom: 6 }}>Couldn’t load unit economics</div>
        <div style={{ color: C.muted, fontSize: 13.5 }}>{err}</div>
        <div style={{ color: C.muted, fontSize: 13.5, marginTop: 8 }}>
          If the tables don’t exist yet, run the Slice 0 migrations in Supabase.
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ padding: embedded ? 0 : "18px 20px 60px", margin: embedded ? 0 : "0 auto" }}>
      {}
      {!embedded && (<>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 4 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0 }}>Unit Economics</h1>
        <span style={{ fontSize: 12, fontWeight: 700, color: C.accent, border: `1px solid ${C.accent}55`, borderRadius: 4, padding: "2px 7px" }}>Draft v1</span>
      </div>
      <MoreInfo style={{ fontSize: 13.5, color: C.muted, marginBottom: 14 }}>
        Ingredients priced live from vendor tier quotes · packaging + Metro Logistics fulfillment rates (2026-08-04 rate card) · tolling &amp; cleaning amortize with run size (editable). 3.55 label multiplier.
      </MoreInfo>
      <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: `1px solid ${C.border}`, flexWrap: "wrap" }}>
        {[["pricing", "Pricing & Margin"], ["build", "Cost Build"], ["bom", "BOM"], ["sensitivity", "Sensitivity"]].map(([k, l]) => (
          <button key={k} onClick={() => setUeTab(k)}
            style={{ padding: "9px 14px", background: "transparent", border: "none", borderBottom: `2px solid ${ueTab === k ? C.accent : "transparent"}`, color: ueTab === k ? C.text : C.muted, fontWeight: 600, cursor: "pointer", fontSize: 14.5, fontFamily: "inherit" }}>
            {l}
          </button>
        ))}
      </div>
      </>)}

      {}
      {!embedded && ueTab === "pricing" && (
        <div style={{ ...card, marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div style={lbl}>{lineups[activeLine]?.label} — sell price &amp; order mix</div>
            {saveErr && <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", background: C.red, padding: "3px 10px", borderRadius: 999 }}>⚠ NOT SAVED — {saveErr}</div>}
            <div style={{ fontSize: 12.5, color: C.muted }}>price and mix are editable · COGS at {money(mfgPerCanNow)}/can (current run)</div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
            {activePacks.map((p) => {
              const priceVal = lineBuf[`${p.id}_price`] !== undefined ? lineBuf[`${p.id}_price`] : Number(p.price).toFixed(2);
              const shareVal = lineBuf[`${p.id}_share`] !== undefined ? lineBuf[`${p.id}_share`] : (Number(p.share) * 100).toFixed(0);
              const perCanP = p.cans ? Number(p.price) / p.cans : 0;
              const cogs = mfgPerCanNow * p.cans;
              const contribution = Number(p.price) - cogs;
              const margin = Number(p.price) ? (contribution / Number(p.price)) * 100 : null;
              const commit = (field, raw) => { editPack(activeLine, p.id, field, raw); setLineBuf((b) => { const n = { ...b }; delete n[`${p.id}_${field}`]; return n; }); };
              return (
                <div key={p.id} style={{ ...card, background: C.bg }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                    <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{p.id}</span>
                    <span style={{ fontSize: 13, color: C.muted }}>{p.cans} cans</span>
                  </div>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 12, color: C.muted }}>Price</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <span style={{ color: C.muted, fontSize: 14.5 }}>$</span>
                        <input type="text" inputMode="decimal" value={priceVal}
                          onChange={(e) => setLineBuf((b) => ({ ...b, [`${p.id}_price`]: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => commit("price", e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                          style={{ width: 78, textAlign: "right", background: C.card, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 8px", color: C.text, fontFamily: "JetBrains Mono, monospace", fontSize: 14, fontWeight: 700, outline: "none" }} />
                      </span>
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      <span style={{ fontSize: 12, color: C.muted }}>Order share</span>
                      <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <input type="text" inputMode="decimal" value={shareVal}
                          onChange={(e) => setLineBuf((b) => ({ ...b, [`${p.id}_share`]: e.target.value }))}
                          onFocus={(e) => e.target.select()}
                          onBlur={(e) => commit("share", e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                          style={{ width: 56, textAlign: "right", background: C.card, border: `1px solid ${C.border}`, borderRadius: 5, padding: "6px 8px", color: C.text, fontFamily: "JetBrains Mono, monospace", fontSize: 14, fontWeight: 700, outline: "none" }} />
                        <span style={{ color: C.muted, fontSize: 14.5 }}>%</span>
                      </span>
                    </label>
                  </div>
                  {(() => {
                    const pf = packFormats.find((x) => Number(x.cans) === Number(p.cans));
                    const on = !!pf?.ship_absorbed;
                    const rate = pf ? Number(pf.outbound_ship_cost) || 0 : null;
                    return (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                        <button type="button" role="switch" aria-checked={on} aria-label={`${p.id} ships free`}
                          disabled={!pf?.id} onClick={() => setShipsFree(pf, !on)}
                          style={{ position: "relative", width: 38, height: 22, flex: "none", borderRadius: 999, border: `1px solid ${on ? (C.accSolid || C.text) : C.border}`, background: on ? (C.accSolid || C.text) : C.inset || C.card, cursor: pf?.id ? "pointer" : "not-allowed", opacity: pf?.id ? 1 : 0.5, padding: 0, transition: "background 160ms, border-color 160ms" }}>
                          <span style={{ position: "absolute", top: 2, left: on ? 18 : 2, width: 16, height: 16, borderRadius: 999, background: on ? (C.accOn || C.bg) : C.muted, transition: "left 160ms" }} />
                        </button>
                        <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Ships free</span>
                          <span style={{ fontSize: 12.5, color: C.muted }}>
                            {rate == null ? "No parcel rate on file" : on ? `We pay ${money(rate)} a parcel` : `Customer pays ${money(rate)}`}
                          </span>
                        </span>
                      </div>
                    );
                  })()}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13 }}>
                    <div><span style={{ color: C.muted }}>Per can</span><br /><b style={{ color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{money(perCanP)}</b></div>
                    <div><span style={{ color: C.muted }}>Contribution</span><br /><b style={{ color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{money(contribution)}</b></div>
                    <div><span style={{ color: C.muted }}>Margin</span><br /><b style={{ color: margin >= 60 ? "#3fb950" : margin >= 40 ? C.text : "#D7262B", fontFamily: "JetBrains Mono, monospace" }}>{pct(margin)}</b></div>
                    <div><span style={{ color: C.muted }}>COGS</span><br /><b style={{ color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{money(cogs)}</b></div>
                  </div>
                </div>
              );
            })}
          </div>
          {}
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginTop: 14, paddingTop: 14, borderTop: `1px solid ${C.border}` }}>
            <div><div style={lbl}>Blended $/can</div><div style={{ fontSize: 20, fontWeight: 800, color: C.accent, fontFamily: "JetBrains Mono, monospace" }}>{money(activeBlendedPerCan)}</div></div>
            <div><div style={lbl}>Avg cans / order</div><div style={{ fontSize: 20, fontWeight: 800, color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{activeCansPerOrder.toFixed(1)}</div></div>
            <div><div style={lbl}>Avg order value</div><div style={{ fontSize: 20, fontWeight: 800, color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{money(activeBlendedPerCan * activeCansPerOrder)}</div></div>
            {Math.abs(shareSum - 1) > 0.005 && (
              <div style={{ alignSelf: "center", fontSize: 13, color: "#D7262B" }}>Shares sum to {(shareSum * 100).toFixed(0)}% — they’re normalized to 100% in the forecast.</div>
            )}
          </div>
        </div>
      )}

      {}
      {!embedded && ueTab === "pricing" && <KegCard C={C} supabase={supabase} card={card} lbl={lbl} money={money} />}

      {}

      {}
      {!embedded && ueTab === "sensitivity" && sensitivity && <Sensitivity C={C} s={sensitivity} money={money} card={card} lbl={lbl} HORIZON={SENS_HORIZON} />}

      {}
      {!embedded && ueTab === "bom" && <BomTab C={C} bomAll={bomAll} money={money} card={card} lbl={lbl} prettyVendor={prettyVendor} skuName={skuName} runLabel={runLabel} combined={combined} runSize={runSize} priceFor={priceFor} kavaCoa={kavaCoa} onPickRun={combined ? pickRun : setRunSize} />}

      {}
      {!embedded && ueTab === "build" && (<>
      {}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {combined ? (
          embedded ? null : (
          <>
            <span style={{ ...lbl, marginRight: 2 }}>Cans per flavor</span>
            {runSkus.map((s) => (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 13.5, color: C.text }}>{s.name.replace(/^HYDRATION\s*[—-]\s*/, "")}</span>
                <input type="number" min="0" step="500" value={mix[s.id] ?? 0}
                  onChange={(e) => setMix((m) => ({ ...m, [s.id]: Number(e.target.value) || 0 }))}
                  style={{ width: 86, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 7px", color: C.text, fontFamily: "JetBrains Mono, monospace", fontSize: 14.5, outline: "none" }} />
              </div>
            ))}
            <span style={{ fontSize: 13.5, color: C.muted, marginLeft: 2 }}>= <b style={{ color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{(build?.totalCans || 0).toLocaleString()}</b> cans</span>
            {}
            <span style={{ width: 1, height: 18, background: C.border, margin: "0 4px" }} />
            <RunPills C={C} sizes={tierTotals} current={build?.totalCans || 0} onPick={pickRun} runLabel={runLabel} />
            <MoreInfo inline style={{ fontSize: 12, color: C.muted }}>edits update the real plan — Purchasing, GE &amp; Budget follow{lines.length > 1 && ` · ${lines.filter((l) => l !== runLine).join(" + ")} is costed at the same cans per flavour (its own run is set in Purchasing)`}</MoreInfo>
          </>
          )
        ) : (
          <>
            <span style={{ ...lbl, marginRight: 2 }}>Production run</span>
            {}
            {planTotal > 0 && (
              <button onClick={() => setRunSize(planTotal)} title="The run in Purchasing — production_mix"
                style={{ fontSize: 13.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
                  border: `1px solid ${runSize === planTotal ? C.accent : C.border}`, background: runSize === planTotal ? C.accent + "22" : "transparent", color: runSize === planTotal ? C.accent : C.muted }}>
                {runLabel(planTotal)} · planned
              </button>
            )}
            {sortedTiers.filter((t) => t.run_size > 0 && t.run_size !== planTotal).map((t) => (
              <button key={t.run_size} onClick={() => setRunSize(t.run_size)}
                style={{ fontSize: 13.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
                  border: `1px solid ${runSize === t.run_size ? C.accent : C.border}`, background: runSize === t.run_size ? C.accent + "22" : "transparent", color: runSize === t.run_size ? C.accent : C.muted }}>
                {runLabel(t.run_size)}
              </button>
            ))}
            <span style={{ fontSize: 13, color: C.muted, marginLeft: 4 }}>cans</span>
            {planTotal > 0 && runSize !== planTotal && (
              <span style={{ fontSize: 12, fontWeight: 700, color: C.yellow, marginLeft: 4 }}>
                not the planned run ({runLabel(planTotal)})
              </span>
            )}
          </>
        )}
        <button onClick={() => setEditTiers((v) => !v)}
          style={{ fontSize: 13, fontWeight: 600, padding: "5px 10px", borderRadius: 6, cursor: "pointer", marginLeft: combined ? "auto" : 0,
            border: `1px solid ${C.border}`, background: editTiers ? C.accent + "18" : "transparent", color: editTiers ? C.accent : C.muted }}>
          {editTiers ? "Done" : "⚙ Edit tiers"}
        </button>
      </div>

      {}
      {editTiers && (
        <div style={{ ...card, marginBottom: 16, overflowX: "auto" }}>
          <div style={{ ...lbl, marginBottom: 6 }}>{coName} tolling — per can, by the run's total cans — edit &amp; save live</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: C.muted, marginBottom: 8, flexWrap: "wrap" }}>
            Batch fee
            <input key={coV + cipPerBatch} type="number" step="1" defaultValue={cipPerBatch} onBlur={(e) => saveCip(e.target.value)}
              style={{ width: 72, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "3px 6px", color: C.text, fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, outline: "none" }} />
            $ per batch<MoreInfo inline style={{ marginLeft: 0 }}>— one batch per SKU in a run, never per can.</MoreInfo>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 480 }}>
            <thead>
              <tr style={{ color: C.muted, textAlign: "right" }}>
                <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }}>Run of</th>
                <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }}>Gallons</th>
                <th style={{ padding: "4px 8px", fontWeight: 600 }}>Tolling $/can</th>
                <th style={{ padding: "4px 8px", fontWeight: 600 }}>Ingredient disc %</th>
              </tr>
            </thead>
            <tbody>
              {sortedTiers.map((t, i) => {
                const cell = { width: 84, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "4px 7px", color: C.text, fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, outline: "none" };
                return (
                  <tr key={t.run_size}>
                    <td style={{ padding: "4px 8px", color: C.text, fontWeight: 700 }}>{t.run_size > 0 ? `${t.run_size.toLocaleString()}+ cans` : `under ${(sortedTiers[i + 1]?.run_size || 0).toLocaleString()} cans`}</td>
                    <td style={{ padding: "4px 8px", color: C.muted, fontWeight: 700 }}>{t.run_size > 0 ? `${Math.round(t.run_size / CANS_PER_GALLON).toLocaleString()}+ gal` : "—"}</td>
                    <td style={{ padding: "4px 8px", textAlign: "right" }}>
                      <input type="number" step="0.01" defaultValue={t.tolling} onBlur={(e) => saveTier(t.run_size, "tolling", e.target.value)} style={cell} />
                    </td>
                    <td style={{ padding: "4px 8px", textAlign: "right" }}>
                      <input type="number" step="1" defaultValue={Math.round(Number(t.ingredient_discount) * 100)}
                        onBlur={(e) => saveTier(t.run_size, "ingredient_discount", e.target.value === "" ? 0 : parseFloat(e.target.value) / 100)} style={cell} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 8 }}>Every flavour in a run is priced at the tier the run's TOTAL cans reach (Good Spring's breaks, canning + flash pasteurization all in). Each row is the lower bound of a break, and the breaks are the run sizes the schedule picks from (128 oz ÷ 12 oz = 10.67 cans/gal). Changes save on blur and re-draw the curve. Ingredient discount applies to non-kava ingredients.</MoreInfo>
        </div>
      )}

      {}
      {skus.length > 1 && (
        <div style={{ display: "flex", gap: 6, marginBottom: 18, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={() => setSkuId("__combined__")}
            style={{ fontSize: 13.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
              border: `1px solid ${combined ? C.accent : C.border}`, background: combined ? C.accent + "22" : "transparent", color: combined ? C.accent : C.muted }}>
            ◆ Combined build
          </button>
          <span style={{ color: C.border, fontSize: 13.5 }}>|</span>
          {skus.map((s) => (
            <button key={s.id} onClick={() => setSkuId(s.id)}
              style={{ fontSize: 13.5, fontWeight: 600, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
                border: `1px solid ${skuId === s.id ? C.accent : C.border}`, background: skuId === s.id ? C.accent + "22" : "transparent", color: skuId === s.id ? C.accent : C.muted }}>
              {s.name}
            </button>
          ))}
        </div>
      )}

      {}
      {combined && build && (<>
        <CombinedBuild C={C} build={build} separate={separate} skuName={skuName} money={money} lbl={lbl} card={card} runSizeRows={runSizeRows} onPickRun={pickRun} runLabel={runLabel} embedded={embedded} runLine={runLine} />
        {!embedded && lines.length > 1 && (
          <div style={{ marginTop: 14 }}>
            <SalesMixCard C={C} card={card} lbl={lbl} money={money} lines={lines} salesMix={salesMix} setSalesMix={setSalesMix} lineBuilds={lineBuilds} blended={blendedNow} runLine={runLine} />
          </div>
        )}
      </>)}

      {!combined && (
      <>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1.4fr)", gap: 14, alignItems: "start" }}>
        {}
        <div style={card}>
          <div style={lbl}>Cost per can</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: C.text, margin: "6px 0 2px", fontFamily: "JetBrains Mono, monospace" }}>{money(stack.total, 4)}</div>
          <div style={{ fontSize: 13, color: C.muted, marginBottom: 14 }}>manufactured COGS / can at {runLabel(runSize)} cans · ex freight &amp; 3PL</div>

          {stack.rows.map((r) => {
            const w = stack.total ? Math.max(2, (r.value / stack.total) * 100) : 0;
            return (
              <div key={r.label} style={{ marginBottom: 9 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 3 }}>
                  <span style={{ color: r.tone || C.text }}>{r.label}</span>
                  <span style={{ color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{money(r.value, 4)}</span>
                </div>
                <div style={{ height: 5, background: C.border, borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${w}%`, height: "100%", background: r.tone || C.muted, opacity: r.tone ? 1 : 0.55 }} />
                </div>
              </div>
            );
          })}

          <div style={{ marginTop: 12, padding: "8px 10px", background: C.accent + "14", borderRadius: 6, fontSize: 13.5, color: C.text }}>
            Kava is <b>{pct(stack.kavaShare)}</b> of manufactured cost — the single biggest lever.
          </div>

          <button onClick={() => setShowBom((v) => !v)} style={{ marginTop: 12, background: "transparent", border: "none", color: C.accent, cursor: "pointer", fontSize: 13, fontWeight: 600, padding: 0 }}>
            {showBom ? "▾ Hide full BOM" : `▸ Full BOM (${skuBom.length} ingredients)`}
          </button>
          {showBom && (
            <div style={{ marginTop: 8, borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
              {skuBom.map((r) => (
                <div key={r.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "2px 0", color: C.muted }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginRight: 8 }}>{r.ingredient}{r.vendor_id ? "" : " ·static"}</span>
                  <span style={{ fontFamily: "JetBrains Mono, monospace", flexShrink: 0 }}>{money(ingCostPerCan(r, runSize), 4)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {}
        <div style={{ display: "grid", gap: 14 }}>
          {packsAdj.map((p) => {
            const primary = p.is_primary;
            return (
              <div key={p.pack} style={{ ...card, borderColor: primary ? C.accent + "77" : C.border, position: "relative" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <span style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{p.pack}</span>
                  <span style={{ fontSize: 13, color: C.muted }}>{p.cans} cans</span>
                  {primary && <span style={{ fontSize: 12, fontWeight: 700, color: C.accent, border: `1px solid ${C.accent}55`, borderRadius: 4, padding: "2px 6px", marginLeft: "auto" }}>Primary</span>}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  {[
                    { k: "Price", val: money(p.price_full), big: true },
                    { k: "Contribution", val: money(p.contribution_full) },
                    { k: "Margin", val: pct(p.margin_pct_full), margin: p.margin_pct_full },
                  ].map((col) => (
                    <div key={col.k} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
                      <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>{col.k}</div>
                      <div style={{ fontSize: 18, fontWeight: 800, fontFamily: "JetBrains Mono, monospace",
                        color: col.margin != null ? (col.margin >= 60 ? "#22C55E" : col.margin >= 40 ? "#E8A217" : "#D7262B") : C.text }}>
                        {col.val}
                      </div>
                    </div>
                  ))}
                </div>

                {}
                <div style={{ marginTop: 10, fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
                  COGS {money(p.pack_total_cogs)} = product {money(p.pack_mfg_cogs)} + inbound freight {money(p.pack_inbound_freight)} + pick&pack {money(p.pack_fulfillment)}
                  {Number(p.pack_outbound_ship) > 0 ? ` + outbound ship ${money(p.pack_outbound_ship)}` : " · customer pays outbound"}
                </div>
              </div>
            );
          })}
          {packsAdj.length === 0 && <div style={{ ...card, color: C.muted, fontSize: 13.5 }}>No pack formats for this SKU yet.</div>}
        </div>
      </div>

      {}
      <div style={{ ...card, marginTop: 14 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div style={lbl}>Materials cash outlay — whole MOQs</div>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted }}>up-front cost to buy enough ingredients + packaging for the run</MoreInfo>
        </div>
        {(vprices.length === 0 || !skuBom.some((r) => Number(r.unit_grams) > 0)) && (
          <div style={{ margin: "10px 0 0", padding: "8px 12px", borderRadius: 6, background: "#E8A21718", border: "1px solid #E8A21755", color: C.text, fontSize: 13.5, lineHeight: 1.45 }}>
            ⚠ <b>Ingredient prices not loaded</b> — the <code>vendor_prices</code> migration hasn’t been applied to this database, so ingredient outlay shows $0 (packaging only). Run the latest Slice 0 migration in Supabase and refresh.
          </div>
        )}
        <div style={{ overflowX: "auto", marginTop: 10 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 460 }}>
            <thead>
              <tr style={{ color: C.muted }}>
                <th style={{ textAlign: "left", padding: "5px 8px", fontWeight: 600 }}>Run (cans)</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Total outlay</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Consumed (COGS)</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Carried inventory</th>
              </tr>
            </thead>
            <tbody>
              {outlays.map((o) => {
                const sel = o.run === runSize;
                return (
                  <tr key={o.run} onClick={() => setRunSize(o.run)}
                    style={{ cursor: "pointer", background: sel ? C.accent + "14" : "transparent" }}>
                    <td style={{ padding: "6px 8px", fontWeight: 700, color: sel ? C.accent : C.text }}>{o.run.toLocaleString()}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", fontWeight: 700, color: sel ? C.accent : C.text }}>{money(o.total, 0)}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: C.text }}>{money(o.consumed, 0)}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: "#E8A217" }}>{money(o.inventory, 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
          <b>Total outlay</b> = whole-MOQ purchase. <b>Consumed</b> = material actually used by the run (this is the only part in COGS/can). <b>Carried inventory</b> = MOQ overbuy — a balance-sheet asset for the next run, <b>not</b> a per-unit cost. Click a row to set the run.
        </MoreInfo>
      </div>
      </>
      )}
      </>)}
    </div>
  );
}

function CombinedBuild({ C, build, separate, skuName, money, lbl, card, runSizeRows, onPickRun, runLabel, embedded = false, runLine = null }) {
  const saving = separate ? separate.cash - build.cash : 0;
  const tiles = [
    { k: "Total cash outlay", v: money(build.cash, 0), tone: C.text, sub: "whole-MOQ purchase now" },
    { k: "This run’s cost / can", v: money(build.blendedPerCan, 4), tone: C.accent, sub: `manufactured COGS · ${build.totalCans.toLocaleString()} cans${runLine ? ` · ${runLine} run` : ""}` },
    { k: "→ Finished goods (COGS)", v: money(build.consumed, 0), tone: "#22C55E", sub: "consumed by this run" },
    { k: "→ Raw-material inventory", v: money(build.carried, 0), tone: "#E8A217", sub: "MOQ leftover · carried asset" },
  ];
  const num = { fontFamily: "JetBrains Mono, monospace" };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      {}
      {!embedded && (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        {tiles.map((t) => (
          <div key={t.k} style={card}>
            <div style={lbl}>{t.k}</div>
            <div style={{ fontSize: 25, fontWeight: 800, color: t.tone, margin: "5px 0 2px", ...num }}>{t.v}</div>
            <div style={{ fontSize: 12.5, color: C.muted }}>{t.sub}</div>
          </div>
        ))}
      </div>
      )}

      {}
      <div style={card}>
        <div style={{ ...lbl, marginBottom: 10 }}>True cost per flavor — at this combined run</div>
        <div style={{ display: "grid", gap: 8 }}>
          {build.perSku.filter((s) => s.cans > 0).map((s) => (
            <div key={s.id} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 14.5, fontWeight: 600, color: C.text }}>{skuName(s.id)}</span>
              <span style={{ fontSize: 13.5, color: C.muted, flex: 1, textAlign: "right", ...num }}>{s.cans.toLocaleString()} cans</span>
              <span style={{ fontSize: 13.5, color: C.muted, ...num, minWidth: 96, textAlign: "right" }}>{money(s.consumed, 0)} COGS</span>
              <span style={{ fontSize: 15, fontWeight: 800, color: C.accent, ...num, minWidth: 84, textAlign: "right" }}>{money(s.perCan, 4)}<span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>/can</span></span>
            </div>
          ))}
        </div>
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, lineHeight: 1.5 }}>
          Per-can cost reflects the combined-run price tiers and the {money(build.coTier.tolling + build.coTier.cleaning, 2)}/can co-pack rate the {build.totalCans.toLocaleString()}-can volume reaches — shared ingredients are priced on the pooled order.
        </MoreInfo>
      </div>

      {}
      {separate && saving > 0 && (
        <div style={{ ...card, borderColor: "#22C55E55", background: "#22C55E10" }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span style={{ fontSize: 14.5, color: C.text }}>Running both flavors together saves</span>
            <span style={{ fontSize: 22, fontWeight: 800, color: "#22C55E", ...num }}>{money(saving, 0)}</span>
          </div>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>
            vs two separate single-flavor runs ({money(separate.cash, 0)}) — shared ingredients pool into single MOQs and the whole volume reaches a better co-pack tier.
          </MoreInfo>
        </div>
      )}

      {}
      {runSizeRows && runSizeRows.length > 0 && (
        <div style={{ ...card, overflowX: "auto" }}>
          <div style={{ ...lbl, marginBottom: 4 }}>Cash outlay by run size</div>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>Your current flavor split scaled to each production tier. Click a row to load it above.</MoreInfo>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 620 }}>
            <thead>
              <tr style={{ color: C.muted }}>
                <th style={{ textAlign: "left", padding: "5px 8px", fontWeight: 600 }}>Run size</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }} title="Gallons of liquid in the run, and per flavour — the co-pack tier is set by the run's total cans">Gallons</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Cash outlay</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Finished goods (COGS)</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>Carried inventory</th>
                <th style={{ textAlign: "right", padding: "5px 8px", fontWeight: 600 }}>$ / can</th>
              </tr>
            </thead>
            <tbody>
              {runSizeRows.map((r) => {
                const sel = r.cans === build.totalCans;
                return (
                  <tr key={r.run} onClick={() => onPickRun && onPickRun(r.run)}
                    style={{ cursor: "pointer", borderTop: `1px solid ${C.border}`, background: sel ? C.accent + "14" : "transparent" }}>
                    <td style={{ padding: "7px 8px", fontWeight: 700, color: sel ? C.accent : C.text }}>{runLabel ? runLabel(r.run) : r.run.toLocaleString()}<span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}> cans</span></td>
                    <td style={{ padding: "7px 8px", textAlign: "right", color: C.text, ...num }}>
                      {Math.round(r.gallons || 0).toLocaleString()}<span style={{ fontSize: 12, color: C.muted }}> gal</span>
                      {r.perSkuGal && r.perSkuGal.length > 1 && (
                        <div style={{ fontSize: 12, color: C.muted, fontWeight: 400 }}>{r.perSkuGal.map((g) => Math.round(g).toLocaleString()).join(" + ")} per flavour</div>
                      )}
                    </td>
                    <td style={{ padding: "7px 8px", textAlign: "right", fontWeight: 700, color: sel ? C.accent : C.text, ...num }}>{money(r.cash, 0)}</td>
                    <td style={{ padding: "7px 8px", textAlign: "right", color: C.text, ...num }}>{money(r.consumed, 0)}</td>
                    <td style={{ padding: "7px 8px", textAlign: "right", color: "#E8A217", ...num }}>{money(r.carried, 0)}</td>
                    <td style={{ padding: "7px 8px", textAlign: "right", fontWeight: 700, color: C.accent, ...num }}>{money(r.perCan, 4)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
            Bigger runs amortize co-pack setup and reach better price tiers — <b>$/can</b> falls as run size climbs. Tolling is set by the run's total cans at the co-packer's price breaks (Edit tiers). The ingredient-by-ingredient PO breakdown lives in <b>Operations › Purchasing</b>.
          </MoreInfo>
        </div>
      )}
    </div>
  );
}

function Sensitivity({ C, s, money, card, lbl, HORIZON }) {
  const MONO = "JetBrains Mono, monospace";
  const tone = (x) => (x >= 3 ? "#22C55E" : x >= 2 ? "#4ECDC4" : x >= 1.5 ? "#E8A217" : "#D7262B");
  const col = { text: C.text, muted: C.muted };

  return (
    <div style={{ ...card, marginBottom: 16, padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "14px 18px 4px" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: "#E2F74B" }}>Sensitivity</div>
        <div style={{ fontSize: 17, fontWeight: 750, color: C.text, marginTop: 2 }}>Resilient across the plausible box.</div>
        {s.lineupLabel && (
          <div style={{ fontSize: 12, color: "#E2F74B", marginTop: 4, fontWeight: 700 }}>
            Lineup {s.lineupLabel} · {money(s.perCanContribution, 2)}/can contribution ({money(s.price, 2)} realized − {money(s.baseCogs, 2)} COGS, after fee)
          </div>
        )}
        <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5, lineHeight: 1.5 }}>
          Base: D2C list <b style={{ color: C.text, fontFamily: MONO }}>{money(s.price, 2)}</b>/can less <b style={{ color: C.text, fontFamily: MONO }}>{(s.promo * 100).toFixed(1)}%</b> off the first order · fee <b style={{ color: C.text, fontFamily: MONO }}>{(s.fee * 100).toFixed(1)}%</b> · COGS <b style={{ color: C.text, fontFamily: MONO }}>{money(s.baseCogs, 2)}</b>/can · CAC <b style={{ color: C.text, fontFamily: MONO }}>{money(s.cac, 0)}</b>{s.cacFromForecast ? " (the Forecast's 2027 average ad CAC)" : null} · {s.aov} cans/order · {(s.repeat * 100).toFixed(0)}% repeat{s.sub?.share > 0 ? <> · {s.sub.share}% subscribe</> : null} · first order{s.heroCans ? ` (the ${s.heroCans}-pack ad offer)` : ""} <b style={{ color: C.text, fontFamily: MONO }}>{money(s.base, 2)}</b> · 12-month LTV <b style={{ color: C.text, fontFamily: MONO }}>{money(s.ltv ?? 0, 0)}</b> → <b style={{ color: tone(s.baseLtvCac), fontFamily: MONO }}>{s.baseLtvCac.toFixed(1)}×</b> LTV:CAC.
          <MoreInfo style={{ display: "block", marginTop: 4, color: C.muted }}>
            LTV:CAC is per <i>order</i>: a higher price/can lifts it only as far as the order mix carries — the 4·8·12·24 lineup earns more per can but ships fewer cans/order, so its edge is at the per-can line above, not the order total.
          </MoreInfo>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.15fr) minmax(0,1fr)", gap: 16, padding: "12px 18px 18px", alignItems: "start" }}>
        {}
        <div>
          <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>One-way · each flexed, others at base</div>
          <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: "84px 1fr 1fr 1fr", background: C.bg, borderBottom: `1px solid ${C.border}`, padding: "8px 12px", fontSize: 12, color: C.muted }}>
              <span>Variable</span><span>Low</span><span style={{ color: "#E2F74B" }}>Base</span><span>High</span>
            </div>
            {s.oneWay.map((row, ri) => (
              <div key={row.label} style={{ display: "grid", gridTemplateColumns: "84px 1fr 1fr 1fr", padding: "9px 12px", borderTop: ri ? `1px solid ${C.border}44` : "none", alignItems: "center" }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>{row.label}{row.unit ? <span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}> {row.unit}</span> : null}</span>
                {row.cells.map((c, ci) => (
                  <div key={ci} style={{ paddingLeft: 4, ...(c.base ? { marginLeft: -8, marginRight: 4, padding: "2px 8px", background: "#E8175D0F", borderRadius: 6 } : {}) }}>
                    <div style={{ fontFamily: MONO, fontSize: 14.5, fontWeight: 700, color: C.text }}>{c.v}</div>
                    <div style={{ fontSize: 12, color: C.muted, fontFamily: MONO, marginTop: 2 }}>{c.sub}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>Two-way · LTV:CAC — CAC × Repeat</div>
            <div style={{ display: "grid", gridTemplateColumns: "40px 1fr 1fr 1fr", gap: 5 }}>
              <span></span>
              {s.twoWay.repCols.map((r) => <span key={r} style={{ textAlign: "center", fontSize: 12, color: C.muted, fontFamily: MONO }}>{(r * 100).toFixed(0)}%</span>)}
              {s.twoWay.cacRows.map((c, ri) => (
                <Fragment key={"c" + c + ri}>
                  <span style={{ display: "flex", alignItems: "center", fontSize: 12.5, color: C.muted, fontFamily: MONO }}>${c}</span>
                  {s.twoWay.grid[ri].map((x, ci) => {
                    const isBase = c === s.cac && s.twoWay.repCols[ci] === s.repeat;
                    return (
                      <div key={ci} style={{ textAlign: "center", padding: "12px 4px", borderRadius: 7, background: tone(x) + "1E",
                        border: isBase ? `1.5px solid ${C.accent}` : `1px solid ${tone(x)}33`,
                        fontFamily: MONO, fontSize: 15, fontWeight: 800, color: tone(x) }}>{x.toFixed(1)}×</div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>Upside path · cumulative from realized base · CAC held ${s.cac}</div>
            <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
              {s.path.map((p, i) => {
                const hit = p.ltvcac >= 3;
                return (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", borderTop: i ? `1px solid ${C.border}44` : "none" }}>
                    <div>
                      <span style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{p.label}</span>
                      <span style={{ fontSize: 12, color: C.muted, marginLeft: 6 }}>{p.note}</span>
                    </div>
                    <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 800, color: i === 0 ? "#D7262B" : tone(p.ltvcac) }}>{p.ltvcac.toFixed(1)}×{hit ? " ✓" : ""}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <MoreInfo style={{ margin: "0 18px 14px", fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
        Assumptions: an ad-won customer, so Shopify's {(s.promo * 100).toFixed(1)}% first-order discount and {(s.fee * 100).toFixed(1)}% fee (the Forecast's Shopify box); repeat orders at MSRP less {((s.repeatDisc || 0) * 100).toFixed(0)}%{s.sub ? <> · {s.sub.share}% of first orders subscribe: {s.sub.cans.toFixed(1)} cans a month for {money(s.sub.paid, 2)} ({s.sub.disc}% off), {money(s.sub.value, 2)} contribution a delivery, {s.sub.churn}% cancel a month</> : null} · {money(s.perOrder, 2)}/order for pick &amp; pack ({money(s.fulfilPerOrder, 2)}) and free shipping on the packs that ship free ({money(s.shipPerOrder, 2)}, by order mix) · {HORIZON}-mo lifetime: {(1 + (s.later?.orders ?? 0)).toFixed(2)} orders (repeats on the {s.stillBuying.toFixed(1)} of {HORIZON} months a customer is still buying, after the Forecast's customers lost %/mo, plus subscription deliveries) · the box each order ships in is in the per-order cost. Price, COGS, CAC, AOV, repeat &amp; promo are live from Pricing + the Growth Engine — edit them and this re-computes.
      </MoreInfo>
    </div>
  );
}

function OrderCalculator({ C, bomAll, money, card, lbl, prettyVendor, priceFor, onPickRun }) {
  const MONO = "JetBrains Mono, monospace";
  const b = bomAll;
  const [target, setTarget] = useState(b.totalCans || 10000);
  const PRESETS = [10000, 25000, 50000, 100000];
  useEffect(() => { setTarget(b.totalCans || 0); }, [b.totalCans]);
  const commit = (n) => {
    const v = Math.max(0, Math.round(Number(n) || 0));
    setTarget(v);
    if (v > 0 && typeof onPickRun === "function") onPickRun(v);
  };
  const isOn = (p) => Math.abs((Number(target) || 0) - p) <= Math.max(2, p * 0.005);

  const qty = (v, unit) => {
    if (!v) return "—";
    const dec = v < 1 ? 3 : v < 100 ? 2 : 0;
    return `${v.toLocaleString(undefined, { maximumFractionDigits: dec, minimumFractionDigits: 0 })} ${unit || "u"}`;
  };
  const grams = (g) => (g >= 1000 ? `${(g / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} kg` : `${g.toLocaleString(undefined, { maximumFractionDigits: g < 10 ? 2 : 0 })} g`);

  const rows = useMemo(() => {
    const n = Math.max(0, Math.round(Number(target) || 0));
    return b.ingredients.filter((r) => r.grams > 0 && b.totalCans > 0).map((r) => {
      const gPerCan = r.grams / b.totalCans;
      const gTotal = gPerCan * n;
      const need = r.unit_grams > 0 ? gTotal / r.unit_grams : 0;
      const order = r.moq > 0 ? orderQtyFor(need, r.moq, r.step) : need;
      const price = r.priced ? priceFor(r.vendor_id, r.code, order || r.moq) : r.price;
      const cash = price != null ? order * price : (r.staticCash / b.totalCans) * n;
      const consumed = price != null ? need * price : cash;
      const leftover = order - need;
      return { ...r, gPerCan, gTotal, need, order, price, cash, consumed, leftover };
    }).sort((x, y) => y.cash - x.cash);
  }, [b, target, priceFor]);

  const totalCash = rows.reduce((a, r) => a + (r.cash || 0), 0);
  const totalConsumed = rows.reduce((a, r) => a + (r.consumed || 0), 0);

  const [openVendors, setOpenVendors] = useState(() => new Set());
  const toggleVendor = (k) => setOpenVendors((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const vendorGroups = useMemo(() => {
    const g = new Map();
    rows.forEach((r) => {
      const k = prettyVendor(r.vendor_id, r.vendor_name);
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(r);
    });
    return [...g.entries()].map(([vendor, rs]) => ({
      vendor, rows: rs,
      cash: rs.reduce((a, x) => a + (x.cash || 0), 0),
    })).sort((a, b) => b.cash - a.cash);
  }, [rows, prettyVendor]);
  const allVendorsOpen = vendorGroups.length > 0 && vendorGroups.every((g) => openVendors.has(g.vendor));
  const toggleAllVendors = () => setOpenVendors(allVendorsOpen ? new Set() : new Set(vendorGroups.map((g) => g.vendor)));
  const num = { fontFamily: MONO, textAlign: "right", whiteSpace: "nowrap" };
  const th = { padding: "8px 10px", fontSize: 12, color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };

  return (
    <div style={{ ...card, padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "13px 14px 10px", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ ...lbl }}>Order calculator</div>
          <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 4, maxWidth: 440, lineHeight: 1.5 }}>
            Buy quantity + cash outlay for every ingredient at a given run size. Orders round up to whole MOQs; tier price follows the order size. <b style={{ color: C.text }}>Picking a size updates the real plan</b> — BOM, tolling tier, COGS, Purchasing's run 1, the Growth Engine, and the Budget all follow.
          </MoreInfo>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {PRESETS.map((p) => (
            <button key={p} onClick={() => commit(p)}
              style={{ fontSize: 13.5, fontWeight: 700, padding: "6px 11px", borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap",
                border: `1px solid ${isOn(p) ? C.accent : C.border}`, background: isOn(p) ? C.accent + "22" : "transparent", color: isOn(p) ? C.accent : C.muted }}>
              {(p / 1000).toLocaleString()}k
            </button>
          ))}
          <div style={{ display: "flex", alignItems: "center", gap: 6, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 8px", background: C.bg }}>
            <input type="number" min={0} step={1000} value={target}
              onChange={(e) => setTarget(e.target.value === "" ? 0 : Number(e.target.value))}
              onBlur={() => commit(target)}
              onKeyDown={(e) => { if (e.key === "Enter") commit(target); }}
              title="Custom run size — commits on Enter or when you click away, repricing the whole page"
              style={{ width: 92, background: "transparent", border: "none", outline: "none", color: C.text, fontFamily: MONO, fontSize: 14, fontWeight: 700, textAlign: "right" }} />
            <span style={{ fontSize: 13, color: C.muted }}>cans</span>
          </div>
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 720 }}>
          <thead><tr>
            <th style={{ ...th, textAlign: "left" }}>
              <button onClick={toggleAllVendors} title={allVendorsOpen ? "Collapse all vendors" : "Expand all vendors"}
                style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 12, padding: "0 8px 0 0", lineHeight: 1, verticalAlign: "middle" }}>{allVendorsOpen ? "▾▾" : "▸▸"}</button>
              Ingredient
            </th>
            <th style={{ ...th, textAlign: "left" }}>Vendor</th>
            <th style={{ ...th, textAlign: "right" }}>g / can</th>
            <th style={{ ...th, textAlign: "right" }}>Need</th>
            <th style={{ ...th, textAlign: "right" }}>Order · MOQ</th>
            <th style={{ ...th, textAlign: "right" }}>$/unit</th>
            <th style={{ ...th, textAlign: "right" }}>Cash outlay</th>
          </tr></thead>
          <tbody>
            {vendorGroups.map((g) => [
              <tr key={g.vendor} style={{ background: C.bg, cursor: "pointer" }} onClick={() => toggleVendor(g.vendor)} title={openVendors.has(g.vendor) ? "Collapse" : "Expand line items"}>
                <td colSpan={6} style={{ padding: "8px 10px", fontWeight: 700, color: C.text, borderTop: `1px solid ${C.border}` }}>
                  <span style={{ display: "inline-block", width: 14, color: C.muted }}>{openVendors.has(g.vendor) ? "▾" : "▸"}</span>{g.vendor}
                  <span style={{ fontSize: 12, color: C.muted, fontWeight: 500, marginLeft: 6 }}>{g.rows.length} item{g.rows.length !== 1 ? "s" : ""}</span>
                </td>
                <td style={{ ...num, padding: "8px 10px", fontWeight: 700, color: C.text, borderTop: `1px solid ${C.border}` }}>{money(g.cash, 0)}</td>
              </tr>,
              ...(openVendors.has(g.vendor) ? g.rows.map((r, i) => (
                <tr key={g.vendor + (r.vendor_id || "") + r.ingredient + i}>
                  <td style={{ padding: "7px 10px 7px 24px", color: C.text, borderTop: `1px solid ${C.border}33` }}>{r.ingredient}</td>
                  <td style={{ padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33`, whiteSpace: "nowrap" }}>{prettyVendor(r.vendor_id, r.vendor_name)}</td>
                  <td style={{ ...num, padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33` }}>{r.gPerCan >= 1 ? r.gPerCan.toFixed(2) : r.gPerCan.toFixed(4)}</td>
                  <td style={{ ...num, padding: "7px 10px", color: C.text, borderTop: `1px solid ${C.border}33` }}>
                    {qty(r.need, r.unit)}
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 1 }}>{grams(r.gTotal)}</div>
                  </td>
                  <td style={{ ...num, padding: "7px 10px", color: C.text, fontWeight: 700, borderTop: `1px solid ${C.border}33` }}>
                    {qty(r.order, r.unit)}
                    {r.moq > 0 && r.leftover > 1e-6 && <div style={{ fontSize: 12, color: C.muted, marginTop: 1, fontWeight: 400 }}>+{qty(r.leftover, r.unit)} left</div>}
                  </td>
                  <td style={{ ...num, padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33` }}>{r.price != null ? money(r.price, r.price < 1 ? 3 : 2) : "—"}</td>
                  <td style={{ ...num, padding: "7px 10px", color: C.text, fontWeight: 700, borderTop: `1px solid ${C.border}33` }}>{money(r.cash, 2)}</td>
                </tr>
              )) : []),
            ])}
            <tr style={{ borderTop: `2px solid ${C.border}` }}>
              <td colSpan={6} style={{ padding: "9px 10px", fontWeight: 800, color: C.text }}>
                Ingredient cash to buy {Math.round(Number(target) || 0).toLocaleString()} cans
                <span style={{ fontSize: 12, color: C.muted, fontWeight: 500, marginLeft: 8 }}>consumed value {money(totalConsumed, 0)} · leftover {money(totalCash - totalConsumed, 0)} stays raw-material inventory</span>
              </td>
              <td style={{ ...num, padding: "9px 10px", fontWeight: 800, color: C.accent, fontSize: 14 }}>{money(totalCash, 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <MoreInfo style={{ margin: "10px 14px", fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
        <b>Need</b> is the consumed quantity; <b>Order · MOQ</b> is what you actually buy (rounded up to whole minimum-order quantities). Per US GAAP the whole-MOQ purchase is capitalized as inventory — only the consumed portion becomes COGS at the point of sale; the leftover stays raw-material inventory at cost. Packaging &amp; co-pack scale separately (see the BOM below). Ingredients priced <b>TBD</b> show cash from the label cost.
      </MoreInfo>
    </div>
  );
}

function RunPills({ C, sizes, current, onPick, runLabel }) {
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      {sizes.map((n) => {
        const on = Math.abs((current || 0) - n) <= Math.max(2, n * 0.005);
        return (
          <button key={n} onClick={() => onPick(n)} title="Price the whole build at this run size"
            style={{ fontSize: 13.5, fontWeight: 700, padding: "6px 12px", borderRadius: 999, cursor: "pointer",
              border: `1px solid ${on ? C.accent : C.border}`, background: on ? C.accent + "22" : "transparent", color: on ? C.accent : C.muted }}>
            {runLabel(n)}
          </button>
        );
      })}
    </span>
  );
}

const dominantLactone = (chemotype) => ({ 1: "DMY", 2: "DHK", 3: "yangonin", 4: "kalani", 5: "DHM", 6: "methysticin" }[String(chemotype || "")[0]] || "lactone") + "-dominant";

function BomTab({ C, bomAll, money, card, lbl, prettyVendor, skuName, runLabel, combined, runSize, priceFor, kavaCoa, onPickRun }) {
  const MONO = "JetBrains Mono, monospace";
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const toggleGroup = (k) => setOpenGroups((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const BOM_GROUPS = ["ing", "pack", "co"];
  const allGroupsOpen = BOM_GROUPS.every((k) => openGroups.has(k));
  const toggleAllGroups = () => setOpenGroups(allGroupsOpen ? new Set() : new Set(BOM_GROUPS));
  if (!bomAll) return <div style={{ ...card, color: C.muted, fontSize: 13.5 }}>Enter a run mix (Cost Build tab) to explode the BOM.</div>;
  const b = bomAll;
  const ingredients = b.ingredients;
  const ingTotal = b.ingTotal;
  const total = b.total;

  const num = { fontFamily: MONO, textAlign: "right", whiteSpace: "nowrap" };
  const th = { padding: "8px 10px", fontSize: 12, color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const pctOf = (v) => (total ? (v / total) * 100 : 0);
  const usedIn = (skus) => (skus ? [...skus].map((id) => skuName(id).replace(/^HYDRATION\s*[—-]\s*/, "")).join(" · ") : "all");
  const chip = { fontSize: 12, fontWeight: 700, color: "#E2F74B", background: "#C9A96E22", borderRadius: 4, padding: "1px 5px", marginLeft: 6 };
  const scChip = { fontSize: 12, fontWeight: 700, color: "#E8A217", background: "#E8A21722", borderRadius: 4, padding: "1px 5px", marginLeft: 6 };
  const dataRow = (r, i, tone) => (
    <tr key={(r.vendor_id || "") + r.ingredient + i} style={r.scenario ? { background: "#E8A2170E" } : undefined}>
      <td style={{ padding: "7px 10px", color: C.text, borderTop: `1px solid ${C.border}33` }}>{r.ingredient}{r.shared && <span style={chip}>shared</span>}{r.scenario && <span style={scChip}>scenario</span>}</td>
      <td style={{ padding: "7px 10px", color: r.scenario ? "#E8A217" : C.muted, borderTop: `1px solid ${C.border}33`, whiteSpace: "nowrap" }}>{prettyVendor(r.vendor_id, r.vendor_name)}</td>
      <td style={{ padding: "7px 10px", color: C.muted, fontSize: 12.5, borderTop: `1px solid ${C.border}33` }}>{usedIn(r.skus)}</td>
      <td style={{ ...num, padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33` }}>{r.moq ? `${r.moq.toLocaleString()} ${r.unit || ""}` : "—"}</td>
      <td style={{ ...num, padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33` }}>{r.price != null ? money(r.price, r.price < 1 ? 3 : 2) : "—"}</td>
      <td style={{ ...num, padding: "7px 10px", color: tone || C.text, fontWeight: 700, borderTop: `1px solid ${C.border}33` }}>{money(r.perCan, 4)}</td>
      <td style={{ ...num, padding: "7px 10px", color: C.muted, borderTop: `1px solid ${C.border}33` }}>{pctOf(r.perCan).toFixed(0)}%</td>
    </tr>
  );
  const groupRow = (key, label, t, tone, count) => (
    <tr style={{ background: C.bg, cursor: "pointer" }} onClick={() => toggleGroup(key)} title={openGroups.has(key) ? "Collapse" : "Expand"}>
      <td colSpan={5} style={{ padding: "8px 10px", fontSize: 12, color: tone || C.muted, fontWeight: 700 }}>
        <span style={{ display: "inline-block", width: 14, color: C.muted }}>{openGroups.has(key) ? "▾" : "▸"}</span>{label}
        <span style={{ color: C.muted, fontWeight: 500, textTransform: "none", letterSpacing: 0, marginLeft: 6 }}>{count} line{count !== 1 ? "s" : ""}</span>
      </td>
      <td style={{ ...num, padding: "8px 10px", color: tone || C.text, fontWeight: 700 }}>{money(t, 4)}</td>
      <td style={{ ...num, padding: "8px 10px", color: C.muted }}>{pctOf(t).toFixed(0)}%</td>
    </tr>
  );

  return (
    <div style={{ display: "grid", gap: 14 }}>
      {}
      {kavaCoa && (
        <div style={{ ...card, borderColor: "#E8A21744", background: "#E8A2170A", padding: "11px 14px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 15 }}>◐</span>
          <div style={{ fontSize: 14, color: C.text, lineHeight: 1.55, flex: 1, minWidth: 260 }}>
            <b>Kalani kava — COA on file (potency only).</b> Lot <b style={{ fontFamily: MONO }}>{kavaCoa.lot}</b>{kavaCoa.botanical_name ? <> · <i>{kavaCoa.botanical_name}</i></> : null} · chemotype <b style={{ fontFamily: MONO, color: "#E8A217" }}>{kavaCoa.chemotype}</b> (noble-consistent, {dominantLactone(kavaCoa.chemotype)}). Total kavalactones <b style={{ fontFamily: MONO }}>{kavaCoa.total_kavalactones}%</b> · flavokavain&nbsp;B <b style={{ fontFamily: MONO }}>{kavaCoa.flavokavain_b}%</b>. Heavy metals, micro, pesticides and identity still to come — see the Kalani vendor card.
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px,1fr))", gap: 12 }}>
        {[
          ["COGS / can", money(total, 4), C.accent, "manufactured, this run"],
          ["Ingredients", String(b.ingCount), C.text, "unique lines"],
          ["Vendors", String(b.vendorCount), C.text, "incl. packaging + co-pack"],
          ["Run", runLabel(b.totalCans) + " cans", C.text, combined ? "combined build" : runLabel(runSize)],
        ].map(([k, v, tone, sub]) => (
          <div key={k} style={card}>
            <div style={lbl}>{k}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: tone, margin: "5px 0 2px", fontFamily: MONO }}>{v}</div>
            <div style={{ fontSize: 12, color: C.muted }}>{sub}</div>
          </div>
        ))}
      </div>

      <OrderCalculator C={C} bomAll={b} money={money} card={card} lbl={lbl} prettyVendor={prettyVendor} priceFor={priceFor} onPickRun={onPickRun} />

      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "12px 14px 2px", ...lbl }}>Bill of materials — every line, priced at this run</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 720 }}>
            <thead><tr>
              <th style={{ ...th, textAlign: "left" }}>
                <button onClick={toggleAllGroups} title={allGroupsOpen ? "Collapse all categories" : "Expand all categories"}
                  style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 12, padding: "0 8px 0 0", lineHeight: 1, verticalAlign: "middle" }}>{allGroupsOpen ? "▾▾" : "▸▸"}</button>
                Item
              </th>
              <th style={{ ...th, textAlign: "left" }}>Vendor</th>
              <th style={{ ...th, textAlign: "left" }}>Used in</th>
              <th style={{ ...th, textAlign: "right" }}>MOQ</th>
              <th style={{ ...th, textAlign: "right" }}>Tier $/unit</th>
              <th style={{ ...th, textAlign: "right" }}>$/can</th>
              <th style={{ ...th, textAlign: "right" }}>% COGS</th>
            </tr></thead>
            <tbody>
              {groupRow("ing", "Ingredients", ingTotal, "#D7262B", ingredients.length)}
              {openGroups.has("ing") && ingredients.map((r, i) => dataRow(r, i))}
              {groupRow("pack", "Packaging", b.packTotal, "#7B8CDE", b.packRows.length)}
              {openGroups.has("pack") && b.packRows.map((r, i) => dataRow(r, i, "#7B8CDE"))}
              {groupRow("co", "Co-pack (tolling + batch fee)", b.coTotal, "#4ECDC4", b.coRows.length)}
              {openGroups.has("co") && b.coRows.map((r, i) => dataRow(r, i, "#4ECDC4"))}
              <tr style={{ borderTop: `2px solid ${C.border}` }}>
                <td colSpan={5} style={{ padding: "9px 10px", fontWeight: 800, color: C.text }}>Total manufactured COGS / can</td>
                <td style={{ ...num, padding: "9px 10px", fontWeight: 800, color: C.accent, fontSize: 14 }}>{money(total, 4)}</td>
                <td style={{ ...num, padding: "9px 10px", color: C.muted }}>100%</td>
              </tr>
            </tbody>
          </table>
        </div>
        <MoreInfo style={{ margin: "10px 14px", fontSize: 12.5, color: C.muted, lineHeight: 1.5 }}>
          Every ingredient is priced at the vendor tier its <b>whole-MOQ order</b> reaches for this run; <b>$/can</b> is the consumed cost. Shared ingredients pool across flavors. The Kavayn toggle is a <b>BOM-only what-if</b> — the live COGS that flows to Pricing → Growth Engine → Budget stays at <b style={{ fontFamily: MONO }}>{money(b.total, 4)}</b>/can until you actually switch vendors.
        </MoreInfo>
      </div>
    </div>
  );
}

function SalesMixCard({ C, card, lbl, money, lines, salesMix, setSalesMix, lineBuilds, blended, runLine }) {
  const num = { fontFamily: "JetBrains Mono, monospace" };
  const setShare = (line, pct) => {
    const v = Math.min(100, Math.max(0, Number(pct) || 0)) / 100;
    setSalesMix((cur) => {
      const others = lines.filter((l) => l !== line);
      const rest = others.reduce((a, l) => a + (Number(cur[l]) || 0), 0);
      const next = { [line]: v };
      others.forEach((l) => { next[l] = rest > 0 ? ((Number(cur[l]) || 0) / rest) * (1 - v) : (1 - v) / (others.length || 1); });
      return next;
    });
  };
  return (
    <div style={card}>
      <div style={{ ...lbl, marginBottom: 10 }}>Sales mix — company COGS / can</div>
      <div style={{ display: "grid", gap: 8 }}>
        {lines.map((l) => {
          const b = lineBuilds[l];
          return (
            <div key={l} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 14.5, fontWeight: 700, color: C.text, minWidth: 80 }}>{l}</span>
              <input type="number" min="0" max="100" step="5" value={Math.round((Number(salesMix[l]) || 0) * 100)} onChange={(e) => setShare(l, e.target.value)}
                style={{ width: 64, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 7px", color: C.text, ...num, fontSize: 14.5, outline: "none" }} />
              <span style={{ fontSize: 13, color: C.muted }}>% of sales</span>
              <span style={{ fontSize: 13.5, color: C.muted, flex: 1, textAlign: "right", ...num }}>{b ? `${b.totalCans.toLocaleString()} cans${l === runLine ? " · this run" : " · same cans per flavour"}` : "no formula costed"}</span>
              <span style={{ fontSize: 15, fontWeight: 800, color: C.accent, ...num, minWidth: 84, textAlign: "right" }}>{b ? money(b.blendedPerCan, 4) : "—"}<span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>/can</span></span>
            </div>
          );
        })}
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap", borderTop: `1px solid ${C.border}`, paddingTop: 8 }}>
          <span style={{ fontSize: 13.5, color: C.text }}>Blended at this mix — what the Budget, Growth Engine, Channels and the deck use</span>
          <span style={{ fontSize: 18, fontWeight: 800, color: C.accent, ...num }}>{blended != null ? money(blended, 4) : "—"}<span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>/can</span></span>
        </div>
      </div>
      <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 10, lineHeight: 1.5 }}>
        INSPIRE is HYDRATION minus kava and L-theanine plus kratom (35 mg mitragynine, priced as an estimate until a vendor is sourced), so it is costed flavour for flavour at the run's cans — same tiers, same packaging, same co-pack. The run itself ({runLine}) is what Purchasing buys; the sales mix only weights COGS.
      </MoreInfo>
    </div>
  );
}
