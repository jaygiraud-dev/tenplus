import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { authFetch } from "../../lib/authFetch";
import MoreInfo from "../MoreInfo";
import { Tile, TileRow, Segmented } from "../ui";
import SafeTiers from "./SafeTiers";
import { roundTiers, openTier } from "../../lib/safeTiers";
import { useProductionDate } from "../../lib/productionDateData";
import { useAutoSave, useCommitOnClose, onFocusLeave } from "../../lib/useAutoSave";
import { pingModelSync } from "../../lib/modelSync";
import { celebrate } from "../../lib/motion";
import { mintToken, deckUrl } from "../../lib/deckLinks";
import { STAGES, STAGE_ORDER, ACTIVE_STAGES, STATUSES, KINDS, stagePatch, nextStage, normEvents, investorsOf, roundRollup, eventAmount } from "../../lib/financing";
import {
  normConfig, RETIRED_CONFIG_KEYS, RUBRIC, RUBRIC_KEYS, fitScore, normBreakdown, outreachPriority, pipelineStage, effectiveStep,
  STEPS, ARCHETYPES, ARCHETYPE_LABEL, dedupeKey, isDoNotContact, investorRowFor, profileFromInvestor, newInvestorProfile,
  investorNameFields, investorSource, investorDealPatch, sequenceDue, BOARD_ROUND_KEY,
  parseLinkedInConnections, draftHolds, pausedByDiscard, TOUCH_KINDS, firstTouchesInWindow, LINKEDIN_PATH_STRENGTH,
  normTags, tidyText, readableText, apolloMatchBody, isCanadian,
} from "../../lib/raise";


const todayISO = () => new Date().toISOString().slice(0, 10);
const fmt$ = (n) => (n == null || n === "" || isNaN(n) ? "—" : "$" + Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 }));
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const FLAG_LABEL = {
  not_verified: "Not confirmed eligible",
  do_not_contact: "Do-not-contact", not_in_round: "Not in the round", no_recipient: "No email", low_score: "Under the score floor",
  blocked_claim: "Draft held — blocked claim", hendra_to_answer: "Hendra to answer", db_guard: "Refused by the database", stale_draft: "Unsent draft to delete",
  cap_reached: "Weekly cap reached", pending_draft: "Draft already waiting", no_warm_path: "No warm path",
  draft_deleted: "Draft deleted — your call", replied: "They wrote back", connector_replied: "Connector answered",
};
const TOUCH_STATUS = {
  drafting: "drafting", drafted: "in your drafts", rejected_by_check: "held for review", sent: "sent",
  replied: "answered", received: "they replied", discarded: "you deleted it",
};
const CASH_KINDS = Object.keys(KINDS).filter((k) => KINDS[k].cash && !KINDS[k].recurring && KINDS[k].account !== "due_to_shareholders");
const STATUS_COLOR = { idea: "#7A7A8A", in_discussion: "#E2F74B", committed: "#7B8CDE", closed: "#2F8F4E", lost: "#8A5A5A" };
const STAGE_COLOR = Object.fromEntries(STAGE_ORDER.map((st) => [st, STATUS_COLOR[STAGES[st].status]]));
const daysSince = (iso, today) => (iso ? Math.round((new Date(today + "T00:00:00") - new Date(String(iso).slice(0, 10) + "T00:00:00")) / 86400000) : null);
const readBoardRound = () => { try { return localStorage.getItem(BOARD_ROUND_KEY) || null; } catch { return null; } };

async function pageAll(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

export default function Raise({ C, supabase }) {
  const [tab, setTab] = useState("board");
  const production = useProductionDate(supabase);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const [cfgRaw, setCfgRaw] = useState({});
  const [prospects, setProspects] = useState([]);
  const [paths, setPaths] = useState([]);
  const [touches, setTouches] = useState([]);
  const [flags, setFlags] = useState([]);
  const [audit, setAudit] = useState([]);
  const [fin, setFin] = useState([]);
  const [deckLinks, setDeckLinks] = useState([]);
  const [conn, setConn] = useState({ count: 0, last: null });
  const [me, setMe] = useState(null);
  const [openInv, setOpenInv] = useState(null);
  const [openProspect, setOpenProspect] = useState(null);
  const [boardRound, setBoardRound] = useState(readBoardRound);
  const [busy, setBusy] = useState(null);
  const healing = useRef(false);
  const healed = useRef(new Set());

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const [cfgRow, pros, wps, tch, fl, au, ev, dl, cc, cl, user] = await Promise.all([
        supabase.from("raise_config").select("*").eq("id", 1).maybeSingle(),
        pageAll(() => supabase.from("raise_prospects").select("*").order("created_at")),
        pageAll(() => supabase.from("raise_warm_paths").select("*").order("created_at")),
        pageAll(() => supabase.from("raise_touches").select("*").order("created_at", { ascending: false })),
        supabase.from("raise_flags").select("*").order("created_at", { ascending: false }).limit(500),
        supabase.from("raise_audit").select("*").order("id", { ascending: false }).limit(300),
        supabase.from("financing_events").select("*").order("created_at"),
        supabase.from("deck_links").select("id,token,recipient,event_id,view_count,first_viewed_at,last_viewed_at,revoked,created_at").order("created_at", { ascending: false }),
        supabase.from("raise_connections").select("id", { count: "exact", head: true }),
        supabase.from("raise_connections").select("imported_at").order("imported_at", { ascending: false }).limit(1),
        supabase.auth.getUser(),
      ]);
      if (cfgRow.error) throw cfgRow.error;
      if (ev.error) throw ev.error;
      const finRows = ev.data || [];
      setCfgRaw(cfgRow.data?.config || {});
      setProspects(pros); setPaths(wps); setTouches(tch);
      setFlags(fl.data || []); setAudit(au.data || []); setFin(finRows);
      setDeckLinks(dl.error ? [] : dl.data || []);
      setConn({ count: cc.count || 0, last: cl.data?.[0]?.imported_at || null });
      setMe(user.data?.user || null);

      if (!healing.current) {
        healing.current = true;
        const roundIds = new Set(finRows.filter((e) => !e.parent_id && CASH_KINDS.includes(e.kind)).map((e) => e.id));
        const linked = new Set(pros.map((p) => p.event_id).filter(Boolean));
        const missing = finRows.filter((e) => e.parent_id && roundIds.has(e.parent_id) && !linked.has(e.id) && !healed.current.has(e.id) && String(e.counterparty || e.label || "").trim());
        const made = [], clashed = [];
        for (const e of missing) {
          const row = profileFromInvestor(e);
          const twin = pros.find((p) => !p.event_id && p.dedupe_key && p.dedupe_key === row.dedupe_key);
          const res = twin
            ? await supabase.from("raise_prospects").update({ event_id: e.id }).eq("id", twin.id).select().single()
            : await supabase.from("raise_prospects").insert(row).select().single();
          healed.current.add(e.id);
          if (res.error || !res.data) clashed.push(String(e.counterparty || e.label).trim()); else made.push(res.data);
        }
        healing.current = false;
        if (made.length) {
          setProspects((ps) => [...ps.filter((p) => !made.some((m) => m.id === p.id)), ...made]);
          setFin((f) => f.map((r) => { const m = made.find((x) => x.event_id === r.id); return m ? { ...r, ...investorNameFields(m, r) } : r; }));
        }
        if (clashed.length) setNote(`No profile could be made for ${clashed.join(", ")}: someone with the same name and firm is already in the raise. Rename one of them and refresh.`);
      }
    } catch (e) { setErr(e?.message || "Could not load the raise"); }
    setLoading(false);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const cfg = useMemo(() => normConfig(cfgRaw), [cfgRaw]);
  const myEmail = String(me?.email || "").toLowerCase();
  const isApprover = cfg.eligibility.approvers.length === 0 || cfg.eligibility.approvers.includes(myEmail);
  const events = useMemo(() => normEvents(fin), [fin]);
  const finById = useMemo(() => Object.fromEntries(fin.map((e) => [e.id, e])), [fin]);
  const round = fin.find((e) => e.id === cfg.round_event_id) || null;
  const rounds = fin.filter((e) => !e.parent_id && CASH_KINDS.includes(e.kind));
  const boardRoundId = rounds.some((r) => r.id === boardRound) ? boardRound : (round?.id || rounds[0]?.id || null);
  const pickBoardRound = (id) => { setBoardRound(id); try { localStorage.setItem(BOARD_ROUND_KEY, id); } catch {} };
  const inRound = (p) => !!p.event_id && !!finById[p.event_id]?.parent_id;
  const profileBy = useMemo(() => Object.fromEntries(prospects.filter((p) => p.event_id).map((p) => [p.event_id, p])), [prospects]);
  const outside = prospects.filter((p) => !inRound(p));
  const atTarget = (p) => inRound(p) && (finById[p.event_id]?.stage || "target") === "target";
  const leads = prospects.filter((p) => !inRound(p) || atTarget(p));
  const pathsBy = useMemo(() => { const m = {}; for (const w of paths) (m[w.prospect_id] ||= []).push(w); return m; }, [paths]);
  const touchesBy = useMemo(() => { const m = {}; for (const t of touches) (m[t.prospect_id] ||= []).push(t); return m; }, [touches]);
  const deckBy = useMemo(() => { const m = {}; for (const l of deckLinks) if (l.event_id) (m[l.event_id] ||= []).push(l); return m; }, [deckLinks]);
  const nameOf = useMemo(() => Object.fromEntries(prospects.map((p) => [p.id, p.name + (p.firm ? " · " + p.firm : "")])), [prospects]);
  const openFlags = flags.filter((f) => !f.dismissed_at);
  const today = todayISO();
  const nowIso = new Date().toISOString();
  const usedThisWeek = firstTouchesInWindow(touches, nowIso, cfg.outreach.cap_window_days);

  const fail = (e) => { setErr(e?.message || String(e)); return null; };
  const saveProspect = async (id, patch) => {
    const { data, error } = await supabase.from("raise_prospects").update(patch).eq("id", id).select().single();
    if (error) return fail(/raise_prospects_dedupe_idx|duplicate key/.test(error.message) ? "Someone with that name at that firm is already in the raise" : error);
    setProspects((ps) => ps.map((p) => (p.id === id ? data : p)));
    if (data.event_id && ("name" in patch || "firm" in patch)) setFin((f) => f.map((r) => (r.id === data.event_id ? { ...r, ...investorNameFields(data, r) } : r)));
    return data;
  };

  const onLookedUp = useCallback((row) => { if (row?.id) setProspects((ps) => ps.map((p) => (p.id === row.id ? row : p))); }, []);

  const saveDeal = async (id, v) => {
    const raw = finById[id];
    const patch = { ...investorDealPatch(v, raw, raw?.parent_id ? finById[raw.parent_id] : null), updated_at: new Date().toISOString() };
    const { error } = await supabase.from("financing_events").update(patch).eq("id", id);
    if (error) return fail(error);
    setFin((f) => f.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    pingModelSync();
    if (profileBy[id] && (patch.stage === "passed" || raw?.stage === "passed")) {
      const { data } = await supabase.from("raise_prospects").select("*").eq("event_id", id).maybeSingle();
      if (data) setProspects((ps) => ps.map((x) => (x.id === data.id ? data : x)));
    }
  };

  const setEligibility = async (p, status) => {
    const saved = await saveProspect(p.id, { eligibility_status: status });
    if (!saved || status !== "verified" || saved.event_id || !round) return;
    const { data: ev, error } = await supabase.from("financing_events").insert(investorRowFor(saved, round, today)).select().single();
    if (error) return fail(error);
    setFin((f) => [...f, ev]);
    await saveProspect(p.id, { event_id: ev.id });
    pingModelSync();
    setNote(`${p.name} is in ${round.label || "the round"} at Target — they stay in Prospects until the first email goes.`);
  };

  const addInvestor = async (roundRow, d) => {
    const prof = newInvestorProfile(d);
    if (!prof.name || !roundRow) return;
    const { data: p, error } = await supabase.from("raise_prospects").insert(prof).select().single();
    if (error) return fail(/dedupe|duplicate/.test(error.message) ? `${prof.name}${prof.firm ? " at " + prof.firm : ""} is already in the raise` : error);
    const { data: ev, error: e2 } = await supabase.from("financing_events").insert(investorRowFor(p, roundRow, today)).select().single();
    if (e2) { setProspects((ps) => [...ps, p]); return fail(e2); }
    const { data: linked, error: e3 } = await supabase.from("raise_prospects").update({ event_id: ev.id }).eq("id", p.id).select().single();
    setFin((f) => [...f, ev]);
    setProspects((ps) => [...ps, linked || p]);
    if (e3) fail(e3);
    pingModelSync();
    setOpenInv(ev.id);
  };
  const deleteInvestor = async (inv) => {
    const p = profileBy[inv.id];
    if (!window.confirm(`Remove ${inv.counterparty || "this investor"} from ${inv.round_label || "the round"} and the raise?\n\nTheir profile, warm paths, messages and flags go too.`)) return;
    if (p) {
      const { error } = await supabase.from("raise_prospects").delete().eq("id", p.id);
      if (error) return fail(error);
    }
    const { error } = await supabase.from("financing_events").delete().eq("id", inv.id);
    if (error) return fail(error);
    setFin((f) => f.filter((r) => r.id !== inv.id));
    if (p) { setProspects((ps) => ps.filter((x) => x.id !== p.id)); setPaths((w) => w.filter((x) => x.prospect_id !== p.id)); setTouches((t) => t.filter((x) => x.prospect_id !== p.id)); }
    if (openInv === inv.id) setOpenInv(null);
    pingModelSync();
  };
  const deleteProspect = async (p) => {
    if (!window.confirm(`Delete ${p.name} from the raise? Their warm paths, messages and flags go too.`)) return;
    const { error } = await supabase.from("raise_prospects").delete().eq("id", p.id);
    if (error) return fail(error);
    setProspects((ps) => ps.filter((x) => x.id !== p.id)); setPaths((w) => w.filter((x) => x.prospect_id !== p.id));
  };
  const addDeckLink = async (inv, p) => {
    const row = { token: mintToken(), recipient: `${p?.name || inv.counterparty || "Investor"}${p?.firm ? " — " + p.firm : ""}`, event_id: inv.id };
    const { data, error } = await supabase.from("deck_links").insert(row).select().single();
    if (error) return fail(error);
    setDeckLinks((l) => [data, ...l]);
  };

  const savePath = async (id, patch) => {
    const { data, error } = await supabase.from("raise_warm_paths").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single();
    if (error) return fail(error);
    setPaths((w) => w.map((x) => (x.id === id ? data : x)));
  };
  const addPath = async (prospect_id, d) => {
    const row = { prospect_id, connector_name: d.connector_name.trim(), connector_email: d.connector_email?.trim().toLowerCase() || null, relationship: d.relationship?.trim() || null, strength: Number(d.strength) || 3, source: "manual" };
    const { data, error } = await supabase.from("raise_warm_paths").insert(row).select().single();
    if (error) return fail(/duplicate|unique/.test(error.message) ? `${row.connector_name} is already a path to them` : error);
    setPaths((w) => [...w, data]);
  };
  const deletePath = async (id) => {
    const { error } = await supabase.from("raise_warm_paths").delete().eq("id", id);
    if (error) return fail(error);
    setPaths((w) => w.filter((x) => x.id !== id));
  };
  const dismissFlag = async (f) => {
    const patch = { dismissed_at: new Date().toISOString(), dismissed_by: myEmail || null };
    const { error } = await supabase.from("raise_flags").update(patch).eq("id", f.id);
    if (error) return fail(error);
    setFlags((fs) => fs.map((x) => (x.id === f.id ? { ...x, ...patch } : x)));
  };
  const saveConfig = async (next) => {
    const { error } = await supabase.from("raise_config").update({ config: next }).eq("id", 1);
    if (error) return fail(/settings are changed by Hendra/.test(error.message) ? "Only Hendra can change the raise settings" : error);
    setCfgRaw(next);
  };
  const openProspectAnywhere = (id) => {
    const p = prospects.find((x) => x.id === id);
    if (p && inRound(p) && !atTarget(p)) {
      try { localStorage.setItem("tenplus_raise_board_view", "list"); } catch {}
      pickBoardRound(finById[p.event_id].parent_id); setTab("board"); setOpenInv(p.event_id);
    }
    else { setTab("prospects"); setOpenProspect(id); }
  };

  const agent = async (action, payload = {}) => {
    const r = await authFetch("/.netlify/functions/raise-agent", { method: "POST", body: JSON.stringify({ action, job: "app", ...payload }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `raise-agent answered ${r.status}`);
    return j;
  };
  const syncGmail = async () => {
    setBusy("sync");
    try {
      const j = await agent("sync");
      const n = (xs, one, many) => (xs?.length ? `${xs.length} ${xs.length === 1 ? one : many}` : null);
      const bits = [n(j.sent, "sent", "sent"), n(j.discarded, "deleted", "deleted"), n(j.replies, "reply", "replies"), n(j.connector_replies, "connector answer", "connector answers"), n(j.nurture, "to nurture", "to nurture")].filter(Boolean);
      await load();
      setNote(`Gmail checked: ${bits.length ? bits.join(" · ") : "nothing new"}${j.waiting ? ` · ${j.waiting} draft${j.waiting === 1 ? "" : "s"} still waiting for you to send` : ""}.`);
    } catch (e) { fail(e); }
    setBusy(null);
  };
  const recheckDraft = async (t, subject, body) => {
    setBusy("recheck:" + t.id);
    try {
      const j = await agent("recheck", { touch_id: t.id, subject, body });
      await load();
      if (j.ok) setNote(`The draft to ${nameOf[t.prospect_id] || t.to_email} passed — it's in your Gmail drafts.`);
      else if (j.rejected) setNote(`Still held: ${[...new Set((j.blocked || []).map((b) => b.match))].join(", ")}.`);
      else fail((j.refused || []).map((x) => x.message).join("; ") || j.error || "Not drafted");
    } catch (e) { fail(e); }
    setBusy(null);
  };
  const releaseDraft = async (touch_id, decision) => {
    setBusy("release:" + touch_id);
    try {
      await agent("release", { touch_id, decision });
      await load();
      setNote(decision === "redraft" ? "The drafter will write it again when it's due." : "Skipped: they're marked do-not-contact.");
    } catch (e) { fail(e); }
    setBusy(null);
  };
  const saveHeld = async (id, patch) => {
    const { error } = await supabase.from("raise_touches").update(patch).eq("id", id).eq("status", "rejected_by_check");
    if (error) return fail(error);
    setTouches((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };
  const runFinder = async () => {
    setBusy("finder");
    try {
      const j = await agent("match_warm_paths");
      setNote(`Warm-path finder: ${j.paths_added} new path${j.paths_added === 1 ? "" : "s"}, ${j.direct_connections} direct connection${j.direct_connections === 1 ? "" : "s"} (${j.connections} matching connection${j.connections === 1 ? "" : "s"}).`);
      await load();
    } catch (e) { fail(e); }
    setBusy(null);
  };
  const importConnections = async (file) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseLinkedInConnections(Papa.parse(text, { skipEmptyLines: false }).data);
    if (!parsed.ok) return fail(parsed.error);
    if (!window.confirm(`Replace ${conn.count ? `your ${conn.count.toLocaleString()} saved connections` : "your connections"} with the ${parsed.connections.length.toLocaleString()} in ${file.name}?`)) return;
    setBusy("import");
    try {
      const del = await supabase.from("raise_connections").delete().not("id", "is", null);
      if (del.error) throw del.error;
      for (let i = 0; i < parsed.connections.length; i += 500) {
        const { error } = await supabase.from("raise_connections").insert(parsed.connections.slice(i, i + 500));
        if (error) throw error;
      }
      setConn({ count: parsed.connections.length, last: new Date().toISOString() });
    } catch (e) { fail(e); setBusy(null); return; }
    await runFinder();
  };

  const bP = { padding: "6px 14px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "5px 12px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const mono = { fontFamily: "'JetBrains Mono', monospace" };
  const card = { background: C.card, border: "1px solid " + C.border, borderRadius: 16, boxShadow: C.shadow, padding: 18, marginBottom: 16 };
  const head = (c) => ({ fontSize: 12, fontWeight: 700, color: c || C.muted, marginBottom: 10 });
  const lbl = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 };
  const S = { C, bP, bG, iS, mono, card, head, lbl };

  if (loading) return <div style={{ padding: 40, color: C.muted }}>Loading the raise…</div>;

  const raiseRound = round ? events.find((e) => e.id === round.id) : null;
  const raiseInvestors = raiseRound ? investorsOf(events, raiseRound.id) : [];
  const ru = raiseRound ? roundRollup(raiseRound, raiseInvestors) : null;
  const boardInvestors = boardRoundId ? investorsOf(events, boardRoundId).filter((e) => e.stage !== "target") : [];
  const verifiedIn = raiseInvestors.filter((e) => profileBy[e.id]?.eligibility_status === "verified").length;
  const scored = leads.filter((p) => p.fit_score != null);
  const avgFit = scored.length ? Math.round(scored.reduce((s, p) => s + p.fit_score, 0) / scored.length) : null;
  const Chip = ({ ok, children, title }) => (
    <span title={title} style={{ fontSize: 12, fontWeight: 700, padding: "3px 8px", borderRadius: 10, border: "1px solid " + (ok ? C.green + "88" : C.borderLight), color: ok ? C.green : C.muted }}>{children}</span>
  );
  const TABS = [["board", `Board · ${boardInvestors.length}`], ["prospects", `Prospects · ${leads.length}`], ["review", `Review queue${openFlags.length ? " · " + openFlags.length : ""}`], ["paths", `Warm paths · ${paths.length}`], ["settings", "Settings"], ["audit", "Audit"]];

  return (
    <LookupCtx.Provider value={onLookedUp}>
    <div style={{ padding: "16px 20px 60px", overflowY: "auto", margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em" }}>Raise</h1>
        <Chip ok={cfg.outreach.enabled} title="Drafts are created only when outreach is on (Settings), and only for investors you've confirmed eligible">Outreach {cfg.outreach.enabled ? "on" : "off"}</Chip>
        <Chip ok={cfg.issuer_confirmed}>{cfg.issuer}{cfg.issuer_confirmed ? " · issuer" : " · issuer unconfirmed"}</Chip>
        <Chip ok>{cfg.outreach.weekly_first_touch_cap == null ? `No cap · ${usedThisWeek} first touches this week` : `${usedThisWeek} / ${cfg.outreach.weekly_first_touch_cap} first touches this week`}</Chip>
        <div style={{ flex: 1 }} />
        <button onClick={syncGmail} disabled={!!busy} title="Read what you did with each draft — sent, deleted, answered — and move the sequence on" style={bG}>{busy === "sync" ? "Checking Gmail…" : "Check Gmail"}</button>
        <button onClick={load} style={bG}>↻ Refresh</button>
      </div>
      <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 12, maxWidth: 900 }}>
        {round && <>Raising: {round.label || "the round"} · {KINDS[round.kind]?.label || round.kind} · target {fmt$(round.expected_amount)} · close {round.expected_date || "—"}.</>}
        <MoreInfo inline>
        Every investor, in one place. The <b style={{ color: C.text }}>Board</b> is the round: each investor's deal (stage, amount, next step, <b style={{ color: C.text }}>Mark funded</b>) and the person (contact, fit, eligibility, warm paths, messages, deck links) in one drawer. <b style={{ color: C.text }}>Prospects</b> are the agent's list, waiting on your <b style={{ color: C.text }}>eligibility</b> call — confirming someone puts them on the Board at Target. The agent drafts outreach into Gmail for anyone at Target you've confirmed eligible, your own network included; <b style={{ color: C.text }}>you send everything</b>. The instrument, its terms and the accounting stay on Finance › Financing.
        </MoreInfo>
      </div>

      {err && <Banner C={C} color={C.red} onClose={() => setErr(null)}>{err}</Banner>}
      {note && <Banner C={C} color={C.green} onClose={() => setNote(null)}>{note}</Banner>}

      <TileRow min={200} style={{ marginBottom: 16 }}>
        <Tile C={C} value={raiseInvestors.filter((e) => e.stage !== "target").length} label={`Talking · ${round?.label || "the round"}`} onClick={() => setTab("board")}
          sub={ru ? `${fmt$(ru.fundedAmount)} funded · ${fmt$(ru.committedAmount)} committed · ${fmt$(ru.weighted)} weighted of ${fmt$(ru.target)}` : "No round set in Settings"} />
        <Tile C={C} tone="gold" value={ru ? fmt$(ru.fundedAmount) : "—"} label="Raised" onClick={() => setTab("board")}
          sub={ru?.target ? `of ${fmt$(ru.target)} · ${fmt$(ru.committedAmount)} committed` : "No target yet"} />
        <Tile C={C} value={leads.length} label="Prospects" onClick={() => setTab("prospects")}
          sub={`${leads.filter((p) => p.eligibility_status === "verified").length} confirmed eligible · avg fit ${avgFit ?? "—"}`} />
        <Tile C={C} tone={paths.length ? "teal" : undefined} value={paths.length} label="Warm paths" onClick={() => setTab("paths")}
          sub={`${paths.filter((w) => w.strength >= cfg.scoring.warm_path_min_strength && w.status !== "declined").length} at strength ${cfg.scoring.warm_path_min_strength}+ · ${prospects.filter((p) => p.direct_connection).length} direct`} />
        <Tile C={C} loud={openFlags.length > 0} tone={openFlags.length ? "rose" : "teal"} value={openFlags.length} label="Review queue" onClick={() => setTab("review")}
          sub={openFlags.length ? "Flags waiting on you" : "Nothing waiting"} />
      </TileRow>

      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid " + C.border, marginBottom: 12, flexWrap: "wrap" }}>
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ padding: "7px 12px", background: "none", border: "none", borderBottom: "2px solid " + (tab === k ? C.accent : "transparent"), color: tab === k ? C.text : C.muted, fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>{l}</button>
        ))}
      </div>

      {tab === "board" && (
        <Board S={S} production={production} cfg={cfg} rounds={rounds} raiseRoundId={round?.id || null} roundId={boardRoundId} onPickRound={pickBoardRound} events={events} finById={finById}
          profileBy={profileBy} pathsBy={pathsBy} touchesBy={touchesBy} deckBy={deckBy} today={today} nowIso={nowIso} isApprover={isApprover}
          open={openInv} setOpen={setOpenInv} onSaveDeal={saveDeal} onSaveProspect={saveProspect} onEligibility={setEligibility}
          onAdd={addInvestor} onDelete={deleteInvestor} onSavePath={savePath} onAddPath={addPath} onDeletePath={deletePath} onDeckLink={addDeckLink}
          busy={busy} onRelease={releaseDraft} />
      )}
      {tab === "prospects" && (
        <Pipeline S={S} cfg={cfg} prospects={leads} inRoundIds={new Set(leads.filter(inRound).map((p) => p.id))} pathsBy={pathsBy} touchesBy={touchesBy} round={round}
          today={today} isApprover={isApprover} open={openProspect} setOpen={setOpenProspect}
          onSave={saveProspect} onEligibility={setEligibility}
          onDelete={(p) => (inRound(p) ? deleteInvestor(events.find((e) => e.id === p.event_id) || finById[p.event_id]) : deleteProspect(p))}
          onAdd={round ? (d) => addInvestor(finById[round.id], d) : null}
          onContacted={(p) => { const ev = events.find((e) => e.id === p.event_id); if (ev) saveDeal(ev.id, stagePatch(ev, "contacted", today)); }}
          onSavePath={savePath} onAddPath={addPath} onDeletePath={deletePath} />
      )}
      {tab === "review" && <Review S={S} cfg={cfg} flags={flags} touches={touches} nameOf={nameOf} prospects={prospects} busy={busy} onDismiss={dismissFlag} onOpen={openProspectAnywhere}
        onRecheck={recheckDraft} onSaveHeld={saveHeld} onRelease={releaseDraft} />}
      {tab === "paths" && <Paths S={S} cfg={cfg} paths={paths} nameOf={nameOf} conn={conn} busy={busy} onImport={importConnections} onFind={runFinder} onSave={savePath} onDelete={deletePath} />}
      {tab === "settings" && <Settings S={S} cfgRaw={cfgRaw} cfg={cfg} rounds={rounds} isApprover={isApprover} myEmail={myEmail} onSave={saveConfig} />}
      {tab === "audit" && <Audit S={S} audit={audit} nameOf={nameOf} />}
    </div>
    </LookupCtx.Provider>
  );
}

function Banner({ C, color, children, onClose }) {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", border: "1px solid " + color + "66", background: color + "14", borderRadius: 6, padding: "8px 10px", marginBottom: 10, fontSize: 13.5 }}>
      <div style={{ flex: 1, color: C.text, lineHeight: 1.5 }}>{children}</div>
      <button onClick={onClose} title="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, padding: 0 }}>✕</button>
    </div>
  );
}
const fitColor = (C, n, min) => (n == null ? C.muted : n >= Math.max(75, min) ? C.green : n >= min ? C.yellow : C.muted);

function ListEditor({ S, values, onChange, placeholder, disabled }) {
  const { C, iS } = S;
  const [v, setV] = useState("");
  const add = () => { const t = v.trim(); if (t && !values.includes(t)) onChange([...values, t]); setV(""); };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
      {values.map((x) => (
        <span key={x} style={{ fontSize: 13, padding: "2px 4px 2px 8px", border: "1px solid " + C.borderLight, borderRadius: 10, display: "inline-flex", alignItems: "center", gap: 4 }}>
          {x}
          {!disabled && <button onClick={() => onChange(values.filter((y) => y !== x))} title="Remove" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, padding: "0 3px" }}>✕</button>}
        </span>
      ))}
      {!disabled && <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} onBlur={add} placeholder={placeholder} style={{ ...iS, minWidth: 200, flex: 1 }} />}
      {disabled && values.length === 0 && <span style={{ fontSize: 13, color: C.muted }}>none</span>}
    </div>
  );
}

const factLines = (t) => [...new Set(t.split("\n").map((x) => x.trim()).filter(Boolean))];
function FactsEditor({ S, values, onChange, placeholder, disabled }) {
  const { C, iS } = S;
  const [text, setText] = useState(values.join("\n"));
  useEffect(() => {
    if (factLines(text).join("\n") !== values.join("\n")) setText(values.join("\n"));
  }, [values.join("\n")]); // eslint-disable-line react-hooks/exhaustive-deps
  const long = factLines(text).filter((x) => x.length > 280).length;
  return (
    <div>
      <textarea disabled={disabled} value={text} placeholder={placeholder}
        onChange={(e) => { setText(e.target.value); onChange(factLines(e.target.value)); }}
        rows={Math.min(14, Math.max(4, values.length + 1))}
        style={{ ...iS, width: "100%", boxSizing: "border-box", resize: "vertical", minHeight: 90, lineHeight: 1.5, fontFamily: "inherit", fontSize: 14 }} />
      {long > 0 && <div style={{ fontSize: 12.5, color: C.yellow, marginTop: 4 }}>{long} fact{long > 1 ? "s are" : " is"} over 280 characters — only the first 280 are kept.</div>}
    </div>
  );
}

const BOARD_COLS = "14px 1.3fr 1fr 34px 118px 104px 1.4fr 112px 22px 22px";

function Board({ S, production, cfg, rounds, raiseRoundId, roundId, onPickRound, events, finById, profileBy, pathsBy, touchesBy, deckBy, today, nowIso, isApprover, open, setOpen, onSaveDeal, onSaveProspect, onEligibility, onAdd, onDelete, onSavePath, onAddPath, onDeletePath, onDeckLink, busy, onRelease }) {
  const { C, iS, lbl, card, head, mono } = S;
  const round = events.find((e) => e.id === roundId) || null;
  const all = round ? investorsOf(events, round.id) : [];
  const investors = all.filter((e) => e.stage !== "target");
  const ru = round ? roundRollup(round, all) : null;
  const [view, setView] = useState(() => { try { return localStorage.getItem("tenplus_raise_board_view") || "board"; } catch { return "board"; } });
  const pickView = (v) => { setView(v); try { localStorage.setItem("tenplus_raise_board_view", v); } catch {} };
  const tiers = round ? roundTiers(round) : [];
  const openT = tiers.length ? openTier(tiers, all, today) : null;
  const openRow = (e) => {
    pickView("list");
    setOpen(e.id);
    setTimeout(() => document.getElementById("inv-" + e.id)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  if (!rounds.length) return <div style={{ ...card, fontSize: 13.5, color: C.muted }}>No round to raise into yet. Add the round — its instrument, target and expected close — on Finance › Financing, then pick it in Settings.</div>;

  return (
    <>
      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ ...head(), marginBottom: 0 }}>Round</div>
          <select value={roundId || ""} onChange={(e) => onPickRound(e.target.value)} style={{ ...iS, fontWeight: 700 }}>
            {rounds.map((r) => <option key={r.id} value={r.id}>{(r.label || KINDS[r.kind]?.label || "Round") + (r.id === raiseRoundId ? " · this raise" : "")}</option>)}
          </select>
          {round && <span style={{ fontSize: 12.5, color: C.muted }}>{KINDS[round.kind]?.label} · target {fmt$(round.expected_amount)} · close {round.expected_date || "—"}</span>}
          <div style={{ flex: 1 }} />
          {ru && <span style={{ fontSize: 13, ...mono, color: ru.fundedAmount ? C.green : C.text }}>{fmt$(ru.fundedAmount)} <span style={{ color: C.muted, fontSize: 12 }}>funded · {fmt$(ru.committedAmount)} committed · {fmt$(ru.weighted)} weighted</span></span>}
        </div>
        <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5, marginTop: 8 }}>
          {round && round.id !== raiseRoundId && <>The agent works only {rounds.find((r) => r.id === raiseRoundId)?.label || "the round set in Settings"}; nobody here is drafted.</>}
          <MoreInfo inline>
          Only <b style={{ color: C.text }}>Docs &amp; wire</b> counts in the base-case forecast the Growth Engine and the Budget read; earlier stages weight in by probability. <b style={{ color: C.text }}>Mark funded</b> is the journal entry: the money lands on the round's balance-sheet account. The round's instrument and terms are on Finance › Financing.
          </MoreInfo>
        </div>
        {tiers.length > 0 && <SafeTiers S={S} round={round} investors={all} today={today} production={production} />}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0 10px", flexWrap: "wrap" }}>
        <Segmented C={C} label="Board view" value={view} onChange={pickView} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} />
        <span style={{ fontSize: 13, color: C.muted }}>{investors.length} contacted or further{ru ? ` · ${ru.funded} funded · ${ru.lost} lost` : ""} · not yet contacted are in Prospects</span>
      </div>
      {investors.length === 0 && <div style={{ ...card, fontSize: 13.5, color: C.muted }}>Nobody contacted yet. Everyone at Target is in Prospects; the first email sent moves them here.</div>}

      {view === "board" && <StageBoard S={S} investors={investors} today={today} onOpen={openRow}
        onAdvance={(e) => { const n = nextStage(e.stage); if (n) onSaveDeal(e.id, stagePatch(e, n, today)); }} />}

      {view === "list" && investors.length > 0 && <div style={card}>
        <div style={head()}>Investors · {investors.length}</div>
        {investors.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: BOARD_COLS, gap: 6, padding: "0 4px 4px", ...lbl }}>
            <span /><span>Investor</span><span>Firm / role</span><span title="Confirmed eligible">Elig.</span><span>Stage</span><span style={{ textAlign: "right" }}>Amount $</span><span>Next step</span><span>By</span><span /><span />
          </div>
        )}
        {investors.map((inv) => profileBy[inv.id]
          ? <InvestorLine key={inv.id} S={S} cfg={cfg} inv={inv} raw={finById[inv.id] || inv} p={profileBy[inv.id]} paths={pathsBy[profileBy[inv.id].id] || []} touches={touchesBy[profileBy[inv.id].id] || []}
              deck={deckBy[inv.id] || []} tiers={tiers} openT={openT} today={today} nowIso={nowIso} isApprover={isApprover} open={open === inv.id} onToggle={() => setOpen(open === inv.id ? null : inv.id)}
              onSaveDeal={onSaveDeal} onSaveProspect={onSaveProspect} onEligibility={onEligibility} onDelete={() => onDelete(inv)}
              onSavePath={onSavePath} onAddPath={onAddPath} onDeletePath={onDeletePath} onDeckLink={onDeckLink} busy={busy} onRelease={onRelease} />
          : <div key={inv.id} style={{ fontSize: 13, color: C.muted, padding: "6px 4px" }}>{inv.counterparty || inv.label || "Unnamed investor"} — making their profile…</div>)}
      </div>}
    </>
  );
}

function StageBoard({ S, investors, today, onOpen, onAdvance }) {
  const { C, card, head, bG, mono } = S;
  if (investors.length === 0) return null;
  const byStage = Object.fromEntries(STAGE_ORDER.map((st) => [st, []]));
  for (const e of investors) (byStage[e.stage] || byStage.contacted).push(e);
  const lostRows = [...byStage.passed, ...byStage.dropped];
  const cols = [...ACTIVE_STAGES.filter((st) => st !== "target").map((st) => ({ key: st, label: STAGES[st].label, rows: byStage[st], color: STAGE_COLOR[st], lost: false })),
    { key: "lost", label: "Passed / dropped", rows: lostRows, color: STATUS_COLOR.lost, lost: true }];
  const live = investors.filter((e) => STATUSES[e.status].forecast);
  const weighted = live.reduce((s, e) => s + eventAmount(e) * (e.status === "committed" ? 1 : e.probability_pct / 100), 0);
  const due = live.filter((e) => { const d = daysSince(e.next_step_date, today); return d != null && d >= 0; }).length;
  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <div style={head()}>Pipeline · {live.length} live</div>
        <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10 }}>
          <b style={{ ...mono, color: C.text }}>{fmt$(weighted)}</b> weighted · {lostRows.length} lost{due > 0 && <> · <b style={{ color: C.red }}>{due} next step{due === 1 ? "" : "s"} due</b></>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
        {cols.map((col) => {
          const total = col.rows.reduce((s, e) => s + eventAmount(e), 0);
          return (
            <div key={col.key} style={{ flex: "1 0 138px", minWidth: 138, background: C.bg, border: "1px solid " + C.border, borderTop: "3px solid " + col.color, borderRadius: 6, padding: 8, opacity: col.lost ? 0.7 : 1 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: col.color }}>{col.label}</span>
                <span style={{ fontSize: 12, color: C.muted, ...mono }}>{col.rows.length}</span>
              </div>
              <div style={{ fontSize: 13, ...mono, color: total ? C.text : C.muted, marginBottom: 6 }}>{total ? fmt$(total) : "—"}</div>
              {col.rows.map((e) => {
                const d = daysSince(e.next_step_date, today);
                const overdue = !col.lost && e.status !== "closed" && d != null && d >= 0;
                const canAdvance = !col.lost && nextStage(e.stage) && nextStage(e.stage) !== "funded";
                return (
                  <div key={e.id} onClick={() => onOpen(e)} title={e.next_step || ""}
                    style={{ border: "1px solid " + (overdue ? C.red + "88" : C.border), borderRadius: 4, padding: "6px 7px", marginBottom: 5, cursor: "pointer", background: C.card, fontSize: 12.5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <span style={{ fontWeight: 700, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.counterparty || e.label || "Investor"}</span>
                      {canAdvance && (
                        <button onClick={(ev) => { ev.stopPropagation(); onAdvance(e); }} title={"Move to " + STAGES[nextStage(e.stage)].label}
                          style={{ ...bG, padding: "0 5px", fontSize: 13, lineHeight: "16px" }}>›</button>
                      )}
                    </div>
                    {e.label && e.label !== e.counterparty && <div style={{ color: C.muted, fontSize: 12, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.label}</div>}
                    <div style={{ color: C.muted, fontSize: 12, marginTop: 2, ...mono }}>
                      {fmt$(eventAmount(e))}{!col.lost && e.status !== "closed" && e.status !== "committed" ? ` · ${e.probability_pct}%` : ""}
                    </div>
                    {(e.next_step || e.pass_reason) && (
                      <div style={{ color: overdue ? C.red : C.muted, fontSize: 12, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {col.lost ? e.pass_reason : `→ ${e.next_step}${e.next_step_date ? " · " + e.next_step_date.slice(5) : ""}`}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InvestorLine({ S, cfg, inv, raw, p, paths, touches, deck, tiers = [], openT, today, nowIso, isApprover, open, onToggle, onSaveDeal, onSaveProspect, onEligibility, onDelete, onSavePath, onAddPath, onDeletePath, onDeckLink, busy, onRelease }) {
  const { C, iS, bG, bP, lbl, mono } = S;
  const init = () => ({ ...raw, stage: inv.stage, status: inv.status });
  const [d, setD] = useState(init);
  useEffect(() => { setD(init()); }, [inv.id]);
  useEffect(() => {
    setD((x) => (x.stage === inv.stage ? x : { ...x, stage: inv.stage, status: inv.status, probability_pct: inv.probability_pct, stage_changed_at: inv.stage_changed_at, closed_date: inv.closed_date, actual_amount: inv.actual_amount }));
  }, [inv.stage]);
  useEffect(() => { setD((x) => (x.last_contact === raw.last_contact ? x : { ...x, last_contact: raw.last_contact })); }, [raw.last_contact]);
  const deal = useAutoSave(d, (v) => onSaveDeal(inv.id, v), { delay: 600 });
  const prof = useProfileDraft(p, onSaveProspect);
  const set = (patch) => setD((x) => ({ ...x, ...patch }));
  const setStage = (st) => set(stagePatch(d, st, today));
  const stage = STAGES[d.stage] || STAGES.target;
  const status = stage.status;
  const lost = status === "lost", funded = status === "closed";
  const color = STAGE_COLOR[d.stage] || STATUS_COLOR.idea;
  const inStage = daysSince(d.stage_changed_at, today);
  const nextDue = daysSince(d.next_step_date, today);
  const overdue = !lost && !funded && nextDue != null && nextDue >= 0;
  const nxt = nextStage(d.stage);
  const amount = funded ? (d.actual_amount ?? d.expected_amount) : d.expected_amount;
  const cell = { ...iS, width: "100%", padding: "4px 6px", fontSize: 13 };
  const elig = p.eligibility_status;
  const agentLive = cfg.outreach.enabled && elig === "verified" && ["target", "contacted"].includes(d.stage);
  const due = agentLive ? sequenceDue(p, touches, paths, cfg, nowIso) : null;
  const nextPlaceholder = due ? `agent: ${TOUCH_KINDS[due.kind].label.toLowerCase()}${due.due_at > nowIso ? " " + shortDate(due.due_at) : ""}` : "next step";
  const removing = () => { deal.cancel(); prof.auto.cancel(); onDelete(); };
  const opens = deck.reduce((n, l) => n + (l.view_count || 0), 0);
  const lastOpen = deck.map((l) => l.last_viewed_at).filter(Boolean).sort().at(-1);
  const pausedOn = pausedByDiscard(p, touches) ? touches.filter((t) => t.status === "discarded" && !t.released_at && TOUCH_KINDS[t.kind]?.cold).at(-1) : null;

  return (
    <div id={"inv-" + inv.id} style={{ border: "1px solid " + (open ? color + "88" : overdue ? C.red + "66" : C.border), borderRadius: 5, marginBottom: 4, background: C.bg, opacity: lost ? 0.65 : 1 }}>
      <div style={{ display: "grid", gridTemplateColumns: BOARD_COLS, gap: 6, alignItems: "center", padding: "5px 4px" }}>
        <span onClick={onToggle} style={{ fontSize: 12, opacity: 0.7, transform: open ? "none" : "rotate(-90deg)", display: "inline-block", cursor: "pointer" }}>▼</span>
        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          <input value={prof.d.name || ""} onChange={(e) => prof.set({ name: e.target.value })} placeholder="name" style={{ ...cell, fontWeight: 700 }} />
          {p.direct_connection && <span title="Your direct LinkedIn connection" style={{ fontSize: 12, color: C.blue, fontWeight: 700 }}>1°</span>}
          {p.sourced_by === "agent" && <span title="Sourced by the agent" style={{ fontSize: 12, color: C.muted }}>AI</span>}
          {opens > 0 && <span title={`Deck opened ${opens} time${opens === 1 ? "" : "s"}${lastOpen ? ", last " + shortDate(lastOpen) : ""}`} style={{ fontSize: 12, color: C.green, fontWeight: 700, whiteSpace: "nowrap" }}>deck {opens}×</span>}
          {pausedOn && <span title="You deleted the last draft — Redraft or Skip in the drawer" style={{ fontSize: 12, color: C.yellow, fontWeight: 700 }}>paused</span>}
        </div>
        <input value={prof.d.firm || ""} onChange={(e) => prof.set({ firm: e.target.value })} placeholder={!p.firm && raw.label ? raw.label : "firm"} title={!p.firm && raw.label ? `No firm — "${raw.label}" is a note on the investor row` : ""} style={cell} />
        <span title={elig === "verified" ? "Confirmed eligible" : elig === "ineligible" ? "Not eligible" : "Not confirmed eligible — the agent drafts nothing for them"}
          style={{ fontSize: 12.5, fontWeight: 700, textAlign: "center", color: elig === "verified" ? C.green : elig === "ineligible" ? C.red : C.muted }}>{elig === "verified" ? "✓" : elig === "ineligible" ? "no" : "—"}</span>
        <select value={d.stage} onChange={(e) => setStage(e.target.value)} style={{ ...cell, color, fontWeight: 700 }}>
          {STAGE_ORDER.map((st) => <option key={st} value={st}>{STAGES[st].label}</option>)}
        </select>
        {funded
          ? <input type="number" value={d.actual_amount ?? ""} onChange={(e) => set({ actual_amount: e.target.value === "" ? null : Number(e.target.value) })} title="Actual amount funded" style={{ ...cell, textAlign: "right", ...mono, color: C.green }} />
          : <input type="number" value={d.expected_amount ?? ""} onChange={(e) => set({ expected_amount: e.target.value === "" ? null : Number(e.target.value) })} placeholder="0" style={{ ...cell, textAlign: "right", ...mono }} />}
        {lost
          ? <input value={d.pass_reason || ""} onChange={(e) => set({ pass_reason: e.target.value })} placeholder={d.stage === "passed" ? "why they passed" : "why we dropped it"} style={cell} />
          : funded
          ? <span style={{ fontSize: 12.5, color: C.green }}>Funded {d.closed_date || ""}</span>
          : <input value={d.next_step || ""} onChange={(e) => set({ next_step: e.target.value })} placeholder={nextPlaceholder} style={{ ...cell, ...(overdue ? { color: C.red } : {}) }} />}
        {lost || funded
          ? <span />
          : <input type="date" value={d.next_step_date || ""} onChange={(e) => set({ next_step_date: e.target.value || null })} style={{ ...cell, ...(overdue ? { borderColor: C.red + "99", color: C.red } : {}) }} />}
        {nxt && nxt !== "funded" && !lost
          ? <button onClick={() => setStage(nxt)} title={"Move to " + STAGES[nxt].label} style={{ ...bG, padding: "2px 0", width: 22, fontSize: 13.5 }}>›</button>
          : <span />}
        <button onClick={removing} title="Remove from the round and the raise" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, opacity: 0.45, padding: 0 }}>✕</button>
      </div>

      {open && (
        <div style={{ padding: "6px 10px 12px 24px", borderTop: "1px solid " + C.border }}>
          <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.5, marginBottom: 8 }}>
            <b style={{ color }}>{stage.label}:</b>{inStage != null && !funded ? ` In this stage ${inStage} day${inStage === 1 ? "" : "s"}.` : ""}
            {!funded && !lost && status !== "committed" ? ` Weighted at ${d.probability_pct ?? 0}% in the pipeline.` : ""}
            {d.stage === "passed" && " A pass blocks contact for 12 months."}
            {stage.help && <MoreInfo inline>{stage.help}</MoreInfo>}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ minWidth: 160 }}><div style={lbl}>Source</div><div style={{ fontSize: 13.5, padding: "5px 0" }} title="The warm path that made the intro, else who added them">{investorSource(p, raw, paths)}</div></div>
            <div><div style={lbl}>Last contact</div><input type="date" value={d.last_contact || ""} onChange={(e) => set({ last_contact: e.target.value || null })} title="Set by every message sent or received; type a call or meeting here" style={iS} /></div>
            <div><div style={lbl}>Expected {funded ? "(was)" : "close"}</div><input type="date" value={d.expected_date || ""} onChange={(e) => set({ expected_date: e.target.value || null })} title={"Blank follows " + (inv.tier_name ? "their tier's close-by" : "the round") + ": " + (inv.expected_date || "no date")} style={iS} /></div>
            {tiers.length > 0 && (
              <div><div style={lbl}>Tier</div>
                <select value={d.tier ?? ""} onChange={(e) => set({ tier: e.target.value === "" ? null : Number(e.target.value) })} title="The step of the round they signed in — it sets their cap, discount and MFN" style={{ ...iS, ...(d.tier ? {} : { color: C.muted }) }}>
                  <option value="">{openT ? `not set · open now: ${openT.n}. ${openT.name}` : "not set"}</option>
                  {tiers.map((t) => <option key={t.n} value={t.n}>{t.n}. {t.name} · {t.valuation_cap ? "$" + (t.valuation_cap / 1e6).toFixed(1) + "M cap" : "no cap"} · {t.discount_pct ?? 0}%{t.mfn ? " · MFN" : ""}</option>)}
                </select>
              </div>
            )}
            {!funded && !lost && status !== "committed" && (
              <div><div style={lbl}>Probability %</div><input type="number" min="0" max="100" value={d.probability_pct ?? 0} onChange={(e) => set({ probability_pct: Number(e.target.value) })} style={{ ...iS, width: 80, textAlign: "right", ...mono }} /></div>
            )}
            {funded && <div><div style={lbl}>Funded on</div><input type="date" value={d.closed_date || ""} onChange={(e) => set({ closed_date: e.target.value || null })} style={iS} /></div>}
          </div>
          {!funded && !lost && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10 }}>
              <button onClick={(e) => { celebrate(e.currentTarget); setStage("funded"); }} style={bP} title="Their money landed. This is the journal entry — it posts to the balance sheet and the cash flow statement.">Mark funded — cash landed</button>
              <span style={{ fontSize: 12, color: C.muted }}>{fmt$(amount)} on {inv.tier_name ? `${inv.round_label || "the round"}'s ${inv.tier_name} tier — ${inv.terms?.valuation_cap ? "$" + (inv.terms.valuation_cap / 1e6).toFixed(1) + "M cap" : "no cap"}, ${inv.terms?.discount_pct ?? 0}% discount${inv.terms?.mfn ? ", MFN" : ""}` : tiers.length ? `${inv.round_label || "the round"} — set their tier` : `${inv.round_label || "this round"}'s terms`}.</span>
            </div>
          )}

          {pausedOn && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 10, padding: "6px 8px", border: "1px solid " + C.yellow + "66", borderRadius: 4, fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 220 }}>Paused — you deleted the {TOUCH_KINDS[pausedOn.kind]?.label.toLowerCase()} to {p.name}. The drafter waits for your call.</span>
              <button onClick={() => onRelease(pausedOn.id, "redraft")} disabled={!!busy} style={bG}>Redraft</button>
              <button onClick={() => onRelease(pausedOn.id, "skip")} disabled={!!busy} style={bG}>Skip them</button>
            </div>
          )}

          <div style={{ borderTop: "1px solid " + C.border, marginTop: 12, paddingTop: 10 }}>
            <div style={lbl}>Eligibility<MoreInfo inline>— your call; the agent drafts nothing for anyone unconfirmed</MoreInfo></div>
            <div style={{ maxWidth: 440 }}><EligibilityPicker S={S} p={p} isApprover={isApprover} onEligibility={onEligibility} /></div>
            <ProfilePanel S={S} cfg={cfg} p={p} prof={prof} paths={paths} touches={touches} today={today} showJurisdiction
              onSavePath={onSavePath} onAddPath={onAddPath} onDeletePath={onDeletePath} />
            <DeckLinks S={S} links={deck} onAdd={() => onDeckLink(inv, p)} />
          </div>
        </div>
      )}
    </div>
  );
}

function DeckLinks({ S, links, onAdd }) {
  const { C, lbl, bG, mono } = S;
  const [copied, setCopied] = useState(null);
  const copy = (t) => {
    navigator.clipboard?.writeText(deckUrl(t));
    setCopied(t);
    setTimeout(() => setCopied((x) => (x === t ? null : x)), 1600);
  };
  return (
    <div style={{ marginTop: 10 }}>
      <div style={lbl}>Deck links<MoreInfo inline>— each one counts its own opens</MoreInfo></div>
      {links.map((l) => (
        <div key={l.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, padding: "2px 0", opacity: l.revoked ? 0.55 : 1 }}>
          <span style={{ fontWeight: 700 }}>{l.recipient}</span>
          <span style={{ color: l.view_count ? C.green : C.muted, ...mono }}>{l.view_count ? `${l.view_count} open${l.view_count === 1 ? "" : "s"} · last ${shortDate(l.last_viewed_at)}` : "not opened yet"}</span>
          {l.revoked && <span style={{ color: C.muted }}>revoked</span>}
          {!l.revoked && <button onClick={() => copy(l.token)} style={{ ...bG, padding: "1px 8px", fontSize: 12 }}>{copied === l.token ? "Copied" : "Copy link"}</button>}
        </div>
      ))}
      <button onClick={onAdd} style={{ ...bG, marginTop: 4 }}>+ Deck link</button>
    </div>
  );
}

const FILTERS = {
  all: ["All", () => true],
  agent: ["From the agent", (p) => p.sourced_by === "agent"],
  mine: ["Your network", (p) => p.sourced_by !== "agent"],
  decide: ["Needs your eligibility call", (p) => p.eligibility_status === "unverified"],
  dnc: ["Do-not-contact", (p, today) => isDoNotContact(p, today)],
};

function Pipeline({ S, cfg, prospects, inRoundIds, pathsBy, touchesBy, round, today, isApprover, open, setOpen, onSave, onEligibility, onDelete, onAdd, onContacted, onSavePath, onAddPath, onDeletePath }) {
  const { C, iS, lbl, card } = S;
  const empty = { name: "", firm: "", email: "", jurisdiction: "" };
  const [draft, setDraft] = useState(empty);
  const commit = () => { if (draft.name.trim() && onAdd) { onAdd(draft); setDraft(empty); } };
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const tags = useMemo(() => [...new Set(prospects.flatMap((p) => p.tags || []))].sort(), [prospects]);
  const byFilter = (p) => (filter.startsWith("tag:") ? (p.tags || []).includes(filter.slice(4)) : (FILTERS[filter] || FILTERS.all)[1](p, today));
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return prospects
      .filter(byFilter)
      .filter((p) => !needle || [p.name, p.firm, p.why_tenplus, p.jurisdiction, ...(p.tags || [])].some((s) => String(s || "").toLowerCase().includes(needle)))
      .map((p) => ({ p, prio: outreachPriority(p, pathsBy[p.id], cfg) }))
      .sort((a, b) => b.prio - a.prio || a.p.name.localeCompare(b.p.name));
  }, [prospects, filter, q, pathsBy, cfg, today]);
  const onLookedUp = useContext(LookupCtx);
  const [run, setRun] = useState(null);
  const due = prospects.filter((p) => needsLookup(p, today));
  const findAll = async () => {
    if (!due.length || run?.busy) return;
    if (!window.confirm(`Look up ${due.length} email${due.length === 1 ? "" : "s"} in Apollo? Each one uses an Apollo credit. Only verified addresses are saved.`)) return;
    const tally = { busy: true, done: 0, total: due.length, found: 0, none: 0, error: null };
    setRun({ ...tally });
    for (const p of due) {
      const j = await lookupEmail(p.id);
      if (j.error) { tally.error = j.error; if (j.status_code === 503 || j.status_code === 403 || j.status_code === 502) break; }
      else { onLookedUp(j.prospect); if (j.saved) tally.found++; else tally.none++; }
      tally.done++;
      setRun({ ...tally });
    }
    setRun({ ...tally, busy: false });
  };
  const cols = "14px 1.25fr 1.1fr 48px 1.9fr 70px 1.5fr 1fr 22px";

  return (
    <div style={card}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        {onAdd && <button onClick={() => setAdding(true)} style={{ ...S.bP, fontWeight: 800 }}>+ Prospect</button>}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, firm, why TenPlus…" style={{ ...iS, width: 260 }} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={iS}>
          {Object.entries(FILTERS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          {tags.map((t) => <option key={t} value={"tag:" + t}>Tag · {t}</option>)}
        </select>
        <button onClick={findAll} disabled={!due.length || run?.busy} title="Ask Apollo for a verified email for everyone without one (not Canadians, not anyone asked in the last 30 days)"
          style={{ ...iS, cursor: !due.length || run?.busy ? "default" : "pointer", fontWeight: 700, opacity: due.length ? 1 : 0.5 }}>
          {run?.busy ? `Finding emails ${run.done}/${run.total}…` : `Find emails${due.length ? " · " + due.length : ""}`}
        </button>
        {run && !run.busy && <span style={{ fontSize: 12.5, color: run.error ? C.red : C.muted }}>
          {run.found} found · {run.none} not found{run.error ? ` · ${run.error}` : ""}
          <button onClick={() => setRun(null)} title="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", marginLeft: 4 }}>✕</button>
        </span>}
        <span style={{ fontSize: 12.5, color: C.muted }}>{rows.length} shown<MoreInfo inline>· sorted by outreach priority (fit + {cfg.scoring.warm_path_bonus} for a warm path of {cfg.scoring.warm_path_min_strength}+) · everyone not contacted yet, in the round or not · confirming someone eligible adds them to {round ? round.label || "the round" : "the round"} at Target; the first email moves them to the Board</MoreInfo></span>
      </div>

      {rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, padding: "0 4px 4px", ...lbl }}>
          <span /><span>Investor</span><span>Firm</span><span>Fit</span><span>Why TenPlus</span><span>Where</span><span>Eligibility</span><span>Step</span><span />
        </div>
      )}
      {rows.map(({ p }) => (
        <ProspectRow key={p.id} S={S} cfg={cfg} p={p} paths={pathsBy[p.id] || []} touches={touchesBy[p.id] || []}
          inRound={inRoundIds?.has(p.id)} onContacted={() => onContacted?.(p)} today={today} isApprover={isApprover} cols={cols} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)}
          onSave={onSave} onEligibility={onEligibility} onDelete={() => onDelete(p)} onSavePath={onSavePath} onAddPath={onAddPath} onDeletePath={onDeletePath} />
      ))}
      {adding && <AddProspect S={S} round={round} tags={tags} onAdd={onAdd} onClose={() => setAdding(false)} />}
      {onAdd && (
        <div onBlur={(e) => onFocusLeave(e, commit)} style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 1.2fr 90px", gap: 6, marginTop: 8, padding: 6, border: "1px dashed " + C.borderLight, borderRadius: 6 }}>
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && commit()} placeholder="+ Prospect — name" style={{ ...iS, fontWeight: 700 }} />
          <input value={draft.firm} onChange={(e) => setDraft({ ...draft, firm: e.target.value })} placeholder="firm" style={iS} />
          <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="email" style={iS} />
          <input value={draft.jurisdiction} onChange={(e) => setDraft({ ...draft, jurisdiction: e.target.value })} placeholder="BC, WA…" style={iS} />
        </div>
      )}
      {prospects.length === 0 && (
        <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, padding: "10px 4px" }}>
          No one waiting.<MoreInfo inline>The list builder adds 10–20 scored investors each Monday once its routine is on (docs/routines/raise-list-builder.md). + Prospect adds your own network to the round at Target; the first email moves them to the Board.</MoreInfo>
        </div>
      )}
    </div>
  );
}

const EDITABLE = ["name", "firm", "archetype", "email", "phone", "linkedin_url", "jurisdiction", "check_size_min_usd", "check_size_max_usd", "thesis_notes", "why_tenplus", "notes", "score_overrides", "do_not_contact", "do_not_contact_until", "dnc_reason", "tags"];
const pick = (p) => Object.fromEntries(EDITABLE.map((k) => [k, k === "score_overrides" ? { ...(p[k] || {}) } : k === "tags" ? (p.tags || []).join(", ") : p[k] ?? (k === "do_not_contact" ? false : null)]));
const profilePatch = (p, v) => ({
  ...v, name: String(v.name || "").trim() || p.name, firm: String(v.firm || "").trim() || null,
  email: String(v.email || "").trim().toLowerCase() || null,
  phone: String(v.phone || "").trim() || null,
  check_size_min_usd: v.check_size_min_usd === "" || v.check_size_min_usd == null ? null : Math.round(Number(v.check_size_min_usd)),
  check_size_max_usd: v.check_size_max_usd === "" || v.check_size_max_usd == null ? null : Math.round(Number(v.check_size_max_usd)),
  do_not_contact_until: v.do_not_contact_until || null,
  tags: normTags(v.tags),
  dedupe_key: dedupeKey({ name: String(v.name || "").trim() || p.name, firm: v.firm }),
  fit_score: fitScore(p.fit_breakdown, v.score_overrides),
});

function useProfileDraft(p, onSave) {
  const [d, setD] = useState(() => pick(p));
  useEffect(() => { setD(pick(p)); }, [p.id]);
  const sent = useRef({ until: p.do_not_contact_until ?? null, reason: p.dnc_reason ?? null });
  useEffect(() => {
    const until = p.do_not_contact_until ?? null, reason = p.dnc_reason ?? null;
    if (until === sent.current.until && reason === sent.current.reason) return;
    sent.current = { until, reason };
    setD((x) => ({ ...x, do_not_contact_until: until, dnc_reason: reason }));
  }, [p.do_not_contact_until, p.dnc_reason]);
  useEffect(() => {
    if (!p.email && !p.linkedin_url) return;
    setD((x) => (x.email || !p.email) && (x.linkedin_url || !p.linkedin_url) ? x
      : { ...x, email: x.email || p.email || null, linkedin_url: x.linkedin_url || p.linkedin_url || null });
  }, [p.email, p.linkedin_url]);
  const auto = useAutoSave(d, (v) => {
    const patch = profilePatch(p, v);
    sent.current = { until: patch.do_not_contact_until ?? null, reason: patch.dnc_reason ?? null };
    return onSave(p.id, patch);
  }, { delay: 600 });
  return { d, set: (patch) => setD((x) => ({ ...x, ...patch })), auto };
}

function EligibilityPicker({ S, p, isApprover, onEligibility }) {
  const { C, iS } = S;
  const eligColor = p.eligibility_status === "verified" ? C.green : p.eligibility_status === "ineligible" ? C.red : C.muted;
  return (
    <select value={p.eligibility_status} disabled={!isApprover} title={isApprover ? "Your call" : "Only an approver confirms eligibility"}
      onChange={(e) => onEligibility(p, e.target.value)} style={{ ...iS, width: 128, padding: "4px 6px", fontSize: 13, color: eligColor, fontWeight: 700 }}>
      <option value="unverified">Unconfirmed</option>
      <option value="verified">Eligible</option>
      <option value="ineligible">Not eligible</option>
    </select>
  );
}

function ProspectRow({ S, cfg, p, paths, touches, inRound, onContacted, today, isApprover, cols, open, onToggle, onSave, onEligibility, onDelete, onSavePath, onAddPath, onDeletePath }) {
  const { C, iS, mono } = S;
  const prof = useProfileDraft(p, onSave);
  const { d, set } = prof;
  const cell = { ...iS, width: "100%", padding: "4px 6px", fontSize: 13 };
  const fit = fitScore(p.fit_breakdown, d.score_overrides);
  const dnc = isDoNotContact({ ...p, ...d }, today);

  return (
    <div style={{ border: "1px solid " + (open ? C.accent + "66" : C.border), borderRadius: 5, marginBottom: 4, background: C.bg, opacity: dnc ? 0.6 : 1 }}>
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: 6, alignItems: "center", padding: "5px 4px" }}>
        <span onClick={onToggle} style={{ fontSize: 12, opacity: 0.7, transform: open ? "none" : "rotate(-90deg)", display: "inline-block", cursor: "pointer" }}>▼</span>
        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          <input value={d.name || ""} onChange={(e) => set({ name: e.target.value })} style={{ ...cell, fontWeight: 700 }} />
          {p.direct_connection && <span title="Your direct LinkedIn connection" style={{ fontSize: 12, color: C.blue, fontWeight: 700 }}>1°</span>}
          {p.sourced_by === "agent" && <span title="Sourced by the agent" style={{ fontSize: 12, color: C.muted }}>AI</span>}
          <LinkedInLink C={C} url={d.linkedin_url} />
          {(p.tags || []).map((t) => <TagChip key={t} C={C} tag={t} />)}
        </div>
        <input value={d.firm || ""} onChange={(e) => set({ firm: e.target.value })} placeholder="firm" style={cell} />
        <span title={fit == null ? "Not scored on all six criteria" : "Fit score"} style={{ ...mono, fontSize: 13.5, fontWeight: 700, color: fitColor(C, fit, cfg.scoring.min_score_for_outreach), textAlign: "center" }}>{fit ?? "—"}</span>
        <span onClick={onToggle} title={d.why_tenplus || ""} style={{ fontSize: 12.5, color: d.why_tenplus ? C.text : C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", cursor: "pointer" }}>{d.why_tenplus || "—"}</span>
        <input value={d.jurisdiction || ""} onChange={(e) => set({ jurisdiction: e.target.value })} placeholder="BC, WA…" style={cell} />
        <EligibilityPicker S={S} p={p} isApprover={isApprover} onEligibility={onEligibility} />
        {inRound && !dnc
          ? <button onClick={onContacted} title="In the round at Target. You've been in touch yourself? This moves them to Contacted, onto the Board." style={{ ...cell, cursor: "pointer", fontWeight: 700, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Mark contacted ›</button>
          : <span title={STEPS[effectiveStep(p)]?.help} style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{dnc ? "Do-not-contact" : STEPS[effectiveStep(p)]?.label || pipelineStage(p, null)}</span>}
        <button onClick={() => { prof.auto.cancel(); onDelete(); }} title="Delete prospect" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13.5, opacity: 0.45, padding: 0 }}>✕</button>
      </div>

      {open && (
        <div style={{ padding: "8px 10px 12px 24px", borderTop: "1px solid " + C.border }}>
          <ProfilePanel S={S} cfg={cfg} p={p} prof={prof} paths={paths} touches={touches} today={today}
            onSavePath={onSavePath} onAddPath={onAddPath} onDeletePath={onDeletePath} />
        </div>
      )}
    </div>
  );
}

function ProfilePanel({ S, cfg, p, prof, paths, touches, today, showJurisdiction, onSavePath, onAddPath, onDeletePath }) {
  const { C, iS, lbl, mono } = S;
  const { d, set } = prof;
  const fit = fitScore(p.fit_breakdown, d.score_overrides);
  const bd = normBreakdown(p.fit_breakdown);
  const sources = Array.isArray(p.source_urls) ? p.source_urls : [];
  return (
    <>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
        <div style={{ flex: 1, minWidth: 180 }}><div style={lbl}>Email</div><input value={d.email || ""} onChange={(e) => set({ email: e.target.value })} placeholder="needed before anything can be drafted" style={{ ...iS, width: "100%" }} />
          <FindEmail S={S} p={p} />
        </div>
        <div style={{ minWidth: 140 }}><div style={lbl}>Phone</div><input value={d.phone || ""} onChange={(e) => set({ phone: e.target.value })} placeholder="for you — the agent only drafts email" style={{ ...iS, width: 150 }} /></div>
        <div style={{ flex: 1, minWidth: 180 }}><div style={{ ...lbl, display: "flex", gap: 6, alignItems: "center" }}>LinkedIn <LinkedInLink C={C} url={d.linkedin_url} label="Open profile ↗" /></div><input value={d.linkedin_url || ""} onChange={(e) => set({ linkedin_url: e.target.value || null })} placeholder="https://www.linkedin.com/in/…" style={{ ...iS, width: "100%" }} /></div>
        <div style={{ minWidth: 200 }}><div style={lbl}>Tags</div><input value={d.tags || ""} onChange={(e) => set({ tags: e.target.value })} placeholder="Startup CPG Dec 2026, …" style={{ ...iS, width: 220 }} /></div>
        {showJurisdiction && <div><div style={lbl}>Province / state</div><input value={d.jurisdiction || ""} onChange={(e) => set({ jurisdiction: e.target.value })} placeholder="BC, WA…" style={{ ...iS, width: 90 }} /></div>}
        <div><div style={lbl}>Type</div>
          <select value={d.archetype || "other"} onChange={(e) => set({ archetype: e.target.value })} style={iS}>{ARCHETYPES.map((a) => <option key={a} value={a}>{ARCHETYPE_LABEL[a]}</option>)}</select>
        </div>
        <div><div style={lbl}>Check size $</div>
          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
            <input type="number" value={d.check_size_min_usd ?? ""} onChange={(e) => set({ check_size_min_usd: e.target.value })} placeholder="min" style={{ ...iS, width: 90, textAlign: "right", ...mono }} />
            <span style={{ color: C.muted }}>–</span>
            <input type="number" value={d.check_size_max_usd ?? ""} onChange={(e) => set({ check_size_max_usd: e.target.value })} placeholder="max" style={{ ...iS, width: 90, textAlign: "right", ...mono }} />
          </div>
        </div>
      </div>
      <div style={{ marginTop: 8 }}><div style={lbl}>Why TenPlus (one line)</div><input value={d.why_tenplus || ""} onChange={(e) => set({ why_tenplus: e.target.value })} style={{ ...iS, width: "100%" }} /></div>
      <div style={{ display: "flex", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 260 }}><div style={lbl}>Thesis</div><NoteText S={S} value={d.thesis_notes} onChange={(v) => set({ thesis_notes: v })} /></div>
        <div style={{ flex: 1, minWidth: 260 }}><div style={lbl}>Notes</div><NoteText S={S} value={d.notes} onChange={(v) => set({ notes: v })} /></div>
      </div>

      <div style={{ marginTop: 10 }}>
        <div style={lbl}>Fit score — {fit ?? "not fully scored"}<MoreInfo inline>· blank override = the agent's points{p.sourced_by !== "agent" ? " · your network skips the score floor" : ""}</MoreInfo></div>
        <div style={{ display: "grid", gridTemplateColumns: "130px 52px 62px 1fr", gap: "3px 8px", alignItems: "center", fontSize: 12.5 }}>
          {RUBRIC_KEYS.map((k) => (
            <FitLine key={k} S={S} k={k} b={bd[k]} value={d.score_overrides?.[k]} onChange={(v) => set({ score_overrides: (() => { const o = { ...(d.score_overrides || {}) }; if (v === "" || v == null) delete o[k]; else o[k] = Math.max(0, Math.min(RUBRIC[k].weight, Number(v))); return o; })() })} />
          ))}
        </div>
      </div>

      {(sources.length > 0 || Object.keys(p.evidence || {}).length > 0) && (
        <div style={{ marginTop: 10, fontSize: 12.5, color: C.muted, lineHeight: 1.6 }}>
          <div style={lbl}>Evidence</div>
          {p.evidence?.last_cpg_deal_date && <div>Last CPG deal {p.evidence.last_cpg_deal_date}{p.evidence.cpg_deal_company ? ` — ${p.evidence.cpg_deal_company}` : ""} · last deal {p.evidence.last_deal_date || "—"}{p.evidence.min_check_usd ? ` · min check ${fmt$(p.evidence.min_check_usd)}` : ""}</div>}
          {sources.map((u) => <div key={u}><a href={u} target="_blank" rel="noreferrer" style={{ color: C.blue, wordBreak: "break-all" }}>{u}</a></div>)}
        </div>
      )}

      <WarmPathsFor S={S} cfg={cfg} p={p} paths={paths} onSave={onSavePath} onAdd={onAddPath} onDelete={onDeletePath} />

      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", marginTop: 10, flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
          <input type="checkbox" checked={!!d.do_not_contact} onChange={(e) => set({ do_not_contact: e.target.checked })} /> Do not contact
        </label>
        <div><div style={lbl}>Until</div><input type="date" value={d.do_not_contact_until || ""} onChange={(e) => set({ do_not_contact_until: e.target.value })} style={iS} /></div>
        <div style={{ flex: 1, minWidth: 200 }}><div style={lbl}>Why</div><input value={d.dnc_reason || ""} onChange={(e) => set({ dnc_reason: e.target.value })} placeholder="passed, asked not to be contacted…" style={{ ...iS, width: "100%" }} /></div>
      </div>

      <div style={{ marginTop: 10, fontSize: 12.5, color: C.muted, lineHeight: 1.6 }}>
        <div style={lbl}>Eligibility record</div>
        {p.eligibility_status === "unverified" ? <>Not confirmed yet.<MoreInfo inline>Nothing is drafted for them until you confirm them eligible.</MoreInfo></> :
          `${p.eligibility_status === "verified" ? "Eligible" : "Not eligible"} — set by ${p.eligibility_set_by || "?"}${p.eligibility_set_at ? " on " + p.eligibility_set_at.slice(0, 10) : ""}.`}
      </div>

      {touches.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={lbl}>Messages</div>
          {touches.map((t) => (
            <div key={t.id} style={{ fontSize: 12.5, color: C.muted, display: "flex", gap: 8 }}>
              <span style={{ ...mono, minWidth: 48 }}>{shortDate(t.sent_at || t.created_at)}</span>
              <span style={{ minWidth: 100, color: C.text }}>{TOUCH_KINDS[t.kind]?.label || t.kind}</span>
              <span style={{ minWidth: 110 }}>{t.status === "discarded" && t.released_at ? "deleted — redraft" : TOUCH_STATUS[t.status] || t.status.replace(/_/g, " ")}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function AddProspect({ S, round, tags, onAdd, onClose }) {
  const { C, iS, lbl, bG } = S;
  const [d, setD] = useState({ name: "", firm: "", email: "", linkedin_url: "", jurisdiction: "", archetype: "other", tags: "", notes: "" });
  const discard = useCommitOnClose(d, (v) => !!v.name.trim(), (v) => onAdd(v));
  useEffect(() => { const h = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const set = (k) => (e) => setD((x) => ({ ...x, [k]: e.target.value }));
  const F = (label, child, w) => <div style={{ flex: w ? `0 0 ${w}px` : 1, minWidth: 0 }}><div style={lbl}>{label}</div>{child}</div>;
  const full = { ...iS, width: "100%", boxSizing: "border-box" };
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 300 }} />
      <div role="dialog" aria-label="New prospect" style={{ position: "fixed", right: 0, top: 0, bottom: 0, width: Math.min(520, window.innerWidth - 20), background: C.modalBg || C.card, borderLeft: "1px solid " + C.border, zIndex: 301, overflowY: "auto", padding: "22px 26px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: C.text }}>New prospect
            <MoreInfo inline style={{ fontSize: 12, color: C.muted, fontWeight: 400 }}>· saved when you close this, once it has a name · they join {round?.label || "the round"} at Target and stay in Prospects until they're contacted · nothing is drafted until you confirm them eligible</MoreInfo>
          </div>
          <button onClick={onClose} title="Close (saves)" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 20, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {F("Name", <input value={d.name} onChange={set("name")} placeholder="First Last" autoFocus style={{ ...full, fontWeight: 700 }} />)}
          {F("Firm", <input value={d.firm} onChange={set("firm")} placeholder="fund, company or blank for an angel" style={full} />)}
          <div style={{ display: "flex", gap: 10 }}>
            {F("Email", <input value={d.email} onChange={set("email")} placeholder="or use Find email later" style={full} />)}
            {F("Province / state", <input value={d.jurisdiction} onChange={set("jurisdiction")} placeholder="BC, NY…" style={full} />, 120)}
          </div>
          {F("LinkedIn", <input value={d.linkedin_url} onChange={set("linkedin_url")} placeholder="https://www.linkedin.com/in/…" style={full} />)}
          <div style={{ display: "flex", gap: 10 }}>
            {F("Type", <select value={d.archetype} onChange={set("archetype")} style={full}>{ARCHETYPES.map((a) => <option key={a} value={a}>{ARCHETYPE_LABEL[a]}</option>)}</select>, 170)}
            {F("Tags", <input value={d.tags} onChange={set("tags")} list="raise-tags" placeholder="Startup CPG Dec 2026, …" style={full} />)}
            <datalist id="raise-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
          </div>
          {F("Notes", <NoteText S={S} value={d.notes} onChange={(v) => setD((x) => ({ ...x, notes: v }))} />)}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button onClick={onClose} disabled={!d.name.trim()} style={{ ...S.bP, opacity: d.name.trim() ? 1 : 0.5 }}>Add {d.name.trim() || "prospect"}</button>
          <button onClick={() => { discard(); onClose(); }} style={bG}>Discard</button>
        </div>
      </div>
    </>
  );
}

const LookupCtx = createContext(() => {});

async function lookupEmail(id) {
  const r = await authFetch("/.netlify/functions/raise-agent", { method: "POST", body: JSON.stringify({ action: "find_email", job: "app", prospect_id: id }) });
  const text = await r.text();
  let j = {}; try { j = JSON.parse(text); } catch {  }
  return r.ok ? j : { error: j.error || `Lookup failed (${r.status})${text && !j.error ? ": " + text.slice(0, 120) : ""}`, status_code: r.status };
}
const LOOKUP_AGAIN_DAYS = 30;
const needsLookup = (p, today) => !p.email && !apolloMatchBody(p).error && !isCanadian(p.jurisdiction) && !isDoNotContact(p, today)
  && !(p.evidence?.email_lookup?.at && (Date.parse(today) - Date.parse(p.evidence.email_lookup.at)) / 86400000 < LOOKUP_AGAIN_DAYS);

function LinkedInLink({ C, url, label = "in" }) {
  const u = String(url || "").trim();
  if (!/^https?:\/\/([a-z]+\.)?linkedin\.com\//i.test(u)) return null;
  return (
    <a href={u} target="_blank" rel="noreferrer" title="Open LinkedIn" onClick={(e) => e.stopPropagation()}
      style={label === "in"
        ? { fontSize: 11.5, fontWeight: 800, color: "#fff", background: "#0a66c2", borderRadius: 3, padding: "1px 4px", textDecoration: "none", flexShrink: 0 }
        : { fontSize: 12, fontWeight: 600, color: C.blue, textDecoration: "none", textTransform: "none", letterSpacing: 0 }}>{label}</a>
  );
}
function TagChip({ C, tag }) {
  return <span title={tag} style={{ fontSize: 12, fontWeight: 700, color: C.violet, background: C.violetTint, border: "1px solid " + C.violet + "55", borderRadius: 10, padding: "1px 7px", whiteSpace: "nowrap", flexShrink: 0 }}>{tag}</span>;
}
function NoteText({ S, value, onChange }) {
  const { iS } = S;
  const v = value || "";
  const lines = v.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 70)), 0);
  const onPaste = (e) => {
    const pasted = e.clipboardData?.getData("text/plain");
    if (!pasted) return;
    e.preventDefault();
    const el = e.target, a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
    onChange(v.slice(0, a) + readableText(pasted) + v.slice(b));
  };
  return <textarea value={v} onChange={(e) => onChange(e.target.value)} onPaste={onPaste} rows={Math.min(14, Math.max(3, lines))}
    style={{ ...iS, width: "100%", resize: "vertical", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap" }} />;
}

const LOOKUP_NOTE = { verified: "verified", guessed: "only a guessed address — not saved", extrapolated: "only a guessed address — not saved", unavailable: "no email on file", not_found: "person not found" };
function FindEmail({ S, p }) {
  const { C } = S;
  const onLookedUp = useContext(LookupCtx);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const last = p.evidence?.email_lookup;
  const run = async () => {
    setBusy(true); setMsg(null);
    try {
      const j = await lookupEmail(p.id);
      if (j.error) setMsg({ err: true, text: j.error });
      else {
        onLookedUp(j.prospect);
        setMsg({ text: j.found ? (j.saved ? `Apollo · verified — ${j.email}` : `Apollo found ${j.email} (kept the email already here)`) : `Apollo: ${LOOKUP_NOTE[j.email_status] || j.email_status}` });
      }
    } catch (e) { setMsg({ err: true, text: e.message || String(e) }); }
    setBusy(false);
  };
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4, fontSize: 12.5, color: C.muted, flexWrap: "wrap" }}>
      <button type="button" onClick={run} disabled={busy} style={{ ...S.iS, padding: "2px 10px", fontSize: 12.5, cursor: busy ? "wait" : "pointer" }}>{busy ? "Looking…" : "Find email"}</button>
      {msg ? <span style={{ color: msg.err ? C.red : C.muted }}>{msg.text}</span>
        : last ? <span>Apollo {String(last.at || "").slice(0, 10)} · {LOOKUP_NOTE[last.status] || last.status}</span> : null}
    </div>
  );
}

function FitLine({ S, k, b, value, onChange }) {
  const { C, iS, mono } = S;
  const r = RUBRIC[k];
  return (
    <>
      <span title={`Full: ${r.full}. Zero: ${r.zero}.`} style={{ color: C.text }}>{r.label} <span style={{ color: C.muted }}>/{r.weight}</span></span>
      <span style={{ ...mono, color: C.muted, textAlign: "right" }}>{b?.pts ?? "—"}</span>
      <input type="number" min="0" max={r.weight} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder="you" title="Your points — blank keeps the agent's" style={{ ...iS, width: 62, padding: "2px 4px", fontSize: 12.5, textAlign: "right", ...mono }} />
      <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={b?.why || ""}>{b?.why || ""}</span>
    </>
  );
}

function WarmPathsFor({ S, cfg, p, paths, onSave, onAdd, onDelete }) {
  const { C, iS, lbl } = S;
  const [d, setD] = useState({ connector_name: "", connector_email: "", relationship: "", strength: 3 });
  const commit = () => { if (d.connector_name.trim()) { onAdd(p.id, d); setD({ connector_name: "", connector_email: "", relationship: "", strength: 3 }); } };
  return (
    <div style={{ marginTop: 10 }}>
      <div style={lbl}>Warm paths<MoreInfo inline>— {cfg.scoring.warm_path_min_strength}+ means you actually know them; the drafter asks only those for an intro</MoreInfo></div>
      {paths.map((w) => <PathRow key={w.id} S={S} w={w} onSave={onSave} onDelete={onDelete} />)}
      <div onBlur={(e) => onFocusLeave(e, commit)} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.6fr 64px", gap: 6, marginTop: 4 }}>
        <input value={d.connector_name} onChange={(e) => setD({ ...d, connector_name: e.target.value })} placeholder="+ who can introduce you" style={{ ...iS, fontSize: 13 }} />
        <input value={d.connector_email} onChange={(e) => setD({ ...d, connector_email: e.target.value })} placeholder="their email" style={{ ...iS, fontSize: 13 }} />
        <input value={d.relationship} onChange={(e) => setD({ ...d, relationship: e.target.value })} placeholder="how — e.g. Mojio co-investor" style={{ ...iS, fontSize: 13 }} />
        <select value={d.strength} onChange={(e) => setD({ ...d, strength: Number(e.target.value) })} style={{ ...iS, fontSize: 13 }}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </div>
      {paths.length === 0 && <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>None found.<MoreInfo inline>Import your LinkedIn connections on Warm paths, or add one here.</MoreInfo></div>}
    </div>
  );
}

function PathRow({ S, w, onSave, onDelete, who }) {
  const { C, iS } = S;
  const cell = { ...iS, padding: "2px 4px", fontSize: 12.5 };
  return (
    <div style={{ display: "grid", gridTemplateColumns: (who ? "1.2fr " : "") + "1fr 1.8fr 66px 96px 70px 18px", gap: 6, alignItems: "center", fontSize: 12.5, padding: "2px 0" }}>
      {who && <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who}</span>}
      <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={w.connector_email || "no email"}>{w.connector_name}{!w.connector_email && <span style={{ color: C.muted, fontWeight: 400 }}> · no email</span>}</span>
      <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={w.relationship || ""}>{w.relationship || "—"}</span>
      <select value={w.strength} onChange={(e) => onSave(w.id, { strength: Number(e.target.value) })} title="1 = barely know them · 5 = would do anything for you" style={cell}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
      <select value={w.status} onChange={(e) => onSave(w.id, { status: e.target.value })} style={cell}>
        {["candidate", "asked", "intro_made", "declined"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
      </select>
      <span style={{ color: C.muted, fontSize: 12 }}>{w.source === "linkedin_export" ? "LinkedIn" : w.source || ""}</span>
      <button onClick={() => onDelete(w.id)} title="Remove path" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13, opacity: 0.5, padding: 0 }}>✕</button>
    </div>
  );
}

function Review({ S, cfg, flags, touches, nameOf, prospects, busy, onDismiss, onOpen, onRecheck, onSaveHeld, onRelease }) {
  const { C, card, head, bG } = S;
  const [showDone, setShowDone] = useState(false);
  const list = flags.filter((f) => (showDone ? f.dismissed_at : !f.dismissed_at));
  const touchById = Object.fromEntries(touches.map((t) => [t.id, t]));
  const prospectById = Object.fromEntries((prospects || []).map((p) => [p.id, p]));
  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <div style={head()}>{showDone ? "Dismissed" : "Waiting on you"} · {list.length}</div>
        <div style={{ flex: 1 }} />
        <button onClick={() => setShowDone(!showDone)} style={bG}>{showDone ? "Show open" : `Show dismissed (${flags.filter((f) => f.dismissed_at).length})`}</button>
      </div>
      {list.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>{showDone ? "Nothing dismissed yet." : <>Nothing waiting.<MoreInfo inline>Drafts held back, drafts you deleted, replies and questions only you can answer land here.</MoreInfo></>}</div>}
      {list.map((f) => {
        const t = f.touch_id ? touchById[f.touch_id] : null;
        const tone = f.code === "blocked_claim" ? C.red : f.code === "hendra_to_answer" || f.code === "replied" ? C.blue : C.yellow;
        return (
          <div key={f.id} style={{ border: "1px solid " + C.border, borderLeft: "3px solid " + tone, borderRadius: 5, padding: "8px 10px", marginBottom: 6, background: C.bg }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: C.muted }}>{FLAG_LABEL[f.code] || f.code.replace(/_/g, " ")}</span>
              {f.prospect_id && <button onClick={() => onOpen(f.prospect_id)} style={{ background: "none", border: "none", color: C.blue, cursor: "pointer", fontSize: 13, fontWeight: 700, padding: 0 }}>{nameOf[f.prospect_id] || "prospect"}</button>}
              <span style={{ fontSize: 12, color: C.muted }}>{shortDate(f.created_at)}</span>
              <div style={{ flex: 1 }} />
              {!f.dismissed_at && <button onClick={() => onDismiss(f)} title="Dismiss" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, padding: 0 }}>✕</button>}
              {f.dismissed_at && <span style={{ fontSize: 12, color: C.muted }}>dismissed {shortDate(f.dismissed_at)}{f.dismissed_by ? " by " + f.dismissed_by : ""}</span>}
            </div>
            <div style={{ fontSize: 13.5, marginTop: 3, lineHeight: 1.5 }}>{f.message}</div>
            {f.code === "draft_deleted" && t?.status === "discarded" && !t.released_at && !f.dismissed_at && (
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button onClick={() => onRelease(t.id, "redraft")} disabled={!!busy} style={bG}>Redraft</button>
                <button onClick={() => onRelease(t.id, "skip")} disabled={!!busy} style={bG}>Skip them</button>
              </div>
            )}
            {t && t.status === "rejected_by_check" && <HeldDraft S={S} cfg={cfg} t={t} p={prospectById[t.prospect_id]} busy={busy === "recheck:" + t.id} locked={!!busy || !!f.dismissed_at} onRecheck={onRecheck} onSave={onSaveHeld} />}
          </div>
        );
      })}
    </div>
  );
}

function HeldDraft({ S, cfg, t, p, busy, locked, onRecheck, onSave }) {
  const { C, mono, iS, bP } = S;
  const [d, setD] = useState({ subject: t.subject || "", body: t.body || "" });
  useEffect(() => { setD({ subject: t.subject || "", body: t.body || "" }); }, [t.id]);
  const auto = useAutoSave(d, (v) => onSave(t.id, v), { delay: 600 });
  const done = !!t.check_result?.superseded_by;
  const text = `${d.subject}\n\n${d.body}`;
  const hits = draftHolds(text, cfg, [p?.name, p?.firm].filter(Boolean));
  const parts = [];
  let at = 0;
  for (const h of hits) {
    if (h.at < at) continue;
    parts.push(text.slice(at, h.at));
    parts.push(<mark key={h.at} title={h.category} style={{ background: C.red + "33", color: C.text, borderBottom: "1px solid " + C.red }}>{text.slice(h.at, h.at + h.match.length)}</mark>);
    at = h.at + h.match.length;
  }
  parts.push(text.slice(at));
  const why = [...new Set(hits.map((h) => (h.category === "number" ? `the number ${h.match}` : h.category === "link" ? "a link" : `"${h.match}"`)))];
  return (
    <div style={{ marginTop: 6, padding: "8px 10px", border: "1px solid " + C.border, borderRadius: 4, background: C.card, fontSize: 13, lineHeight: 1.5 }}>
      <div style={{ fontSize: 12, color: C.muted, marginBottom: 4, ...mono }}>{TOUCH_KINDS[t.kind]?.label || t.kind} → {t.to_email || "—"} · never reached Gmail{done ? " · replaced by your edit" : ""}</div>
      <div style={{ whiteSpace: "pre-wrap" }}>{parts}</div>
      {!done && (
        <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
          <input value={d.subject} onChange={(e) => setD({ ...d, subject: e.target.value })} disabled={locked} placeholder="subject" style={{ ...iS, width: "100%" }} />
          <textarea value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} disabled={locked} rows={6} style={{ ...iS, width: "100%", resize: "vertical", fontFamily: "inherit" }} />
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => { auto.flush(); onRecheck(t, d.subject, d.body); }} disabled={locked} style={bP}>{busy ? "Checking…" : "Check again"}</button>
            <span style={{ fontSize: 12.5, color: hits.length ? C.yellow : C.green }}>
              {hits.length ? `Still held for ${why.join(", ")}. A number must come from an approved fact (Settings).` : "Nothing held — Check again puts it in your Gmail drafts."}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function Paths({ S, cfg, paths, nameOf, conn, busy, onImport, onFind, onSave, onDelete }) {
  const { C, card, head, bP, bG, lbl } = S;
  const sorted = [...paths].sort((a, b) => b.strength - a.strength || String(nameOf[a.prospect_id]).localeCompare(String(nameOf[b.prospect_id])));
  return (
    <>
      <div style={card}>
        <div style={head()}>Your LinkedIn connections</div>
        <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 10, maxWidth: 860 }}>
          LinkedIn › Settings › Data privacy › <b style={{ color: C.text }}>Get a copy of your data</b> › Connections. Upload the <b style={{ color: C.text }}>Connections.csv</b> it sends you — it replaces what's saved here. The finder then matches it against every prospect: a connection who works at the investor's firm becomes a candidate intro (strength {LINKEDIN_PATH_STRENGTH} until you say you know them), and an investor you're connected to directly is marked <b style={{ color: C.blue }}>1°</b>. Nothing is scraped. It runs again on every investor the list builder adds.
        </MoreInfo>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 13.5, fontWeight: 700 }}>{conn.count.toLocaleString()} connection{conn.count === 1 ? "" : "s"}</span>
          {conn.last && <span style={{ fontSize: 12.5, color: C.muted }}>imported {new Date(conn.last).toLocaleDateString()}</span>}
          <label style={{ ...bP, display: "inline-block", opacity: busy ? 0.6 : 1 }}>
            {busy === "import" ? "Importing…" : "Upload Connections.csv"}
            <input type="file" accept=".csv,text/csv" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onImport(f); }} style={{ display: "none" }} />
          </label>
          <button onClick={onFind} disabled={!!busy || !conn.count} style={bG}>{busy === "finder" ? "Finding…" : "Find warm paths"}</button>
        </div>
      </div>
      <div style={card}>
        <div style={head()}>Warm paths · {paths.length}</div>
        {paths.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1.8fr 66px 96px 70px 18px", gap: 6, ...lbl }}>
            <span>Investor</span><span>Connector</span><span>Relationship</span><span>Strength</span><span>Status</span><span>Source</span><span />
          </div>
        )}
        {sorted.map((w) => <PathRow key={w.id} S={S} w={w} who={nameOf[w.prospect_id] || "?"} onSave={onSave} onDelete={onDelete} />)}
        {paths.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>No warm paths yet.</div>}
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 8 }}>A path at strength {cfg.scoring.warm_path_min_strength}+ adds {cfg.scoring.warm_path_bonus} to the investor's outreach priority, and the drafter writes an intro request to the connector instead of a cold first touch.</MoreInfo>
      </div>
    </>
  );
}

function Settings({ S, cfgRaw, cfg, rounds, isApprover, myEmail, onSave }) {
  const { C, card, head, iS, lbl, mono } = S;
  const [d, setD] = useState(() => {
    const y = JSON.parse(JSON.stringify(cfgRaw || {}));
    for (const path of RETIRED_CONFIG_KEYS) { const o = path.slice(0, -1).reduce((a, k) => (a && typeof a === "object" ? a[k] : undefined), y); if (o && typeof o === "object") delete o[path[path.length - 1]]; }
    return y;
  });
  useAutoSave(d, onSave, { delay: 800, enabled: isApprover });
  const n = normConfig(d);
  const setPath = (path, value) => setD((x) => {
    const y = JSON.parse(JSON.stringify(x || {}));
    let o = y; for (const k of path.slice(0, -1)) o = (o[k] = o[k] && typeof o[k] === "object" ? o[k] : {});
    o[path[path.length - 1]] = value; return y;
  });
  const dis = !isApprover;
  const num = (v) => (v === "" ? null : Number(v));
  return (
    <>
      {!isApprover && (
        <div style={{ ...card, fontSize: 13.5, color: C.muted }}>Read-only: only {cfg.eligibility.approvers.join(", ") || "an approver"} can change the raise settings{myEmail ? ` (you're ${myEmail})` : ""}. The database enforces it.</div>
      )}
      <div style={card}>
        <div style={head()}>The raise</div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ flex: 1, minWidth: 220 }}><div style={lbl}>Issuer — who sells the shares</div><input disabled={dis} value={d.issuer ?? n.issuer} onChange={(e) => setPath(["issuer"], e.target.value)} style={{ ...iS, width: "100%" }} /></div>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, paddingBottom: 6 }}><input type="checkbox" disabled={dis} checked={n.issuer_confirmed} onChange={(e) => setPath(["issuer_confirmed"], e.target.checked)} /> Confirmed</label>
          <div style={{ flex: 1, minWidth: 220 }}><div style={lbl}>Round this raise fills</div>
            <select disabled={dis} value={n.round_event_id || ""} onChange={(e) => setPath(["round_event_id"], e.target.value || null)} style={{ ...iS, width: "100%" }}>
              <option value="">— none —</option>
              {rounds.map((r) => <option key={r.id} value={r.id}>{r.label || KINDS[r.kind]?.label} · {KINDS[r.kind]?.label} · {fmt$(r.expected_amount)}</option>)}
            </select>
          </div>
        </div>
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>The round's instrument, target and close are set on Finance › Financing, not here.</MoreInfo>
      </div>

      <div style={card}>
        <div style={head()}>Outreach</div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13.5, fontWeight: 700 }}>
            <input type="checkbox" disabled={dis} checked={n.outreach.enabled} onChange={(e) => setPath(["outreach", "enabled"], e.target.checked)} /> Outreach on
          </label>
          <div><div style={lbl}>Drafts land in</div>
            <select disabled={dis} value={n.outreach.gmail_account} onChange={(e) => setPath(["outreach", "gmail_account"], e.target.value)} style={iS}><option value="hendra">Hendra's Gmail</option><option value="dylan">Dylan's Gmail</option></select>
          </div>
          <div><div style={lbl}>Weekly cap (blank = none)</div>
            <input type="number" min="0" disabled={dis} value={n.outreach.weekly_first_touch_cap ?? ""} onChange={(e) => setPath(["outreach", "weekly_first_touch_cap"], num(e.target.value))} placeholder="no cap" style={{ ...iS, width: 110, textAlign: "right", ...mono }} />
          </div>
          <div><div style={lbl}>Follow-up after (days)</div>
            <input type="number" min="1" disabled={dis} value={n.outreach.follow_up_days[0]} onChange={(e) => setPath(["outreach", "follow_up_days"], [num(e.target.value) || 7, n.outreach.follow_up_days[1]])} style={{ ...iS, width: 80, textAlign: "right", ...mono }} />
          </div>
          <div><div style={lbl}>Check-in after (days)</div>
            <input type="number" min="1" disabled={dis} value={n.outreach.follow_up_days[1]} onChange={(e) => setPath(["outreach", "follow_up_days"], [n.outreach.follow_up_days[0], num(e.target.value) || 21])} style={{ ...iS, width: 80, textAlign: "right", ...mono }} />
          </div>
          <div><div style={lbl}>Nurture after (days)</div>
            <input type="number" min="1" disabled={dis} value={n.outreach.nurture_after_days} onChange={(e) => setPath(["outreach", "nurture_after_days"], num(e.target.value) || 21)} style={{ ...iS, width: 80, textAlign: "right", ...mono }} />
          </div>
        </div>
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>Each gap counts from the day you <b>sent</b> the previous email, not the day it was drafted. An unanswered check-in moves to nurture: the monthly update only, never another cold email.</MoreInfo>
      </div>

      <div style={card}>
        <div style={head()}>What a draft may say</div>
        <div style={lbl}>Approved facts<MoreInfo inline>— the only statements a draft may make about TenPlus; every number in a draft must come from one. One fact per line; drag the box's corner to make it bigger</MoreInfo></div>
        <FactsEditor S={S} disabled={dis} values={n.approved_facts} onChange={(v) => setPath(["approved_facts"], v)} placeholder={'One fact per line, e.g.\nFirst production run at Quartz Canning, Oct 2026'} />
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginTop: 10 }}>
          <div><div style={lbl}>Most words per email</div><input type="number" min="40" disabled={dis} value={n.outreach.max_words} onChange={(e) => setPath(["outreach", "max_words"], num(e.target.value) ?? 120)} style={{ ...iS, width: 90, textAlign: "right", ...mono }} /></div>
          <div style={{ flex: 1, minWidth: 260 }}><div style={lbl}>Your style<MoreInfo inline>— a Gmail search for investor emails you wrote</MoreInfo></div>
            <input disabled={dis} value={d.outreach?.style_query ?? ""} onChange={(e) => setPath(["outreach", "style_query"], e.target.value)} placeholder="blank = what you've sent the round's investors · e.g. in:sent label:investors" style={{ ...iS, width: "100%" }} />
          </div>
        </div>
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6, lineHeight: 1.5 }}>The drafter writes in your voice from those emails and states only the facts above. A first touch carries the investor's own deck link. A draft with a number no approved fact states, or any other link, waits in the Review queue for you to edit and check again.</MoreInfo>
      </div>

      <div style={card}>
        <div style={head()}>Scoring and claims</div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 10 }}>
          <div><div style={lbl}>Score floor (agent's list)</div><input type="number" disabled={dis} value={n.scoring.min_score_for_outreach} onChange={(e) => setPath(["scoring", "min_score_for_outreach"], num(e.target.value) ?? 60)} style={{ ...iS, width: 80, textAlign: "right", ...mono }} /></div>
          <div><div style={lbl}>Warm-path bonus</div><input type="number" disabled={dis} value={n.scoring.warm_path_bonus} onChange={(e) => setPath(["scoring", "warm_path_bonus"], num(e.target.value) ?? 15)} style={{ ...iS, width: 80, textAlign: "right", ...mono }} /></div>
          <div><div style={lbl}>Warm at strength</div><input type="number" min="1" max="5" disabled={dis} value={n.scoring.warm_path_min_strength} onChange={(e) => setPath(["scoring", "warm_path_min_strength"], num(e.target.value) ?? 3)} style={{ ...iS, width: 80, textAlign: "right", ...mono }} /></div>
        </div>
        <div style={lbl}>Extra blocked words</div>
        <ListEditor S={S} disabled={dis} values={n.blocked_terms} onChange={(v) => setPath(["blocked_terms"], v)} placeholder="add a word, then Enter" />
        <MoreInfo style={{ fontSize: 12.5, color: C.muted, marginTop: 6 }}>Always blocked, whatever this list says: valuation and terms, projections, return language, and health claims about kava or kratom. A draft that trips one is held in the Review queue and never reaches Gmail.</MoreInfo>
        <div style={{ marginTop: 10 }}>
          <div style={lbl}>Who can confirm eligibility and change these settings</div>
          <ListEditor S={S} disabled={dis} values={n.eligibility.approvers} onChange={(v) => setPath(["eligibility", "approvers"], v.map((x) => x.toLowerCase()))} placeholder="email, then Enter" />
        </div>
      </div>
    </>
  );
}

function Audit({ S, audit, nameOf }) {
  const { C, card, head, iS, mono } = S;
  const [action, setAction] = useState("");
  const [openId, setOpenId] = useState(null);
  const actions = [...new Set(audit.map((a) => a.action))].sort();
  const rows = audit.filter((a) => !action || a.action === action);
  return (
    <div style={card}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <div style={head()}>Audit log · last {audit.length} · append-only</div>
        <div style={{ flex: 1 }} />
        <select value={action} onChange={(e) => setAction(e.target.value)} style={iS}><option value="">every action</option>{actions.map((a) => <option key={a} value={a}>{a.replace(/_/g, " ")}</option>)}</select>
      </div>
      {rows.length === 0 && <div style={{ fontSize: 13.5, color: C.muted }}>Nothing yet.</div>}
      {rows.map((a) => (
        <div key={a.id} style={{ borderTop: "1px solid " + C.border, padding: "4px 0" }}>
          <div onClick={() => setOpenId(openId === a.id ? null : a.id)} style={{ display: "grid", gridTemplateColumns: "120px 150px 130px 1fr", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
            <span style={{ ...mono, color: C.muted }}>{new Date(a.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.actor}{a.job && a.job !== a.actor ? <span style={{ color: C.muted }}> · {a.job}</span> : ""}</span>
            <span style={{ fontWeight: 700 }}>{a.action.replace(/_/g, " ")}</span>
            <span style={{ color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.prospect_id ? (nameOf[a.prospect_id] || "deleted prospect") + " · " : ""}{summarise(a)}</span>
          </div>
          {openId === a.id && (
            <pre style={{ fontSize: 12, ...mono, background: C.bg, border: "1px solid " + C.border, borderRadius: 4, padding: 8, whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 320, overflow: "auto" }}>
              {JSON.stringify({ input: a.input, output: a.output }, null, 2)}
            </pre>
          )}
        </div>
      ))}
    </div>
  );
}
function summarise(a) {
  const o = a.output || {};
  if (a.action === "draft_refused") return (o.refusals || []).map((r) => r.message).join("; ");
  if (a.action === "draft_rejected") return "held: " + (o.blocked || []).map((b) => `"${b.match}"`).join(", ");
  if (a.action === "prospect_skipped") return (o.reasons || []).join("; ");
  if (a.action === "eligibility") return String(o.status || "");
  if (a.action === "score") return `${o.before ?? "—"} → ${o.after ?? "—"}`;
  if (a.action === "config") return "settings changed";
  return o.error || "";
}
