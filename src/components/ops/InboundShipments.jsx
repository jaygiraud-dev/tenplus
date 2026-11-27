
import { useEffect, useMemo, useState } from "react";
import { Tile, TileRow, Button, Card, Pill } from "../ui";
import { loadRun1Inbound } from "../../lib/run1Inbound";
import { inboundLanes, countsLine, LANES } from "../../lib/inboundRoadmap";
import { cardIdOf } from "../../lib/pulse";
import { STAGES, STATUS_LABEL, stageIndex, isOpen, isMoving, daysToEta, dashboardStats, ledgerBalances, trackingUrl, itemsValue, carrierOf, siteLine } from "../../lib/inbound";
import { liveCarrierOf } from "../../lib/carriers";
import { VENDOR_NAME } from "../../lib/vendorLeads";
import { useAutoSave, useCommitOnClose } from "../../lib/useAutoSave";
import { authFetch } from "../../lib/authFetch";
import { mailCall } from "../../lib/mailApi";
import { receivePlan } from "../../lib/trackingMail";
import { COPACKER_SETTING, readCopacker } from "../../lib/runCost";
import MoreInfo from "../MoreInfo";

const money = (n) => "$" + (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString();
const dFmt = (iso) => (iso ? new Date(String(iso).slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "—");
const vname = (id) => VENDOR_NAME[id] || String(id || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export default function InboundShipments({ C, supabase }) {
  const [ships, setShips] = useState([]);
  const [items, setItems] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [stock, setStock] = useState([]);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [tracking, setTracking] = useState(null);
  const [run1, setRun1] = useState(null);
  const [openRow, setOpenRow] = useState(null);
  const [finds, setFinds] = useState([]);

  const load = async () => {
    const [s, i, l, r] = await Promise.all([
      supabase.from("shipments").select("*").order("created_at", { ascending: false }),
      supabase.from("shipment_items").select("*").order("sort_order"),
      supabase.from("inventory_ledger").select("*").order("created_at", { ascending: false }),
      supabase.from("raw_inventory").select("code,vendor_id,ingredient,unit,on_hand"),
    ]);
    const e = s.error || i.error || l.error;
    if (e) { setErr(e.message); return; }
    setShips(s.data || []); setItems(i.data || []); setLedger(l.data || []); setStock(r.data || []);
    supabase.from("tracking_finds").select("*").order("found_at", { ascending: false }).then(({ data }) => setFinds(data || []), () => {});
    loadRun1Inbound(supabase).then(setRun1, (e) => setRun1({ error: e.message || String(e) }));
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const findOf = useMemo(() => Object.fromEntries(finds.filter((f) => f.shipment_id).map((f) => [f.shipment_id, f])), [finds]);
  const itemsBy = useMemo(() => { const m = {}; items.forEach((i) => { (m[i.shipment_id] = m[i.shipment_id] || []).push(i); }); return m; }, [items]);
  const stats = useMemo(() => dashboardStats(ships, items), [ships, items]);
  const setOnHand = async (code, val) => {
    setStock((p) => p.map((r) => (r.code === code ? { ...r, on_hand: val } : r)));
    const { error } = await supabase.from("raw_inventory").update({ on_hand: val, updated_at: new Date().toISOString() }).eq("code", code);
    if (error) setErr(error.message);
  };
  const balances = useMemo(() => Object.values(ledgerBalances(ledger)).filter((b) => b.qty !== 0).sort((a, b) => b.value - a.value), [ledger]);
  const open = ships.filter(isOpen).sort((a, b) => String(a.eta || "9999").localeCompare(String(b.eta || "9999")));
  const done = ships.filter((s) => !isOpen(s));

  const patch = async (id, p) => {
    setShips((prev) => prev.map((s) => (s.id === id ? { ...s, ...p } : s)));
    const { error } = await supabase.from("shipments").update({ ...p, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setErr(error.message);
  };
  const receive = async (s) => {
    setErr(null);
    const have = itemsBy[s.id] || [];
    let po = null, poLines = [], copackerId = null;
    if (!have.length && s.po_id) {
      const [p, l, c] = await Promise.all([
        supabase.from("purchase_orders").select("id,po_number,vendor_id,status").eq("id", s.po_id).maybeSingle(),
        supabase.from("po_line_items").select("*").eq("po_id", s.po_id).order("sort_order"),
        supabase.from("finance_settings").select("txt").eq("key", COPACKER_SETTING).maybeSingle(),
      ]);
      if (p.error || l.error) { setErr(`Not received — ${(p.error || l.error).message}`); return; }
      po = p.data; poLines = l.data || []; copackerId = readCopacker(c.data?.txt);
    }
    const plan = receivePlan(s, { items: have, po, poLines, copackerId, today: new Date().toISOString().slice(0, 10) });
    if (plan.why) { setErr(`Not received — ${plan.why}`); return; }
    const list = have.length ? have : plan.add;
    const val = itemsValue(list) + (Number(s.freight_cost) || 0);
    if (!window.confirm(`Receive ${vname(s.vendor_id)}'s shipment into inventory, dated ${dFmt(plan.on)}?\n\n${list.map((i) => `${qtyFmt(i.qty)} ${i.unit || ""} ${i.description || i.code}`).join("\n")}${plan.add.length ? `\n\n(Items taken from ${po?.po_number || "its PO"}.)` : ""}\n\nAdds it to stock and the inventory ledger at ${money(val)} landed cost.`)) return;
    setBusy(s.id);
    if (plan.add.length) {
      const { error } = await supabase.from("shipment_items").insert(plan.add.map((i) => ({ ...i, shipment_id: s.id })));
      if (error) { setBusy(null); setErr(`Not received — ${error.message}`); return; }
    }
    const { error } = await supabase.rpc("receive_shipment", { p_id: s.id, p_on: plan.on });
    setBusy(null);
    if (error) setErr(`Not received — ${error.message}`);
    load();
  };
  const unreceive = async (s) => {
    if (!window.confirm(`Undo the receipt of ${vname(s.vendor_id)}'s shipment? Its items come back out of stock and the ledger gets reversing entries.`)) return;
    setBusy(s.id); setErr(null);
    const { error } = await supabase.rpc("unreceive_shipment", { p_id: s.id });
    setBusy(null);
    if (error) setErr(`Not undone — ${error.message}`); else load();
  };
  const patchItem = async (id, p) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...p } : i)));
    const { error } = await supabase.from("shipment_items").update(p).eq("id", id);
    if (error) setErr(error.message);
  };
  const addItem = async (shipmentId, it) => {
    const { error } = await supabase.from("shipment_items").insert({ shipment_id: shipmentId, code: it.code, description: it.description, unit: it.unit, qty: Number(it.qty), unit_cost: Number(it.unit_cost) || 0, sort_order: (itemsBy[shipmentId] || []).length });
    if (error) setErr(error.message); else load();
  };
  const removeItem = async (it) => {
    if (!window.confirm(`Remove ${it.description || it.code} from this shipment?`)) return;
    const { error } = await supabase.from("shipment_items").delete().eq("id", it.id);
    if (error) setErr(error.message); else setItems((prev) => prev.filter((x) => x.id !== it.id));
  };
  const remove = async (s) => {
    if (!window.confirm(`Delete this ${vname(s.vendor_id)} shipment? Nothing has been received from it.`)) return;
    const { error } = await supabase.from("shipments").delete().eq("id", s.id);
    if (error) setErr(error.message); else setShips((prev) => prev.filter((x) => x.id !== s.id));
  };

  const refreshTracking = async () => {
    setTracking("busy");
    const mail = await mailCall("sync").then(() => "Email read", () => "Email not read just now");
    const others = open.filter((s) => s.tracking_number && !liveCarrierOf(s)).length;
    try {
      const r = await authFetch("/.netlify/functions/fedex-track", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      setTracking(r.ok ? [
        mail,
        j.found ? `Email: ${j.found} new tracking number${j.found === 1 ? "" : "s"}${j.added ? ` · ${j.added} put on shipments` : ""}` : "Email: no new tracking numbers",
        `FedEx / UPS checked ${j.checked} · updated ${j.updated}${j.failed ? ` · ${j.failed} not read` : ""}`,
        j.received ? `${j.received} received into stock` : null,
        others ? `${others} other carrier${others === 1 ? "" : "s"}: from their emails, Track ↗ for the latest` : null,
      ].filter(Boolean).join(" · ") : (j.error || `Tracking failed (${r.status})`));
      if (r.ok) load();
    } catch (e) { setTracking(e.message || String(e)); }
  };

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow };
  const label = { fontSize: 12.5, fontWeight: 700, color: C.text2 };
  const inp = { background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, padding: "4px 6px", fontSize: 13.5, outline: "none", fontFamily: "inherit" };

  return (
    <div style={{ marginBottom: 28 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10, gap: 10, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", color: C.text }}>Inventory &amp; Freight</h1>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {tracking && tracking !== "busy" && <span style={{ fontSize: 13, color: C.muted }}>{tracking} <button onClick={() => setTracking(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></span>}
        <button onClick={refreshTracking} disabled={tracking === "busy"} title="Read new email (a supplier's, broker's or carrier's shipping news goes onto its shipment), then ask FedEx and UPS about every open shipment of theirs and receive what they delivered. Other carriers (Echo, FFE…) update from their emails; Track ↗ opens their page (also runs 3× a day)" style={{ fontSize: 14, fontWeight: 700, background: C.inset, color: C.text, border: `1px solid ${C.border}`, borderRadius: 10, padding: "9px 14px", cursor: "pointer" }}>{tracking === "busy" ? "Checking shipments…" : "↻ Check shipments"}</button>
        <Button C={C} kind="primary" onClick={() => setAdding(true)}>+ Shipment</Button>
        </div>
      </div>
      {err && <div style={{ fontSize: 13.5, color: "#E5484D", marginBottom: 8, display: "flex", gap: 8 }}><span>{err}</span><button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></div>}

      {}
      <TileRow min={200}>
        <Tile C={C} loud={stats.toReceive > 0} tone={stats.toReceive ? "rose" : "teal"} value={stats.toReceive} label="Landed — to receive" sub={stats.toReceive ? "Receive into inventory" : "Nothing waiting"} />
        <Tile C={C} value={stats.inTransit} label={stats.inTransit === 1 ? "Shipment in transit" : "Shipments in transit"} sub={stats.itemNames.join(", ") || "—"} />
        <Tile C={C} tone="gold" value={money(stats.value)} label="Value in transit" sub="Goods + freight, at cost" />
        <Tile C={C} tone={stats.late ? "rose" : null} value={stats.arrivingThisWeek} label="Arriving in 7 days" sub={stats.late ? `${stats.late} late` : "None late"} />
      </TileRow>

      {open.length === 0 && !run1?.tl && <div style={{ ...card, padding: 18, color: C.muted, fontSize: 13.5, textAlign: "center", marginBottom: 14 }}>No open shipments. + Shipment adds one.</div>}
      <Run1Table C={C} run1={run1} open={open} openRow={openRow} setOpenRow={setOpenRow}
        renderCards={(list) => list.map((s) => <ShipmentCard key={s.id} s={s} items={itemsBy[s.id] || []} C={C} card={{ ...card, boxShadow: "none", background: C.inset }} inp={inp} label={label} busy={busy === s.id}
          onPatch={(p) => patch(s.id, p)} onReceive={() => receive(s)} onRemove={() => remove(s)} find={findOf[s.id]}
          stock={stock} onItemPatch={patchItem} onItemAdd={(it) => addItem(s.id, it)} onItemRemove={removeItem} />)} />

      <EmailFinds C={C} finds={finds.filter((f) => !ships.some((x) => String(x.tracking_number || "").replace(/[\s-]+/g, "") === f.number))} vendors={[...new Set([...Object.keys(VENDOR_NAME), ...ships.map((x) => x.vendor_id)])].sort((a, b) => vname(a).localeCompare(vname(b)))}
        onDismiss={async (f) => {
          setFinds((p) => p.map((x) => (x.number === f.number ? { ...x, state: "dismissed" } : x)));
          const { error } = await supabase.from("tracking_finds").update({ state: "dismissed", updated_at: new Date().toISOString() }).eq("number", f.number);
          if (error) setErr(error.message);
        }}
        onAssign={async (f, vendorId) => {
          setErr(null);
          const r = await authFetch("/.netlify/functions/fedex-track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assign: { number: f.number, vendor_id: vendorId } }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { setErr(j.error || `Not added (${r.status})`); return; }
          if (j.kind === "unmatched") setErr(j.reason);
          load();
        }} />

      {done.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <button onClick={() => setShowDone((v) => !v)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0 }}>{showDone ? "▾" : "▸"} Received ({done.length})</button>
          {showDone && (
            <div style={{ ...card, marginTop: 6, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                <tbody>{done.map((s) => (
                  <tr key={s.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ padding: "8px 12px", color: C.text, fontWeight: 600 }}>{vname(s.vendor_id)}</td>
                    <td style={{ padding: "8px 12px", color: C.muted }}>{(itemsBy[s.id] || []).map((i) => `${qtyFmt(i.qty)} ${i.unit || ""} ${i.description || i.code}`).join(" · ")}</td>
                    <td style={{ padding: "8px 12px", color: C.muted }} title={s.receive_note || ""}>{STATUS_LABEL[s.status]} {s.received_at ? dFmt(s.received_at) : ""}{s.received_via === "fedex" ? " · by itself on FedEx's delivery" : s.received_via === "ups" ? " · by itself on UPS's delivery" : s.received_via === "po" ? " · stock came in through its PO" : ""}</td>
                    <td style={{ padding: "8px 12px", textAlign: "right" }}>{s.status === "received" && <button onClick={() => unreceive(s)} disabled={busy === s.id} style={{ fontSize: 13, background: "none", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 4, padding: "3px 8px", cursor: "pointer" }}>Undo receipt</button>}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text, margin: "6px 0 10px" }}>Inventory ledger</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 10 }}>
        <div style={{ ...card, overflowX: "auto" }}>
          <div style={{ ...label, padding: "10px 12px 4px" }}>On hand at cost</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr>{["Item", "Qty", "Avg cost", "Value"].map((h, i) => <th key={h} style={{ ...label, textAlign: i ? "right" : "left", padding: "6px 12px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
            <tbody>
              {balances.length === 0 && <tr><td colSpan={4} style={{ padding: 12, color: C.muted }}>Nothing received through the ledger yet.</td></tr>}
              {balances.map((b) => (
                <tr key={b.code} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ padding: "6px 12px", color: C.text }}>{b.description || b.code} <span style={{ color: C.muted, fontSize: 12 }}>{b.code}</span></td>
                  <td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace" }}>{qtyFmt(b.qty)} {b.unit}</td>
                  <td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: C.muted }}>{money(b.avg_cost)}</td>
                  <td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: C.text }}>{money(b.value)}</td>
                </tr>))}
              {balances.length > 0 && <tr style={{ borderTop: `1px solid ${C.border}` }}><td colSpan={3} style={{ padding: "6px 12px", color: C.muted }}>Total raw-material inventory (ledger)</td><td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", fontWeight: 700, color: C.text }}>{money(balances.reduce((a, b) => a + b.value, 0))}</td></tr>}
            </tbody>
          </table>
        </div>
        <div style={{ ...card, overflowX: "auto" }}>
          <div style={{ ...label, padding: "10px 12px 4px" }}>Latest movements</div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead><tr>{["Date", "Item", "Qty", "Cost", ""].map((h, i) => <th key={i} style={{ ...label, textAlign: i >= 2 && i <= 3 ? "right" : "left", padding: "6px 12px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
            <tbody>
              {ledger.length === 0 && <tr><td colSpan={5} style={{ padding: 12, color: C.muted }}>No movements yet. Receiving a shipment or a PO writes here.</td></tr>}
              {ledger.slice(0, 15).map((r) => (
                <tr key={r.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ padding: "6px 12px", color: C.muted, whiteSpace: "nowrap" }}>{dFmt(r.occurred_on)}</td>
                  <td style={{ padding: "6px 12px", color: C.text }}>{r.description || r.code} <span style={{ color: C.muted, fontSize: 12 }}>{vname(r.vendor_id)}</span></td>
                  <td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: Number(r.qty) < 0 ? "#E5484D" : C.text }}>{Number(r.qty) > 0 ? "+" : ""}{qtyFmt(r.qty)} {r.unit}</td>
                  <td style={{ padding: "6px 12px", textAlign: "right", fontFamily: "JetBrains Mono, monospace" }}>{money(r.total_cost)}</td>
                  <td style={{ padding: "6px 12px", color: C.muted, fontSize: 12.5 }} title={r.note || ""}>{r.kind}{r.source_type === "po" ? " · PO" : ""}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
      </div>

      {}
      <div style={{ ...card, overflowX: "auto", marginTop: 10 }}>
        <div style={{ ...label, padding: "10px 12px 4px" }}>Stock on hand · what the Planner orders against</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 560 }}>
          <thead><tr>{["Item", "Vendor", "Code", "On hand", "Unit"].map((h, i) => <th key={h} style={{ ...label, textAlign: i === 3 ? "right" : "left", padding: "6px 12px", fontWeight: 600 }}>{h}</th>)}</tr></thead>
          <tbody>
            {stock.length === 0 && <tr><td colSpan={5} style={{ padding: 12, color: C.muted }}>No stock items yet.</td></tr>}
            {stock.map((r) => (
              <tr key={r.code} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: "6px 12px", color: C.text }}>{r.ingredient || r.code}</td>
                <td style={{ padding: "6px 12px", color: C.muted }}>{vname(r.vendor_id)}</td>
                <td style={{ padding: "6px 12px", color: C.muted, fontSize: 12.5 }}>{r.code}</td>
                <td style={{ padding: "4px 12px", textAlign: "right" }}><OnHandInput C={C} inp={inp} value={r.on_hand} onCommit={(v) => setOnHand(r.code, v)} /></td>
                <td style={{ padding: "6px 12px", color: C.muted }}>{r.unit}</td>
              </tr>))}
          </tbody>
        </table>
      </div>

      {adding && <AddShipment C={C} inp={inp} label={label} stock={stock} onClose={() => setAdding(false)}
        onCommit={async (d) => {
          const { data, error } = await supabase.from("shipments").insert({
            vendor_id: d.vendor_id, carrier: d.carrier || null, tracking_number: d.tracking_number || null,
            status: d.status, ship_date: d.ship_date || null, eta: d.eta || null, freight_cost: Number(d.freight_cost) || 0,
            ship_to: siteLine(run1?.site) || null, notes: d.notes || null,
          }).select("id").single();
          if (error) { setErr(error.message); return; }
          const rows = d.items.filter((i) => i.code && Number(i.qty) > 0).map((i, k) => ({ shipment_id: data.id, code: i.code, description: i.description, qty: Number(i.qty), unit: i.unit, unit_cost: Number(i.unit_cost) || 0, sort_order: k }));
          if (rows.length) { const { error: e2 } = await supabase.from("shipment_items").insert(rows); if (e2) setErr(e2.message); }
          load();
        }} />}
    </div>
  );
}

function ShipmentCard({ s, items, C, card, inp, label, busy, onPatch, onReceive, onRemove, find = null, stock = [], onItemPatch, onItemAdd, onItemRemove }) {
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false);
  const carrier = carrierOf(s);
  const guessed = !s.carrier && !!carrier;
  const [eta, setEta] = useState(s.eta || "");
  useEffect(() => { setEta(s.eta || ""); }, [s.eta]);
  useAutoSave(eta, (v) => { if ((v || null) !== (s.eta || null)) onPatch({ eta: v || null, eta_source: "manual" }); }, { delay: 500 });
  const idx = stageIndex(s.status);
  const d = daysToEta(s);
  const url = trackingUrl(s);
  const val = itemsValue(items) + (Number(s.freight_cost) || 0);
  const etaTone = s.status === "delivered" ? "#17b0a6" : d == null ? C.muted : d < 0 ? "#E5484D" : d <= 3 ? "#E2F74B" : C.muted;
  return (
    <div style={{ ...card, padding: "12px 14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
        <div>
          <span style={{ fontWeight: 700, color: C.text, fontSize: 14 }}>{vname(s.vendor_id)}</span>
          <span style={{ color: C.muted, fontSize: 13.5, marginLeft: 10 }} title={guessed ? "Carrier read from the tracking number — set it with ✎" : ""}>{carrier || "carrier ?"}{guessed ? "*" : ""} {s.tracking_number || ""}</span>
          {url && <a href={url} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, color: C.accent, marginLeft: 10, textDecoration: "none" }}>Track ↗</a>}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select value={s.status} onChange={(e) => onPatch({ status: e.target.value, ...(e.target.value === "delivered" && !s.delivered_on ? { delivered_on: new Date().toISOString().slice(0, 10) } : {}) })} style={inp}>
            {[...STAGES.filter((x) => x.key !== "received"), { key: "exception", label: "Exception" }, { key: "cancelled", label: "Cancelled" }].map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
          <button onClick={onReceive} disabled={busy} style={{ fontSize: 13, fontWeight: 700, background: s.status === "delivered" ? "#17b0a6" : "transparent", color: s.status === "delivered" ? "#fff" : C.text, border: `1px solid ${s.status === "delivered" ? "#17b0a6" : C.border}`, borderRadius: 5, padding: "5px 10px", cursor: "pointer" }}>{busy ? "Receiving…" : "Receive into inventory"}</button>
          <button onClick={() => setEditing((v) => !v)} title="Edit carrier, tracking, dates, freight, items" style={{ fontSize: 13, background: editing ? C.border : "transparent", color: C.text, border: `1px solid ${C.border}`, borderRadius: 5, padding: "5px 10px", cursor: "pointer" }}>✎ {editing ? "Done" : "Edit"}</button>
          <button onClick={onRemove} title="Delete this shipment" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5 }}>✕</button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 4, margin: "12px 0 6px" }}>
        {STAGES.map((st, i) => (
          <div key={st.key} style={{ flex: 1 }}>
            <div style={{ height: 6, borderRadius: 3, background: s.status === "exception" && i === Math.max(idx, 2) ? "#E5484D" : i <= idx ? "#17b0a6" : C.border }} />
            <div style={{ fontSize: 12, color: i <= idx ? C.text : C.muted, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{st.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 13.5, color: C.muted, alignItems: "center", marginBottom: 8 }}>
        <span>Shipped {dFmt(s.ship_date)}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>ETA <input type="date" value={eta} onChange={(e) => setEta(e.target.value)} style={inp} />
          <span style={{ color: etaTone, fontWeight: 600 }}>{s.status === "delivered" ? `landed ${dFmt(s.delivered_on)}` : d == null ? "" : d < 0 ? `${-d} d late` : d === 0 ? "today" : `in ${d} d`}</span></span>
        <span style={{ fontSize: 12.5 }}>{s.eta_source === "carrier" ? `${s.carrier || "carrier"}'s date` : s.eta_source === "vendor" ? "vendor said" : s.eta_source === "manual" ? "entered" : s.eta ? "estimate" : ""}</span>
        <span>Value {new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(val)}{Number(s.freight_cost) ? ` (incl. ${money(s.freight_cost)} freight)` : ""}</span>
      </div>

      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 6 }}>
        {items.map((i) => (
          <div key={i.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, padding: "3px 0", gap: 10 }}>
            <span style={{ color: C.text }}>{i.description || i.code} <span style={{ color: C.muted, fontSize: 12 }}>{i.code}</span></span>
            <span style={{ fontFamily: "JetBrains Mono, monospace", color: C.muted }}>{qtyFmt(i.qty)} {i.unit} × {money(i.unit_cost)} = <span style={{ color: C.text }}>{money(i.qty * i.unit_cost)}</span></span>
          </div>
        ))}
        {items.length === 0 && <div style={{ fontSize: 13.5, color: "#E2F74B" }}>{s.po_id ? "No items yet — Receive takes them from its PO." : "No items — add them before receiving."}</div>}
      </div>
      <TrackingLine s={s} carrier={carrier} C={C} details={details} onDetails={s.tracking_detail ? () => setDetails((v) => !v) : null} />
      {details && s.tracking_detail && <TrackingDetails d={s.tracking_detail} C={C} />}
      {find?.sender && <div style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>Tracking number from email: {find.sender.replace(/\s*<.*>$/, "")}{find.subject ? ` — "${find.subject}"` : ""}{find.sent_at ? `, ${dFmt(find.sent_at)}` : ""}</div>}
      {s.receive_note && s.status === "delivered" && (
        <div style={{ fontSize: 13.5, color: "#E2F74B", marginTop: 6, display: "flex", gap: 8, alignItems: "baseline" }}>
          <span>⚑ {s.receive_note}</span>
          <button onClick={() => onPatch({ receive_note: null, auto_receive: false })} title="Clear this note — the shipment then waits for Receive into inventory" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button>
        </div>
      )}
      {editing && <EditShipment s={s} items={items} stock={stock} C={C} inp={inp} label={label} onPatch={onPatch} onItemPatch={onItemPatch} onItemAdd={onItemAdd} onItemRemove={onItemRemove} />}
      {s.notes && <div style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>{s.notes}</div>}
    </div>
  );
}

const STEP_KEYS = ["Ordered", "Shipped", "Delivered", "In stock"];
function Run1Table({ C, run1, open, openRow, setOpenRow, renderCards }) {
  const L = useMemo(() => (run1?.tl ? inboundLanes(run1.tl) : null), [run1]);
  const run1Ids = new Set((run1?.tl?.rows || []).map((r) => r.id));
  const shipsOf = (id) => open.filter((s) => cardIdOf(s.vendor_id) === id);
  const others = [...new Set(open.map((s) => cardIdOf(s.vendor_id)).filter((id) => !run1Ids.has(id)))];
  const toneOf = (r) => (r.badge.st === "late" ? "rose" : r.stage === "waiting" || r.stage === "elsewhere" ? "amber" : r.stage === "not_ordered" ? "rose" : "teal");
  const steps = (r, list) => {
    const recv = r.stage === "landed" && (r.po?.status === "received" || !list.length);
    const away = r.stage === "elsewhere";
    return [r.stage !== "not_ordered", away || r.stage === "moving" || r.stage === "landed", away || r.stage === "landed", recv];
  };
  const cols = "minmax(170px,1.3fr) 140px 230px minmax(160px,1fr) minmax(170px,1.1fr) 22px";
  const head = { fontSize: 12.5, fontWeight: 700, color: C.text2 };
  const VendorRow = ({ id, name, sub, tone, stageLabel, done, carrier, tracking, url, badge, list }) => {
    const isOpen = openRow === id;
    return (
      <div style={{ borderTop: `1px solid ${C.border}` }}>
        <div role="button" tabIndex={0} onClick={() => setOpenRow(isOpen ? null : id)} onKeyDown={(e) => { if (e.key === "Enter") setOpenRow(isOpen ? null : id); }}
          style={{ display: "grid", gridTemplateColumns: cols, gap: 12, alignItems: "center", padding: "9px 20px", cursor: "pointer", background: isOpen ? C.inset : "transparent" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
            {sub && <div style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</div>}
          </div>
          <div><Pill C={C} tone={tone}>{stageLabel}</Pill></div>
          <div style={{ display: "flex", gap: 3 }} title={STEP_KEYS.map((k, i) => `${done[i] ? "✓" : "·"} ${k}`).join("\n")}>
            {STEP_KEYS.map((k, i) => <div key={k} style={{ flex: 1, height: 6, borderRadius: 3, background: done[i] ? C.tealDot : C.border }} />)}
          </div>
          <div style={{ fontSize: 13.5, color: C.text2, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {carrier || tracking ? <>{carrier || "carrier ?"} {url ? <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: C.accent, textDecoration: "none" }}>{tracking} ↗</a> : tracking}</> : <span style={{ color: C.faint }}>{list.length ? "No tracking yet" : "No shipment yet"}</span>}
          </div>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: tone === "rose" ? C.rose : tone === "amber" ? C.amber : C.text2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{badge}</div>
          <div style={{ color: C.muted, fontSize: 13 }}>{list.length ? (isOpen ? "▾" : "▸") : ""}</div>
        </div>
        {isOpen && (
          <div style={{ display: "grid", gap: 8, padding: "4px 20px 14px" }}>
            {list.length ? renderCards(list) : <div style={{ fontSize: 13.5, color: C.muted }}>No shipment for them yet — + Shipment adds one when they give a date.</div>}
          </div>
        )}
      </div>
    );
  };
  if (!run1) return <Card C={C} title="Run 1 inbound" style={{ marginBottom: 14 }}><div style={{ color: C.muted, fontSize: 13.5 }}>Loading…</div></Card>;
  const lanes = L ? L.lanes : [];
  return (
    <Card C={C} flush style={{ marginBottom: 14 }}
      title={<div><h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.text }}>Run 1 inbound</h2><div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>{L ? `${countsLine(L.counts)} · materials due at ${run1.site?.short || "the co-packer"} ${new Date(Date.UTC(1970, 0, 1 + L.deliverBy)).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}` : run1.error ? `Couldn't load the Run 1 view — ${run1.error}` : ""}</div></div>}
      right={<MoreInfo style={{ fontSize: 12.5, color: C.muted }}>The same state Purchasing's Run 1 inbound chart draws: a shipment's ETA when there is one ("est." = a guess; the carrier's, the vendor's word or yours = firm), else the PO date + lead time. Click a row for its shipment cards.</MoreInfo>}>
      <div style={{ overflowX: "auto" }}><div style={{ minWidth: 920 }}>
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: 12, padding: "0 20px 8px" }}>
        {["Vendor", "Stage", "Ordered · Shipped · Delivered · In stock", "Carrier · tracking", "ETA", ""].map((h, i) => <div key={i} style={{ ...head, whiteSpace: "nowrap" }}>{h}</div>)}
      </div>
      {lanes.flatMap((ln) => ln.rows.map((r) => {
        const list = shipsOf(r.id);
        return <VendorRow key={r.id} id={r.id} name={r.name} sub={run1.what?.[r.id]} tone={toneOf(r)} stageLabel={LANES.find((x) => x.key === r.stage)?.label}
          done={steps(r, list)} carrier={r.carrier} tracking={r.tracking} url={r.url} badge={r.badge.text} list={list} />;
      }))}
      {others.length > 0 && <div style={{ ...head, padding: "12px 20px 6px", borderTop: `1px solid ${C.border}` }}>Other open shipments</div>}
      {others.map((id) => {
        const list = shipsOf(id), s = list[0];
        const moving = isMoving(s);
        const d = daysToEta(s);
        return <VendorRow key={id} id={id} name={vname(id)} tone={moving ? "teal" : "amber"} stageLabel={STATUS_LABEL[s.status] || s.status}
          done={[true, moving || s.status === "delivered", s.status === "delivered", false]} carrier={carrierOf(s)} tracking={s.tracking_number} url={trackingUrl(s)}
          badge={s.eta ? `ETA ${dFmt(s.eta)}${s.eta_source === "estimate" || !s.eta_source ? " est." : ""}${d != null && d < 0 ? ` · ${-d} d late` : ""}` : "No ETA"} list={list} />;
      })}
      </div></div>
    </Card>
  );
}

function TrackingLine({ s, carrier, C, details = false, onDetails = null }) {
  const when = (t) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let tone = C.muted, text;
  if (!s.tracking_number) { tone = "#E2F74B"; text = "No tracking number yet — add it with ✎ Edit."; }
  else if (!carrier) { tone = "#E2F74B"; text = "Carrier unknown — set it with ✎ Edit to track this."; }
  else if (!liveCarrierOf(s)) text = `${carrier}: no live tracking — updated from their emails${/echo/i.test(carrier) ? `; Track ↗ and enter ${s.tracking_number}` : "; Track ↗ for the latest"}.`;
  else if (s.tracking_error) { tone = "#E5484D"; text = `${liveCarrierOf(s)} tracking isn't working: ${s.tracking_error}${s.tracked_at ? ` · tried ${when(s.tracked_at)}` : ""}`; }
  else if (s.carrier_status) text = `${liveCarrierOf(s)}: ${s.carrier_status}${s.last_scan ? ` — ${s.last_scan}` : ""}${s.tracked_at ? ` · checked ${when(s.tracked_at)}` : ""}`;
  else text = `${liveCarrierOf(s)} tracking: not checked yet — ↻ Check shipments, or it runs at 6am, 12pm and 6pm PT.`;
  const eta = s.tracking_detail?.window && s.status !== "delivered" && s.status !== "received" ? windowText(s.tracking_detail.window) : null;
  return (
    <div style={{ fontSize: 13.5, marginTop: 8, color: tone, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
      <span>{text}{eta ? ` · arriving ${eta}` : ""}</span>
      {onDetails && <button onClick={onDetails} style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 13.5, padding: 0 }}>{details ? "Details ▾" : "Details ▸"}</button>}
    </div>
  );
}

const at = (t) => (t ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null);
const dayAt = (t) => (t ? new Date(String(t).slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : null);
function windowText(w) {
  const a = dayAt(w.begins), b = dayAt(w.ends);
  return a && b && a !== b ? `${a} – ${b}` : a || b;
}

function TrackingDetails({ d, C }) {
  const [all, setAll] = useState(false);
  const facts = [
    ["Service", [d.service, d.packaging].filter(Boolean).join(" · ")],
    ["Pieces · weight", [d.pieces ? `${d.pieces} piece${d.pieces === 1 ? "" : "s"}` : null, d.weight].filter(Boolean).join(" · ")],
    ["From", [d.shipper?.company || d.shipper?.name, d.shipper?.place].filter(Boolean).join(", ")],
    ["To", d.destination],
    ["Shipped", dayAt(d.shipped)],
    ["Delivery", d.delivered ? `Delivered ${at(d.delivered)}` : d.window ? `Expected ${windowText(d.window)}` : null],
    ["Signed by", [d.receivedBy, d.deliveredTo].filter(Boolean).join(" · ")],
    ["Attempts", d.attempts > 1 ? String(d.attempts) : null],
    ["References", (d.references || []).map((r) => `${r.value} (${r.type})`).join(", ")],
  ].filter(([, v]) => v);
  const events = d.events || [];
  const shown = all ? events : events.slice(0, 6);
  return (
    <div style={{ marginTop: 8, padding: "10px 12px", background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 12px", fontSize: 13.5, alignContent: "start" }}>
        {facts.map(([k, v]) => [<span key={k} style={{ color: C.muted }}>{k}</span>, <span key={k + "v"} style={{ color: C.text }}>{v}</span>])}
      </div>
      <div style={{ fontSize: 13.5, minWidth: 0 }}>
        <div style={{ color: C.muted, marginBottom: 4 }}>Scan history</div>
        {events.length === 0 && <div style={{ color: C.muted }}>No scans yet.</div>}
        {shown.map((e, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "118px 1fr", gap: 10, padding: "2px 0", color: i === 0 ? C.text : C.text2 }}>
            <span style={{ color: C.muted, whiteSpace: "nowrap" }}>{at(e.at)}</span>
            <span>{e.text}{e.place ? ` — ${e.place}` : ""}{e.exception ? <span style={{ color: "#E5484D" }}> · {e.exception}</span> : null}</span>
          </div>
        ))}
        {events.length > 6 && <button onClick={() => setAll((v) => !v)} style={{ background: "none", border: "none", color: C.accent, cursor: "pointer", fontSize: 13, padding: "4px 0 0" }}>{all ? "Fewer" : `All ${events.length} scans`}</button>}
      </div>
    </div>
  );
}

function EmailFinds({ C, finds, vendors, onAssign, onDismiss }) {
  const [quietOpen, setQuietOpen] = useState(false);
  const loud = finds.filter((f) => f.state === "unmatched");
  const quiet = finds.filter((f) => f.state === "ignored" || f.state === "not_found");
  if (!loud.length && !quiet.length) return null;
  const row = (f) => <FindRow key={f.number} f={f} C={C} vendors={vendors} onAssign={onAssign} onDismiss={onDismiss} />;
  return (
    <Card C={C} flush style={{ marginBottom: 14 }}
      title={<div><h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.text }}>Tracking numbers found in email</h2><div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>{loud.length ? `${loud.length} to place` : "Nothing to place"}{quiet.length ? ` · ${quiet.length} other` : ""}</div></div>}
      right={<MoreInfo style={{ fontSize: 12.5, color: C.muted }}>Read from Hendra's and Dylan's mail 3× a day and on ↻ Check shipments. A FedEx or UPS number its carrier knows goes onto its supplier's open shipment, or a new one on the supplier's open PO with the PO's items. These are the ones it couldn't place on its own: pick the supplier and Add as shipment, or ✕.</MoreInfo>}>
      {loud.map(row)}
      {quiet.length > 0 && (
        <div style={{ borderTop: `1px solid ${C.border}`, padding: "8px 20px" }}>
          <button onClick={() => setQuietOpen((v) => !v)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: 0 }}>{quietOpen ? "▾" : "▸"} Other numbers — not from a supplier we know, or not in the carrier's system yet ({quiet.length})</button>
        </div>
      )}
      {quietOpen && quiet.map(row)}
    </Card>
  );
}

function FindRow({ f, C, vendors, onAssign, onDismiss }) {
  const [vendor, setVendor] = useState(f.vendor_id || "");
  const [busy, setBusy] = useState(false);
  const d = f.detail || {};
  const carrier = f.carrier || "FedEx";
  const fedexSays = [d.status, d.shipper ? `from ${d.shipper}` : null, d.destination ? `to ${d.destination}` : null, d.eta && !d.delivered ? `ETA ${dFmt(d.eta)}` : null, d.delivered ? `delivered ${dFmt(d.delivered)}` : null].filter(Boolean).join(" · ");
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, padding: "10px 20px", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
      <div style={{ minWidth: 0, flex: "1 1 220px" }}>
        <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text }}>{carrier} <a href={trackingUrl({ carrier, tracking_number: f.number })} target="_blank" rel="noreferrer" style={{ color: C.accent, textDecoration: "none" }}>{f.number} ↗</a></div>
        <div style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={`${f.sender || ""} — ${f.subject || ""}`}>{(f.sender || "").replace(/\s*<.*>$/, "") || "—"}{f.subject ? ` — "${f.subject}"` : ""}{f.sent_at ? `, ${dFmt(f.sent_at)}` : ""}</div>
      </div>
      <div style={{ fontSize: 13.5, minWidth: 0, flex: "2 1 240px" }}>
        <div style={{ color: C.text2 }}>{fedexSays || (f.state === "not_found" ? `${carrier} doesn't know this number yet` : "—")}</div>
        {f.note && <div style={{ color: f.state === "unmatched" ? "#E2F74B" : C.muted, fontSize: 12.5 }}>{f.note}</div>}
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", marginLeft: "auto" }}>
        <select data-find value={vendor} onChange={(e) => setVendor(e.target.value)} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, color: C.text, padding: "5px 6px", fontSize: 13.5 }}>
          <option value="">Supplier…</option>
          {vendors.map((v) => <option key={v} value={v}>{vname(v)}</option>)}
        </select>
        <Button C={C} kind="primary" disabled={!vendor || busy} onClick={async () => { setBusy(true); await onAssign(f, vendor); setBusy(false); }}>{busy ? "Adding…" : "Add as shipment"}</Button>
        <button onClick={() => onDismiss(f)} title="Not ours — dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5 }}>✕</button>
      </div>
    </div>
  );
}

function EditShipment({ s, items, stock, C, inp, label, onPatch, onItemPatch, onItemAdd, onItemRemove }) {
  const pick = (x) => ({ carrier: x.carrier || "", tracking_number: x.tracking_number || "", ship_date: x.ship_date || "", freight_cost: x.freight_cost ?? "", ship_to: x.ship_to || "", notes: x.notes || "" });
  const [f, setF] = useState(() => pick(s));
  useAutoSave(f, (v) => {
    const cur = pick(s), p = {};
    for (const k of Object.keys(v)) if (String(v[k] ?? "") !== String(cur[k] ?? "")) p[k] = k === "freight_cost" ? (Number(v[k]) || 0) : (v[k] === "" ? null : v[k]);
    if (!Object.keys(p).length) return;
    if ("tracking_number" in p || "carrier" in p) Object.assign(p, { tracking_url: null, tracking_error: null, carrier_status: null, carrier_status_code: null, last_scan: null, tracked_at: null });
    onPatch(p);
  }, { delay: 600 });
  const [nu, setNu] = useState({ code: "", qty: "", unit_cost: "" });
  const codes = stock.filter((r) => !s.vendor_id || r.vendor_id === s.vendor_id);
  const addNew = () => { const r = stock.find((x) => x.code === nu.code); if (!nu.code || !(Number(nu.qty) > 0)) return; onItemAdd({ ...nu, description: r?.ingredient || nu.code, unit: r?.unit || "" }); setNu({ code: "", qty: "", unit_cost: "" }); };
  const field = (k, lbl, props = {}) => <label style={label}>{lbl}<input value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} style={{ ...inp, width: "100%", marginTop: 3 }} {...props} /></label>;
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 10, paddingTop: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginBottom: 10 }}>
        {field("carrier", "Carrier", { list: "carriers", placeholder: carrierOf(s) || "FedEx" })}
        {field("tracking_number", "Tracking #")}
        {field("ship_date", "Shipped", { type: "date" })}
        {field("freight_cost", "Freight $", { inputMode: "decimal" })}
      </div>
      <datalist id="carriers"><option value="FedEx" /><option value="UPS" /><option value="USPS" /><option value="DHL" /></datalist>
      <div style={{ marginBottom: 10 }}>{field("ship_to", "Ship to", { placeholder: "Blank = the production site (Company profile)" })}</div>
      <div style={{ ...label, marginBottom: 4 }}>Items</div>
      {items.map((it) => (
        <div key={it.id} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: 6, marginBottom: 6, alignItems: "center" }}>
          <span style={{ fontSize: 13.5, color: C.text }}>{it.description || it.code} <span style={{ color: C.muted, fontSize: 12 }}>{it.code}</span></span>
          <ItemNum C={C} inp={inp} value={it.qty} suffix={it.unit} onCommit={(n) => n > 0 && onItemPatch(it.id, { qty: n })} />
          <ItemNum C={C} inp={inp} value={it.unit_cost} prefix="$" onCommit={(n) => n >= 0 && onItemPatch(it.id, { unit_cost: n })} />
          <button onClick={() => onItemRemove(it)} title="Remove this item" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button>
        </div>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: 6, marginBottom: 8 }}>
        <select value={nu.code} onChange={(e) => setNu((x) => ({ ...x, code: e.target.value }))} style={inp}><option value="">+ item…</option>{codes.map((r) => <option key={r.code} value={r.code}>{r.ingredient} ({r.code})</option>)}</select>
        <input inputMode="decimal" value={nu.qty} onChange={(e) => setNu((x) => ({ ...x, qty: e.target.value }))} placeholder="Qty" style={inp} />
        <input inputMode="decimal" value={nu.unit_cost} onChange={(e) => setNu((x) => ({ ...x, unit_cost: e.target.value }))} onBlur={addNew} onKeyDown={(e) => { if (e.key === "Enter") addNew(); }} placeholder="Unit cost $" style={inp} />
        <span />
      </div>
      <textarea value={f.notes} onChange={(e) => setF((x) => ({ ...x, notes: e.target.value }))} placeholder="Notes" rows={2} style={{ ...inp, width: "100%", boxSizing: "border-box" }} />
      <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 4 }}>Changes save as you type. A new item is added when you leave its unit cost (or press Enter). Run 1 counts a delivery as landed only at the production site (the Company profile's ship-to, matched on its street number and ZIP); anywhere else reads "Landed elsewhere" until a shipment from that place to the site names the supplier in its notes or lists its codes.</MoreInfo>
    </div>
  );
}

function ItemNum({ C, inp, value, onCommit, prefix = "", suffix = "" }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => { setV(value ?? ""); }, [value]);
  const commit = () => { const n = Number(String(v).replace(/[^0-9.-]/g, "")); if (Number.isFinite(n) && n !== Number(value)) onCommit(n); };
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, color: C.muted }}>{prefix}<input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} style={{ ...inp, width: "100%", textAlign: "right", fontFamily: "JetBrains Mono, monospace" }} />{suffix}</span>;
}

function AddShipment({ C, inp, label, stock, onClose, onCommit }) {
  const [d, setD] = useState({ vendor_id: "", carrier: "", tracking_number: "", status: "shipped", ship_date: new Date().toISOString().slice(0, 10), eta: "", freight_cost: "", notes: "", items: [{ code: "", description: "", unit: "", qty: "", unit_cost: "" }] });
  const discard = useCommitOnClose(d, (v) => v.vendor_id && v.items.some((i) => i.code && Number(i.qty) > 0), onCommit);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const set = (p) => setD((x) => ({ ...x, ...p }));
  const setItem = (k, p) => setD((x) => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, ...p } : it)) }));
  const vendors = [...new Set(stock.map((r) => r.vendor_id).filter(Boolean))].sort();
  const codes = stock.filter((r) => !d.vendor_id || r.vendor_id === d.vendor_id);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, width: "min(640px, 100%)", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
          <div style={{ fontWeight: 700, color: C.text }}>New shipment</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => { discard(); onClose(); }} style={{ fontSize: 13, background: "none", border: `1px solid ${C.border}`, color: C.muted, borderRadius: 4, padding: "3px 8px", cursor: "pointer" }}>Discard</button>
            <button onClick={onClose} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8, marginBottom: 10 }}>
          <label style={label}>Vendor<select value={d.vendor_id} onChange={(e) => set({ vendor_id: e.target.value })} style={{ ...inp, width: "100%", marginTop: 3 }}><option value="">—</option>{vendors.map((v) => <option key={v} value={v}>{vname(v)}</option>)}</select></label>
          <label style={label}>Carrier<input value={d.carrier} onChange={(e) => set({ carrier: e.target.value })} placeholder="FedEx" style={{ ...inp, width: "100%", marginTop: 3 }} /></label>
          <label style={label}>Tracking #<input value={d.tracking_number} onChange={(e) => set({ tracking_number: e.target.value })} style={{ ...inp, width: "100%", marginTop: 3 }} /></label>
          <label style={label}>Shipped<input type="date" value={d.ship_date} onChange={(e) => set({ ship_date: e.target.value })} style={{ ...inp, width: "100%", marginTop: 3 }} /></label>
          <label style={label}>ETA<input type="date" value={d.eta} onChange={(e) => set({ eta: e.target.value })} style={{ ...inp, width: "100%", marginTop: 3 }} /></label>
          <label style={label}>Freight $<input inputMode="decimal" value={d.freight_cost} onChange={(e) => set({ freight_cost: e.target.value })} style={{ ...inp, width: "100%", marginTop: 3 }} /></label>
        </div>
        <div style={{ ...label, marginBottom: 4 }}>Items</div>
        {d.items.map((it, k) => (
          <div key={k} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 6, marginBottom: 6 }}>
            <select value={it.code} onChange={(e) => { const r = stock.find((x) => x.code === e.target.value); setItem(k, { code: e.target.value, description: r?.ingredient || "", unit: r?.unit || "" }); }} style={inp}>
              <option value="">Item…</option>{codes.map((r) => <option key={r.code} value={r.code}>{r.ingredient} ({r.code})</option>)}
            </select>
            <input inputMode="decimal" value={it.qty} onChange={(e) => setItem(k, { qty: e.target.value })} placeholder={`Qty ${it.unit || ""}`} style={inp} />
            <input inputMode="decimal" value={it.unit_cost} onChange={(e) => setItem(k, { unit_cost: e.target.value })} placeholder="Unit cost $" style={inp} />
          </div>
        ))}
        <button onClick={() => set({ items: [...d.items, { code: "", description: "", unit: "", qty: "", unit_cost: "" }] })} style={{ fontSize: 13, background: "none", border: "none", color: C.accent, cursor: "pointer", padding: 0 }}>+ item</button>
        <textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Notes" rows={2} style={{ ...inp, width: "100%", marginTop: 10, boxSizing: "border-box" }} />
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>Saved when you close this window, once it has a vendor and an item.</MoreInfo>
      </div>
    </div>
  );
}

function OnHandInput({ C, inp, value, onCommit }) {
  const [v, setV] = useState(value ?? 0);
  useEffect(() => { setV(value ?? 0); }, [value]);
  const commit = () => { const n = Number(String(v).replace(/[^0-9.-]/g, "")); if (Number.isFinite(n) && n !== Number(value ?? 0)) onCommit(n); };
  return <input type="text" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
    aria-label="On hand" style={{ ...inp, width: 96, textAlign: "right", fontFamily: "JetBrains Mono, monospace", color: C.text }} />;
}
