import { useState, useEffect, useRef, useMemo, useCallback, Fragment } from "react";
import { RAISE_ON, RAISE_SUBS } from "./lib/features";
import { softwareRunRate, monthIndexOf } from "./lib/recurring";
import { cleanNum } from "./lib/num";
import { SELLING, rollForward } from "./lib/cashModel";
import { buildPackEcon, wholesaleFromAccounts } from "./lib/channelEconomics";
import { readPackPrices, perCanFromPacks, PACK_PRICE_KEY, activeLineup, freeShipPerOrder, boxPerOrder } from "./lib/pricing";
import { usePublishSnapshot } from "./lib/pageSnapshot";
import { useDeckMetrics } from "./lib/deckMetrics";
import { cashPulsePayload } from "./lib/vitalSigns";
import { onModelSync } from "./lib/modelSync";
import { cashActualsFrom, cashAccountIds, bankFlowsFrom } from "./lib/cashActuals";
import { Tile, TileRow } from "./components/ui";
import FinanceOverview from "./components/finance/FinanceOverview";
import { SectionTabs } from "./components/TopNav";
import { firstOfMonth as readingDate, forecastOpening } from "./lib/cashOnHand";
import { ageOf } from "./lib/financeStatements";
import Ledger from "./pages/Ledger";
import UnitEconomics from "./components/finance/UnitEconomics";
import ModelMap from "./components/finance/ModelMap";
import People from "./components/finance/People";
import Creators from "./components/marketing/Creators";
import Gifts from "./components/marketing/Gifts";
import Sponsors from "./components/marketing/Sponsors";
import Channels from "./components/finance/Channels";
import SalesCRM from "./components/marketing/SalesCRM";
import Scoreboard from "./components/marketing/Scoreboard";
import DigitalMarketing from "./components/marketing/DigitalMarketing";
import CampaignCalendar from "./components/marketing/CampaignCalendar";
import PlanProgress from "./components/marketing/PlanProgress";
import Orders from "./components/ops/Orders";
import PromoInventory from "./components/marketing/PromoInventory";
import USMap from "./components/marketing/USMap";
import { promoForecastByMonth } from "./lib/promo";
import ProductionPlanner from "./components/finance/ProductionPlanner";
import InboundShipments from "./components/ops/InboundShipments";
import SourcingQuestions from "./components/ops/SourcingQuestions";
import ProfitAndLoss from "./components/finance/ProfitAndLoss";
import BalanceSheet from "./components/finance/BalanceSheet";
import CashOnHand from "./components/finance/CashOnHand";
import Financing from "./components/finance/Financing";
import Raise from "./components/finance/Raise";
import { normEvents, financingInflows } from "./lib/financing";
import { useAutoSave } from "./lib/useAutoSave";
import { authFetch } from "./lib/authFetch";
import { pressNeedsLookup, applyPressLookup, lookupNote } from "./lib/pressLookup";
import { saveBalancesFromBudget } from "./lib/cashSync";
import GrowthEngine from "./components/finance/GrowthEngine";
import InvestorDeck from "./components/finance/InvestorDeck";
import CostMap from "./components/finance/CostMap";
import ContentCommandCenter from "./components/marketing/ContentCommandCenter";
import MoreInfo from "./components/MoreInfo";
import { eventBudgetMode } from "./lib/eventBudget";
import { allRows } from "./lib/pageRows";

const BRAND = {
  ink: "#0B1F30",
  rose: "#D7262B",
  gold: "#E2F74B",
  bone: "#FFFFFF",
  teal: "#2F8F4E",
  amethyst: "#055787",
  amber: "#B8722D",
  surface: "#0F2840",
  surfaceLight: "#163A57",
  border: "#1E4562",
  borderBright: "#2D5A7C",
  muted: "#A0A9B2",
  mutedLight: "#C4CBD2",
  red: "#FF4D6A",
  green: "#2ECC71",
  greenDim: "#2F8F4E",
};

const USE_LIVE_SHOPIFY = false;
const USE_LIVE_ADS = false;

const FC_START_MILESTONE = "FC Campaign Official Start Date";
const FC_FALLBACK_START = new Date(2026, 5, 15).getTime();
const monthIdxFromDate = (ts) => { const dt = new Date(ts); return (dt.getFullYear() - 2026) * 12 + dt.getMonth() + 1; };

const FOUNDERS_CIRCLE = {
  campaign: "c1_100fc",
  spotsTarget: 100,
  pricePerSpot: 100,
  bundleValue: 200,
  revenueTarget: 100 * 100,
  fulfillmentCostPerSpot: 50,
  gate: { cacTargetMax: 150, cacLow: 200, cacHigh: 400, reviewAfterDays: 14 },
  branches: {
    A: { key: "branchA_5deposit", label: "[Plan B: a smaller first ask]", note: "[When you would switch to it]" },
    B: { key: "branchB_launch", label: "[Plan C: straight to launch]", note: "[When you would switch to it]" },
  },
  funnel: [
    { tier: "TOF", temp: "cold", audience: "[Cold audience]", message: "[Discovery hook]", action: "[The purchase]", targetConversions: 60, targetCAC: 150, goal: "[What this stage must do]" },
    { tier: "MOF", temp: "warm", audience: "[Retargeting audience]", message: "[What removes the doubt]", action: "[The purchase]", targetConversions: 25, targetCAC: 120, goal: "[What this stage must do]" },
    { tier: "BOF", temp: "hot", audience: "[Email list]", message: "[The reason to act now]", action: "[The purchase]", targetConversions: 15, targetCAC: 80, goal: "[What this stage must do]" },
  ],
};

const STRATEGY = {
  hyA: "[Who your customer is and what they already buy] will ",
  hyHi: "[the offer you are testing]",
  hyB: " when shown [the creative you are testing].",
  hypothesisNote: "Write the one hypothesis this plan tests, and what result would prove it wrong.",
  cascade: [
    { level: "Company", goal: "[The company goal for this stage]", detail: "[What triggers the next stage]" },
    { level: "Marketing", goal: "[The marketing goal that serves it]", detail: "[How it is measured]" },
    { level: "Advertising", goal: "[The paid goal and its cost ceiling]", detail: "[When to stop or change course]" },
    { level: "Strategy", goal: "[How you will run the funnel]", detail: "[What you will read and how often]" },
  ],
};

const FONT = {
  display: "'Inter', 'Inter', 'system-ui', sans-serif",
  body: "'Inter', 'Inter', 'system-ui', sans-serif",
  mono: "'JetBrains Mono', 'Fira Code', monospace",
};

const MONTHS = [];
for (let y = 0; y < 3; y++) {
  for (let m = 0; m < 12; m++) {
    const names = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    MONTHS.push({ label: `${names[m]} ${2026+y}`, short: names[m], year: 2026+y, monthIdx: m, mNum: y*12+m+1 });
  }
}

const FORECAST_KEYS = [
  "grossRevenue", "discounts", "netRevenue", "paidOrders", "organicOrders",
  "referralOrders", "totalDTCOrders", "wholesaleOrders", "dtcCOGS", "wholesaleCOGS",
  "outboundShipping", "inboundFreight", "totalCOGS", "grossMarginDollar", "grossMarginPct",
  "digitalAds", "contentCreative", "influencerAffiliate", "events", "pr", "retail", "swim",
  "totalGTM", "execPayroll", "marketingPayroll", "gaPayroll", "opsPayroll", "gaTotal",
  "threePL", "totalOPEX", "contributionMargin", "endingCash", "roas", "cac",
  "ltvCacRatio", "gmPct", "consideration", "inventoryPO",
  "merchantFees", "returnsAllowance", "insurance", "cashInflows", "cashOutflows", "startingCash",
  "shrinkage", "contingency", "fixedOpex",
];
function generateForecast(_fcStartMonth) {
  const data = {};
  for (let m = 1; m <= 36; m++) {
    data[m] = {};
    for (const k of FORECAST_KEYS) data[m][k] = 0;
  }
  return data;
}


const BUDGET_SECTIONS = [
  { name: "Revenue", summaryKey: "netRevenue", rows: [
    { label: "Gross Revenue", fKey: "grossRevenue" },
    { label: "Discounts", fKey: "discounts", indent: 1 },
    { label: "Net Revenue", fKey: "netRevenue", isHeader: true },
  ] },
  { name: "Orders", summaryKey: "totalDTCOrders", rows: [
    { label: "Paid Orders", fKey: "paidOrders", isCurrency: false },
    { label: "Organic Orders", fKey: "organicOrders", isCurrency: false, indent: 1 },
    { label: "Referral Orders", fKey: "referralOrders", isCurrency: false, indent: 1 },
    { label: "Total DTC Orders", fKey: "totalDTCOrders", isCurrency: false, isHeader: true },
    { label: "Wholesale Orders", fKey: "wholesaleOrders", isCurrency: false },
  ] },
  { name: "COGS", summaryKeys: ["dtcCOGS", "wholesaleCOGS", "inboundFreight", "merchantFees", "returnsAllowance", "shrinkage"], rows: [
    { label: "DTC Product COGS", fKey: "dtcCOGS", indent: 1 },
    { label: "Wholesale COGS", fKey: "wholesaleCOGS", indent: 1 },
    { label: "Inbound Freight", fKey: "inboundFreight", indent: 1 },
    { label: "Merchant Fees", fKey: "merchantFees", indent: 1 },
    { label: "Returns / Refunds", fKey: "returnsAllowance", indent: 1 },
    { label: "Damage / Spoilage", fKey: "shrinkage", indent: 1 },
    { label: "Total COGS", fKey: "totalCOGS", isHeader: true },
  ] },
  { name: "Gross Margin", summaryKey: "grossMarginDollar", rows: [
    { label: "Gross Margin $", fKey: "grossMarginDollar", isHeader: true },
    { label: "Gross Margin %", fKey: "grossMarginPct", isCurrency: false },
  ] },
  { name: "GTM / Marketing", summaryKeys: ["digitalAds", "contentCreative", "influencerAffiliate", "events", "pr", "retail", "swim"], rows: [
    { label: "Digital Ads", fKey: "digitalAds", indent: 1 },
    { label: "Content & Creative", fKey: "contentCreative", indent: 1 },
    { label: "Influencer & Affiliate", fKey: "influencerAffiliate", indent: 1 },
    { label: "Events & Activations", fKey: "events", indent: 1 },
    { label: "PR & Earned Media", fKey: "pr", indent: 1 },
    { label: "Retail & Wholesale", fKey: "retail", indent: 1 },
    { label: "Swim / Lifestyle", fKey: "swim", indent: 1 },
    { label: "Total GTM", fKey: "totalGTM", isHeader: true },
  ] },
  { name: "Payroll", summaryKeys: ["execPayroll", "marketingPayroll", "gaPayroll", "opsPayroll"], rows: [
    { label: "Exec", fKey: "execPayroll", indent: 1 },
    { label: "Marketing Team", fKey: "marketingPayroll", indent: 1 },
    { label: "G&A", fKey: "gaPayroll", indent: 1 },
    { label: "Operations", fKey: "opsPayroll", indent: 1 },
  ] },
  { name: "Operating Expenses", summaryKeys: ["fixedOpex", "rd", "gaTotal", "__software", "insurance", "threePL", "outboundShipping", "contingency"], rows: [
    { label: "Fixed Opex (plan)", fKey: "fixedOpex" },
    { label: "R&D / Formulation", fKey: "rd" },
    { label: "G&A Total", fKey: "gaTotal", indent: 1 },
    { label: "Software (recurring)", fKey: "__software", indent: 1 },
    { label: "Insurance", fKey: "insurance", indent: 1 },
    { label: "Outbound Shipping", fKey: "outboundShipping" },
    { label: "3PL Fulfillment", fKey: "threePL" },
    { label: "Contingency", fKey: "contingency" },
  ] },
  { name: "Bottom Line", summaryKey: "endingCash", summaryIsBalance: true, rows: [
    { label: "Consideration (Funding)", fKey: "consideration" },
    { label: "Other Income", fKey: "otherIncome" },
    { label: "Inventory / Production POs (cash out)", fKey: "inventoryPO" },
    { label: "Total OPEX", fKey: "totalOPEX", isHeader: true },
    { label: "Contribution Margin", fKey: "contributionMargin", isHeader: true },
    { label: "Total Inflows", fKey: "cashInflows", isHeader: true },
    { label: "Total Outflows", fKey: "cashOutflows", isHeader: true },
    { label: "Starting Cash Balance", fKey: "startingCash", isHeader: true },
    { label: "Ending Cash Balance", fKey: "endingCash", isHeader: true },
  ] },
  { name: "Investor KPIs", rows: [
    { label: "RoAS (avg)", fKey: "roas", isCurrency: false, isRatio: true },
    { label: "CAC (avg)", fKey: "cac" },
    { label: "LTV/CAC Ratio", fKey: "ltvCacRatio", isCurrency: false, isRatio: true },
    { label: "GM%", fKey: "gmPct", isCurrency: false },
  ] },
];

const AUTO_FED_KEYS = new Set([
  "digitalAds", "contentCreative", "influencerAffiliate", "events", "pr", "retail", "swim", "totalGTM",
  "dtcCOGS", "wholesaleCOGS", "inboundFreight", "merchantFees", "returnsAllowance", "shrinkage", "totalCOGS",
  "execPayroll", "marketingPayroll", "gaPayroll", "opsPayroll",
  "fixedOpex", "gaTotal", "__software", "insurance", "outboundShipping", "threePL", "contingency",
  "cac",
]);
const GOOD_WHEN_UP = new Set([
  "grossRevenue", "netRevenue", "paidOrders", "organicOrders", "referralOrders",
  "totalDTCOrders", "wholesaleOrders", "grossMarginDollar", "grossMarginPct",
  "contributionMargin", "endingCash", "roas", "ltvCacRatio", "gmPct",
  "consideration", "otherIncome",
]);
const receiptModelMonth = (ds) => { const [y, mo] = String(ds).split("-").map(Number); return (y - 2026) * 12 + mo; };
const eventMode = eventBudgetMode;
const addEventCosts = (add, m, ev) => {
  const product = Number(ev.cost_product) || 0, shipping = Number(ev.cost_shipping) || 0;
  const travel = Number(ev.cost_travel) || 0, other = Number(ev.cost_other) || 0;
  const materials = Number(ev.cost_materials) || 0;
  if (ev.ship_mode === "seeding") {
    add(m, "influencerAffiliate", shipping + (travel + other + materials)); add(m, "totalGTM", shipping + travel + other + materials);
    return;
  }
  add(m, "dtcCOGS", product); add(m, "outboundShipping", shipping); add(m, "totalCOGS", product + shipping);
  add(m, "events", travel + other + materials); add(m, "totalGTM", travel + other + materials);
};

const BUCKET_TO_FKEY = {
  "GTM - Digital Ads":   "digitalAds",
  "GTM - Content":       "contentCreative",
  "GTM - Influencer":    "influencerAffiliate",
  "GTM - Events":        "events",
  "GTM - PR":            "pr",
  "GTM - Retail":        "retail",
  "GTM - Swim":          "swim",
  "COGS - Product":      "dtcCOGS",
  "COGS - Shipping":     "outboundShipping",
  "COGS - Freight":      "inboundFreight",
  "3PL":                 "threePL",
  "G&A - Software":      "gaTotal",
  "G&A - Legal":         "gaTotal",
  "G&A - Accounting":    "gaTotal",
  "G&A - Insurance":     "gaTotal",
  "G&A - Other":         "gaTotal",
};




const SEED_FREIGHT = [];


const fmt$ = (n) => {
  if (n == null || isNaN(n)) return "$0";
  const abs = Math.abs(n);
  if (abs >= 1000000) return (n < 0 ? "-" : "") + "$" + (abs / 1000000).toFixed(1) + "M";
  if (abs >= 1000) return (n < 0 ? "-" : "") + "$" + (abs / 1000).toFixed(abs >= 10000 ? 0 : 1) + "K";
  return "$" + n.toLocaleString();
};

const fmtPct = (n) => (n == null || isNaN(n)) ? "0%" : n.toFixed(1) + "%";
const fmtNum = (n) => (n == null || isNaN(n)) ? "0" : n.toLocaleString();

function statusPill(variancePct, b) {
  const v = Math.abs(variancePct);
  const br = b || BRAND;
  if (v <= 5) return { label: "✓ On track", bg: br.green + "18", color: br.green };
  if (v <= 15) return { label: "⚠ Watch", bg: br.gold + "28", color: br.gold };
  return { label: "✕ Alert", bg: br.rose + "22", color: br.rose };
}


export default function Jacuzzi({ C, supabase, EventTrackerComponent, SupplyChainComponent, RnDComponent, fcStartDate, navTarget, currentUser, onNavChange }) {
  const [layer, setLayer] = useState(() => (typeof window !== "undefined" && localStorage.getItem("tenplus_pd_layer")) || "financial");
  useEffect(() => { try { localStorage.setItem("tenplus_pd_layer", layer); } catch {} }, [layer]);
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    const m = (now.getFullYear() - 2026) * 12 + (now.getMonth() + 1);
    return Math.min(Math.max(m, 1), 36);
  });
  const [actuals, setActuals] = useState({});
  const [manualBudget, setManualBudget] = useState({});
  const [cashOnHand, setCashOnHand] = useState({ 7: 2821.54 });
  const [cashInput, setCashInput] = useState({});
  const [editBuf, setEditBuf] = useState({});
  const FORECAST = useMemo(() => generateForecast(monthIdxFromDate(fcStartDate || FC_FALLBACK_START)), [fcStartDate]);
  const [fcActual, setFcActual] = useState({ TOF: { spend: 0, conv: 0 }, MOF: { spend: 0, conv: 0 }, BOF: { spend: 0, conv: 0 } });
  const [showPlaybook, setShowPlaybook] = useState(false);
  const [showCascade, setShowCascade] = useState(false);
  const [influencers, setInfluencers] = useState([]);
  const [prLog, setPrLog] = useState([]);
  const [metaAds, setMetaAds] = useState([]);
  const [freight, setFreight] = useState(SEED_FREIGHT);
  const [inventory, setInventory] = useState([]);
  const [invoices3pl, setInvoices3pl] = useState([]);
  const [editingInfluencer, setEditingInfluencer] = useState(null);
  const [editingPR, setEditingPR] = useState(null);
  const [prFinding, setPrFinding] = useState({});
  const [prFindMsg, setPrFindMsg] = useState("");
  const [prPitches, setPrPitches] = useState({});
  const [editingMeta, setEditingMeta] = useState(null);
  const SHOW_FC = false;
  const [marketingSub, setMarketingSub] = useState(() => (typeof window !== "undefined" && localStorage.getItem("tenplus_pd_marketing_sub")) || "content");
  useEffect(() => {
    if (!supabase || (marketingSub !== "pr" && marketingSub !== "influencer")) return;
    let gone = false;
    const load = () => supabase.from("press_pitches").select("audience,pr_id,status,drafted_at,sent_at,reply_at").neq("status", "discarded").then(({ data, error }) => {
      if (gone || error) return;
      const by = {};
      for (const r of data || []) { const k = `${r.audience === "creator" ? "creator" : "press"}:${r.pr_id}`; const at = r.reply_at || r.sent_at || r.drafted_at; if (!by[k] || String(at) > String(by[k].at)) by[k] = { status: r.status, at }; }
      setPrPitches(by);
    });
    load();
    const ch = supabase.channel?.("press_pitches_list")?.on("postgres_changes", { event: "*", schema: "public", table: "press_pitches" }, load).subscribe();
    return () => { gone = true; if (ch) supabase.removeChannel(ch); };
  }, [supabase, marketingSub]);
  useEffect(() => { try { localStorage.setItem("tenplus_pd_marketing_sub", marketingSub); } catch {} }, [marketingSub]);
  useEffect(() => { if (!SHOW_FC && marketingSub === "founders") setMarketingSub("content"); }, [marketingSub]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    let pending = false;
    try { pending = !!localStorage.getItem("tenplus_deeplink_card"); } catch {}
    if (p.get("card") || pending) { setLayer("marketing"); setMarketingSub("content"); }
  }, []);
  const [financialSub, setFinancialSub] = useState(() => (typeof window !== "undefined" && localStorage.getItem("tenplus_pd_financial_sub")) || "overview");
  useEffect(() => { try { localStorage.setItem("tenplus_pd_financial_sub", financialSub); } catch {} }, [financialSub]);
  useEffect(() => {
    if (!RAISE_ON && RAISE_SUBS.includes(financialSub)) { try { localStorage.setItem("tenplus_pd_financial_sub", "overview"); } catch {} setFinancialSub("overview"); return; }
    if (financialSub === "outreach") { try { localStorage.setItem("tenplus_pd_financial_sub", "raise"); } catch {} setFinancialSub("raise"); }
    if (marketingSub === "retail_outreach") { try { localStorage.setItem("tenplus_pd_marketing_sub", "crm"); } catch {} setMarketingSub("crm"); }
    if (marketingSub === "press_outreach") { try { localStorage.setItem("tenplus_pd_marketing_sub", "pr"); } catch {} setMarketingSub("pr"); }
  }, [financialSub, marketingSub]);
  const [supplySub, setSupplySub]       = useState(() => (typeof window !== "undefined" && localStorage.getItem("tenplus_pd_supply_sub")) || "vendors");
  useEffect(() => {
    if (!navTarget) return;
    if (navTarget.layer) setLayer(navTarget.layer);
    if (navTarget.financialSub) setFinancialSub(navTarget.financialSub);
    if (navTarget.marketingSub) setMarketingSub(navTarget.marketingSub);
    if (navTarget.supplySub) setSupplySub(navTarget.supplySub);
  }, [navTarget]);
  useEffect(() => { try { localStorage.setItem("tenplus_pd_supply_sub", supplySub); } catch {} }, [supplySub]);
  useEffect(() => {
    onNavChange?.({ layer, sub: layer === "financial" ? financialSub : layer === "marketing" ? marketingSub : supplySub });
  }, [layer, financialSub, marketingSub, supplySub]); // eslint-disable-line react-hooks/exhaustive-deps
  const [shopifyMetrics, setShopifyMetrics] = useState({});
  const [liveActuals, setLiveActuals] = useState({});
  const [actualsReady, setActualsReady] = useState(false);
  const [people, setPeople] = useState([]);
  const [events, setEvents] = useState([]);
  const [promoOrders, setPromoOrders] = useState([]);
  const [seedingCampaigns, setSeedingCampaigns] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [tradeCosts, setTradeCosts] = useState([]);
  const [revForecast, setRevForecast] = useState(null);
  const [growthFc, setGrowthFc] = useState({});
  const [forecastSource, setForecastSource] = useState("scenarios");
  const [growthStartCash, setGrowthStartCash] = useState(null);
  const [finEvents, setFinEvents] = useState([]);
  const finInflowsCommitted = useMemo(() => financingInflows(finEvents, { mode: "committed" }), [finEvents]);
  const [growthStartMonth, setGrowthStartMonth] = useState(7);
  const [forecastOpen, setForecastOpen] = useState(null);
  const [wsTermsDays, setWsTermsDays] = useState(90);
  const [ueRows, setUeRows] = useState([]);
  const [channelOrders, setChannelOrders] = useState([]);
  const [channelRows, setChannelRows] = useState([]);
  const [partnerRows, setPartnerRows] = useState([]);
  const [poRows, setPoRows] = useState([]);
  const [plannedRunRows, setPlannedRunRows] = useState([]);
  const [liveDetail, setLiveDetail] = useState({});
  const [founderPaidByMonth, setFounderPaidByMonth] = useState({});
  const [cashAccountSet, setCashAccountSet] = useState(() => new Set(["default-1"]));
  useEffect(() => {
    if (!supabase) return;
    supabase.from("card_registry").select("id, in_cash_now").then(({ data, error }) => {
      if (!error && Array.isArray(data)) setCashAccountSet(cashAccountIds(data));
    });
  }, [supabase]);
  const [expandedRows, setExpandedRows] = useState(() => new Set());
  const [actualsSource, setActualsSource] = useState("supabase");
  const [viewMonths, setViewMonths] = useState(1);
  const [collapsedSections, setCollapsedSections] = useState(() => {
    try { const s = JSON.parse(localStorage.getItem("tenplus_budget_collapsed")); if (Array.isArray(s)) return new Set(s); } catch {}
    return new Set();
  });
  useEffect(() => { try { localStorage.setItem("tenplus_budget_collapsed", JSON.stringify([...collapsedSections])); } catch {} }, [collapsedSections]);
  const toggleSection = (name) => setCollapsedSections((prev) => {
    const next = new Set(prev); next.has(name) ? next.delete(name) : next.add(name); return next;
  });
  const [softwareReceipts, setSoftwareReceipts] = useState([]);

  const isLight = C.mode ? C.mode === "light" : (C.bg?.startsWith("#F") || C.bg?.startsWith("#E"));
  const B = isLight ? {
    ink: "#F2F4F6", bone: "#0B1F30", surface: "#FFFFFF", surfaceLight: "#F7F8F9",
    border: "#DFDFDF", borderBright: "#CCCCCC",
    muted: "#3F4A55", mutedLight: "#2A2622",
    rose: "#D7262B", gold: "#E2F74B", teal: "#2F8F4E", amethyst: "#055787", amber: "#B8722D",
    red: "#D7262B", green: "#2F8F4E", greenDim: "#2F8F4E",
  } : BRAND;

  const loaded = useRef(false);
  const dirty = useRef(false);
  const saveTimer = useRef(null);
  const blobRest = useRef({});
  const [saveErr, setSaveErr] = useState(null);

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [ba, bm, ca, blob] = await Promise.all([
        supabase.from("budget_actuals").select("model_month,fkey,value"),
        supabase.from("budget_manual").select("model_month,fkey,value"),
        supabase.from("cash_anchors").select("model_month,balance"),
        supabase.from("tenplus").select("tasks").eq("id", 4).maybeSingle(),
      ]);
      if (!dirty.current) {
        const cellMap = (rows) => { const o = {}; for (const r of (rows || [])) { if (r.value == null) continue; (o[r.model_month] = o[r.model_month] || {})[r.fkey] = Number(r.value); } return o; };
        let pd = null;
        try { const t = blob?.data?.tasks; pd = t ? (typeof t === "string" ? JSON.parse(t) : t) : null; } catch (e) { console.warn("PD load error", e); }
        if (pd && typeof pd === "object" && !Array.isArray(pd)) blobRest.current = pd;
        setActuals(cellMap(ba?.data));
        setManualBudget(cellMap(bm?.data));
        if (ca?.data?.length) { const o = {}; for (const r of ca.data) if (r.balance != null) o[r.model_month] = Number(r.balance); setCashOnHand(o); }
        if (pd) {
          if (pd.influencers) setInfluencers(pd.influencers);
          if (pd.prLog) setPrLog(pd.prLog);
          if (pd.metaAds) setMetaAds(pd.metaAds);
          if (pd.freight) setFreight(pd.freight);
          if (pd.inventory) setInventory(pd.inventory);
          if (pd.invoices3pl) setInvoices3pl(pd.invoices3pl);
        }
      }
      loaded.current = true;
    })().catch(() => { loaded.current = true; });
  }, [supabase]);

  useEffect(() => {
    if (!loaded.current || !supabase) return;
    dirty.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const now = new Date().toISOString();
      const num = (v) => (v == null || v === "") ? null : Number(v);
      const cellRows = (obj) => Object.entries(obj).flatMap(([m, month]) =>
        Object.entries(month || {}).map(([fkey, value]) => ({ model_month: Number(m), fkey, value: num(value), updated_at: now })));
      const manualRows = cellRows(manualBudget);
      const payload = JSON.stringify({ ...blobRest.current, influencers, prLog, metaAds, freight, inventory, invoices3pl });
      const ops = [supabase.from("tenplus").upsert({ id: 4, tasks: payload })];
      if (manualRows.length) ops.push(supabase.from("budget_manual").upsert(manualRows, { onConflict: "model_month,fkey" }));
      try {
        const err = (await Promise.all(ops)).map(r => r?.error).find(Boolean);
        if (err) { console.error("Financial data save failed:", err); setSaveErr(err.message); }
        else setSaveErr(null);
        if (Object.keys(cashOnHand).length) {
          try { await saveBalancesFromBudget(supabase, cashOnHand); }
          catch (ce) { console.error("Cash sync failed:", ce); setSaveErr(ce?.message || String(ce)); }
        }
      } catch (e) { console.error("Financial data save failed:", e); setSaveErr(String(e?.message || e)); }
    }, 800);
  }, [actuals, manualBudget, cashOnHand, influencers, prLog, metaAds, freight, inventory, invoices3pl]);

  useEffect(() => {
    if (!supabase) return;
    let t = null;
    const refresh = async () => {
      const [ca, fev] = await Promise.all([
        supabase.from("cash_anchors").select("model_month,balance"),
        supabase.from("financing_events").select("*"),
      ]);
      if (ca?.data) { const o = {}; for (const r of ca.data) if (r.balance != null) o[r.model_month] = Number(r.balance); setCashOnHand(o); setCashInput({}); }
      if (fev?.data) setFinEvents(normEvents(fev.data));
    };
    const off = onModelSync(() => { clearTimeout(t); t = setTimeout(refresh, 400); });
    return () => { clearTimeout(t); off(); };
  }, [supabase]);

  useEffect(() => {
    if (!USE_LIVE_SHOPIFY || !supabase) return;
    supabase.from("shopify_metrics").select("*").then(({ data, error }) => {
      if (error || !data) return;
      const byMonthNum = {};
      for (const r of data) {
        const monthNum = (r.year - 2026) * 12 + r.month;
        if (monthNum >= 1 && monthNum <= 36) byMonthNum[monthNum] = r;
      }
      setShopifyMetrics(byMonthNum);
    });
  }, [supabase]);

  const [preReadingByMonth, setPreReadingByMonth] = useState({});
  const [bankFlows, setBankFlows] = useState({ in: {}, out: {}, net: {}, preReading: {} });
  useEffect(() => {
    if (!supabase) return;
    let alive = true, t = null;
    const load = async () => {
      const [{ data: all, error }, rd, cr] = await Promise.all([
        supabase.from("transactions")
          .select("bucket, amount, amount_usd, month, date, description, vendor, category, source_account_id, source, cleared_by_reading, status")
          .in("status", ["confirmed", "imported"]),
        supabase.from("cash_readings").select("as_of").not("as_of", "is", null).order("as_of", { ascending: false }).limit(1),
        supabase.from("bank_credits").select("date, amount, source_account_id"),
      ]);
      if (!alive || error || !Array.isArray(all)) return;
      const data = all.filter((t) => t.status === "confirmed" && t.bucket !== "Ignore");
      const asOf = rd?.data?.[0]?.as_of || null;
      const [ry, rmo] = asOf ? String(asOf).split("-").map(Number) : [];
      const reading = asOf ? { as_of: asOf, month: (ry - 2026) * 12 + rmo } : null;
      const r = cashActualsFrom(data, { bucketMap: BUCKET_TO_FKEY, cashAccounts: cashAccountSet, reading });
      setLiveActuals(r.byMonth);
      setActualsReady(true);
      setLiveDetail(r.detail);
      setFounderPaidByMonth(r.founderPaid);
      setPreReadingByMonth(r.preReading);
      setBankFlows(bankFlowsFrom(all, Array.isArray(cr?.data) ? cr.data : [], { cashAccounts: cashAccountSet, reading }));
    };
    load();
    const again = () => { clearTimeout(t); t = setTimeout(load, 400); };
    const off = onModelSync(again);
    const ch = supabase.channel?.("live_actuals")?.on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, again)
      ?.on("postgres_changes", { event: "*", schema: "public", table: "bank_credits" }, again)?.subscribe();
    return () => { alive = false; clearTimeout(t); off(); if (ch) supabase.removeChannel(ch); };
  }, [supabase, cashAccountSet]);

  const mm = (ds) => { if (!ds) return null; const [y, mo] = String(ds).split("-").map(Number); if (!y || !mo) return null; return (y - 2026) * 12 + mo; };
  useEffect(() => {
    if (!supabase) return;
    supabase.from("people").select("*").then(({ data, error }) => { if (!error && data) setPeople(data); });
    supabase.from("events").select("status, event_date, cost_travel, cost_product, cost_shipping, cost_other, cost_materials, budget_mode, budget_forecast, ship_mode, seed_creators, seed_pack").then(({ data, error }) => { if (!error && data) setEvents(data); });
    supabase.from("promo_orders").select("item_id, qty, unit_cost, status, expected_at, ordered_at, created_at").then(({ data, error }) => { if (!error && data) setPromoOrders(data); });
    supabase.from("seeding_campaigns").select("campaign_date, cost_shipping, cost_other, budget_mode").then(({ data, error }) => { if (!error && data) setSeedingCampaigns(data); });
    supabase.from("receipts").select("bucket, category, amount_usd, amount, due_date, date, month, status")
      .eq("type", "invoice").then(({ data, error }) => {
        if (!error && data) setOpenInvoices(data.filter((r) => !["paid", "ignored"].includes(r.status)));
      });
    supabase.from("trade_costs").select("amount, amount_usd, due_date, month, status, bucket")
      .then(({ data, error }) => {
        if (!error && Array.isArray(data)) setTradeCosts(data.filter((r) => r.status !== "paid"));
      });
  }, [supabase, financialSub]);
  const committedByMonth = useMemo(() => {
    const out = {};
    const BUCKET_KEY = { COGS: "totalCOGS", GTM: "totalGTM", "G&A": "gaTotal", "R&D": "gaTotal", "3PL": "threePL" };
    const add = (m, key, amt) => { if (!m || m < 1 || m > 36 || !amt) return; (out[m] = out[m] || {}); out[m][key] = (out[m][key] || 0) + amt; };
    (people || []).forEach((p) => {
      if (!p.active) return;
      const s = Math.max(1, mm(p.start_date) ?? 1), e = Math.min(36, mm(p.end_date) ?? 36);
      for (let m = s; m <= e; m++) add(m, p.payroll_key || "gaPayroll", Number(p.monthly_cost) || 0);
    });
    (events || []).forEach((ev) => {
      if (eventMode(ev) !== "actual") return;
      addEventCosts(add, mm(ev.event_date), ev);
    });
    (seedingCampaigns || []).forEach((c) => {
      if ((c.budget_mode || "off") !== "actual") return;
      const cash = (Number(c.cost_shipping) || 0) + (Number(c.cost_other) || 0);
      add(mm(c.campaign_date), "influencerAffiliate", cash); add(mm(c.campaign_date), "totalGTM", cash);
    });
    (openInvoices || []).forEach((inv) => {
      const key = BUCKET_KEY[inv.bucket] || "totalCOGS";
      const m = Number(inv.month) || mm(inv.due_date || inv.date);
      add(m, key, Number(inv.amount_usd ?? inv.amount) || 0);
    });
    (tradeCosts || []).forEach((t) => {
      const key = BUCKET_KEY[t.bucket] || "totalGTM";
      add(Number(t.month) || mm(t.due_date), key, Number(t.amount_usd ?? t.amount) || 0);
    });
    return out;
  }, [people, events, seedingCampaigns, openInvoices, tradeCosts]);
  const committedFor = (m, key) => committedByMonth[m]?.[key] || 0;
  const nowMonth = Math.min(Math.max((new Date().getFullYear() - 2026) * 12 + new Date().getMonth() + 1, 1), 36);
  const committedActualFor = (m, key) => (m < nowMonth ? committedFor(m, key) : 0);
  const committedForecastFor = (m, key) => (m >= nowMonth ? committedFor(m, key) : 0);

  const eventForecastByMonth = useMemo(() => {
    const out = {};
    const add = (m, key, amt) => { if (!m || m < 1 || m > 36 || !amt) return; (out[m] = out[m] || {}); out[m][key] = (out[m][key] || 0) + amt; };
    (events || []).forEach((ev) => { if (eventMode(ev) === "forecast" && ev.ship_mode !== "seeding") addEventCosts(add, mm(ev.event_date), ev); });
    Object.entries(promoForecastByMonth(promoOrders)).forEach(([m, amt]) => { add(Number(m), "events", amt); add(Number(m), "totalGTM", amt); });
    return out;
  }, [events, promoOrders]);
  const eventForecastFor = (m, key) => eventForecastByMonth[m]?.[key] || 0;

  useEffect(() => {
    if (!supabase) return;
    allRows(() => supabase.from("crm_accounts").select("channel_type, order_pack, order_units, order_cadence, order_interval_months, order_occurrences, order_start_ym, order_budget_mode, order_freight_override").order("id")).then(({ data, error }) => { if (!error && Array.isArray(data)) setChannelOrders(data); });
    supabase.from("channels").select("*").then(({ data, error }) => { if (!error && Array.isArray(data)) setChannelRows(data); });
  }, [supabase, financialSub]);
  const channelPackEconMap = useMemo(
    () => buildPackEcon(ueRows, revForecast?.packPrices || 7.49, revForecast?.prodCogsPerCan),
    [ueRows, revForecast]
  );
  const channelOrdersByMonth = useMemo(
    () => wholesaleFromAccounts({ accounts: channelOrders, channels: channelRows, packEcon: channelPackEconMap }),
    [channelOrders, channelRows, channelPackEconMap]
  );
  const gfWholesale = forecastSource === "growth";
  const channelForecastFor = (m, key) => {
    if (gfWholesale) {
      const g = growthFc[m]; if (!g) return 0;
      const cans = Number(g.wholesale_cans) || 0;
      switch (key) {
        case "grossRevenue": return Number(g.wholesale_revenue) || 0;
        case "wholesaleCOGS": return cans * (revForecast?.prodCogsPerCan ?? 1.3128);
        case "outboundShipping": return 0;
        case "wholesaleOrders": return 0;
        case "wholesaleCans": return cans;
        default: return 0;
      }
    }
    const w = channelOrdersByMonth[m]; if (!w) return 0;
    switch (key) {
      case "grossRevenue": return w.revenue;
      case "wholesaleCOGS": return w.cogs;
      case "outboundShipping": return w.freight;
      case "wholesaleOrders": return w.units;
      case "wholesaleCans": return w.cans;
      default: return 0;
    }
  };

  useEffect(() => {
    if (!supabase) return;
    supabase.from("receipts").select("vendor, category, amount, amount_usd, date")
      .ilike("category", "%software%")
      .then(({ data, error }) => { if (!error && Array.isArray(data)) setSoftwareReceipts(data); });
  }, [supabase]);
  const swRunRate = useMemo(
    () => softwareRunRate(softwareReceipts, { nowMonthIndex: monthIndexOf(new Date()) }),
    [softwareReceipts]
  );

  const [insuranceReceipts, setInsuranceReceipts] = useState([]);
  useEffect(() => {
    if (!supabase) return;
    supabase.from("receipts").select("amount, amount_usd, date").ilike("category", "%insurance%")
      .then(({ data, error }) => { if (!error && Array.isArray(data)) setInsuranceReceipts(data); });
  }, [supabase]);
  const insuranceMonthly = useMemo(() => {
    const byM = {};
    for (const r of insuranceReceipts) { if (!r.date) continue; const m = receiptModelMonth(r.date); byM[m] = (byM[m] || 0) + (Number(r.amount_usd ?? r.amount) || 0); }
    const months = Object.keys(byM); if (!months.length) return 0;
    const total = months.reduce((a, k) => a + byM[k], 0);
    return total / months.length;
  }, [insuranceReceipts]);
  const softwareActualByMonth = useMemo(() => {
    const out = {};
    for (const r of softwareReceipts) {
      if (!r.date) continue;
      const m = receiptModelMonth(r.date);
      if (m >= 1 && m <= 36) out[m] = (out[m] || 0) + (Number(r.amount_usd ?? r.amount) || 0);
    }
    return out;
  }, [softwareReceipts]);

  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [ue, fset, gf, src, gdrv, fev, pfs, rdg, boxes] = await Promise.all([
        supabase.from("unit_economics").select("pack,cans,price_full,pack_mfg_cogs,pack_inbound_freight,pack_fulfillment,pack_outbound_ship").limit(1000),
        supabase.from("finance_settings").select("key,txt,num").in("key", ["msrp_per_can", ...Object.values(PACK_PRICE_KEY), "prod_cogs_per_can", "pack_lineups", "pack_lineup_active"]),
        supabase.from("growth_forecast").select("*"),
        supabase.from("finance_settings").select("txt").eq("key", "forecast_source").maybeSingle(),
        supabase.from("finance_settings").select("txt").eq("key", "growth_engine_drivers").maybeSingle(),
        supabase.from("financing_events").select("*"),
        supabase.from("pack_formats").select("cans,outbound_ship_cost,ship_absorbed"),
        supabase.from("cash_readings").select("as_of,amount").not("as_of", "is", null).order("as_of", { ascending: false }).limit(1),
        supabase.from("vendor_prices").select("product_code,cans_per_unit,price_per_unit").like("product_code", "BOX-%"),
      ]);
      setForecastOpen(forecastOpening(rdg?.data || []));
      const gfMap = {}; (gf?.data || []).forEach((r) => { gfMap[r.model_month] = r; });
      setGrowthFc(gfMap);
      setFinEvents(normEvents(fev?.data || []));
      setForecastSource(src?.data?.txt === "growth" ? "growth" : "scenarios");
      try {
        const gd = gdrv?.data?.txt ? JSON.parse(gdrv.data.txt) : {};
        setGrowthStartCash(gd.startCash != null ? Number(gd.startCash) : null);
        setGrowthStartMonth(gd.startMonth != null ? Number(gd.startMonth) : 7);
        setWsTermsDays(gd.wholesaleTermsDays != null ? Number(gd.wholesaleTermsDays) : 90);
      } catch { setGrowthStartCash(null); }
      setUeRows(ue.data || []);
      const numOf = (k) => { const row = (fset.data || []).find((r) => r.key === k); return row?.num != null ? Number(row.num) : null; };
      const msrp = numOf("msrp_per_can") ?? 6.64;
      const packPrices = readPackPrices(numOf, msrp);
      const prodCogsPerCan = numOf("prod_cogs_per_can");
      const getFS = (k) => { const row = (fset.data || []).find((r) => r.key === k); return row ? (row.txt ?? row.num) : null; };
      const shipPerOrder = freeShipPerOrder(activeLineup(getFS).packs, pfs?.data || []) + boxPerOrder(activeLineup(getFS).packs, boxes?.data || []);
      setRevForecast({ p12: packPrices["12-pack"], packPrices, prodCogsPerCan, shipPerOrder });
    })();
  }, [supabase, financialSub]);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("purchase_orders").select("subtotal,status,payment_due,payments,order_date,delivery_by,created_at")
      .then(({ data, error }) => { if (!error && Array.isArray(data)) setPoRows(data); });
    supabase.from("planned_runs").select("payments,status").eq("status", "active")
      .then(({ data, error }) => { if (!error && Array.isArray(data)) setPlannedRunRows(data); });
  }, [supabase, financialSub]);
  const poCashByMonth = useMemo(() => {
    const out = {};
    for (const p of poRows) {
      if (p.status === "cancelled") continue;
      if (Array.isArray(p.payments) && p.payments.length) {
        for (const pay of p.payments) {
          const m = pay?.due ? receiptModelMonth(pay.due) : 0;
          if (m >= 1 && m <= 36) out[m] = (out[m] || 0) + (Number(pay.amount) || 0);
        }
        continue;
      }
      const ds = p.payment_due || p.delivery_by || p.order_date || (p.created_at ? String(p.created_at).slice(0, 10) : null);
      if (!ds) continue;
      const m = receiptModelMonth(ds);
      if (m >= 1 && m <= 36) out[m] = (out[m] || 0) + (Number(p.subtotal) || 0);
    }
    return out;
  }, [poRows]);
  const plannedCashByMonth = useMemo(() => {
    const out = {};
    for (const r of plannedRunRows) {
      for (const pay of (Array.isArray(r.payments) ? r.payments : [])) {
        if (!pay?.due) continue;
        const m = receiptModelMonth(pay.due);
        if (m >= 1 && m <= 36) out[m] = (out[m] || 0) + (Number(pay.amount) || 0);
      }
    }
    return out;
  }, [plannedRunRows]);

  const useGrowth = forecastSource === "growth";
  const gfProdCogs = revForecast?.prodCogsPerCan ?? 1.3128;
  const gfRevenueFor = (m) => (useGrowth ? Number(growthFc[m]?.d2c_revenue) || 0 : 0);
  const gfOrdersFor = (m) => (useGrowth ? Math.round(Number(growthFc[m]?.d2c_orders) || 0) : 0);
  const merchantFeesFor = (m) => gfRevenueFor(m) * SELLING.processingPct + gfOrdersFor(m) * SELLING.processingPerOrder;
  const returnsAllowanceFor = (m) => gfRevenueFor(m) * SELLING.returnsPct;
  const d2cShipFor = (m) => gfOrdersFor(m) * (revForecast?.shipPerOrder || 0);
  const threePLFor = (m) => (useGrowth && m >= nowMonth) ? gfOrdersFor(m) * SELLING.pickPackPerOrder + (gfOrdersFor(m) > 0 ? SELLING.threePLMonthly : 0) : 0;
  const gfCOGSFor = (m, key) => {
    if (!useGrowth) return 0;
    const dtc = (Number(growthFc[m]?.d2c_cans) || 0) * gfProdCogs;
    return (key === "dtcCOGS" || key === "totalCOGS") ? dtc : 0;
  };

  const forecast = FORECAST[selectedMonth] || {};
  const monthActuals = actuals[selectedMonth] || {};
  const monthLiveActuals = liveActuals[selectedMonth] || {};

  const actualForMonth = (m, key) => {
    if (key === "__software") return softwareActualByMonth[m] ?? null;
    if (key === "inventoryPO") {
      const paid = liveActuals[m]?.inventoryPO; if (paid != null) return paid;
      const v = poCashByMonth[m]; return (m < nowMonth && v) ? v : null;
    }
    if (key === "startingCash") { const v = startingCashByMonth[m]; return v == null ? null : v; }
    if (key === "endingCash") { const v = endingCashByMonth[m]; return v == null ? null : v; }
    if (key === "cashInflows") { const v = bankFlows.in[m]; return v ? Math.round(v) : null; }
    if (key === "cashOutflows") { const v = bankFlows.out[m]; return v ? Math.round(v) : null; }
    if (key === "netRevenue") {
      const la = liveActuals[m] || {}, ma = actuals[m] || {};
      const explicit = (actualsSource === "supabase" && la.netRevenue != null) ? la.netRevenue : ma.netRevenue;
      if (explicit != null) return Number(explicit) || 0;
      const g = actualForMonth(m, "grossRevenue");
      if (g == null) return null;
      return g - (actualForMonth(m, "discounts") || 0);
    }
    if (key === "otherIncome") { const v = (actuals[m] || {}).otherIncome; return v == null ? null : (Number(v) || 0); }
    const la = liveActuals[m] || {}, ma = actuals[m] || {};
    const ppl = committedActualFor(m, key);
    const base = (actualsSource === "supabase" && la[key] != null) ? la[key] : (ma[key] ?? null);
    if (base == null) return ppl ? ppl : null;
    return base + ppl;
  };
  const getActual = (key) => actualForMonth(selectedMonth, key);
  const autoBudgetFor = (m, key) => {
    if (key === "cac") return useGrowth ? (Number(growthFc[m]?.cac) || null) : null;
    const fixedOp = (key === "fixedOpex" && useGrowth && m >= nowMonth) ? (Number(growthFc[m]?.fixed_opex) || 0) : 0;
    const soft = 0;
    const rev = key === "grossRevenue" ? gfRevenueFor(m) : 0;
    const gAds = (useGrowth && key === "digitalAds" && m >= nowMonth) ? (Number(growthFc[m]?.ad_spend) || 0) : 0;
    const gInfl = (useGrowth && key === "influencerAffiliate" && m >= nowMonth) ? (Number(growthFc[m]?.mktg_spend) || 0) : 0;
    const scogs = gfCOGSFor(m, key);
    const invpo = (key === "inventoryPO" && m >= nowMonth)
      ? (useGrowth ? (Number(growthFc[m]?.production_cash) || 0) : (poCashByMonth[m] || 0) + (plannedCashByMonth[m] || 0))
      : 0;
    const merch = key === "merchantFees" ? merchantFeesFor(m) : 0;
    const ret = key === "returnsAllowance" ? returnsAllowanceFor(m) : 0;
    const tpl = key === "threePL" ? threePLFor(m) : 0;
    const d2cShip = key === "outboundShipping" ? d2cShipFor(m) : 0;
    const ins = 0;
    const shrink = (key === "shrinkage" && useGrowth) ? (Number(growthFc[m]?.shrinkage) || 0) : 0;
    const conting = (key === "contingency" && useGrowth) ? (Number(growthFc[m]?.contingency) || 0) : 0;
    const total = fixedOp + soft + rev + scogs + invpo + merch + ret + tpl + d2cShip + ins + shrink + conting + gAds + gInfl + eventForecastFor(m, key) + committedForecastFor(m, key) + channelForecastFor(m, key);
    return (total > 0 || key === "__software") ? Math.round(total) : null;
  };
  const derivedBudgetTotal = (m, key) => {
    const g = (k) => budgetFor(m, k) || 0;
    let v;
    switch (key) {
      case "netRevenue": v = g("grossRevenue") - g("discounts"); break;
      case "totalCOGS": v = g("dtcCOGS") + g("wholesaleCOGS") + g("inboundFreight") + g("merchantFees") + g("returnsAllowance") + g("shrinkage"); break;
      case "totalGTM": v = g("digitalAds") + g("contentCreative") + g("influencerAffiliate") + g("events") + g("pr") + g("retail") + g("swim"); break;
      case "grossMarginDollar": v = g("netRevenue") - g("totalCOGS"); break;
      case "contributionMargin": v = g("netRevenue") - g("totalCOGS") - g("totalGTM"); break;
      case "totalOPEX": v = g("totalCOGS") + g("totalGTM") + g("fixedOpex") + g("rd") + g("gaTotal") + g("__software") + g("insurance") + g("threePL") + g("outboundShipping") + g("contingency") + g("execPayroll") + g("marketingPayroll") + g("gaPayroll") + g("opsPayroll"); break;
      case "totalDTCOrders": v = g("paidOrders") + g("organicOrders") + g("referralOrders") + gfOrdersFor(m); break;
      case "consideration": { const f = finInflowsCommitted[m]; if (!f) return undefined; v = f; break; }
      case "cashInflows": v = inflowsFor(m, "budget"); break;
      case "cashOutflows": v = outflowsFor(m, "budget"); break;
      case "startingCash": { const s = budgetStartingCashByMonth[m]; return s == null ? null : s; }
      case "endingCash": { const e = budgetEndingCashByMonth[m]; return e == null ? null : e; }
      default: return undefined;
    }
    return v ? Math.round(v) : null;
  };
  const budgetFor = (m, key) => {
    const manual = manualBudget[m]?.[key];
    if (!AUTO_FED_KEYS.has(key) && manual != null && manual !== "") return Number(manual) || 0;
    const derived = derivedBudgetTotal(m, key);
    if (derived !== undefined) return derived;
    return autoBudgetFor(m, key);
  };

  const INFLOW_KEYS = ["netRevenue", "consideration", "otherIncome"];
  const ACTUAL_INFLOW_KEYS = ["netRevenue", "otherIncome"];
  const OUTFLOW_KEYS = [
    "merchantFees", "returnsAllowance", "outboundShipping", "threePL",
    "digitalAds", "contentCreative", "influencerAffiliate", "events", "pr", "retail", "swim",
    "fixedOpex", "gaTotal", "__software", "insurance", "contingency",
    "execPayroll", "marketingPayroll", "gaPayroll", "opsPayroll",
    "shrinkage",
    "inventoryPO",
  ];
  const flowVal = (m, which, k) => {
    if (which === "budget") return budgetFor(m, k) || 0;
    if (which === "actual") return actualForMonth(m, k) || 0;
    return (actualForMonth(m, k) ?? budgetFor(m, k) ?? 0) || 0;
  };
  const flowSum = (m, which, keys) => keys.reduce((s, k) => s + flowVal(m, which, k), 0);
  const BURN_INFLOW_KEYS = ["consideration", "otherIncome"];
  const wsLag = Math.max(0, Math.round((Number(wsTermsDays) || 0) / 30));
  const wsRevFc = (m) => (gfWholesale ? (Number(growthFc[m]?.wholesale_revenue) || 0) : 0);
  const arTimingAdj = (m) => (wsLag > 0 ? wsRevFc(m - wsLag) - wsRevFc(m) : 0);
  const inflowsFor = (m, which) =>
    which === "burn" ? flowSum(m, "budget", BURN_INFLOW_KEYS)
    : flowSum(m, which, which === "actual" ? ACTUAL_INFLOW_KEYS : INFLOW_KEYS) + (which === "budget" ? arTimingAdj(m) : 0)
      + (which === "actual" ? (founderPaidByMonth[m] || 0) : 0);
  const ACTUAL_OUTFLOW_KEYS = OUTFLOW_KEYS.filter((k) => k !== "__software");
  const outflowsFor = (m, which) => flowSum(m, which === "burn" ? "budget" : which, which === "actual" ? ACTUAL_OUTFLOW_KEYS : OUTFLOW_KEYS);

  const rollCash = (which) => {
    let anchor = null;
    for (let m = 36; m >= 1; m--) { if (cashOnHand[m] != null) { anchor = m; break; } }
    if (anchor == null) anchor = 1;
    if (which === "budget" && forecastSource === "growth" && growthStartCash != null) {
      const open = forecastOpen && forecastOpen.month > growthStartMonth ? forecastOpen : null;
      return rollForward({
        fromMonth: open ? open.month : growthStartMonth, toMonth: 36,
        startBalance: open ? open.balance : growthStartCash,
        anchorAt: () => null,
        netFlowFor: (m) => inflowsFor(m, which) - outflowsFor(m, which),
      });
    }
    return rollForward({
      fromMonth: anchor, toMonth: 36,
      startBalance: cashOnHand[anchor] != null ? Number(cashOnHand[anchor]) : 0,
      anchorAt: (m) => (cashOnHand[m] != null ? Number(cashOnHand[m]) : null),
      netFlowFor: (m) => (which === "actual"
        ? (bankFlows.net[m] || 0) + (cashOnHand[m] != null ? (bankFlows.preReading[m] || 0) : 0)
        : inflowsFor(m, which) - outflowsFor(m, which)),
    });
  };
  const actualRoll = useMemo(() => rollCash("actual"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cashOnHand, actuals, liveActuals, founderPaidByMonth, committedByMonth, poCashByMonth, nowMonth, swRunRate, preReadingByMonth, bankFlows]);
  const budgetRoll = useMemo(() => rollCash("budget"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cashOnHand, manualBudget, revForecast, poCashByMonth, plannedCashByMonth, nowMonth, swRunRate, insuranceMonthly, channelOrdersByMonth, growthFc, forecastSource, growthStartCash, growthStartMonth, wsTermsDays, forecastOpen]);
  const burnRoll = useMemo(() => rollCash("burn"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cashOnHand, manualBudget, poCashByMonth, plannedCashByMonth, nowMonth, swRunRate, insuranceMonthly, channelOrdersByMonth]);
  const endingCashByMonth = actualRoll.end, startingCashByMonth = actualRoll.start;
  const budgetEndingCashByMonth = budgetRoll.end, budgetStartingCashByMonth = budgetRoll.start;
  const burnStartingCashByMonth = burnRoll.start, burnEndingCashByMonth = burnRoll.end;
  const budgetCashByMonth = useMemo(() => {
    const out = {};
    for (let m = 1; m <= 36; m++) {
      out[m] = {
        net: Math.round(inflowsFor(m, "budget") - outflowsFor(m, "budget")),
        cash: budgetEndingCashByMonth[m] != null ? Math.round(budgetEndingCashByMonth[m]) : null,
      };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budgetEndingCashByMonth, growthFc, wsTermsDays, nowMonth]);
  const handleGeProjection = useCallback((rows, meta) => {
    setGrowthFc((prev) => {
      const next = { ...prev };
      (rows || []).forEach((r) => { next[r.model_month] = { ...(prev[r.model_month] || {}), ...r }; });
      return next;
    });
    if (meta && meta.wsTermsDays != null) setWsTermsDays(Number(meta.wsTermsDays));
  }, []);
  const setBudgetValue = (key, val) => {
    dirty.current = true;
    const cleaned = cleanNum(val);
    const n = parseFloat(cleaned);
    setManualBudget(prev => {
      const month = { ...(prev[selectedMonth] || {}) };
      month[key] = (cleaned === "" || isNaN(n)) ? null : n;
      return { ...prev, [selectedMonth]: month };
    });
  };
  const ytdStart = (m) => Math.floor((m - 1) / 12) * 12 + 1;
  const softwareYTD = (upto) => Object.keys(softwareActualByMonth)
    .reduce((s, k) => (Number(k) >= ytdStart(upto) && Number(k) <= upto ? s + softwareActualByMonth[k] : s), 0);
  const isLiveActual = (key) => actualsSource === "supabase" && monthLiveActuals[key] != null;

  const ytdBudget = useMemo(() => {
    const ytd = {};
    const keys = Object.keys(FORECAST[1] || {});
    for (const k of keys) {
      ytd[k] = 0;
      for (let m = ytdStart(selectedMonth); m <= selectedMonth; m++) ytd[k] += FORECAST[m]?.[k] || 0;
    }
    return ytd;
  }, [selectedMonth]);

  const ytdActual = useMemo(() => {
    const ytd = {};
    const keys = Object.keys(FORECAST[1] || {});
    for (const k of keys) {
      ytd[k] = 0;
      for (let m = ytdStart(selectedMonth); m <= selectedMonth; m++) {
        const live = liveActuals[m]?.[k];
        const man = actuals[m]?.[k];
        ytd[k] += (live != null ? live : (man != null ? man : 0)) + committedActualFor(m, k);
      }
    }
    return ytd;
  }, [selectedMonth, actuals, liveActuals, committedByMonth]);

  const signals = useMemo(() => {
    const s = [];
    const f = forecast;
    const a = monthActuals;

    const monthName = (m) => `${MONTHS[(m - 1) % 12]?.short || "?"} ${2026 + Math.floor((m - 1) / 12)}`;
    const howFar = (m) => (m === nowMonth ? "this month" : `${m - nowMonth} mo out`);
    let firstNeg = null, critStart = null, comfortStart = null;
    for (let m = nowMonth; m <= 36; m++) {
      const bal = budgetEndingCashByMonth[m];
      if (bal == null) continue;
      if (firstNeg == null && bal < 0) firstNeg = m;
      critStart = bal < 30000 ? (critStart ?? m) : null;
      comfortStart = bal < 75000 ? (comfortStart ?? m) : null;
    }
    if (firstNeg != null)
      s.push({ severity: "critical", icon: "🔴", msg: `Projected cash goes NEGATIVE in ${monthName(firstNeg)} (${howFar(firstNeg)}). Raise or cut planned spend now.`, category: "cash" });
    else if (critStart != null)
      s.push({ severity: "critical", icon: "🔴", msg: `Projected cash stays below the $30K critical floor from ${monthName(critStart)} (${howFar(critStart)}) on. Raise or cut planned spend.`, category: "cash" });
    else if (comfortStart != null)
      s.push({ severity: "warning", icon: "🟡", msg: `Projected cash stays below the $75K comfort floor from ${monthName(comfortStart)} (${howFar(comfortStart)}). Tighten non-essential GTM.`, category: "cash" });

    if (a.roas != null && a.roas < 2.0 && (a.digitalAds ?? f.digitalAds) >= f.digitalAds * 0.9)
      s.push({ severity: "warning", icon: "🟡", msg: "RoAS below 2.0× with spend on budget — CVR may have dropped. Audit landing page before restoring spend.", category: "efficiency" });

    if (a.totalDTCOrders != null && a.totalDTCOrders > f.totalDTCOrders * 1.15 && (a.totalGTM ?? f.totalGTM) < f.totalGTM * 0.9)
      s.push({ severity: "positive", icon: "🟢", msg: "Orders outperforming +15% with GTM under budget — organic is working. Find what's driving it and double down.", category: "growth" });

    if (a.grossMarginPct != null && a.grossMarginPct < f.grossMarginPct - 5)
      s.push({ severity: "warning", icon: "🟡", msg: `GM% dropped ${(f.grossMarginPct - a.grossMarginPct).toFixed(1)}pts below forecast. Check COGS for pricing drift or freight spikes.`, category: "margin" });

    if (a.totalGTM != null && a.totalGTM > f.totalGTM * 1.2)
      s.push({ severity: "warning", icon: "🟡", msg: "GTM spend 20%+ over budget. Review which channels are pulling weight — cut what isn't.", category: "spend" });

    if (a.organicOrders != null && a.organicOrders > f.organicOrders * 1.3)
      s.push({ severity: "positive", icon: "🟢", msg: "Organic orders surging +30%. SEO or word-of-mouth kicking in — capture the signal.", category: "growth" });

    if (s.length === 0 && selectedMonth >= 6)
      s.push({ severity: "neutral", icon: "○", msg: "Enter actuals to generate decision signals.", category: "info" });
    if (selectedMonth < 6)
      s.push({ severity: "neutral", icon: "○", msg: "Pre-launch. Sales start M6 (June 2026).", category: "info" });

    return s;
  }, [forecast, monthActuals, selectedMonth, budgetEndingCashByMonth, nowMonth]);

  usePublishSnapshot("budget", (() => {
    const r0 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n)));
    let cashAnchor = null;
    for (let m = nowMonth; m >= 1; m--) if (cashOnHand[m] != null) { cashAnchor = m; break; }
    const currentCash = cashAnchor != null ? Number(cashOnHand[cashAnchor]) : (budgetStartingCashByMonth[nowMonth] ?? null);
    let minCash = null, minCashMonth = null;
    for (let m = nowMonth; m <= 36; m++) {
      const b = budgetEndingCashByMonth[m];
      if (b == null) continue;
      if (minCash == null || b < minCash) { minCash = b; minCashMonth = m; }
    }
    const monthName = (m) => (m == null ? null : `${MONTHS[(m - 1) % 12]?.short || "?"} ${2026 + Math.floor((m - 1) / 12)}`);
    return {
      screen: "Budget / Cash Cockpit (TenPlus OS)",
      now_month: nowMonth,
      now_month_label: monthName(nowMonth),
      selected_month_label: monthName(selectedMonth),
      current_cash: r0(currentCash),
      projected_end_cash_this_month: r0(budgetEndingCashByMonth[nowMonth]),
      lowest_projected_cash: r0(minCash),
      lowest_projected_cash_month: monthName(minCashMonth),
      forecast_source: useGrowth ? "growth-engine" : "off",
      alerts: (signals || []).filter((x) => x.severity !== "neutral").map((x) => `${x.severity}: ${x.msg}`),
    };
  })());

  const sectionHeader = {
    fontFamily: FONT.body, fontSize: 17, fontWeight: 800, color: B.bone, marginBottom: 12, marginTop: 28,
  };

  const cardStyle = {
    background: B.surface, borderRadius: 16, boxShadow: C.shadow,
    border: `1px solid ${B.border}`, padding: "18px 20px",
  };

  const inputStyle = {
    background: C.inset, border: `1px solid ${B.border}`, borderRadius: 8,
    color: B.bone, fontFamily: FONT.mono, fontSize: 13.5,
    padding: "6px 10px", width: "100%", outline: "none", boxSizing: "border-box",
  };

  const thStyle = {
    fontFamily: FONT.body, fontSize: 12, fontWeight: 500, color: B.muted,
    padding: "8px 12px",
    textAlign: "right", borderBottom: `1px solid ${B.border}`,
  };

  const renderFoundersCircle = () => {
    const fc = FOUNDERS_CIRCLE;
    const stages = fc.funnel;
    const tempColor = { cold: B.teal, warm: B.gold, hot: B.rose };
    const taper = { TOF: "100%", MOF: "72%", BOF: "48%" };
    const a = (tier) => fcActual[tier] || { spend: 0, conv: 0 };
    const setStage = (tier, field, val) => setFcActual(p => ({ ...p, [tier]: { ...a(tier), [field]: val } }));
    const totalConv = stages.reduce((sum, st) => sum + (Number(a(st.tier).conv) || 0), 0);
    const totalSpend = stages.reduce((sum, st) => sum + (Number(a(st.tier).spend) || 0), 0);
    const revenue = totalConv * fc.pricePerSpot;
    const cac = totalConv > 0 ? Math.round(totalSpend / totalConv) : null;
    const fillPct = Math.min((totalConv / fc.spotsTarget) * 100, 100);
    const cacStatus = cac == null ? { label: "Enter data", color: B.muted }
      : cac < fc.gate.cacLow ? { label: "On track", color: B.teal }
      : cac < fc.gate.cacHigh ? { label: "Watch — in truncate band", color: B.gold }
      : { label: "Truncate review", color: B.rose };
    const inTruncate = cac != null && cac >= fc.gate.cacLow;
    const tile = (label, value, sub, color) => (
      <div style={{ ...cardStyle, flex: 1 }}>
        <div style={{ fontFamily: FONT.body, fontSize: 12, fontWeight: 500, color: B.muted }}>{label}</div>
        <div style={{ fontFamily: FONT.display, fontSize: 26, fontWeight: 600, color: color || B.bone, marginTop: 4 }}>{value}</div>
        {sub && <div style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginTop: 2 }}>{sub}</div>}
      </div>
    );
    const miniInput = { ...inputStyle, padding: "4px 8px", fontSize: 13, width: 64, display: "inline-block" };
    return (
      <div style={{ fontFamily: FONT.body }}>
        <MoreInfo style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginBottom: 16, padding: "6px 10px", border: `1px dashed ${B.border}`, borderRadius: 4 }}>
          UX skeleton · per-stage spend + conversions are manual now, fed live from Meta at roadmap step 3
        </MoreInfo>

        <div style={{ display: "flex", gap: 12, marginBottom: 8 }}>
          {tile("Spots", `${totalConv} / ${fc.spotsTarget}`, "then the list closes")}
          {tile("Revenue", `$${revenue.toLocaleString()}`, `of $${fc.revenueTarget.toLocaleString()} target`)}
          {tile("Blended CAC", cac == null ? "—" : `$${cac}`, cacStatus.label, cacStatus.color)}
        </div>
        <div style={{ height: 10, background: B.ink, borderRadius: 5, overflow: "hidden", border: `1px solid ${B.border}`, margin: "8px 0 24px" }}>
          <div style={{ height: "100%", width: `${fillPct}%`, background: B.rose, transition: "width 0.3s" }} />
        </div>

        <div style={sectionHeader}>CAC vs Truncate Gate</div>
        <div style={{ ...cardStyle, marginBottom: 8 }}>
          <div style={{ position: "relative", height: 16, borderRadius: 8, marginBottom: 8, background: `linear-gradient(to right, ${B.teal} 0%, ${B.teal} 40%, ${B.gold} 40%, ${B.gold} 80%, ${B.red} 80%, ${B.red} 100%)` }}>
            {cac != null && <div style={{ position: "absolute", top: -4, left: `${Math.min(cac / 500 * 100, 100)}%`, transform: "translateX(-50%)", width: 3, height: 24, background: B.bone, borderRadius: 2 }} />}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: FONT.mono, fontSize: 12, color: B.muted }}>
            <span>$0</span><span>$200</span><span>$400 · truncate</span><span>$500</span>
          </div>
        </div>
        <div style={{ ...cardStyle, marginBottom: 24, borderColor: inTruncate ? B.rose + "80" : B.border, background: inTruncate ? B.rose + "12" : B.surface }}>
          <div style={{ fontFamily: FONT.display, fontSize: 14, fontWeight: 600, color: inTruncate ? B.rose : B.teal }}>
            {inTruncate ? "⚠ Truncate review" : "✓ Within target"}
          </div>
          <div style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.muted, marginTop: 4 }}>
            {cac == null ? `Gate fires when blended CAC reaches $${fc.gate.cacLow}–$${fc.gate.cacHigh} after ${fc.gate.reviewAfterDays} days.`
              : inTruncate ? `Blended CAC is $${cac} — inside the $${fc.gate.cacLow}–$${fc.gate.cacHigh} band. End Campaign 1 and pick a branch, or justify continuing.`
              : `Blended CAC is $${cac}, under the $${fc.gate.cacLow} review threshold. Keep going.`}
          </div>
        </div>

        <div style={sectionHeader}>Funnel — per-stage performance vs target</div>
        <div style={{ ...cardStyle, marginBottom: 24 }}>
          {stages.map(s2 => {
            const conv = Number(a(s2.tier).conv) || 0;
            const spend = Number(a(s2.tier).spend) || 0;
            const sCac = conv > 0 ? Math.round(spend / conv) : null;
            const targetSpend = s2.targetConversions * s2.targetCAC;
            const convPct = Math.min((conv / s2.targetConversions) * 100, 100);
            const cacOk = sCac == null ? null : sCac <= s2.targetCAC;
            return (
              <div key={s2.tier} style={{ marginBottom: 16, paddingBottom: 14, borderBottom: `1px solid ${B.border}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ width: "44%", flexShrink: 0 }}>
                  <div style={{ width: taper[s2.tier], height: 56, borderRadius: 6, position: "relative", overflow: "hidden", border: `1px solid ${tempColor[s2.temp]}55`, borderLeft: `3px solid ${tempColor[s2.temp]}`, background: B.ink }}>
                    <div style={{ position: "absolute", inset: 0, width: `${convPct}%`, background: tempColor[s2.temp] + "26" }} />
                    <div style={{ position: "relative", padding: "8px 12px" }}>
                      <div style={{ fontFamily: FONT.display, fontSize: 14.5, fontWeight: 600, color: B.bone }}>{s2.tier} · {s2.temp}</div>
                      <div style={{ fontFamily: FONT.mono, fontSize: 13, color: B.muted }}>{conv} / {s2.targetConversions} conversions</div>
                    </div>
                  </div>
                </div>
                <div style={{ flex: 1, display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontFamily: FONT.body, fontSize: 12, color: B.muted, marginBottom: 3 }}>Spend</div>
                    <input type="number" value={a(s2.tier).spend} onChange={e => setStage(s2.tier, "spend", e.target.value)} style={miniInput} />
                    <span style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginLeft: 6 }}>/ ${targetSpend.toLocaleString()}</span>
                  </div>
                  <div>
                    <div style={{ fontFamily: FONT.body, fontSize: 12, color: B.muted, marginBottom: 3 }}>Conversions</div>
                    <input type="number" value={a(s2.tier).conv} onChange={e => setStage(s2.tier, "conv", e.target.value)} style={miniInput} />
                    <span style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginLeft: 6 }}>/ {s2.targetConversions}</span>
                  </div>
                  <div>
                    <div style={{ fontFamily: FONT.body, fontSize: 12, color: B.muted, marginBottom: 3 }}>CAC</div>
                    <span style={{ fontFamily: FONT.display, fontSize: 18, fontWeight: 600, color: cacOk == null ? B.muted : cacOk ? B.teal : B.rose }}>{sCac == null ? "—" : `$${sCac}`}</span>
                    <span style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginLeft: 6 }}>vs ${s2.targetCAC}</span>
                  </div>
                </div>
                </div>
                <div style={{ fontFamily: FONT.body, fontSize: 13, color: B.muted, marginTop: 8, lineHeight: 1.5 }}>
                  <span style={{ color: B.bone, fontWeight: 600 }}>{s2.audience}</span> — {s2.message}
                </div>
              </div>
            );
          })}
        </div>

        <button onClick={() => setShowPlaybook(v => !v)} style={{ fontFamily: FONT.mono, fontSize: 12, color: B.gold, background: "transparent", border: `1px solid ${B.border}`, borderRadius: 5, padding: "6px 12px", cursor: "pointer", marginBottom: 12 }}>
          {showPlaybook ? "▾" : "▸"} Funnel playbook — goals · formats · spend logic
        </button>
        {showPlaybook && (
          <div style={{ ...cardStyle, marginBottom: 24 }}>
            {stages.map(s2 => (
              <div key={s2.tier} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: `1px solid ${B.border}` }}>
                <div style={{ fontFamily: FONT.display, fontSize: 14.5, fontWeight: 600, color: tempColor[s2.temp] }}>{s2.tier} · {s2.temp}</div>
                <div style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.bone, marginTop: 4 }}><span style={{ color: B.muted }}>Goal: </span>{s2.goal}</div>
                <div style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.bone, marginTop: 2 }}><span style={{ color: B.muted }}>Format: </span>{s2.format}</div>
                <div style={{ fontFamily: FONT.mono, fontSize: 12, color: B.muted, marginTop: 4 }}>Target: {s2.targetConversions} spots @ ${s2.targetCAC} → ${(s2.targetConversions * s2.targetCAC).toLocaleString()} budget</div>
              </div>
            ))}
            <MoreInfo style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.muted, lineHeight: 1.6, marginTop: 4 }}>
              <strong style={{ color: B.gold }}>Why TOF dominates the budget:</strong> top-of-funnel is the only stage that builds the audience pool the other two retarget from. If TOF is weak, MOF and BOF have nothing to convert — so spend almost everything getting the top right; the rest is mostly automated nurture working on what TOF produces.
            </MoreInfo>
          </div>
        )}

        <div style={sectionHeader}>After the gate — pick a branch</div>
        <div style={{ display: "flex", gap: 12 }}>
          {["A", "B"].map(k => (
            <div key={k} style={{ ...cardStyle, flex: 1, opacity: 0.85 }}>
              <div style={{ fontFamily: FONT.display, fontSize: 14.5, fontWeight: 600, color: B.bone }}>Branch {k} · {fc.branches[k].label}</div>
              <MoreInfo style={{ fontFamily: FONT.body, fontSize: 13, color: B.muted, marginTop: 4 }}>{fc.branches[k].note}</MoreInfo>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const pillBtn = (active) => ({
    padding: "5px 14px", borderRadius: 4,
    border: `1px solid ${active ? B.rose + "60" : B.border}`,
    background: active ? B.rose + "14" : "transparent",
    color: active ? B.rose : B.muted,
    fontFamily: FONT.body, fontSize: 13, fontWeight: 500, cursor: "pointer",
  });

  const subTabStyle = (active) => ({
    padding: "10px 18px",
    background: "transparent",
    border: "none",
    borderBottom: `2px solid ${active ? B.rose : "transparent"}`,
    marginBottom: -1,
    color: active ? B.bone : B.muted,
    fontFamily: FONT.body,
    fontSize: 13.5,
    fontWeight: active ? 600 : 500,
    cursor: "pointer",
    transition: "color 0.15s, border-color 0.15s",
  });

  function FinRow({ label, fKey, isCurrency = true, isRatio = false, isHeader = false, indent = 0 }) {
    const isSoftware = fKey === "__software";
    const actualVal = getActual(fKey);
    const hasActual = actualVal !== null;
    const isLive = isLiveActual(fKey);
    const budgetVal = budgetFor(selectedMonth, fKey);
    const hasBudget = budgetVal != null;
    const budgetEditable = isCurrency && !isRatio && !isHeader && !isSoftware && !AUTO_FED_KEYS.has(fKey);
    const manualB = manualBudget[selectedMonth]?.[fKey];
    const autoB = autoBudgetFor(selectedMonth, fKey);
    const ytdA = isSoftware ? softwareYTD(selectedMonth) : (ytdActual[fKey] ?? 0);
    const ytdB = (() => {
      if (!isCurrency || isRatio || fKey === "endingCash" || fKey === "startingCash") return null;
      let sum = 0, has = false;
      for (let m = ytdStart(selectedMonth); m <= selectedMonth; m++) { const b = budgetFor(m, fKey); if (b != null) { sum += b; has = true; } }
      return has ? sum : null;
    })();

    const varDollar = (hasBudget && hasActual) ? actualVal - budgetVal : null;
    const goodUp = GOOD_WHEN_UP.has(fKey);
    const varGood = varDollar == null ? null : (goodUp ? varDollar >= 0 : varDollar <= 0);
    const varColor = varDollar == null ? B.muted : (varGood ? B.green : B.red);
    const overPct = (hasBudget && budgetVal) ? ((actualVal - budgetVal) / Math.abs(budgetVal)) * 100 : null;
    const pill = (hasBudget && hasActual) ? statusPill(goodUp ? overPct : Math.max(0, overPct ?? 0), B) : null;

    const detail = (liveDetail[selectedMonth] || {})[fKey] || [];
    const canExpand = isSoftware ? (swRunRate.recurring.length > 0 || swRunRate.stale.length > 0) : detail.length > 0;
    const isExpanded = expandedRows.has(fKey);
    const toggle = () => setExpandedRows((prev) => {
      const next = new Set(prev);
      next.has(fKey) ? next.delete(fKey) : next.add(fKey);
      return next;
    });
    const byCat = {};
    detail.forEach((t) => { byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
    const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

    const fmtVal = (v) => isRatio ? `${(v ?? 0).toFixed(2)}x` : isCurrency ? fmt$(v) : fmtNum(v);

    const bufKey = (col) => `${selectedMonth}:${col}:${fKey}`;
    const bufValue = (col, canonical) => { const k = bufKey(col); return editBuf[k] !== undefined ? editBuf[k] : canonical; };
    const bufOnChange = (col, commit) => (e) => { const c = cleanNum(e.target.value); setEditBuf(prev => ({ ...prev, [bufKey(col)]: c })); commit(fKey, c); };
    const bufOnBlur = (col) => () => setEditBuf(prev => { const n = { ...prev }; delete n[bufKey(col)]; return n; });

    return (
      <>
      <tr style={{ borderBottom: `1px solid ${isHeader ? B.borderBright : B.border}` }}>
        <td onClick={canExpand ? toggle : undefined}
          style={{ padding: "9px 12px", paddingLeft: 12 + indent * 16, fontFamily: FONT.body, fontSize: isHeader ? 12 : 11, fontWeight: isHeader ? 600 : 400, color: isHeader ? B.bone : B.mutedLight, textAlign: "left", whiteSpace: "nowrap", cursor: canExpand ? "pointer" : "default" }}>
          {canExpand && <span style={{ display: "inline-block", width: 12, color: B.teal, fontSize: 12 }}>{isExpanded ? "▾" : "▸"}</span>}
          {label}
          {isSoftware && <span title="Forward run-rate from recurring software receipts" style={{ fontSize: 12, fontWeight: 700, color: B.amethyst, background: B.amethyst + "20", padding: "1px 5px", borderRadius: 3, marginLeft: 6 }}>RUN-RATE</span>}
          {!isSoftware && canExpand && <span style={{ color: B.muted, fontSize: 12, marginLeft: 6 }}>({detail.length})</span>}
        </td>
        <td style={{ padding: "6px 8px", textAlign: "right" }}>
          {budgetEditable ? (
            <input type="text" inputMode="decimal"
              value={bufValue("b", manualB != null ? String(manualB) : (autoB != null ? String(autoB) : ""))}
              placeholder="—"
              onChange={bufOnChange("b", setBudgetValue)}
              onBlur={bufOnBlur("b")}
              title={autoB != null ? "Auto-forecast (scheduled events); type to override" : "Enter a forecast for this month"}
              style={{ ...inputStyle, textAlign: "right", width: 88, fontSize: 13, color: manualB != null ? B.amethyst : "#9B7BB8" }} />
          ) : (
            <span style={{ fontFamily: FONT.mono, fontSize: 13.5, color: hasBudget ? B.amethyst : B.muted }}>{hasBudget ? fmtVal(budgetVal) : "—"}</span>
          )}
        </td>
        <td style={{ padding: "6px 8px", textAlign: "right", width: 130 }}>
          {isSoftware ? (
            <span style={{ fontFamily: FONT.mono, fontSize: 13.5, color: hasActual ? B.bone : B.muted }}>{hasActual ? fmt$(actualVal) : "—"}</span>
          ) : isLive ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
              <span title="Pulled live from confirmed / booked expenses" style={{ fontSize: 12, fontWeight: 700, color: B.teal, background: B.teal + "20", padding: "1px 5px", borderRadius: 3 }}>✓ LIVE</span>
              <span style={{ fontFamily: FONT.mono, fontSize: 13.5, color: B.bone, minWidth: 70, textAlign: "right" }}>{fmt$(actualVal)}</span>
            </div>
          ) : (
            <span style={{ fontFamily: FONT.mono, fontSize: 13.5, color: hasActual ? B.bone : B.muted }}>{hasActual ? fmtVal(actualVal) : "—"}</span>
          )}
        </td>
        <td style={{ padding: "9px 12px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: varColor }}>{varDollar != null ? (varDollar >= 0 ? "+" : "") + fmtVal(varDollar) : "—"}</td>
        <td style={{ padding: "9px 12px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: varColor }}>{overPct != null && hasActual ? `${overPct >= 0 ? "+" : ""}${overPct.toFixed(0)}%` : "—"}</td>
        <td style={{ padding: "9px 8px", textAlign: "center" }}>
          {pill && <span style={{ fontSize: 12, fontWeight: 700, color: pill.color, background: pill.bg, padding: "2px 6px", borderRadius: 3, whiteSpace: "nowrap" }}>{pill.label}</span>}
        </td>
        <td style={{ padding: "9px 12px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: B.amethyst }}>{ytdB != null ? fmtVal(ytdB) : "—"}</td>
        <td style={{ padding: "9px 12px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: B.bone }}>{isCurrency && ytdA ? fmt$(ytdA) : "—"}</td>
      </tr>
      {isExpanded && isSoftware && (
        <>
          {swRunRate.recurring.map((v) => (
            <tr key={"sw" + v.canon} style={{ background: B.surface, borderBottom: `1px solid ${B.border}` }}>
              <td style={{ padding: "5px 12px", paddingLeft: 12 + indent * 16 + 28, fontFamily: FONT.body, fontSize: 12.5, color: B.muted, whiteSpace: "nowrap" }}>{v.vendor} <span style={{ color: B.muted, fontSize: 12 }}>· {v.monthsSeen} mo</span></td>
              <td style={{ padding: "5px 12px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight }}>{fmt$(Math.round(v.runRate))}</td>
              <td colSpan={6}></td>
            </tr>
          ))}
          {swRunRate.stale.length > 0 && (
            <tr style={{ background: B.surface, borderBottom: `1px solid ${B.border}` }}>
              <td colSpan={8} style={{ padding: "5px 12px", paddingLeft: 12 + indent * 16 + 28, fontFamily: FONT.body, fontSize: 12, color: B.amber, whiteSpace: "nowrap" }}>
                ⚠ Excluded (no charge in 2+ mo — confirm still active): {swRunRate.stale.map((v) => `${v.vendor} (${fmt$(Math.round(v.runRate))})`).join(", ")}
              </td>
            </tr>
          )}
        </>
      )}
      {isExpanded && !isSoftware && catRows.map(([cat, sum]) => (
        <tr key={fKey + cat} style={{ background: B.surface, borderBottom: `1px solid ${B.border}` }}>
          <td style={{ padding: "5px 12px", paddingLeft: 12 + indent * 16 + 28, fontFamily: FONT.body, fontSize: 12.5, color: B.muted, whiteSpace: "nowrap" }}>{cat}</td>
          <td style={{ padding: "5px 12px", textAlign: "right", color: B.muted }}>—</td>
          <td style={{ padding: "5px 8px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight }}>{fmt$(sum)}</td>
          <td colSpan={5}></td>
        </tr>
      ))}
      </>
    );
  }

  const summaryKeysOf = (sec) => sec.summaryKey ? [sec.summaryKey] : (sec.summaryKeys || []);
  const hasSummary = (sec) => summaryKeysOf(sec).length > 0;
  const sectionValAt = (sec, m, which) => {
    const keys = summaryKeysOf(sec);
    if (!keys.length) return null;
    const pick = (k) => which === "budget" ? budgetFor(m, k) : which === "actual" ? actualForMonth(m, k) : (actualForMonth(m, k) ?? budgetFor(m, k));
    let sum = 0, has = false;
    for (const k of keys) { const v = pick(k); if (v != null) { sum += v; has = true; } }
    return has ? sum : null;
  };

  function SectionRow({ sec, months = null }) {
    const label = sec.name;
    const collapsed = collapsedSections.has(label);
    const totalCols = months ? months.length + 1 : 8;
    const isCount = label === "Orders";
    const fmtT = (v) => (v == null ? "" : isCount ? fmtNum(v) : fmt$(v));
    const headStyle = { padding: months ? "14px 12px 5px" : "16px 12px 6px", fontFamily: FONT.display, fontSize: 13, fontWeight: 600, color: B.gold, borderBottom: `1px solid ${B.borderBright}`, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", ...(months ? { position: "sticky", left: 0, background: B.ink, zIndex: 2 } : {}) };
    const chevron = <span style={{ display: "inline-block", width: 14, color: B.gold, fontSize: 12 }}>{collapsed ? "▸" : "▾"}</span>;
    const cell = { padding: months ? "14px 8px 5px" : "16px 8px 6px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, fontWeight: 600, color: B.bone, borderBottom: `1px solid ${B.borderBright}` };

    if (!collapsed || !hasSummary(sec)) {
      return (
        <tr>
          <td colSpan={totalCols} onClick={() => toggleSection(label)} style={headStyle}>{chevron}{label}</td>
        </tr>
      );
    }
    if (months) {
      return (
        <tr>
          <td onClick={() => toggleSection(label)} style={headStyle}>{chevron}{label}</td>
          {months.map(m => {
            const v = sectionValAt(sec, m, "both");
            const forecast = v != null && sectionValAt(sec, m, "actual") == null;
            return <td key={m} style={{ ...cell, color: v == null ? B.muted : (forecast ? B.amethyst : B.bone), fontStyle: forecast ? "italic" : "normal" }}>{fmtT(v)}</td>;
          })}
        </tr>
      );
    }
    const ytd = (which) => {
      if (sec.summaryIsBalance) return sectionValAt(sec, selectedMonth, which);
      let s = 0, h = false; for (let m = ytdStart(selectedMonth); m <= selectedMonth; m++) { const v = sectionValAt(sec, m, which); if (v != null) { s += v; h = true; } } return h ? s : null;
    };
    return (
      <tr>
        <td onClick={() => toggleSection(label)} style={headStyle}>{chevron}{label}</td>
        <td style={{ ...cell, color: B.amethyst }}>{fmtT(sectionValAt(sec, selectedMonth, "budget"))}</td>
        <td style={{ ...cell, color: B.bone }}>{fmtT(sectionValAt(sec, selectedMonth, "actual"))}</td>
        <td colSpan={3} style={{ borderBottom: `1px solid ${B.borderBright}` }}></td>
        <td style={{ ...cell, color: B.amethyst }}>{fmtT(ytd("budget"))}</td>
        <td style={{ ...cell, color: B.bone }}>{fmtT(ytd("actual"))}</td>
      </tr>
    );
  }

  function GridRow({ label, fKey, isCurrency = true, isRatio = false, isHeader = false, indent = 0, months, nowM }) {
    const isSoftware = fKey === "__software";
    const goodUp = GOOD_WHEN_UP.has(fKey);
    const fmtVal = (v) => isRatio ? `${(v ?? 0).toFixed(2)}x` : isCurrency ? fmt$(v) : fmtNum(v);
    const vals = months.map((m) => {
      let v, forecast = false;
      if (fKey === "endingCash" || fKey === "startingCash") {
        const aMap = fKey === "endingCash" ? endingCashByMonth : startingCashByMonth;
        const bMap = fKey === "endingCash" ? budgetEndingCashByMonth : budgetStartingCashByMonth;
        if (m < nowM) { v = aMap[m] ?? null; }
        else { v = bMap[m] ?? null; forecast = true; }
        return { m, v, forecast };
      }
      v = actualForMonth(m, fKey);
      if (v == null && (isSoftware || m >= nowM)) { const b = budgetFor(m, fKey); if (b != null) { v = b; forecast = true; } }
      return { m, v, forecast };
    });
    return (
      <tr style={{ borderBottom: `1px solid ${isHeader ? B.borderBright : B.border}` }}>
        <td style={{ padding: "8px 12px", paddingLeft: 12 + indent * 16, fontFamily: FONT.body, fontSize: isHeader ? 12 : 11, fontWeight: isHeader ? 600 : 400, color: isHeader ? B.bone : B.mutedLight, textAlign: "left", whiteSpace: "nowrap", position: "sticky", left: 0, background: B.ink, zIndex: 1 }}>
          {label}
          {isSoftware && <span style={{ fontSize: 12, fontWeight: 700, color: B.amethyst, background: B.amethyst + "20", padding: "1px 5px", borderRadius: 3, marginLeft: 6 }}>RUN-RATE</span>}
        </td>
        {vals.map(({ m, v, forecast }, i) => {
          const prev = i > 0 ? vals[i - 1].v : null;
          const delta = (v != null && prev != null && prev !== 0) ? ((v - prev) / Math.abs(prev)) * 100 : null;
          const dColor = delta == null ? B.muted : ((goodUp ? delta >= 0 : delta <= 0) ? B.green : B.red);
          const isFuture = m > nowM;
          return (
            <td key={m} style={{ padding: "7px 10px", textAlign: "right", fontFamily: FONT.mono, fontSize: 13, color: v == null ? B.muted : (forecast ? B.amethyst : B.bone), fontStyle: forecast ? "italic" : "normal", whiteSpace: "nowrap" }}>
              {v == null ? "—" : fmtVal(v)}
              {delta != null && <span style={{ display: "block", fontSize: 12, color: dColor }}>{delta >= 0 ? "▲" : "▼"}{Math.abs(delta).toFixed(0)}%</span>}
            </td>
          );
        })}
      </tr>
    );
  }

  const burnAndRunway = (fromMonthArg) => {
    const selectedMonth = fromMonthArg;
    const burnByMonth = [];
    for (let mm = 1; mm <= 36; mm++) {
      const la = liveActuals[mm] || {};
      const ma = actuals[mm] || {};
      const v = (k) => (Number(la[k] ?? ma[k] ?? 0) || 0) + committedActualFor(mm, k);
      const expenses = v("totalCOGS") + v("totalGTM") + v("gaTotal") + v("threePL")
        + v("execPayroll") + v("marketingPayroll") + v("gaPayroll") + v("opsPayroll");
      const netRev = Number(la.netRevenue ?? ma.netRevenue ?? la.grossRevenue ?? ma.grossRevenue ?? 0) || 0;
      const otherIncome = Number(ma.otherIncome) || 0;
      const income = netRev + otherIncome;
      if (expenses > 0 || income > 0) burnByMonth.push(expenses - income);
    }
    const trailingBurn = burnByMonth.slice(-3);
    const hasBurnData = trailingBurn.length > 0;
    const avgBurn = hasBurnData ? trailingBurn.reduce((s, x) => s + x, 0) / trailingBurn.length : 0;
    const monthlyBurn = avgBurn > 0 ? avgBurn : 0;
    const rollMonths = Object.keys(burnStartingCashByMonth).map(Number).filter(n => !isNaN(n)).sort((a, b) => a - b);
    const runwayMonths = (() => {
      if (!rollMonths.length) return null;
      const from = Math.max(selectedMonth, rollMonths[0]);
      const start0 = burnStartingCashByMonth[from];
      if (start0 == null) return null;
      if (start0 <= 0) return 0;
      let months = 0;
      for (let m = from; m <= 36; m++) {
        const start = burnStartingCashByMonth[m], end = burnEndingCashByMonth[m];
        if (end == null) break;
        if (end <= 0) { const drop = (start ?? 0) - end; return months + (drop > 0 ? Math.max(0, Math.min(1, (start ?? 0) / drop)) : 0); }
        months += 1;
      }
      return null;
    })();
    return { hasBurnData, monthlyBurn, runwayMonths };
  };

  const cashPulse = cashPulsePayload({
    nowMonth, cashNow: endingCashByMonth[nowMonth], runway: burnAndRunway(nowMonth),
    actualEnd: endingCashByMonth, planEnd: budgetEndingCashByMonth,
    forecastSource: useGrowth ? "growth-engine" : "budget",
  });
  useDeckMetrics(supabase, "cash_pulse", cashPulse, { enabled: actualsReady && loaded.current, delay: 8000 });

  function renderFinancialOps() {
    let cashAnchorMonth = null;
    for (let m = selectedMonth; m >= 1; m--) { if (cashOnHand[m] != null) { cashAnchorMonth = m; break; } }
    const cashVal = endingCashByMonth[selectedMonth] != null ? endingCashByMonth[selectedMonth]
      : (cashAnchorMonth != null ? (Number(cashOnHand[cashAnchorMonth]) || 0) : 0);
    const cashProjected = budgetEndingCashByMonth[selectedMonth] != null ? budgetEndingCashByMonth[selectedMonth] : cashVal;
    const consideration = budgetFor(selectedMonth, "consideration") || 0;
    const cashIsCarried = cashAnchorMonth != null && cashAnchorMonth !== selectedMonth;
    const cashPct = Math.min(Math.max(cashVal / 250000, 0), 1);
    const cashColor = cashVal < 30000 ? B.red : cashVal < 75000 ? B.gold : B.green;

    const bud = (k) => budgetFor(selectedMonth, k) || 0;
    const budgetRevenue = bud("grossRevenue");
    const budgetExpenses = bud("totalCOGS") + bud("totalGTM") + bud("gaTotal") + bud("__software") + bud("insurance") + bud("threePL") + bud("outboundShipping")
      + bud("execPayroll") + bud("marketingPayroll") + bud("gaPayroll") + bud("opsPayroll");
    const budgetBurn = Math.max(0, budgetExpenses - budgetRevenue);
    const cashProjPct = Math.min(Math.max(cashProjected / 250000, 0), 1);
    const cashProjColor = cashProjected < 30000 ? B.red : cashProjected < 75000 ? B.gold : B.green;

    const f = forecast;
    const a = monthActuals;
    const live = USE_LIVE_SHOPIFY ? (shopifyMetrics[selectedMonth] || null) : null;
    const liveMap = {
      grossRevenue: live?.gross_revenue,
      netRevenue: live?.net_revenue,
      discounts: live?.discounts,
      totalDTCOrders: live?.total_orders,
    };
    const pick = (k) => liveMap[k] ?? a[k] ?? 0;

    const grossRev = pick("grossRevenue");
    const netRev = pick("netRevenue");
    const totalCOGS = pick("totalCOGS");
    const totalGTM = pick("totalGTM");
    const totalOrders = pick("totalDTCOrders");
    const { hasBurnData, monthlyBurn, runwayMonths } = burnAndRunway(selectedMonth);
    const mer = totalGTM > 0 ? grossRev / totalGTM : 0;
    const ltvCac = a.ltvCacRatio ?? 0;
    const contribPerOrder = totalOrders > 0 ? (netRev - totalCOGS) / totalOrders : 0;
    const aov = totalOrders > 0 ? grossRev / totalOrders : 0;
    const cacVal = a.cac ?? 0;
    const cacPayback = contribPerOrder > 0 && cacVal > 0 ? cacVal / contribPerOrder : 0;
    const repeatRate60d = live?.repeat_rate_60d ?? a.repeatRate60d ?? null;
    const invTotal = inventory.reduce((s, i) => s + (i.unitsAt3PL || 0) + (i.unitsInTransit || 0) + (i.unitsAtCoPacker || 0), 0);
    const weeklyUnitSales = totalOrders > 0 ? (totalOrders / 4.33) * 12 : 0;
    const weeksOfInv = weeklyUnitSales > 0 ? invTotal / weeklyUnitSales : null;
    const gtmPctRev = grossRev > 0 ? (totalGTM / grossRev) * 100 : 0;
    const hasMTDActual = a.grossRevenue != null;
    const mtdVsPlan = f.grossRevenue > 0 ? ((grossRev - f.grossRevenue) / f.grossRevenue) * 100 : 0;

    const isSingleView = viewMonths === 1;
    const winBack = Math.min(2, viewMonths - 1);
    const winStartS = Math.max(1, Math.min(selectedMonth - winBack, 36 - viewMonths + 1));
    const pStart = isSingleView ? ytdStart(selectedMonth) : winStartS;
    const pEnd = isSingleView ? selectedMonth : Math.min(36, winStartS + viewMonths - 1);
    let actualRevPeriod = 0, hasActualRevPeriod = false, forecastRevPeriod = 0, forecastCansPeriod = 0;
    for (let m = pStart; m <= pEnd; m++) {
      const av = actualForMonth(m, "grossRevenue");
      if (av != null) { actualRevPeriod += av; hasActualRevPeriod = true; }
      const bv = budgetFor(m, "grossRevenue"); if (bv != null) forecastRevPeriod += bv;
      forecastCansPeriod += (useGrowth ? Number(growthFc[m]?.d2c_cans) || 0 : 0) + channelForecastFor(m, "wholesaleCans");
    }
    const perCanPrice = perCanFromPacks(revForecast?.packPrices) || 7.49;
    const actualCansPeriod = perCanPrice > 0 ? actualRevPeriod / perCanPrice : 0;
    const periodTag = isSingleView ? "YTD" : `${viewMonths}mo`;
    const projCansOnHand = useGrowth ? (growthFc[isSingleView ? selectedMonth : nowMonth]?.can_inventory ?? null) : null;
    const projInvTone = projCansOnHand == null ? "neutral" : projCansOnHand <= 0 ? "bad" : "neutral";

    const runwayTone = runwayMonths == null ? "neutral" : runwayMonths < 3 ? "bad" : runwayMonths < 6 ? "warn" : "good";
    const merTone = totalGTM === 0 ? "neutral" : mer < 2 ? "bad" : mer < 3 ? "warn" : "good";
    const ltvCacTone = ltvCac === 0 ? "neutral" : ltvCac < 2 ? "bad" : ltvCac < 3 ? "warn" : "good";
    const contribTone = totalOrders === 0 ? "neutral" : contribPerOrder < 0 ? "bad" : contribPerOrder < 5 ? "warn" : "good";
    const cacPaybackTone = cacPayback === 0 ? "neutral" : cacPayback > 6 ? "bad" : cacPayback > 3 ? "warn" : "good";
    const repeatTone = repeatRate60d == null ? "neutral" : repeatRate60d < 15 ? "bad" : repeatRate60d < 25 ? "warn" : "good";
    const invTone = weeksOfInv == null ? "neutral" : weeksOfInv < 4 ? "bad" : weeksOfInv > 20 ? "warn" : "good";
    const gtmPctTone = grossRev === 0 ? "neutral" : gtmPctRev > 40 ? "bad" : gtmPctRev > 25 ? "warn" : "good";
    const mtdTone = !hasMTDActual ? "neutral" : mtdVsPlan >= 0 ? "good" : mtdVsPlan < -10 ? "bad" : "warn";

    const toneColor = (t) => t === "good" ? B.green : t === "warn" ? B.gold : t === "bad" ? B.red : B.bone;

    function KPITile({ label, value, sub, tone = "neutral", emphasis = false, budget = null }) {
      return (
        <div style={{
          background: C.inset,
          borderRadius: 12,
          padding: "10px 12px",
          minWidth: 0,
        }}>
          <div style={{ fontFamily: FONT.body, fontSize: 13, fontWeight: 700, color: B.mutedLight, marginBottom: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontFamily: FONT.body, fontSize: emphasis ? 20 : 18, fontWeight: 800, color: toneColor(tone), lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{value}</span>
            {budget != null && <span title="Budget / forecast" style={{ fontFamily: FONT.mono, fontSize: 12, color: B.amethyst }}>plan {budget}</span>}
          </div>
          {sub && <div style={{ fontFamily: FONT.body, fontSize: 12, color: B.mutedLight, marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</div>}
        </div>
      );
    }

    return (
      <div>
        {saveErr && (
          <div style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 6, background: B.red + "18", border: `1px solid ${B.red}55`, color: B.red, fontSize: 13.5, fontFamily: FONT.body }}>
            ⚠ Couldn't save your changes to the database: {saveErr}. Cash on hand / consideration won't persist until this is resolved.
          </div>
        )}
        {}
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
          <div style={{ fontFamily: FONT.body, fontSize: 14, color: B.mutedLight, fontWeight: 700 }}>Month</div>
          {}
          {(() => {
            const back = Math.min(2, viewMonths - 1);
            const winStart = Math.max(1, Math.min(selectedMonth - back, 36 - viewMonths + 1));
            const winEnd = Math.min(36, winStart + viewMonths - 1);
            const sameYear = MONTHS[winStart - 1]?.year === MONTHS[winEnd - 1]?.year;
            const label = viewMonths === 1
              ? MONTHS[selectedMonth - 1]?.label
              : sameYear
                ? `${MONTHS[winStart - 1]?.short} – ${MONTHS[winEnd - 1]?.short} ${MONTHS[winEnd - 1]?.year}`
                : `${MONTHS[winStart - 1]?.short} ${MONTHS[winStart - 1]?.year} – ${MONTHS[winEnd - 1]?.short} ${MONTHS[winEnd - 1]?.year}`;
            const chev = (disabled) => ({ width: 30, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", border: `1px solid ${B.border}`, borderRadius: 6, background: "transparent", color: disabled ? B.muted : B.bone, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.4 : 1, fontSize: 16, lineHeight: 1 });
            return (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <button onClick={() => setSelectedMonth(m => Math.max(1, m - 1))} disabled={selectedMonth <= 1} title="Back a month" style={chev(selectedMonth <= 1)}>‹</button>
                <div style={{ minWidth: viewMonths === 1 ? 130 : 168, textAlign: "center", fontFamily: FONT.display, fontSize: 15, fontWeight: 600, color: B.bone, letterSpacing: "0.03em", whiteSpace: "nowrap" }}>{label}</div>
                <button onClick={() => setSelectedMonth(m => Math.min(36, m + 1))} disabled={selectedMonth >= 36} title="Forward a month" style={chev(selectedMonth >= 36)}>›</button>
              </div>
            );
          })()}
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginLeft: "auto" }}>
            {}
            <div style={{ display: "inline-flex", border: `1px solid ${B.border}`, borderRadius: 4, overflow: "hidden" }}>
              {[1, 3, 6, 12].map((n) => {
                const active = viewMonths === n;
                return (
                  <button key={n} onClick={() => setViewMonths(n)} title={n === 1 ? "Single month — budget vs actual" : `${n} months — month-over-month + forecast`} style={{
                    padding: "5px 10px",
                    background: active ? B.rose + "18" : "transparent",
                    color: active ? B.rose : B.muted,
                    border: "none", fontFamily: FONT.mono, fontSize: 12, fontWeight: 700, cursor: "pointer",
                  }}>{n === 1 ? "1M" : `${n}M`}</button>
                );
              })}
            </div>
            {}
            <div style={{ display: "inline-flex", border: `1px solid ${B.border}`, borderRadius: 4, overflow: "hidden" }}>
              {[
                { k: "supabase", l: "Live" },
                { k: "manual",   l: "Manual" },
              ].map((opt) => {
                const active = actualsSource === opt.k;
                return (
                  <button key={opt.k} onClick={() => setActualsSource(opt.k)} title={opt.k === "supabase" ? "Use confirmed Supabase transactions for actuals (falls back to manual when no live data)" : "Use only the manually-entered yellow cell values"} style={{
                    padding: "5px 12px",
                    background: active ? (opt.k === "supabase" ? B.teal + "20" : B.gold + "16") : "transparent",
                    color: active ? (opt.k === "supabase" ? B.teal : B.gold) : B.muted,
                    border: "none",
                    fontFamily: FONT.body, fontSize: 12, fontWeight: 700, cursor: "pointer",
                  }}>{opt.l}</button>
                );
              })}
            </div>
          </div>
        </div>

        {}
        <TileRow min={220}>
          <Tile C={C} tone="gold" value={cashAnchorMonth != null || consideration ? fmt$(cashVal) : "— set —"}
            label={selectedMonth === nowMonth ? "Cash now" : `Cash · end of ${MONTHS[selectedMonth - 1]?.label}`}>
            {}
            {cashAnchorMonth != null && (() => {
              const asOf = readingDate(cashAnchorMonth), age = ageOf(asOf);
              return <div style={{ display: "flex" }}><span style={{ fontSize: 12.5, fontWeight: 800, color: age?.stale ? C.amber : C.tealText, background: age?.stale ? C.amberTint : C.tealTint, padding: "3px 10px", borderRadius: 999 }}>
                Bank reading {MONTHS[cashAnchorMonth - 1]?.short} 1 · {age?.days} days old</span></div>;
            })()}
            {}
            <div style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.mutedLight, lineHeight: 1.4 }}>
              {consideration > 0 && (
                  <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: B.amethyst }}>
                    + {fmt$(consideration)} funding planned this month
                  </div>
                )}
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2, whiteSpace: "nowrap" }}>
                <span>bank</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={cashInput[selectedMonth] !== undefined
                      ? cashInput[selectedMonth]
                      : (cashOnHand[selectedMonth] != null ? String(cashOnHand[selectedMonth]) : "")}
                    placeholder={cashIsCarried ? `carried ${MONTHS[cashAnchorMonth - 1]?.short || "?"}` : "set balance"}
                    onChange={(e) => {
                      dirty.current = true;
                      const cleaned = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
                      setCashInput((prev) => ({ ...prev, [selectedMonth]: cleaned }));
                      setCashOnHand((prev) => {
                        const next = { ...prev };
                        const n = parseFloat(cleaned);
                        next[selectedMonth] = (cleaned === "" || isNaN(n)) ? null : n;
                        return next;
                      });
                    }}
                    onBlur={() => setCashInput((prev) => { const n = { ...prev }; delete n[selectedMonth]; return n; })}
                    title="Start-of-month bank balance from your statement/CSV. Funding and prior-month net flow are added on top to get the total above."
                    style={{ fontFamily: FONT.mono, fontSize: 12, fontWeight: 600, color: B.bone, background: "transparent", border: "none", borderBottom: `1px dashed ${B.borderBright}`, outline: "none", width: 120, padding: "0 0 1px" }}
                  />
              </div>
            </div>
          </Tile>
          <Tile C={C} loud={runwayTone === "bad" || runwayTone === "warn"} tone={{ bad: "rose", warn: "amber", good: "teal" }[runwayMonths == null ? "good" : runwayTone] || null}
            value={runwayMonths != null ? runwayMonths.toFixed(1) : "36+"} unit="mo" label="Runway"
            sub={runwayMonths == null ? "Survives 36 mo without sales" : "At planned burn, no sales"} />
          <Tile C={C} value={hasBurnData ? fmt$(monthlyBurn) : "—"} label="Net burn / month"
            sub={(hasBurnData ? "Trailing 3-mo, net of income" : "No actuals yet") + (budgetBurn > 0 ? " · plan " + fmt$(budgetBurn) : "")} />
          <Tile C={C} tone={{ bad: "rose", warn: "amber" }[projInvTone] || null} value={projCansOnHand != null ? Math.round(projCansOnHand).toLocaleString() : "—"} label="Cans on hand"
            sub={useGrowth ? "Forecast, end of month" : "Growth Engine off"} />
        </TileRow>

        {}
        <div style={{ ...cardStyle, marginBottom: 16 }}>
          <div style={{ fontFamily: FONT.body, fontSize: 17, fontWeight: 800, color: B.bone, marginBottom: 12 }}>Unit metrics</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10 }}>
            <KPITile label="MER" value={totalGTM > 0 ? `${mer.toFixed(2)}×` : "—"} sub="gross rev / ad spend" tone={merTone} />
            <KPITile label="LTV : CAC" value={ltvCac > 0 ? `${ltvCac.toFixed(1)}×` : "—"} sub={`CAC ${fmt$(cacVal)}`} tone={ltvCacTone} />
            <KPITile label="Contrib / Order" value={totalOrders > 0 ? fmt$(contribPerOrder) : "—"} sub="after COGS & shipping" tone={contribTone} />
            <KPITile label="GTM % Rev" value={grossRev > 0 ? `${gtmPctRev.toFixed(1)}%` : "—"} sub={`${fmt$(totalGTM)} spend`} tone={gtmPctTone} />
            <KPITile label="MTD Revenue" value={isSingleView ? fmt$(grossRev) : "—"} sub={isSingleView ? (hasMTDActual && budgetRevenue > 0 ? `${((grossRev - budgetRevenue) / budgetRevenue * 100).toFixed(0)}% vs plan` : "vs plan") : "1-month view only"} tone={isSingleView ? mtdTone : "neutral"} budget={isSingleView && budgetRevenue > 0 ? fmt$(budgetRevenue) : null} />
            <KPITile label={`${periodTag} Revenue`} value={hasActualRevPeriod ? fmt$(actualRevPeriod) : "—"} sub={isSingleView ? "actual, year-to-date" : `actual, ${viewMonths} months`} tone={hasActualRevPeriod ? "neutral" : "neutral"} budget={forecastRevPeriod > 0 ? fmt$(forecastRevPeriod) : null} />
            <KPITile label={`Cans Sold · ${periodTag}`} value={hasActualRevPeriod ? Math.round(actualCansPeriod).toLocaleString() : "—"} sub={`at ${fmt$(perCanPrice)}/can`} budget={forecastCansPeriod > 0 ? Math.round(forecastCansPeriod).toLocaleString() : null} />
            <KPITile label="AOV" value={totalOrders > 0 ? fmt$(aov) : "—"} sub={`${totalOrders.toLocaleString()} orders`} />
            <KPITile label="CAC Payback" value={cacPayback > 0 ? `${cacPayback.toFixed(1)} ord` : "—"} sub="orders to recover CAC" tone={cacPaybackTone} />
            <KPITile label="60d Repeat" value={repeatRate60d != null ? `${repeatRate60d.toFixed(1)}%` : "—"} sub={repeatRate60d != null ? "of first-time buyers" : "track in actuals"} tone={repeatTone} />
            <KPITile label="Weeks Inv" value={weeksOfInv != null ? `${weeksOfInv.toFixed(1)}w` : "—"} sub={`${invTotal.toLocaleString()} units on hand`} tone={invTone} />
          </div>
        </div>

        {}
        <div style={{ ...cardStyle, marginBottom: 16, borderColor: signals.some(s => s.severity === "critical") ? C.roseLine : B.border }}>
          <div style={{ fontFamily: FONT.body, fontSize: 17, fontWeight: 800, color: B.bone, marginBottom: 10 }}>Decision signals</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {signals.map((s, i) => (
              <div key={i} style={{
                display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 12px", borderRadius: 10,
                background: s.severity === "critical" ? C.roseTint : s.severity === "warning" ? C.amberTint : s.severity === "positive" ? C.tealTint : C.inset,
                border: `1px solid ${s.severity === "critical" ? C.roseLine : s.severity === "warning" ? C.amberLine : "transparent"}`,
              }}>
                <span style={{ fontSize: 14, flexShrink: 0 }}>{s.icon}</span>
                <span style={{ fontFamily: FONT.body, fontSize: 14.5, color: B.bone, lineHeight: 1.5 }}>{s.msg}</span>
              </div>
            ))}
          </div>
        </div>

        {}
        <div style={{ ...cardStyle, marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <span style={{ fontFamily: FONT.body, fontSize: 17, fontWeight: 800, color: B.bone }}>Cash runway</span>
            <span style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
              <span style={{ fontFamily: FONT.mono, fontSize: 15, fontWeight: 600, color: cashColor }}>{fmt$(cashVal)}</span>
              <span title="Projected end-of-month cash with the forecast applied" style={{ fontFamily: FONT.mono, fontSize: 13, color: B.amethyst }}>→ {fmt$(cashProjected)}</span>
            </span>
          </div>
          {}
          <div style={{ position: "relative", height: 10, background: B.ink, borderRadius: 6, overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: (cashPct * 100) + "%", background: `linear-gradient(90deg, ${cashColor}CC, ${cashColor}88)`, borderRadius: 6, transition: "width 0.4s ease" }} />
            <div style={{ position: "absolute", left: "12%", top: 0, bottom: 0, width: 1, background: B.red + "60" }} title="$30K" />
            <div style={{ position: "absolute", left: "30%", top: 0, bottom: 0, width: 1, background: B.gold + "60" }} title="$75K" />
          </div>
          {}
          <div style={{ position: "relative", height: 7, background: B.ink, borderRadius: 5, overflow: "hidden", marginTop: 3 }}>
            <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: (cashProjPct * 100) + "%", background: B.amethyst + "99", borderRadius: 5, transition: "width 0.4s ease" }} />
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 4, fontFamily: FONT.body, fontSize: 12, color: B.muted }}>
            <span><span style={{ color: cashColor }}>■</span> actual now</span>
            <span><span style={{ color: B.amethyst }}>■</span> projected (with forecast)</span>
          </div>
          {}
          <div style={{ position: "relative", height: 12, marginTop: 4 }}>
            <span style={{ position: "absolute", left: "0%", fontFamily: FONT.mono, fontSize: 12, color: B.red }}>$0</span>
            <span style={{ position: "absolute", left: "12%", transform: "translateX(-50%)", fontFamily: FONT.mono, fontSize: 12, color: B.red + "80" }}>$30K</span>
            <span style={{ position: "absolute", left: "30%", transform: "translateX(-50%)", fontFamily: FONT.mono, fontSize: 12, color: B.gold + "80" }}>$75K</span>
            <span style={{ position: "absolute", right: "0%", fontFamily: FONT.mono, fontSize: 12, color: B.green + "80" }}>$250K+</span>
          </div>
        </div>

        {}
        {(() => {
          const nowM = Math.min(Math.max((new Date().getFullYear() - 2026) * 12 + new Date().getMonth() + 1, 1), 36);

          if (viewMonths === 1) {
            return (
              <div style={{ ...cardStyle, padding: 0, overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
                  <thead>
                    <tr style={{ background: B.ink }}>
                      <th style={{ ...thStyle, textAlign: "left", width: "22%" }}>Metric</th>
                      <th style={{ ...thStyle, width: "12%" }}>Budget</th>
                      <th style={{ ...thStyle, width: "13%" }}>Actual</th>
                      <th style={{ ...thStyle, width: "11%" }}>Var $</th>
                      <th style={{ ...thStyle, width: "10%" }}>Var %</th>
                      <th style={{ ...thStyle, width: "10%", textAlign: "center" }}>Status</th>
                      <th style={{ ...thStyle, width: "11%" }}>YTD Budget</th>
                      <th style={{ ...thStyle, width: "11%" }}>YTD Actual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BUDGET_SECTIONS.map((sec) => (
                      <Fragment key={sec.name}>
                        {SectionRow({ sec })}
                        {!collapsedSections.has(sec.name) && sec.rows.map((r) => (
                          <Fragment key={r.fKey}>{FinRow(r)}</Fragment>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          const back = Math.min(2, viewMonths - 1);
          const start = Math.max(1, Math.min(selectedMonth - back, 36 - viewMonths + 1));
          const months = [];
          for (let m = start; m < start + viewMonths && m <= 36; m++) months.push(m);
          const colSpan = months.length + 1;

          return (
            <div style={{ ...cardStyle, padding: 0, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead>
                  <tr style={{ background: B.ink }}>
                    <th style={{ ...thStyle, textAlign: "left", position: "sticky", left: 0, background: B.ink, zIndex: 2 }}>Metric</th>
                    {months.map((m) => (
                      <th key={m} style={{ ...thStyle, color: m > nowM ? B.muted : B.mutedLight }}>
                        {MONTHS[m - 1]?.short}{m > nowM ? " ·f" : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {BUDGET_SECTIONS.map((sec) => (
                    <Fragment key={sec.name}>
                      {SectionRow({ sec, months })}
                      {!collapsedSections.has(sec.name) && sec.rows.map((r) => (
                        <Fragment key={r.fKey}>{GridRow({ ...r, months, nowM })}</Fragment>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              <MoreInfo style={{ padding: "8px 14px", fontFamily: FONT.body, fontSize: 12, color: B.muted }}>
                ▲▼ month-over-month · <span style={{ fontStyle: "italic" }}>~italic</span> = projected (software run-rate) · <span style={{ fontFamily: FONT.mono }}>·f</span> = forecast month
              </MoreInfo>
            </div>
          );
        })()}
      </div>
    );
  }


  function pitchChip(p, where) {
    if (!p) return null;
    const lab = { drafted: "Drafted", sent: "Sent", replied: "Replied" }[p.status] || p.status;
    const col = p.status === "replied" ? B.gold : p.status === "sent" ? B.teal : B.mutedLight;
    return <div title={`From Mail › Outreach › ${where}`} style={{ marginTop: 4, fontFamily: FONT.body, fontSize: 12, color: col, whiteSpace: "nowrap" }}>{lab} {p.at ? new Date(p.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}</div>;
  }

  function renderInfluencerCRM() {
    return <Creators C={C} supabase={supabase} />;
  }

  async function findPressEmail(pr) {
    setPrFinding(f => ({ ...f, [pr.id]: true }));
    try {
      const r = await authFetch("/.netlify/functions/press-find-email", { method: "POST", body: JSON.stringify({ entry: { contact: pr.contact, outlet: pr.outlet, evidence: pr.evidence, email: pr.email, status: pr.status, emailLookup: pr.emailLookup } }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { error: j.error || `Lookup failed (${r.status})`, stop: r.status === 429 || r.status === 503 || r.status === 403 };
      setPrLog(prev => prev.map(p => p.id === pr.id ? applyPressLookup(p, j) : p));
      return { found: !!j.found };
    } catch (e) {
      return { error: String(e?.message || e) };
    } finally {
      setPrFinding(f => { const n = { ...f }; delete n[pr.id]; return n; });
    }
  }
  async function findOnePressEmail(pr) {
    const r = await findPressEmail(pr);
    setPrFindMsg(r.error ? `${pr.contact}: ${r.error}` : r.found ? `${pr.contact}: verified email found` : `${pr.contact}: Apollo has no verified email`);
  }
  async function findAllPressEmails() {
    const todo = prLog.filter(p => pressNeedsLookup(p));
    if (!todo.length) return;
    if (!window.confirm(`Ask Apollo for ${todo.length} email${todo.length === 1 ? "" : "s"}? Each lookup can cost an Apollo credit.`)) return;
    let found = 0, missed = 0;
    for (const pr of todo) {
      setPrFindMsg(`Looking up ${found + missed + 1} of ${todo.length}…`);
      const r = await findPressEmail(pr);
      if (r.error && r.stop) { setPrFindMsg(`Stopped: ${r.error}`); return; }
      if (r.found) found++; else missed++;
    }
    setPrFindMsg(`Apollo found ${found} verified email${found === 1 ? "" : "s"}; ${missed} without one.`);
  }

  function renderPRLog() {
    const statusColors = { "To pitch": B.mutedLight, "Pitched": B.muted, "Responded": B.gold, "Coverage ran": B.green, "Declined": B.red };
    const needLookup = prLog.filter(p => pressNeedsLookup(p)).length;
    const busy = Object.keys(prFinding).length > 0;
    const smallBtn = { background: "none", border: `1px solid ${B.border}`, borderRadius: 3, color: B.gold, fontSize: 12, cursor: "pointer", padding: "3px 8px", whiteSpace: "nowrap" };
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
          <button disabled={!needLookup || busy} onClick={findAllPressEmails} style={{ ...smallBtn, fontSize: 13, padding: "6px 14px", opacity: !needLookup || busy ? 0.5 : 1, cursor: !needLookup || busy ? "default" : "pointer" }}>
            Find emails{needLookup ? ` (${needLookup})` : ""}
          </button>
          {prFindMsg && (
            <span style={{ fontFamily: FONT.body, fontSize: 12.5, color: B.mutedLight }}>
              {prFindMsg} <button onClick={() => setPrFindMsg("")} aria-label="Dismiss" style={{ background: "none", border: "none", color: B.muted, cursor: "pointer", fontSize: 12 }}>✕</button>
            </span>
          )}
        </div>
        <div style={{ ...cardStyle, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
            <thead>
              <tr style={{ background: B.ink }}>
                {["Publication","Contact","Email","Pitched","Followed Up","Status","Coverage","Est. Reach","Notes",""].map((h, i) => (
                  <th key={i} style={{ ...thStyle, textAlign: i < 3 ? "left" : "center", fontSize: 12 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prLog.map(pr => (
                <tr key={pr.id} style={{ borderBottom: `1px solid ${B.border}` }}>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 13.5, color: B.bone, fontWeight: 500 }}>{pr.outlet}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 13, color: B.mutedLight }}>{pr.contact}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 12.5, color: B.mutedLight, whiteSpace: "nowrap" }}>
                    {pr.email
                      ? <a href={`mailto:${pr.email}`} style={{ color: B.teal }}>{pr.email}</a>
                      : prFinding[pr.id]
                        ? <span>Looking…</span>
                        : pressNeedsLookup(pr)
                          ? <button onClick={() => findOnePressEmail(pr)} disabled={busy} style={{ ...smallBtn, opacity: busy ? 0.5 : 1 }}>Find email</button>
                          : <span style={{ color: B.muted }}>{lookupNote(pr) || "—"}</span>}
                  </td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 12, color: B.mutedLight, textAlign: "center" }}>{pr.datePitched}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 12, color: B.mutedLight, textAlign: "center" }}>{pr.dateFollowed || "—"}</td>
                  <td style={{ padding: "8px 8px", textAlign: "center" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 3, fontSize: 12, fontWeight: 600, fontFamily: FONT.body, background: (statusColors[pr.status] || B.muted) + "18", color: statusColors[pr.status] || B.muted }}>{pr.status}</span>
                    {pitchChip(prPitches[`press:${pr.id}`], "Press")}
                  </td>
                  <td style={{ padding: "8px 12px", textAlign: "center" }}>
                    {pr.coverageLink ? <a href={pr.coverageLink} target="_blank" rel="noreferrer" style={{ fontFamily: FONT.mono, fontSize: 12, color: B.teal }}>View</a> : <span style={{ color: B.muted, fontSize: 12 }}>—</span>}
                  </td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.bone, textAlign: "center" }}>{pr.estReach > 0 ? fmtNum(pr.estReach) : "—"}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 12, color: B.mutedLight, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{pr.notes}</td>
                  <td style={{ padding: "8px 8px", textAlign: "center" }}>
                    <button onClick={() => setEditingPR(pr)} style={{ background: "none", border: `1px solid ${B.border}`, borderRadius: 3, color: B.muted, fontSize: 12, cursor: "pointer", padding: "3px 8px" }}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={() => {
          const newPR = { id: Date.now(), outlet: "", contact: "", datePitched: "", dateFollowed: "", status: "Pitched", coverageLink: "", estReach: 0, notes: "" };
          setPrLog(prev => [...prev, newPR]);
          setEditingPR(newPR);
        }} style={{ marginTop: 12, padding: "6px 16px", borderRadius: 4, border: `1px solid ${B.border}`, background: "transparent", color: B.gold, fontFamily: FONT.body, fontSize: 13, fontWeight: 500, cursor: "pointer" }}>
          + Add Pitch
        </button>
      </div>
    );
  }

  function renderMetaAds() {
    const totSpend = metaAds.reduce((s, a) => s + a.spend, 0);
    const avgRoas = metaAds.length > 0 ? (metaAds.reduce((s, a) => s + a.roas, 0) / metaAds.length).toFixed(1) : 0;
    const totOrders = metaAds.reduce((s, a) => s + a.paidOrders, 0);
    const avgCPC = metaAds.length > 0 ? (metaAds.reduce((s, a) => s + a.cpc, 0) / metaAds.length).toFixed(2) : 0;

    return (
      <div>
        <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
          {[["Total Spend", fmt$(totSpend), B.gold], ["Avg RoAS", avgRoas + "×", Number(avgRoas) >= 2.5 ? B.green : B.gold], ["Paid Orders", totOrders, B.teal], ["Avg CPC", "$" + avgCPC, B.bone]].map(([l, v, c], i) => (
            <div key={i} style={{ ...cardStyle, flex: 1, minWidth: 160 }}>
              <div style={{ fontFamily: FONT.body, fontSize: 34, fontWeight: 800, lineHeight: 1.05, color: c, fontVariantNumeric: "tabular-nums" }}>{v}</div>
              <div style={{ fontFamily: FONT.body, fontSize: 15.5, fontWeight: 800, color: B.bone, marginTop: 6 }}>{l}</div>
            </div>
          ))}
        </div>

        <div style={{ ...cardStyle, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: B.ink }}>
                {["Week Of","Spend","CPM","CTR","CPC","CPL","RoAS","Paid Orders",""].map((h, i) => (
                  <th key={i} style={{ ...thStyle, textAlign: i === 0 ? "left" : "center", fontSize: 12 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metaAds.map(ad => (
                <tr key={ad.id} style={{ borderBottom: `1px solid ${B.border}` }}>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.bone }}>{ad.weekOf}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: B.gold, textAlign: "center" }}>{fmt$(ad.spend)}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>${ad.cpm.toFixed(2)}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>{ad.ctr}%</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>${ad.cpc.toFixed(2)}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>${ad.cpl.toFixed(2)}</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: ad.roas >= 2.5 ? B.green : B.gold, textAlign: "center", fontWeight: 600 }}>{ad.roas}×</td>
                  <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: B.teal, textAlign: "center", fontWeight: 600 }}>{ad.paidOrders}</td>
                  <td style={{ padding: "8px 8px", textAlign: "center" }}>
                    <button onClick={() => setEditingMeta(ad)} style={{ background: "none", border: `1px solid ${B.border}`, borderRadius: 3, color: B.muted, fontSize: 12, cursor: "pointer", padding: "3px 8px" }}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={() => {
          const newAd = { id: Date.now(), weekOf: "", spend: 0, cpm: 0, ctr: 0, cpc: 0, cpl: 0, roas: 0, paidOrders: 0 };
          setMetaAds(prev => [...prev, newAd]);
          setEditingMeta(newAd);
        }} style={{ marginTop: 12, padding: "6px 16px", borderRadius: 4, border: `1px solid ${B.border}`, background: "transparent", color: B.gold, fontFamily: FONT.body, fontSize: 13, fontWeight: 500, cursor: "pointer" }}>
          + Add Week
        </button>
      </div>
    );
  }

  function renderSupplyChain() {
    return (
      <div>
        {}
        <InboundShipments C={C} supabase={supabase} />

        <div style={sectionHeader}>Inventory Levels</div>
        <div style={{ ...cardStyle, padding: 0, overflow: "auto", marginBottom: 24 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: B.ink }}>
                {["SKU","Units @ 3PL","In Transit","@ Co-Packer","Reorder Point","Status"].map((h, i) => (
                  <th key={i} style={{ ...thStyle, textAlign: i === 0 ? "left" : "center", fontSize: 12 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inventory.map(inv => {
                const low = inv.unitsAt3PL < inv.reorderPoint;
                return (
                  <tr key={inv.id} style={{ borderBottom: `1px solid ${B.border}` }}>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 13.5, color: B.bone, fontWeight: 500 }}>{inv.sku}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: low ? B.red : B.gold, textAlign: "center", fontWeight: 600 }}>{fmtNum(inv.unitsAt3PL)}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>{fmtNum(inv.unitsInTransit)}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.mutedLight, textAlign: "center" }}>{fmtNum(inv.unitsAtCoPacker)}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: B.muted, textAlign: "center" }}>{fmtNum(inv.reorderPoint)}</td>
                    <td style={{ padding: "8px 8px", textAlign: "center" }}>
                      <span style={{ padding: "2px 8px", borderRadius: 3, fontSize: 12, fontWeight: 600, fontFamily: FONT.body, background: (low ? B.red : B.green) + "18", color: low ? B.red : B.green }}>{low ? "Below Reorder" : "OK"}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={sectionHeader}>3PL Invoice Log</div>
        <div style={{ ...cardStyle, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ background: B.ink }}>
                {["Month","Budgeted","Actual","Variance","Notes"].map((h, i) => (
                  <th key={i} style={{ ...thStyle, textAlign: i === 0 || i === 4 ? "left" : "center", fontSize: 12 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoices3pl.map(inv => {
                const variance = inv.actual - inv.budgeted;
                return (
                  <tr key={inv.id} style={{ borderBottom: `1px solid ${B.border}` }}>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: B.bone, fontWeight: 500 }}>{inv.month}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: B.gold, textAlign: "center" }}>{fmt$(inv.budgeted)}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13.5, color: B.bone, textAlign: "center" }}>{inv.actual > 0 ? fmt$(inv.actual) : "—"}</td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.mono, fontSize: 13, color: inv.actual > 0 ? (variance > 0 ? B.red : B.green) : B.muted, textAlign: "center" }}>
                      {inv.actual > 0 ? (variance >= 0 ? "+" : "") + fmt$(variance) : "—"}
                    </td>
                    <td style={{ padding: "8px 12px", fontFamily: FONT.body, fontSize: 13, color: B.mutedLight }}>{inv.notes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  function EditModal({ title, fields, data, onSave, onClose, onDelete }) {
    const [form, setForm] = useState({ ...data });
    const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }));
    const auto = useAutoSave(form, onSave);
    useEffect(() => {
      const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
      <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={onClose}>
        <div onClick={e => e.stopPropagation()} style={{ background: B.surface, border: `1px solid ${B.borderBright}`, borderRadius: 8, padding: 24, minWidth: 400, maxWidth: 540, maxHeight: "80vh", overflow: "auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
            <div style={{ fontFamily: FONT.display, fontSize: 16, fontWeight: 600, color: B.bone }}>{title}</div>
            <button onClick={onClose} title="Close (saves)" style={{ background: "none", border: "none", color: B.muted, cursor: "pointer", fontSize: 18, lineHeight: 1 }}>×</button>
          </div>
          <MoreInfo style={{ fontFamily: FONT.body, fontSize: 12, color: B.muted, marginBottom: 14 }}>Changes save as you type · click outside or press Esc to close</MoreInfo>
          {fields.map(f => (
            <div key={f.key} style={{ marginBottom: 12 }}>
              <div style={{ fontFamily: FONT.body, fontSize: 12, color: B.muted, marginBottom: 4 }}>{f.label}</div>
              {f.type === "select" ? (
                <select value={form[f.key] || ""} onChange={e => set(f.key, e.target.value)} style={{ ...inputStyle, appearance: "auto" }}>
                  {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === "textarea" ? (
                <textarea value={form[f.key] || ""} onChange={e => set(f.key, e.target.value)} rows={3} style={{ ...inputStyle, resize: "vertical" }} />
              ) : (
                <input type={f.type || "text"} value={form[f.key] ?? ""} onChange={e => set(f.key, f.type === "number" ? Number(e.target.value) : e.target.value)} style={inputStyle} />
              )}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button onClick={onClose} style={{ padding: "8px 20px", borderRadius: 4, border: `1px solid ${B.border}`, background: "transparent", color: B.muted, fontFamily: FONT.body, fontSize: 13.5, cursor: "pointer" }}>Close</button>
            {onDelete && <button onClick={() => { auto.cancel(); onDelete(); onClose(); }} style={{ padding: "8px 20px", borderRadius: 4, border: `1px solid ${B.red}30`, background: "transparent", color: B.red, fontFamily: FONT.body, fontSize: 13.5, cursor: "pointer", marginLeft: "auto" }}>Delete</button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: B.ink, minHeight: "calc(100vh - 60px)", padding: "20px 24px", fontFamily: FONT.body, color: B.bone }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        .pm-scroll::-webkit-scrollbar { height: 4px; width: 4px; }
        .pm-scroll::-webkit-scrollbar-track { background: ${B.ink}; }
        .pm-scroll::-webkit-scrollbar-thumb { background: ${B.border}; border-radius: 2px; }
        input:focus, select:focus, textarea:focus { border-color: ${B.gold}50 !important; }
      `}</style>
      {}
      <div style={{ margin: "0 auto" }}>

      {SHOW_FC && (
      <div style={{ border: `1px solid ${B.border}`, borderLeft: `3px solid ${B.rose}`, borderRadius: 8, background: B.surface, padding: "14px 18px", marginBottom: 20 }}>
        <div style={{ fontFamily: FONT.mono, fontSize: 12, color: B.rose, marginBottom: 8 }}>The bet</div>
        <div style={{ fontFamily: FONT.display, fontSize: 16, fontWeight: 400, lineHeight: 1.45, color: B.bone }}>
          {STRATEGY.hyA}<span style={{ color: B.rose, fontStyle: "italic" }}>{STRATEGY.hyHi}</span>{STRATEGY.hyB}
        </div>
        <MoreInfo style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.muted, marginTop: 8, lineHeight: 1.5 }}>{STRATEGY.hypothesisNote}</MoreInfo>
        <button onClick={() => setShowCascade(v => !v)} style={{ fontFamily: FONT.mono, fontSize: 12, color: B.gold, background: "transparent", border: "none", cursor: "pointer", padding: "10px 0 0" }}>
          {showCascade ? "▾ Hide goal cascade" : "▸ Goal cascade"}
        </button>
        {showCascade && (
          <div style={{ marginTop: 10, borderTop: `1px solid ${B.border}`, paddingTop: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            {STRATEGY.cascade.map((g, i) => (
              <div key={g.level} style={{ display: "flex", gap: 14 }}>
                <div style={{ fontFamily: FONT.display, fontSize: 22, fontWeight: 600, color: B.rose, lineHeight: 1, width: 22, flexShrink: 0 }}>{i + 1}</div>
                <div>
                  <div style={{ fontFamily: FONT.mono, fontSize: 12, color: B.gold, marginBottom: 3 }}>{g.level} goal</div>
                  <div style={{ fontFamily: FONT.body, fontSize: 14.5, fontWeight: 600, color: B.bone, lineHeight: 1.4 }}>{g.goal}</div>
                  <MoreInfo style={{ fontFamily: FONT.body, fontSize: 13.5, color: B.muted, marginTop: 3, lineHeight: 1.5 }}>{g.detail}</MoreInfo>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {}
      {layer === "financial" && <SectionTabs C={C} layer="financial" sub={financialSub} onPick={setFinancialSub} />}
      {layer === "marketing" && <SectionTabs C={C} layer="marketing" sub={marketingSub} onPick={setMarketingSub} />}
      {layer === "supply" && <SectionTabs C={C} layer="supply" sub={supplySub} onPick={setSupplySub} />}
      {layer === "financial" && (
        <div key={financialSub} className="tv-enter">
          {financialSub === "overview"  && <FinanceOverview C={C} supabase={supabase} go={setFinancialSub}
            budget={{ ...burnAndRunway(nowMonth), cashNow: endingCashByMonth[nowMonth] ?? null, signals,
              monthLabel: MONTHS[nowMonth - 1]?.label || "" }} />}
          {financialSub === "budget"    && renderFinancialOps()}
          {(financialSub === "growth" || financialSub === "forecast") && <GrowthEngine C={C} supabase={supabase} budgetCash={budgetCashByMonth} onProjection={handleGeProjection} />}
          {financialSub === "cash"      && <CashOnHand C={C} supabase={supabase} cashNow={endingCashByMonth[nowMonth] ?? null} />}
          {financialSub === "financing" && <Financing C={C} supabase={supabase} onOpenRaise={RAISE_ON ? () => setFinancialSub("raise") : null} />}
          {financialSub === "raise"     && <Raise C={C} supabase={supabase} />}
                    {financialSub === "pnl"       && <ProfitAndLoss C={C} supabase={supabase} />}
          {financialSub === "balance"   && <BalanceSheet C={C} supabase={supabase} />}
          {(financialSub === "receipts" || financialSub === "payables") && <Ledger C={C} />}
          {financialSub === "people"    && <People C={C} supabase={supabase} />}
          {financialSub === "unit_econ" && <UnitEconomics C={C} supabase={supabase} />}
          {}
          {(financialSub === "modelmap" || financialSub === "costmap") && <><CostMap C={C} supabase={supabase} /><ModelMap C={C} /></>}
          {financialSub === "deck"     && <InvestorDeck C={C} supabase={supabase} currentUser={currentUser} />}
        </div>
      )}

      {layer === "marketing" && (
        <div key={marketingSub} className="tv-enter">
          {SHOW_FC && marketingSub === "founders"   && renderFoundersCircle()}
          {marketingSub === "plan_progress" && <PlanProgress C={C} supabase={supabase} />}
          {marketingSub === "scoreboard" && <Scoreboard C={C} supabase={supabase} currentUser={currentUser} />}
          {marketingSub === "digital" && <DigitalMarketing C={C} supabase={supabase} />}
          {marketingSub === "campaign_calendar" && <CampaignCalendar C={C} supabase={supabase} />}
          {marketingSub === "crm"        && <SalesCRM C={C} supabase={supabase} />}
                    {(marketingSub === "content" || marketingSub === "competitors") && <ContentCommandCenter C={C} supabase={supabase} currentUser={currentUser} openCardId={navTarget?.openCardId} />}
          {marketingSub === "influencer" && renderInfluencerCRM()}
          {marketingSub === "pr"         && renderPRLog()}
          {marketingSub === "gifts"      && <Gifts C={C} supabase={supabase} />}
          {marketingSub === "sponsors"   && <Sponsors C={C} supabase={supabase} />}
          {marketingSub === "meta"       && renderMetaAds()}
          {marketingSub === "events"     && EventTrackerComponent}
          {marketingSub === "promo"      && <PromoInventory C={C} supabase={supabase} />}
          {marketingSub === "usmap"      && <USMap C={C} supabase={supabase} />}
          {marketingSub === "channels"   && <Channels C={C} supabase={supabase} />}
        </div>
      )}

      {layer === "supply" && (
        <div key={supplySub} className="tv-enter">
          {supplySub === "vendors"    && SupplyChainComponent}
          {supplySub === "rnd"        && RnDComponent}
          {(supplySub === "purchasing" || supplySub === "production") && <ProductionPlanner C={C} supabase={supabase} />}
          {supplySub === "inventory"  && renderSupplyChain()}
          {supplySub === "orders"     && <Orders C={C} supabase={supabase} />}
          {supplySub === "questions"  && <SourcingQuestions C={C} supabase={supabase} currentUser={currentUser} />}
        </div>
      )}

      {editingInfluencer && (
        <EditModal title="Edit Creator" data={editingInfluencer}
          fields={[
            { key: "name", label: "Name" }, { key: "handle", label: "Handle" },
            { key: "email", label: "Email" },
            { key: "platform", label: "Platform", type: "select", options: ["IG", "TikTok", "Both"] },
            { key: "tier", label: "Tier (1-3)", type: "number" },
            { key: "productSent", label: "Product Sent Date" }, { key: "productQty", label: "Product Qty", type: "number" },
            { key: "postDate", label: "Post Date" }, { key: "postLink", label: "Post Link" },
            { key: "reach", label: "Reach", type: "number" }, { key: "engRate", label: "Engagement Rate %", type: "number" },
            { key: "discountCode", label: "Shopify Discount Code" },
            { key: "salesAttributed", label: "Sales Attributed", type: "number" },
            { key: "shippingCost", label: "Monthly Shipping $", type: "number" },
            { key: "status", label: "Status", type: "select", options: ["Active", "Dormant", "Dropped"] },
            { key: "notes", label: "Notes", type: "textarea" },
          ]}
          onSave={(form) => setInfluencers(prev => prev.map(i => i.id === form.id ? form : i))}
          onClose={() => setEditingInfluencer(null)}
          onDelete={() => setInfluencers(prev => prev.filter(i => i.id !== editingInfluencer.id))}
        />
      )}

      {editingPR && (
        <EditModal title="Edit PR Pitch" data={editingPR}
          fields={[
            { key: "outlet", label: "Publication / Outlet" }, { key: "contact", label: "Contact Name" },
            { key: "email", label: "Contact email" },
            { key: "datePitched", label: "Date Pitched" }, { key: "dateFollowed", label: "Date Followed Up" },
            { key: "status", label: "Status", type: "select", options: ["To pitch", "Pitched", "Responded", "Coverage ran", "Declined"] },
            { key: "coverageLink", label: "Coverage Link" },
            { key: "estReach", label: "Est. Reach", type: "number" },
            { key: "notes", label: "Notes", type: "textarea" },
          ]}
          onSave={(form) => setPrLog(prev => prev.map(p => p.id === form.id ? form : p))}
          onClose={() => setEditingPR(null)}
          onDelete={() => setPrLog(prev => prev.filter(p => p.id !== editingPR.id))}
        />
      )}

      {editingMeta && (
        <EditModal title="Edit Meta Ads Week" data={editingMeta}
          fields={[
            { key: "weekOf", label: "Week Of (date)" },
            { key: "spend", label: "Spend $", type: "number" }, { key: "cpm", label: "CPM $", type: "number" },
            { key: "ctr", label: "CTR %", type: "number" }, { key: "cpc", label: "CPC $", type: "number" },
            { key: "cpl", label: "CPL $", type: "number" }, { key: "roas", label: "RoAS", type: "number" },
            { key: "paidOrders", label: "Paid Orders", type: "number" },
          ]}
          onSave={(form) => setMetaAds(prev => prev.map(a => a.id === form.id ? form : a))}
          onClose={() => setEditingMeta(null)}
          onDelete={() => setMetaAds(prev => prev.filter(a => a.id !== editingMeta.id))}
        />
      )}
      </div>
    </div>
  );
}
