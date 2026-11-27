import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, Tile, Pill, PageHeader, Segmented, Button, Skeleton, tone, NUM } from "../ui";
import { authFetch } from "../../lib/authFetch";
import { CHANNEL_LABEL } from "../../lib/shopifyOrders";
import { STAGE_LABEL, STUCK_DAYS, orderLine, ordersHeadline, sortLines } from "../../lib/ordersPipeline";


const STEPS = [
  { key: "new", label: "Ordered" },
  { key: "at3pl", label: "At Metro Logistics" },
  { key: "shipped", label: "Shipped" },
  { key: "delivered", label: "Delivered" },
  { key: "follow", label: "Follow-up" },
];
const STEP_INDEX = { preorder: 0, new: 0, at3pl: 1, shipped: 2, delivered: 3 };
const FILTERS = [
  { value: "active", label: "In progress" },
  { value: "preorder", label: "Pre-orders" },
  { value: "delivered", label: "Delivered" },
  { value: "closed", label: "Cancelled" },
  { value: "all", label: "All" },
];
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const money = (n) => (n == null ? "—" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const ago = (d) => { if (!d) return "never"; const m = Math.round((Date.now() - Date.parse(d)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

function Road({ C, line }) {
  const at = line.stage === "closed" ? -1 : STEP_INDEX[line.stage] ?? 0;
  const followDone = line.followUp?.past;
  const hereTone = line.trouble ? "rose" : line.stuck ? "amber" : line.stage === "delivered" ? "teal" : "violet";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4 }} aria-label={`At: ${STAGE_LABEL[line.stage]}`}>
      {STEPS.map((s, i) => {
        const done = i < at || (s.key === "delivered" && line.stage === "delivered") || (s.key === "follow" && followDone);
        const here = i === at && line.stage !== "delivered";
        const k = tone(C, here ? hereTone : "teal");
        return (
          <span key={s.key} title={s.label + (s.key === "follow" && line.followUp ? ` · due ${fmtDay(line.followUp.due)} (Klaviyo)` : "")}
            style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {i > 0 && <span style={{ width: 12, height: 2, background: i <= at ? tone(C, "teal").dot : C.border }} />}
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: done || here ? k.dot : "transparent", border: "2px solid " + (done || here ? k.dot : C.border), boxSizing: "border-box" }} />
          </span>
        );
      })}
    </div>
  );
}

export default function Orders({ C, supabase }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  const [filter, setFilter] = useState(() => { try { return localStorage.getItem("tenplus_orders_filter") || "active"; } catch { return "active"; } });
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState(null);

  const load = async () => {
    const { data, error } = await supabase.from("shopify_order_facts").select("*").order("created_at", { ascending: false });
    if (error) setErr(error.message); else setRows(data || []);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [supabase]);
  useEffect(() => { try { localStorage.setItem("tenplus_orders_filter", filter); } catch {  } }, [filter]);

  async function syncNow() {
    setSyncing(true); setNote(null);
    try {
      const r = await authFetch("/.netlify/functions/shopify-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) setNote(j.error || `Shopify sync failed (${r.status})`);
      else setNote(`${j.fetched} order${j.fetched === 1 ? "" : "s"} read from Shopify${j.payouts?.skipped ? " · payouts not connected yet" : j.payouts?.error ? " · payouts: " + j.payouts.error : ""}`);
      await load();
    } catch (e) { setNote(e.message || String(e)); }
    setSyncing(false);
  }

  const lines = useMemo(() => sortLines((rows || []).map((o) => orderLine(o))), [rows]);
  const head = useMemo(() => ordersHeadline(lines), [lines]);
  const shown = lines.filter((l) => filter === "all" ? true
    : filter === "active" ? ["new", "at3pl", "shipped"].includes(l.stage)
    : l.stage === filter);
  const lastSync = (rows || []).reduce((m, r) => (r.synced_at && (!m || r.synced_at > m) ? r.synced_at : m), null);
  const payoutsConnected = (rows || []).some((r) => r.payout_status);

  const wrap = { margin: "0 auto" };
  const th = { textAlign: "left", fontSize: 12.5, color: C.text2, fontWeight: 700, padding: "10px 16px", borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" };
  const td = { padding: "12px 16px", fontSize: 14, color: C.text, borderBottom: "1px solid " + C.border, verticalAlign: "middle", ...NUM };

  return (
    <div className="tv-enter" style={wrap}>
      <PageHeader C={C} eyebrow="Operations" title="Orders"
        info={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>
          Every order on mytenplus.com, read from Shopify every hour. Metro Logistics takes orders through its Shopify app; "At Metro Logistics" shows once Shopify says the order is with them, and Shipped / Delivered come from the tracking Metro Logistics adds. A pre-order waits until it's charged. "In the bank" means the Shopify Payments payout holding the order has reached the bank account. The follow-up email is a Klaviyo flow 24 hours after delivery; the page shows when it's due. An order reads amber when it sits too long: new over {STUCK_DAYS.new} days, at Metro Logistics over {STUCK_DAYS.at3pl}, shipped over {STUCK_DAYS.shipped} without delivery.
        </MoreInfo>}
        right={<>
          <span style={{ fontSize: 13, color: C.text2 }}>Synced {ago(lastSync)}</span>
          <Button C={C} onClick={syncNow} disabled={syncing}>{syncing ? "Syncing…" : "↻ Sync now"}</Button>
        </>} />

      {err && <div style={{ color: C.rose, fontSize: 14, marginBottom: 12 }}>{err}</div>}
      {note && <div style={{ color: C.text2, fontSize: 13.5, marginBottom: 12 }}>{note}</div>}

      {!rows ? <Skeleton C={C} rows={6} /> : (
        <>
          {}
          <style>{`
            .ord-head { display: grid; grid-template-columns: minmax(0, 1fr) 210px; gap: 20px; margin-bottom: 24px; align-items: stretch; }
            .ord-flow { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr) 34px) minmax(0, 1fr); align-items: stretch; }
            .ord-arrow { display: flex; align-items: center; justify-content: center; }
            @media (max-width: 1180px) { .ord-head { grid-template-columns: 1fr; } }
            @media (max-width: 820px) { .ord-flow { grid-template-columns: 1fr; } .ord-arrow { height: 30px; } .ord-arrow svg { transform: rotate(90deg); } }
          `}</style>
          <div className="ord-head">
            <div className="ord-flow" aria-label="Orders by step, left to right">
              {[
                <Tile key="pre" C={C} value={head.preorder} label="Pre-orders waiting" sub="Charged when they ship" onClick={() => setFilter("preorder")} selected={filter === "preorder"} />,
                <Tile key="ship" C={C} value={head.toShip} label="Waiting to ship" sub="New or at Metro Logistics" onClick={() => setFilter("active")} />,
                <Tile key="way" C={C} value={head.onTheWay} label="On the way" sub="Shipped, not delivered yet" onClick={() => setFilter("active")} />,
                <Tile key="done" C={C} value={head.delivered7} label="Delivered this week" tone={head.delivered7 ? "teal" : null} onClick={() => setFilter("delivered")} selected={filter === "delivered"} />,
                <Tile key="bank" C={C} tone="gold" value={payoutsConnected ? money(head.paidOut7) : "—"} label="In the bank this week"
                  sub={payoutsConnected ? `${head.paidOutOrders7} order${head.paidOutOrders7 === 1 ? "" : "s"}, after fees` : "Payouts not connected yet"} />,
              ].flatMap((tile, i) => (i === 0 ? [tile] : [
                <div key={"a" + i} className="ord-arrow" aria-hidden="true">
                  <svg width="30" height="18" viewBox="0 0 30 18" fill="none" stroke={C.text2} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9h22" opacity="0.55" /><path d="M19 3l6 6-6 6" />
                  </svg>
                </div>,
                tile,
              ]))}
            </div>
            <Tile C={C} value={head.needsYou} label={head.needsYou ? "Need you" : "Nothing stuck"} tone={head.needsYou ? "rose" : "teal"} loud={head.needsYou > 0}
              sub={head.needsYou ? "Stuck, a delivery problem or a payout problem" : "Every order is moving"}
              onClick={head.needsYou ? () => setFilter("all") : undefined} />
          </div>

          <div style={{ marginBottom: 14 }}>
            <Segmented C={C} label="Show" options={FILTERS} value={filter} onChange={setFilter} />
          </div>

          <Card C={C} flush>
            {shown.length === 0 ? <div style={{ padding: 22, fontSize: 14, color: C.text2 }}>{lines.length ? "No orders here." : "No Shopify orders yet."}</div> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 980 }}>
                  <thead><tr>
                    <th style={th}>Order</th><th style={th}>Placed</th><th style={th}>Total</th><th style={th}>Where it is</th>
                    <th style={th}>Tracking</th><th style={th}>Money</th><th style={th}>Follow-up email</th>
                  </tr></thead>
                  <tbody>
                    {shown.map((l) => {
                      const whereTone = l.trouble ? "rose" : l.stuck ? "amber" : l.stage === "delivered" ? "teal" : null;
                      return (
                        <tr key={l.id}>
                          <td style={{ ...td, fontWeight: 700 }}>
                            {l.name}
                            {l.is_first_order && <span style={{ marginLeft: 8 }}><Pill C={C} tone="violet">First order</Pill></span>}
                            {l.free_sample && <span style={{ marginLeft: 8 }}><Pill C={C}>Free sample</Pill></span>}
                            <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 400, marginTop: 2 }}>
                              {(l.packs || []).length ? l.packs.map((x) => `${x}-pack`).join(", ") : "—"} · {CHANNEL_LABEL[l.channel] || l.channel || "—"}
                            </div>
                          </td>
                          <td style={td}>{fmtDay(l.created_at)}</td>
                          <td style={td}>{money(Number(l.total_price))}</td>
                          <td style={td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              <Road C={C} line={l} />
                              <span><Pill C={C} tone={whereTone}>
                                {l.trouble ? `Delivery problem: ${String(l.delivery_status).replace(/_/g, " ")}` : STAGE_LABEL[l.stage]}
                                {["new", "at3pl", "shipped"].includes(l.stage) && l.days != null ? ` · ${l.days}d` : ""}
                              </Pill></span>
                            </div>
                          </td>
                          <td style={td}>
                            {l.tracking_url ? <a href={l.tracking_url} target="_blank" rel="noreferrer" style={{ color: C.tealText, fontWeight: 700, textDecoration: "none" }}>{[l.tracking_company, l.tracking_number].filter(Boolean).join(" ") || "Track"} ↗</a>
                              : l.tracking_number ? <span>{[l.tracking_company, l.tracking_number].filter(Boolean).join(" ")}</span> : <span style={{ color: C.text2 }}>—</span>}
                            {l.stage === "shipped" && l.delivery_eta && <div style={{ fontSize: 12.5, color: C.text2 }}>Expected {fmtDay(l.delivery_eta)}</div>}
                            {l.delivered_at && <div style={{ fontSize: 12.5, color: C.text2 }}>Delivered {fmtDay(l.delivered_at)}</div>}
                          </td>
                          <td style={td}>
                            <Pill C={C} tone={l.money.tone}>{l.money.label}</Pill>
                            {l.net != null && <div style={{ fontSize: 12.5, color: C.text2, marginTop: 3 }}>{money(Number(l.net))} after {money(Number(l.fees))} fees{l.payout_date ? ` · ${fmtDay(l.payout_date)}` : ""}</div>}
                          </td>
                          <td style={td}>
                            {l.followUp ? <span style={{ color: C.text2 }}>{l.followUp.past ? "Was due" : "Due"} {fmtDay(l.followUp.due)}</span> : <span style={{ color: C.text2 }}>After delivery</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
