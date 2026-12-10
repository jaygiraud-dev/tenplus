import { useEffect, useMemo, useState, useCallback } from "react";
import { CHANNEL_TYPES, CHANNEL_TYPE_LABEL } from "../../lib/channelTypes";
import { buildPackEcon, channelPackEcon, orderShipMonths, orderShipmentEconomics } from "../../lib/channelEconomics";
import { readPackPrices, PACK_PRICE_KEY } from "../../lib/pricing";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow } from "../ui";
import StateRulesCard from "./StateRulesCard";
import LineInterestBlock from "./LineInterestBlock";
import { byState, ruleFor } from "../../lib/stateRules";
import RetailCharts from "./RetailCharts";
import { channelOf, GROUP_BY_KEY } from "../../lib/retailCharts";
import { allRows } from "../../lib/pageRows";


const ORDER_CADENCES = [
  { k: "once", l: "One-time" },
  { k: "monthly", l: "Monthly" },
  { k: "quarterly", l: "Quarterly" },
];
const ORDER_PACKS = ["4-pack", "8-pack", "12-pack", "24-pack"];
const ORDER_MODES = [
  { k: "off", l: "Off (not forecast)" },
  { k: "forecast", l: "Forecast" },
  { k: "actual", l: "Actual" },
];

const TYPES = [
  { k: "all",            l: "All" },
  { k: "kava_bar",       l: "Kava Bars" },
  { k: "lifestyle_club", l: "Premium Clubs" },
  { k: "bar",            l: "Bars & Restaurants" },
  { k: "hotel_bar",      l: "Hotel Bars" },
  { k: "na_bottle_shop", l: "NA Bottle Shops" },
  { k: "kava_shop",      l: "Kava Shops" },
  { k: "kratom_shop",    l: "Kratom Shops" },
  { k: "smoke_shop",     l: "Smoke Shops" },
  { k: "vape_shop",      l: "Vape Shops" },
  { k: "grocery",        l: "Grocery" },
  { k: "liquor_store",   l: "Liquor Stores" },
  { k: "wellness",       l: "Wellness Stores" },
  { k: "retail",         l: "Retail" },
  { k: "other",          l: "Other" },
];
const TYPE_LABEL = { kava_bar: "Kava bar", lifestyle_club: "Premium club", bar: "Bar / restaurant", hotel_bar: "Hotel bar", na_bottle_shop: "NA bottle shop", kava_shop: "Kava shop", kratom_shop: "Kratom shop", smoke_shop: "Smoke shop", vape_shop: "Vape shop", grocery: "Grocery", liquor_store: "Liquor store", wellness: "Wellness store", retail: "Retail", other: "Other" };

const STAGES = [
  { k: "lead",      l: "Lead",      c: "muted" },
  { k: "contacted", l: "Contacted", c: "blue" },
  { k: "sampling",  l: "Sampling",  c: "gold" },
  { k: "stocked",   l: "Stocked",   c: "teal",  won: true },
  { k: "reorder",   l: "Reorder",   c: "green", won: true },
  { k: "passed",    l: "Passed",    c: "red" },
];
const STAGE_BY = Object.fromEntries(STAGES.map((s) => [s.k, s]));

const PRIORITIES = [
  { k: "high", l: "High", c: "red" },
  { k: "med",  l: "Med",  c: "gold" },
  { k: "low",  l: "Low",  c: "muted" },
];
const ACTIVITY_KINDS = [
  { k: "note",   l: "Note" },
  { k: "call",   l: "Call" },
  { k: "email",  l: "Email" },
  { k: "visit",  l: "Visit" },
  { k: "sample", l: "Sample drop" },
  { k: "order",  l: "Order" },
];

const BUYABILITY_HELP = {
  5: "Open shelf — actively buys third-party beverages",
  4: "Buys third-party; no known competing house SKU",
  3: "Buys third-party but has a competing house SKU",
  2: "Mostly closed; a house line dominates the shelf",
  1: "Closed system — structurally cannot stock us",
};
const OWNERSHIP_MODELS = ["", "independent", "corporate", "franchise", "hybrid"];

const ROW_CAP = 150;
const money = (n) => (n == null || isNaN(n) || +n === 0 ? "—" : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 })}`);
const todayISO = () => new Date().toISOString().slice(0, 10);
const blank = (type = "kava_bar") => ({
  name: "", account_type: type, stage: "lead", priority: "med", owner: "", contact_name: "",
  channel_type: ["kava_bar", "kava_shop"].includes(type) ? "kava_bar" : "", city: "", state: "", area: "", website: "", instagram: "", phone: "", email: "",
  next_action: "", next_action_at: null, last_contact_at: null, est_value: 0, tags: [], notes: "",
  keg_interest: false, consignment_terms: "",
  buyability: null, door_count: null, door_count_asof: null, ownership_model: "", parent_company: "",
  private_label: false, private_label_notes: "", brand_safety_flag: false, brand_safety_notes: "", brand_safety_asof: "",
  order_pack: "12-pack", order_units: 0, order_cadence: "monthly", order_interval_months: 1,
  order_occurrences: 6, order_start_ym: "", order_budget_mode: "off", order_freight_override: null,
});

export default function SalesCRM({ C, supabase }) {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);

  const [typeFilter, setTypeFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [kegOnly, setKegOnly] = useState(false);
  const [channelFilter, setChannelFilter] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState({ key: "priority", dir: "asc" });

  const [draft, setDraft] = useState(null);
  const [activities, setActivities] = useState([]);
  const [newAct, setNewAct] = useState({ kind: "note", occurred_at: todayISO(), summary: "" });
  const [saving, setSaving] = useState(false);
  const [channels, setChannels] = useState([]);
  const [packEcon, setPackEcon] = useState({});
  const [stateRules, setStateRules] = useState({});

  const col = (name) => C[name] || C.muted;

  async function load() {
    setLoading(true);
    const { data, error } = await allRows(() => supabase.from("crm_accounts").select("*").order("priority").order("name").order("id"));
    if (error) setErr(error.message);
    else setAccounts(data || []);
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    let alive = true;
    supabase.from("state_rules").select("*").then(({ data }) => { if (alive) setStateRules(byState(data || [])); });
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("channels").select("*"),
      supabase.from("unit_economics").select("pack,cans,price_full,pack_mfg_cogs,pack_inbound_freight"),
      supabase.from("finance_settings").select("key,num").in("key", ["msrp_per_can", ...Object.values(PACK_PRICE_KEY)]),
    ]).then(([ch, ue, fs]) => {
      if (!alive) return;
      setChannels(ch.data || []);
      const fsMap = Object.fromEntries((fs.data || []).map((r) => [r.key, r.num]));
      const perCan = fsMap.msrp_per_can != null ? Number(fsMap.msrp_per_can) : 6.64;
      setPackEcon(buildPackEcon(ue.data || [], readPackPrices((k) => fsMap[k], perCan)));
    });
    return () => { alive = false; };
  }, [supabase]);

  const orderEcon = (a) => {
    const units = Number(a?.order_units) || 0;
    if (!a?.channel_type || units <= 0) return null;
    const channel = channels.find((c) => c.key === a.channel_type) || CHANNEL_TYPES.find((t) => t.key === a.channel_type);
    if (!channel) return null;
    const pack = a.order_pack || "12-pack";
    const pe = channelPackEcon(packEcon[pack] || packEcon["12-pack"] || { cans: 12, msrp: 0, cogs: 0 }, channel);
    const ship = orderShipmentEconomics({ units, packEcon: pe, freightOverride: a.order_freight_override });
    const months = orderShipMonths({ start_ym: a.order_start_ym, cadence: a.order_cadence, interval_months: a.order_interval_months, occurrences: a.order_occurrences });
    return { perShip: ship.revenue, cans: ship.cans, shipments: months.length, total: ship.revenue * months.length, cogsPerShip: ship.cogs };
  };

  const states = useMemo(
    () => [...new Set(accounts.map((a) => a.state).filter(Boolean))].sort(),
    [accounts]
  );

  const scoped = useMemo(
    () => accounts.filter((a) => typeFilter === "all" || a.account_type === typeFilter),
    [accounts, typeFilter]
  );

  const preFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scoped.filter((a) => {
      if (stageFilter !== "all" && a.stage !== stageFilter) return false;
      if (dueOnly && !(a.next_action_at && a.next_action_at <= todayISO())) return false;
      if (kegOnly && !a.keg_interest) return false;
      if (q && !(`${a.name} ${a.city} ${a.area} ${a.address || ""} ${a.parent_company || ""} ${(a.tags || []).join(" ")} ${a.notes} ${a.owner} ${a.contact_name || ""}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [scoped, stageFilter, dueOnly, kegOnly, search]);
  const filtered = useMemo(() => preFiltered.filter((a) =>
    (stateFilter === "all" || a.state === stateFilter) && (channelFilter === "all" || channelOf(a.account_type) === channelFilter)
  ), [preFiltered, stateFilter, channelFilter]);

  const STAGE_RANK = Object.fromEntries(STAGES.map((s, i) => [s.k, i]));
  const PRI_RANK = { high: 0, med: 1, low: 2 };
  const COLS = [
    { h: "Account",     key: "name",     num: false, get: (a) => a.name || "" },
    { h: "Location",    key: "loc",      num: false, get: (a) => `${a.state || ""} ${a.city || ""}` },
    { h: "Type",        key: "type",     num: false, get: (a) => TYPE_LABEL[a.account_type] || a.account_type, only: "all" },
    { h: "Stage",       key: "stage",    num: true,  get: (a) => STAGE_RANK[a.stage] ?? 99 },
    { h: "Pri",         key: "priority", num: true,  get: (a) => PRI_RANK[a.priority] ?? 9 },
    { h: "Buy",         key: "buyability", num: true, get: (a) => -(a.buyability ?? -1) },
    { h: "Owner",       key: "owner",    num: false, get: (a) => a.owner || "" },
    { h: "Next action", key: "next",     num: true,  get: (a) => (a.next_action_at ? new Date(a.next_action_at).getTime() : Infinity) },
    { h: "Value/mo",    key: "value",    num: true,  get: (a) => Number(a.est_value) || 0, align: "right" },
    { h: "Kegs",        key: "kegs",     num: true,  get: (a) => (a.keg_interest ? 0 : 1), align: "center" },
    { h: "Contact",     key: "contact",  num: false, get: () => "", sortable: false },
  ];
  const visibleCols = COLS.filter((c) => !c.only || c.only === typeFilter);
  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "value" || key === "next" ? "desc" : "asc" }));

  const rows = useMemo(() => {
    const c = COLS.find((x) => x.key === sort.key) || COLS[0];
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = c.get(a), vb = c.get(b);
      const cmp = c.num ? (va - vb) : String(va).localeCompare(String(vb), undefined, { sensitivity: "base" });
      return cmp * dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sort]);

  const stats = useMemo(() => {
    const byStage = Object.fromEntries(STAGES.map((s) => [s.k, 0]));
    let pipeline = 0, due = 0, active = 0, kegs = 0;
    for (const a of scoped) {
      byStage[a.stage] = (byStage[a.stage] || 0) + 1;
      if (a.stage !== "passed") { pipeline += Number(a.est_value) || 0; active += 1; if (a.keg_interest) kegs += 1; }
      if (a.next_action_at && a.next_action_at <= todayISO()) due += 1;
    }
    return { byStage, pipeline, due, active, kegs, total: scoped.length };
  }, [scoped]);

  async function patch(id, fields) {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, ...fields } : a)));
    await supabase.from("crm_accounts").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
  }

  async function openDrawer(account) {
    setDraft({ ...account });
    setActivities([]);
    setNewAct({ kind: "note", occurred_at: todayISO(), summary: "" });
    const { data } = await supabase.from("crm_activities").select("*").eq("account_id", account.id).order("occurred_at", { ascending: false });
    setActivities(data || []);
  }

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    const payload = {
      name: draft.name, account_type: draft.account_type, stage: draft.stage, priority: draft.priority,
      owner: draft.owner, contact_name: draft.contact_name || "", address: draft.address || null, city: draft.city, state: (draft.state || "").toUpperCase().slice(0, 2), area: draft.area,
      website: draft.website, instagram: draft.instagram, phone: draft.phone, email: draft.email,
      next_action: draft.next_action, next_action_at: draft.next_action_at || null,
      last_contact_at: draft.last_contact_at || null, est_value: Number(draft.est_value) || 0,
      channel_type: draft.channel_type || null,
      order_pack: draft.order_pack || "12-pack", order_units: Number(draft.order_units) || 0,
      order_cadence: draft.order_cadence || "monthly", order_interval_months: Number(draft.order_interval_months) || 1,
      order_occurrences: Number(draft.order_occurrences) || 1, order_start_ym: draft.order_start_ym || null,
      order_budget_mode: draft.order_budget_mode || "off",
      order_freight_override: draft.order_freight_override === "" || draft.order_freight_override == null ? null : Number(draft.order_freight_override),
      buyability: draft.buyability === "" || draft.buyability == null ? null : Number(draft.buyability),
      door_count: draft.door_count === "" || draft.door_count == null ? null : Number(draft.door_count),
      door_count_asof: draft.door_count_asof || null,
      ownership_model: draft.ownership_model || null, parent_company: draft.parent_company || null,
      private_label: !!draft.private_label, private_label_notes: draft.private_label_notes || null,
      brand_safety_flag: !!draft.brand_safety_flag, brand_safety_notes: draft.brand_safety_notes || null,
      brand_safety_asof: draft.brand_safety_asof || null,
      keg_interest: !!draft.keg_interest, consignment_terms: draft.consignment_terms || null,
      notes: draft.notes, updated_at: new Date().toISOString(),
    };
    if (draft.id) {
      await supabase.from("crm_accounts").update(payload).eq("id", draft.id);
      setAccounts((prev) => prev.map((a) => (a.id === draft.id ? { ...a, ...payload } : a)));
    } else {
      const { data } = await supabase.from("crm_accounts").insert(payload).select().single();
      if (data) setAccounts((prev) => [...prev, data]);
    }
    setSaving(false);
    setDraft(null);
  }

  function closeDraft() {
    if (draft && (draft.name || "").trim()) saveDraft();
    else setDraft(null);
  }
  useEffect(() => {
    if (!draft) return;
    const onKey = (e) => { if (e.key === "Escape") closeDraft(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function removeDraft() {
    if (!draft?.id) { setDraft(null); return; }
    if (!window.confirm(`Delete ${draft.name || "this account"}? This can't be undone.`)) return;
    await supabase.from("crm_accounts").delete().eq("id", draft.id);
    setAccounts((prev) => prev.filter((a) => a.id !== draft.id));
    setDraft(null);
  }

  async function addActivity() {
    if (!draft?.id || !newAct.summary.trim()) return;
    const row = { account_id: draft.id, kind: newAct.kind, occurred_at: newAct.occurred_at, summary: newAct.summary.trim() };
    const { data } = await supabase.from("crm_activities").insert(row).select().single();
    if (data) {
      setActivities((prev) => [data, ...prev]);
      await patch(draft.id, { last_contact_at: newAct.occurred_at });
      setDraft((d) => ({ ...d, last_contact_at: newAct.occurred_at }));
      setNewAct({ kind: "note", occurred_at: todayISO(), summary: "" });
    }
  }

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow };
  const input = { width: "100%", padding: "7px 9px", background: C.inputBg, border: `1px solid ${C.borderLight}`, borderRadius: 5, color: C.text, fontSize: 14, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const th = { padding: "9px 12px", fontSize: 12, fontWeight: 700, color: C.muted, textAlign: "left", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td = { padding: "9px 12px", fontSize: 14, color: C.text, borderBottom: `1px solid ${C.border}`, verticalAlign: "middle" };

  const pill = (label, colorName) => (
    <span style={{ padding: "2px 8px", borderRadius: 3, fontSize: 12, fontWeight: 700, background: col(colorName) + "22", color: col(colorName), whiteSpace: "nowrap" }}>{label}</span>
  );

  const stageChip = (k) => {
    const s = STAGE_BY[k] || { l: k, c: "muted" };
    return pill(s.l, s.c);
  };

  const pips = (n) => {
    const v = Number(n) || 0;
    const c = v >= 4 ? C.teal : v === 3 ? C.gold : v > 0 ? C.red : C.borderLight;
    return (
      <span title={BUYABILITY_HELP[v] || "Buyability not scored"} style={{ display: "inline-flex", gap: 2, alignItems: "center" }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: i <= v ? c : "transparent", border: `1px solid ${i <= v ? c : C.borderLight}` }} />
        ))}
      </span>
    );
  };

  const fBtn = (active, onClick, label, key) => (
    <button key={key} onClick={onClick} style={{
      padding: "6px 11px", borderRadius: 6, fontSize: 13.5, fontFamily: "inherit", cursor: "pointer",
      border: `1px solid ${active ? C.accent : C.borderLight}`,
      background: active ? C.accent : "transparent", color: active ? "#fff" : C.muted, fontWeight: active ? 600 : 400,
      whiteSpace: "nowrap",
    }}>{label}</button>
  );


  const Field = useCallback(({ label, children }) => (
    <label style={{ display: "block" }}>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>{label}</div>
      {children}
    </label>
  ), [C]);

  if (loading) return <div style={{ color: C.muted, padding: 24, fontSize: 14.5 }}>Loading CRM…</div>;
  if (err) return <div style={{ color: C.red, padding: 24, fontSize: 14.5 }}>Couldn’t load the CRM: {err}</div>;

  return (
    <div>
      {}
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {TYPES.map((t) => {
          const n = t.k === "all" ? accounts.length : accounts.filter((a) => a.account_type === t.k).length;
          const active = typeFilter === t.k;
          return (
            <button key={t.k} onClick={() => { setTypeFilter(t.k); setStageFilter("all"); setStateFilter("all"); setChannelFilter("all"); }} style={{
              padding: "7px 13px", borderRadius: 6, fontSize: 14, fontFamily: "inherit", cursor: "pointer",
              border: `1px solid ${active ? C.accent : C.borderLight}`, background: active ? C.accent + "18" : "transparent",
              color: active ? C.accent : C.muted, fontWeight: active ? 700 : 500,
            }}>{t.l} <span style={{ opacity: 0.7, fontSize: 13 }}>{n}</span></button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button onClick={() => openDrawer(blank(typeFilter === "all" ? "kava_bar" : typeFilter))} style={{
          padding: "7px 14px", borderRadius: 6, fontSize: 14, fontFamily: "inherit", fontWeight: 600, cursor: "pointer",
          border: "none", background: C.accent, color: C.accentOn,
        }}>+ Add account</button>
      </div>

      {}
      {}
      <TileRow min={170} style={{ marginBottom: 16 }}>
        <Tile C={C} loud={stats.due > 0} tone={stats.due ? "rose" : "teal"} value={stats.due} label="Follow-ups due" />
        <Tile C={C} tone="violet" value={stats.active} label="In pipeline" sub={`of ${stats.total} accounts`} />
        <Tile C={C} tone="teal" value={stats.byStage.stocked || 0} label="Stocked" sub={`${stats.byStage.reorder || 0} reorder`} />
        <Tile C={C} tone="gold" value={money(stats.pipeline)} label="Pipeline value / mo" />
        <Tile C={C} value={stats.kegs} label="Interested in kegs" sub={kegOnly ? "showing only these" : "show only these"} onClick={() => setKegOnly((v) => !v)} selected={kegOnly} />
      </TileRow>

      {}
      <RetailCharts C={C} base={preFiltered} channel={channelFilter} setChannel={setChannelFilter} state={stateFilter} setState={setStateFilter} />

      {}
      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, city, notes, owner…"
          style={{ ...input, width: "auto", flex: "1 1 220px", minWidth: 180 }} />
        {states.length > 1 && (
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} style={{ ...input, width: "auto" }}>
            <option value="all">All states</option>
            {states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 13.5, color: C.muted, cursor: "pointer" }}>
          <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> Due only
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 13.5, color: C.muted, cursor: "pointer" }}>
          <input type="checkbox" checked={kegOnly} onChange={(e) => setKegOnly(e.target.checked)} /> Kegs only
        </label>
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {fBtn(stageFilter === "all", () => setStageFilter("all"), `All stages`, "all")}
        {STAGES.map((s) => fBtn(stageFilter === s.k, () => setStageFilter(s.k), `${s.l} ${stats.byStage[s.k] || 0}`, s.k))}
        {channelFilter !== "all" && fBtn(true, () => setChannelFilter("all"), `${GROUP_BY_KEY[channelFilter]?.label || channelFilter} ✕`, "channel")}
      </div>

      {}
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
          <thead>
            <tr>
              {visibleCols.map((c) => {
                const active = sort.key === c.key;
                const sortable = c.sortable !== false;
                return (
                  <th key={c.key} onClick={sortable ? () => toggleSort(c.key) : undefined}
                    style={{ ...th, textAlign: c.align || "left", cursor: sortable ? "pointer" : "default", userSelect: "none", color: active ? C.text : C.muted, fontWeight: active ? 700 : 700 }}>
                    {c.h}
                    {sortable && <span style={{ marginLeft: 4, opacity: active ? 1 : 0.25, fontSize: 12 }}>{active ? (sort.dir === "asc" ? "▲" : "▼") : "▲"}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {(showAll ? rows : rows.slice(0, ROW_CAP)).map((a) => {
              const overdue = a.next_action_at && a.next_action_at <= todayISO();
              return (
                <tr key={a.id} onClick={() => openDrawer(a)} style={{ cursor: "pointer" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = C.cardHover)}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
                  <td style={{ ...td, fontWeight: 600 }}>
                    {a.brand_safety_flag && <span title="Brand-safety flag — open the account for the reporting and its date" style={{ color: C.red, marginRight: 5 }}>⚠</span>}
                    {a.name || <span style={{ color: C.muted }}>Untitled</span>}
                    {a.door_count > 1 && <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 400, color: C.muted, fontFamily: "'JetBrains Mono', monospace" }}>{a.door_count}d</span>}
                    {(a.tags || []).includes("chain") && <span style={{ marginLeft: 6, fontSize: 12, color: C.gold, border: `1px solid ${C.gold}44`, borderRadius: 3, padding: "1px 4px" }}>chain</span>}
                    {a.private_label && <span title={a.private_label_notes || "Owns a competing house beverage brand"} style={{ marginLeft: 6, fontSize: 12, color: C.orange, border: `1px solid ${C.orange}44`, borderRadius: 3, padding: "1px 4px" }}>house brand</span>}
                    {(a.tags || []).includes("anchor") && <span style={{ marginLeft: 6, fontSize: 12, color: C.accent, border: `1px solid ${C.accent}44`, borderRadius: 3, padding: "1px 4px" }}>anchor</span>}
                    {(a.tags || []).includes("kava_haven") && <span title="On the Kava Haven store locator (Dec 1 2026): already sells a canned kava drink" style={{ marginLeft: 6, fontSize: 12, color: C.teal, border: `1px solid ${C.teal}44`, borderRadius: 3, padding: "1px 4px" }}>sells kava</span>}
                    {(a.tags || []).includes("unverified") && <span style={{ marginLeft: 6, fontSize: 12, color: C.muted, border: `1px solid ${C.borderLight}`, borderRadius: 3, padding: "1px 4px" }}>unverified</span>}
                    {a.contact_name ? <div style={{ fontSize: 13, fontWeight: 400, color: C.muted, marginTop: 2 }}>{a.contact_name}</div> : null}
                  </td>
                  <td style={{ ...td, color: C.muted, whiteSpace: "nowrap" }}>{[a.city, a.state].filter(Boolean).join(", ") || "—"}{a.area ? <span style={{ opacity: 0.7 }}> · {a.area}</span> : null}</td>
                  {typeFilter === "all" && <td style={{ ...td, color: C.muted, fontSize: 13 }}>{TYPE_LABEL[a.account_type] || a.account_type}</td>}
                  <td style={td} onClick={(e) => e.stopPropagation()}>
                    <select value={a.stage} onChange={(e) => patch(a.id, { stage: e.target.value })}
                      style={{ background: col(STAGE_BY[a.stage]?.c) + "18", color: col(STAGE_BY[a.stage]?.c), border: "none", borderRadius: 4, padding: "3px 6px", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", outline: "none" }}>
                      {STAGES.map((s) => <option key={s.k} value={s.k} style={{ background: C.modalBg, color: C.text }}>{s.l}</option>)}
                    </select>
                  </td>
                  <td style={td}>{pill((PRIORITIES.find((p) => p.k === a.priority) || {}).l || a.priority, (PRIORITIES.find((p) => p.k === a.priority) || {}).c)}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{a.buyability ? pips(a.buyability) : <span style={{ color: C.muted, fontSize: 13 }}>—</span>}</td>
                  <td style={{ ...td, color: a.owner ? C.text : C.muted, whiteSpace: "nowrap" }}>{a.owner || "—"}</td>
                  <td style={{ ...td, whiteSpace: "nowrap", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {a.next_action ? (
                      <span>
                        <span style={{ color: overdue ? C.red : C.text }}>{a.next_action}</span>
                        {a.next_action_at && <span style={{ color: overdue ? C.red : C.muted, fontSize: 12.5, marginLeft: 5 }}>{a.next_action_at}</span>}
                      </span>
                    ) : <span style={{ color: C.muted }}>—</span>}
                  </td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: a.est_value > 0 ? C.text : C.muted }}>{money(a.est_value)}</td>
                  <td style={{ ...td, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={!!a.keg_interest} onChange={(e) => patch(a.id, { keg_interest: e.target.checked })}
                      aria-label={`${a.name || "Account"} interested in kegs`} title="Interested in kegs" style={{ width: 18, height: 18, cursor: "pointer" }} />
                  </td>
                  <td style={td} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      {a.website ? <a href={a.website} target="_blank" rel="noreferrer" title={a.website} style={{ color: C.blue, textDecoration: "none", fontSize: 14 }}>↗</a> : null}
                      {a.instagram ? <a href={`https://instagram.com/${(a.instagram || "").replace("@", "")}`} target="_blank" rel="noreferrer" title={a.instagram} style={{ color: C.purple, textDecoration: "none", fontSize: 13.5 }}>IG</a> : null}
                      {a.phone ? <span title={a.phone} style={{ color: C.muted, fontSize: 13.5 }}>☏</span> : null}
                      {!a.website && !a.instagram && !a.phone ? <span style={{ color: C.muted, fontSize: 13 }}>—</span> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!showAll && rows.length > ROW_CAP && (
              <tr><td colSpan={visibleCols.length} style={{ ...td, textAlign: "center", padding: 14 }}>
                <button onClick={() => setShowAll(true)} style={{ background: "none", border: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: C.accent, cursor: "pointer" }}>
                  See all {rows.length.toLocaleString()} ›
                </button>
              </td></tr>
            )}
            {rows.length === 0 && (
              <tr><td colSpan={visibleCols.length} style={{ ...td, textAlign: "center", color: C.muted, padding: 34 }}>No accounts match — adjust the filters or add one.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 13, color: C.muted, marginTop: 8 }}>{filtered.length} of {scoped.length} shown</div>

      {}
      {draft && (
        <div onClick={closeDraft} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 100, display: "flex", justifyContent: "flex-end" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(520px, 100%)", height: "100%", background: C.modalBg, borderLeft: `1px solid ${C.border}`, overflowY: "auto", padding: 22, boxSizing: "border-box" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{draft.id ? "Edit account" : "New account"}</div>
                <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{draft.id || (draft.name || "").trim() ? "Saved when you close this — click outside, ×, or Esc" : "Give it a name and it's saved when you close this"}</MoreInfo>
              </div>
              <button onClick={closeDraft} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, fontSize: 20, cursor: "pointer", lineHeight: 1 }}>×</button>
            </div>

            <div style={{ display: "grid", gap: 12 }}>
              <StateRulesCard C={C} rule={ruleFor(stateRules, draft.state)} state={draft.state} accountType={draft.account_type} />
              <Field label="Name"><input style={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Contact person"><input style={input} value={draft.contact_name || ""} onChange={(e) => setDraft({ ...draft, contact_name: e.target.value })} placeholder="Name at the venue (GM, buyer…)" /></Field>
                <Field label="Owner (us)"><input style={input} value={draft.owner || ""} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} placeholder="Who owns this account" /></Field>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Type">
                  <select style={input} value={draft.account_type} onChange={(e) => setDraft({ ...draft, account_type: e.target.value })}>
                    {TYPES.filter((t) => t.k !== "all").map((t) => <option key={t.k} value={t.k}>{t.l}</option>)}
                  </select>
                </Field>
                <Field label="Channel">
                  <select style={input} value={draft.channel_type || ""} onChange={(e) => setDraft({ ...draft, channel_type: e.target.value || null })}>
                    <option value="">— none —</option>
                    {CHANNEL_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                  </select>
                </Field>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Stage">
                  <select style={input} value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value })}>
                    {STAGES.map((s) => <option key={s.k} value={s.k}>{s.l}</option>)}
                  </select>
                </Field>
                <Field label="Priority">
                  <select style={input} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })}>
                    {PRIORITIES.map((p) => <option key={p.k} value={p.k}>{p.l}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Address"><input style={input} value={draft.address || ""} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></Field>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1.4fr", gap: 10 }}>
                <Field label="City"><input style={input} value={draft.city || ""} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /></Field>
                <Field label="State"><input style={input} value={draft.state || ""} maxLength={2} onChange={(e) => setDraft({ ...draft, state: e.target.value })} /></Field>
                <Field label="Area"><input style={input} value={draft.area || ""} onChange={(e) => setDraft({ ...draft, area: e.target.value })} /></Field>
              </div>
              <Field label="Website"><input style={input} value={draft.website || ""} onChange={(e) => setDraft({ ...draft, website: e.target.value })} placeholder="https://" /></Field>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Instagram"><input style={input} value={draft.instagram || ""} onChange={(e) => setDraft({ ...draft, instagram: e.target.value })} placeholder="@handle" /></Field>
                <Field label="Phone"><input style={input} value={draft.phone || ""} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></Field>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 10 }}>
                <Field label="Email"><input style={input} value={draft.email || ""} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></Field>
                <Field label="Est. value / mo ($)"><input style={input} type="number" value={draft.est_value || 0} onChange={(e) => setDraft({ ...draft, est_value: e.target.value })} /></Field>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
                <Field label="Next action"><input style={input} value={draft.next_action || ""} onChange={(e) => setDraft({ ...draft, next_action: e.target.value })} placeholder="e.g. Call GM about a sample case" /></Field>
                <Field label="Due"><input style={input} type="date" value={draft.next_action_at || ""} onChange={(e) => setDraft({ ...draft, next_action_at: e.target.value || null })} /></Field>
              </div>
              <Field label="Notes"><textarea style={{ ...input, minHeight: 60, resize: "vertical" }} value={draft.notes || ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
              <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 10, alignItems: "end" }}>
                <Field label="Kegs">
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: C.text, height: 36 }}>
                    <input type="checkbox" checked={!!draft.keg_interest} onChange={(e) => setDraft({ ...draft, keg_interest: e.target.checked })} />
                    Interested in kegs
                  </label>
                </Field>
                <Field label="Consignment terms"><input style={input} value={draft.consignment_terms || ""} onChange={(e) => setDraft({ ...draft, consignment_terms: e.target.value })} placeholder="e.g. 2 cases on consignment, minimum 1 case a month" /></Field>
              </div>

              {}
              <LineInterestBlock C={C} supabase={supabase} account={draft} rules={stateRules} />

              {}
              <div style={{ border: `1px solid ${C.borderLight}`, borderRadius: 8, padding: 12, background: C.bg }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 10 }}>Account research</div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <Field label="Buyability">
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <select style={{ ...input, width: 64 }} value={draft.buyability ?? ""} onChange={(e) => setDraft({ ...draft, buyability: e.target.value === "" ? null : Number(e.target.value) })}>
                        <option value="">—</option>
                        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                      {pips(draft.buyability)}
                    </div>
                  </Field>
                  <Field label="Ownership">
                    <select style={input} value={draft.ownership_model || ""} onChange={(e) => setDraft({ ...draft, ownership_model: e.target.value })}>
                      {OWNERSHIP_MODELS.map((m) => <option key={m} value={m}>{m ? m[0].toUpperCase() + m.slice(1) : "—"}</option>)}
                    </select>
                  </Field>
                </div>
                <div style={{ fontSize: 12.5, color: C.muted, margin: "-2px 0 10px", lineHeight: 1.45 }}>
                  {BUYABILITY_HELP[draft.buyability] || "Not scored yet"}.<MoreInfo inline style={{ marginLeft: 4 }}>Doors are recorded but never scored — the biggest chains in this category are usually the least able to buy.</MoreInfo>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 1.4fr", gap: 10 }}>
                  <Field label="Doors"><input style={input} type="number" min="0" value={draft.door_count ?? ""} onChange={(e) => setDraft({ ...draft, door_count: e.target.value === "" ? null : e.target.value })} /></Field>
                  <Field label="Doors as of"><input style={input} type="date" value={draft.door_count_asof || ""} onChange={(e) => setDraft({ ...draft, door_count_asof: e.target.value || null })} /></Field>
                  <Field label="Parent company"><input style={input} value={draft.parent_company || ""} onChange={(e) => setDraft({ ...draft, parent_company: e.target.value })} /></Field>
                </div>

                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, color: C.text, cursor: "pointer", margin: "10px 0 6px" }}>
                  <input type="checkbox" checked={!!draft.private_label} onChange={(e) => setDraft({ ...draft, private_label: e.target.checked })} />
                  Owns a competing house beverage brand
                </label>
                {draft.private_label && (
                  <textarea style={{ ...input, minHeight: 44, resize: "vertical" }} value={draft.private_label_notes || ""}
                    onChange={(e) => setDraft({ ...draft, private_label_notes: e.target.value })} placeholder="Which brand, and how directly it competes for the cooler" />
                )}

                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, color: draft.brand_safety_flag ? C.red : C.text, cursor: "pointer", margin: "12px 0 6px" }}>
                  <input type="checkbox" checked={!!draft.brand_safety_flag} onChange={(e) => setDraft({ ...draft, brand_safety_flag: e.target.checked })} />
                  Brand-safety flag
                </label>
                {(draft.brand_safety_flag || draft.brand_safety_notes) && (
                  <div style={{ border: `1px solid ${C.red}55`, background: `${C.red}0F`, borderRadius: 6, padding: 10 }}>
                    {}
                    <Field label="Date of the reporting">
                      <input style={input} value={draft.brand_safety_asof || ""} onChange={(e) => setDraft({ ...draft, brand_safety_asof: e.target.value })} placeholder="e.g. 2021, or Nov 2025 / Mar 2026" />
                    </Field>
                    {!draft.brand_safety_asof && draft.brand_safety_notes && (
                      <div style={{ fontSize: 13, color: C.red, margin: "-4px 0 8px" }}>
                        Source date unknown — add it before acting on the note below. Ownership and management change.
                      </div>
                    )}
                    <div style={{ marginTop: 8 }}>
                      <Field label="What was reported (with source)">
                        <textarea style={{ ...input, minHeight: 72, resize: "vertical" }} value={draft.brand_safety_notes || ""}
                          onChange={(e) => setDraft({ ...draft, brand_safety_notes: e.target.value })} />
                      </Field>
                    </div>
                  </div>
                )}
              </div>

              {}
              <div style={{ border: `1px solid ${C.borderLight}`, borderRadius: 8, padding: 12, background: C.bg }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>Order forecast</div>
                  <select value={draft.order_budget_mode || "off"} onChange={(e) => setDraft({ ...draft, order_budget_mode: e.target.value })}
                    style={{ ...input, width: "auto", fontSize: 13, padding: "4px 8px" }}>
                    {ORDER_MODES.map((m) => <option key={m.k} value={m.k}>{m.l}</option>)}
                  </select>
                </div>
                {!draft.channel_type && <div style={{ fontSize: 13, color: C.orange, marginBottom: 8 }}>Pick a Channel above to price the order.</div>}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                  <Field label="Pack">
                    <select style={input} value={draft.order_pack || "12-pack"} onChange={(e) => setDraft({ ...draft, order_pack: e.target.value })}>
                      {ORDER_PACKS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </Field>
                  <Field label="Packs / order"><input style={input} type="number" min="0" value={draft.order_units ?? 0} onChange={(e) => setDraft({ ...draft, order_units: e.target.value })} /></Field>
                  <Field label="Frequency">
                    <select style={input} value={draft.order_cadence || "monthly"} onChange={(e) => setDraft({ ...draft, order_cadence: e.target.value })}>
                      {ORDER_CADENCES.map((c) => <option key={c.k} value={c.k}>{c.l}</option>)}
                    </select>
                  </Field>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 8 }}>
                  <Field label="Start month"><input style={input} type="month" value={draft.order_start_ym || ""} onChange={(e) => setDraft({ ...draft, order_start_ym: e.target.value || null })} /></Field>
                  <Field label={draft.order_cadence === "once" ? "Occurrences (n/a)" : "# of orders"}><input style={input} type="number" min="1" value={draft.order_occurrences ?? 1} onChange={(e) => setDraft({ ...draft, order_occurrences: e.target.value })} /></Field>
                </div>
                {(() => {
                  const oe = orderEcon(draft);
                  if (!oe) return <div style={{ fontSize: 13, color: C.muted, marginTop: 10 }}>Set a channel, packs/order, and start month to see the forecast.</div>;
                  return (
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.borderLight}` }}>
                      <div><div style={{ fontSize: 12, color: C.muted }}>Net / order</div><div style={{ fontSize: 16, fontWeight: 700, color: C.teal, fontVariantNumeric: "tabular-nums" }}>{money(oe.perShip)}</div></div>
                      <div><div style={{ fontSize: 12, color: C.muted }}>Cans / order</div><div style={{ fontSize: 16, fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums" }}>{oe.cans.toLocaleString()}</div></div>
                      <div><div style={{ fontSize: 12, color: C.muted }}>{oe.shipments} order{oe.shipments === 1 ? "" : "s"} · total</div><div style={{ fontSize: 16, fontWeight: 700, color: C.gold, fontVariantNumeric: "tabular-nums" }}>{money(oe.total)}</div></div>
                      {draft.order_budget_mode === "off"
                        ? <MoreInfo style={{ flexBasis: "100%", fontSize: 12.5, color: C.muted }}>Set mode to Forecast to flow this into the Budget + Revenue Forecast.</MoreInfo>
                        : <div style={{ flexBasis: "100%", fontSize: 12.5, color: C.muted }}>Flowing into the Budget + Revenue Forecast.</div>}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 18, alignItems: "center" }}>
              <button onClick={closeDraft} disabled={saving} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: C.accent, color: C.accentOn, fontSize: 14, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{saving ? "Saving…" : "Close"}</button>
              {!draft.id && <button onClick={() => setDraft(null)} style={{ padding: "8px 14px", borderRadius: 6, border: `1px solid ${C.red}44`, background: "transparent", color: C.red, fontSize: 14, fontFamily: "inherit", cursor: "pointer" }}>Discard</button>}
              <div style={{ flex: 1 }} />
              {draft.id && <button onClick={removeDraft} style={{ padding: "8px 12px", borderRadius: 6, border: `1px solid ${C.red}44`, background: "transparent", color: C.red, fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>Delete</button>}
            </div>

            {}
            {draft.id && (
              <div style={{ marginTop: 26, borderTop: `1px solid ${C.border}`, paddingTop: 18 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, marginBottom: 10 }}>Activity {draft.last_contact_at ? <span style={{ fontWeight: 400, color: C.muted, textTransform: "none", letterSpacing: 0 }}>· last contact {draft.last_contact_at}</span> : null}</div>
                <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
                  <select value={newAct.kind} onChange={(e) => setNewAct({ ...newAct, kind: e.target.value })} style={{ ...input, width: "auto" }}>
                    {ACTIVITY_KINDS.map((k) => <option key={k.k} value={k.k}>{k.l}</option>)}
                  </select>
                  <input type="date" value={newAct.occurred_at} onChange={(e) => setNewAct({ ...newAct, occurred_at: e.target.value })} style={{ ...input, width: "auto" }} />
                  <input value={newAct.summary} onChange={(e) => setNewAct({ ...newAct, summary: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") addActivity(); }} placeholder="What happened?" style={{ ...input, flex: "1 1 160px" }} />
                  <button onClick={addActivity} style={{ padding: "7px 12px", borderRadius: 6, border: "none", background: C.teal, color: "#fff", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer" }}>Log</button>
                </div>
                <div style={{ display: "grid", gap: 8 }}>
                  {activities.map((ac) => (
                    <div key={ac.id} style={{ display: "flex", gap: 10, fontSize: 13.5, color: C.text, borderLeft: `2px solid ${C.borderLight}`, paddingLeft: 10 }}>
                      <span style={{ color: C.muted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", fontSize: 13 }}>{ac.occurred_at}</span>
                      <span style={{ color: C.gold, fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap" }}>{(ACTIVITY_KINDS.find((k) => k.k === ac.kind) || {}).l || ac.kind}</span>
                      <span style={{ color: C.muted, whiteSpace: "pre-wrap" }}>{ac.summary}</span>
                    </div>
                  ))}
                  {activities.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>No activity yet — log the first touch above.</div>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
