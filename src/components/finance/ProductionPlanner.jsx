import { useEffect, useMemo, useState, useRef } from "react";
import { parseNum } from "../../lib/num";
import { readPackaging } from "../../lib/packaging";
import { buildPriceIndex, packagingLines, computeRunCost, runSizes, blendedCogsPerCan, copackerPackaging, readCopacker, copackKey, COPACKER_SETTING } from "../../lib/runCost";
import { loadBom, productionSkus, linesOf, readSalesMix, flavorRatioFor, skuLine, flavorLabel, byFlavor, LINE_COLOR, SALES_MIX_KEY } from "../../lib/bom";
import { buildPoLines, poChecks, poTiming, runChecks, isOpenPo, inventoryCodeFor, stockLines, CARD_ID } from "../../lib/poBuild";
import { buildSchedule } from "../../lib/productionSchedule";
import { pingModelSync, openGeChartWindow } from "../../lib/modelSync";
import { authFetch } from "../../lib/authFetch";
import { LEAD_FALLBACK, VENDOR_NAME } from "../../lib/vendorLeads";
import { poTimeline } from "../../lib/poTimeline";
import { PO_ORDERED_STATUSES } from "../../lib/supplyOrders";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow } from "../ui";
import { CONFIRMED_KEY, isConfirmedTxt, shortCopacker } from "../../lib/productionDate";
import { setProductionConfirmed } from "../../lib/productionDateData";


const LEAD = LEAD_FALLBACK;
const VNAME = VENDOR_NAME;
const BASE_VORDER = ["packaging"];

const fmt$ = (n) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString();
const fmtU = (n) => (Math.round(n * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 });
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const iso = (d) => d.toISOString().slice(0, 10);
const fmtDate = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
const nextBreak = (tiers, qty) => { for (const t of tiers) if (t.min > qty) return t; return null; };

export default function ProductionPlanner({ C, supabase }) {
  const [view, setView] = useState("plan");
  const [skus, setSkus] = useState([]);
  const [bom, setBom] = useState([]);
  const [prices, setPrices] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [inv, setInv] = useState({});
  const [mix, setMix] = useState({});
  const [pdate, setPdate] = useState(() => addDays(new Date(), 75).toISOString().slice(0, 10));
  const [pconfirmed, setPconfirmed] = useState(false);
  const [confirmErr, setConfirmErr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [pos, setPos] = useState([]);
  const [flags, setFlags] = useState([]);
  const [marks, setMarks] = useState([]);
  const [ships, setShips] = useState([]);
  const [genBusy, setGenBusy] = useState(false);
  const [openPo, setOpenPo] = useState(null);
  const [leads, setLeads] = useState({});
  const [terms, setTerms] = useState({});
  const [freight, setFreight] = useState({});
  const [plannedRuns, setPlannedRuns] = useState([]);
  const [driveBusy, setDriveBusy] = useState(null);
  const [driveErr, setDriveErr] = useState(null);
  const [docBusy, setDocBusy] = useState(null);
  const [docErr, setDocErr] = useState(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftResults, setDraftResults] = useState(null);
  const [draftOnGen, setDraftOnGen] = useState(true);
  const [genStep, setGenStep] = useState(null);
  const [draftedPos, setDraftedPos] = useState(() => new Set());
  const [checkedVendors, setCheckedVendors] = useState(null);
  const [suppliersDoc, setSuppliersDoc] = useState([]);
  const [poErrors, setPoErrors] = useState([]);
  const [openVendorRows, setOpenVendorRows] = useState(() => new Set());
  const toggleVendorRows = (v) => setOpenVendorRows((p) => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; });
  const allVendorRowsOpen = (vendors) => vendors.length > 0 && vendors.every((v) => openVendorRows.has(v));
  const toggleAllVendorRows = (vendors) => setOpenVendorRows(allVendorRowsOpen(vendors) ? new Set() : new Set(vendors));
  const [growthFc, setGrowthFc] = useState({});
  const [fs, setFs] = useState({});
  const copacker = readCopacker(fs[COPACKER_SETTING]?.txt);
  const coV = copackKey(copacker);
  const VORDER = useMemo(() => [...BASE_VORDER.filter(v => v !== coV), coV], [coV]);
  const copackerName = suppliersDoc.find(x => x.id === coV)?.name || VNAME[coV] || "The co-packer";
  const [runOverrides, setRunOverrides] = useState({});
  const [salesMix, setSalesMix] = useState({});
  const ovSaveT = useRef(null);
  const [pkgPrice, setPkgPrice] = useState(() => readPackaging([]));
  const [chPartners, setChPartners] = useState([]);
  const mixLoaded = useRef(false);
  const lastMixSaved = useRef(null);
  const lastSyncSig = useRef(null);

  const canonSig = (runs) => JSON.stringify(
    (runs || []).map(r => ({
      d: r.production_date,
      t: Math.round(Number(r.total_cash || 0) * 100) / 100,
      p: (r.payments || []).slice().sort((a, b) => String(a.vendor_id).localeCompare(String(b.vendor_id)))
        .map(x => [x.vendor_id, Math.round(Number(x.amount || 0) * 100) / 100, x.due]),
    })).sort((a, b) => String(a.d).localeCompare(String(b.d)))
  );
  const loadPlanned = async () => {
    const { data } = await supabase.from("planned_runs").select("*").eq("status", "active").order("created_at", { ascending: false });
    setPlannedRuns(data || []);
    lastSyncSig.current = canonSig(data || []);
  };

  const loadPOs = async () => {
    const [{ data: o }, { data: l }, { data: mk }, { data: sh }] = await Promise.all([
      supabase.from("purchase_orders").select("*").order("created_at", { ascending: false }),
      supabase.from("po_line_items").select("*").order("sort_order"),
      supabase.from("supply_order_marks").select("*"),
      supabase.from("shipments").select("id,vendor_id,po_id,carrier,tracking_number,tracking_url,status,ship_date,eta,eta_source,carrier_status,last_scan,delivered_on,received_at,received_via,created_at"),
    ]);
    setMarks(mk || []);
    setShips(sh || []);
    const byPo = {}; (l || []).forEach(x => { (byPo[x.po_id] = byPo[x.po_id] || []).push(x); });
    const rows = (o || []).map(p => ({ ...p, lines: byPo[p.id] || [] }));
    setPos(rows);
    return rows;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const [sb, p, t, iv, ld, fset, gf] = await Promise.all([
        loadBom(supabase),
        supabase.from("vendor_prices").select("vendor_id,product_code,label,unit,min_qty,price_per_unit,cans_per_unit,sort_order,note"),
        supabase.from("cogs_tiers").select("run_size,tolling,cleaning"),
        supabase.from("raw_inventory").select("code,vendor_id,ingredient,unit,on_hand"),
        supabase.from("vendor_lead_times").select("vendor_id,lead_days,payment_net_days,freight_est"),
        supabase.from("finance_settings").select("key,txt,num"),
        supabase.from("growth_forecast").select("model_month,d2c_cans,wholesale_cans,demand_cans,production_cash"),
      ]);
      if (!alive) return;
      supabase.from("vendor_flags").select("id,vendor_id,message,source,created_at").order("created_at")
        .then(({ data }) => { if (alive) setFlags(data || []); });
      if (sb.error) { setErr(sb.error.message); setLoading(false); return; }
      setSkus(productionSkus(sb.skus));
      setBom(sb.bom);
      setPrices(p.data || []);
      setTiers(t.data || []);
      const gm = {}; (gf.data || []).forEach(x => { gm[x.model_month] = x; }); setGrowthFc(gm);
      const fmap = {}; (fset.data || []).forEach(x => { fmap[x.key] = x; }); setFs(fmap);
      try { if (fmap.production_run_overrides?.txt) setRunOverrides(JSON.parse(fmap.production_run_overrides.txt) || {}); } catch {  }
      setSalesMix(readSalesMix(fmap[SALES_MIX_KEY]?.txt, linesOf(productionSkus(sb.skus))));
      const lm = {}, tm = {}, fm = {}; (ld?.data || []).forEach(r => { lm[r.vendor_id] = Number(r.lead_days); tm[r.vendor_id] = Number(r.payment_net_days) || 0; fm[r.vendor_id] = Number(r.freight_est) || 0; });
      setLeads(lm); setTerms(tm); setFreight(fm);
      const im = {}; (iv.data || []).forEach(r => { im[r.code] = Number(r.on_hand) || 0; });
      setInv(im);
      const [{ data: pr0 }] = await Promise.all([
        supabase.from("planned_runs").select("mix,created_at").eq("status", "active").order("created_at", { ascending: false }).limit(1),
      ]);
      let initMix = {};
      if (fmap.production_mix?.txt) { try { const p = JSON.parse(fmap.production_mix.txt); if (p && typeof p === "object") initMix = p; } catch {  } }
      else if (pr0?.[0]?.mix && typeof pr0[0].mix === "object") initMix = pr0[0].mix;
      lastMixSaved.current = JSON.stringify(initMix);
      setMix(initMix);
      if (fmap.production_target_date?.txt) setPdate(fmap.production_target_date.txt);
      setPconfirmed(isConfirmedTxt(fmap[CONFIRMED_KEY]?.txt));
      mixLoaded.current = true;
      await Promise.all([loadPOs(), loadPlanned()]);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    supabase.from("tenplus").select("tasks").eq("id", 3).single().then(({ data }) => {
      if (!alive || !data?.tasks) return;
      try { const raw = typeof data.tasks === "string" ? JSON.parse(data.tasks) : data.tasks; setPkgPrice(readPackaging(raw.suppliers)); setSuppliersDoc(Array.isArray(raw.suppliers) ? raw.suppliers : []); } catch {  }
    });
    return () => { alive = false; };
  }, [supabase]);
  const packaging = useMemo(() => packagingLines(pkgPrice, copackerPackaging(prices, copacker)), [pkgPrice, prices, copacker]);
  const priceIndex = useMemo(() => buildPriceIndex(prices), [prices]);

  const totalCans = useMemo(() => Object.values(mix).reduce((a, c) => a + (Number(c) || 0), 0), [mix]);

  const computeRun = (availInv, runMix = mix) => computeRunCost({ skus, bom, priceIndex, tiers, packaging, availInv, runMix, copackerId: copacker });
  const plan = useMemo(() => computeRun(inv), [skus, mix, bom, inv, priceIndex, tiers, totalCans, packaging, copacker]); // eslint-disable-line react-hooks/exhaustive-deps
  const canArt = useMemo(() => (plan?.groups?.packaging || []).find(i => i.cost_code === "CAN-12") || null, [plan]);

  const prodCogsPerCan = useMemo(() => {
    const b = blendedCogsPerCan({ skus, bom, priceIndex, tiers, packaging, runMix: mix, salesMix, copackerId: copacker });
    return b ? b.perCan : (plan?.runTotal > 0 ? plan.consumed / plan.runTotal : null);
  }, [plan, totalCans, skus, bom, priceIndex, tiers, packaging, mix, salesMix, copacker]);
  const lastWritten = useRef(null);
  useEffect(() => {
    if (prodCogsPerCan == null || !supabase) return;
    const v = +prodCogsPerCan.toFixed(5);
    if (lastWritten.current === v) return;
    lastWritten.current = v;
    supabase.from("finance_settings").upsert({ key: "prod_cogs_per_can", num: v, updated_at: new Date().toISOString() }, { onConflict: "key" })
      .then(({ error }) => { if (error) console.error("prod_cogs_per_can save", error); });
  }, [prodCogsPerCan, supabase]);

  const mm = (ymd) => { const [y, mo] = String(ymd).split("-").map(Number); return (y - 2026) * 12 + (mo || 1); };
  const modelMonthToISO = (m) => iso(new Date(2026 + Math.floor((m - 1) / 12), (m - 1) % 12, 1));
  const mLabelP = (m) => new Date(2026 + Math.floor((m - 1) / 12), (m - 1) % 12, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
  const growthDrivers = useMemo(() => { try { return JSON.parse(fs.growth_engine_drivers?.txt || "{}"); } catch { return {}; } }, [fs]);
  const breakAhead = growthDrivers.breakAheadMonths != null ? Math.max(0, Number(growthDrivers.breakAheadMonths) || 0) : 6;
  const GF_HORIZON = 24;
  const gfDemandFor = (m) => { const r = growthFc[m]; if (!r) return 0; return r.demand_cans != null ? Number(r.demand_cans) : (Number(r.d2c_cans) || 0) + (Number(r.wholesale_cans) || 0); };

  const leadFor = (v) => (leads[v] != null ? leads[v] : (LEAD[v] || 21));
  const setLead = (v, val) => {
    const days = Math.max(0, Math.round(parseNum(val) || 0));
    setLeads(prev => ({ ...prev, [v]: days }));
    supabase.from("vendor_lead_times").upsert({ vendor_id: v, vendor_name: VNAME[v], lead_days: days, updated_at: new Date().toISOString() }, { onConflict: "vendor_id" })
      .then(({ error }) => { if (error) console.error("lead save", error); else pingModelSync(); });
  };
  const netFor = (v) => (terms[v] != null ? terms[v] : 0);
  const setTerm = (v, val) => {
    const days = Math.max(0, Math.round(parseNum(val) || 0));
    setTerms(prev => ({ ...prev, [v]: days }));
    supabase.from("vendor_lead_times").upsert({ vendor_id: v, vendor_name: VNAME[v], payment_net_days: days, updated_at: new Date().toISOString() }, { onConflict: "vendor_id" })
      .then(({ error }) => { if (error) console.error("terms save", error); else pingModelSync(); });
  };
  const freightFor = (v) => (freight[v] != null ? freight[v] : 0);
  const setFreightVal = (v, val) => {
    const amt = Math.max(0, parseNum(val) || 0);
    setFreight(prev => ({ ...prev, [v]: amt }));
    supabase.from("vendor_lead_times").upsert({ vendor_id: v, vendor_name: VNAME[v], freight_est: amt, updated_at: new Date().toISOString() }, { onConflict: "vendor_id" })
      .then(({ error }) => { if (error) console.error("freight save", error); });
  };

  useEffect(() => {
    if (!mixLoaded.current) return;
    const json = JSON.stringify(mix);
    if (json === lastMixSaved.current) return;
    const t = setTimeout(() => {
      lastMixSaved.current = json;
      supabase.from("finance_settings").upsert({ key: "production_mix", txt: json, updated_at: new Date().toISOString() }, { onConflict: "key" })
        .then(({ error }) => { if (error) console.error("mix save", error); else pingModelSync(); });
    }, 500);
    return () => clearTimeout(t);
  }, [mix, supabase]);

  useEffect(() => {
    if (!mixLoaded.current || !pdate) return;
    const t = setTimeout(() => {
      supabase.from("finance_settings").upsert({ key: "production_target_date", txt: pdate, updated_at: new Date().toISOString() }, { onConflict: "key" })
        .then(({ error }) => { if (error) console.error("target date save", error); else pingModelSync(); });
    }, 500);
    return () => clearTimeout(t);
  }, [pdate, supabase]);

  const copackerShort = shortCopacker(copackerName);
  const toggleConfirmed = async () => {
    const next = !pconfirmed;
    setPconfirmed(next); setConfirmErr(null);
    const { error } = await setProductionConfirmed(supabase, next, pdate);
    if (error) { setPconfirmed(!next); setConfirmErr(error.message || String(error)); }
    else pingModelSync();
  };


  const poByVendor = useMemo(() => { const rank = (p) => PO_ORDERED_STATUSES.includes(p.status) ? 2 : p.status === "cancelled" ? 0 : 1;
    const m = {}; pos.forEach(p => { if (!m[p.vendor_id] || rank(p) > rank(m[p.vendor_id])) m[p.vendor_id] = p; }); return m; }, [pos]);
  const placedPo = (v) => { const p = poByVendor[v]; return p && PO_ORDERED_STATUSES.includes(p.status) ? p : null; };
  const openPoNoOrder = useMemo(() => VORDER.filter(v => { const p = poByVendor[v]; return v !== coV && p && ["sent", "confirmed"].includes(p.status) && !(plan?.groups[v] || []).some(i => i.orderU > 0); }), [plan, poByVendor, VORDER, coV]);
  const offRecipePos = useMemo(() => openPoNoOrder.filter(v => !(plan?.groups[v] || []).length).map(v => poByVendor[v]), [openPoNoOrder, plan, poByVendor]);
  const stockCoveredPos = useMemo(() => openPoNoOrder.filter(v => (plan?.groups[v] || []).length).map(v => poByVendor[v]), [openPoNoOrder, plan, poByVendor]);
  const activeVendors = useMemo(() => VORDER.filter(v => { const it = plan?.groups[v]; return it && it.some(i => i.orderU > 0 || v === coV); }), [plan, VORDER, coV]);
  const gateLeadDays = (activeVendors.length ? Math.max(...activeVendors.map(leadFor)) : 21) + 7;
  const [coverageMonths, setCoverageMonths] = useState(3);
  const coverInit = useRef(false);
  useEffect(() => {
    if (coverInit.current) return;
    const c = Number(growthDrivers.coverageMonths);
    if (c > 0) { setCoverageMonths(c); coverInit.current = true; }
  }, [growthDrivers.coverageMonths]);
  const [prodLead, setProdLeadState] = useState(52);
  const prodLeadInit = useRef(false);
  useEffect(() => {
    if (prodLeadInit.current) return;
    const n = Number(growthDrivers.prodLeadDays);
    if (Number.isFinite(n) && growthDrivers.prodLeadDays != null && n > 0) { setProdLeadState(n); prodLeadInit.current = true; }
  }, [growthDrivers.prodLeadDays]);
  const [depPct, setDepPctState] = useState(50);
  const depPctInit = useRef(false);
  useEffect(() => {
    if (depPctInit.current) return;
    const n = Number(growthDrivers.depositPct);
    if (Number.isFinite(n) && growthDrivers.depositPct != null) { setDepPctState(Math.max(0, Math.min(100, n))); depPctInit.current = true; }
  }, [growthDrivers.depositPct]);
  const saveDrivers = (patch) => {
    const next = { ...growthDrivers, coverageMonths, prodLeadDays: prodLead, depositPct: depPct, ...patch };
    supabase.from("finance_settings").upsert({ key: "growth_engine_drivers", txt: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" })
      .then(({ error }) => { if (error) console.error("drivers save", error); else pingModelSync(); });
  };
  const setProdLead = (v) => {
    const n = Math.max(7, Math.min(180, parseInt(v) || 52));
    setProdLeadState(n);
    prodLeadInit.current = true;
    saveDrivers({ prodLeadDays: n });
  };
  const setDepPct = (v) => {
    const n = Math.max(0, Math.min(100, parseInt(v) || 0));
    setDepPctState(n);
    depPctInit.current = true;
    saveDrivers({ depositPct: n });
  };
  const setCover = (v) => {
    const n = Math.max(1, Math.min(12, parseInt(v) || 3));
    setCoverageMonths(n);
    coverInit.current = true;
    saveDrivers({ coverageMonths: n });
  };
  const setRunOverride = (i, patch) => {
    setRunOverrides(prev => {
      const cur = { ...(prev[i] || {}) };
      Object.entries(patch).forEach(([k, v]) => { if (v) cur[k] = v; else delete cur[k]; });
      const next = { ...prev };
      if (Object.keys(cur).length) next[i] = cur; else delete next[i];
      clearTimeout(ovSaveT.current);
      ovSaveT.current = setTimeout(() => {
        supabase.from("finance_settings").upsert({ key: "production_run_overrides", txt: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" })
          .then(({ error }) => { if (error) console.error("run overrides save", error); else pingModelSync(); });
      }, 500);
      return next;
    });
  };
  const tierSizesAsc = useMemo(() => runSizes(tiers), [tiers]);
  const flavorRatio = useMemo(() => flavorRatioFor({ skus, runMix: mix, salesMix }), [skus, mix, salesMix]);
  const lines = useMemo(() => linesOf(skus), [skus]);

  const sched = useMemo(() => {
    const empty = { runs: [], prodCashByMonth: {}, canInvByMonth: {}, startM: mm(pdate || iso(new Date())) };
    if (!tierSizesAsc.length || !skus.length || totalCans <= 0) return empty;
    const leadDays = prodLead || gateLeadDays;
    const leadMonths = Math.max(1, Math.round(leadDays / 30.44));
    const cov = Math.max(1, Number(coverageMonths) || 3);
    const startM = mm(pdate || iso(new Date()));
    const endM = Math.max(GF_HORIZON, startM);
    const costInputs = { skus, bom, priceIndex, tiers, packaging, rawInv0: inv, flavorRatio, copackerId: copacker };
    const ovMonths = {};
    Object.entries(runOverrides).forEach(([i, o]) => {
      const e = {};
      const od = o?.orderDate || o?.buyDate;
      if (od) { e.orderM = mm(od); e.orderDate = od; }
      if (Number(o?.size) > 0) e.size = Number(o.size);
      if (o?.line) e.line = String(o.line);
      if (Object.keys(e).length) ovMonths[i] = e;
    });
    const vendorLeadDays = Object.fromEntries(VORDER.map(v => [v, leadFor(v)]));
    const res = buildSchedule({ startMonth: startM, endMonth: endM, demandFor: gfDemandFor, run1Mix: mix, cost: costInputs, leadMonths, coverageMonths: cov, depositPct: depPct, terms, overrides: ovMonths, vendorLeadDays, breakAheadMonths: breakAhead });
    const runs = res.runs.map((r, i) => ({
      ...r, month: r.arriveM,
      date: r.landsDate ? r.landsDate : ((i === 0 && pdate && mm(pdate) === r.arriveM) ? pdate : modelMonthToISO(r.arriveM)),
    }));
    return { runs, prodCashByMonth: res.prodCashByMonth, canInvByMonth: res.canInvByMonth, shortfallByMonth: res.shortfallByMonth || {}, shortfallTotal: res.shortfallTotal || 0, firstShortMonth: res.firstShortMonth ?? null, startM };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [growthFc, growthDrivers, coverageMonths, prodLead, depPct, terms, runOverrides, leads, pdate, inv, skus, mix, bom, priceIndex, tiers, totalCans, tierSizesAsc, gateLeadDays, packaging, flavorRatio, copacker, breakAhead]);
  const schedule = sched.runs;

  const lastGfSync = useRef(null);
  useEffect(() => {
    if (loading || !mixLoaded.current || !skus.length) return;
    const rows = [];
    for (let m = sched.startM; m <= GF_HORIZON; m++) {
      rows.push({ model_month: m, production_cash: Math.round(sched.prodCashByMonth[m] || 0), can_inventory: Math.round(sched.canInvByMonth[m] || 0) });
    }
    const sig = JSON.stringify(rows);
    if (sig === lastGfSync.current) return;
    const t = setTimeout(async () => {
      lastGfSync.current = sig;
      const { error } = await supabase.from("growth_forecast").upsert(rows, { onConflict: "model_month" });
      if (error) { console.error("growth_forecast prod-cash sync", error); lastGfSync.current = null; }
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sched, loading, skus.length]);
  const scheduleTotal = useMemo(() => schedule.reduce((a, r) => a + r.cash, 0), [schedule]);
  const scheduleCans = useMemo(() => schedule.reduce((a, r) => a + r.size, 0), [schedule]);

  const buildRunPayments = (run, runIdx) => {
    const ov = runOverrides[runIdx] || runOverrides[String(runIdx)] || {};
    const byVendor = {};
    (run.payments || []).forEach(p => { (byVendor[p.vendor_id] = byVendor[p.vendor_id] || []).push(p); });
    const dueFor = (p) => {
      const od = ov.orderDate || ov.buyDate;
      if (od && mm(od) === p.month) return od;
      if (run.trigger == null && p.month === run.arriveM && run.date) return run.date;
      return modelMonthToISO(p.month);
    };
    const out = [];
    for (const v of VORDER) {
      (byVendor[v] || []).forEach((p, i) => out.push({
        vendor_id: v, vendor_name: VNAME[v] || v,
        amount: Math.round((p.amount + (i === 0 ? freightFor(v) : 0)) * 100) / 100,
        freight: i === 0 ? freightFor(v) : 0,
        due: dueFor(p),
      }));
    }
    return out.filter(x => x.amount > 0);
  };
  useEffect(() => {
    if (loading || !mixLoaded.current) return;
    const target = schedule
      .map((run, i) => { const payments = buildRunPayments(run, i); return { production_date: run.date, mix: run.mix || mix, total_cash: Math.round(payments.reduce((a, x) => a + x.amount, 0) * 100) / 100, payments, status: "active" }; })
      .filter(r => r.payments.length);
    const sig = canonSig(target);
    if (sig === lastSyncSig.current) return;
    const t = setTimeout(async () => {
      lastSyncSig.current = sig;
      const { error: aerr } = await supabase.from("planned_runs").update({ status: "archived" }).eq("status", "active");
      if (aerr) { console.error("auto-forecast archive", aerr); setPoErrors(prev => [...prev, `The forecast runs didn't update — ${aerr.message}.`]); lastSyncSig.current = null; return; }
      let inserted = [];
      if (target.length) {
        const { data, error } = await supabase.from("planned_runs").insert(target).select();
        if (error) { console.error("auto-forecast sync", error); lastSyncSig.current = null; return; }
        inserted = data || [];
      }
      setPlannedRuns(inserted);
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, mix, loading, freight, terms, leads, runOverrides]);
  const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const openPoByVendor = useMemo(() => { const m = {}; pos.forEach(p => { if (isOpenPo(p) && !m[p.vendor_id]) m[p.vendor_id] = p; }); return m; }, [pos]);
  const poDrafts = useMemo(() => {
    const out = {};
    if (!plan) return out;
    const ov0 = runOverrides[0] || runOverrides["0"] || {};
    const pinDate = ov0.orderDate || ov0.buyDate || null;
    const run0 = schedule[0] || null;
    const runPayments = run0 ? buildRunPayments(run0, 0) : [];
    const copackerHadPo = pos.some(p => p.vendor_id === coV && p.status !== "cancelled");
    const skuCount = Object.values(mix).filter(c => Number(c) > 0).length;
    const sizeGap = run0 && Math.round(run0.size) !== Math.round(plan.runTotal)
      ? `Run 1 is ${Math.round(run0.size).toLocaleString()} cans in the schedule but the mix totals ${Math.round(plan.runTotal).toLocaleString()} — make them agree before ordering.` : null;
    out.__run = [...(sizeGap ? [sizeGap] : []), ...runChecks({ mix, skus, prices, copackerId: copacker, copackerName })];
    for (const v of activeVendors) {
      const items = (plan.groups[v] || []).filter(i => i.orderU > 0 || v === coV);
      const lines = buildPoLines({ vendor: v, items, skus, mix, prices, onboardSkus: v === coV && !copackerHadPo ? skuCount : 0, copackerId: copacker });
      const card = suppliersDoc.find(x => x.id === (CARD_ID[v] || v)) || null;
      const checks = poChecks({ vendor: v, lines, card, copackerId: copacker });
      const subtotal = Math.round(lines.reduce((a, l) => a + l.line_total, 0) * 100) / 100;
      const timing = poTiming({ vendor: v, runPayments, pinDate, today: localIso(new Date()), runDate: run0?.date || pdate || null, subtotal, copackerId: copacker });
      out[v] = { lines, checks, timing, subtotal, name: card?.name || VNAME[v] || v };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, activeVendors, skus, mix, prices, pos, suppliersDoc, schedule, runOverrides, pdate, freight, terms, tiers, copacker, copackerName]);
  const [dismissedChecks, setDismissedChecks] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem("tenplus_pp_dismissed_checks") || "[]")); } catch { return new Set(); } });
  const dismissCheck = (msg) => setDismissedChecks(prev => { const n = new Set(prev); n.add(msg); try { localStorage.setItem("tenplus_pp_dismissed_checks", JSON.stringify([...n])); } catch {  } return n; });
  const live = (list) => (list || []).filter(b => !dismissedChecks.has(b));
  const flagsFor = (v) => flags.filter(f => f.vendor_id === v);
  const markFor = (v) => marks.find(m => m.vendor_id === v || m.vendor_id === CARD_ID[v]) || null;
  const markVendor = async (v, kind) => {
    const row = { vendor_id: v, kind, note: kind === "ordered" ? "Ordered without a PO (marked on Purchasing)" : "No PO needed (marked on Purchasing)", marked_at: new Date().toISOString() };
    setMarks(prev => [...prev.filter(m => m.vendor_id !== v), row]);
    const { error } = await supabase.from("supply_order_marks").upsert(row, { onConflict: "vendor_id" });
    if (error) { setMarks(prev => prev.filter(m => m.vendor_id !== v)); noteErr(`Mark didn't save — ${error.message}`); }
  };
  const unmarkVendor = async (v) => {
    const keep = marks;
    setMarks(prev => prev.filter(m => m.vendor_id !== v));
    const { error } = await supabase.from("supply_order_marks").delete().eq("vendor_id", v);
    if (error) { setMarks(keep); noteErr(`Mark didn't delete — ${error.message}`); }
  };
  const deleteFlag = async (id) => {
    const keep = flags;
    setFlags(prev => prev.filter(f => f.id !== id));
    const { error } = await supabase.from("vendor_flags").delete().eq("id", id);
    if (error) { setFlags(keep); noteErr(`Flag didn't delete — ${error.message}`); }
  };
  const runBlockers = live(poDrafts.__run);
  const vendorBlockers = (v) => live(poDrafts[v]?.checks.blockers);
  const blocked = (v) => runBlockers.length > 0 || vendorBlockers(v).length > 0;
  const selectable = useMemo(() => activeVendors.filter(v => !blocked(v)), [activeVendors, poDrafts, dismissedChecks]); // eslint-disable-line react-hooks/exhaustive-deps
  const defaultChecked = useMemo(() => new Set(selectable.filter(v => !openPoByVendor[v] && !markFor(v))), [selectable, openPoByVendor, marks]); // eslint-disable-line react-hooks/exhaustive-deps
  const isChecked = (v) => !blocked(v) && (checkedVendors ? checkedVendors.has(v) : defaultChecked.has(v));
  const toggleVendor = (v) => { if (blocked(v)) return; setCheckedVendors(prev => { const next = new Set(prev || defaultChecked); next.has(v) ? next.delete(v) : next.add(v); return next; }); };
  const selectedForGen = () => activeVendors.filter(isChecked);
  const allTarget = selectable.filter(v => !openPoByVendor[v] && !markFor(v));
  const allChecked = allTarget.length > 0 && allTarget.every(isChecked);
  const toggleAllVendors = () => setCheckedVendors(allChecked ? new Set() : new Set(allTarget));
  const noteErr = (msg) => setPoErrors(prev => [...prev, msg]);

  const generatePOs = async () => {
    if (!plan || genBusy) return;
    const targets = selectedForGen().filter(v => !blocked(v));
    if (!targets.length) return;
    const dupes = targets.filter(v => openPoByVendor[v]);
    if (dupes.length && !window.confirm(
      dupes.map(v => `${poDrafts[v].name} already has ${openPoByVendor[v].po_number} (${openPoByVendor[v].status}).`).join("\n")
      + `\n\nCreate another PO for ${dupes.length === 1 ? "this vendor" : "these vendors"} anyway?`)) return;
    setGenBusy(true);
    setDraftResults(null);
    setPoErrors([]);
    setGenStep("Creating POs…");
    const created = [];
    try {
      for (const v of targets) {
        const d = poDrafts[v];
        if (!d || !d.lines.length) continue;
        const { data: po, error } = await supabase.from("purchase_orders")
          .insert({ vendor_id: v, vendor_name: d.name, status: "draft", subtotal: d.subtotal,
            order_date: d.timing.order_date, delivery_by: d.timing.delivery_by,
            payment_due: d.timing.payment_due, payments: d.timing.payments })
          .select().single();
        if (error || !po) { noteErr(`${d.name}: PO not created — ${error?.message || "no row returned"}.`); continue; }
        const lines = d.lines.map((l, idx) => ({
          po_id: po.id, vendor_id: v, code: l.code, description: l.description,
          qty: l.qty, unit: l.unit, unit_price: l.unit_price, line_total: l.line_total,
          note: l.note || null, inv_code: l.inv_code || null, sort_order: idx,
        }));
        const { error: lerr } = await supabase.from("po_line_items").insert(lines);
        if (lerr) {
          await supabase.from("purchase_orders").delete().eq("id", po.id);
          noteErr(`${d.name}: lines didn't save (${lerr.message}) — the PO was removed; nothing was created.`);
          continue;
        }
        created.push(po.id);
      }
      const fresh = await loadPOs();
      setCheckedVendors(null);

      setGenStep("Filing to Drive…");
      for (const p of (fresh || []).filter(p => created.includes(p.id))) {
        try { await saveToDrive(p); } catch {  }
      }
      if (draftOnGen && created.length) {
        setGenStep("Drafting emails…");
        await createDrafts(created);
      }
      await loadPOs();
      setView("po");
    } finally { setGenBusy(false); setGenStep(null); }
  };
  const setPoStatus = async (id, status) => {
    const prev = pos.find(p => p.id === id)?.status;
    setPos(ps => ps.map(p => p.id === id ? { ...p, status } : p));
    const { error } = await supabase.from("purchase_orders").update({ status }).eq("id", id);
    if (error) { setPos(ps => ps.map(p => p.id === id ? { ...p, status: prev } : p)); noteErr(`Status didn't save — ${error.message}.`); return false; }
    return true;
  };
  const applyReceipt = async (po, sign) => {
    const lines = stockLines(po, copacker);
    if (!lines.length) return true;
    if (ships.some(s => s.po_id === po.id && s.status === "received" && s.received_via !== "po")) return true;
    const delta = {}, meta = {};
    for (const l of lines) {
      const code = l.inv_code || inventoryCodeFor(l);
      delta[code] = (delta[code] || 0) + sign * (Number(l.qty) || 0);
      if (!meta[code]) meta[code] = { unit: l.unit, ingredient: code.includes("|") ? String(l.description || "").replace(/ \(\d+ layers\)$/, "") : String(l.description || "").replace(/ — .* artwork.*$/, "") };
    }
    const now = new Date().toISOString();
    for (const [code, d] of Object.entries(delta)) {
      const next = Math.max(0, Math.round(((Number(inv[code]) || 0) + d) * 1000) / 1000);
      const { data: hit, error } = await supabase.from("raw_inventory").update({ on_hand: next, updated_at: now }).eq("code", code).select("code");
      let err = error;
      if (!err && !(hit || []).length) {
        ({ error: err } = await supabase.from("raw_inventory").insert({ code, vendor_id: po.vendor_id, ingredient: meta[code].ingredient, unit: meta[code].unit, on_hand: next, updated_at: now }));
      }
      if (err) { noteErr(`${po.po_number}: stock for ${code} didn't save — ${err.message}. Status left unchanged.`); return false; }
      setInv(prev => ({ ...prev, [code]: next }));
    }
    const rows = lines.filter(l => Number(l.qty) > 0).map(l => ({
      code: l.inv_code || inventoryCodeFor(l), vendor_id: po.vendor_id, description: l.description,
      qty: sign * Number(l.qty), unit: l.unit, unit_cost: Number(l.unit_price) || 0,
      total_cost: sign * (Number(l.line_total) || (Number(l.qty) || 0) * (Number(l.unit_price) || 0)),
      kind: sign > 0 ? "receipt" : "reversal", source_type: "po", source_id: po.id, note: po.po_number,
    }));
    if (rows.length) {
      const { error } = await supabase.from("inventory_ledger").insert(rows);
      if (error) noteErr(`${po.po_number}: stock updated, but the inventory ledger didn't record it — ${error.message}.`);
    }
    return true;
  };
  const receivePo = async (po) => {
    if (po.status === "received") return;
    if (await applyReceipt(po, 1)) await setPoStatus(po.id, "received");
  };
  const changePoStatus = async (po, status) => {
    if (status === po.status) return;
    if (status === "received") return receivePo(po);
    if (po.status === "received" && !(await applyReceipt(po, -1))) return;
    await setPoStatus(po.id, status);
  };
  const deletePo = async (id) => {
    const po = pos.find(p => p.id === id);
    const { error } = await supabase.from("purchase_orders").delete().eq("id", id);
    if (error) { noteErr(`${po?.po_number || "PO"} wasn't deleted — ${error.message}.`); return; }
    setPos(prev => prev.filter(p => p.id !== id));
    if (po?.drive_file_id) {
      try {
        await authFetch("/.netlify/functions/drive", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete", file_id: po.drive_file_id }),
        });
      } catch {  }
    }
  };
  const saveToDrive = async (po) => {
    setDriveErr(null); setDriveBusy(po.id);
    try {
      const fallbackUrl = localStorage.getItem("tenplus_drive_vendors_parent_url") || "";
      const m = fallbackUrl.match(/\/folders\/([A-Za-z0-9_-]+)/);
      const fallback_parent = m ? m[1] : (/^[A-Za-z0-9_-]{10,}$/.test(fallbackUrl.trim()) ? fallbackUrl.trim() : undefined);
      const r = await authFetch("/.netlify/functions/drive", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_po_to_drive", po_id: po.id, fallback_parent }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — "));
      setPos(prev => prev.map(p => p.id === po.id ? { ...p, drive_link: j.link, drive_file_id: j.file_id } : p));
    } catch (e) {
      setDriveErr(e.message || String(e));
    } finally { setDriveBusy(null); }
  };

  const fetchPoDoc = async (po) => {
    const r = await authFetch("/.netlify/functions/po-doc", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ po_id: po.id }),
    });
    const j = await r.json();
    if (!r.ok) {
      const err = new Error([j.error, j.detail].filter(Boolean).join(" — "));
      err.po_number = j.po_number; err.vendor_name = j.vendor_name;
      throw err;
    }
    return j;
  };

  const downloadPdf = (doc) => {
    const bytes = Uint8Array.from(atob(doc.pdf_base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url; a.download = doc.filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const downloadPo = async (po) => {
    setDocErr(null); setDocBusy(po.id);
    try { downloadPdf(await fetchPoDoc(po)); }
    catch (e) { setDocErr(e.message || String(e)); }
    finally { setDocBusy(null); }
  };

  const emailPo = (po) => createDrafts([po.id]);

  const createDrafts = async (poIds) => {
    if (!poIds.length || draftBusy) return;
    setDraftBusy(true); setDocErr(null);
    try {
      const account = (typeof localStorage !== "undefined" && localStorage.getItem("tenplus_user")) || "hendra";
      const built = [];
      for (const id of poIds) {
        try {
          const doc = await fetchPoDoc({ id });
          const label = doc.filename.replace(/\.pdf$/, "");
          if (!doc.email?.to) {
            built.push({ po_id: id, label, error: doc.vendor
              ? `${doc.vendor.name} has no email on its Vendors card — add the contact's email or an order email under Operations › Vendors`
              : `no Vendors card matches "${doc.vendor_name || "this vendor"}" — add one under Operations › Vendors` });
            continue;
          }
          built.push({
            po_id: id,
            label,
            draft: {
              to: doc.email.to, subject: doc.email.subject, body: doc.email.body,
              attachments: [{ filename: doc.filename, mime: "application/pdf", content_base64: doc.pdf_base64 }],
              ...(doc.vendor?.id ? { vendor_forms: { supplier_id: doc.vendor.id } } : {}),
            },
          });
        } catch (e) {
          const label = e.po_number ? `${e.po_number} — ${e.vendor_name || "PO"}` : (pos.find(p => p.id === id)?.vendor_name || "PO");
          built.push({ po_id: id, label, error: e.message || String(e) });
        }
      }

      const sendable = built.filter(b => b.draft);
      const sent = [];
      for (const b of sendable) {
        try {
          const r = await authFetch("/.netlify/functions/gmail-draft", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ account, drafts: [b.draft] }),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error([j.error, j.detail].filter(Boolean).join(" — ") || `HTTP ${r.status}`);
          sent.push((j.results || [])[0] || { ok: false, error: "no result" });
        } catch (e) {
          const msg = e.message || String(e);
          if (/scope|insufficient|permission/i.test(msg)) throw e;
          sent.push({ ok: false, error: msg });
        }
      }

      let k = 0;
      const outcome = built.map(b => {
        if (b.error) return { po_id: b.po_id, label: b.label, error: b.error };
        const s = sent[k++] || {};
        return { po_id: b.po_id, label: b.label, to: b.draft.to, ...s, ...(s.ok === false && s.error ? { error: s.error } : {}) };
      });
      setDraftResults(outcome);
      setDraftedPos(prev => {
        const next = new Set(prev);
        outcome.forEach(r => { if (!r.error && r.ok !== false && r.po_id) next.add(r.po_id); });
        return next;
      });
    } catch (e) {
      const msg = e.message || String(e);
      setDocErr(/scope|insufficient|permission/i.test(msg)
        ? `${msg} — reconnect Google from the profile menu to grant draft access.`
        : msg);
    } finally { setDraftBusy(false); }
  };

  const urgency = useMemo(() => {
    if (!plan) return [];
    const target = new Date(pdate + "T00:00:00"), now = new Date(), day = 86400000;
    if (isNaN(target)) return [];
    return activeVendors.map(v => {
      const orderBy = addDays(target, -(leadFor(v) + 7));
      return {
        v, name: VNAME[v] || v,
        orderBy,
        daysLeft: Math.round((orderBy - now) / day),
        po: placedPo(v) || markFor(v) || null,
      };
    }).sort((a, b) => a.orderBy - b.orderBy);
  }, [plan, activeVendors, leads, pdate, poByVendor, marks]);   // eslint-disable-line react-hooks/exhaustive-deps

  const poTl = useMemo(() => {
    if (!plan) return null;
    const mats = activeVendors.filter(v => v !== coV);
    if (!mats.length) return null;
    return poTimeline({
      vendors: mats.map(v => ({ id: v, name: v === "packaging" ? "CanSupply (cans)" : (VNAME[v] || v), lead: leadFor(v) })),
      copacker: activeVendors.includes(coV) ? { id: coV, name: "Co-packer booking", lead: leadFor(coV) } : null,
      pos: [...pos, ...marks.map(m => ({ vendor_id: m.vendor_id, status: "sent", order_date: String(m.marked_at || "").slice(0, 10), created_at: m.marked_at, po_number: null }))],
      target: pdate, poVendor: CARD_ID, shipments: ships,
    });
  }, [plan, activeVendors, leads, pdate, pos, marks, ships, coV]);   // eslint-disable-line react-hooks/exhaustive-deps

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow };
  const th = { textAlign: "right", padding: "9px 12px", fontSize: 12.5, fontWeight: 700, color: C.text2, whiteSpace: "nowrap", background: C.inset };
  const td = { textAlign: "right", padding: "8px 12px", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap", fontFamily: "JetBrains Mono, monospace", fontSize: 13.5 };
  const inp = { background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, padding: "7px 10px", outline: "none", fontFamily: "inherit", fontSize: 14 };
  const chip = (kind) => ({ fontSize: 12, fontWeight: 700, padding: "2px 7px", borderRadius: 4, whiteSpace: "nowrap",
    color: kind === "ok" ? "#17b0a6" : kind === "risk" ? "#E5484D" : "#E2F74B",
    background: (kind === "ok" ? "#17b0a6" : kind === "risk" ? "#E5484D" : "#E2F74B") + "22" });
  const tabBtn = (on) => ({ padding: "7px 15px", background: on ? (C.accSolid || C.text) : "transparent", border: "none", borderRadius: 9, color: on ? (C.accOn || C.bg) : C.text2, fontWeight: on ? 800 : 700, cursor: "pointer", fontSize: 14, minHeight: 36 });

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading production model…</div>;
  if (err) return <div style={{ padding: 24, color: "#E5484D" }}>Couldn’t load: {err}</div>;

  const prod = new Date(pdate + "T00:00:00");
  const today = new Date();

  const outcomeBanner = (draftResults || docErr || poErrors.length > 0) && (
    <div style={{ ...card, padding: "11px 14px", marginBottom: 14 }}>
      {poErrors.map((e, i) => <div key={i} style={{ color: "#E5484D", fontSize: 13.5, marginBottom: 4 }}>✕ {e}</div>)}
      {docErr && <div style={{ color: "#E5484D", fontSize: 13.5, marginBottom: draftResults ? 8 : 0 }}>{docErr}</div>}
      {draftResults && (
        <>
          <div style={{ fontSize: 12, color: C.muted, marginBottom: 6 }}>Vendor emails</div>
          {draftResults.map((r, i) => (
            <div key={i} style={{ color: r.error ? "#E5484D" : "#17b0a6", fontSize: 13.5, marginBottom: 2 }}>
              {r.error ? "✗" : "✓"} {r.label}{r.error ? ` — ${r.error}` : ` — draft to ${r.to}`}
              {!r.error && (r.attached || []).length > 0 && (
                <div style={{ color: C.muted, fontSize: 12.5, marginLeft: 14 }}>
                  + attached {r.attached.map(a => a.title + (a.status === "ready_to_sign" ? " (not signed yet — sign before sending)" : "")).join("; ")}
                </div>
              )}
              {!r.error && (r.forms_skipped || []).length > 0 && (
                <div style={{ color: "#E8A217", fontSize: 12.5, marginLeft: 14 }}>
                  not attached: {r.forms_skipped.map(f => `${f.title} — ${f.reason}`).join("; ")}
                </div>
              )}
            </div>
          ))}
          {draftResults.some(r => !r.error) && (
            <a href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noreferrer"
               style={{ color: C.accent, fontSize: 13.5, textDecoration: "none" }}>Open Gmail drafts ↗</a>
          )}
        </>
      )}
      <button onClick={() => { setDraftResults(null); setDocErr(null); setPoErrors([]); }}
        style={{ ...inp, cursor: "pointer", color: C.muted, padding: "3px 8px", fontSize: 12, marginLeft: 10 }}>Dismiss</button>
    </div>
  );

  const drafts = pos.filter(p => p.status === "draft" && !markFor(p.vendor_id));
  const placedPos = pos.filter(p => ["sent", "confirmed", "received"].includes(p.status));
  const sumPos = (list) => list.reduce((t, p) => t + (Number(p.subtotal) || 0), 0);
  const prodDays = Math.ceil((prod - today) / 86400000);
  const slip = poTl?.slipDays ?? null;
  const flagVendors = [...new Set(flags.map(f => VNAME[f.vendor_id] || f.vendor_id))];

  return (
    <div style={{ padding: "24px 20px 60px", margin: "0 auto" }}>
      <TileRow>
        <Tile C={C} loud={drafts.length > 0} tone={drafts.length ? "rose" : "teal"} value={drafts.length || "✓"}
          label={drafts.length ? `PO draft${drafts.length > 1 ? "s" : ""} to send` : "Every PO is out"}
          sub={drafts.length ? drafts.map(p => p.vendor_name).join(" · ") : `${placedPos.length} sent`}
          onClick={() => setView("po")} />
        <Tile C={C} tone="gold" value={fmt$(sumPos(placedPos))} label={`Ordered from ${placedPos.length} vendor${placedPos.length === 1 ? "" : "s"}`}
          sub={drafts.length ? `+ ${fmt$(sumPos(drafts))} in drafts` : "Nothing in drafts"} />
        <Tile C={C} tone={slip > 0 ? "rose" : "teal"} value={prodDays} unit="days"
          label={"To production · " + prod.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          sub={slip == null ? "Target production date" : slip > 0 ? `Materials land ${slip}d after this date` : poTl?.late ? `${poTl.late} order${poTl.late > 1 ? "s" : ""} past order-by` : "Materials land in time"} />
        <Tile C={C} tone={flags.length ? "amber" : null} value={flags.length} label={`Vendor flag${flags.length === 1 ? "" : "s"}`}
          sub={flags.length ? flagVendors.slice(0, 3).join(" · ") + (flagVendors.length > 3 ? ` +${flagVendors.length - 3}` : "") : "Nothing pinned"} />
      </TileRow>
      <div role="tablist" style={{ display: "inline-flex", gap: 4, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 4, marginBottom: 20 }}>
        <button style={tabBtn(view === "plan")} onClick={() => setView("plan")}>Production Run Planner</button>
        <button style={tabBtn(view === "po")} onClick={() => setView("po")}>Purchase Orders{pos.length ? ` (${pos.length})` : ""}</button>
      </div>

      {outcomeBanner}

      {view === "po" && (
        <>
          <MoreInfo style={{ fontSize: 13.5, color: C.muted, margin: "0 0 14px", maxWidth: "78ch" }}>Every PO we issue is recorded here — one per vendor, generated from a production run. Generating also files the branded PDF in that vendor's Google Drive folder (📄) and puts a covering email in Gmail with the PO attached (✉), left as a <b style={{ color: C.text }}>draft</b> for you to send. Open a row for the per-PO actions. GAAP: a PO is a purchase commitment; on <b style={{ color: C.text }}>Received</b> it becomes on-hand inventory (asset) + payable.</MoreInfo>
          {pos.length === 0 ? (
            <div style={{ ...card, padding: 32, textAlign: "center", color: C.muted }}>No purchase orders yet. Build a run in the Planner and hit <b style={{ color: C.text }}>Generate POs</b>.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {pos.map(po => (
                <div key={po.id} style={{ ...card, overflow: "hidden" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", cursor: "pointer" }} onClick={() => setOpenPo(openPo === po.id ? null : po.id)}>
                    <span style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, color: C.muted }}>{po.po_number}</span>
                    <span style={{ fontWeight: 700, color: C.text }}>{po.vendor_name}</span>
                    <span style={{ fontSize: 13, color: C.muted }}>{(po.lines || []).length} line{(po.lines || []).length !== 1 ? "s" : ""}{po.order_date ? ` · ordered ${po.order_date}` : ""}{po.delivery_by ? ` · deliver by ${po.delivery_by}` : ""}{Array.isArray(po.payments) && po.payments.length ? ` · pay ${po.payments.map(x => `${fmt$(x.amount)} ${x.due}`).join(" + ")}` : ""}</span>
                    <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
                      {po.drive_link && <a href={po.drive_link} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title="Open PO in Google Drive" style={{ fontSize: 15, textDecoration: "none" }}>📄</a>}
                      {draftedPos.has(po.id) && <span title="Gmail draft created — send it from your Drafts folder" style={{ fontSize: 14 }}>✉</span>}
                      <span style={{ fontFamily: "JetBrains Mono, monospace", fontWeight: 700, color: C.text }}>{fmt$(po.subtotal)}</span>
                    </span>
                    <select value={po.status} onClick={e => e.stopPropagation()} onChange={e => changePoStatus(po, e.target.value)}
                      style={{ ...inp, padding: "4px 7px", fontSize: 13, cursor: "pointer", color: po.status === "received" ? "#17b0a6" : po.status === "confirmed" ? "#7B8CDE" : po.status === "cancelled" ? "#E5484D" : C.text }}>
                      <option value="draft">Draft</option><option value="sent">Sent</option><option value="confirmed">Confirmed</option><option value="received">Received</option><option value="cancelled">Cancelled</option>
                    </select>
                    <span style={{ color: C.muted, fontSize: 13 }}>{openPo === po.id ? "▾" : "▸"}</span>
                  </div>
                  {openPo === po.id && (
                    <div style={{ borderTop: `1px solid ${C.border}`, padding: "6px 14px 12px" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <tbody>
                          {(po.lines || []).map(l => (
                            <tr key={l.id}>
                              <td style={{ padding: "5px 0", color: C.text }}>{l.description} <span style={{ color: C.muted, fontSize: 12.5 }}>{l.code}</span>{l.note && <div style={{ fontSize: 12.5, color: "#E2F74B" }}>{l.note}</div>}</td>
                              <td style={{ ...td, borderBottom: "none", color: C.muted }}>{fmtU(l.qty)} {l.unit}</td>
                              <td style={{ ...td, borderBottom: "none", color: C.muted }}>${(() => { const n = Number(l.unit_price) || 0; for (let d = 2; d < 5; d++) if (Math.abs(Math.round(n * 10 ** d) / 10 ** d - n) < 1e-9) return n.toFixed(d); return n.toFixed(5); })()}</td>
                              <td style={{ ...td, borderBottom: "none", color: C.text }}>{fmt$(l.line_total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {driveErr && driveBusy !== po.id && <div style={{ color: "#E5484D", fontSize: 13, marginTop: 8, textAlign: "right" }}>{driveErr}</div>}
                      {docErr && docBusy !== po.id && <div style={{ color: "#E5484D", fontSize: 13, marginTop: 8, textAlign: "right" }}>{docErr}</div>}
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8, alignItems: "center" }}>
                        <button onClick={() => downloadPo(po)} disabled={docBusy === po.id} style={{ ...inp, cursor: docBusy === po.id ? "default" : "pointer", color: C.text, padding: "6px 12px", fontSize: 13.5, opacity: docBusy === po.id ? 0.6 : 1 }}>
                          {docBusy === po.id ? "Working…" : "⬇ Download PDF"}
                        </button>
                        <button onClick={() => emailPo(po)} disabled={draftBusy} style={{ ...inp, cursor: draftBusy ? "default" : "pointer", color: "#7B8CDE", padding: "6px 12px", fontSize: 13.5, opacity: draftBusy ? 0.6 : 1 }}>
                          {draftBusy ? "Drafting…" : "✉ Draft email"}
                        </button>
                        <button onClick={() => saveToDrive(po)} disabled={driveBusy === po.id} style={{ ...inp, cursor: driveBusy === po.id ? "default" : "pointer", color: C.accent, padding: "6px 12px", fontSize: 13.5, opacity: driveBusy === po.id ? 0.6 : 1 }}>
                          {driveBusy === po.id ? "Saving…" : po.drive_link ? "↻ Update Drive copy" : "↗ Save to vendor's Drive"}
                        </button>
                        {po.drive_link && <a href={po.drive_link} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, color: C.muted, textDecoration: "none", alignSelf: "center" }}>Open ↗</a>}
                        {po.status !== "received" && <button onClick={() => receivePo(po)} style={{ ...inp, cursor: "pointer", color: "#17b0a6", padding: "6px 12px", fontSize: 13.5 }}>Mark received → inventory</button>}
                        <button onClick={() => deletePo(po.id)} style={{ ...inp, cursor: "pointer", color: "#E5484D", padding: "6px 12px", fontSize: 13.5 }}>Delete</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {view === "plan" && (
        <>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-end", ...card, padding: 14, marginBottom: 16 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12, color: C.muted }}>Combined run — cans per flavor</label>
              {}
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
                {lines.map(line => {
                  const tone = LINE_COLOR[line] || C.accent;
                  return (
                    <div key={line} style={{ display: "flex", flexDirection: "column" }}>
                      <span style={{ alignSelf: "flex-start", fontSize: 12, fontWeight: 800, color: tone, background: tone + "1A", border: `1px solid ${tone}66`, borderBottom: "none", borderRadius: "7px 7px 0 0", padding: "3px 11px 2px" }}>{line}</span>
                      <div style={{ display: "flex", gap: 10, border: `1px solid ${tone}66`, borderRadius: "0 7px 7px 7px", padding: "8px 10px", background: tone + "0A" }}>
                        {skus.filter(s => skuLine(s) === line).sort(byFlavor).map(s => (
                          <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                            <span style={{ fontSize: 13, color: C.text }}>{flavorLabel(s)}</span>
                            <input type="text" inputMode="numeric" value={mix[s.id] ?? 0} onChange={e => setMix(m => ({ ...m, [s.id]: parseNum(e.target.value) ?? 0 }))} style={{ ...inp, width: 120, fontFamily: "JetBrains Mono, monospace", padding: "6px 9px", borderColor: tone + "66" }} />
                            <CanLayers C={C} art={canArt?.perSku?.[s.id]} batch={Number(mix[s.id]) || 0} />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 12, color: C.muted }}>Target production date</label>
              <input type="date" value={pdate} onChange={e => { if (e.target.value !== pdate) setPconfirmed(false); setPdate(e.target.value); }} style={{ ...inp, colorScheme: C.mode === "light" ? "light" : "dark" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, alignSelf: "flex-end", minHeight: 38 }}>
              <button type="button" role="switch" aria-checked={pconfirmed} aria-label="Confirmed by the co-packer"
                disabled={!pdate} onClick={toggleConfirmed}
                style={{ position: "relative", width: 38, height: 22, flex: "none", borderRadius: 999, border: `1px solid ${pconfirmed ? (C.accSolid || C.text) : C.border}`, background: pconfirmed ? (C.accSolid || C.text) : C.inset || C.card, cursor: pdate ? "pointer" : "not-allowed", opacity: pdate ? 1 : 0.5, padding: 0, transition: "background 160ms, border-color 160ms" }}>
                <span style={{ position: "absolute", top: 2, left: pconfirmed ? 18 : 2, width: 16, height: 16, borderRadius: 999, background: pconfirmed ? (C.accOn || C.bg) : C.muted, transition: "left 160ms" }} />
              </button>
              <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Confirmed by the co-packer</span>
                <span style={{ fontSize: 12.5, color: confirmErr ? C.rose || C.red : pconfirmed ? C.muted : (C.amber || C.yellow) }}>
                  {confirmErr ? `Didn't save — ${confirmErr}` : pconfirmed ? `${copackerShort} gave this date` : `Tentative — not confirmed by ${copackerShort}`}
                </span>
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5, marginLeft: "auto", alignItems: "flex-end", maxWidth: 260 }}>
              <label style={{ fontSize: 12, color: C.muted }}>Forecast impact</label>
              {totalCans > 0 ? (
                <span style={{ fontSize: 13, color: "#17b0a6", textAlign: "right", lineHeight: 1.4 }}>
                  ● Auto-forecasting {schedule.length} run{schedule.length !== 1 ? "s" : ""} · {fmt$(scheduleTotal)} into the Budget &amp; Revenue Forecast.
                </span>
              ) : (
                <MoreInfo style={{ fontSize: 13, color: C.muted, textAlign: "right", lineHeight: 1.4 }}>
                  Enter cans to model the run — costs, charts, and budget impact update automatically. Clear all fields to reset to zero.
                </MoreInfo>
              )}
            </div>
          </div>

          {plan && (
            <div style={{ ...card, padding: 16, marginTop: 12 }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>Production schedule — driven by the Growth Engine</div>
                <div style={{ display: "flex", gap: 14, alignItems: "flex-end" }}>
                  <button onClick={openGeChartWindow}
                    title="Open the Growth Engine chart in its own window — it updates live as you change run dates, terms, or the mix here (no more tab ping-pong)"
                    style={{ background: "none", border: "1px solid " + C.border, borderRadius: 6, color: C.muted, fontSize: 13, fontWeight: 700, padding: "7px 11px", cursor: "pointer", whiteSpace: "nowrap" }}>⧉ GE chart</button>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                    <span style={{ fontSize: 12, color: C.muted }} title="Months of forward demand each auto-sized run should cover.">Cover / run</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <input type="number" min="1" max="12" value={coverageMonths} onChange={e => setCover(e.target.value)}
                        style={{ width: 52, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, padding: "4px 7px", fontFamily: "JetBrains Mono, monospace", fontSize: 14, outline: "none" }} />
                      <span style={{ fontSize: 13.5, color: C.muted }}>mo</span>
                    </div>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                    <span style={{ fontSize: 12, color: C.muted }} title="Days from placing a run with the co-packer to finished goods landing — sets the auto Run-order dates. Moved here from the Growth Engine; shared with it.">Prod lead</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <input type="number" min="7" max="180" value={prodLead} onChange={e => setProdLead(e.target.value)}
                        style={{ width: 52, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, padding: "4px 7px", fontFamily: "JetBrains Mono, monospace", fontSize: 14, outline: "none" }} />
                      <span style={{ fontSize: 13.5, color: C.muted }}>d</span>
                    </div>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                    <span style={{ fontSize: 12, color: C.muted }} title={`${copackerName}: deposit % paid on the Order date; the balance (tolling, batch fees, its packaging) is paid on the landing date, the production day. 100% = all of it on the Order date (an invoice due on receipt, before the run). Materials vendors without terms are paid in full on the Order date; vendors with terms pay ~net days after their goods land.`}>Co-pack deposit</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <input type="number" min="0" max="100" value={depPct} onChange={e => setDepPct(e.target.value)}
                        style={{ width: 52, textAlign: "right", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, padding: "4px 7px", fontFamily: "JetBrains Mono, monospace", fontSize: 14, outline: "none" }} />
                      <span style={{ fontSize: 13.5, color: C.muted }}>%</span>
                    </div>
                  </label>
                </div>
              </div>
              {sched.shortfallTotal > 0 && (
                <div style={{ display: "flex", alignItems: "flex-start", gap: 9, background: "#f0506e14", border: "1px solid #f0506e55", borderRadius: 7, padding: "9px 12px", marginBottom: 10, fontSize: 13.5, lineHeight: 1.55 }}>
                  <span style={{ color: "#E5484D", fontWeight: 700 }}>⚠</span>
                  <span style={{ flex: 1, color: C.text }}>
                    This plan can't supply <b style={{ color: "#E5484D" }}>{Math.round(sched.shortfallTotal).toLocaleString()} cans</b> of forecast demand, starting {mLabelP(sched.firstShortMonth)}
                    {Object.keys(sched.shortfallByMonth).length > 1 ? ` (${Object.keys(sched.shortfallByMonth).length} months short)` : ""}.
                    {" "}Fix it by making run 1 bigger, pulling a run's dates in, or shortening Cover / run so runs come more often.
                    <span style={{ color: C.muted }}> The Growth Engine still books revenue on those cans, so its cash is optimistic until this clears.</span>
                  </span>
                </div>
              )}
              {schedule.length === 0 ? (
                <div style={{ fontSize: 13.5, color: C.muted, padding: "8px 2px", lineHeight: 1.6 }}>
                  No Growth-Engine demand loaded yet — open the <b style={{ color: C.text }}>Growth Engine</b> to build the forecast, then this schedule fills in automatically.
                </div>
              ) : (<>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 640 }}>
                  <thead><tr style={{ color: C.muted }}>
                    <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }}>Run</th>
                    <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }} title={`The one order date: raw-material POs go out and the run is booked with ${copackerName}. Cash on this date = materials vendors without terms in full + the co-pack deposit. Vendors with terms pay after their goods land; any co-pack balance is paid on the landing date.`}>Order</th>
                    <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }} title="When the finished run lands — the production day. Any co-pack balance (after the deposit) is paid here. A pinned Order date pushes this out when materials can't arrive in time: order + longest ingredient lead + 7 days.">Lands</th>
                    <th style={{ textAlign: "right", padding: "4px 8px", fontWeight: 600 }}>Size</th>
                    <th style={{ textAlign: "left", padding: "4px 8px", fontWeight: 600 }} title="Which line the run makes. Auto = every line at the sales mix (Unit Economics › Sales mix), each split as run 1 splits its flavours. Pin HYDRATION or INSPIRE for a single-line run — run 2 is INSPIRE on run 1's leftover.">Line</th>
                    <th style={{ textAlign: "right", padding: "4px 8px", fontWeight: 600 }} title="Manufactured cost per can (materials actually used + co-pack). The true unit COGS — matches the Unit cost/can tile below.">COGS/can</th>
                    <th style={{ textAlign: "right", padding: "4px 8px", fontWeight: 600 }} title="Cash paid per can this run (COGS + whole-MOQ overbuy). Higher than COGS on small runs; the overbuy is raw material carried to later runs, so they cost less.">Cash/can</th>
                    <th style={{ textAlign: "right", padding: "4px 8px", fontWeight: 600 }}>Cash outlay</th>
                  </tr></thead>
                  <tbody>
                    {schedule.map((r, i) => (
                      <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
                        <td style={{ padding: "5px 8px", color: C.muted, whiteSpace: "nowrap" }}>#{i + 1}{i === 0 ? <span style={{ fontSize: 12, color: "#7B8CDE", marginLeft: 5 }}>entered</span> : null}</td>
                        <td style={{ padding: "4px 8px", whiteSpace: "nowrap" }}>
                          <RunDatePicker C={C} value={runOverrides[i]?.orderDate || runOverrides[i]?.buyDate || modelMonthToISO(r.effOrderM != null ? r.effOrderM : r.orderM)} pinned={!!(runOverrides[i]?.orderDate || runOverrides[i]?.buyDate)}
                            tone="#E2F74B" title="Order date — pick one to pin it. Materials POs and the co-packer booking both go out this day; the run lands the production lead later (or once the slowest ingredient arrives). Pin it earlier than auto to close a gap, later to hold cash."
                            onPick={(v) => setRunOverride(i, { orderDate: v })} />
                        </td>
                        <td style={{ padding: "5px 8px", color: C.text }}>{r.date}</td>
                        <td style={{ padding: "4px 8px", textAlign: "right", whiteSpace: "nowrap" }}>
                          <RunSizePicker C={C} value={runOverrides[i]?.size || null} auto={r.size} pinned={!!runOverrides[i]?.size}
                            title={i === 0 ? "Run size in cans — type one to pin it. Auto is the mix entered above; a pin keeps that flavour split and scales it. Co-pack pricing uses the largest tier at or under the size." : "Run size in cans — type one to pin it. Auto sizes the run to cover the coverage window after it lands. Co-pack pricing uses the largest tier at or under the size."}
                            onPick={(v) => setRunOverride(i, { size: v })} />
                        </td>
                        <td style={{ padding: "4px 8px", whiteSpace: "nowrap" }}>
                          {i === 0
                            ? <span style={{ fontSize: 12.5, color: C.muted, fontFamily: "JetBrains Mono, monospace" }} title="Run 1 is the mix entered above">{(r.lines || []).join(" + ") || "—"}</span>
                            : <RunLinePicker C={C} value={runOverrides[i]?.line || null} auto={(r.lines || []).join(" + ") || "—"} lines={lines} pinned={!!runOverrides[i]?.line}
                                title="Line — pick one to pin it. Auto makes every line at the sales mix; a pinned line makes only that line's flavours (sized to the co-packer's run-size breaks), drawing on whatever raw material the earlier runs left."
                                onPick={(v) => setRunOverride(i, { line: v })} />}
                        </td>
                        <td style={{ padding: "5px 8px", textAlign: "right", color: C.muted, fontFamily: "JetBrains Mono, monospace" }}>${(r.perCan || 0).toFixed(2)}</td>
                        <td style={{ padding: "5px 8px", textAlign: "right", color: C.muted, fontFamily: "JetBrains Mono, monospace" }}>${(r.size ? r.cash / r.size : 0).toFixed(2)}</td>
                        <td style={{ padding: "5px 8px", textAlign: "right", color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{fmt$(r.cash)}{(r.breakBuys || []).length > 0 && (
                          <span title={"Bought ahead to a price break: the next " + breakAhead + " months of forecast reach it; the extra carries to later runs.\n" + r.breakBuys.map((b) => `${b.ingredient}: ${Math.round(b.wasU).toLocaleString()} to ${Math.round(b.orderU).toLocaleString()} at $${b.price} (was $${b.was})`).join("\n")}
                            style={{ display: "block", fontSize: 12, color: "#E2F74B", fontFamily: "inherit" }}>{r.breakBuys.length} at a price break</span>)}</td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: `1px solid ${C.border}`, fontWeight: 700 }}>
                      <td colSpan={3} style={{ padding: "6px 8px", color: C.text }}>{schedule.length} run{schedule.length > 1 ? "s" : ""} · through Dec 2027</td>
                      <td style={{ padding: "6px 8px", textAlign: "right", color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{Math.round(scheduleCans / 1000)}K</td>
                      <td colSpan={3}></td>
                      <td style={{ padding: "6px 8px", textAlign: "right", color: C.text, fontFamily: "JetBrains Mono, monospace" }}>{fmt$(scheduleTotal)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              </>)}
            </div>
          )}

          {!plan ? (
            <div style={{ ...card, padding: 32, textAlign: "center", color: C.muted }}>
              Enter a can count for at least one flavor above to build a run.
            </div>
          ) : (
          <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 10, marginBottom: 6 }}>
            {[
              ["Run size", Math.round(plan.runTotal).toLocaleString() + " cans", false, plan.activeSkus.length + " flavor" + (plan.activeSkus.length > 1 ? "s" : "") + (Math.round(plan.batchTotal) !== Math.round(plan.runTotal) ? ` · batched for ${Math.round(plan.batchTotal).toLocaleString()}` : "")],
              ["Cash outlay", fmt$(plan.cash), false, "materials + co-pack"],
              ["→ Finished goods", fmt$(plan.consumed), false, "capitalized; COGS at sale"],
              ["Unit cost / can", "$" + (plan.runTotal ? plan.consumed / plan.runTotal : 0).toFixed(2), true, "manufactured cost"],
              ["→ Raw-material inv.", fmt$(plan.leftoverVal), false, "leftover MOQ, carries fwd"],
            ].map(([k, v, hi, s]) => (
              <div key={k} style={{ ...card, padding: "10px 13px" }}>
                <div style={{ fontSize: 12, color: C.muted, marginBottom: 5 }}>{k}</div>
                <div style={{ fontFamily: "JetBrains Mono, monospace", fontSize: 19, fontWeight: 600, color: hi ? C.accent : C.text }}>{v}</div>
                {s && <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>{s}</div>}
              </div>
            ))}
          </div>
          {poTl && <FeasBanner tl={poTl} prod={prod} C={C} dismissed={dismissedChecks} onDismiss={dismissCheck} />}
          {}

          {}

          {(() => {
            const sel = selectedForGen();
            const selCash = sel.reduce((a, v) => a + (plan.groups[v] || []).reduce((s, i) => s + i.line, 0), 0);
            const done = activeVendors.filter(v => poByVendor[v]).length;
            const pressing = urgency.filter(u => !u.po && u.daysLeft <= 14);
            return (
              <div style={{ ...card, padding: "12px 16px", marginBottom: 14 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, color: C.muted, display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: C.text }}
                      title={allChecked ? "Uncheck every vendor" : "Check every vendor"}>
                      <input type="checkbox" checked={allChecked} onChange={toggleAllVendors}
                        ref={el => { if (el) el.indeterminate = sel.length > 0 && !allChecked; }}
                        style={{ accentColor: C.accent, cursor: "pointer", width: 14, height: 14 }} />
                      All
                    </label>
                    <span><b style={{ color: C.text }}>{sel.length}</b> of {activeVendors.length} vendors selected · {fmt$(selCash)} cash
                    {done > 0 && <span style={{ color: "#17b0a6" }}> · {done} already have POs</span>}</span>
                  </span>
                  <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <label style={{ fontSize: 13, color: C.muted, display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }} title="Also put a Gmail draft in your mailbox for each PO, with the PDF attached">
                      <input type="checkbox" checked={draftOnGen} onChange={() => setDraftOnGen(v => !v)} style={{ accentColor: C.accent, cursor: "pointer", width: 13, height: 13 }} />
                      draft emails
                    </label>
                    <button onClick={generatePOs} disabled={genBusy || draftBusy || !sel.length} style={{ background: C.accent, color: C.accentOn, border: "none", borderRadius: 7, padding: "10px 18px", fontWeight: 700, cursor: genBusy || draftBusy || !sel.length ? "default" : "pointer", opacity: genBusy || draftBusy || !sel.length ? 0.5 : 1, fontSize: 15 }}>{genBusy ? (genStep || "Generating…") : draftBusy ? "Drafting…" : `Generate ${sel.length} PO${sel.length !== 1 ? "s" : ""} →`}</button>
                  </span>
                </div>

                {runBlockers.length > 0 && (
                  <div style={{ marginTop: 10, borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
                    {runBlockers.map((b, bi) => <div key={bi} style={{ fontSize: 13.5, color: "#E5484D", display: "flex", gap: 8, alignItems: "baseline" }}><span>No POs until this is fixed: {b}</span><button onClick={() => dismissCheck(b)} title="Dismiss — order anyway" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, padding: 0 }}>✕</button></div>)}
                  </div>
                )}
                {pressing.length > 0 && (
                  <div style={{ marginTop: 10, borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
                    <div style={{ fontSize: 12, color: C.muted, marginBottom: 6 }}>
                      Send these first — order-by vs. production {fmtDate(new Date(pdate + "T00:00:00"))}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {pressing.map(u => {
                        const late = u.daysLeft < 0, tight = u.daysLeft <= 3;
                        const tone = late ? "#E5484D" : tight ? "#E2F74B" : C.muted;
                        return (
                          <span key={u.v} title={`Order by ${fmtDate(u.orderBy)}`}
                            style={{ fontSize: 13, color: tone, background: tone + "1c", border: `1px solid ${tone}44`, borderRadius: 5, padding: "3px 8px", whiteSpace: "nowrap" }}>
                            <b>{u.name}</b> · {late ? `${Math.abs(u.daysLeft)}d late` : u.daysLeft === 0 ? "today" : `${u.daysLeft}d`}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

              </div>
            );
          })()}
          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 940 }}>
                <thead><tr style={{ background: C.bg }}>
                  <th style={{ ...th, textAlign: "left" }}>
                    <button onClick={() => toggleAllVendorRows(activeVendors)} title={allVendorRowsOpen(activeVendors) ? "Collapse all vendors" : "Expand all vendors"}
                      style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: "0 8px 0 0", lineHeight: 1, verticalAlign: "middle" }}>{allVendorRowsOpen(activeVendors) ? "▾▾" : "▸▸"}</button>
                    Vendor / Item
                  </th>
                  <th style={th}>Needed</th><th style={th}>On hand</th><th style={th}>Net</th><th style={th}>Order</th>
                  <th style={{ ...th, textAlign: "left" }}>MOQ / price break</th><th style={th}>Unit $</th><th style={th}>Line $</th><th style={th}>Carries</th><th style={{ ...th, textAlign: "left" }}>Order-by</th>
                </tr></thead>
                <tbody>
                  {VORDER.map(v => {
                    const items = plan.groups[v]; if (!items || !items.length) return null;
                    const active = items.filter(i => i.orderU > 0 || v === coV);
                    if (!active.length) return null;
                    const sub = items.reduce((a, i) => a + i.line, 0);
                    const lead = leadFor(v);
                    const orderBy = addDays(prod, -(lead + 7));
                    const risk = orderBy < today;
                    const rowsOpen = openVendorRows.has(v);
                    return [
                      <tr key={v} style={{ background: C.bg }}>
                        <td colSpan={5} style={{ padding: "9px 12px", borderTop: `1px solid ${C.border}` }}>
                          <button onClick={() => toggleVendorRows(v)} title={rowsOpen ? "Collapse line items" : `Expand ${active.length} line item${active.length !== 1 ? "s" : ""}`}
                            style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, padding: "0 8px 0 0", lineHeight: 1, verticalAlign: "middle" }}>{rowsOpen ? "▾" : "▸"}</button>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                            <input type="checkbox" checked={isChecked(v)} onChange={() => toggleVendor(v)} disabled={blocked(v)}
                              title={blocked(v) ? "Fix what's listed below before this vendor can be ordered" : "Include this vendor when generating POs"}
                              style={{ accentColor: C.accent, cursor: blocked(v) ? "not-allowed" : "pointer", width: 14, height: 14 }} />
                            <span style={{ fontWeight: 700, color: C.text }}>{v === coV ? copackerName : (VNAME[v] || v)}</span>
                          </label>
                          {!rowsOpen && <span style={{ fontSize: 12, color: C.muted, marginLeft: 8 }}>{active.length} line{active.length !== 1 ? "s" : ""}</span>}
                          {poByVendor[v] && (() => { const p = poByVendor[v]; const st = p.status || "draft";
                            const tone = st === "received" ? "#17b0a6" : st === "sent" || st === "confirmed" ? "#7B8CDE" : st === "cancelled" ? "#E5484D" : "#E2F74B";
                            return <span title={`${p.po_number} · ${st}`} style={{ fontSize: 12, fontWeight: 700, color: tone, background: tone + "22", borderRadius: 4, padding: "2px 7px", marginLeft: 10 }}>✓ {p.po_number} · {st}</span>; })()}
                          {markFor(v) ? (
                            <span title={markFor(v).note || ""} style={{ fontSize: 12.5, fontWeight: 700, color: C.tealText, background: C.tealTint, borderRadius: 999, padding: "2px 4px 2px 10px", marginLeft: 10, display: "inline-flex", alignItems: "center", gap: 4 }}>
                              ✓ {markFor(v).kind === "not_needed" ? "No PO needed" : "Ordered without a PO"}
                              <button onClick={() => unmarkVendor(markFor(v).vendor_id)} aria-label="Remove mark" title="Remove — back to needing an order"
                                style={{ border: "none", background: "transparent", color: C.tealText, cursor: "pointer", fontSize: 13, fontWeight: 700, padding: "0 4px" }}>✕</button>
                            </span>
                          ) : (!poByVendor[v] || poByVendor[v].status === "draft") && v !== coV && (
                            <span style={{ marginLeft: 10, display: "inline-flex", gap: 8 }}>
                              <button onClick={() => markVendor(v, "ordered")} title="Bought another way (web checkout, card): clears the Dashboard and the risks"
                                style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color: C.tealText }}>Ordered without a PO</button>
                              <button onClick={() => markVendor(v, "not_needed")} title="Nothing to order from this vendor for this run"
                                style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color: C.text2 }}>No PO needed</button>
                            </span>
                          )}
                          {v === coV ? <span style={{ fontSize: 12.5, color: C.muted, marginLeft: 8 }}>co-pack</span>
                            : v === "packaging" ? <span style={{ fontSize: 12.5, color: C.muted, marginLeft: 8 }}>packaging</span>
                            : <span style={{ fontSize: 12.5, color: C.muted, marginLeft: 8, display: "inline-flex", alignItems: "center", gap: 3 }}>lead
                                <input type="number" min="0" value={lead} onChange={e => setLead(v, e.target.value)} title="Lead time in days — saved to your vendor records"
                                  style={{ width: 42, background: C.card, border: `1px solid ${C.border}`, borderRadius: 4, color: C.text, padding: "1px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, textAlign: "right", outline: "none" }} />d</span>}
                          <span style={{ fontSize: 12.5, color: C.muted, marginLeft: 12, display: "inline-flex", alignItems: "center", gap: 3 }} title="Payment net days — 0 = cash in advance (prepay)">terms
                            <input type="number" min="0" value={netFor(v)} onChange={e => setTerm(v, e.target.value)}
                              style={{ width: 42, background: C.card, border: `1px solid ${C.border}`, borderRadius: 4, color: C.text, padding: "1px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, textAlign: "right", outline: "none" }} />
                            {netFor(v) === 0 ? "· prepay" : "d net"}</span>
                          {v !== coV && (
                            <span style={{ fontSize: 12.5, color: C.muted, marginLeft: 12, display: "inline-flex", alignItems: "center", gap: 3 }} title={`Inbound freight to ${copackerName} — frozen vendors run high on refrigerated LTL`}>freight $
                              <input type="text" inputMode="decimal" value={freightFor(v)} onChange={e => setFreightVal(v, e.target.value)}
                                style={{ width: 56, background: C.card, border: `1px solid ${C.border}`, borderRadius: 4, color: C.text, padding: "1px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, textAlign: "right", outline: "none" }} /></span>
                          )}
                          <span style={{ fontSize: 12, color: "#E2F74B", marginLeft: 10 }} title="When this vendor's cash is due — from the run's schedule (one Order date; any co-pack balance on production day)">pay {(poDrafts[v]?.timing.payments || []).map(x => `${fmt$(x.amount)} ${fmtDate(new Date(x.due + "T00:00:00"))}`).join(" + ") || "—"}</span>
                          {poDrafts[v]?.checks.unconfirmed > 0 && <span title="Priced from an estimate in vendor_prices — the PO prints these lines 'price to be confirmed'" style={{ fontSize: 12, fontWeight: 700, color: "#E2F74B", background: "#C9A96E22", borderRadius: 4, padding: "2px 7px", marginLeft: 10 }}>{poDrafts[v].checks.unconfirmed} price{poDrafts[v].checks.unconfirmed > 1 ? "s" : ""} to confirm</span>}
                          {vendorBlockers(v).length > 0 && <div style={{ marginTop: 5, marginLeft: 22 }}>{vendorBlockers(v).map((b, bi) => <div key={bi} style={{ fontSize: 13, color: "#E5484D", display: "flex", gap: 8, alignItems: "baseline" }}><span>Can't order yet: {b}</span><button onClick={() => dismissCheck(b)} title="Dismiss — order this vendor anyway" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, padding: 0 }}>✕</button></div>)}</div>}
                          {flagsFor(v).length > 0 && <div style={{ marginTop: 5, marginLeft: 22 }}>{flagsFor(v).map(f => <div key={f.id} title={f.source || ""} style={{ fontSize: 13, color: "#E2F74B", display: "flex", gap: 8, alignItems: "baseline", whiteSpace: "normal", maxWidth: 760, lineHeight: 1.4 }}><span>⚑ {f.message}</span><button onClick={() => deleteFlag(f.id)} title="Delete this flag" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, padding: 0 }}>✕</button></div>)}</div>}
                        </td>
                        <td colSpan={2} style={{ ...td, borderBottom: "none" }}></td>
                        <td style={{ ...td, borderBottom: "none", fontWeight: 700 }}>{fmt$(sub)}</td>
                        <td style={{ ...td, borderBottom: "none" }}></td>
                        <td style={{ padding: "9px 12px", textAlign: "left" }}><span style={chip(risk && !markFor(v) && !placedPo(v) ? "risk" : "ok")}>{placedPo(v) ? "✓ ordered" : markFor(v) ? "✓ handled" : risk ? "⚠ order now" : "✓ " + fmtDate(orderBy)}</span></td>
                      </tr>,
                      ...(rowsOpen ? items : []).map(i => {
                        if (i.orderU <= 0 && v !== coV) return (
                          <tr key={i.cost_code}>
                            <td style={{ ...td, textAlign: "left", fontFamily: "inherit" }}><span style={{ color: C.text }}>{i.ingredient}</span> <span style={{ color: C.muted, fontSize: 12.5 }}>{i.cost_code}</span>{i.shared && <span title="Combined across both flavors" style={{ ...chip("gold"), marginLeft: 6 }}>shared</span>}</td>
                            <td style={td}>{fmtU(i.neededU)} {i.unit}</td><td style={td}>{fmtU(i.oh)}</td><td style={td}>0</td><td style={td}>—</td>
                            <td style={{ padding: "8px 12px", textAlign: "left", borderBottom: `1px solid ${C.border}` }}><span style={chip("ok")}>covered by stock</span></td>
                            <td style={td}>—</td><td style={td}>—</td><td style={{ ...td, color: C.muted, fontSize: 13 }}>{fmtU(i.oh - i.neededU)} left</td><td style={{ borderBottom: `1px solid ${C.border}` }}></td>
                          </tr>);
                        const nb = i.tiers && i.tiers.length > 1 ? nextBreak(i.tiers, i.orderU) : null;
                        const note = i.noMoq ? `$${i.price.toFixed(2)}/${i.unit}` : `MOQ ${fmtU(i.moq)} ${i.unit}${nb ? ` · +${fmtU(nb.min - i.orderU)} → $${nb.price}/${i.unit}` : ""}`;
                        return (
                          <tr key={i.cost_code}>
                            <td style={{ ...td, textAlign: "left", fontFamily: "inherit" }}><span style={{ color: C.text }}>{i.ingredient}</span> <span style={{ color: C.muted, fontSize: 12.5 }}>{i.cost_code}</span>{i.shared && <span title="Combined across both flavors" style={{ ...chip("gold"), marginLeft: 6 }}>shared</span>}</td>
                            <td style={td}>{fmtU(i.neededU)} {i.unit}</td>
                            <td style={td}>{i.oh ? fmtU(i.oh) : "—"}</td>
                            <td style={{ ...td, color: C.text }}>{fmtU(i.net)}</td>
                            <td style={{ ...td, color: C.text }}>{i.noMoq ? Math.round(i.orderU).toLocaleString() + (i.unit === "can" ? "" : " " + i.unit) : fmtU(i.orderU) + " " + i.unit}</td>
                            <td style={{ padding: "8px 12px", textAlign: "left", borderBottom: `1px solid ${C.border}`, fontSize: 12.5, color: "#E2F74B" }}>{note}</td>
                            <td style={td}>${i.price.toFixed(i.price < 1 ? 3 : 2)}</td>
                            <td style={{ ...td, color: C.text }}>{fmt$(i.line)}</td>
                            <td style={{ ...td, color: C.muted, fontSize: 13 }}>{i.carries > 0 ? fmtU(i.carries) + " " + i.unit : "—"}</td>
                            <td style={{ borderBottom: `1px solid ${C.border}` }}></td>
                          </tr>);
                      })
                    ];
                  })}
                  {stockCoveredPos.map(p => (
                    <tr key={"stock-" + p.id} style={{ background: C.bg }}>
                      <td colSpan={9} style={{ padding: "9px 12px", borderTop: `1px solid ${C.border}` }}>
                        <span style={{ fontWeight: 700, color: C.text }}>{VNAME[p.vendor_id] || p.vendor_id}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: "#7B8CDE", background: "#7B8CDE22", borderRadius: 4, padding: "2px 7px", marginLeft: 10 }}>{p.po_number} · {p.status}</span>
                        <span style={{ fontSize: 13, color: C.muted, marginLeft: 10 }}>In the recipe — this run is covered by stock on hand ({(plan?.groups[p.vendor_id] || []).map(i => `${i.ingredient} ${fmtU(i.oh)} ${i.unit}`).join(", ")}), nothing more to order</span>
                      </td>
                      <td style={{ padding: "9px 12px", textAlign: "left" }}><span style={chip("ok")}>covered by stock</span></td>
                    </tr>
                  ))}
                  {offRecipePos.map(p => (
                    <tr key={"off-" + p.id} style={{ background: C.bg }}>
                      <td colSpan={9} style={{ padding: "9px 12px", borderTop: `1px solid ${C.border}` }}>
                        <span style={{ fontWeight: 700, color: C.text }}>{VNAME[p.vendor_id] || p.vendor_id}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: "#7B8CDE", background: "#7B8CDE22", borderRadius: 4, padding: "2px 7px", marginLeft: 10 }}>{p.po_number} · {p.status}</span>
                        <span style={{ fontSize: 13, color: "#E2F74B", marginLeft: 10 }}>⚑ Not in this run's recipe any more — keep it, or set it to Cancelled on </span>
                        <button onClick={() => { setView("po"); setOpenPo(p.id); }} style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 13, padding: 0, textDecoration: "underline" }}>Purchase Orders ›</button>
                      </td>
                      <td style={{ padding: "9px 12px", textAlign: "left" }}><span style={chip("ok")}>✓ ordered</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </>
          )}
        </>
      )}

    </div>
  );
}

function RunSizePicker({ C, value, auto, pinned, title, onPick }) {
  const tone = "#17b0a6";
  const [buf, setBuf] = useState(value ? String(value) : "");
  useEffect(() => { setBuf(value ? String(value) : ""); }, [value]);
  const commit = () => { const n = Math.round(Number(String(buf).replace(/[^0-9.]/g, ""))); onPick(n > 0 ? n : null); };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      <input type="number" inputMode="numeric" min={1000} step={1000} value={buf} placeholder={`${Math.round((auto || 0) / 1000)}K · auto`}
        onChange={(e) => setBuf(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setBuf(value ? String(value) : ""); e.currentTarget.blur(); } }} title={title}
        style={{ width: 82, background: pinned ? tone + "14" : C.bg, border: "1px solid " + (pinned ? tone : C.border), borderRadius: 4, color: pinned ? tone : C.text, padding: "2px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, outline: "none", textAlign: "right" }} />
      {pinned && <button onClick={() => onPick(null)} title="Back to auto sizing" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1 }}>↺</button>}
    </span>
  );
}

function CanLayers({ C, art, batch }) {
  if (!art || !(batch > 0)) return null;
  const cans = Math.round(art.orderU + art.oh), d = cans - batch;
  const layers = art.layers != null ? Math.round(art.layers * 100) / 100 : null;
  const note = d < 0 ? `fills ${Math.round(art.filled).toLocaleString()} (−${(-d).toLocaleString()})` : d > 0 ? `+${d.toLocaleString()} spare` : "exact";
  return (
    <span style={{ fontSize: 12, color: d < 0 ? "#E8A217" : C.muted, fontFamily: "JetBrains Mono, monospace" }}
      title="Cans come in layers of 506 and are ordered in whole layers: below 0.4 of a layer rounds down, 0.4 or more rounds up. A round-down fills fewer cans than the batch; a round-up keeps the spare printed cans for that flavour's next run.">
      {layers != null ? `${layers} layers · ` : ""}{cans.toLocaleString()} cans · {note}
    </span>
  );
}

function RunLinePicker({ C, value, auto, lines, pinned, title, onPick }) {
  const tone = "#055787";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      <select value={value || ""} onChange={(e) => onPick(e.target.value || null)} title={title}
        style={{ background: pinned ? tone + "14" : C.bg, border: "1px solid " + (pinned ? tone : C.border), borderRadius: 4, color: pinned ? tone : C.muted, padding: "2px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, outline: "none" }}>
        <option value="">{auto} · auto</option>
        {lines.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      {pinned && <button onClick={() => onPick(null)} title="Back to the sales mix" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1 }}>↺</button>}
    </span>
  );
}

function RunDatePicker({ C, value, pinned, tone, title, onPick }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      <input type="date" value={value || ""} onChange={e => onPick(e.target.value || null)} title={title}
        style={{ background: pinned ? tone + "14" : C.bg, border: "1px solid " + (pinned ? tone : C.border), borderRadius: 4, color: pinned ? tone : C.muted, padding: "2px 4px", fontFamily: "JetBrains Mono, monospace", fontSize: 12.5, outline: "none", colorScheme: C.mode === "light" ? "light" : "dark" }} />
      {pinned && <button onClick={() => onPick(null)} title="Back to auto timing" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0, lineHeight: 1 }}>↺</button>}
    </span>
  );
}

function FeasBanner({ tl, prod, C, dismissed, onDismiss }) {
  const anyRisk = (tl.slipDays ?? 0) > 0 || tl.late > 0;
  const earliest = new Date(tl.production);
  const gate = tl.gate || { name: "materials", lead: 0 };
  const key = `timeline:${anyRisk ? "risk" : "ok"}:${fmtDate(earliest)}:${fmtDate(prod)}:${tl.late}`;
  if (dismissed.has(key)) return null;
  const bg = anyRisk ? "#E5484D" : "#17b0a6";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 9, padding: "10px 14px", margin: "0 0 16px", fontSize: 14, border: `1px solid ${bg}66`, background: bg + "16", color: bg }}>
      <span style={{ flex: 1 }}>{anyRisk
        ? <>⚠ <b style={{ color: C.text }}>Timeline at risk.</b> {tl.late > 0 ? `${tl.late} PO${tl.late > 1 ? "s" : ""} past order-by. ` : ""}Earliest production with the orders as placed is <b style={{ color: C.text }}>{fmtDate(earliest)}</b> — gated by {gate.name}. Move the date or expedite the flagged POs.</>
        : <>✓ <b style={{ color: C.text }}>Timeline works.</b> Materials land in time for {fmtDate(prod)}; the last to land is {gate.name}.</>}</span>
      <button onClick={() => onDismiss(key)} title="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, padding: 0 }}>✕</button>
    </div>
  );
}


