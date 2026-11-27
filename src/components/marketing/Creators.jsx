import { useCallback, useEffect, useMemo, useState } from "react";
import { Tile, TileRow, Pill, Button, Segmented, tone, NUM } from "../ui";
import { authFetch } from "../../lib/authFetch";
import SeedingCampaigns from "./SeedingCampaigns";
import {
  STAGES, STAGE, PIPELINE, GROUPS, VERDICT_TONE, COMMISSION_RATE, MEMBER_CODE,
  stageLabel, groupLabel, nameOf, handleOf, profileLink, shortNum, viewsText, daysSince,
  stagePatch, pickPatch, latestPitches, moneyBand, stageCounts, yourMove, claudeNext, inviteDm, emailOf, rosterFrom, inviteTemplate,
} from "../../lib/creators";
import { statusLabel as giftStatusLabel } from "../../lib/gifts";

const usd = (n) => `$${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const when = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const PITCH_LABEL = { drafted: "Invite drafted", sent: "Emailed", replied: "Replied" };

export default function Creators({ C, supabase }) {
  const [rows, setRows] = useState(null);
  const [pitches, setPitches] = useState([]);
  const [err, setErr] = useState("");
  const [me, setMe] = useState("");
  const [openId, setOpenId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [group, setGroup] = useState("");
  const [q, setQ] = useState("");
  const [showDropped, setShowDropped] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [gifts, setGifts] = useState([]);
  const [view, setView] = useState(() => { try { return localStorage.getItem("tenplus_creators_view") || "pipeline"; } catch { return "pipeline"; } });
  useEffect(() => { try { localStorage.setItem("tenplus_creators_view", view); } catch {  } }, [view]);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [cr, pp, tp, gf] = await Promise.all([
      supabase.from("creators").select("*").order("rank", { ascending: true, nullsFirst: false }),
      supabase.from("press_pitches").select("id,audience,pr_id,status,drafted_at,sent_at,reply_at,created_at,mailbox,subject").eq("audience", "creator"),
      supabase.from("outreach_templates").select("id,audience,name,status,updated_at,created_at").eq("audience", "creator"),
      supabase.from("gifts").select("id,name,email,creator_id,campaign_id,pack,status,status_at,shopify_order_name,ship_date,delivered_at,review_received_at"),
    ]);
    setGifts(gf?.error ? [] : gf?.data || []);
    setTemplates(tp?.data || []);
    if (cr.error) { setErr(/does not exist|schema cache/.test(cr.error.message) ? "The creators table isn't set up yet." : cr.error.message); setRows([]); return; }
    setErr("");
    setRows(cr.data || []);
    setPitches(pp.data || []);
  }, [supabase]);

  useEffect(() => {
    try { const id = localStorage.getItem("tenplus_creators_open"); if (id) { localStorage.removeItem("tenplus_creators_open"); setOpenId(id); setView("pipeline"); } } catch {  }
  }, []);
  useEffect(() => {
    if (!supabase) return;
    load();
    supabase.auth?.getUser?.().then(({ data }) => setMe(data?.user?.email || "")).catch(() => {});
    const ch = supabase.channel?.("creators_board")
      ?.on("postgres_changes", { event: "*", schema: "public", table: "creators" }, load)
      ?.on("postgres_changes", { event: "*", schema: "public", table: "press_pitches" }, load)
      ?.on("postgres_changes", { event: "*", schema: "public", table: "gifts" }, load)
      ?.subscribe();
    return () => { if (ch) supabase.removeChannel(ch); };
  }, [supabase, load]);

  const save = useCallback(async (id, patch) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { error } = await supabase.from("creators").update({ ...patch, updated_by: me || null }).eq("id", id);
    if (error) setErr(error.message);
    load();
  }, [supabase, me, load]);

  const move = useCallback(async (c, to, why = "") => {
    let patch;
    try { patch = stagePatch(c, to, { why, by: me }); } catch (e) { setErr(e.message); return; }
    if (patch) await save(c.id, patch);
  }, [save, me]);

  const draftInvite = useCallback(async (c) => {
    const tpl = inviteTemplate(templates);
    if (!tpl) { setErr("There's no creator email template yet — add one on Mail › Outreach › Creators › Templates."); return; }
    if (!window.confirm(`Make an invite email to ${nameOf(c)} (${emailOf(c)}) in your Gmail drafts, from “${tpl.name}”? Nothing is sent.`)) return;
    try {
      const r = await authFetch("/.netlify/functions/outreach-send", { method: "POST", body: JSON.stringify({ action: "draft_press", audience: "creator", template_id: tpl.id, pr_ids: [String(c.id)] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || `Drafting failed (${r.status})`);
      const skip = (j.skipped || [])[0];
      if (skip && !(j.drafted || []).length) throw new Error(skip.reason || "Not drafted");
      load();
    } catch (e) { setErr(String(e?.message || e)); }
  }, [templates, load]);

  const linkGifts = useCallback(async (c, ids) => {
    const { error } = await supabase.from("gifts").update({ creator_id: c.id, recipient_type: "creator", updated_by: me || null }).in("id", ids);
    if (error) setErr(error.message);
    load();
  }, [supabase, me, load]);

  const pi = useMemo(() => latestPitches(pitches), [pitches]);
  const list = rows || [];
  const money = useMemo(() => moneyBand(list), [list]);
  const counts = useMemo(() => stageCounts(list), [list]);
  const moves = useMemo(() => yourMove(list, pitches), [list, pitches]);
  const next = useMemo(() => claudeNext(list), [list]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return list.filter((c) => (!group || c.creator_group === group)
      && (!s || `${c.name || ""} ${c.handle || ""} ${c.city || ""} ${c.email || ""}`.toLowerCase().includes(s))
      && (!focus || focus.includes(c.id)));
  }, [list, group, q, focus]);
  const open = list.find((c) => c.id === openId) || null;

  if (rows === null) return <div style={{ color: C.faint, padding: 20 }}>Loading creators…</div>;
  const cols = PIPELINE.filter((k) => (k === "applied" ? counts.applied > 0 : k === "dropped" ? showDropped : true));

  return (
    <div>
      {err && <div style={{ background: C.roseTint, border: `1px solid ${C.roseLine}`, color: C.rose, borderRadius: 10, padding: "8px 12px", marginBottom: 12, fontSize: 14 }}>{err} <button onClick={() => setErr("")} style={{ border: "none", background: "none", color: C.rose, cursor: "pointer", fontWeight: 700 }}>✕</button></div>}

      <div style={{ marginBottom: 16 }}>
        <Segmented C={C} label="Creators view" value={view} onChange={setView} options={[{ value: "pipeline", label: "Pipeline" }, { value: "waves", label: "Kit waves" }]} />
      </div>
      {view === "waves" ? <SeedingCampaigns C={C} supabase={supabase} influencers={rosterFrom(list.filter((c) => c.stage !== "dropped"))} /> : (<>
      {}
      <TileRow min={200}>
        <Tile C={C} value={usd(money.sales)} label="Creator sales" sub={money.orders ? `${money.orders} order${money.orders === 1 ? "" : "s"} with a creator's code or link` : "No creator sales yet"} tone="teal" />
        <Tile C={C} value={usd(money.commission)} label="Commission owed" sub={`${Math.round(COMMISSION_RATE * 100)}% of creator sales (Collabs)`} />
        <Tile C={C} value={money.costPerSale == null ? "—" : usd(money.costPerSale)} label="Cost per sale" sub="Kits + commission ÷ orders" />
        <Tile C={C} value={usd(money.kitCost)} label="Kit cost to date" sub={money.kits ? `${money.kits} kit${money.kits === 1 ? "" : "s"} sent` : "No kits sent yet"} />
      </TileRow>

      {}
      <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, marginBottom: 20, overflow: "hidden" }}>
        <div style={{ padding: "12px 18px", display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", borderBottom: moves.length ? `1px solid ${C.border}` : "none" }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>Your move</div>
          {!moves.length && <div style={{ fontSize: 14, color: C.text2 }}>Nothing waiting on you.</div>}
          {next.length > 0 && <div style={{ fontSize: 13, color: C.faint, marginLeft: "auto" }}>Claude: {next.join(" · ")}</div>}
        </div>
        {moves.map((m, i) => {
          const k = tone(C, m.tone);
          const on = focus && m.ids.length === focus.length && m.ids.every((x) => focus.includes(x));
          return (
            <button key={m.key} onClick={() => (m.ids.length === 1 ? setOpenId(m.ids[0]) : setFocus(on ? null : m.ids))}
              style={{ display: "flex", width: "100%", textAlign: "left", gap: 12, alignItems: "center", padding: "11px 18px", border: "none", borderTop: i ? `1px solid ${C.border}` : "none", background: on ? C.inset : "transparent", cursor: "pointer", font: "inherit" }}>
              <span style={{ width: 10, height: 10, borderRadius: 99, background: k.dot, flex: "none" }} />
              <span style={{ flex: 1 }}>
                <span style={{ display: "block", fontSize: 15, fontWeight: 700, color: C.text }}>{m.title}</span>
                {m.sub && <span style={{ display: "block", fontSize: 13, color: C.text2 }}>{m.sub}</span>}
              </span>
              <span style={{ fontSize: 13, color: C.faint }}>{m.ids.length === 1 ? "Open ›" : on ? "Show all" : "Show them ›"}</span>
            </button>
          );
        })}
      </section>

      {}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, @handle, city" aria-label="Search creators"
          style={{ font: "inherit", fontSize: 14, padding: "8px 12px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, minWidth: 220 }} />
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group"
          style={{ font: "inherit", fontSize: 14, padding: "8px 10px", borderRadius: 10, border: `1px solid ${C.border}`, background: C.inputBg, color: C.text }}>
          <option value="">Every group</option>
          {Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label style={{ fontSize: 13.5, color: C.text2, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={showDropped} onChange={(e) => setShowDropped(e.target.checked)} /> Show Dropped ({counts.dropped})
        </label>
        {focus && <Button C={C} onClick={() => setFocus(null)} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>Showing {focus.length} · Show all</Button>}
      </div>

      {}
      <div style={{ display: "flex", gap: 12, overflowX: "auto", paddingBottom: 8, alignItems: "flex-start" }} data-testid="creator-pipeline">
        {cols.map((k) => {
          const xs = shown.filter((c) => c.stage === k);
          return (
            <div key={k} style={{ flex: "0 0 240px", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 14, padding: 10, minHeight: 120 }}>
              <div title={STAGE[k].blurb} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "2px 4px 8px" }}>
                <span style={{ fontSize: 14, fontWeight: 800, color: C.text }}>{STAGE[k].label}</span>
                <span style={{ fontSize: 13, color: C.faint, ...NUM }}>{counts[k]}</span>
              </div>
              {!xs.length && <div style={{ fontSize: 12.5, color: C.faint, padding: "4px 4px 8px" }}>{STAGE[k].blurb}</div>}
              {xs.map((c) => <CreatorTile key={c.id} C={C} c={c} pitch={pi[String(c.id)]} onOpen={() => setOpenId(c.id)} />)}
            </div>
          );
        })}
      </div>

      </>)}

      {open && <CreatorCard C={C} c={open} pitch={pi[String(open.id)]} me={me} onClose={() => setOpenId(null)} save={save} move={move} draftInvite={draftInvite} gifts={gifts} linkGifts={linkGifts} />}
    </div>
  );
}

function CreatorTile({ C, c, pitch, onOpen }) {
  const vt = tone(C, VERDICT_TONE[c.verdict] || "grey");
  return (
    <button onClick={onOpen} className="tv-lift" data-testid="creator-tile"
      style={{ display: "block", width: "100%", textAlign: "left", font: "inherit", background: C.card, border: `1px solid ${c.picked_at ? C.tealLine : C.border}`, borderRadius: 12, padding: "10px 12px", marginBottom: 8, cursor: "pointer" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span style={{ fontSize: 14.5, fontWeight: 800, color: C.text, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.rank ? `${c.rank}. ` : ""}{nameOf(c)}</span>
        {c.picked_at && c.stage === "shortlist" && <span title="Picked to invite" style={{ color: C.tealText, fontWeight: 800 }}>✓</span>}
      </div>
      <div style={{ fontSize: 12.5, color: C.text2, marginTop: 2 }}>{handleOf(c)}</div>
      <div style={{ fontSize: 12.5, color: C.faint, marginTop: 4, ...NUM }}>
        {[shortNum(c.followers) && `${shortNum(c.followers)} followers`, viewsText(c) && `${viewsText(c)} views`].filter(Boolean).join(" · ")}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        {c.verdict && <span style={{ fontSize: 11.5, fontWeight: 700, color: vt.fg, background: vt.tint, borderRadius: 99, padding: "1px 8px" }}>{c.kind === "community_host" ? "Community host" : c.verdict}</span>}
        {c.creator_group && <span style={{ fontSize: 11.5, color: C.text2, border: `1px solid ${C.border}`, borderRadius: 99, padding: "0 8px" }}>{groupLabel(c.creator_group)}</span>}
        {pitch && <span style={{ fontSize: 11.5, fontWeight: 700, color: pitch.status === "replied" ? C.goldText : C.tealText }}>{PITCH_LABEL[pitch.status] || pitch.status}</span>}
      </div>
    </button>
  );
}

function CreatorCard({ C, c, pitch, me, onClose, save, move, draftInvite, gifts = [], linkGifts }) {
  const kits = gifts.filter((g) => g.creator_id === c.id);
  const sameEmail = emailOf(c) ? gifts.filter((g) => !g.creator_id && g.email && g.email.toLowerCase() === emailOf(c).toLowerCase()) : [];
  const [drafting, setDrafting] = useState(false);
  const [to, setTo] = useState("");
  const [why, setWhy] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => { setTo(""); setWhy(""); setLink(""); }, [c.id]);
  const field = (k, label, opts = {}) => (
    <label style={{ display: "block", marginBottom: 10 }}>
      <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>{label}</span>
      {opts.area
        ? <textarea defaultValue={c[k] || ""} key={c.id + k + (c[k] || "")} rows={3} onBlur={(e) => e.target.value !== (c[k] || "") && save(c.id, { [k]: e.target.value.trim() || null })} style={inputStyle(C)} />
        : <input defaultValue={c[k] || ""} key={c.id + k + (c[k] || "")} placeholder={opts.ph || ""} onBlur={(e) => e.target.value !== (c[k] || "") && save(c.id, { [k]: e.target.value.trim() || null })} style={inputStyle(C)} />}
    </label>
  );
  const dm = inviteDm(c);
  const shortlisted = c.stage === "shortlist";
  const days = daysSince(c.stage_at);
  const addPost = () => {
    const u = link.trim();
    if (!/^https?:\/\//.test(u)) return;
    const posts = [...(c.posts || []).filter((p) => p.url !== u), { url: u, at: new Date().toISOString(), found_by: me || "Dylan" }];
    const early = ["shortlist", "contacted", "said_yes", "kit_sent"].includes(c.stage);
    save(c.id, { posts, ...(early ? { stage: "posted", stage_why: "Posted about TenPlus (link pasted)" } : {}) });
    setLink("");
  };

  return (
    <div role="dialog" aria-label={nameOf(c)} onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} data-testid="creator-card"
        style={{ width: "min(560px, 100%)", height: "100%", overflowY: "auto", background: C.modalBg, borderLeft: `1px solid ${C.border}`, padding: "20px 22px 40px", boxShadow: C.shadowLoud }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.text }}>{nameOf(c)}</div>
            <div style={{ fontSize: 14, color: C.text2, marginTop: 2 }}>
              {profileLink(c) ? <a href={profileLink(c)} target="_blank" rel="noreferrer" style={{ color: C.tealText }}>{handleOf(c)} ↗</a> : "No handle yet"}
              {c.city && !String(c.batch || "").startsWith(c.city) ? ` · ${c.city}` : ""}{c.batch ? ` · ${c.batch} list` : ""}
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, fontSize: 20, cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 16px" }}>
          <Pill C={C} tone={c.stage === "dropped" ? "grey" : "teal"} strong>{stageLabel(c.stage)}{days != null ? ` · ${days === 0 ? "today" : `${days}d`}` : ""}</Pill>
          {c.verdict && <Pill C={C} tone={VERDICT_TONE[c.verdict] || "grey"}>{c.kind === "community_host" ? "Community host" : c.verdict}</Pill>}
          <Pill C={C}>{groupLabel(c.creator_group)}</Pill>
          {c.picked_at && <Pill C={C} tone="teal">Picked {when(c.picked_at)}</Pill>}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 16 }}>
          {[["Followers", shortNum(c.followers) || "—"], ["Typical views", viewsText(c) || "—"], ["Sales", usd(c.sales_usd)]].map(([l, v]) => (
            <div key={l} style={{ background: C.inset, borderRadius: 10, padding: "8px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: C.text, ...NUM }}>{v}</div>
              <div style={{ fontSize: 12, color: C.faint }}>{l}</div>
            </div>
          ))}
        </div>

        {c.why_picked && <Block C={C} title="Why picked">{c.why_picked}</Block>}
        {c.check_note && <Block C={C} title="Check first" tone="amber">{c.check_note}</Block>}

        {}
        {shortlisted && (
          <Block C={C} title="Invite">
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <Button C={C} kind={c.picked_at ? "quiet" : "act"} onClick={() => save(c.id, pickPatch(!c.picked_at, me))}>{c.picked_at ? "Unpick" : "Pick to invite"}</Button>
              <Button C={C} onClick={() => { const w = window.prompt(`Why pass on ${nameOf(c)}?`); if (w && w.trim()) move(c, "dropped", w.trim()); }}>Pass</Button>
            </div>
            <div style={{ fontSize: 13.5, color: C.text2 }}>
              {!c.picked_at ? "Pick them first. Then you choose: email or DM." : "Picked. Invite them by email or DM below — your choice."}
            </div>
          </Block>
        )}
        {(c.picked_at && shortlisted) || c.stage === "contacted" ? (
          <>
            <Block C={C} title="Email">
              {!emailOf(c) ? <div style={{ fontSize: 13.5, color: C.text2 }}>No email on the card — add one under Contact, or DM them.</div>
                : pitch ? <div style={{ fontSize: 13.5, color: C.text2 }}>{PITCH_LABEL[pitch.status] || pitch.status} {when(pitch.reply_at || pitch.sent_at || pitch.drafted_at)}{pitch.status === "drafted" ? " — open your Gmail drafts, rewrite the line in brackets, then Send. Sending moves the card to Contacted." : ""}</div>
                : (
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <Button C={C} kind="primary" disabled={drafting} onClick={async () => { setDrafting(true); try { await draftInvite(c); } finally { setDrafting(false); } }}>{drafting ? "Drafting…" : "Draft invite email"}</Button>
                    <span style={{ fontSize: 13, color: C.faint }}>To {emailOf(c)} · goes to your Gmail drafts, nothing sends</span>
                  </div>
                )}
            </Block>
            <Block C={C} title="Or DM them">
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14, color: C.text, margin: "0 0 8px" }}>{dm}</pre>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button C={C} onClick={() => { navigator.clipboard?.writeText(dm).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}>{copied ? "Copied" : "Copy"}</Button>
                {profileLink(c) && <Button C={C} onClick={() => window.open(profileLink(c), "_blank", "noopener")}>Open Instagram ↗</Button>}
                {shortlisted && <Button C={C} kind="act" onClick={() => move(c, "contacted", "Invite DM sent")}>I sent the DM</Button>}
              </div>
            </Block>
          </>
        ) : null}

        {}
        <Block C={C} title="Move to">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Move to" style={{ ...inputStyle(C), width: "auto" }}>
              <option value="">Pick a stage…</option>
              {STAGES.filter((s) => s.key !== c.stage).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            {to && <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder={to === "dropped" ? "Why? (needed)" : "Why? (optional)"} style={{ ...inputStyle(C), flex: 1, minWidth: 160, width: "auto" }} />}
            {to && <Button C={C} kind="primary" disabled={to === "dropped" && !why.trim()} onClick={() => { move(c, to, why); setTo(""); setWhy(""); }}>Move</Button>}
          </div>
        </Block>

        {}
        <Block C={C} title="Contact">
          {field("email", "Email", { ph: "Only one they publish" })}
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Reach them by</span>
            <select value={c.reach_by || ""} onChange={(e) => save(c.id, { reach_by: e.target.value || null })} style={inputStyle(C)}>
              <option value="">Not set (email if there is one, else DM)</option>
              <option value="email">Email</option><option value="dm">Instagram DM</option><option value="both">Either</option>
            </select>
          </label>
          {field("phone", "Phone")}
          {field("address", "Shipping address", { area: true })}
        </Block>

        <Block C={C} title="Program">
          {field("discount_code", "Their discount code", { ph: `Members get ${MEMBER_CODE} (25%)` })}
          {field("collabs_link", "Their Collabs link")}
          <label style={{ display: "block", marginBottom: 10 }}>
            <span style={{ display: "block", fontSize: 12.5, color: C.faint, marginBottom: 3 }}>Group</span>
            <select value={c.creator_group || ""} onChange={(e) => save(c.id, { creator_group: e.target.value || null })} style={inputStyle(C)}>
              <option value="">No group yet</option>
              {Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </Block>

        <Block C={C} title="Kits">
          {kits.length ? kits.map((g) => (
            <div key={g.id} style={{ fontSize: 13.5, marginBottom: 4 }}>
              {g.pack} · <b>{giftStatusLabel(g.status)}</b>{g.shopify_order_name ? ` · ${g.shopify_order_name}` : ""}{g.ship_date ? ` · shipped ${when(g.ship_date)}` : ""}{g.review_received_at ? " · review in" : ""}
            </div>
          )) : <div style={{ fontSize: 13.5, color: C.faint }}>No kit or gift yet.</div>}
          {sameEmail.length > 0 && <Button C={C} onClick={() => linkGifts(c, sameEmail.map((g) => g.id))} style={{ marginTop: 6 }}>Link {sameEmail.length} gift{sameEmail.length === 1 ? "" : "s"} with this email</Button>}
          <div style={{ fontSize: 12.5, color: C.faint, marginTop: 4 }}>Every pack is tracked on Creators &amp; Press › Gifts.</div>
        </Block>

        <Block C={C} title="Posts">
          {(c.posts || []).length ? (c.posts || []).map((p) => (
            <div key={p.url} style={{ fontSize: 13.5, marginBottom: 4 }}><a href={p.url} target="_blank" rel="noreferrer" style={{ color: C.tealText }}>{p.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}</a> <span style={{ color: C.faint }}>· {when(p.at)}{p.found_by ? ` · ${p.found_by}` : ""}</span></div>
          )) : <div style={{ fontSize: 13.5, color: C.faint, marginBottom: 6 }}>No posts yet.</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a post link" style={{ ...inputStyle(C), flex: 1 }} onKeyDown={(e) => e.key === "Enter" && addPost()} />
            <Button C={C} onClick={addPost} disabled={!/^https?:\/\//.test(link.trim())}>Add</Button>
          </div>
        </Block>

        <Block C={C} title="Notes">{field("notes", "", { area: true })}</Block>

        <Block C={C} title="History">
          {[...(c.stage_history || [])].reverse().map((h, i) => (
            <div key={i} style={{ fontSize: 13, color: C.text2, padding: "3px 0" }}>
              <span style={{ color: C.faint, ...NUM }}>{when(h.at)}</span> · {h.from ? `${stageLabel(h.from)} → ` : ""}<b style={{ color: C.text }}>{stageLabel(h.to)}</b>{h.by ? ` · ${String(h.by).split("@")[0]}` : ""}{h.why ? ` · ${h.why}` : ""}
            </div>
          ))}
          {pitch && <div style={{ fontSize: 13, color: C.text2, padding: "3px 0" }}>Email: {PITCH_LABEL[pitch.status] || pitch.status} {when(pitch.reply_at || pitch.sent_at || pitch.drafted_at)}{pitch.mailbox ? ` · ${pitch.mailbox}'s Gmail` : ""}</div>}
        </Block>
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
