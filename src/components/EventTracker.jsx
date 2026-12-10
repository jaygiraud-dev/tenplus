import { useState, useEffect, useMemo } from "react";
import MoreInfo from "./MoreInfo";
import EventTasks, { removeEventTasks } from "./EventTasks";
import { changeGanttDoc } from "../lib/ganttPatch";
import { addEventProjectToDoc, startsProject } from "../lib/eventProject";
import { Tile, TileRow } from "./ui";
import { STATUS_BUDGET, eventBudgetMode, eventSpendSplit, normalizeStatuses } from "../lib/eventBudget";

const AUDIENCE_TYPES = [
  { value: "lifestyle_enm", label: "Lifestyle / ENM" },
  { value: "sober_curious", label: "Sober Curious" },
  { value: "festival", label: "Festival" },
  { value: "other", label: "Other" },
];

const TOOLTIPS = {
  qr_scans: "Find in Bitly dashboard → Link analytics → Scans by day. Use the event date range filter.",
  email_optins: "Klaviyo → Lists & Segments → filter by event tag or signup date range.",
  sms_optins: "Klaviyo → Lists → SMS list → filter by signup date matching event window.",
  new_ig_follows: "Instagram → Professional dashboard → Followers → compare 48hrs before vs after event.",
  code_redemptions: "Shopify → Discounts → click the event code → Usage count.",
  dtc_orders_7d: "Shopify → Analytics → Sales over time → filter 7 days post-event. Subtract baseline daily average.",
  dtc_orders_30d: "Shopify → Analytics → Sales over time → filter 30 days post-event. Subtract baseline.",
  branded_search_lift: "Google Search Console → Performance → filter query containing 'tenplus' → compare week before vs week after event.",
};

function computeStatus(ev) {
  const now = new Date();
  const eventDate = new Date(ev.event_date);
  const daysSince = (now - eventDate) / (1000 * 60 * 60 * 24);

  if (daysSince < 7) return { label: "Too early", color: "grey" };

  const hasAnyData = (ev.qr_scans || 0) > 0 || (ev.email_optins || 0) > 0 ||
    (ev.sms_optins || 0) > 0 || (ev.code_redemptions || 0) > 0 ||
    (ev.new_ig_follows || 0) > 0 || (ev.dtc_orders_7d || 0) > 0;

  if (!hasAnyData) return { label: "No data", color: "grey" };

  const cans = ev.cans_distributed || 0;
  const redemptions = ev.code_redemptions || 0;
  const orders7d = ev.dtc_orders_7d || 0;

  if (redemptions >= 5 && cans > 0 && (redemptions / cans) >= 0.03) {
    return { label: "Strong", color: "rose" };
  }
  if (redemptions > 0 || orders7d > 0) {
    return { label: "Converting", color: "teal" };
  }
  return { label: "Engaging", color: "amber" };
}

const STATUS_COLORS = {
  grey: { bg: "#8A8A8A20", text: "#8A8A8A", border: "#8A8A8A40" },
  amber: { bg: "#FFB34720", text: "#FFB347", border: "#FFB34740" },
  teal: { bg: "#4ECDC420", text: "#4ECDC4", border: "#4ECDC440" },
  rose: { bg: "#E8175D20", text: "#D7262B", border: "#E8175D40" },
};

function StatusBadge({ event }) {
  const s = computeStatus(event);
  const c = STATUS_COLORS[s.color];
  return (
    <span style={{
      fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 3,
      background: c.bg, color: c.text, border: "1px solid " + c.border,
      whiteSpace: "nowrap",
    }}>{s.label}</span>
  );
}

const DEFAULT_STATUSES = [
  { key: "consideration", label: "Consideration", color: "#8A8A8A", budget: "off" },
  { key: "planning",      label: "Planning",      color: "#FFB347", budget: "off" },
  { key: "scheduled",     label: "Budgeted",      color: "#4ECDC4", budget: "forecast" },
  { key: "confirmed",     label: "Registered",    color: "#7B8CDE", budget: "forecast" },
  { key: "completed",     label: "Completed",     color: "#2ECC71", budget: "actual" },
  { key: "cancelled",     label: "Cancelled",     color: "#FF6B6B", budget: "off" },
];
const LS_EVENT_STATUSES = "tenplus_event_statuses_v2";
const LS_EVENT_STATUSES_V1 = "tenplus_event_statuses";
function loadStatuses() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_EVENT_STATUSES));
    if (Array.isArray(s) && s.length) return normalizeStatuses(s.map(x => ({ ...x, budget: x.budget || (x.forecast ? "forecast" : "off") })));
    const old = JSON.parse(localStorage.getItem(LS_EVENT_STATUSES_V1));
    if (Array.isArray(old) && old.length) {
      const migrated = [
        { key: "consideration", label: "Consideration", color: "#8A8A8A", budget: "off" },
        ...old
          .filter((x) => x.key !== "planned" && x.key !== "consideration")
          .map((x) => ({
            ...x,
            budget: x.budget || (x.forecast ? "forecast" : "off"),
            label: x.key === "scheduled" ? "Budgeted" : x.label,
          })),
      ];
      return normalizeStatuses(migrated.filter((x, i, a) => a.findIndex((y) => y.key === x.key) === i));
    }
  } catch {}
  return DEFAULT_STATUSES;
}

const SHIP_CASE_PACK = 24;
const SHIP_BASE_PER_CASE = 10;
function shipZone(location) {
  const s = (location || "").toLowerCase();
  const coast = /\b(ca|calif|california|los angeles|san francisco|san diego|seattle|wa|washington|oregon|or|portland|new york|ny|nyc|boston|ma|massachusetts|florida|fl|miami|orlando|arizona|az|phoenix|scottsdale|tucson|nevada|nv|las vegas|reno)\b/;
  const near = /\b(mo|missouri|kansas city|kansas|ks|iowa|ia|nebraska|ne|oklahoma|ok|arkansas|ar|illinois|il)\b/;
  if (coast.test(s)) return 1.5;
  if (near.test(s)) return 1.0;
  return 1.25;
}
function estimateShipping(cans, location) {
  const cases = Math.ceil((Number(cans) || 0) / SHIP_CASE_PACK);
  return +(cases * SHIP_BASE_PER_CASE * shipZone(location)).toFixed(2);
}

function StatusPill({ statusKey, statuses }) {
  const st = statuses.find(s => s.key === statusKey) || { label: statusKey || "—", color: "#8A8A8A" };
  return (
    <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 3, background: st.color + "20", color: st.color, border: "1px solid " + st.color + "40", whiteSpace: "nowrap" }}>{st.label}</span>
  );
}

function Tooltip({ text, children }) {
  const [show, setShow] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
      {children}
      <span
        onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}
        style={{ marginLeft: 4, cursor: "help", fontSize: 12, color: "#8A8A8A", background: "#8A8A8A20", borderRadius: "50%", width: 14, height: 14, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
      >?</span>
      {show && <div style={{
        position: "absolute", bottom: "calc(100% + 6px)", left: 0, width: 260, padding: "8px 10px",
        background: "#1E1E1E", border: "1px solid #333", borderRadius: 6, fontSize: 12, lineHeight: 1.5,
        color: "#ccc", zIndex: 50, boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
      }}>{text}</div>}
    </span>
  );
}


const isoAddDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso) => { if (!iso) return ""; const [, m, d] = iso.split("-").map(Number); return `${MON[m - 1]} ${d}`; };
const shortRange = (s, e) => {
  if (!s) return "—";
  if (!e || e === s) return shortDate(s);
  const [, ms] = s.split("-").map(Number), [, me, de] = e.split("-").map(Number);
  return ms === me ? `${shortDate(s)}–${de}` : `${shortDate(s)} – ${shortDate(e)}`;
};
const eventDays = (ev) => {
  if (!ev?.event_date) return 1;
  const s = new Date(ev.event_date + "T00:00:00"), e = new Date((ev.end_date || ev.event_date) + "T00:00:00");
  const diff = Math.round((e - s) / 86400000);
  return diff >= 0 ? diff + 1 : 1;
};

const PACK_CANS = { single: 1, "4-pack": 4, "6-pack": 6, "8-pack": 8, "12-pack": 12, "24-pack": 24 };
const FALLBACK_PARCEL = { single: 6.0, "4-pack": 5.11, "6-pack": 5.47, "8-pack": 5.57, "12-pack": 5.67, "24-pack": 6.25 };

const emptyEvent = () => ({
  id: null, name: "", link: "", contact_email: "", event_date: new Date().toISOString().slice(0, 10), end_date: null,
  location: "", audience_type: "other", cans_distributed: 0,
  qr_scans: 0, email_optins: 0, sms_optins: 0, discount_code: "",
  code_redemptions: 0, new_ig_follows: 0, dtc_orders_7d: 0, dtc_orders_30d: 0,
  branded_search_lift: "", notes: "",
  cost_travel: 0, cost_product: 0, cost_other: 0, cost_materials: 0,
  application_deadline: null,
  ship_mode: "venue", seed_creators: 0, seed_pack: "4-pack",
});

const openedKeys = new Set();

export default function EventTracker({ C, supabase, openEventId, openEventKey }) {
  const [events, setEvents] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState("list");
  const [sort, setSort] = useState({ key: "date", dir: "desc" });
  const [calSpan, setCalSpan] = useState(1);
  const [plannerSpan, setPlannerSpan] = useState(4);
  const [calAnchor, setCalAnchor] = useState({ y: 2026, m: 8 });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerEvent, setDrawerEvent] = useState(null);
  const [saving, setSaving] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [perCanCost, setPerCanCost] = useState(1.39);
  const [costByMonth, setCostByMonth] = useState({});
  const [parcelRates, setParcelRates] = useState(FALLBACK_PARCEL);
  const [statuses, setStatuses] = useState(loadStatuses);
  const [manageStatuses, setManageStatuses] = useState(false);
  const saveStatuses = (list) => { setStatuses(list); try { localStorage.setItem(LS_EVENT_STATUSES, JSON.stringify(list)); } catch {} };
  const statusByKey = (k) => statuses.find(s => s.key === k) || statuses[0] || DEFAULT_STATUSES[0];
  const cansFor = (ev) => (ev?.ship_mode === "seeding"
    ? (Number(ev.seed_creators) || 0) * (PACK_CANS[ev.seed_pack] || 6)
    : (Number(ev?.cans_distributed) || 0));
  const parcelRate = (pack) => Number(parcelRates[pack] ?? FALLBACK_PARCEL[pack] ?? FALLBACK_PARCEL["6-pack"]);
  const shippingFor = (ev) => (ev?.ship_mode === "seeding"
    ? +(((Number(ev.seed_creators) || 0) * parcelRate(ev.seed_pack || "4-pack")).toFixed(2))
    : estimateShipping(ev?.cans_distributed, ev?.location));
  const evModelMonth = (ev) => { const [y, mo] = String(ev?.event_date || "").split("-").map(Number); return y ? (y - 2026) * 12 + mo : null; };
  const perCanCostFor = (ev) => { const m = evModelMonth(ev); return (m != null && costByMonth[m] != null) ? costByMonth[m] : perCanCost; };

  const withDerived = (ev) => {
    const key = ev.status || "consideration";
    const mode = STATUS_BUDGET[key] || statusByKey(key).budget || "off";
    const cans = cansFor(ev);
    return {
      ...ev,
      cans_distributed: ev.ship_mode === "seeding" ? cans : ev.cans_distributed,
      cost_product: +((cans * perCanCostFor(ev)).toFixed(2)),
      cost_shipping: shippingFor(ev),
      budget_mode: mode,
      budget_forecast: mode === "forecast",
    };
  };

  useEffect(() => {
    let alive = true, t = null;
    const load = async () => {
      try {
        const { data, error } = await supabase.from("events").select("*").order("event_date", { ascending: false });
        if (error) throw error;
        if (alive) setEvents(data && data.length > 0 ? data : []);
      } catch {
        if (alive) setEvents([]);
      }
      if (alive) setLoaded(true);
    };
    load();
    const ch = supabase?.channel ? supabase.channel("events_screen").on("postgres_changes", { event: "*", schema: "public", table: "events" }, () => { clearTimeout(t); t = setTimeout(load, 400); }).subscribe() : null;
    return () => { alive = false; clearTimeout(t); if (ch) supabase.removeChannel(ch); };
  }, [supabase]);

  useEffect(() => {
    supabase.from("unit_economics").select("cans, pack_mfg_cogs, pack_inbound_freight, is_primary").then(({ data }) => {
      const row = (data || []).find(r => r.is_primary) || (data || [])[0];
      if (row && row.cans) setPerCanCost(+(((Number(row.pack_mfg_cogs) || 0) + (Number(row.pack_inbound_freight) || 0)) / row.cans).toFixed(4));
    });
  }, [supabase]);

  useEffect(() => {
    supabase.from("pack_formats").select("cans, outbound_ship_cost, active").then(({ data }) => {
      if (!data) return;
      const byCans = { 1: "single", 4: "4-pack", 6: "6-pack", 8: "8-pack", 12: "12-pack", 24: "24-pack" };
      const map = {};
      data.forEach((r) => { const k = byCans[r.cans]; if (k && r.outbound_ship_cost != null) map[k] = Number(r.outbound_ship_cost); });
      if (Object.keys(map).length) setParcelRates((prev) => ({ ...prev, ...map }));
    });
  }, [supabase]);

  useEffect(() => {
    supabase.from("growth_forecast").select("model_month, cost_per_can").then(({ data }) => {
      if (!data) return;
      const m = {};
      data.forEach((r) => { if (r.cost_per_can != null && Number(r.cost_per_can) > 0) m[r.model_month] = Number(r.cost_per_can); });
      setCostByMonth(m);
    });
  }, [supabase]);

  const approveProject = (prevStatus, row) => {
    if (!row?.id || String(row.id).startsWith("local_") || !startsProject(prevStatus, row)) return;
    changeGanttDoc(supabase, (raw) => addEventProjectToDoc(raw, row)).catch((e) => console.error("event project:", e?.message || e));
  };

  const saveEvent = async (ev) => {
    setSaving(true);
    const isNew = !ev.id;
    const payload = withDerived(ev);
    if (isNew) { delete payload.id; }
    delete payload.cost_per_can;
    try {
      if (isNew) {
        const { data, error } = await supabase.from("events").insert(payload).select().single();
        if (error) throw error;
        setEvents(prev => [data, ...prev.filter(e => e.id !== ev.id)]);
        approveProject(undefined, data);
      } else {
        const before = events.find(e => e.id === ev.id);
        const { data, error } = await supabase.from("events").update(payload).eq("id", ev.id).select().single();
        if (error) throw error;
        setEvents(prev => prev.map(e => e.id === ev.id ? data : e));
        approveProject(before?.status, data);
      }
    } catch (e) {
      if (isNew) {
        const local = { ...payload, id: "local_" + Date.now() };
        setEvents(prev => [local, ...prev.filter(e => e.id !== ev.id)]);
      } else {
        setEvents(prev => prev.map(e => e.id === ev.id ? ev : e));
      }
      alert("⚠ This event wasn't saved to the database (kept on-screen only, so it will disappear on refresh):\n\n" + (e?.message || e) + "\n\nCheck the events table / your connection and save again.");
    }
    setSaving(false);
    setDrawerOpen(false);
    setDrawerEvent(null);
  };

  const setEventStatus = async (ev, statusKey) => {
    const updated = withDerived({ ...ev, status: statusKey });
    setEvents(prev => prev.map(e => e.id === ev.id ? updated : e));
    if (String(ev.id).startsWith("local_")) return;
    const { status, cost_shipping, cost_product, budget_mode, budget_forecast } = updated;
    try { await supabase.from("events").update({ status, cost_shipping, cost_product, budget_mode, budget_forecast }).eq("id", ev.id); approveProject(ev.status, updated); }
    catch (e) { console.error("status update failed", e); }
  };

  const deleteEvent = async (id) => {
    if (!id.startsWith("local_")) {
      try { await supabase.from("events").delete().eq("id", id); } catch {}
      try { await removeEventTasks(supabase, id); } catch {}
    }
    setEvents(prev => prev.filter(e => e.id !== id));
    setDrawerOpen(false);
    setDrawerEvent(null);
  };

  const audLabel = (ev) => { const a = AUDIENCE_TYPES.find(x => x.value === ev.audience_type); return a ? a.label : (ev.audience_type || ""); };
  const optinsOf = (ev) => (ev.email_optins || 0) + (ev.sms_optins || 0);
  const costOf = (ev) => Number(ev.cost_travel || 0) + Number(ev.cost_product || 0) + Number(ev.cost_shipping || 0) + Number(ev.cost_materials || 0) + Number(ev.cost_other || 0);
  const LIST_COLS = [
    { h: "Event",       key: "name",   num: false, get: (e) => e.name || "" },
    { h: "Date",        key: "date",   num: true,  get: (e) => new Date(e.event_date).getTime() || 0 },
    { h: "Location",    key: "loc",    num: false, get: (e) => e.location || "" },
    { h: "Audience",    key: "aud",    num: false, get: audLabel },
    { h: "Cans",        key: "cans",   num: true,  get: (e) => e.cans_distributed || 0 },
    { h: "Scans",       key: "scans",  num: true,  get: (e) => e.qr_scans || 0 },
    { h: "Opt-ins",     key: "optins", num: true,  get: optinsOf },
    { h: "Redeem",      key: "redeem", num: true,  get: (e) => e.code_redemptions || 0 },
    { h: "Cost",        key: "cost",   num: true,  get: costOf },
    { h: "Scan %",      key: "scanpct",num: true,  get: (e) => (e.cans_distributed > 0 ? (e.qr_scans || 0) / e.cans_distributed : -1) },
    { h: "Opt-in %",    key: "optpct", num: true,  get: (e) => ((e.qr_scans || 0) > 0 ? optinsOf(e) / e.qr_scans : -1) },
    { h: "Status",      key: "status", num: false, get: (e) => (statusByKey(e.status || "consideration").label || "") },
  ];
  const numCol = new Set(["cans", "scans", "optins", "redeem", "cost", "scanpct", "optpct"]);
  const toggleSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "loc" || key === "aud" || key === "status" ? "asc" : "desc" }));

  const sorted = useMemo(() => {
    const col = LIST_COLS.find((c) => c.key === sort.key) || LIST_COLS[1];
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...events].sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      const cmp = col.num ? (va - vb) : String(va).localeCompare(String(vb), undefined, { sensitivity: "base" });
      return cmp * dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, sort, statuses]);

  const calMonths = useMemo(() => {
    const base = calSpan === 12 ? calAnchor.y * 12 : calAnchor.y * 12 + calAnchor.m;
    return Array.from({ length: calSpan }, (_, i) => { const t = base + i; return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  }, [calSpan, calAnchor]);
  const calStep = (dir) => setCalAnchor(a => {
    const step = calSpan === 12 ? dir * 12 : dir;
    const base = (calSpan === 12 ? a.y * 12 : a.y * 12 + a.m) + step;
    return { y: Math.floor(base / 12), m: calSpan === 12 ? 0 : ((base % 12) + 12) % 12 };
  });
  const calToday = () => { const d = new Date(); setCalAnchor({ y: d.getFullYear(), m: d.getMonth() }); };
  const monthShort = (y, m) => new Date(y, m, 1).toLocaleString("en-US", { month: "short", year: "numeric" });
  const calRangeLabel = calSpan === 1
    ? new Date(calMonths[0].y, calMonths[0].m, 1).toLocaleString("en-US", { month: "long", year: "numeric" })
    : calSpan === 12
    ? String(calMonths[0].y)
    : `${monthShort(calMonths[0].y, calMonths[0].m)} – ${monthShort(calMonths[calSpan - 1].y, calMonths[calSpan - 1].m)}`;

  const plannerMonths = useMemo(() => {
    const base = calAnchor.y * 12 + calAnchor.m;
    return Array.from({ length: plannerSpan }, (_, i) => { const t = base + i; return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  }, [plannerSpan, calAnchor]);
  const plannerStep = (dir) => setCalAnchor(a => { const base = a.y * 12 + a.m + dir; return { y: Math.floor(base / 12), m: ((base % 12) + 12) % 12 }; });
  const eventsInMonth = (y, m) => events
    .filter(e => { const [ey, em] = String(e.event_date || "").split("-").map(Number); return ey === y && em - 1 === m; })
    .sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)));
  const plannerRangeLabel = plannerSpan === 1
    ? new Date(plannerMonths[0].y, plannerMonths[0].m, 1).toLocaleString("en-US", { month: "long", year: "numeric" })
    : `${monthShort(plannerMonths[0].y, plannerMonths[0].m)} – ${monthShort(plannerMonths[plannerSpan - 1].y, plannerMonths[plannerSpan - 1].m)}`;

  const totals = useMemo(() => {
    const live = events.filter(e => String(e.status || "").toLowerCase() !== "cancelled");
    const split = eventSpendSplit(events);
    const t = { events: live.length, cans: 0, scans: 0, optins: 0, redemptions: 0, spend: split.spent, forecast: split.forecast, considering: split.considering, consideringCount: split.consideringCount };
    live.forEach(e => {
      t.cans += e.cans_distributed || 0;
      t.scans += e.qr_scans || 0;
      t.optins += (e.email_optins || 0) + (e.sms_optins || 0);
      t.redemptions += e.code_redemptions || 0;
    });
    t.scanRate = t.cans > 0 ? ((t.scans / t.cans) * 100).toFixed(1) : "—";
    t.optinRate = t.scans > 0 ? ((t.optins / t.scans) * 100).toFixed(1) : "—";
    t.costPerOptin = t.optins > 0 ? (t.spend / t.optins).toFixed(2) : "—";
    t.costPerRedemption = t.redemptions > 0 ? (t.spend / t.redemptions).toFixed(2) : "—";
    return t;
  }, [events]);

  const productCostFor = (ev) => +((cansFor(ev) * perCanCostFor(ev)).toFixed(2));
  const openNew = () => { setDrawerEvent(emptyEvent()); setDrawerOpen(true); };
  const openEdit = (ev) => { setDrawerEvent({ ...ev }); setDrawerOpen(true); };
  useEffect(() => {
    const key = `${openEventId}:${openEventKey ?? ""}`;
    if (!openEventId || !loaded || openedKeys.has(key)) return;
    const ev = events.find((e) => String(e.id) === String(openEventId));
    if (ev) { openedKeys.add(key); openEdit(ev); }
  }, [openEventId, openEventKey, loaded, events]);
  const closeDrawer = () => {
    const ev = drawerEvent;
    if (ev && (ev.name || "").trim()) saveEvent(ev);
    else { setDrawerOpen(false); setDrawerEvent(null); }
  };
  const discardDrawer = () => { setDrawerOpen(false); setDrawerEvent(null); };
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => { if (e.key === "Escape") closeDrawer(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const iS = { width: "100%", padding: "6px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const bP = { padding: "6px 16px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "6px 16px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13.5 };

  if (!loaded) return <div style={{ padding: 40, textAlign: "center", color: C.muted }}>Loading events...</div>;

  return (
    <div style={{ padding: "16px 20px", margin: "0 auto" }}>

      {}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", color: C.text }}>Event Performance</h1>
          <button onClick={() => setHelpOpen(p => !p)} style={{ ...bG, padding: "2px 8px", fontSize: 13, borderRadius: 12 }} title="Measurement philosophy">?</button>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {["list", "planner", "calendar", "scorecard"].map(v => (
            <button key={v} onClick={() => setView(v)} style={{ ...bG, padding: "4px 10px", fontSize: 12, fontWeight: 600, color: view === v ? C.accent : C.muted, borderColor: view === v ? C.accent : C.borderLight }}>{v}</button>
          ))}
          <button onClick={openNew} style={bP}>+ Log Event</button>
        </div>
      </div>

      {}
      {helpOpen && (
        <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 8, padding: "16px 20px", marginBottom: 16, lineHeight: 1.7, fontSize: 13.5, color: C.muted }}>
          <div style={{ fontFamily: "inherit", fontWeight: 800, color: C.text, marginBottom: 8, fontSize: 15 }}>Why there's no clean conversion number from events</div>
          <p style={{ margin: "0 0 8px" }}>Direct event-to-purchase attribution is largely impossible — someone who tries a can at Lux, remembers TenPlus two weeks later, and types the URL directly will show as organic/direct traffic in Shopify with no event link. The fields in this tracker give you the best available composite signal:</p>
          <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>
            <li><strong style={{ color: C.text }}>QR scans</strong> = people curious enough to take action in the moment (Bitly dashboard)</li>
            <li><strong style={{ color: C.text }}>Email opt-ins</strong> = people who want an ongoing relationship (Klaviyo → Lists → filter by event tag)</li>
            <li><strong style={{ color: C.text }}>Code redemptions</strong> = the only clean direct-attribution signal — use a unique code per event (Shopify → Discounts → Usage)</li>
            <li><strong style={{ color: C.text }}>DTC lift</strong> = watch your daily order baseline before vs. after each event (Shopify → Analytics → Sales over time)</li>
            <li><strong style={{ color: C.text }}>Branded search</strong> = "TenPlus" query volume in Google Search Console — spikes in the 1–2 weeks post-event are a proxy for awareness</li>
          </ul>
          <p style={{ margin: 0, fontStyle: "italic" }}>Treat the composite picture, not any single number, as the signal.</p>
        </div>
      )}

      {}
      {}
      <TileRow min={190} style={{ marginBottom: 12 }}>
        <Tile C={C} value={totals.events} label="Events" />
        <Tile C={C} tone="violet" value={totals.cans.toLocaleString()} label="Cans out" />
        <Tile C={C} tone="gold" value={"$" + totals.spend.toLocaleString()} label="Spent" sub="Completed events" />
        <Tile C={C} tone="teal" value={"$" + totals.forecast.toLocaleString()} label="Forecast" sub={totals.consideringCount ? `Budgeted + registered · $${totals.considering.toLocaleString()} in consideration or planning, not counted` : "Budgeted + registered"} />
        <Tile C={C} value={totals.costPerOptin === "—" ? "—" : "$" + totals.costPerOptin} label="Cost / opt-in" sub={totals.costPerRedemption === "—" ? "No redemptions yet" : "$" + totals.costPerRedemption + " / redemption"} />
      </TileRow>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
        {[
          { label: "QR scans", value: totals.scans.toLocaleString() },
          { label: "Scan rate", value: totals.scanRate === "—" ? "—" : totals.scanRate + "%" },
          { label: "Opt-ins", value: totals.optins.toLocaleString() },
          { label: "Opt-in rate", value: totals.optinRate === "—" ? "—" : totals.optinRate + "%" },
          { label: "Redemptions", value: totals.redemptions.toLocaleString() },
        ].map(m => (
          <div key={m.label} style={{ background: C.inset || C.card, borderRadius: 12, padding: "10px 14px", minWidth: 120, display: "flex", flexDirection: "column", gap: 2 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 || C.muted }}>{m.label}</div>
            <div style={{ fontSize: 19, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{m.value}</div>
          </div>
        ))}
      </div>

      {}
      {view === "list" && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid " + C.border }}>
                {LIST_COLS.map(({ h, key }) => {
                  const active = sort.key === key;
                  return (
                    <th key={h} onClick={() => toggleSort(key)} title={`Sort by ${h}`} style={{ textAlign: numCol.has(key) ? "right" : "left", padding: "8px 7px", fontFamily: "'Inter','Inter',sans-serif", fontSize: 12, fontWeight: active ? 700 : 500, color: active ? C.text : C.muted, whiteSpace: "nowrap", cursor: "pointer", userSelect: "none" }}>
                      {h}
                      <span style={{ marginLeft: 4, opacity: active ? 1 : 0.25, fontSize: 12 }}>{active ? (sort.dir === "asc" ? "▲" : "▼") : "▲"}</span>
                      {h === "Status" && <button onClick={(e) => { e.stopPropagation(); setManageStatuses(true); }} title="Manage status options" style={{ marginLeft: 6, background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0 }}>⚙</button>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.map(ev => {
                const cans = ev.cans_distributed || 0;
                const scans = ev.qr_scans || 0;
                const optins = (ev.email_optins || 0) + (ev.sms_optins || 0);
                const cost = Number(ev.cost_travel || 0) + Number(ev.cost_product || 0) + Number(ev.cost_shipping || 0) + Number(ev.cost_materials || 0) + Number(ev.cost_other || 0);
                const scanRate = cans > 0 ? ((scans / cans) * 100).toFixed(1) + "%" : "—";
                const optinRate = scans > 0 ? ((optins / scans) * 100).toFixed(1) + "%" : "—";
                const aud = AUDIENCE_TYPES.find(a => a.value === ev.audience_type);
                return (
                  <tr key={ev.id} onClick={() => openEdit(ev)} style={{ borderBottom: "1px solid " + C.border, cursor: "pointer" }}
                    onMouseEnter={e => e.currentTarget.style.background = C.cardHover}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ padding: "8px 8px", fontWeight: 600, color: C.text, maxWidth: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={ev.name}>{ev.name}</td>
                    <td style={{ padding: "8px 7px", color: C.muted, whiteSpace: "nowrap" }} title={`${ev.event_date}${ev.end_date && ev.end_date !== ev.event_date ? ` → ${ev.end_date}` : ""}`}>{shortRange(ev.event_date, ev.end_date)}</td>
                    <td style={{ padding: "8px 7px", color: C.muted, maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={ev.location || ""}>{ev.location || "—"}</td>
                    <td style={{ padding: "8px 7px", color: C.muted, maxWidth: 96, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{aud ? aud.label : ev.audience_type || "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{cans || "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{scans || "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{optins || "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{ev.code_redemptions || "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{cost > 0 ? "$" + cost.toLocaleString() : "—"}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{scanRate}</td>
                    <td style={{ padding: "8px 6px", color: C.text, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{optinRate}</td>
                    <td style={{ padding: "6px 7px" }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        <select value={ev.status || "consideration"} onChange={e => setEventStatus(ev, e.target.value)}
                          style={{ background: C.inputBg, border: "1px solid " + statusByKey(ev.status || "consideration").color + "66", borderRadius: 4, padding: "3px 6px", fontSize: 12, fontWeight: 700, color: statusByKey(ev.status || "consideration").color, cursor: "pointer", outline: "none" }}>
                          {statuses.map(s => <option key={s.key} value={s.key} style={{ color: C.text, background: C.card }}>{s.label}</option>)}
                        </select>
                        {eventBudgetMode(ev) === "forecast" && <span title="Cost forecast into the Budget on the event date" style={{ fontSize: 13.5, color: "#4ECDC4" }}>$</span>}
                        {eventBudgetMode(ev) === "actual" && <span title="Booked as an actual expense on the event date" style={{ fontSize: 13, color: "#2ECC71" }}>✓</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {sorted.length === 0 && (
                <tr><td colSpan={12} style={{ padding: 30, textAlign: "center", color: C.muted }}>No events logged yet. Click "+ Log Event" to get started.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {}
      {view === "planner" && (
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button onClick={() => plannerStep(-1)} title="Previous" style={{ ...bG, padding: "4px 10px", fontSize: 14, lineHeight: 1 }}>‹</button>
              <span style={{ fontFamily: "inherit", fontSize: 16, fontWeight: 800, color: C.text, minWidth: 150, textAlign: "center" }}>{plannerRangeLabel}</span>
              <button onClick={() => plannerStep(1)} title="Next" style={{ ...bG, padding: "4px 10px", fontSize: 14, lineHeight: 1 }}>›</button>
              <button onClick={calToday} style={{ ...bG, padding: "4px 10px", fontSize: 13 }}>Today</button>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {[[1, "1 month"], [4, "4 months"], [6, "6 months"], [12, "12 months"]].map(([n, l]) => (
                <button key={n} onClick={() => setPlannerSpan(n)} style={{ ...bG, padding: "4px 10px", fontSize: 12, fontWeight: 600, color: plannerSpan === n ? C.accent : C.muted, borderColor: plannerSpan === n ? C.accent : C.borderLight }}>{l}</button>
              ))}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${plannerSpan === 1 ? 320 : 250}px, 1fr))`, gap: 14, alignItems: "start" }}>
            {plannerMonths.map(({ y, m }) => {
              const monthEvents = eventsInMonth(y, m);
              return (
                <div key={y + "-" + m} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "14px 16px", minHeight: 90 }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", borderBottom: "1px solid " + C.border, paddingBottom: 8, marginBottom: 10 }}>
                    <span style={{ fontFamily: "'Inter','Inter',sans-serif", fontSize: 13.5, fontWeight: 700, color: "#E2F74B" }}>
                      {new Date(y, m, 1).toLocaleString("en-US", { month: "long" })}
                    </span>
                    <span style={{ fontSize: 13, color: C.muted, fontVariantNumeric: "tabular-nums" }}>'{String(y).slice(2)}</span>
                  </div>
                  {monthEvents.length === 0 ? (
                    <div style={{ fontSize: 13, color: C.muted, opacity: 0.5, paddingTop: 2 }}>—</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      {monthEvents.map(ev => {
                        const dot = statusByKey(ev.status || "consideration").color;
                        return (
                          <div key={ev.id} onClick={() => openEdit(ev)} style={{ cursor: "pointer" }}
                            onMouseEnter={e => e.currentTarget.style.opacity = 0.75}
                            onMouseLeave={e => e.currentTarget.style.opacity = 1}>
                            <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}>
                              <span style={{ width: 7, height: 7, borderRadius: "50%", background: dot, flexShrink: 0 }} />
                              <span style={{ fontSize: 15, fontWeight: 700, color: C.text, lineHeight: 1.3 }}>{ev.name}</span>
                            </div>
                            {ev.notes && <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5, marginLeft: 14, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{ev.notes}</div>}
                            {ev.discount_code && <div style={{ fontSize: 13, fontFamily: "'JetBrains Mono',monospace", fontWeight: 600, color: "#E2F74B", marginLeft: 14, marginTop: 3 }}>{ev.discount_code}</div>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {}
      {view === "calendar" && (
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button onClick={() => calStep(-1)} title="Previous" style={{ ...bG, padding: "4px 10px", fontSize: 14, lineHeight: 1 }}>‹</button>
              <span style={{ fontFamily: "inherit", fontSize: 16, fontWeight: 800, color: C.text, minWidth: 150, textAlign: "center" }}>{calRangeLabel}</span>
              <button onClick={() => calStep(1)} title="Next" style={{ ...bG, padding: "4px 10px", fontSize: 14, lineHeight: 1 }}>›</button>
              <button onClick={calToday} style={{ ...bG, padding: "4px 10px", fontSize: 13 }}>Today</button>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {[[1, "1 month"], [4, "4 months"], [6, "6 months"], [12, "12 months"]].map(([n, l]) => (
                <button key={n} onClick={() => setCalSpan(n)} style={{ ...bG, padding: "4px 10px", fontSize: 12, fontWeight: 600, color: calSpan === n ? C.accent : C.muted, borderColor: calSpan === n ? C.accent : C.borderLight }}>{l}</button>
              ))}
            </div>
          </div>
          {}
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 16px", marginBottom: 14, padding: "8px 12px", background: C.card, border: "1px solid " + C.border, borderRadius: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>Bar colour = status</span>
            {statuses.map(s => (
              <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 16, height: 8, borderRadius: 2, background: s.color, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: C.text }}>{s.label}</span>
              </span>
            ))}
            <MoreInfo inline style={{ fontSize: 12.5, color: C.muted, fontStyle: "italic" }}>Multi-day events span their full run.</MoreInfo>
          </div>
          {calSpan === 1 ? (
            <MonthGrid {...calMonths[0]} compact={false} C={C} statusByKey={statusByKey} events={events} onEventClick={openEdit} />
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${calSpan === 12 ? 210 : 300}px, 1fr))`, gap: 14 }}>
              {calMonths.map(mm => (
                <MonthGrid key={mm.y + "-" + mm.m} {...mm} compact C={C} statusByKey={statusByKey} events={events} onEventClick={openEdit} />
              ))}
            </div>
          )}
          {events.length === 0 && (
            <div style={{ padding: 30, textAlign: "center", color: C.muted }}>No events logged yet. Click "+ Log Event" to get started.</div>
          )}
        </div>
      )}

      {}
      {view === "scorecard" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300, 1fr))", gap: 12 }}>
          {sorted.map(ev => {
            const cost = Number(ev.cost_travel || 0) + Number(ev.cost_product || 0) + Number(ev.cost_shipping || 0) + Number(ev.cost_materials || 0) + Number(ev.cost_other || 0);
            return (
              <div key={ev.id} onClick={() => openEdit(ev)} style={{
                background: C.card, border: "1px solid " + C.border, borderRadius: 8, padding: 16, cursor: "pointer",
              }} onMouseEnter={e => e.currentTarget.style.borderColor = C.accent + "60"} onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                  <div>
                    <div style={{ fontFamily: "inherit", fontSize: 16, fontWeight: 800, color: C.text, marginBottom: 2 }}>{ev.name}</div>
                    <div style={{ fontSize: 12, color: C.muted }}>{ev.event_date}{ev.location ? " · " + ev.location : ""}</div>
                  </div>
                  <StatusPill statusKey={ev.status || "consideration"} statuses={statuses} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                  {[
                    { label: "QR Scans", value: ev.qr_scans || 0 },
                    { label: "Opt-ins", value: (ev.email_optins || 0) + (ev.sms_optins || 0) },
                    { label: "Redemptions", value: ev.code_redemptions || 0 },
                    { label: "IG Follows", value: ev.new_ig_follows || 0 },
                  ].map(m => (
                    <div key={m.label}>
                      <div style={{ fontFamily: "'Inter','Inter',sans-serif", fontSize: 12, fontWeight: 500, color: C.muted }}>{m.label}</div>
                      <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 20, fontWeight: 600, color: C.text }}>{m.value}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 12, color: C.muted }}>Total cost: {cost > 0 ? "$" + cost.toLocaleString() : "—"}</div>
              </div>
            );
          })}
          {sorted.length === 0 && (
            <div style={{ padding: 30, textAlign: "center", color: C.muted, gridColumn: "1 / -1" }}>No events logged yet.</div>
          )}
        </div>
      )}

      {}
      {drawerOpen && drawerEvent && (
        <>
          <div onClick={closeDrawer} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 300 }} />
          <div style={{
            position: "fixed", right: 0, top: 0, bottom: 0, width: Math.min(520, window.innerWidth - 20),
            background: C.modalBg, borderLeft: "1px solid " + C.border, zIndex: 301,
            overflowY: "auto", padding: "24px 28px",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <div>
                <span style={{ fontFamily: "inherit", fontSize: 17, fontWeight: 800, color: C.text }}>{drawerEvent.id ? "Edit Event" : "Log New Event"}</span>
                <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>{drawerEvent.id || (drawerEvent.name || "").trim() ? "Saved when you close this — click outside, ×, or Esc" : "Give it a name and it's saved when you close this"}</MoreInfo>
              </div>
              <button onClick={closeDrawer} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 20, lineHeight: 1 }}>×</button>
            </div>

            {}
            <SectionLabel text="Event basics" />
            <Field label="Event name" iS={iS}>
              <input value={drawerEvent.name} onChange={e => setDrawerEvent(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Lux Halloween – Scottsdale" style={iS} />
            </Field>
            <Field label="Link" iS={iS}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input value={drawerEvent.link || ""} onChange={e => setDrawerEvent(p => ({ ...p, link: e.target.value }))} placeholder="https:// — event page, ticket, brief…" style={iS} />
                {drawerEvent.link && <a href={drawerEvent.link} target="_blank" rel="noreferrer" title="Open link" style={{ color: "#7B8CDE", fontSize: 14, textDecoration: "none", flexShrink: 0 }}>↗</a>}
              </div>
            </Field>
            <Field label="Organiser email" iS={iS}>
              <input value={drawerEvent.contact_email || ""} onChange={e => setDrawerEvent(p => ({ ...p, contact_email: e.target.value.trim() || null }))} placeholder="organiser@…" style={iS} />
            </Field>
            <Field label="Status" iS={iS}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select value={drawerEvent.status || "consideration"} onChange={e => setDrawerEvent(p => ({ ...p, status: e.target.value }))} style={{ ...iS, cursor: "pointer", flex: 1 }}>
                  {statuses.map(s => <option key={s.key} value={s.key}>{s.label}{s.budget === "forecast" ? " — forecasts budget" : s.budget === "actual" ? " — actual expense" : ""}</option>)}
                </select>
                <button type="button" onClick={() => setManageStatuses(true)} title="Add / edit / remove status options" style={{ background: "none", border: "1px solid " + C.borderLight, borderRadius: 4, color: C.muted, cursor: "pointer", fontSize: 13, padding: "6px 10px", whiteSpace: "nowrap" }}>⚙ Edit</button>
              </div>
            </Field>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <Field label="Start date" iS={iS} flex={1}>
                <input type="date" value={drawerEvent.event_date}
                  onChange={e => setDrawerEvent(p => { const start = e.target.value; const end = (p.end_date && p.end_date < start) ? start : p.end_date; return { ...p, event_date: start, end_date: end }; })} style={iS} />
              </Field>
              <Field label="End date" iS={iS} flex={1}>
                <input type="date" min={drawerEvent.event_date} value={drawerEvent.end_date || drawerEvent.event_date}
                  onChange={e => setDrawerEvent(p => ({ ...p, end_date: (e.target.value && e.target.value > p.event_date) ? e.target.value : null }))} style={iS} />
              </Field>
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 12, color: "#8A8A8A", fontWeight: 600, marginBottom: 3 }}>Days</div>
                <input type="number" min="1" value={eventDays(drawerEvent)}
                  onChange={e => { const n = Math.max(1, parseInt(e.target.value) || 1); setDrawerEvent(p => ({ ...p, end_date: n <= 1 ? null : isoAddDays(p.event_date, n - 1) })); }}
                  title="Number of days the event runs (sets the end date)"
                  style={{ ...iS, width: 62, textAlign: "center", fontFamily: "JetBrains Mono, monospace" }} />
              </div>
            </div>
            <Field label="Application / booth deadline" iS={iS}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="date" value={drawerEvent.application_deadline || ""}
                  onChange={e => setDrawerEvent(p => ({ ...p, application_deadline: e.target.value || null }))} style={{ ...iS, flex: 1 }} />
                {drawerEvent.application_deadline && (() => {
                  const d = Math.round((new Date(drawerEvent.application_deadline + "T00:00:00") - new Date(new Date().toISOString().slice(0, 10) + "T00:00:00")) / 86400000);
                  const col = d < 0 ? "#FF6B6B" : d <= 10 ? "#FFB347" : C.muted;
                  return <span style={{ fontSize: 13, color: col, whiteSpace: "nowrap" }}>{d < 0 ? `${Math.abs(d)}d past` : d === 0 ? "due today" : `in ${d}d`}</span>;
                })()}
              </div>
              <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>You’ll get a reminder in your inbox when this is 10 days out.</MoreInfo>
            </Field>
            <Field label="Location" iS={iS}>
              <input value={drawerEvent.location || ""} onChange={e => setDrawerEvent(p => ({ ...p, location: e.target.value }))} placeholder="City / venue" style={iS} />
            </Field>
            <div style={{ display: "flex", gap: 8 }}>
              <Field label="Audience type" iS={iS} flex={1}>
                <select value={drawerEvent.audience_type || "other"} onChange={e => setDrawerEvent(p => ({ ...p, audience_type: e.target.value }))} style={iS}>
                  {AUDIENCE_TYPES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </Field>
              <Field label="Discount code" iS={iS} flex={1}>
                <input value={drawerEvent.discount_code || ""} onChange={e => setDrawerEvent(p => ({ ...p, discount_code: e.target.value }))} placeholder="e.g. LUXFALL" style={iS} />
              </Field>
            </div>
            <Field label="Notes" iS={iS}>
              <textarea value={drawerEvent.notes || ""} onChange={e => setDrawerEvent(p => ({ ...p, notes: e.target.value }))} rows={3} placeholder="Freeform notes..." style={{ ...iS, resize: "vertical", lineHeight: 1.5 }} />
            </Field>

            <SectionLabel text="Tasks" />
            <EventTasks C={C} supabase={supabase} event={drawerEvent} iS={iS} bP={bP} />
            <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: -2, marginBottom: 6 }}>Each task is also a Gantt task in Events &amp; Activation — ticking it here or there is the same record. No due date = the event's first day.</MoreInfo>

            {}
            <SectionLabel text="What we handed out" />
            {}
            <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <NumField label="Cans distributed" value={drawerEvent.cans_distributed} field="cans_distributed" set={setDrawerEvent} iS={iS} />
              <div style={{ marginBottom: 8, flex: 1 }}>
                <div style={{ fontSize: 12, color: "#8A8A8A", fontWeight: 600, marginBottom: 3 }}>Product cost (auto)</div>
                <div style={{ ...iS, display: "flex", alignItems: "center", background: "transparent", color: C.text, fontFamily: "JetBrains Mono, monospace" }}>
                  ${productCostFor(drawerEvent).toFixed(2)}
                </div>
                <MoreInfo style={{ fontSize: 12, color: "#8A8A8A", marginTop: 3 }}>at ${perCanCostFor(drawerEvent).toFixed(2)}/can{perCanCostFor(drawerEvent) !== perCanCost ? " (this month's run layer)" : ""} · plans into Budget on the event date</MoreInfo>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <NumField label="Travel cost ($)" value={drawerEvent.cost_travel} field="cost_travel" set={setDrawerEvent} iS={iS} step="0.01" />
              <NumField label="Marketing materials ($)" value={drawerEvent.cost_materials} field="cost_materials" set={setDrawerEvent} iS={iS} step="0.01" />
              <NumField label="Other costs ($)" value={drawerEvent.cost_other} field="cost_other" set={setDrawerEvent} iS={iS} step="0.01" />
            </div>
            <MoreInfo style={{ fontSize: 12, color: "#8A8A8A", marginTop: -4, marginBottom: 6 }}>Materials = POP, displays, banners, swag, sampling supplies, promo-staff spend for this event.</MoreInfo>
            <div style={{ fontSize: 13, color: C.accent, fontWeight: 600, marginTop: 2, marginBottom: 8 }}>
              Total cost: ${(Number(drawerEvent.cost_travel || 0) + productCostFor(drawerEvent) + shippingFor(drawerEvent) + Number(drawerEvent.cost_materials || 0) + Number(drawerEvent.cost_other || 0)).toFixed(2)}
              <span style={{ color: C.muted, fontWeight: 400 }}> · incl. ~${shippingFor(drawerEvent).toFixed(2)} {drawerEvent.ship_mode === "seeding" ? "parcel shipping" : "est. shipping"}</span>
            </div>

            {}
            {eventBudgetMode(withDerived(drawerEvent)) !== "off" && (() => {
              const mode = eventBudgetMode(withDerived(drawerEvent));
              const seeding = drawerEvent.ship_mode === "seeding";
              const cans = cansFor(drawerEvent);
              const product = productCostFor(drawerEvent);
              const shipping = shippingFor(drawerEvent);
              const travel = Number(drawerEvent.cost_travel) || 0;
              const materials = Number(drawerEvent.cost_materials) || 0;
              const other = Number(drawerEvent.cost_other) || 0;
              const d = new Date(drawerEvent.event_date);
              const monthLabel = isNaN(d.getTime()) ? "—" : d.toLocaleString("en-US", { month: "long", year: "numeric" });
              const cases = Math.ceil(cans / SHIP_CASE_PACK);
              const zone = shipZone(drawerEvent.location);
              const creators = Number(drawerEvent.seed_creators) || 0;
              const accent = mode === "actual" ? "#2ECC71" : "#4ECDC4";
              const line = (l, v, tag, tagColor) => (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "3px 0", fontSize: 13 }}>
                  <span style={{ color: C.text }}>{l}</span>
                  <span style={{ whiteSpace: "nowrap" }}><span style={{ fontFamily: "JetBrains Mono, monospace", color: C.text }}>${v.toFixed(2)}</span><span style={{ fontSize: 12, fontWeight: 700, color: tagColor, background: tagColor + "22", padding: "1px 5px", borderRadius: 3, marginLeft: 6 }}>{tag}</span></span>
                </div>
              );
              return (
                <div style={{ marginTop: 4, marginBottom: 10, border: "1px solid " + accent + "55", background: accent + "10", borderRadius: 6, padding: "10px 12px" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: accent, marginBottom: 6 }}>✓ {mode === "actual" ? `Booked as actual in ${monthLabel}` : `Forecast into ${monthLabel} budget`}</div>
                  {line("Product giveaway", product, "COGS", "#4ECDC4")}
                  {line(seeding ? `Shipping · ${creators} creator parcel${creators === 1 ? "" : "s"}` : `Shipping · est. KC → ${drawerEvent.location || "venue"}`, shipping, "COGS", "#4ECDC4")}
                  {line("Travel", travel, "GTM", "#7B8CDE")}
                  {materials > 0 && line("Marketing materials", materials, "GTM", "#7B8CDE")}
                  {other > 0 && line("Other", other, "GTM", "#7B8CDE")}
                  <div style={{ borderTop: "1px solid " + C.borderLight, marginTop: 6, paddingTop: 6, display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 700 }}>
                    <span style={{ color: C.text }}>Total budgeted</span>
                    <span style={{ fontFamily: "JetBrains Mono, monospace", color: C.text }}>${(product + shipping + travel + materials + other).toFixed(2)}</span>
                  </div>
                  <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 5, lineHeight: 1.5 }}>
                    {seeding
                      ? `Shipping: ${creators} parcel${creators === 1 ? "" : "s"} × $${parcelRate(drawerEvent.seed_pack || "4-pack").toFixed(2)} (real DTC rate — creators don't pay it).`
                      : `Shipping estimate: ${cases} case${cases !== 1 ? "s" : ""} × $${SHIP_BASE_PER_CASE} × ${zone.toFixed(2)}× zone (from Kansas City).`}
                    {" "}Product + shipping → COGS; travel + other → GTM — all in {monthLabel}.
                  </MoreInfo>
                </div>
              );
            })()}

            {}
            <SectionLabel text="Trackable signals" sub="entered after the event" />
            <div style={{ display: "flex", gap: 8 }}>
              <NumField label="QR scans" value={drawerEvent.qr_scans} field="qr_scans" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.qr_scans} />
              <NumField label="Email opt-ins" value={drawerEvent.email_optins} field="email_optins" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.email_optins} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <NumField label="SMS opt-ins" value={drawerEvent.sms_optins} field="sms_optins" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.sms_optins} />
              <NumField label="New IG followers (48hr)" value={drawerEvent.new_ig_follows} field="new_ig_follows" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.new_ig_follows} />
            </div>
            <NumField label="Discount code redemptions" value={drawerEvent.code_redemptions} field="code_redemptions" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.code_redemptions} />

            {}
            <SectionLabel text="DTC lift" sub="entered 7 and 30 days post-event" />
            <div style={{ display: "flex", gap: 8 }}>
              <NumField label="DTC orders (7-day)" value={drawerEvent.dtc_orders_7d} field="dtc_orders_7d" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.dtc_orders_7d} />
              <NumField label="DTC orders (30-day)" value={drawerEvent.dtc_orders_30d} field="dtc_orders_30d" set={setDrawerEvent} iS={iS} tooltip={TOOLTIPS.dtc_orders_30d} />
            </div>
            <Field label="Branded search lift" iS={iS}>
              <Tooltip text={TOOLTIPS.branded_search_lift}>
                <span style={{ fontSize: 12, color: C.muted }}>Branded search lift</span>
              </Tooltip>
              <input value={drawerEvent.branded_search_lift || ""} onChange={e => setDrawerEvent(p => ({ ...p, branded_search_lift: e.target.value }))} placeholder='e.g. "TenPlus queries up 40% in GSC week following event"' style={iS} />
            </Field>

            {}
            <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 12, borderTop: "1px solid " + C.border }}>
              <div>
                {drawerEvent.id && (
                  <DeleteButton onConfirm={() => deleteEvent(drawerEvent.id)} C={C} bG={bG} bP={bP} />
                )}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {!drawerEvent.id && <button onClick={discardDrawer} style={{ ...bG, color: "#FF6B6B", borderColor: "#FF6B6B55" }}>Discard</button>}
                <button onClick={closeDrawer} disabled={saving} style={{ ...bP, opacity: saving ? 0.5 : 1 }}>{saving ? "Saving…" : "Close"}</button>
              </div>
            </div>
          </div>
        </>
      )}

      {}
      {manageStatuses && (
        <>
          <div onClick={() => setManageStatuses(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 310 }} />
          <div style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: Math.min(460, window.innerWidth - 20), maxHeight: "80vh", overflowY: "auto", background: C.modalBg, border: "1px solid " + C.border, borderRadius: 10, zIndex: 311, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <span style={{ fontFamily: "inherit", fontSize: 16, fontWeight: 800, color: C.text }}>Event statuses</span>
              <button onClick={() => setManageStatuses(false)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 18 }}>×</button>
            </div>
            <MoreInfo style={{ fontSize: 13, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>Add, rename, recolor or remove. <b style={{ color: C.text }}>Budget</b>: <i>Forecast</i> pushes the event's costs into the Budget column; <i>Actual</i> books them as a real expense — both on the event's month.</MoreInfo>
            {statuses.map((s, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                <input type="color" value={s.color} onChange={e => { const l = [...statuses]; l[i] = { ...s, color: e.target.value }; saveStatuses(l); }} style={{ width: 26, height: 26, border: "none", background: "none", cursor: "pointer", padding: 0, flexShrink: 0 }} />
                <input value={s.label} onChange={e => { const l = [...statuses]; l[i] = { ...s, label: e.target.value }; saveStatuses(l); }} style={{ ...iS, flex: 1 }} />
                <select value={s.budget || "off"} onChange={e => { const l = [...statuses]; l[i] = { ...s, budget: e.target.value }; saveStatuses(l); }} title="Budget behavior" style={{ background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, padding: "5px 6px", fontSize: 12, color: C.text, cursor: "pointer", outline: "none" }}>
                  <option value="off">No budget</option>
                  <option value="forecast">Forecast</option>
                  <option value="actual">Actual</option>
                </select>
                <button onClick={() => saveStatuses(statuses.filter((_, j) => j !== i))} title="Remove" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 15, flexShrink: 0 }}>×</button>
              </div>
            ))}
            <button onClick={() => saveStatuses([...statuses, { key: "s_" + Date.now(), label: "New status", color: "#8A8A8A", forecast: false }])} style={{ marginTop: 6, fontSize: 13.5, fontWeight: 600, color: C.accent, background: "none", border: "1px dashed " + C.borderLight, borderRadius: 6, padding: "6px 12px", cursor: "pointer" }}>+ Add status</button>
          </div>
        </>
      )}
    </div>
  );
}

function MonthGrid({ y, m, compact, C, statusByKey, events, onEventClick }) {
  const today = new Date();
  const isToday = (d) => today.getFullYear() === y && today.getMonth() === m && today.getDate() === d;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const startDow = new Date(y, m, 1).getDay();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const dow = compact ? ["S", "M", "T", "W", "T", "F", "S"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const colFor = (ev) => statusByKey(ev.status || "consideration").color;
  const monthTitle = new Date(y, m, 1).toLocaleString("en-US", { month: compact ? "short" : "long", year: "numeric" });

  const parse = (s) => (s ? new Date(s + "T00:00:00") : null);
  const mStart = new Date(y, m, 1), mEnd = new Date(y, m, daysInMonth);
  const spans = [];
  for (const ev of events) {
    const s = parse(ev.event_date); if (!s) continue;
    let e = parse(ev.end_date); if (!e || e < s) e = s;
    if (e < mStart || s > mEnd) continue;
    spans.push({ ev, startDay: s < mStart ? 1 : s.getDate(), endDay: e > mEnd ? daysInMonth : e.getDate() });
  }
  spans.sort((a, b) => a.startDay - b.startDay || b.endDay - a.endDay);
  const laneEnds = [];
  for (const sp of spans) {
    let lane = laneEnds.findIndex((end) => end < sp.startDay);
    if (lane === -1) { lane = laneEnds.length; }
    laneEnds[lane] = sp.endDay; sp.lane = lane;
  }
  const maxLanes = compact ? 3 : laneEnds.length;
  const laneCount = Math.min(laneEnds.length, maxLanes);
  const barH = compact ? 5 : 15, gap = 2;
  const cellMin = compact ? 34 : 92;
  const spanAt = (d, lane) => spans.find((s) => s.lane === lane && d >= s.startDay && d <= s.endDay);
  const overflowAt = (d) => spans.filter((s) => s.lane >= maxLanes && d >= s.startDay && d <= s.endDay).length;

  return (
    <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 8, overflow: "hidden" }}>
      {compact && <div style={{ padding: "6px 10px", fontFamily: "inherit", fontSize: 14.5, fontWeight: 800, color: C.text, borderBottom: "1px solid " + C.border }}>{monthTitle}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
        {dow.map((d, i) => (
          <div key={i} style={{ textAlign: "center", padding: compact ? "3px 0" : "6px 0", fontSize: compact ? 8 : 9.5, fontWeight: 600, color: C.muted, borderBottom: "1px solid " + C.border }}>{d}</div>
        ))}
        {cells.map((d, i) => {
          const wStart = i % 7 === 0;
          const over = d ? overflowAt(d) : 0;
          return (
            <div key={i} style={{ minHeight: cellMin, borderRight: (i % 7 !== 6) ? "1px solid " + C.border : "none", borderBottom: "1px solid " + C.border, padding: compact ? "2px 0 3px" : "4px 0", background: d ? "transparent" : C.inputBg + "40", overflow: "hidden" }}>
              {d && (
                <div style={{ fontSize: compact ? 9 : 11, fontWeight: isToday(d) ? 700 : 500, color: isToday(d) ? C.accent : C.muted, textAlign: compact ? "center" : "left", padding: compact ? "0" : "0 5px", marginBottom: 2 }}>
                  {isToday(d) ? <span style={{ background: C.accent, color: C.bg, borderRadius: "50%", padding: compact ? "0 4px" : "1px 6px", display: "inline-block" }}>{d}</span> : d}
                </div>
              )}
              {d && Array.from({ length: laneCount }).map((_, lane) => {
                const sp = spanAt(d, lane);
                if (!sp) return <div key={lane} style={{ height: barH, marginBottom: gap }} />;
                const col = colFor(sp.ev);
                const isStart = d === sp.startDay, isEnd = d === sp.endDay;
                const showName = !compact && (isStart || wStart);
                return (
                  <div key={lane} onClick={() => onEventClick(sp.ev)}
                    title={`${sp.ev.name}${sp.ev.location ? " · " + sp.ev.location : ""}${sp.ev.end_date && sp.ev.end_date !== sp.ev.event_date ? ` (${sp.ev.event_date} → ${sp.ev.end_date})` : ""}`}
                    style={{
                      height: barH, marginBottom: gap, cursor: "pointer", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis",
                      background: compact ? col : col + "33", color: col,
                      borderLeft: !compact ? "2px solid " + col : "none",
                      fontSize: 12, lineHeight: compact ? "" : "13px", padding: showName ? "0 4px" : 0, fontWeight: 600,
                      marginLeft: isStart ? 3 : 0, marginRight: isEnd ? 3 : 0,
                      borderTopLeftRadius: isStart ? 3 : 0, borderBottomLeftRadius: isStart ? 3 : 0,
                      borderTopRightRadius: isEnd ? 3 : 0, borderBottomRightRadius: isEnd ? 3 : 0,
                    }}>
                    {showName ? sp.ev.name : ""}
                  </div>
                );
              })}
              {compact && over > 0 && <div style={{ fontSize: 12, color: C.muted, textAlign: "center" }}>+{over}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SectionLabel({ text, sub }) {
  return (
    <div style={{ fontFamily: "inherit", fontSize: 13, fontWeight: 800, color: "#E2F74B", marginTop: 18, marginBottom: 8, borderBottom: "1px solid #C9A96E30", paddingBottom: 4 }}>
      {text}{sub && <span style={{ fontWeight: 400, letterSpacing: 0, textTransform: "none", marginLeft: 8, fontSize: 12, color: "#8A8A8A" }}>({sub})</span>}
    </div>
  );
}

function Field({ label, children, iS, flex }) {
  return (
    <div style={{ marginBottom: 8, flex: flex || undefined }}>
      <div style={{ fontSize: 12, color: "#8A8A8A", fontWeight: 600, marginBottom: 3 }}>{label}</div>
      {children}
    </div>
  );
}

function NumField({ label, value, field, set, iS, step, tooltip }) {
  return (
    <div style={{ marginBottom: 8, flex: 1 }}>
      <div style={{ fontSize: 12, color: "#8A8A8A", fontWeight: 600, marginBottom: 3, display: "flex", alignItems: "center" }}>
        {tooltip ? <Tooltip text={tooltip}><span>{label}</span></Tooltip> : label}
      </div>
      <input type="number" min="0" step={step || "1"} value={value || 0}
        onChange={e => set(p => ({ ...p, [field]: step ? parseFloat(e.target.value) || 0 : parseInt(e.target.value) || 0 }))}
        style={iS} />
    </div>
  );
}

function DeleteButton({ onConfirm, C, bG, bP }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) return <button onClick={() => setConfirm(true)} style={{ ...bG, color: "#FF6B6B", borderColor: "#FF6B6B50" }}>Delete</button>;
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <span style={{ fontSize: 12, color: "#FF6B6B" }}>Sure?</span>
      <button onClick={onConfirm} style={{ ...bP, background: "#FF6B6B", padding: "4px 10px" }}>Yes</button>
      <button onClick={() => setConfirm(false)} style={{ ...bG, padding: "4px 10px" }}>No</button>
    </div>
  );
}
