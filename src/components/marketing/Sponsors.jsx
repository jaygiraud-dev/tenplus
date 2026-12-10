import { useCallback, useEffect, useMemo, useState } from "react";
import { Tile, TileRow, Pill, Button, tone, NUM } from "../ui";
import MoreInfo from "../MoreInfo";
import { openApp } from "../../lib/appNav";
import { statusLabel } from "../../lib/gifts";
import {
  STAGES, stageLabel, stageTone, CASE_CANS, CAMPAIGN_NAME, isSponsorCampaign, SPONSOR_OPEN_KEY,
  addLine, editLine, toggleLine, removeLine, doneCount, addEvent, editEvent, removeEvent, sortEvents, nextEvent,
  codeOrders, dropsOf, dropCans, dropCost, dropRow, sponsorBand, screenBand, yourMove, stagePatch,
} from "../../lib/sponsors";

const usd = (n) => `$${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const when = (iso) => (iso ? new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
const today = () => new Date().toISOString().slice(0, 10);
const inputStyle = (C) => ({ font: "inherit", fontSize: 14, padding: "8px 10px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, width: "100%", boxSizing: "border-box" });
const small = { minHeight: 32, padding: "5px 12px", fontSize: 13 };

export default function Sponsors({ C, supabase }) {
  const [rows, setRows] = useState(null);
  const [gifts, setGifts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [camps, setCamps] = useState([]);
  const [err, setErr] = useState("");
  const [me, setMe] = useState("");
  const [openId, setOpenId] = useState(() => { try { const id = localStorage.getItem(SPONSOR_OPEN_KEY); localStorage.removeItem(SPONSOR_OPEN_KEY); return id || null; } catch { return null; } });
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [sp, gr, so, sc] = await Promise.all([
      supabase.from("sponsors").select("*").order("created_at", { ascending: true }),
      supabase.from("gifts").select("id,name,sponsor_id,sponsor_event,status,status_at,cost_product,cost_shipping,ship_date,delivered_at,shopify_order_name,gift_note,created_at").not("sponsor_id", "is", null),
      supabase.from("shopify_orders").select("id,name,created_at,subtotal_price,cancelled_at,test,discount_codes").neq("discount_codes", "{}"),
      supabase.from("seeding_campaigns").select("id,name,audience_type"),
    ]);
    if (sp.error) { setErr(/does not exist|schema cache/.test(sp.error.message) ? "The sponsors table isn't set up yet." : sp.error.message); setRows([]); return; }
    setErr("");
    setRows(sp.data || []);
    setGifts(gr.error ? [] : gr.data || []);
    setOrders(so.error ? [] : so.data || []);
    setCamps(sc.error ? [] : sc.data || []);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { supabase?.auth?.getUser?.().then(({ data }) => setMe(data?.user?.email || "")).catch(() => {}); }, [supabase]);
  useEffect(() => {
    if (!supabase?.channel) return undefined;
    const ch = supabase.channel("sponsors-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "sponsors" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "gifts" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  const save = useCallback(async (id, patch) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("sponsors").update({ ...patch, updated_by: me || null }).eq("id", id);
    if (error) setErr(error.message);
    load();
  }, [supabase, me, load]);
  const add = useCallback(async (s) => {
    const { data, error } = await supabase.from("sponsors").insert({ ...s, added_by: me || null, updated_by: me || null }).select("id").single();
    if (error) { setErr(error.message); return; }
    load(); setOpenId(data?.id || null);
  }, [supabase, me, load]);
  const campaignId = useMemo(() => camps.find((c) => c.audience_type === "gift" && c.name === CAMPAIGN_NAME)?.id || camps.find((c) => c.audience_type === "gift" && isSponsorCampaign(c))?.id || null, [camps]);
  const addDrop = useCallback(async (s, opts) => {
    let row;
    try { row = dropRow(s, { ...opts, campaignId, by: me }); } catch (e) { setErr(e.message); return false; }
    const { error } = await supabase.from("gifts").insert(row);
    if (error) { setErr(error.message); return false; }
    load(); return true;
  }, [supabase, me, campaignId, load]);

  const list = rows || [];
  const band = useMemo(() => screenBand(list, gifts, orders, today()), [list, gifts, orders]);
  const moves = useMemo(() => yourMove(list, gifts, today()), [list, gifts]);
  const open = list.find((s) => s.id === openId) || null;

  if (rows === null) return <div style={{ color: C.faint, padding: 20 }}>Loading sponsors…</div>;

  return (
    <div className="tv-enter">
      {err && <div role="alert" style={{ background: C.roseTint, border: `1px solid ${C.roseLine}`, color: C.rose, borderRadius: 10, padding: "8px 12px", marginBottom: 12, fontSize: 14 }}>{err} <button onClick={() => setErr("")} aria-label="Dismiss" style={{ border: "none", background: "none", color: C.rose, cursor: "pointer", fontWeight: 700 }}>✕</button></div>}

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <MoreInfo inline>People we back with product who give us something back: a logo on their trailer, cans handed out at their events, tags. Each product drop is a gift (Gifts makes the Shopify order); their code's orders come from Shopify.</MoreInfo>
        <div style={{ flex: 1 }} />
        <Button C={C} kind="primary" onClick={() => setAdding(true)}>+ Sponsor</Button>
      </div>

      <TileRow min={170}>
        <Tile C={C} value={band.live} label="Sponsors live" sub={`${band.total} on the list`} />
        <Tile C={C} value={usd(band.cost)} label="Product sent so far" tone="gold" sub="Cans + postage" />
        <Tile C={C} value={band.codeOrders} label="Orders on their codes" tone="teal" sub={`${usd(band.codeSales)} in sales`} />
        <Tile C={C} value={band.next ? when(band.next.start) : "—"} label="Next event" sub={band.next ? `${band.next.sponsor} · ${band.next.name}` : "None dated yet"} />
      </TileRow>

      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, margin: "20px 0", overflow: "hidden" }} data-testid="sponsor-moves">
        <div style={{ padding: "12px 18px", display: "flex", alignItems: "baseline", gap: 12, borderBottom: moves.length ? `1px solid ${C.border}` : "none" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>Your move</div>
          {!moves.length && <div style={{ fontSize: 14, color: C.text2 }}>Nothing waiting on you.</div>}
        </div>
        {moves.map((m, i) => (
          <button key={m.key} onClick={() => setOpenId(m.id)} style={{ display: "flex", width: "100%", textAlign: "left", gap: 12, alignItems: "center", padding: "11px 18px", border: "none", borderTop: i ? `1px solid ${C.border}` : "none", background: "transparent", cursor: "pointer", font: "inherit" }}>
            <span style={{ width: 10, height: 10, borderRadius: 99, background: tone(C, m.tone).dot, flex: "none" }} />
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 700, color: C.text }}>{m.title}</span>
              <span style={{ display: "block", fontSize: 13, color: C.text2 }}>{m.sub}</span>
            </span>
            <span style={{ fontSize: 13, color: C.faint }}>Open ›</span>
          </button>
        ))}
      </section>

      <div data-testid="sponsor-list" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
        {!list.length && <div style={{ padding: 18, color: C.text2, fontSize: 14 }}>No sponsors yet. + Sponsor to add one.</div>}
        {list.map((s, i) => {
          const b = sponsorBand(s, gifts, orders);
          const nx = nextEvent(s.events, today());
          return (
            <button key={s.id} onClick={() => setOpenId(s.id)} data-testid="sponsor-row"
              style={{ display: "grid", gridTemplateColumns: "minmax(170px, 2fr) 0.8fr 1fr 1.6fr 0.8fr 1fr", gap: 10, alignItems: "center", width: "100%", textAlign: "left", font: "inherit", fontSize: 14, color: C.text, background: "transparent", border: "none", borderTop: i ? `1px solid ${C.border}` : "none", padding: "12px 16px", cursor: "pointer" }}>
              <span style={{ overflow: "hidden" }}>
                <span style={{ display: "block", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
                {s.what_they_do && <span style={{ display: "block", fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.what_they_do}</span>}
              </span>
              <span><Pill C={C} tone={stageTone(s.stage)}>{stageLabel(s.stage)}</Pill></span>
              <span style={{ color: C.text2, ...NUM }}>{s.discount_code || "No code"}</span>
              <span style={{ color: C.text2 }}>{nx ? `${nx.name} · ${when(nx.start)}` : "No event dated"}</span>
              <span style={{ color: C.text2, ...NUM }}>{usd(b.cost)}</span>
              <span style={{ color: C.text2, ...NUM }}>{b.codeOrders} order{b.codeOrders === 1 ? "" : "s"} · {b.theyDone}/{b.theyOf} done</span>
            </button>
          );
        })}
      </div>

      {open && <SponsorCard C={C} s={open} gifts={gifts} orders={orders} me={me} onClose={() => setOpenId(null)} save={save} addDrop={addDrop} setErr={setErr} />}
      {adding && <AddSponsor C={C} onClose={() => setAdding(false)} add={add} />}
    </div>
  );
}

function AddSponsor({ C, onClose, add }) {
  const [name, setName] = useState("");
  const [what, setWhat] = useState("");
  const close = useCallback(() => { if (name.trim()) add({ name: name.trim(), what_they_do: what.trim() || null }); onClose(); }, [name, what, add, onClose]);
  useEffect(() => { const k = (e) => e.key === "Escape" && close(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  return (
    <div role="dialog" aria-label="New sponsor" onClick={close} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(440px, 92vw)", background: C.modalBg, border: `1px solid ${C.border}`, borderRadius: 14, padding: "18px 20px", boxShadow: C.shadowLoud }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <div style={{ flex: 1, fontSize: 18, fontWeight: 800, color: C.text }}>New sponsor</div>
          <button onClick={close} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        <label style={{ display: "block", marginBottom: 10 }}>
          <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && close()} style={inputStyle(C)} />
        </label>
        <label style={{ display: "block" }}>
          <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>What they do</span>
          <input value={what} onChange={(e) => setWhat(e.target.value)} onKeyDown={(e) => e.key === "Enter" && close()} placeholder="e.g. Land speed racer" style={inputStyle(C)} />
        </label>
      </div>
    </div>
  );
}

function SponsorCard({ C, s, gifts, orders, me, onClose, save, addDrop, setErr }) {
  const [to, setTo] = useState("");
  const [why, setWhy] = useState("");
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => { setTo(""); setWhy(""); }, [s.id]);
  const b = sponsorBand(s, gifts, orders);
  const drops = dropsOf(gifts, s.id).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const codeList = codeOrders(orders, s.discount_code).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  const events = sortEvents(s.events || []);
  const evName = Object.fromEntries(events.map((e) => [e.id, e.name]));

  const field = (k, label, opts = {}) => (
    <label style={{ display: "block", marginBottom: 10, ...(opts.half ? { flex: 1, minWidth: 110 } : {}) }}>
      <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>{label}</span>
      {opts.area
        ? <textarea defaultValue={s[k] || ""} key={s.id + k + (s[k] || "")} rows={opts.rows || 4} onBlur={(e) => e.target.value.trim() !== (s[k] || "") && save(s.id, { [k]: e.target.value.trim() || null })} style={inputStyle(C)} />
        : <input type={opts.type || "text"} defaultValue={s[k] ?? ""} key={s.id + k + (s[k] ?? "")} placeholder={opts.ph || ""} onBlur={(e) => { const v = opts.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value.trim() || null; if (v !== (s[k] ?? null)) save(s.id, { [k]: v }); }} style={inputStyle(C)} />}
    </label>
  );
  const doMove = () => {
    let p;
    try { p = stagePatch(s, to, { why, by: me }); } catch (e) { setErr(e.message); return; }
    if (p) save(s.id, p);
    setTo(""); setWhy("");
  };

  return (
    <div role="dialog" aria-label={s.name} onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="sponsor-card" style={{ width: "min(620px, 100%)", height: "100%", overflowY: "auto", background: C.modalBg, borderLeft: `1px solid ${C.border}`, padding: "20px 22px 40px", boxShadow: C.shadowLoud }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.text }}>{s.name}</div>
            <div style={{ fontSize: 14, color: C.text2, marginTop: 2 }}>{[s.what_they_do, s.instagram].filter(Boolean).join(" · ") || "Sponsor"}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 16px" }}>
          <Pill C={C} tone={stageTone(s.stage)} strong>{stageLabel(s.stage)} · {when(s.stage_at)}</Pill>
          {s.discount_code && <Pill C={C} tone="gold">{s.discount_code}{s.discount_pct ? ` · ${s.discount_pct}% off` : ""}</Pill>}
          {s.review_after && <Pill C={C}>Review {s.review_after}</Pill>}
        </div>

        {}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 18 }}>
          {[
            [usd(b.cost), "Product sent", `${b.cans} cans`],
            [b.codeOrders, "Code orders", usd(b.codeSales)],
            [`${b.theyDone}/${b.theyOf}`, "They've done", "of the deal"],
            [b.drops, "Drops", `${b.sent} sent`],
          ].map(([v, l, sub]) => (
            <div key={l} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ fontSize: 20, fontWeight: 800, color: C.text, ...NUM }}>{v}</div>
              <div style={{ fontSize: 12.5, color: C.text2 }}>{l}</div>
              <div style={{ fontSize: 12, color: C.faint }}>{sub}</div>
            </div>
          ))}
        </div>

        <Block C={C} title="Move to">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Move to" style={{ ...inputStyle(C), width: "auto" }}>
              <option value="">Pick a stage…</option>
              {STAGES.filter((x) => x.key !== s.stage).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
            {to && <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={to === "ended" ? "Why? (needed)" : "Why? (optional)"} style={{ ...inputStyle(C), flex: 1, minWidth: 140, width: "auto" }} />}
            {to && <Button C={C} kind="primary" disabled={to === "ended" && !why.trim()} onClick={doMove}>Move</Button>}
          </div>
        </Block>

        <Block C={C} title="The deal">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
            <Lines C={C} title="We give" list={s.we_give} onChange={(v) => save(s.id, { we_give: v })} ph="e.g. 2 cases before each event" />
            <Lines C={C} title={`${s.name.split(" ")[0]} gives`} list={s.they_give} onChange={(v) => save(s.id, { they_give: v })} ph="e.g. TenPlus decal on his trailer" />
          </div>
          <div style={{ marginTop: 10 }}>{field("review_after", "When we look again", { ph: "e.g. after his first 2 events" })}</div>
        </Block>

        <Block C={C} title="Their code">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {field("discount_code", "Code", { half: true, ph: "e.g. DOOLEY15" })}
            {field("discount_pct", "% off", { half: true, type: "number" })}
          </div>
          {!s.discount_code && <div style={{ fontSize: 13, color: C.faint }}>Make the code in Shopify (Discounts), then type it here to see its orders.</div>}
          {s.discount_code && !codeList.length && <div style={{ fontSize: 13, color: C.faint }}>No orders on {s.discount_code} yet.</div>}
          {codeList.slice(0, 8).map((o) => (
            <div key={o.id} style={{ display: "flex", gap: 10, fontSize: 14, padding: "4px 0", borderTop: `1px solid ${C.border}` }}>
              <span style={{ fontWeight: 700, minWidth: 70, ...NUM }}>{o.name}</span>
              <span style={{ color: C.text2, flex: 1 }}>{when(o.created_at)}</span>
              <span style={{ ...NUM }}>{usd(o.subtotal_price)}</span>
            </div>
          ))}
        </Block>

        <Block C={C} title="Events">
          <Events C={C} list={events} onChange={(v) => save(s.id, { events: v })} drops={drops} />
        </Block>

        <Block C={C} title="Product drops">
          <NewDrop C={C} s={s} events={events} addDrop={addDrop} />
          {!drops.length && <div style={{ fontSize: 13, color: C.faint, marginTop: 8 }}>No product sent yet.</div>}
          {drops.map((g) => (
            <div key={g.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, padding: "6px 0", borderTop: `1px solid ${C.border}`, marginTop: 6 }}>
              <span style={{ flex: 1 }}>
                <span style={{ display: "block", fontWeight: 700 }}>{dropCans(g)} cans{g.sponsor_event && evName[g.sponsor_event] ? ` · ${evName[g.sponsor_event]}` : ""}</span>
                <span style={{ display: "block", fontSize: 12.5, color: C.text2 }}>{statusLabel(g.status)}{g.shopify_order_name ? ` · ${g.shopify_order_name}` : ""}{g.ship_date ? ` · shipped ${when(g.ship_date)}` : ""}</span>
              </span>
              <span style={{ ...NUM, color: C.text2 }}>{usd(dropCost(g))}</span>
            </div>
          ))}
          {drops.length > 0 && <button onClick={() => openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "gifts" } })} style={{ font: "inherit", fontSize: 13, fontWeight: 700, color: C.tealText, background: "none", border: "none", padding: "6px 0 0", cursor: "pointer" }}>Order and track them on Gifts ›</button>}
        </Block>

        <Block C={C} title="Contact and ship to">
          {field("contact_name", "Contact")}
          {field("email", "Email")}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{field("phone", "Phone", { half: true })}{field("instagram", "Instagram", { half: true, ph: "@handle" })}</div>
          {field("address1", "Street address")}
          {field("address2", "Apt / unit")}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {field("city", "City", { half: true })}{field("state", "State", { half: true })}{field("zip", "ZIP", { half: true })}
          </div>
        </Block>

        <Block C={C} title="About">
          {field("name", "Name")}
          {field("what_they_do", "What they do")}
          {field("how_we_know_them", "How we know them")}
          {field("notes", "Notes", { area: true, rows: 6 })}
        </Block>

        <Block C={C} title="History">
          {(s.stage_history || []).slice().reverse().map((h, i) => (
            <div key={i} style={{ fontSize: 13, color: C.text2, padding: "2px 0" }}>{when(h.at)} · {h.from ? `${stageLabel(h.from)} → ` : ""}{stageLabel(h.to)}{h.by ? ` · ${h.by}` : ""}{h.why ? ` · ${h.why}` : ""}</div>
          ))}
        </Block>
      </div>
    </div>
  );
}

function Lines({ C, title, list = [], onChange, ph }) {
  const [t, setT] = useState("");
  const c = doneCount(list);
  const commit = () => { if (t.trim()) { onChange(addLine(list, t)); setT(""); } };
  return (
    <div data-testid="deal-lines">
      <div style={{ fontSize: 14, fontWeight: 800, color: C.text, marginBottom: 6 }}>{title} <span style={{ fontWeight: 600, color: C.faint, fontSize: 12.5 }}>{c.of ? `${c.done}/${c.of} done` : ""}</span></div>
      {(list || []).map((l) => (
        <div key={l.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
          <input type="checkbox" checked={!!l.done} onChange={() => onChange(toggleLine(list, l.id))} aria-label={`Done: ${l.text}`} style={{ marginTop: 9 }} />
          <input defaultValue={l.text} key={l.id + l.text} onBlur={(e) => e.target.value.trim() !== l.text && onChange(editLine(list, l.id, e.target.value))}
            style={{ ...inputStyle(C), padding: "6px 8px", textDecoration: l.done ? "line-through" : "none", color: l.done ? C.text2 : C.text }} />
          <button onClick={() => onChange(removeLine(list, l.id))} aria-label={`Remove ${l.text}`} style={{ border: "none", background: "none", color: C.faint, cursor: "pointer", fontSize: 15, paddingTop: 6 }}>✕</button>
        </div>
      ))}
      <input value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} onBlur={commit} placeholder={`+ ${ph}`} aria-label={`Add to ${title}`} style={{ ...inputStyle(C), padding: "6px 8px" }} />
    </div>
  );
}

function Events({ C, list, onChange, drops }) {
  const [ev, setEv] = useState({ name: "", place: "", start: "", end: "" });
  const commit = () => { if (ev.name.trim()) { onChange(addEvent(list, ev)); setEv({ name: "", place: "", start: "", end: "" }); } };
  const past = (e) => (e.end || e.start) && (e.end || e.start) < today();
  return (
    <div data-testid="sponsor-events">
      {list.map((e) => {
        const sent = drops.filter((g) => g.sponsor_event === e.id);
        return (
          <div key={e.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
            <input defaultValue={e.name} key={e.id + e.name} onBlur={(x) => x.target.value.trim() && x.target.value.trim() !== e.name && onChange(editEvent(list, e.id, { name: x.target.value.trim() }))} aria-label="Event" style={{ ...inputStyle(C), flex: 2, minWidth: 150, padding: "6px 8px", fontWeight: 700 }} />
            <input defaultValue={e.place} key={e.id + "p" + e.place} onBlur={(x) => x.target.value.trim() !== (e.place || "") && onChange(editEvent(list, e.id, { place: x.target.value.trim() }))} placeholder="Where" aria-label="Where" style={{ ...inputStyle(C), flex: 1.4, minWidth: 110, padding: "6px 8px" }} />
            <input type="date" value={e.start || ""} onChange={(x) => onChange(editEvent(list, e.id, { start: x.target.value }))} aria-label="Starts" style={{ ...inputStyle(C), width: "auto", padding: "6px 8px" }} />
            <input type="date" value={e.end || ""} onChange={(x) => onChange(editEvent(list, e.id, { end: x.target.value }))} aria-label="Ends" style={{ ...inputStyle(C), width: "auto", padding: "6px 8px" }} />
            <span style={{ fontSize: 12.5, color: sent.length ? C.tealText : C.faint }}>{sent.length ? `${sent.reduce((n, g) => n + dropCans(g), 0)} cans` : "No product yet"}</span>
            {past(e) && <label style={{ fontSize: 12.5, color: C.text2, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={!!e.checked_in} onChange={() => onChange(editEvent(list, e.id, { checked_in: !e.checked_in }))} />Checked in</label>}
            <button onClick={() => onChange(removeEvent(list, e.id))} aria-label={`Remove ${e.name}`} style={{ border: "none", background: "none", color: C.faint, cursor: "pointer", fontSize: 15 }}>✕</button>
          </div>
        );
      })}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        <input value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && commit()} placeholder="+ Event name" aria-label="New event" style={{ ...inputStyle(C), flex: 2, minWidth: 150, padding: "6px 8px" }} />
        <input value={ev.place} onChange={(e) => setEv({ ...ev, place: e.target.value })} placeholder="Where" style={{ ...inputStyle(C), flex: 1.4, minWidth: 110, padding: "6px 8px" }} />
        <input type="date" value={ev.start} onChange={(e) => setEv({ ...ev, start: e.target.value })} aria-label="New event starts" style={{ ...inputStyle(C), width: "auto", padding: "6px 8px" }} />
        <input type="date" value={ev.end} onChange={(e) => setEv({ ...ev, end: e.target.value })} aria-label="New event ends" style={{ ...inputStyle(C), width: "auto", padding: "6px 8px" }} />
        <Button C={C} disabled={!ev.name.trim()} onClick={commit} style={small}>Add</Button>
      </div>
    </div>
  );
}

function NewDrop({ C, s, events, addDrop }) {
  const [cases, setCases] = useState(2);
  const [eventId, setEventId] = useState("");
  const [ship, setShip] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm(`Add ${cases} case${cases === 1 ? "" : "s"} (${cases * CASE_CANS} cans) for ${s.name}? It goes on Gifts at Idea; nothing is ordered until you make the Shopify order.`)) return;
    setBusy(true);
    if (await addDrop(s, { cases, eventId, shipping: ship })) { setEventId(""); setShip(""); }
    setBusy(false);
  };
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }} data-testid="new-drop">
      <input type="number" min={1} value={cases} onChange={(e) => setCases(Math.max(1, Number(e.target.value) || 1))} aria-label="Cases" style={{ ...inputStyle(C), width: 70, padding: "6px 8px" }} />
      <span style={{ fontSize: 13, color: C.text2 }}>cases ({cases * CASE_CANS} cans) for</span>
      <select value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="For which event" style={{ ...inputStyle(C), width: "auto", padding: "6px 8px" }}>
        <option value="">no event in particular</option>
        {events.map((e) => <option key={e.id} value={e.id}>{e.name}{e.start ? ` · ${when(e.start)}` : ""}</option>)}
      </select>
      <input type="number" min={0} value={ship} onChange={(e) => setShip(e.target.value)} placeholder="Postage $" aria-label="Postage" style={{ ...inputStyle(C), width: 100, padding: "6px 8px" }} />
      <Button C={C} kind="act" disabled={busy} onClick={go} style={small}>+ Send product</Button>
    </div>
  );
}

function Block({ C, title, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      {title && <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: 0.4, textTransform: "uppercase", color: C.faint, marginBottom: 6 }}>{title}</div>}
      <div style={{ fontSize: 14, color: C.text, lineHeight: 1.45 }}>{children}</div>
    </div>
  );
}
