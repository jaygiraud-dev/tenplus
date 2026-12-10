import { allRows } from "../../lib/pageRows";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tile, TileRow, Pill, Button, Segmented, tone, NUM } from "../ui";
import MoreInfo from "../MoreInfo";
import { openApp } from "../../lib/appNav";
import { authFetch } from "../../lib/authFetch";
import {
  STATUSES, TYPES, PACKS, statusLabel, typeLabel, rank, statusPatch, addressStatus, hasAddress, isUS,
  topBand, orderDetails, yourMove, peopleFrom, findPeople, linkPatch, linkedTo, filterGifts,
  reviewState, reviewAskDefault, KIND_LABEL, orderMatchPlan, orderMoves, readReviewStatus, REVIEW_STATUS_KEY,
} from "../../lib/gifts";
import { isSponsorCampaign, SPONSOR_OPEN_KEY } from "../../lib/sponsors";

const usd = (n) => `$${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const when = (iso) => (iso ? new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const today = () => new Date().toISOString().slice(0, 10);
const STATUS_TONE = { idea: "grey", need_address: "amber", ready_to_order: "rose", order_created: "gold", shipped: "teal", delivered: "teal" };
export const CREATOR_OPEN_KEY = "tenplus_creators_open";

function openLinked(g) {
  const l = linkedTo(g);
  if (!l) return;
  if (l.kind === "creator") { try { localStorage.setItem(CREATOR_OPEN_KEY, g.creator_id); } catch {  } }
  if (l.kind === "sponsor") { try { localStorage.setItem(SPONSOR_OPEN_KEY, g.sponsor_id); } catch {  } }
  openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: l.nav.sub } });
}

export default function Gifts({ C, supabase }) {
  const [rows, setRows] = useState(null);
  const [camps, setCamps] = useState([]);
  const [people, setPeople] = useState([]);
  const [postage, setPostage] = useState({});
  const [orders, setOrders] = useState([]);
  const [review, setReview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState("");
  const [me, setMe] = useState("");
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [focus, setFocus] = useState(null);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [camp, setCamp] = useState(() => { try { return localStorage.getItem("tenplus_gifts_campaign") || ""; } catch { return ""; } });
  useEffect(() => { try { localStorage.setItem("tenplus_gifts_campaign", camp); } catch {  } }, [camp]);

  const load = useCallback(async () => {
    if (!supabase) return;
    const since = new Date(Date.now() - 120 * 86400000).toISOString();
    const [gr, sc, pf, so, st] = await Promise.all([
      supabase.from("gifts").select("*").order("created_at", { ascending: true }),
      supabase.from("seeding_campaigns").select("id,name,audience_type,status,campaign_date,end_date,cost_product,cost_shipping").order("campaign_date", { ascending: true }),
      supabase.from("pack_formats").select("id,outbound_ship_cost"),
      supabase.from("shopify_orders").select("id,name,created_at,subtotal_price,cancelled_at,test,email_hash,shipped_at,delivered_at").lte("subtotal_price", 0).gte("created_at", since),
      supabase.from("settings").select("value").eq("key", REVIEW_STATUS_KEY).maybeSingle(),
    ]);
    setOrders(so?.error ? [] : so?.data || []);
    setReview(readReviewStatus(st?.data?.value));
    if (gr.error) { setErr(/does not exist|schema cache/.test(gr.error.message) ? "The gifts table isn't set up yet." : gr.error.message); setRows([]); return; }
    setErr("");
    setRows(gr.data || []);
    setCamps(sc.data || []);
    setPostage(Object.fromEntries((pf.data || []).map((p) => [p.id, Number(p.outbound_ship_cost) || 0])));
  }, [supabase]);
  const loadPeople = useCallback(async () => {
    if (!supabase) return;
    const [cr, ac, doc] = await Promise.all([
      supabase.from("creators").select("id,name,handle,email,phone,address,city,stage"),
      allRows(() => supabase.from("crm_accounts").select("id,name,contact_name,email,phone,city,state").order("id")),
      supabase.from("tenplus").select("tasks").eq("id", 4).maybeSingle(),
    ]);
    let press = [];
    try { press = JSON.parse(doc?.data?.tasks || "{}").prLog || []; } catch { press = []; }
    setPeople({ creators: cr.data || [], accounts: ac.data || [], press });
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    load(); loadPeople();
    supabase.auth?.getUser?.().then(({ data }) => setMe(data?.user?.email || "")).catch(() => {});
    const ch = supabase.channel?.("gifts_board")
      ?.on("postgres_changes", { event: "*", schema: "public", table: "gifts" }, load)
      ?.subscribe();
    return () => { if (ch) supabase.removeChannel(ch); };
  }, [supabase, load, loadPeople]);

  const giftCamps = camps.filter((c) => c.audience_type === "gift");
  const activeDefault = giftCamps.filter((c) => !isSponsorCampaign(c)).find((c) => !c.end_date || c.end_date >= today())?.id || "all";
  const campaign = camp && (camp === "all" || camps.some((c) => c.id === camp)) ? camp : activeDefault;
  const campName = Object.fromEntries(camps.map((c) => [c.id, c.name]));

  const save = useCallback(async (id, patch) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("gifts").update({ ...patch, updated_by: me || null }).eq("id", id);
    if (error) setErr(error.message);
    load();
  }, [supabase, me, load]);
  const move = useCallback(async (g, to, opts = {}) => {
    let p;
    try { p = statusPatch(g, to, { ...opts, by: me }); } catch (e) { setErr(e.message); return false; }
    if (p) await save(g.id, p);
    return true;
  }, [save, me]);
  const add = useCallback(async (g) => {
    const { error } = await supabase.from("gifts").insert({ ...g, added_by: me ? me.split("@")[0].replace(/^./, (x) => x.toUpperCase()) : null, updated_by: me || null });
    if (error) { setErr(error.message); return false; }
    load();
    return true;
  }, [supabase, me, load]);
  const remove = useCallback(async (g) => {
    if (!window.confirm(`Delete the gift for ${g.name}? It was never ordered, so it just comes off the list (the delete is logged).`)) return;
    const { error } = await supabase.from("gifts").delete().eq("id", g.id);
    if (error) { setErr(error.message); return; }
    setOpenId(null); load();
  }, [supabase, load]);

  const list = rows || [];
  const inCamp = useMemo(() => (campaign === "all" ? list : list.filter((g) => g.campaign_id === campaign)), [list, campaign]);
  const band = useMemo(() => topBand(inCamp, postage), [inCamp, postage]);
  const unlinked = useMemo(() => orderMatchPlan(list, orders).unlinked, [list, orders]);
  const moves = useMemo(() => [...yourMove(inCamp), ...orderMoves(list, { unlinked, review })], [inCamp, list, unlinked, review]);
  const orderless = useMemo(() => list.filter((g) => !g.shopify_order_id && !g.shopify_order_name && rank(g.status) < rank("shipped")), [list]);
  const checkShopify = useCallback(async () => {
    setChecking(true);
    try {
      const r = await authFetch("/.netlify/functions/shopify-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) setErr(j.error || `Shopify check failed (${r.status})`);
    } catch (e) { setErr(String(e.message || e)); }
    setChecking(false);
    load();
  }, [load]);
  const shown = useMemo(() => filterGifts(inCamp, { q, type }).filter((g) => !focus || focus.includes(g.id)), [inCamp, q, type, focus]);
  const everyone = useMemo(() => peopleFrom({ ...people, gifts: list }), [people, list]);
  const open = list.find((g) => g.id === openId) || null;

  if (rows === null) return <div style={{ color: C.faint, padding: 20 }}>Loading gifts…</div>;

  return (
    <div className="tv-enter">
      {err && <div role="alert" style={{ background: C.roseTint, border: `1px solid ${C.roseLine}`, color: C.rose, borderRadius: 10, padding: "8px 12px", marginBottom: 12, fontSize: 14 }}>{err} <button onClick={() => setErr("")} aria-label="Dismiss" style={{ border: "none", background: "none", color: C.rose, cursor: "pointer", fontWeight: 700 }}>✕</button></div>}

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <Segmented C={C} label="Campaign" value={campaign} onChange={(v) => { setCamp(v); setFocus(null); }}
          options={[...giftCamps.map((c) => ({ value: c.id, label: c.name })), { value: "all", label: "All gifts" }]} />
        <div style={{ flex: 1 }} />
        <Button C={C} onClick={checkShopify} disabled={checking}>{checking ? "Checking Shopify…" : "↻ Check Shopify"}</Button>
        <Button C={C} kind="primary" onClick={() => setAdding(true)}>+ Add gift</Button>
      </div>

      {}
      <TileRow min={170}>
        <Tile C={C} value={band.total} label="Packs on the list" sub={`${band.by.idea} idea · ${band.by.need_address} need address`} />
        <Tile C={C} value={band.ready} label="Ready to order" tone="rose" loud={band.ready > 0} sub={band.ready ? "Make the $0 orders" : "Nothing to order"} />
        <Tile C={C} value={band.ordered} label="Ordered" tone="gold" sub="In Shopify, not shipped" />
        <Tile C={C} value={band.shipped} label="Shipped" tone="teal" sub={`${band.delivered} delivered`} />
        <Tile C={C} value={usd(band.cost)} label="Cost so far" tone="gold" sub={`Forecast ${usd(band.forecast)}`} />
        <Tile C={C} value={`${band.asked} / ${band.received}`} label="Reviews asked / in" sub={`${band.toAsk} OK to ask`} />
      </TileRow>

      {}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, margin: "20px 0", overflow: "hidden" }} data-testid="gift-moves">
        <div style={{ padding: "12px 18px", display: "flex", alignItems: "baseline", gap: 12, borderBottom: moves.length ? `1px solid ${C.border}` : "none" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>Your move</div>
          {!moves.length && <div style={{ fontSize: 14, color: C.text2 }}>Nothing waiting on you.</div>}
        </div>
        {moves.map((m, i) => <MoveRow key={m.key} C={C} m={m} first={!i} focus={focus} setFocus={setFocus} setOpenId={setOpenId} save={save} move={move} orderless={orderless} />)}
      </section>

      {}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, order #" aria-label="Search gifts" style={{ ...inputStyle(C), width: 240 }} />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Who" style={{ ...inputStyle(C), width: "auto" }}>
          <option value="">Everyone</option>
          {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {focus && <Button C={C} onClick={() => setFocus(null)} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>Showing {focus.length} · Show all</Button>}
      </div>

      {}
      <div data-testid="gift-list">
        {!inCamp.length && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 18, color: C.text2, fontSize: 14 }}>No gifts here yet. + Add gift to start.</div>}
        {STATUSES.map((st) => {
          const xs = shown.filter((g) => g.status === st.key);
          if (!xs.length) return null;
          return (
            <section key={st.key} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, marginBottom: 14, overflow: "hidden" }}>
              <div style={{ padding: "10px 16px", display: "flex", gap: 10, alignItems: "baseline", borderBottom: `1px solid ${C.border}` }}>
                <span style={{ width: 9, height: 9, borderRadius: 99, background: tone(C, STATUS_TONE[st.key]).dot }} />
                <span style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{st.label}</span>
                <span style={{ fontSize: 13, color: C.faint, ...NUM }}>{xs.length}</span>
              </div>
              {xs.map((g, i) => (
                <button key={g.id} onClick={() => setOpenId(g.id)} data-testid="gift-row"
                  style={{ display: "grid", gridTemplateColumns: "minmax(160px, 2fr) 1.2fr 1.2fr 0.7fr 0.8fr 0.8fr 0.9fr", gap: 10, alignItems: "center", width: "100%", textAlign: "left", font: "inherit", fontSize: 14, color: C.text, background: "transparent", border: "none", borderTop: i ? `1px solid ${C.border}` : "none", padding: "10px 16px", cursor: "pointer" }}>
                  <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}{!isUS(g) ? " 🌎" : ""}</span>
                  <span style={{ color: C.text2 }}>{typeLabel(g.recipient_type)}{linkedTo(g) ? " · linked" : ""}</span>
                  <span style={{ color: C.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{campName[g.campaign_id] || "No campaign"}</span>
                  <span style={{ color: C.text2 }}>{g.pack}</span>
                  <span style={{ color: C.text2, ...NUM }}>{g.shopify_order_name || ""}</span>
                  <span style={{ color: C.text2, ...NUM }}>{g.ship_date ? when(g.ship_date) : ""}</span>
                  <span style={{ color: reviewState(g) === "Review in" ? C.tealText : C.faint, fontSize: 13 }}>{reviewState(g)}</span>
                </button>
              ))}
            </section>
          );
        })}
      </div>

      {open && <GiftCard C={C} g={open} camps={camps} onClose={() => setOpenId(null)} save={save} move={move} remove={remove} />}
      {adding && <AddGift C={C} everyone={everyone} camps={camps} campaign={campaign === "all" ? activeDefault : campaign} postage={postage} onClose={() => setAdding(false)} add={add} />}
    </div>
  );
}

function CopyButton({ C, text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return <Button C={C} onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>{done ? "Copied" : label}</Button>;
}

function MoveRow({ C, m, first, focus, setFocus, setOpenId, save, move, orderless = [] }) {
  const k = tone(C, m.tone);
  const on = focus && m.ids.length === focus.length && m.ids.every((x) => focus.includes(x));
  return (
    <div style={{ borderTop: first ? "none" : `1px solid ${C.border}` }}>
      <button onClick={() => (!m.ids.length ? null : m.ids.length === 1 && !m.details ? setOpenId(m.ids[0]) : setFocus(on ? null : m.ids))}
        style={{ display: "flex", width: "100%", textAlign: "left", gap: 12, alignItems: "center", padding: "11px 18px", border: "none", background: on ? C.inset : "transparent", cursor: "pointer", font: "inherit" }}>
        <span style={{ width: 10, height: 10, borderRadius: 99, background: k.dot, flex: "none" }} />
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 700, color: C.text }}>{m.title}</span>
          {m.sub && <span style={{ display: "block", fontSize: 13, color: C.text2 }}>{m.sub}</span>}
        </span>
        <span style={{ fontSize: 13, color: C.faint }}>{!m.ids.length ? "" : m.ids.length === 1 && !m.details ? "Open ›" : on ? "Show all" : "Show them ›"}</span>
      </button>
      {m.details && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10, padding: "0 18px 14px" }} data-testid="order-details">
          {m.details.map((g) => <OrderBox key={g.id} C={C} g={g} save={save} move={move} setOpenId={setOpenId} />)}
        </div>
      )}
      {m.orders && (
        <div style={{ padding: "0 18px 14px" }} data-testid="unlinked-orders">
          {m.orders.map((o) => <LinkOrder key={o.id} C={C} o={o} orderless={orderless} save={save} />)}
        </div>
      )}
      {m.emails && (
        <div style={{ padding: "0 18px 14px" }} data-testid="review-by-hand">
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13.5, color: C.text, margin: "0 0 8px", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px" }}>{m.emails.map((g) => g.email).join("\n")}</pre>
          <div style={{ display: "flex", gap: 6 }}>
            <CopyButton C={C} text={m.emails.map((g) => g.email).join("\n")} label="Copy emails" />
            <Button C={C} kind="act" onClick={() => { const at = new Date().toISOString(); m.emails.forEach((g) => save(g.id, { klaviyo_added_at: at })); }} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>I added them</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function LinkOrder({ C, o, orderless, save }) {
  const [pick, setPick] = useState("");
  const link = () => {
    const g = orderless.find((x) => x.id === pick);
    if (!g) return;
    const patch = { shopify_order_id: Number(o.id), shopify_order_name: o.name, matched_via: "manual" };
    if (rank(g.status) < rank("order_created") && hasAddress(g)) Object.assign(patch, { status: "order_created", status_why: `Linked to Shopify order ${o.name}` });
    save(g.id, patch);
  };
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 0" }}>
      <span style={{ fontSize: 14, fontWeight: 700, color: C.text, minWidth: 70, ...NUM }}>{o.name}</span>
      <span style={{ fontSize: 13, color: C.text2 }}>{when(o.created_at)}{o.shipped_at ? " · shipped" : ""}</span>
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`Whose gift is order ${o.name}`} style={{ ...inputStyle(C), width: "auto", minWidth: 180 }}>
        <option value="">Whose gift is it?</option>
        {orderless.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
      <Button C={C} kind="act" disabled={!pick} onClick={link} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>Link</Button>
    </div>
  );
}

function OrderBox({ C, g, save, setOpenId }) {
  const [num, setNum] = useState("");
  const text = orderDetails(g);
  const done = () => {
    const n = num.trim().replace(/^#/, "");
    if (!/^\d+$/.test(n)) return;
    save(g.id, { shopify_order_name: `#${n}`, matched_via: "manual", status: "order_created", status_why: `Order #${n} made in Shopify` });
  };
  return (
    <div style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
      <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13.5, color: C.text, margin: "0 0 8px" }}>{text}</pre>
      {!g.email && <div style={{ fontSize: 12.5, color: C.amber, marginBottom: 6 }}>No email: the order can't be matched by itself and there's no review ask.</div>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <CopyButton C={C} text={text} />
        {g.gift_note && <CopyButton C={C} text={g.gift_note} label="Copy note" />}
        <Button C={C} onClick={() => setOpenId(g.id)} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>Open</Button>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <input value={num} onChange={(e) => setNum(e.target.value)} onKeyDown={(e) => e.key === "Enter" && done()} placeholder="Order # once made" aria-label={`Shopify order number for ${g.name}`} style={{ ...inputStyle(C), flex: 1, padding: "6px 8px" }} />
        <Button C={C} kind="act" disabled={!/^#?\d+$/.test(num.trim())} onClick={done} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>Ordered</Button>
      </div>
    </div>
  );
}

function GiftCard({ C, g, camps, onClose, save, move, remove }) {
  const [to, setTo] = useState("");
  const [why, setWhy] = useState("");
  const [d, setD] = useState("");
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => { setTo(""); setWhy(""); setD(""); }, [g.id]);
  const saveField = (k, v) => {
    const patch = { [k]: v };
    const next = { ...g, ...patch };
    const st = addressStatus(next);
    if (st !== g.status) Object.assign(patch, { status: st, status_why: st === "ready_to_order" ? "Address in" : "Address incomplete" });
    save(g.id, patch);
  };
  const field = (k, label, opts = {}) => (
    <label style={{ display: "block", marginBottom: 10, ...(opts.half ? { flex: 1, minWidth: 110 } : {}) }}>
      <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>{label}</span>
      {opts.area
        ? <textarea defaultValue={g[k] || ""} key={g.id + k + (g[k] || "")} rows={opts.rows || 3} onBlur={(e) => e.target.value.trim() !== (g[k] || "") && saveField(k, e.target.value.trim() || null)} style={inputStyle(C)} />
        : <input type={opts.type || "text"} defaultValue={g[k] ?? ""} key={g.id + k + (g[k] ?? "")} placeholder={opts.ph || ""} onBlur={(e) => { const v = opts.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value.trim() || null; if (v !== (g[k] ?? null)) saveField(k, v); }} style={inputStyle(C)} />}
    </label>
  );
  const link = linkedTo(g);
  const needsShip = to && rank(to) >= rank("shipped") && !g.ship_date;
  const needsDel = to === "delivered" && !g.delivered_at;
  const doMove = async () => {
    const ok = await move(g, to, { why, ship_date: needsShip ? d : undefined, delivered_at: needsDel ? (d ? `${d}T12:00:00Z` : undefined) : undefined });
    if (ok) { setTo(""); setWhy(""); setD(""); }
  };

  return (
    <div role="dialog" aria-label={g.name} onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="gift-card" style={{ width: "min(560px, 100%)", height: "100%", overflowY: "auto", background: C.modalBg, borderLeft: `1px solid ${C.border}`, padding: "20px 22px 40px", boxShadow: C.shadowLoud }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.text }}>{g.name}</div>
            <div style={{ fontSize: 14, color: C.text2, marginTop: 2 }}>{typeLabel(g.recipient_type)}{g.how_we_know_them ? ` · ${g.how_we_know_them}` : ""}{g.added_by ? ` · added by ${g.added_by}` : ""}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 16px" }}>
          <Pill C={C} tone={STATUS_TONE[g.status]} strong>{statusLabel(g.status)} · {when(g.status_at)}</Pill>
          <Pill C={C}>{g.pack}</Pill>
          {g.shopify_order_name && <Pill C={C} tone="gold">Order {g.shopify_order_name}</Pill>}
          {!isUS(g) && <Pill C={C} tone="amber">Outside the US</Pill>}
          {link && <button onClick={() => openLinked(g)} style={{ font: "inherit", fontSize: 13, fontWeight: 700, color: C.tealText, background: "none", border: `1px solid ${C.tealLine}`, borderRadius: 99, padding: "2px 10px", cursor: "pointer" }}>Open {link.label} ›</button>}
        </div>

        <Block C={C} title="Move to">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Move to" style={{ ...inputStyle(C), width: "auto" }}>
              <option value="">Pick a status…</option>
              {STATUSES.filter((s) => s.key !== g.status).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            {(needsShip || needsDel) && <input type="date" value={d} onChange={(e) => setD(e.target.value)} aria-label={needsDel ? "Delivered on" : "Shipped on"} style={{ ...inputStyle(C), width: "auto" }} />}
            {to && <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={to === "idea" && rank(g.status) >= rank("order_created") ? "Why? (needed)" : "Why? (optional)"} style={{ ...inputStyle(C), flex: 1, minWidth: 140, width: "auto" }} />}
            {to && <Button C={C} kind="primary" disabled={((needsShip || needsDel) && !d) || (to === "idea" && rank(g.status) >= rank("order_created") && !why.trim())} onClick={doMove}>Move</Button>}
          </div>
        </Block>

        {g.status === "ready_to_order" && (
          <Block C={C} title="For the Shopify order">
            <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14, margin: "0 0 8px" }}>{orderDetails(g)}</pre>
            <CopyButton C={C} text={orderDetails(g)} />
          </Block>
        )}

        <Block C={C} title="Who">
          {field("name", "Name")}
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Type</span>
            <select value={g.recipient_type} onChange={(e) => save(g.id, { recipient_type: e.target.value })} style={inputStyle(C)}>
              {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {field("how_we_know_them", "How we know them")}
        </Block>

        <Block C={C} title="Ship to">
          {field("email", "Email", { ph: "For the order match and the review ask" })}
          {field("phone", "Phone")}
          {field("address1", "Street address")}
          {field("address2", "Apt / unit")}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {field("city", "City", { half: true })}{field("state", "State", { half: true })}{field("zip", "ZIP", { half: true })}{field("country", "Country", { half: true })}
          </div>
          {!hasAddress(g) && <div style={{ fontSize: 13, color: C.faint }}>Once the address is in, it moves to Ready to order.</div>}
        </Block>

        <Block C={C} title="The pack">
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Campaign</span>
            <select value={g.campaign_id || ""} onChange={(e) => save(g.id, { campaign_id: e.target.value || null })} style={inputStyle(C)}>
              <option value="">No campaign</option>
              {camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Pack</span>
            <select value={g.pack} onChange={(e) => save(g.id, { pack: e.target.value })} style={inputStyle(C)}>
              {PACKS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          {field("gift_note", "Gift note (printed on the packing slip)", { area: true, rows: 2 })}
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: C.text, marginBottom: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={!!g.review_ask_ok} onChange={(e) => save(g.id, { review_ask_ok: e.target.checked })} /> OK to ask them for a review
          </label>
          <div style={{ display: "flex", gap: 8 }}>{field("cost_product", "Cans ($)", { type: "number", half: true })}{field("cost_shipping", "Postage ($)", { type: "number", half: true })}</div>
        </Block>

        <Block C={C} title="Shopify">
          {field("shopify_order_name", "Order #", { ph: "#1042" })}
          <div style={{ display: "flex", gap: 8 }}>{field("ship_date", "Ship date", { type: "date", half: true })}</div>
          {g.matched_via && <div style={{ fontSize: 13, color: C.faint }}>Matched by {g.matched_via === "email" ? "email" : g.matched_via === "order_number" ? "order number" : "hand"}.</div>}
        </Block>

        <Block C={C} title="Review">
          <div style={{ fontSize: 13.5, color: C.text2, marginBottom: 8 }}>
            {g.klaviyo_added_at ? `On the Klaviyo review list since ${when(g.klaviyo_added_at)}. ` : ""}
            {g.review_asked_at ? `Asked ${when(g.review_asked_at)}. ` : ""}
            {g.review_received_at ? `Review in ${when(g.review_received_at)}.` : !g.review_ask_ok ? "Not asking this person." : ""}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!g.review_asked_at && <Button C={C} onClick={() => save(g.id, { review_asked_at: new Date().toISOString() })}>I asked for a review</Button>}
            {!g.review_received_at && <Button C={C} kind="primary" onClick={() => save(g.id, { review_received_at: new Date().toISOString() })}>Review received</Button>}
          </div>
          {g.review_received_at && field("review_url", "Link to the review")}
        </Block>

        <Block C={C} title="Notes">{field("notes", "", { area: true })}</Block>

        <Block C={C} title="History">
          {[...(g.status_history || [])].reverse().map((h, i) => (
            <div key={i} style={{ fontSize: 13, color: C.text2, padding: "3px 0" }}>
              <span style={{ color: C.faint, ...NUM }}>{when(h.at)}</span> · {h.from ? `${statusLabel(h.from)} → ` : ""}<b style={{ color: C.text }}>{statusLabel(h.to)}</b>{h.by ? ` · ${String(h.by).split("@")[0]}` : ""}{h.why ? ` · ${h.why}` : ""}
            </div>
          ))}
        </Block>

        {rank(g.status) < rank("order_created") && !g.shopify_order_name && <Button C={C} onClick={() => remove(g)} style={{ marginTop: 6 }}>Delete gift</Button>}
      </div>
    </div>
  );
}

function AddGift({ C, everyone, camps, campaign, onClose, add }) {
  const [q, setQ] = useState("");
  const [person, setPerson] = useState(null);
  const [g, setG] = useState({ recipient_type: "friend_family", pack: "4-pack", campaign_id: campaign && campaign !== "all" ? campaign : null, country: "US", review_ask_ok: true, status: "need_address" });
  const done = useRef(false);
  const hits = useMemo(() => findPeople(q, everyone), [q, everyone]);
  const close = useCallback(async () => {
    if (done.current) return;
    done.current = true;
    if (person && String(g.name || "").trim()) {
      const st = hasAddress(g) ? "ready_to_order" : g.status;
      await add({ ...g, name: g.name.trim(), status: st, status_why: "Added on Gifts" });
    }
    onClose();
  }, [person, g, add, onClose]);
  useEffect(() => { const k = (e) => e.key === "Escape" && close(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  const pick = (p) => { setPerson(p); setG((x) => ({ ...x, ...linkPatch(p), review_ask_ok: reviewAskDefault(linkPatch(p).how_we_know_them) })); };
  const set = (k) => (e) => { const v = e.target.type === "checkbox" ? e.target.checked : e.target.value; setG((x) => ({ ...x, [k]: v, ...(k === "how_we_know_them" ? { review_ask_ok: reviewAskDefault(v) } : {}) })); };
  const inp = (k, label, ph = "") => (
    <label style={{ display: "block", marginBottom: 10, flex: 1, minWidth: 110 }}>
      <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>{label}</span>
      <input value={g[k] || ""} onChange={set(k)} placeholder={ph} aria-label={label} style={inputStyle(C)} />
    </label>
  );
  return (
    <div role="dialog" aria-label="Add gift" onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 61, display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: "6vh" }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="add-gift" style={{ width: "min(560px, 94vw)", maxHeight: "88vh", overflowY: "auto", background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 16, padding: "18px 20px 22px", boxShadow: C.shadowLoud }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: C.text, flex: 1 }}>Add gift</div>
          <button onClick={close} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        {!person ? (
          <>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 6 }}>Find the person</div>
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or email" aria-label="Find the person" style={inputStyle(C)} />
            <MoreInfo inline>Looks in Creators, the Press list, Retail accounts and everyone already on a gift, so the same person is never two records.</MoreInfo>
            <div style={{ marginTop: 10 }} data-testid="person-hits">
              {hits.map((p) => (
                <button key={p.kind + p.id} onClick={() => pick(p)} style={{ display: "flex", width: "100%", gap: 10, alignItems: "center", textAlign: "left", font: "inherit", padding: "9px 10px", border: `1px solid ${C.border}`, borderRadius: 10, background: C.card, marginBottom: 6, cursor: "pointer" }}>
                  <span style={{ flex: 1 }}>
                    <span style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: C.text }}>{p.name}</span>
                    <span style={{ display: "block", fontSize: 12.5, color: C.text2 }}>{[p.sub, p.email].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Pill C={C} tone={p.kind === "creator" ? "teal" : p.kind === "gift" ? "grey" : "gold"}>{KIND_LABEL[p.kind]}</Pill>
                </button>
              ))}
              {q.trim().length >= 2 && (
                <button onClick={() => { setPerson({ kind: "new" }); setG((x) => ({ ...x, name: /@/.test(q) ? "" : q.trim(), email: /@/.test(q) ? q.trim() : "" })); }}
                  style={{ display: "block", width: "100%", textAlign: "left", font: "inherit", fontSize: 14, fontWeight: 700, color: C.text, padding: "9px 10px", border: `1px dashed ${C.border}`, borderRadius: 10, background: "transparent", cursor: "pointer" }}>
                  + New person{hits.length ? " (none of these)" : ""}: {q.trim()}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 13.5, color: C.text2, marginBottom: 12 }}>
              {person.kind === "new" ? "New person." : `${KIND_LABEL[person.kind]}: ${person.name}. Their own card stays the record.`}
              {" "}<button onClick={() => setPerson(null)} style={{ font: "inherit", fontSize: 13, color: C.tealText, background: "none", border: "none", cursor: "pointer", padding: 0 }}>Change</button>
            </div>
            {inp("name", "Name")}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label style={{ display: "block", marginBottom: 10, flex: 1, minWidth: 150 }}>
                <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Type</span>
                <select value={g.recipient_type} onChange={set("recipient_type")} aria-label="Type" style={inputStyle(C)}>
                  {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {inp("how_we_know_them", "How we know them")}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{inp("email", "Email")}{inp("phone", "Phone")}</div>
            {inp("address1", "Street address")}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{inp("address2", "Apt / unit")}{inp("city", "City")}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{inp("state", "State")}{inp("zip", "ZIP")}{inp("country", "Country")}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <label style={{ display: "block", marginBottom: 10, flex: 1, minWidth: 150 }}>
                <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Campaign</span>
                <select value={g.campaign_id || ""} onChange={set("campaign_id")} aria-label="Campaign" style={inputStyle(C)}>
                  <option value="">No campaign</option>
                  {camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label style={{ display: "block", marginBottom: 10, flex: 1, minWidth: 110 }}>
                <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Pack</span>
                <select value={g.pack} onChange={set("pack")} aria-label="Pack" style={inputStyle(C)}>{PACKS.map((p) => <option key={p} value={p}>{p}</option>)}</select>
              </label>
            </div>
            {inp("gift_note", "Gift note (printed on the packing slip)")}
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14, color: C.text, marginBottom: 12, cursor: "pointer" }}>
              <input type="checkbox" checked={!!g.review_ask_ok} onChange={set("review_ask_ok")} /> OK to ask them for a review
            </label>
            {!hasAddress(g) && (
              <label style={{ display: "block", marginBottom: 12 }}>
                <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Start as</span>
                <select value={g.status} onChange={set("status")} aria-label="Start as" style={inputStyle(C)}>
                  <option value="need_address">Need address</option><option value="idea">Idea (nothing asked yet)</option>
                </select>
              </label>
            )}
            {!isUS(g) && <div style={{ fontSize: 13, color: C.text2, marginBottom: 10 }}>The site ships US only, and Canada means customs.</div>}
            <Button C={C} kind="primary" onClick={close} disabled={!String(g.name || "").trim()}>Add gift</Button>
          </>
        )}
      </div>
    </div>
  );
}

function Block({ C, title, tone: t, children }) {
  const k = tone(C, t);
  return (
    <div style={{ marginBottom: 16, ...(t ? { background: k.tint, border: `1px solid ${k.line}`, borderRadius: 10, padding: "10px 12px" } : {}) }}>
      {title && <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: t ? k.fg : C.faint, marginBottom: 6 }}>{title}</div>}
      <div style={{ fontSize: 14, color: C.text, lineHeight: 1.45 }}>{children}</div>
    </div>
  );
}
const inputStyle = (C) => ({ font: "inherit", fontSize: 14, padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, width: "100%", boxSizing: "border-box" });
