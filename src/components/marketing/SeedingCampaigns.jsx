import { useState, useEffect, useMemo } from "react";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow } from "../ui";
import { normalizeStatuses } from "../../lib/eventBudget";

const AUDIENCE_TYPES = [
  { value: "lifestyle_enm", label: "Lifestyle / ENM" },
  { value: "sober_curious", label: "Sober Curious" },
  { value: "festival", label: "Festival" },
  { value: "other", label: "Other" },
];
const PACK_CANS = { single: 1, "4-pack": 4, "6-pack": 6, "8-pack": 8, "12-pack": 12, "24-pack": 24 };
const FALLBACK_PARCEL = { single: 6.5, "4-pack": 5.11, "6-pack": 5.47, "8-pack": 5.57, "12-pack": 5.67, "24-pack": 6.25 };
const CANS_TO_PACK = { 1: "single", 4: "4-pack", 6: "6-pack", 8: "8-pack", 12: "12-pack", 24: "24-pack" };
const TOOLTIPS = {
  qr_scans: "Bitly → Link analytics → Scans by day, filtered to the wave window.",
  email_optins: "Klaviyo → Lists & Segments → filter by wave tag / signup date.",
  sms_optins: "Klaviyo → SMS list → filter by signup date matching the wave.",
  new_ig_follows: "Instagram → Professional dashboard → Followers → 48hrs before vs after the drop.",
  code_redemptions: "Shopify → Discounts → the wave code → Usage count.",
  dtc_orders_7d: "Shopify → Analytics → Sales over time → 7 days post-drop minus baseline.",
  dtc_orders_30d: "Shopify → Analytics → Sales over time → 30 days post-drop minus baseline.",
  branded_search_lift: "Google Search Console → query contains 'tenplus' → week before vs after.",
};

const DEFAULT_STATUSES = [
  { key: "consideration", label: "Consideration", color: "#8A8A8A", budget: "off" },
  { key: "planning",      label: "Planning",      color: "#FFB347", budget: "off" },
  { key: "scheduled",     label: "Budgeted",      color: "#4ECDC4", budget: "forecast" },
  { key: "confirmed",     label: "Registered",    color: "#7B8CDE", budget: "forecast" },
  { key: "completed",     label: "Completed",     color: "#2ECC71", budget: "actual" },
  { key: "cancelled",     label: "Cancelled",     color: "#FF6B6B", budget: "off" },
];
function loadStatuses() {
  try {
    const s = JSON.parse(localStorage.getItem("tenplus_event_statuses_v2"));
    if (Array.isArray(s) && s.length) return normalizeStatuses(s.map(x => ({ ...x, budget: x.budget || (x.forecast ? "forecast" : "off") })));
  } catch {  }
  return DEFAULT_STATUSES;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso) => { if (!iso) return "—"; const [, m, d] = String(iso).split("-").map(Number); return `${MON[m - 1]} ${d}`; };
const emptyCampaign = () => ({
  name: "", campaign_date: todayISO(), audience_type: "other", status: "consideration",
  seed_creators: 0, seed_pack: "4-pack", influencer_ids: [], discount_code: "", link: "",
  qr_scans: 0, email_optins: 0, sms_optins: 0, code_redemptions: 0, new_ig_follows: 0,
  dtc_orders_7d: 0, dtc_orders_30d: 0, branded_search_lift: "", cost_other: 0,
  budget_mode: "off", notes: "", __isNew: true,
});

export default function SeedingCampaigns({ C, supabase, influencers = [] }) {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [drawer, setDrawer] = useState(null);
  const [saving, setSaving] = useState(false);
  const [sort, setSort] = useState({ key: "campaign_date", dir: "desc" });
  const [perCanCost, setPerCanCost] = useState(1.38);
  const [parcel, setParcel] = useState(FALLBACK_PARCEL);
  const [costByMonth, setCostByMonth] = useState({});
  const statuses = loadStatuses();
  const statusByKey = (k) => statuses.find(s => s.key === k) || statuses[0] || DEFAULT_STATUSES[0];

  useEffect(() => {
    let alive = true;
    supabase.from("seeding_campaigns").select("*").order("campaign_date", { ascending: false })
      .then(({ data }) => { if (alive) { setRows((data || []).filter((c) => c.audience_type !== "gift")); setLoaded(true); } });
    supabase.from("finance_settings").select("num").eq("key", "prod_cogs_per_can").maybeSingle()
      .then(({ data }) => { if (alive && data?.num) setPerCanCost(Number(data.num)); });
    supabase.from("pack_formats").select("cans, outbound_ship_cost").then(({ data }) => {
      if (!alive || !data) return;
      const p = { ...FALLBACK_PARCEL };
      data.forEach(r => { const k = CANS_TO_PACK[r.cans]; if (k && r.outbound_ship_cost != null) p[k] = Number(r.outbound_ship_cost); });
      setParcel(p);
    });
    supabase.from("growth_forecast").select("model_month, cost_per_can").then(({ data }) => {
      if (!alive || !data) return;
      const m = {};
      data.forEach((r) => { if (r.cost_per_can != null && Number(r.cost_per_can) > 0) m[r.model_month] = Number(r.cost_per_can); });
      setCostByMonth(m);
    });
    return () => { alive = false; };
  }, [supabase]);

  const cansFor = (c) => (Number(c.seed_creators) || 0) * (PACK_CANS[c.seed_pack] || 6);
  const shipFor = (c) => +(((Number(c.seed_creators) || 0) * (Number(parcel[c.seed_pack] ?? FALLBACK_PARCEL[c.seed_pack]) || 8.3)).toFixed(2));
  const cMonth = (c) => { const [y, mo] = String(c?.campaign_date || "").split("-").map(Number); return y ? (y - 2026) * 12 + mo : null; };
  const perCanFor = (c) => { const m = cMonth(c); return (m != null && costByMonth[m] != null) ? costByMonth[m] : perCanCost; };
  const prodFor = (c) => +((cansFor(c) * perCanFor(c)).toFixed(2));
  const costFor = (c) => shipFor(c) + prodFor(c) + (Number(c.cost_other) || 0);

  const COLS = [
    { h: "Wave", key: "name", num: false, get: c => (c.name || "").toLowerCase() },
    { h: "Date", key: "campaign_date", num: false, get: c => c.campaign_date || "" },
    { h: "Creators", key: "seed_creators", num: true, get: c => Number(c.seed_creators) || 0 },
    { h: "Cans", key: "cans", num: true, get: c => cansFor(c) },
    { h: "Redeem", key: "code_redemptions", num: true, get: c => Number(c.code_redemptions) || 0 },
    { h: "IG+", key: "new_ig_follows", num: true, get: c => Number(c.new_ig_follows) || 0 },
    { h: "Orders", key: "orders", num: true, get: c => (Number(c.dtc_orders_7d) || 0) + (Number(c.dtc_orders_30d) || 0) },
    { h: "Cash", key: "cash", num: true, get: c => shipFor(c) + (Number(c.cost_other) || 0) },
    { h: "Status", key: "status", num: false, get: c => statusByKey(c.status).label },
  ];
  const toggleSort = (key) => setSort(s => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "status" ? "asc" : "desc" }));
  const sorted = useMemo(() => {
    const col = COLS.find(c => c.key === sort.key) || COLS[1];
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => { const va = col.get(a), vb = col.get(b); if (va < vb) return -1 * dir; if (va > vb) return 1 * dir; return 0; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort, perCanCost, parcel, costByMonth]);

  const totals = useMemo(() => {
    const t = { waves: rows.length, creators: 0, cans: 0, scans: 0, optins: 0, redemptions: 0, follows: 0, orders: 0, cash: 0, product: 0 };
    rows.forEach(c => {
      t.creators += Number(c.seed_creators) || 0;
      t.cans += cansFor(c);
      t.scans += Number(c.qr_scans) || 0;
      t.optins += (Number(c.email_optins) || 0) + (Number(c.sms_optins) || 0);
      t.redemptions += Number(c.code_redemptions) || 0;
      t.follows += Number(c.new_ig_follows) || 0;
      t.orders += (Number(c.dtc_orders_7d) || 0) + (Number(c.dtc_orders_30d) || 0);
      t.cash += shipFor(c) + (Number(c.cost_other) || 0);
      t.product += prodFor(c);
    });
    t.loaded = t.cash + t.product;
    t.costPerOrder = t.orders > 0 ? (t.loaded / t.orders).toFixed(2) : "—";
    t.costPerCreator = t.creators > 0 ? (t.loaded / t.creators).toFixed(2) : "—";
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, perCanCost, parcel, costByMonth]);

  const save = async (c) => {
    setSaving(true);
    const payload = { ...c, cost_product: prodFor(c), cost_shipping: shipFor(c) };
    delete payload.__isNew;
    try {
      if (c.id) {
        const { data, error } = await supabase.from("seeding_campaigns").update(payload).eq("id", c.id).select().single();
        if (error) throw error;
        setRows(rs => rs.map(r => (r.id === c.id ? data : r)));
      } else {
        delete payload.id;
        const { data, error } = await supabase.from("seeding_campaigns").insert(payload).select().single();
        if (error) throw error;
        setRows(rs => [data, ...rs]);
      }
      setDrawer(null);
    } catch (e) {
      alert("⚠ Campaign didn't save:\n\n" + (e?.message || e));
    } finally { setSaving(false); }
  };
  const del = async (id) => {
    if (!id) { setDrawer(null); return; }
    if (!window.confirm("Delete this seeding wave?")) return;
    try { await supabase.from("seeding_campaigns").delete().eq("id", id); } catch {  }
    setRows(rs => rs.filter(r => r.id !== id));
    setDrawer(null);
  };
  const setStatus = async (c, status) => {
    setRows(rs => rs.map(r => (r.id === c.id ? { ...r, status } : r)));
    try { await supabase.from("seeding_campaigns").update({ status }).eq("id", c.id); } catch {  }
  };

  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow };
  const iS = { width: "100%", padding: "6px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const lbl = { fontSize: 12, fontWeight: 600, color: C.muted, marginBottom: 3, display: "block" };
  const bP = { padding: "6px 16px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "6px 16px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13.5 };
  const MONO = "'JetBrains Mono',monospace";
  const set = (patch) => setDrawer(d => ({ ...d, ...patch }));
  const closeDrawer = () => {
    if (drawer && (drawer.name || "").trim()) save(drawer);
    else setDrawer(null);
  };
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e) => { if (e.key === "Escape") closeDrawer(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const NumField = ({ k, label }) => (
    <div>
      <label style={lbl}>{label}{TOOLTIPS[k] && <span title={TOOLTIPS[k]} style={{ marginLeft: 4, cursor: "help", opacity: 0.6 }}>ⓘ</span>}</label>
      <input type="number" min={0} value={drawer[k] ?? 0} onChange={e => set({ [k]: e.target.value === "" ? 0 : Number(e.target.value) })} style={iS} />
    </div>
  );

  if (!loaded) return <div style={{ padding: 20, color: C.muted, fontSize: 13.5 }}>Loading seeding campaigns…</div>;

  return (
    <div style={{ marginBottom: 22 }}>
      {}
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", color: C.text }}>Creator Seeding</h1>
          <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Signals across every wave. Product gifted from inventory; shipping is the cash cost → Influencer &amp; Affiliate.</MoreInfo>
        </div>
        <button onClick={() => setDrawer(emptyCampaign())} style={bP}>+ New wave</button>
      </div>
      {}
      <TileRow min={190} style={{ marginBottom: 12 }}>
        <Tile C={C} tone="violet" value={totals.creators.toLocaleString()} label="Creators seeded" sub={`${totals.waves} wave${totals.waves === 1 ? "" : "s"} · ${totals.cans.toLocaleString()} cans`} />
        <Tile C={C} tone="gold" value={"$" + Math.round(totals.cash).toLocaleString()} label="Cash spend" sub={"$" + Math.round(totals.product).toLocaleString() + " product gifted"} />
        <Tile C={C} value={totals.costPerCreator === "—" ? "—" : "$" + totals.costPerCreator} label="Cost / creator" sub="Product + shipping + other" />
        <Tile C={C} value={totals.costPerOrder === "—" ? "—" : "$" + totals.costPerOrder} label="Cost / order" sub={`${totals.orders.toLocaleString()} DTC orders`} />
      </TileRow>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
        {[
          { label: "QR scans", value: totals.scans.toLocaleString() },
          { label: "Opt-ins", value: totals.optins.toLocaleString() },
          { label: "Redemptions", value: totals.redemptions.toLocaleString() },
          { label: "IG follows", value: totals.follows.toLocaleString() },
        ].map(m => (
          <div key={m.label} style={{ background: C.inset || C.card, borderRadius: 12, padding: "10px 14px", minWidth: 120, display: "flex", flexDirection: "column", gap: 2 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.text2 || C.muted }}>{m.label}</div>
            <div style={{ fontSize: 19, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{m.value}</div>
          </div>
        ))}
      </div>

      {}
      <div style={{ ...card, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid " + C.border }}>
                {COLS.map((col) => {
                  const active = sort.key === col.key;
                  return (
                    <th key={col.h} onClick={() => toggleSort(col.key)} title={`Sort by ${col.h}`} style={{ textAlign: col.num ? "right" : "left", padding: "8px 9px", fontSize: 12, fontWeight: active ? 700 : 600, color: active ? C.text : C.muted, whiteSpace: "nowrap", cursor: "pointer", userSelect: "none" }}>
                      {col.h}
                      <span style={{ marginLeft: 4, opacity: active ? 1 : 0.25, fontSize: 12 }}>{active ? (sort.dir === "asc" ? "▲" : "▼") : "▲"}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.map(c => {
                const linked = Array.isArray(c.influencer_ids) ? c.influencer_ids.length : 0;
                return (
                  <tr key={c.id} onClick={() => setDrawer({ ...c, influencer_ids: c.influencer_ids || [] })} style={{ borderBottom: "1px solid " + C.border, cursor: "pointer" }}
                    onMouseEnter={e => e.currentTarget.style.background = C.cardHover}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ padding: "9px 9px", fontWeight: 600, color: C.text }}>
                      {c.name || "Untitled wave"}
                      {linked > 0 && <span style={{ marginLeft: 6, fontSize: 12, color: C.muted }}>· {linked} linked</span>}
                    </td>
                    <td style={{ padding: "9px 9px", color: C.muted, whiteSpace: "nowrap" }}>{shortDate(c.campaign_date)}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{c.seed_creators || "—"}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{cansFor(c) || "—"}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{c.code_redemptions || "—"}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{c.new_ig_follows || "—"}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{((c.dtc_orders_7d || 0) + (c.dtc_orders_30d || 0)) || "—"}</td>
                    <td style={{ padding: "9px 9px", color: C.text, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>${Math.round(shipFor(c) + (Number(c.cost_other) || 0)).toLocaleString()}</td>
                    <td style={{ padding: "6px 9px" }} onClick={e => e.stopPropagation()}>
                      <select value={c.status || "consideration"} onChange={e => setStatus(c, e.target.value)}
                        style={{ background: C.inputBg, border: "1px solid " + statusByKey(c.status).color + "66", borderRadius: 4, padding: "3px 6px", fontSize: 12, fontWeight: 700, color: statusByKey(c.status).color, cursor: "pointer", outline: "none" }}>
                        {statuses.map(s => <option key={s.key} value={s.key} style={{ color: C.text, background: C.card }}>{s.label}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={9} style={{ padding: 26, textAlign: "center", color: C.muted }}>No seeding waves yet. Click “+ New wave”.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {}
      {drawer && (
        <div onClick={closeDrawer} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 1000, display: "flex", justifyContent: "flex-end" }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 460, maxWidth: "94vw", height: "100%", background: C.bg, borderLeft: "1px solid " + C.border, overflowY: "auto", padding: "18px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <span style={{ fontFamily: "inherit", fontSize: 17, fontWeight: 800, color: C.text }}>{drawer.__isNew ? "New seeding wave" : "Edit wave"}</span>
              <button onClick={closeDrawer} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 20, lineHeight: 1 }}>×</button>
            </div>

            {}
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 8 }}>Wave basics</div>
            <div style={{ display: "grid", gap: 10, marginBottom: 18 }}>
              <div><label style={lbl}>Wave name</label><input value={drawer.name || ""} onChange={e => set({ name: e.target.value })} placeholder="Creator seeding — wave 3" style={iS} /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={lbl}>Launch date</label><input type="date" value={drawer.campaign_date || ""} onChange={e => set({ campaign_date: e.target.value })} style={iS} /></div>
                <div><label style={lbl}>Status</label>
                  <select value={drawer.status || "consideration"} onChange={e => set({ status: e.target.value })} style={iS}>
                    {statuses.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={lbl}>Audience</label>
                  <select value={drawer.audience_type || "other"} onChange={e => set({ audience_type: e.target.value })} style={iS}>
                    {AUDIENCE_TYPES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </div>
                <div><label style={lbl}>Discount / tracking code</label><input value={drawer.discount_code || ""} onChange={e => set({ discount_code: e.target.value })} placeholder="SEEDW3" style={iS} /></div>
              </div>
            </div>

            {}
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 8 }}>Product seeded</div>
            <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div><label style={lbl}>Creators seeded</label><input type="number" min={0} value={drawer.seed_creators ?? 0} onChange={e => set({ seed_creators: e.target.value === "" ? 0 : Number(e.target.value) })} style={iS} /></div>
                <div><label style={lbl}>Pack per creator</label>
                  <select value={drawer.seed_pack || "4-pack"} onChange={e => set({ seed_pack: e.target.value })} style={iS}>
                    {["4-pack", "8-pack", "12-pack", "24-pack"].map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                {[["Cans out", cansFor(drawer).toLocaleString()], ["Product (auto)", "$" + prodFor(drawer).toFixed(0)], ["Shipping (auto)", "$" + shipFor(drawer).toFixed(0)]].map(([l, v]) => (
                  <div key={l}><label style={lbl}>{l}</label><div style={{ ...iS, background: "transparent", color: C.text, fontFamily: MONO }}>{v}</div></div>
                ))}
              </div>
              <div><label style={lbl}>Other cash cost (gifts, notes, kit)</label><input type="number" min={0} value={drawer.cost_other ?? 0} onChange={e => set({ cost_other: e.target.value === "" ? 0 : Number(e.target.value) })} style={iS} /></div>
            </div>
            <div style={{ fontSize: 13, color: C.text, marginBottom: 18, ...card, padding: "8px 10px" }}>
              Cash to <b>Influencer &amp; Affiliate</b>: <b style={{ fontFamily: MONO }}>${(shipFor(drawer) + (Number(drawer.cost_other) || 0)).toFixed(0)}</b> (shipping + other). Product <b style={{ fontFamily: MONO }}>${prodFor(drawer).toFixed(0)}</b> is gifted from inventory — non-cash, not added to the budget.
              {statusByKey(drawer.status).budget === "actual" ? " Booked as actual on the launch date." : statusByKey(drawer.status).budget === "forecast" ? " Forecast is owned by the Growth Engine — this status won't double-post it." : " Not in the budget at this status."}
            </div>

            {}
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 8 }}>
              Creators in this wave <span style={{ color: C.muted, fontWeight: 500 }}>· {Array.isArray(drawer.influencer_ids) ? drawer.influencer_ids.length : 0} of {influencers.length} linked</span>
            </div>
            <div style={{ ...card, maxHeight: 168, overflowY: "auto", padding: "4px 0", marginBottom: 18 }}>
              {influencers.length === 0 ? (
                <div style={{ padding: "10px 12px", fontSize: 13, color: C.muted }}>No creators in the roster yet.<MoreInfo inline style={{ marginLeft: 4 }}>Add them below in the Creator list, then link them here.</MoreInfo></div>
              ) : influencers.map(inf => {
                const ids = Array.isArray(drawer.influencer_ids) ? drawer.influencer_ids : [];
                const on = ids.includes(inf.id);
                return (
                  <label key={inf.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13.5, color: C.text }}>
                    <input type="checkbox" checked={on} onChange={() => set({ influencer_ids: on ? ids.filter(i => i !== inf.id) : [...ids, inf.id] })} />
                    <span style={{ fontWeight: 600 }}>{inf.name || "Unnamed"}</span>
                    {inf.handle && <span style={{ color: C.muted, fontSize: 13 }}>{inf.handle}</span>}
                    {inf.platform && <span style={{ marginLeft: "auto", fontSize: 12, color: C.muted }}>{inf.platform}</span>}
                  </label>
                );
              })}
            </div>

            {}
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 3 }}>Trackable signals</div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>entered after the wave posts</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 18 }}>
              <NumField k="qr_scans" label="QR scans" />
              <NumField k="code_redemptions" label="Code redemptions" />
              <NumField k="email_optins" label="Email opt-ins" />
              <NumField k="sms_optins" label="SMS opt-ins" />
              <NumField k="new_ig_follows" label="New IG follows 48h" />
            </div>

            {}
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 3 }}>DTC lift</div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>entered 7 and 30 days post-wave</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 8 }}>
              <NumField k="dtc_orders_7d" label="DTC orders 7d" />
              <NumField k="dtc_orders_30d" label="DTC orders 30d" />
            </div>
            <div style={{ marginBottom: 18 }}><label style={lbl}>Branded search lift</label><input value={drawer.branded_search_lift || ""} onChange={e => set({ branded_search_lift: e.target.value })} placeholder="TenPlus queries +30% in GSC" style={iS} /></div>

            <div style={{ marginBottom: 18 }}><label style={lbl}>Notes</label><textarea value={drawer.notes || ""} onChange={e => set({ notes: e.target.value })} rows={3} style={{ ...iS, resize: "vertical" }} /></div>

            {}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <button onClick={() => del(drawer.id)} style={{ ...bG, color: "#FF6B6B", borderColor: "#FF6B6B55" }}>{drawer.__isNew ? "Discard" : "Delete"}</button>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <MoreInfo inline style={{ fontSize: 12, color: C.muted }}>Saved when you close — click outside, ×, or Esc</MoreInfo>
                <button onClick={closeDrawer} disabled={saving} style={{ ...bP, opacity: saving ? 0.6 : 1 }}>{saving ? "Saving…" : "Close"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
