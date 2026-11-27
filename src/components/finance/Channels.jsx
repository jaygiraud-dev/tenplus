import { useEffect, useMemo, useState } from "react";
import { buildPackEcon, channelPackEcon, orderShipMonths, orderShipmentEconomics } from "../../lib/channelEconomics";
import { usePublishSnapshot } from "../../lib/pageSnapshot";
import { useDeckMetrics, channelsPayload } from "../../lib/deckMetrics";
import { readPackPrices, PACK_PRICE_KEY } from "../../lib/pricing";
import MoreInfo from "../MoreInfo";
import DistributorLane from "./DistributorLane";
import { DISTRIBUTOR_CHANNEL_KEY, TARGET_GM_KEY, MARGIN_QUOTE_KEY, distributorStack, readTargetGm } from "../../lib/distributorEcon";
import { distributorStates } from "../../lib/stateRules";
import { isKegChannel, kegChannelEcon } from "../../lib/kegs";
import { loadKegCosting } from "../../lib/kegsData";
import { Pill } from "../ui";


const money = (n) => (n == null || isNaN(n) ? "—" : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 2 })}`);
const pct = (n) => (n == null || isNaN(n) ? "—" : `${Number(n).toFixed(1)}%`);

const PIPELINE = [
  { k: "prospect",   l: "Prospect" },
  { k: "pitched",    l: "Pitched" },
  { k: "authorized", l: "Authorized" },
  { k: "live",       l: "Live" },
  { k: "lost",       l: "Lost" },
];
const TRADE_KINDS = [
  { k: "slotting",  l: "Slotting fee" },
  { k: "free_fill", l: "Free fills" },
  { k: "broker",    l: "Broker commission" },
  { k: "promo",     l: "Promo / discount" },
  { k: "demo",      l: "Demo / sampling" },
  { k: "other",     l: "Other" },
];

export default function Channels({ C, supabase }) {
  const [channels, setChannels] = useState([]);
  const [partners, setPartners] = useState([]);
  const [trade, setTrade] = useState([]);
  const [orders, setOrders] = useState([]);
  const [econ, setEcon] = useState([]);
  const [packPrices, setPackPrices] = useState(null);
  const [prodCogsPerCan, setProdCogsPerCan] = useState(null);
  const [expandedPartner, setExpandedPartner] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [stateRules, setStateRules] = useState([]);
  const [distTarget, setDistTarget] = useState(null);
  const [distQuote, setDistQuote] = useState("");
  const [keg, setKeg] = useState(null);

  useEffect(() => {
    let alive = true;
    loadKegCosting(supabase).then((r) => { if (alive) setKeg(r); }).catch(() => {  });
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("channels").select("*").order("sort_order"),
      supabase.from("retail_partners").select("*").order("sort_order"),
      supabase.from("trade_costs").select("*").order("due_date"),
      supabase.from("unit_economics").select("pack, cans, price_full, pack_mfg_cogs, pack_inbound_freight, is_primary"),
      supabase.from("finance_settings").select("key,num,txt").in("key", ["msrp_per_can", ...Object.values(PACK_PRICE_KEY), "prod_cogs_per_can", TARGET_GM_KEY, MARGIN_QUOTE_KEY]),
      supabase.from("channel_orders").select("*").order("sort_order"),
      supabase.from("state_rules").select("*"),
    ]).then(([c, p, t, e, ms, o, sr]) => {
      if (!alive) return;
      if (c.error) setErr(c.error.message);
      setChannels(c.data || []);
      setPartners(p.data || []);
      setTrade(t.data || []);
      setEcon(e.data || []);
      const fsMap = Object.fromEntries((ms?.data || []).map((r) => [r.key, r.num]));
      const perCan = fsMap.msrp_per_can != null ? Number(fsMap.msrp_per_can) : 6.64;
      setPackPrices(readPackPrices((k) => fsMap[k], perCan));
      setProdCogsPerCan(fsMap.prod_cogs_per_can != null ? Number(fsMap.prod_cogs_per_can) : null);
      setOrders(o?.data || []);
      setStateRules(sr?.data || []);
      setDistTarget(readTargetGm(fsMap[TARGET_GM_KEY]));
      setDistQuote((ms?.data || []).find((r) => r.key === MARGIN_QUOTE_KEY)?.txt || "");
      setLoading(false);
    });
    return () => { alive = false; };
  }, [supabase]);

  const packEcon = useMemo(() => buildPackEcon(econ, packPrices, prodCogsPerCan), [econ, packPrices, prodCogsPerCan]);

  const canChannels = useMemo(() => channels.filter((c) => !isKegChannel(c)), [channels]);
  const kegChannels = useMemo(() => channels.filter(isKegChannel), [channels]);
  const kegCost = keg?.dearest || null;
  const kegEcon = (c) => kegChannelEcon({ channel: c, cost: kegCost, servingOz: keg?.format?.serving_oz, canShelfPrice: keg?.canShelfPrice });

  const channelEcon = (ch) => channelPackEcon(packEcon[ch.pack] || packEcon["12-pack"] || { cans: 12, msrp: 0, cogs: 0 }, ch);

  const distChannel = channels.find((c) => c.key === DISTRIBUTOR_CHANNEL_KEY) || null;
  const distStack = distChannel ? distributorStack(packEcon[distChannel.pack] || packEcon["4-pack"] || { cans: 0, msrp: 0, cogs: 0 }, distChannel, { targetGmPct: distTarget }) : null;
  const distGates = useMemo(() => ["HYDRATION", "INSPIRE"].map((l) => distributorStates(l, stateRules)), [stateRules]);
  const saveSetting = (key, patch) =>
    supabase.from("finance_settings").upsert({ key, ...patch, updated_at: new Date().toISOString() }, { onConflict: "key" })
      .then(({ error }) => { if (error) console.error("finance_settings " + key, error); });

  const r2 = (n) => (n == null || isNaN(n) ? null : Math.round(Number(n) * 100) / 100);
  useDeckMetrics(supabase, "channels", channelsPayload({
    channels: canChannels.map((c) => {
      const e = channelEcon(c);
      return {
        name: c.name, cans: (c.pack === "6-pack" ? 6 : c.pack === "4-pack" ? 4 : c.pack === "24-pack" ? 24 : 12),
        net_wholesale: e.netWholesale, cogs: e.cogs,
        "gross_margin_$": e.gmD, gross_margin_pct: e.gmP,
      };
    }),
  }));

  usePublishSnapshot("channels", {
    screen: "Channels (wholesale channel economics)",
    note: "Wholesale price is derived from the pack MSRP minus the buyer's margin. GM% is against our real manufactured COGS. Freight is pass-through unless freight_absorbed.",
    keg_lanes: kegChannels.map((c) => {
      const e = kegEcon(c);
      return {
        name: c.name, key: c.key, keg: keg?.format?.label || null, pours_per_keg: e.servings || null,
        price_per_pour: r2(e.price), bar_pour_price: r2(e.pour), bar_margin_pct: e.barMargin != null ? Math.round(e.barMargin * 10) / 10 : null,
        cost_per_pour: r2(e.costPerServing), cost_per_pour_known_so_far: r2(e.knownPerServing),
        priced: e.complete, still_to_price: kegCost?.missing || [],
        gross_margin_per_pour: r2(e.gmPerServing), interested_accounts: keg?.interested?.length ?? null,
      };
    }),
    channels: canChannels.map((c) => {
      const e = channelEcon(c);
      return {
        name: c.name, key: c.key, pack: c.pack || "12-pack",
        buyer_margin_pct: Number(c.margin_pct) || 0,
        retail_margin_pct: Number(c.retail_margin_pct) || 0,
        commission_pct: Number(c.commission_pct) || 0,
        freight_absorbed: !!c.freight_absorbed,
        shelf_msrp: r2(e.msrp),
        wholesale_price: r2(e.wholesale),
        net_wholesale: r2(e.netWholesale),
        cogs: r2(e.cogs),
        gross_margin_$: r2(e.gmD),
        gross_margin_pct: e.gmP != null ? Math.round(e.gmP * 10) / 10 : null,
      };
    }),
    distributors_via_keytrax: distStack ? {
      per_can: { shelf: r2(distStack.shelf), retailer_pays: r2(distStack.retailerPays), tenplus_price: r2(distStack.tenplusPrice), cogs: r2(distStack.cogs), floor: r2(distStack.floor) },
      tenplus_margin_pct: distStack.tenplusGmPct != null ? Math.round(distStack.tenplusGmPct * 10) / 10 : null,
      target_margin_pct: distStack.targetGmPct,
      distributor_margin_quoted_by: distQuote || "nobody yet (an assumption)",
      states: distGates.map((g) => g.summary),
    } : null,
  });

  const crud = (table, rows, setRows) => ({
    update: (id, patch) => {
      setRows((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      supabase.from(table).update(patch).eq("id", id).then(({ error }) => { if (error) console.error(table + " update", error); });
    },
    add: async (row) => {
      const { data, error } = await supabase.from(table).insert(row).select().single();
      if (error) { alert("Could not add: " + error.message); return; }
      if (data) setRows((p) => [...p, data]);
    },
    remove: async (id) => {
      setRows((p) => p.filter((r) => r.id !== id));
      await supabase.from(table).delete().eq("id", id);
    },
  });
  const ch = crud("channels", channels, setChannels);
  const pa = crud("retail_partners", partners, setPartners);
  const tc = crud("trade_costs", trade, setTrade);
  const co = crud("channel_orders", orders, setOrders);

  const ordersFor = (partnerId) => orders.filter((o) => o.partner_id === partnerId);
  const partnerChannel = (p) => channels.find((c) => c.id === p?.channel_id) || null;
  const orderEcon = (order, partner) => {
    const channel = partnerChannel(partner);
    const pe = channelPackEcon(packEcon[order.pack] || packEcon["12-pack"] || { cans: 12, msrp: 0, cogs: 0 }, channel);
    const ship = orderShipmentEconomics({ units: order.units, packEcon: pe, freightOverride: order.freight_override });
    const months = orderShipMonths(order);
    const n = months.length || 0;
    return {
      channel, pe, ship, months, n,
      totalRevenue: ship.revenue * n, totalCogs: ship.cogs * n, totalFreight: ship.freight * n,
      totalGross: ship.gross * n, totalCans: ship.cans * n,
    };
  };
  const partnerBulkRevenue = (partner) =>
    ordersFor(partner.id).filter((o) => o.budget_mode !== "off").reduce((s, o) => s + orderEcon(o, partner).totalRevenue, 0);
  const mLabelP = (m) => new Date(2026 + Math.floor((m - 1) / 12), (m - 1) % 12, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" });

  const tradeTotals = useMemo(() => {
    const by = { planned: 0, committed: 0, paid: 0 };
    for (const r of trade) by[r.status] = (by[r.status] || 0) + (Number(r.amount_usd ?? r.amount) || 0);
    return { ...by, total: by.planned + by.committed + by.paid };
  }, [trade]);

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 16, marginBottom: 20 };
  const inp = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 7px", color: C.text, fontSize: 13.5, outline: "none", fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
  const num = { ...inp, textAlign: "right", fontFamily: "JetBrains Mono, monospace" };
  const th = { textAlign: "left", padding: "6px 8px", fontSize: 12, fontWeight: 700, color: C.muted, whiteSpace: "nowrap" };
  const td = { padding: "6px 8px", verticalAlign: "middle" };
  const rt = { ...td, textAlign: "right", fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, color: C.text };
  const btn = { fontSize: 13.5, fontWeight: 700, padding: "7px 14px", borderRadius: 6, cursor: "pointer", border: "none", background: C.accent, color: C.accentOn };
  const gmColor = (p) => p == null ? C.muted : p >= 40 ? "#2ECC71" : p >= 25 ? "#E2F74B" : "#D7262B";

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading channels…</div>;
  if (err) return <div style={{ padding: 24, color: "#D7262B" }}>Couldn’t load channels: {err}<div style={{ color: C.muted, fontSize: 13.5, marginTop: 6 }}>Run the Slice 5 migration (channels / retail_partners / trade_costs).</div></div>;

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: "0 0 16px" }}>Channels</h1>

      {}
      <div style={{ marginBottom: 8 }}>
        <h2 style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>Channel economics</h2>
        <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>The fixed channel types — edit each one's margins. A retailer's channel (set in the Retail CRM) prices its orders off this table.</MoreInfo>
      </div>
      <div style={{ ...card, overflowX: "auto", padding: 0 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
          <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>
            <th style={{ ...th, width: "20%" }}>Channel</th>
            <th style={{ ...th }}>Pack</th>
            <th style={{ ...th, textAlign: "right" }} title="A set wholesale price per can for this channel (empty = priced off its margins)">Price / can</th>
            <th style={{ ...th, textAlign: "right" }} title="Downstream retailer's margin off shelf (distributor lanes only — leave 0 for direct-to-retail)">Retailer margin</th>
            <th style={{ ...th, textAlign: "right" }} title="Margin of the buyer TenPlus sells to (distributor, or the retailer directly)">Buyer margin</th>
            <th style={{ ...th, textAlign: "right" }} title="Broker commission / distributor inside fees on top">Commission</th>
            <th style={{ ...th }} title="Who pays outbound LTL freight — pass-through (buyer pays, default) or absorbed (we pay, FOB destination)">Freight</th>
            <th style={{ ...th, textAlign: "right" }}>Wholesale</th>
            <th style={{ ...th, textAlign: "right" }} title="% of shelf price TenPlus keeps after all layers">Take rate</th>
            <th style={{ ...th, textAlign: "right" }}>Your GM$</th>
            <th style={{ ...th, textAlign: "right" }}>Your GM%</th>
          </tr></thead>
          <tbody>
            {canChannels.map((c) => {
              const e = channelEcon(c);
              return (
                <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ ...td, minWidth: 180, fontWeight: 600 }}>{c.name}</td>
                  <td style={td}>
                    <select value={c.pack || "12-pack"} onChange={(ev) => ch.update(c.id, { pack: ev.target.value })} style={{ ...inp, cursor: "pointer" }}>
                      {Object.keys(packEcon).map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </td>
                  <td style={td}><input key={"ws" + (c.wholesale_per_can ?? "")} type="number" step="0.01" min="0" placeholder="—" defaultValue={c.wholesale_per_can ?? ""} aria-label={"Wholesale price per can for " + c.name}
                    onBlur={(ev) => { const v = ev.target.value; const n = v === "" ? null : parseFloat(v); if (v !== "" && !(n > 0)) return; if (n !== (c.wholesale_per_can ?? null)) ch.update(c.id, { wholesale_per_can: n }); }}
                    onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }} style={{ ...num, width: 80, background: "#FBE84A22" }} /></td>
                  <td style={td}><input type="number" step="1" value={c.retail_margin_pct ?? 0} onChange={(ev) => ch.update(c.id, { retail_margin_pct: ev.target.value === "" ? 0 : parseFloat(ev.target.value) })} style={{ ...num, background: "#FBE84A22" }} /></td>
                  <td style={td}>{e.fixed && !e.twoTier
                    ? <div data-store-margin title="Set by the channel's price per can: what the shelf price leaves the store" style={{ ...num, border: "none", color: C.muted }}>{pct(e.storeMargin)}</div>
                    : <input type="number" step="1" value={c.margin_pct ?? 0} onChange={(ev) => ch.update(c.id, { margin_pct: ev.target.value === "" ? 0 : parseFloat(ev.target.value) })} style={{ ...num, background: "#FBE84A22" }} />}</td>
                  <td style={td}><input type="number" step="1" value={c.commission_pct ?? 0} onChange={(ev) => ch.update(c.id, { commission_pct: ev.target.value === "" ? 0 : parseFloat(ev.target.value) })} style={num} /></td>
                  <td style={td}>
                    <select value={c.freight_absorbed ? "1" : "0"} onChange={(ev) => ch.update(c.id, { freight_absorbed: ev.target.value === "1" })}
                      style={{ ...inp, cursor: "pointer", color: c.freight_absorbed ? "#E8A217" : "#22C55E" }}>
                      <option value="0">Buyer pays</option>
                      <option value="1">We pay</option>
                    </select>
                  </td>
                  <td style={rt}>{money(e.wholesale)}{e.twoTier && <div style={{ fontSize: 12, color: C.muted }}>2-tier</div>}</td>
                  <td style={{ ...rt, color: e.takeRate != null && e.takeRate < 45 ? "#D7262B" : C.text }}>{pct(e.takeRate)}</td>
                  <td style={rt}>{money(e.gmD)}</td>
                  <td style={{ ...rt, color: gmColor(e.gmP), fontWeight: 700 }}>{pct(e.gmP)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: -8, marginBottom: 24 }}>
        Yellow = editable. <b>Price / can</b> sets a channel's wholesale price per can (Kava bars &amp; shops: $3.75 against the $7.49 single-can shelf price); the store pays it × the pack's cans and Buyer margin shows what the shelf price leaves the store. Empty = Wholesale = MSRP × (1 − retailer margin) × (1 − buyer margin), less commission. For a distributor lane set both layers (retailer + distributor); for direct-to-retail leave retailer margin at 0. <b>Take rate</b> = the share of shelf price TenPlus keeps. GM% is what TenPlus keeps after landed product COGS. Green ≥ 40% · amber ≥ 25% · red below. <b>Freight</b> defaults to <span style={{ color: "#22C55E" }}>Buyer pays</span> (pass-through — bulk LTL billed to the buyer, not in our cost); switch to <span style={{ color: "#E8A217" }}>We pay</span> only for an FOB-destination deal.
      </MoreInfo>

      {distChannel && (
        <DistributorLane C={C} channel={distChannel} stack={distStack} states={distGates} targetGm={distTarget} quote={distQuote}
          onTarget={(n) => { setDistTarget(n); saveSetting(TARGET_GM_KEY, { num: n }); }}
          onQuote={(v) => { setDistQuote(v || ""); saveSetting(MARGIN_QUOTE_KEY, { txt: v }); }} />
      )}
      {}
      {kegChannels.length > 0 && (<>
        <div style={{ marginBottom: 8, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>Kegs</h2>
          {kegCost && !kegCost.complete && <Pill C={C} tone="amber">{kegCost.missing.map((m) => (m === "keg" ? "Keg price" : "Fill fee")).join(" and ")} to be confirmed</Pill>}
        </div>
        <div data-keg-lanes style={{ ...card, overflowX: "auto", padding: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
            <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>
              <th style={{ ...th, width: "18%" }}>Channel</th>
              <th style={th}>Keg</th>
              <th style={{ ...th, textAlign: "right" }} title="What the bar pays TenPlus for a pour (empty = not set yet)">Price / pour</th>
              <th style={{ ...th, textAlign: "right" }} title="What the bar charges for the pour (empty = the can's shelf price)">Bar charges</th>
              <th style={{ ...th, textAlign: "right" }}>Bar margin</th>
              <th style={{ ...th, textAlign: "right" }} title="The dearest flavour's liquid + keg + fill, per pour">Cost / pour</th>
              <th style={{ ...th, textAlign: "right" }}>Your GM / pour</th>
              <th style={{ ...th, textAlign: "right" }}>Your GM%</th>
              <th style={{ ...th, textAlign: "right" }}>Price / keg</th>
              <th style={{ ...th, textAlign: "right" }} title="Retail › Accounts with Interested in kegs ticked">Interested</th>
            </tr></thead>
            <tbody>
              {kegChannels.map((c) => {
                const e = kegEcon(c);
                const names = (keg?.interested || []).map((a) => [a.name, a.city].filter(Boolean).join(", ")).join("\n");
                return (
                  <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ ...td, minWidth: 160, fontWeight: 600 }}>{c.name}</td>
                    <td style={{ ...td, color: C.muted, fontSize: 13 }}>{keg ? `${keg.format.label} · ${e.servings} × ${keg.format.serving_oz} oz` : "—"}</td>
                    <td style={td}><input key={"wps" + (c.wholesale_per_serving ?? "")} type="number" step="0.01" min="0" placeholder="—" defaultValue={c.wholesale_per_serving ?? ""} aria-label={"Price per pour for " + c.name}
                      onBlur={(ev) => { const v = ev.target.value; const n = v === "" ? null : parseFloat(v); if (v !== "" && !(n > 0)) return; if (n !== (c.wholesale_per_serving ?? null)) ch.update(c.id, { wholesale_per_serving: n }); }}
                      onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }} style={{ ...num, width: 80, background: "#FBE84A22" }} /></td>
                    <td style={td}><input key={"pp" + (c.pour_price ?? "")} type="number" step="0.01" min="0" placeholder={e.pourFromCan ? money(e.pour) : "—"} defaultValue={c.pour_price ?? ""} aria-label={"Bar's price for a pour on " + c.name}
                      title={e.pourFromCan ? "Empty = the can's shelf price" : undefined}
                      onBlur={(ev) => { const v = ev.target.value; const n = v === "" ? null : parseFloat(v); if (v !== "" && !(n > 0)) return; if (n !== (c.pour_price ?? null)) ch.update(c.id, { pour_price: n }); }}
                      onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }} style={{ ...num, width: 80, background: "#FBE84A22" }} /></td>
                    <td style={rt}>{pct(e.barMargin)}</td>
                    <td style={{ ...rt, color: e.complete ? C.text : "#E8A217" }}>{e.complete ? money(e.costPerServing) : e.knownPerServing != null ? <span title="The liquid only — the keg and the fill aren't priced yet">{money(e.knownPerServing)} + keg + fill</span> : "—"}</td>
                    <td style={rt}>{e.gmPerServing != null ? money(e.gmPerServing) : e.gmKnownPerServing != null ? <span style={{ color: C.muted }} title="Before the keg and the fill, which aren't priced yet">≤ {money(e.gmKnownPerServing)}</span> : "—"}</td>
                    <td style={{ ...rt, color: gmColor(e.gmPct), fontWeight: 700 }}>{pct(e.gmPct)}</td>
                    <td style={rt}>{money(e.pricePerKeg)}</td>
                    <td style={rt} title={names || "No account has ticked Interested in kegs yet"}>{keg ? keg.interested.length : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: -8, marginBottom: 24 }}>
          A keg lane is priced per 12 oz pour, not per can. <b>Price / pour</b> is what the bar pays TenPlus; <b>Bar charges</b> is their menu price for the pour (empty = the can’s single shelf price, the same 200 mg kavalactones). Cost / pour is the dearest HYDRATION flavour’s keg — the liquid from the BOM, the keg and the filling fee, from Unit Economics’ keg card; until Good Spring quotes the keg and the fill it shows the liquid only and your GM as an upper bound (≤). <b>Interested</b> counts Retail › Accounts with “Interested in kegs” ticked (passed accounts left out). Keg orders don’t reach the Budget yet.
        </MoreInfo>
      </>)}

      {}
      <div style={{ ...card, marginBottom: 24, display: "flex", alignItems: "center", gap: 12, borderColor: C.accent + "44" }}>
        <span style={{ fontSize: 18 }}>→</span>
        <div style={{ fontSize: 13.5, color: C.text }}>
          <b>Retail accounts &amp; order forecasts moved to the Retail CRM.</b>
          <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Add retailers, set each one's channel, and forecast bulk orders (size × frequency) in <b style={{ color: C.text }}>Sales &amp; Marketing › Retail</b>. Those orders price off the channel margins here and book into the Budget + Revenue Forecast.</MoreInfo>
        </div>
      </div>

      {}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <div>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: C.text, margin: 0 }}>Trade costs — cost to win shelf</h2>
          <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Planned {money(tradeTotals.planned)} · committed {money(tradeTotals.committed)} · paid {money(tradeTotals.paid)}.<MoreInfo inline>Planned + committed feed the Budget as committed GTM spend.</MoreInfo></div>
        </div>
        <button style={btn} onClick={() => tc.add({ kind: "slotting", amount: 0, currency: "USD", status: "planned", bucket: "GTM" })}>+ Trade cost</button>
      </div>
      <div style={{ ...card, overflowX: "auto", padding: 0 }}>
        {trade.length === 0 ? (
          <div style={{ padding: 32, textAlign: "center", color: C.muted }}>No trade costs yet. Add slotting fees, free fills, broker commission and demos as you commit them.</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
            <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>
              <th style={th}>Kind</th>
              <th style={{ ...th, width: "20%" }}>Description</th>
              <th style={{ ...th, textAlign: "right" }}>Amount</th>
              <th style={th}>Due</th>
              <th style={th}>Status</th>
              <th style={{ ...th, width: 28 }}></th>
            </tr></thead>
            <tbody>
              {trade.map((r) => (
                <tr key={r.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={td}>
                    <select value={r.kind} onChange={(e) => tc.update(r.id, { kind: e.target.value })} style={{ ...inp, cursor: "pointer" }}>
                      {TRADE_KINDS.map((k) => <option key={k.k} value={k.k}>{k.l}</option>)}
                    </select>
                  </td>
                  <td style={{ ...td, minWidth: 140 }}><input value={r.description || ""} onChange={(e) => tc.update(r.id, { description: e.target.value })} placeholder="—" style={inp} /></td>
                  <td style={td}><input type="number" step="50" value={r.amount ?? 0} onChange={(e) => tc.update(r.id, { amount: e.target.value === "" ? 0 : parseFloat(e.target.value) })} style={num} /></td>
                  <td style={td}><input type="date" value={r.due_date || ""} onChange={(e) => tc.update(r.id, { due_date: e.target.value || null })} style={{ ...inp, colorScheme: C.mode === "light" ? "light" : "dark" }} /></td>
                  <td style={td}>
                    <select value={r.status} onChange={(e) => tc.update(r.id, { status: e.target.value })} style={{ ...inp, cursor: "pointer" }}>
                      <option value="planned">Planned</option>
                      <option value="committed">Committed</option>
                      <option value="paid">Paid</option>
                    </select>
                  </td>
                  <td style={{ ...td, textAlign: "center" }}><button onClick={() => tc.remove(r.id)} title="Remove" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 15 }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function Fragment2({ children }) { return children; }

const CADENCES = [
  { k: "once", l: "One-time" },
  { k: "monthly", l: "Monthly" },
  { k: "quarterly", l: "Quarterly" },
  { k: "custom", l: "Every N mo" },
];

function BulkOrders({ p, channel, os, co, orderEcon, packEcon, C, money, pct, mLabelP, inp, num, btn }) {
  const th = { textAlign: "right", padding: "5px 7px", fontSize: 12, fontWeight: 700, color: C.muted, whiteSpace: "nowrap" };
  const cell = { padding: "4px 7px", verticalAlign: "middle" };
  const rtc = { ...cell, textAlign: "right", fontFamily: "JetBrains Mono, monospace", fontSize: 13.5, color: C.text };
  const small = { ...inp, padding: "4px 6px", fontSize: 13.5 };
  const smNum = { ...small, textAlign: "right", fontFamily: "JetBrains Mono, monospace", width: 70 };
  const packs = Object.keys(packEcon);
  const gmColor = (v) => v == null ? C.muted : v >= 40 ? "#2ECC71" : v >= 25 ? "#E2F74B" : "#D7262B";
  const parse = (v) => (v === "" || v == null ? null : (isNaN(parseFloat(v)) ? null : parseFloat(v)));
  return (
    <div style={{ padding: "10px 14px 14px 40px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13, color: C.muted }}>
          <b style={{ color: C.text }}>Bulk sales forecast — {p.name || "account"}</b>
          {channel
            ? <span> · prices off the <b style={{ color: C.text }}>{channel.name}</b> lane.<MoreInfo inline>Revenue, wholesale COGS and bulk freight book to the Budget on each ship month.</MoreInfo></span>
            : <span style={{ color: "#D7262B" }}> · assign a Channel to this partner (above) to price its orders.</span>}
        </div>
        <button style={{ ...btn, padding: "5px 11px", fontSize: 13, opacity: channel ? 1 : 0.5 }} disabled={!channel}
          onClick={() => co.add({ partner_id: p.id, pack: channel?.pack || packs[0] || "12-pack", units: 0, start_ym: new Date().toISOString().slice(0, 7), cadence: "once", interval_months: 2, occurrences: 1, budget_mode: "forecast", sort_order: os.length })}>
          + Order
        </button>
      </div>
      {os.length === 0 ? (
        <div style={{ fontSize: 13, color: C.muted, padding: "6px 0" }}>No bulk orders yet. Add a one-time or recurring order — a case count, a start month, and a cadence.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 880 }}>
            <thead><tr style={{ borderBottom: `1px solid ${C.border}` }}>
              <th style={{ ...th, textAlign: "left" }}>Pack</th>
              <th style={th} title="Packs per shipment">Packs / ship</th>
              <th style={{ ...th, textAlign: "left" }}>First ship</th>
              <th style={{ ...th, textAlign: "left" }}>Cadence</th>
              <th style={th} title="Number of shipments (1 = one-time)"># ships</th>
              <th style={{ ...th, textAlign: "left" }}>Budget</th>
              <th style={th}>Rev / ship</th>
              <th style={th}>GM%</th>
              <th style={th} title="Bulk outbound freight per shipment (auto pallet estimate; editable)">Freight / ship</th>
              <th style={th}>Total revenue</th>
              <th style={{ ...th, textAlign: "left" }}>Schedule</th>
              <th style={{ ...th, width: 24 }}></th>
            </tr></thead>
            <tbody>
              {os.map((o) => {
                const ec = orderEcon(o, p);
                const first = ec.months[0], last = ec.months[ec.months.length - 1];
                return (
                  <tr key={o.id} style={{ borderBottom: `1px solid ${C.border}`, opacity: o.budget_mode === "off" ? 0.55 : 1 }}>
                    <td style={cell}><select value={o.pack} onChange={(e) => co.update(o.id, { pack: e.target.value })} style={{ ...small, cursor: "pointer", width: 90 }}>{packs.map((pk) => <option key={pk} value={pk}>{pk}</option>)}</select></td>
                    <td style={cell}><input type="number" min="0" value={o.units ?? 0} onChange={(e) => co.update(o.id, { units: parse(e.target.value) ?? 0 })} style={smNum} /></td>
                    <td style={cell}><input type="month" value={o.start_ym || ""} onChange={(e) => co.update(o.id, { start_ym: e.target.value || null })} style={{ ...small, width: 120, colorScheme: C.mode === "light" ? "light" : "dark" }} /></td>
                    <td style={cell}>
                      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                        <select value={o.cadence} onChange={(e) => co.update(o.id, { cadence: e.target.value })} style={{ ...small, cursor: "pointer", width: 96 }}>{CADENCES.map((c) => <option key={c.k} value={c.k}>{c.l}</option>)}</select>
                        {o.cadence === "custom" && <input type="number" min="1" title="Every N months" value={o.interval_months ?? 1} onChange={(e) => co.update(o.id, { interval_months: Math.max(1, parseInt(e.target.value) || 1) })} style={{ ...smNum, width: 44 }} />}
                      </div>
                    </td>
                    <td style={cell}><input type="number" min="1" disabled={o.cadence === "once"} value={o.cadence === "once" ? 1 : (o.occurrences ?? 1)} onChange={(e) => co.update(o.id, { occurrences: Math.max(1, parseInt(e.target.value) || 1) })} style={{ ...smNum, width: 50, opacity: o.cadence === "once" ? 0.5 : 1 }} /></td>
                    <td style={cell}>
                      <select value={o.budget_mode === "off" ? "off" : "forecast"} onChange={(e) => co.update(o.id, { budget_mode: e.target.value })} style={{ ...small, cursor: "pointer", width: 92 }} title="Forecast books this order into the Budget; Off excludes it">
                        <option value="forecast">Forecast</option>
                        <option value="off">Off</option>
                      </select>
                    </td>
                    <td style={rtc}>{money(ec.ship.revenue)}</td>
                    <td style={{ ...rtc, color: gmColor(ec.pe.gmP), fontWeight: 700 }}>{pct(ec.pe.gmP)}</td>
                    <td style={cell}><input type="text" inputMode="decimal" value={o.freight_override ?? ""} placeholder={money(ec.ship.autoFreight)} onChange={(e) => co.update(o.id, { freight_override: parse(e.target.value) })} title={`Auto estimate ${money(ec.ship.autoFreight)} · ${ec.ship.pallets} pallet(s), ${ec.ship.cases} cases`} style={{ ...smNum, width: 78 }} /></td>
                    <td style={{ ...rtc, fontWeight: 700 }}>{money(ec.totalRevenue)}</td>
                    <td style={{ ...cell, fontSize: 13, color: C.muted, whiteSpace: "nowrap" }}>{first ? (ec.n > 1 ? `${mLabelP(first)} → ${mLabelP(last)} · ${ec.n}×` : mLabelP(first)) : "—"}</td>
                    <td style={{ ...cell, textAlign: "center" }}><button onClick={() => co.remove(o.id)} title="Remove order" style={{ background: "transparent", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
