import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, CATEGORY_LABEL, ORDER_STATUSES, OPEN_STATUSES, orderCost, rollup, onHandValue } from "../../lib/promo";
import { useAutoSave, useCommitOnClose } from "../../lib/useAutoSave";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow } from "../ui";

const MONO = "JetBrains Mono, monospace";
const today = () => new Date().toISOString().slice(0, 10);
const nextMonthFirst = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };
const money = (n) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString();
const money2 = (n) => "$" + (Number(n) || 0).toFixed(2);
const STATUS_TONE = { planned: "#E2F74B", ordered: "#7B8CDE", received: "#2ECC71", cancelled: "#8A8A8A" };
const CAT_TONE = { swag: "#D7262B", print: "#7B8CDE", pos: "#4ECDC4", sampling: "#E2F74B", packaging: "#B57BDE", other: "#8A8A8A" };

const blankItem = () => ({ id: null, name: "", category: "swag", variant: "", vendor: "", vendor_url: "", unit_cost: 0, reorder_point: 0, notes: "" });

export default function PromoInventory({ C, supabase }) {
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [usage, setUsage] = useState([]);
  const [events, setEvents] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState("items");
  const [drawer, setDrawer] = useState(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      const [i, o, u, e] = await Promise.all([
        supabase.from("promo_items").select("*").order("sort").order("name"),
        supabase.from("promo_orders").select("*").order("expected_at"),
        supabase.from("promo_usage").select("*").order("used_at", { ascending: false }),
        supabase.from("events").select("id, name, event_date").order("event_date", { ascending: false }),
      ]);
      setItems(i.data || []); setOrders(o.data || []); setUsage(u.data || []); setEvents(e.data || []);
      setLoaded(true);
    })();
  }, [supabase]);

  const t = today();
  const rows = useMemo(() => items.map((it) => ({ it, ...rollup(it, orders, usage, t) })), [items, orders, usage, t]);
  const openOrders = orders.filter((o) => OPEN_STATUSES.has(o.status));
  const openCash = openOrders.reduce((a, o) => a + orderCost(o), 0);
  const used30 = rows.reduce((a, r) => a + r.used30, 0);
  const lowRows = rows.filter((r) => r.low);
  const stockValue = onHandValue(items, orders, usage);
  const eventName = (id) => events.find((e) => e.id === id)?.name || "";
  const itemName = (id) => items.find((i) => i.id === id)?.name || "—";

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 16 };
  const inp = { background: C.bg, border: `1px solid ${C.border}`, borderRadius: 5, color: C.text, padding: "6px 8px", outline: "none", fontSize: 13.5, fontFamily: "inherit", boxSizing: "border-box" };
  const th = { textAlign: "left", padding: "8px 10px", fontSize: 12, color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" };
  const td = { padding: "8px 10px", fontSize: 13.5, color: C.text, borderBottom: `1px solid ${C.border}44`, verticalAlign: "middle" };
  const num = { fontFamily: MONO, textAlign: "right" };
  const pill = (tone, label) => <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 3, background: tone + "20", color: tone, border: `1px solid ${tone}40`, whiteSpace: "nowrap" }}>{label}</span>;

  const upsertItem = (it) => setItems((p) => (p.some((x) => x.id === it.id) ? p.map((x) => (x.id === it.id ? it : x)) : [...p, it]));
  const saveItem = async (it) => {
    const { id, ...fields } = it;
    const payload = { ...fields, unit_cost: Number(fields.unit_cost) || 0, reorder_point: Number(fields.reorder_point) || 0, updated_at: new Date().toISOString() };
    if (id) { upsertItem(it); await supabase.from("promo_items").update(payload).eq("id", id); return it; }
    const { data } = await supabase.from("promo_items").insert(payload).select().single();
    if (data) { upsertItem(data); return data; }
    return it;
  };
  const deleteItem = async (id) => {
    setItems((p) => p.filter((x) => x.id !== id)); setOrders((p) => p.filter((x) => x.item_id !== id)); setUsage((p) => p.filter((x) => x.item_id !== id));
    await supabase.from("promo_items").delete().eq("id", id);
  };
  const dismissLow = async (r) => {
    const it = { ...r.it, low_ack_qty: r.onHand };
    upsertItem(it);
    await supabase.from("promo_items").update({ low_ack_qty: r.onHand }).eq("id", it.id);
  };
  const addOrder = async (item) => {
    const row = { item_id: item.id, qty: 100, unit_cost: Number(item.unit_cost) || 0, status: "planned", expected_at: nextMonthFirst(), vendor: item.vendor || null };
    const { data } = await supabase.from("promo_orders").insert(row).select().single();
    if (data) setOrders((p) => [...p, data]);
  };
  const saveOrder = async (o) => {
    setOrders((p) => p.map((x) => (x.id === o.id ? o : x)));
    const { id, ...fields } = o;
    await supabase.from("promo_orders").update({ ...fields, qty: Number(fields.qty) || 0, unit_cost: Number(fields.unit_cost) || 0 }).eq("id", id);
  };
  const deleteOrder = async (id) => { setOrders((p) => p.filter((x) => x.id !== id)); await supabase.from("promo_orders").delete().eq("id", id); };
  const addUsage = async (item) => {
    const row = { item_id: item.id, qty: 0, used_at: t, purpose: "" };
    const { data } = await supabase.from("promo_usage").insert(row).select().single();
    if (data) setUsage((p) => [data, ...p]);
  };
  const saveUsage = async (u) => {
    setUsage((p) => p.map((x) => (x.id === u.id ? u : x)));
    const { id, ...fields } = u;
    await supabase.from("promo_usage").update({ ...fields, qty: Number(fields.qty) || 0, event_id: fields.event_id || null }).eq("id", id);
  };
  const deleteUsage = async (id) => { setUsage((p) => p.filter((x) => x.id !== id)); await supabase.from("promo_usage").delete().eq("id", id); };

  if (!loaded) return <div style={{ padding: 40, color: C.muted }}>Loading promo inventory…</div>;

  const filtered = rows.filter((r) => !q || (r.it.name + " " + (r.it.vendor || "") + " " + (r.it.variant || "")).toLowerCase().includes(q.toLowerCase()));

  return (
    <div style={{ padding: "18px 20px 60px", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 6 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: C.text, margin: 0 }}>Promo &amp; Swag</h1>
          <MoreInfo style={{ fontSize: 13, color: C.muted, marginTop: 3 }}>Plan it, order it, count it out at events. Open orders forecast into the Budget (Events &amp; Activations); the receipt that pays an order is the expense.</MoreInfo>
        </div>
        <button onClick={() => setDrawer(blankItem())} style={{ fontSize: 13, fontWeight: 700, padding: "7px 14px", borderRadius: 6, cursor: "pointer", border: `1px solid #D7262B`, background: "#E8175D18", color: C.text, fontFamily: "inherit" }}>+ Item</button>
      </div>

      {}
      <TileRow min={180} style={{ margin: "14px 0 16px" }}>
        <Tile C={C} loud={lowRows.length > 0} tone={lowRows.length ? "rose" : "teal"} value={lowRows.length} label="Low stock" />
        <Tile C={C} tone="gold" value={money(openCash)} label={`Open order${openOrders.length === 1 ? "" : "s"} · ${openOrders.length}`}>
          <MoreInfo style={{ fontSize: 12.5, color: C.text2, lineHeight: 1.4 }}>Forecast into the Budget by expected month</MoreInfo>
        </Tile>
        <Tile C={C} value={money(stockValue)} label="On hand · at cost">
          <MoreInfo style={{ fontSize: 12.5, color: C.text2, lineHeight: 1.4 }}>Informational — expensed when bought</MoreInfo>
        </Tile>
        <Tile C={C} value={used30.toLocaleString()} unit="units" label="Used · 30 days" sub={`${items.length} item${items.length === 1 ? "" : "s"} tracked`} />
      </TileRow>

      {}
      {lowRows.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
          {lowRows.map((r) => (
            <div key={r.it.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, border: "1px solid #E8175D55", background: "#E8175D10", fontSize: 13.5, color: C.text }}>
              <span style={{ color: "#D7262B", fontWeight: 700 }}>⚠</span>
              <span style={{ flex: 1 }}><b>{r.it.name}</b> is at <span style={{ fontFamily: MONO }}>{r.onHand}</span> (reorder at {r.it.reorder_point}){r.onOrder > 0 ? <span style={{ color: C.muted }}> · {r.onOrder} on order</span> : ""}</span>
              <button onClick={() => { setDrawer(r.it); }} style={{ fontSize: 12.5, fontWeight: 700, padding: "4px 10px", borderRadius: 5, cursor: "pointer", border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontFamily: "inherit" }}>Order</button>
              <button onClick={() => dismissLow(r)} title="Dismiss — comes back if it drops further" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 15, lineHeight: 1 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
        {[["items", "Items"], ["orders", `Orders${openOrders.length ? ` · ${openOrders.length} open` : ""}`], ["usage", "Usage log"]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ fontSize: 12.5, fontWeight: tab === k ? 700 : 500, padding: "5px 10px", borderRadius: 6, cursor: "pointer", border: `1px solid ${tab === k ? "#D7262B" : C.border}`, background: tab === k ? "#E8175D1E" : "transparent", color: tab === k ? C.text : C.muted, fontFamily: "inherit" }}>{l}</button>
        ))}
        {tab === "items" && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items / vendors" style={{ ...inp, marginLeft: "auto", width: 200 }} />}
      </div>

      {tab === "items" && (
        <div style={{ ...card, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>Item</th><th style={th}>Category</th><th style={th}>Vendor</th>
              <th style={{ ...th, textAlign: "right" }}>Unit cost</th><th style={{ ...th, textAlign: "right" }}>On hand</th><th style={{ ...th, textAlign: "right" }}>On order</th>
              <th style={{ ...th, textAlign: "right" }}>Reorder at</th><th style={{ ...th, textAlign: "right" }}>Used · 30d</th><th style={{ ...th, textAlign: "right" }}>Value</th>
            </tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.it.id} onClick={() => setDrawer(r.it)} style={{ cursor: "pointer" }} onMouseEnter={(e) => (e.currentTarget.style.background = C.cardHover)} onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
                  <td style={td}><div style={{ fontWeight: 600 }}>{r.it.name}</div>{r.it.variant && <div style={{ fontSize: 12.5, color: C.muted }}>{r.it.variant}</div>}</td>
                  <td style={td}>{pill(CAT_TONE[r.it.category] || "#8A8A8A", CATEGORY_LABEL[r.it.category] || r.it.category)}</td>
                  <td style={{ ...td, color: C.muted }}>{r.it.vendor || "—"}</td>
                  <td style={{ ...td, ...num }}>{money2(r.it.unit_cost)}</td>
                  <td style={{ ...td, ...num, fontWeight: 700, color: r.low ? "#D7262B" : C.text }}>{r.onHand.toLocaleString()}{r.low && <span title="Low stock" style={{ marginLeft: 4 }}>⚠</span>}</td>
                  <td style={{ ...td, ...num, color: r.onOrder ? "#E2F74B" : C.muted }}>{r.onOrder ? r.onOrder.toLocaleString() : "—"}</td>
                  <td style={{ ...td, ...num, color: C.muted }}>{Number(r.it.reorder_point) || "—"}</td>
                  <td style={{ ...td, ...num, color: C.muted }}>{r.used30 || "—"}</td>
                  <td style={{ ...td, ...num, color: C.muted }}>{money(r.value)}</td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={9} style={{ ...td, textAlign: "center", color: C.muted, padding: 30 }}>{items.length ? "No items match." : "No promo items yet — add koozies, QR cards, banners, sample cups…"}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === "orders" && (
        <div style={{ ...card, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={th}>Item</th><th style={th}>Status</th><th style={{ ...th, textAlign: "right" }}>Qty</th><th style={{ ...th, textAlign: "right" }}>Unit</th><th style={{ ...th, textAlign: "right" }}>Total</th>
              <th style={th}>Expected</th><th style={th}>Received</th><th style={th}>PO / vendor</th><th style={th}></th>
            </tr></thead>
            <tbody>
              {[...orders].sort((a, b) => String(a.expected_at || a.created_at).localeCompare(String(b.expected_at || b.created_at))).map((o) => (
                <OrderRow key={o.id} o={o} C={C} inp={inp} td={td} save={saveOrder} del={deleteOrder} label={itemName(o.item_id)} onOpen={() => setDrawer(items.find((i) => i.id === o.item_id) || null)} />
              ))}
              {orders.length === 0 && <tr><td colSpan={9} style={{ ...td, textAlign: "center", color: C.muted, padding: 30 }}>No orders yet.<MoreInfo inline style={{ marginLeft: 4 }}>Open an item and click + Order.</MoreInfo></td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === "usage" && (
        <div style={{ ...card, padding: 0, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Date</th><th style={th}>Item</th><th style={{ ...th, textAlign: "right" }}>Qty</th><th style={th}>Event</th><th style={th}>Purpose / note</th><th style={th}></th></tr></thead>
            <tbody>
              {usage.map((u) => <UsageRow key={u.id} u={u} C={C} inp={inp} td={td} events={events} save={saveUsage} del={deleteUsage} label={itemName(u.item_id)} />)}
              {usage.length === 0 && <tr><td colSpan={6} style={{ ...td, textAlign: "center", color: C.muted, padding: 30 }}>Nothing consumed yet.<MoreInfo inline style={{ marginLeft: 4 }}>Open an item and click + Use to count units out to an event.</MoreInfo></td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {drawer && (
        <ItemDrawer key={drawer.id || "new"} C={C} item={drawer} inp={inp} td={td} events={events}
          orders={orders.filter((o) => o.item_id === drawer.id)} usage={usage.filter((u) => u.item_id === drawer.id)}
          save={saveItem} del={deleteItem} addOrder={addOrder} saveOrder={saveOrder} delOrder={deleteOrder} addUsage={addUsage} saveUsage={saveUsage} delUsage={deleteUsage}
          onClose={() => setDrawer(null)} onCreated={(it) => setDrawer(it)} eventName={eventName} />
      )}
    </div>
  );
}

function ItemDrawer({ C, item, inp, td, events, orders, usage, save, del, addOrder, saveOrder, delOrder, addUsage, saveUsage, delUsage, onClose, onCreated, eventName }) {
  const [d, setD] = useState(item);
  const isNew = !d.id;
  const { cancel } = useAutoSave(d, save, { enabled: !isNew });
  const discard = useCommitOnClose(d, (v) => isNew && (v.name || "").trim(), (v) => save(v));
  useEffect(() => { const h = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const lbl = { fontSize: 12, color: C.muted, marginBottom: 4 };
  const F = (label, child) => <div style={{ flex: 1, minWidth: 0 }}><div style={lbl}>{label}</div>{child}</div>;
  const sec = { fontSize: 12.5, fontWeight: 700, color: C.muted, margin: "20px 0 8px", paddingTop: 12, borderTop: `1px solid ${C.border}` };
  const btn = { fontSize: 12.5, fontWeight: 700, padding: "4px 10px", borderRadius: 5, cursor: "pointer", border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontFamily: "inherit" };
  const ensure = async () => { if (d.id) return d; if (!(d.name || "").trim()) return null; discard(); const it = await save(d); onCreated(it); return it; };
  const onHandQty = orders.filter((o) => o.status === "received").reduce((a, o) => a + (Number(o.qty) || 0), 0) - usage.reduce((a, u) => a + (Number(u.qty) || 0), 0);
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 300 }} />
      <div style={{ position: "fixed", right: 0, top: 0, bottom: 0, width: Math.min(560, window.innerWidth - 20), background: C.modalBg, borderLeft: `1px solid ${C.border}`, zIndex: 301, overflowY: "auto", padding: "22px 26px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: C.text }}>{isNew ? "New promo item" : d.name}</div>
            <MoreInfo style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>{isNew ? "Give it a name and it's saved when you close this" : "Saves as you type — click outside, ✕, or Esc to close"}</MoreInfo>
          </div>
          <button onClick={onClose} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 20, lineHeight: 1 }}>×</button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {F("Name", <input value={d.name || ""} onChange={set("name")} placeholder="e.g. Koozies — black, HYDRATION logo" style={{ ...inp, width: "100%" }} autoFocus={isNew} />)}
          <div style={{ display: "flex", gap: 10 }}>
            {F("Category", <select value={d.category || "swag"} onChange={set("category")} style={{ ...inp, width: "100%" }}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>)}
            {F("Variant / spec", <input value={d.variant || ""} onChange={set("variant")} placeholder="size · colour · finish" style={{ ...inp, width: "100%" }} />)}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            {F("Vendor", <input value={d.vendor || ""} onChange={set("vendor")} style={{ ...inp, width: "100%" }} />)}
            {F("Vendor link", <input value={d.vendor_url || ""} onChange={set("vendor_url")} placeholder="https://" style={{ ...inp, width: "100%" }} />)}
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            {F("Unit cost $", <input type="number" step="0.01" value={d.unit_cost ?? ""} onChange={set("unit_cost")} style={{ ...inp, width: "100%", fontFamily: MONO }} />)}
            {F("Reorder at (units)", <input type="number" value={d.reorder_point ?? ""} onChange={set("reorder_point")} style={{ ...inp, width: "100%", fontFamily: MONO }} />)}
            {F("On hand", <div style={{ ...inp, width: "100%", fontFamily: MONO, fontWeight: 700, background: "transparent" }}>{isNew ? "—" : onHandQty.toLocaleString()}</div>)}
          </div>
          {F("Notes", <textarea value={d.notes || ""} onChange={set("notes")} rows={2} style={{ ...inp, width: "100%", resize: "vertical" }} />)}
        </div>

        <div style={{ ...sec, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span>Orders</span>
          <button style={btn} onClick={async () => { const it = await ensure(); if (it) addOrder(it); }} title={isNew && !(d.name || "").trim() ? "Name the item first" : "Add a planned order"}>+ Order</button>
        </div>
        {orders.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>No orders.<MoreInfo inline style={{ marginLeft: 4 }}>A planned order forecasts into the Budget in its expected month.</MoreInfo></div>}
        {orders.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>{orders.map((o) => <OrderRow key={o.id} o={o} C={C} inp={inp} td={td} save={saveOrder} del={delOrder} compact />)}</tbody>
          </table>
        )}

        <div style={{ ...sec, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span>Usage</span>
          <button style={btn} onClick={async () => { const it = await ensure(); if (it) addUsage(it); }} title="Count units out — to an event or a purpose">+ Use</button>
        </div>
        {usage.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>Nothing consumed yet.<MoreInfo inline style={{ marginLeft: 4 }}>A negative qty is a count correction (found more than expected).</MoreInfo></div>}
        {usage.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>{usage.map((u) => <UsageRow key={u.id} u={u} C={C} inp={inp} td={td} events={events} save={saveUsage} del={delUsage} compact />)}</tbody>
          </table>
        )}

        {!isNew && (
          <div style={{ marginTop: 28, paddingTop: 12, borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end" }}>
            <button onClick={() => { if (window.confirm(`Delete "${d.name}" and its orders and usage?`)) { cancel(); del(d.id); onClose(); } }}
              style={{ ...btn, borderColor: "#E8175D55", color: "#D7262B" }}>Delete item</button>
          </div>
        )}
      </div>
    </>
  );
}

function OrderRow({ o, C, inp, td, save, del, label, onOpen, compact }) {
  const [d, setD] = useState(o);
  useEffect(() => { setD(o); }, [o]);
  useAutoSave(d, save);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const setStatus = (e) => { const s = e.target.value; setD((p) => ({ ...p, status: s, received_at: s === "received" ? (p.received_at || today()) : p.received_at, ordered_at: s === "ordered" ? (p.ordered_at || today()) : p.ordered_at })); };
  const tone = STATUS_TONE[d.status] || "#8A8A8A";
  const cell = { ...td, padding: compact ? "5px 4px" : td.padding };
  const small = { ...inp, padding: "4px 6px", fontSize: 13.5 };
  return (
    <tr>
      {!compact && <td style={cell}><button onClick={onOpen} style={{ background: "none", border: "none", color: C.text, cursor: "pointer", fontWeight: 600, fontSize: 13.5, padding: 0, fontFamily: "inherit", textAlign: "left" }}>{label}</button></td>}
      <td style={cell}><select value={d.status} onChange={setStatus} style={{ ...small, color: tone, fontWeight: 700, borderColor: tone + "66" }}>{ORDER_STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
      <td style={{ ...cell, textAlign: "right" }}><input type="number" value={d.qty ?? ""} onChange={set("qty")} style={{ ...small, width: 64, fontFamily: MONO, textAlign: "right" }} /></td>
      <td style={{ ...cell, textAlign: "right" }}><input type="number" step="0.01" value={d.unit_cost ?? ""} onChange={set("unit_cost")} style={{ ...small, width: 70, fontFamily: MONO, textAlign: "right" }} /></td>
      <td style={{ ...cell, textAlign: "right", fontFamily: MONO, fontWeight: 700 }}>{money(orderCost(d))}</td>
      <td style={cell}><input type="date" value={d.expected_at || ""} onChange={set("expected_at")} title="Expected — the Budget month for a planned/ordered order" style={{ ...small, width: 128 }} /></td>
      <td style={cell}><input type="date" value={d.received_at || ""} onChange={set("received_at")} style={{ ...small, width: 128 }} disabled={d.status !== "received"} /></td>
      <td style={cell}><input value={d.po_ref || ""} onChange={set("po_ref")} placeholder="PO / ref" style={{ ...small, width: compact ? 80 : 120 }} /></td>
      <td style={{ ...cell, textAlign: "right" }}><button onClick={() => del(d.id)} title="Delete order" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button></td>
    </tr>
  );
}

function UsageRow({ u, C, inp, td, events, save, del, label, compact }) {
  const [d, setD] = useState(u);
  useEffect(() => { setD(u); }, [u]);
  useAutoSave(d, save);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const cell = { ...td, padding: compact ? "5px 4px" : td.padding };
  const small = { ...inp, padding: "4px 6px", fontSize: 13.5 };
  return (
    <tr>
      <td style={cell}><input type="date" value={d.used_at || ""} onChange={set("used_at")} style={{ ...small, width: 128 }} /></td>
      {!compact && <td style={{ ...cell, fontWeight: 600 }}>{label}</td>}
      <td style={{ ...cell, textAlign: "right" }}><input type="number" value={d.qty ?? ""} onChange={set("qty")} style={{ ...small, width: 64, fontFamily: MONO, textAlign: "right" }} /></td>
      <td style={cell}>
        <select value={d.event_id || ""} onChange={set("event_id")} style={{ ...small, width: compact ? 150 : 220 }}>
          <option value="">— no event —</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.event_date} · {e.name}</option>)}
        </select>
      </td>
      <td style={cell}><input value={d.purpose || ""} onChange={set("purpose")} placeholder="creator packs · retail drop · count" style={{ ...small, width: compact ? 130 : 220 }} /></td>
      <td style={{ ...cell, textAlign: "right" }}><button onClick={() => del(d.id)} title="Delete" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button></td>
    </tr>
  );
}
