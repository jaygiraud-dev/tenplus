import { useEffect, useMemo, useState } from "react";
import MoreInfo from "../MoreInfo";
import { Card, Tile, TileRow, Pill, Row, Flag, PageHeader, SeeAll, Skeleton, StackBar, Button, NUM } from "../ui";
import { loadScoreboard, dismissPlanFlag, syncSources } from "../../lib/scoreboardData";
import { planFlags } from "../../lib/planFlags";
import { sourceStatus, STATE_TONE, STATE_LABEL } from "../../lib/dataSources";
import { CHANNEL_LABEL } from "../../lib/shopifyOrders";
import { openApp } from "../../lib/appNav";
import {
  TARGET, SUB_TARGET, CPO_CEILING, STOCK_FLAG_WEEKS, TEST_STATUSES,
  firstTimeBuyers, pace, repeatRates, subscriptionRate, costPerFirstOrder, outletReorders, cansUsed, weeksOfStock, packMix, pct, pct1, money,
} from "../../lib/scoreboard";


const TYPE_LABEL = { kava_bar: "Kava bars", lifestyle_club: "Premium clubs", bar: "Bars & restaurants", hotel_bar: "Hotel bars", na_bottle_shop: "NA bottle shops", grocery: "Grocery", liquor_store: "Liquor stores", wellness: "Wellness stores", retail: "Retail", other: "Other" };
const fmtDay = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function orderState(o) {
  if (o.test) return { label: "Test", tone: null };
  if (o.cancelled_at) return { label: "Cancelled", tone: null };
  if (o.charged && o.free_sample) return { label: "Free sample", tone: null };
  if (o.charged) return { label: "Charged", tone: "teal" };
  if (o.financial_status === "pending" || o.financial_status === "authorized") return { label: "Pre-order, not charged yet", tone: "amber" };
  return { label: o.financial_status || "—", tone: null };
}

export default function Scoreboard({ C, supabase, currentUser }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [allOrders, setAllOrders] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState(null);

  const load = () => loadScoreboard(supabase).then((d) => { setData(d); setErr(d.error); }).catch((e) => setErr(e.message || String(e)));
  useEffect(() => {
    let alive = true;
    loadScoreboard(supabase).then((d) => { if (alive) { setData(d); setErr(d.error); } }).catch((e) => alive && setErr(e.message || String(e)));
    return () => { alive = false; };
  }, [supabase]);

  async function syncNow() {
    setSyncing(true); setSyncNote(null);
    try { setSyncNote((await syncSources()).join(" · ")); } catch (e) { setSyncNote(e.message || String(e)); }
    await load();
    setSyncing(false);
  }

  const today = new Date().toISOString();
  const n = useMemo(() => {
    if (!data) return null;
    const ftb = firstTimeBuyers(data);
    return {
      ftb, pace: pace(ftb.total, today),
      repeat: repeatRates(data.orders, today),
      subs: subscriptionRate(data.orders),
      cpo: costPerFirstOrder({ ...data, today }),
      reorders: outletReorders(data, TYPE_LABEL),
      cans: cansUsed({ ...data, today }),
      stock: weeksOfStock({ ...data, today }),
      packs: packMix(data.orders),
      sources: sourceStatus(data, today),
      flags: planFlags(data, today, data.dismissed),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  async function dismissFlag(key) {
    setData((d) => ({ ...d, dismissed: new Set([...d.dismissed, key]) }));
    try { await dismissPlanFlag(supabase, key, currentUser); } catch (e) { setErr(e.message || String(e)); }
  }

  async function saveTest(id, patch) {
    setData((d) => ({ ...d, tests: d.tests.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    const { error } = await supabase.from("channel_tests").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setErr(error.message);
  }

  const wrap = { margin: "0 auto" };
  const th = { textAlign: "left", fontSize: 12.5, color: C.text2, fontWeight: 700, padding: "10px 20px", borderBottom: "1px solid " + C.border, whiteSpace: "nowrap" };
  const td = { padding: "12px 20px", fontSize: 14, color: C.text, borderBottom: "1px solid " + C.border, ...NUM };

  if (!n) {
    return (
      <div className="tv-enter" style={wrap}>
        <PageHeader C={C} eyebrow="Launch Plan" title="Scoreboard" />
        {err ? <div style={{ color: C.rose, fontSize: 14 }}>{err}</div> : <Skeleton C={C} rows={6} />}
      </div>
    );
  }

  const { ftb, repeat, subs, cpo, reorders, cans, stock, packs, sources } = n;
  const p = n.pace;
  const buyersSub = `Online ${ftb.online} · Retail ${ftb.retail}` + (p.started ? (p.onPace ? " · on pace" : ` · ${p.expected} expected by today`) : " · launch Dec 1");
  const shownOrders = allOrders ? data.orders : data.orders.slice(0, 8);

  return (
    <div className="tv-enter" style={wrap}>
      <PageHeader C={C} eyebrow="Launch Plan" title="Scoreboard"
        info={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>
          Worked out from the records, nothing typed in. A first-time buyer is a customer's first charged order on mytenplus.com (a pre-order counts once it's charged; a free sample on a 100% code never counts — its cans show under Personal network) or an outlet that stocks us (each outlet once). Cost per first order = ad spend + cans given at $2 + kit fees and postage + trip travel, ÷ first orders attributed to that channel; attribution goes discount code → QR landing page → UTM → "How did you hear about us?" → organic. Costs count from Nov 1 for events and creator waves that have happened.
        </MoreInfo>} />

      {err && <div style={{ color: C.rose, fontSize: 14, marginBottom: 12 }}>{err}</div>}

      <div style={{ marginBottom: 16, fontSize: 14, color: C.text2 }}>
        <button onClick={() => openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "digital" } })}
          style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 700, color: C.text, cursor: "pointer", textDecoration: "underline" }}>
          Visits, sign-ups and social are on Digital marketing ›</button>
      </div>

      <TileRow min={210}>
        <Tile C={C} value={ftb.total} unit={`/ ${TARGET.buyers}`} label={`First-time buyers by ${fmtDay(TARGET.by + "T12:00:00")}`} sub={buyersSub}
          tone={p.started ? (p.onPace ? "teal" : "rose") : null} loud={p.started && !p.onPace} />
        <Tile C={C} value={pct(repeat[30].rate)} label="Buy again within 30 days"
          sub={repeat[30].eligible ? `60 days ${pct(repeat[60].rate)} · 90 days ${pct(repeat[90].rate)} · of ${repeat[30].eligible}` : "Too early to read"} />
        <Tile C={C} value={pct(subs.rate)} label="Subscribe within 60 days" tone={subs.rate == null ? null : subs.rate >= SUB_TARGET ? "teal" : "amber"}
          sub={`Target ${pct(SUB_TARGET)}` + (subs.buyers ? ` · ${subs.subscribed} of ${subs.buyers}` : "")} />
        <Tile C={C} value={stock.weeks == null ? "—" : Math.round(stock.weeks)} unit={stock.weeks == null ? null : "weeks"} label="Weeks of stock"
          tone={stock.flag ? "amber" : null}
          sub={stock.onHand == null ? "Run 1 not received yet" : `${stock.onHand.toLocaleString()} cans · ${Math.round(stock.perWeek || 0)} a week · order at ${STOCK_FLAG_WEEKS}`}>
          <MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Finished cans received into stock (inventory entries coded FG) less what has gone out, divided by cans going out a week over the last 14 days. Run 1 is made at Good Spring in Florida and stored and shipped by the Florida 3PLs.</MoreInfo>
        </Tile>
      </TileRow>

      {n.flags.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
          {n.flags.map((f) => (
            <Flag key={f.key} C={C} tone={f.tone} onDismiss={() => dismissFlag(f.key)}>
              <strong>{f.title}</strong><span style={{ marginLeft: 8, opacity: 0.85 }}>{f.detail}</span>
            </Flag>
          ))}
        </div>
      )}

      <Card C={C} flush title="First orders by pack" style={{ marginBottom: 20 }}
        right={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Share of first orders by pack, from Shopify orders. An order counts once, under the biggest pack in it.{packs.unknown ? ` ${packs.unknown} first order${packs.unknown === 1 ? " has" : "s have"} no pack on record and ${packs.unknown === 1 ? "is" : "are"} left out.` : ""}</MoreInfo>}>
        {packs.total === 0 ? <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>No first orders yet.</div> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 24, padding: "4px 20px 16px" }}>
            {packs.rows.map((r) => (
              <div key={r.pack} style={{ minWidth: 90 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: C.text, ...NUM }}>{pct(r.share)}</div>
                <div style={{ fontSize: 13.5, color: C.text2 }}>{r.label} · {r.count}</div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          <Card C={C} flush title="Cost per first order, by channel"
            right={<span style={{ fontSize: 13, color: C.text2 }}>Line: {money(CPO_CEILING)}</span>}>
            {cpo.length === 0 ? <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>Nothing spent and no first orders yet.</div> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={th}>Channel</th><th style={th}>Spent</th><th style={th}>First orders</th><th style={th}>Per first order</th></tr></thead>
                  <tbody>
                    {cpo.map((r) => (
                      <tr key={r.channel}>
                        <td style={{ ...td, fontWeight: 700 }}>{r.label}</td>
                        <td style={td}>
                          {money(r.total)}
                          {r.total > 0 && <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 8 }}>
                            {[r.paid && `ads ${money(r.paid)}`, r.cans && `cans ${money(r.cans)}`, r.travel && `travel ${money(r.travel)}`, r.other && `kits & postage ${money(r.other)}`].filter(Boolean).join(" · ")}
                          </span>}
                        </td>
                        <td style={td}>{r.firstOrders}</td>
                        <td style={td}>
                          {r.cpo == null && r.total === 0 ? <span style={{ color: C.text2 }}>No cost</span>
                            : <Pill C={C} tone={r.over ? "rose" : "teal"}>{r.cpo == null ? "No first orders yet" : money(r.cpo)}{r.over ? " · over" : ""}</Pill>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card C={C} flush title="Channel tests"
            right={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Every marketing channel is a test. Nothing gets cut in Q1: each one is testing, getting more, being changed, or paused, and that keeps moving.</MoreInfo>}>
            {data.tests.map((t, i) => (
              <Row key={t.id} C={C} first={i === 0}
                tone={TEST_STATUSES.find((s) => s.key === t.status)?.tone || undefined}
                title={<span>{CHANNEL_LABEL[t.channel] || t.channel}
                  <MoreInfo inline style={{ fontSize: 13, color: C.text2, fontWeight: 400, marginLeft: 8 }}>
                    {`Budget: ${t.budget || "—"}. Measured by: ${t.measure || "—"}. Do more if: ${t.more_if || "—"}. Change if: ${t.change_if || "—"}.`}
                  </MoreInfo></span>}
                sub={<>
                  <div>{t.hypothesis}</div>
                  <input defaultValue={t.notes || ""} placeholder="Notes" aria-label={`Notes for ${CHANNEL_LABEL[t.channel] || t.channel}`}
                    onBlur={(e) => { if ((e.target.value || "") !== (t.notes || "")) saveTest(t.id, { notes: e.target.value || null }); }}
                    style={{ marginTop: 6, width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 8, padding: "6px 10px", color: C.text, font: "inherit", fontSize: 13.5 }} />
                </>}
                action={<select value={t.status} onChange={(e) => saveTest(t.id, { status: e.target.value })} aria-label={`Status of ${CHANNEL_LABEL[t.channel] || t.channel}`}
                  style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 10px", color: C.text, font: "inherit", fontSize: 14, fontWeight: 700 }}>
                  {TEST_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>} />
            ))}
          </Card>

          <Card C={C} flush title="Recent orders"
            right={data.orders.length > 8 ? <SeeAll C={C} onClick={() => setAllOrders((x) => !x)}>{allOrders ? "Show fewer" : `See all ${data.orders.length}`}</SeeAll> : null}>
            {data.orders.length === 0 ? <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>No Shopify orders synced yet.</div> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={th}>Order</th><th style={th}>Date</th><th style={th}>Total</th><th style={th}>Packs</th><th style={th}>Status</th><th style={th}>Channel</th></tr></thead>
                  <tbody>
                    {shownOrders.map((o) => {
                      const st = orderState(o);
                      return (
                        <tr key={o.id}>
                          <td style={{ ...td, fontWeight: 700 }}>{o.name}{o.is_first_order && <span style={{ marginLeft: 8 }}><Pill C={C} tone="violet">First order</Pill></span>}</td>
                          <td style={td}>{fmtDay(o.created_at)}</td>
                          <td style={td}>{money(Number(o.total_price))}</td>
                          <td style={td}>{(o.packs || []).length ? o.packs.map((x) => `${x}-pack`).join(", ") : "—"}</td>
                          <td style={td}><Pill C={C} tone={st.tone}>{st.label}</Pill></td>
                          <td style={td}>{CHANNEL_LABEL[o.channel] || o.channel || "—"}{o.attributed_ref ? <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 6 }}>{o.attributed_ref}</span> : null}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div style={{ flex: "1 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
          <Card C={C} flush title="Outlet reorders">
            {reorders.length === 0 ? <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>No outlet stocks us yet.</div>
              : reorders.map((r, i) => (
                <Row key={r.type} C={C} first={i === 0} title={r.label}
                  sub={`${r.stocked} stocked · ${r.reordered} reordered within 30 days`}
                  action={<Pill C={C} tone={r.reordered ? "teal" : null}>{pct(r.rate)}</Pill>} />
              ))}
          </Card>

          <Card C={C} flush title="Cans used, by channel"
            right={<MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Against the plan's rough guide for run 1 (about 12,000 cans): sampling is about a third, roughly 4,000 cans, and the rest is sold. Demand sets the real split; there is no reserve.</MoreInfo>}>
            {cans.map((r, i) => (
              <div key={r.key} style={{ padding: "12px 20px", borderTop: i ? "1px solid " + C.border : "none" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14, marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, color: C.text }}>{r.label}{r.note && <MoreInfo inline style={{ fontSize: 13, color: C.text2, fontWeight: 400, marginLeft: 8 }}>{r.note}</MoreInfo>}</span>
                  <span style={{ color: C.text2, ...NUM }}>{r.used == null ? "Not tracked yet" : r.used.toLocaleString()} / {r.guide.toLocaleString()}</span>
                </div>
                <StackBar C={C} height={8} parts={[{ n: r.used || 0, color: r.used > r.guide ? C.amberDot : C.violetDot }, { n: Math.max(0, r.guide - (r.used || 0)), color: "transparent" }]} />
              </div>
            ))}
          </Card>
        </div>
      </div>

      <Card C={C} flush title="Data sources" style={{ marginTop: 20 }}
        right={<span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          {syncNote && <span style={{ fontSize: 13, color: C.text2 }}>{syncNote}</span>}
          <Button C={C} onClick={syncNow} disabled={syncing}>{syncing ? "Syncing…" : "↻ Sync now"}</Button>
          <MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>Where each number comes from and whether it is feeding in. A source marked Missing leaves the numbers it feeds as a dash or short. Sync now reads Klaviyo and Shopify analytics again; Shopify orders sync every hour on their own.</MoreInfo>
        </span>}>
        {sources.map((r, i) => (
          <Row key={r.key} C={C} first={i === 0} title={r.label} sub={r.feeds}
            meta={<span style={{ fontSize: 13, color: C.text2 }}>{r.detail}</span>}
            action={<Pill C={C} tone={STATE_TONE[r.state]}>{STATE_LABEL[r.state]}</Pill>} />
        ))}
      </Card>
    </div>
  );
}
