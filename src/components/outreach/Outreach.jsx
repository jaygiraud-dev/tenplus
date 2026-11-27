import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "../../lib/authFetch";
import MoreInfo from "../MoreInfo";
import RichBody from "./RichBody";
import { chipLabel } from "../../lib/templateEditor";
import { Card, Tile, TileRow, Pill, Button, Segmented, PageHeader, Skeleton, tone, NUM } from "../ui";
import { normConfig, checkDraft, ARCHETYPE_LABEL, isDoNotContact, RAPPORT_GAP_DAYS } from "../../lib/raise";
import { STAGES } from "../../lib/financing";
import { byState } from "../../lib/stateRules";
import { rosterFrom, groupLabel } from "../../lib/creators";
import {
  AUDIENCES, MERGE_FIELDS, OUTCOMES, VERDICTS, ANGLES, COPY_PLAYBOOK, DEFAULT_RETAIL_FACTS, SEND_RULES,
  sanitizeHtml, htmlToText, textToHtml, renderEmail, raiseVars, retailVars, assignSubjects, nextSubjectLetter,
  retailBlock, dedupeByEmail, leaderboard, groupMatrix, sendOutcome, copyChecks, copyScore,
  raiseSendRows, retailSendRows, retailTypeOf, MAILBOXES, normMailbox, retailZone, retailNeedsLookup, shopDomain,
  VENDOR_SERIES, SERIES, RETAIL_DELAY_DAYS, seriesPlan, retailStartAt, vendorVars, vendorAudience, vendorBlock, vendorEmail, vendorSeriesState, vendorSendRows, vendorTypeOf, seriesTemplates,
  hadTemplate, meetsFit, FIT_FLOORS,
  pressAudience, pressBlock, pressEmail, pressVars, pressTypeOf, pressPitchState, pressSendRows, PRESS_STATE,
  creatorAudience, creatorBlock, creatorEmail, creatorVars, creatorPlatform, creatorHandle, creatorTier, creatorSendRows, pitchAudienceOf,
} from "../../lib/outreach";


const DAY = 86400000;
const pct = (x) => `${Math.round((x || 0) * 100)}%`;
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const dueLabel = (msg) => { const d = /(\d{4}-\d{2}-\d{2})\s*$/.exec(String(msg || ""))?.[1]; return d ? `Due ${new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "Not due yet"; };
const when = (iso, tz) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(tz ? { timeZone: tz, timeZoneName: "short" } : {}) }) : "");
const jobId = () => (globalThis.crypto?.randomUUID?.() || `job-${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {  } } };

async function pageAll(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

const RAISE_GROUPINGS = [
  { value: "type", label: "Investor type" }, { value: "stage", label: "Stage" }, { value: "warm", label: "Warm path" }, { value: "fit", label: "Fit score" },
];
const RETAIL_GROUPINGS = [
  { value: "zone", label: "Send order" },
  { value: "type", label: "Type › state" }, { value: "stage", label: "Stage" }, { value: "priority", label: "Priority" }, { value: "contact", label: "Last contact" },
];
function raiseGroup(by, p, ctx) {
  if (by === "stage") { const ev = ctx.events[p.event_id]; return ev ? (STAGES[ev.stage]?.label || ev.stage || "In the round") : "Not in the round"; }
  if (by === "warm") { const s = Math.max(0, ...(ctx.paths[p.id] || []).map((w) => w.strength || 0)); return s >= 3 ? "Warm path 3+" : s ? "Candidate warm path" : "No warm path"; }
  if (by === "fit") { const f = p.fit_score; return f == null ? "Unscored" : f >= 80 ? "Fit 80+" : f >= 70 ? "Fit 70–79" : "Fit under 70"; }
  return ARCHETYPE_LABEL[p.archetype] ? `${ARCHETYPE_LABEL[p.archetype]}${/s$/.test(ARCHETYPE_LABEL[p.archetype]) ? "" : "s"}` : "Other";
}
function retailGroup(by, a) {
  if (by === "zone") return retailZone(a).label;
  if (by === "stage") return a.stage ? a.stage[0].toUpperCase() + a.stage.slice(1) : "No stage";
  if (by === "priority") return a.priority ? `Priority ${a.priority}` : "No priority";
  if (by === "contact") {
    if (!a.last_contact_at) return "Never contacted";
    const d = (Date.now() - Date.parse(a.last_contact_at)) / DAY;
    return d < 30 ? "Contacted in the last 30 days" : d < 90 ? "30–90 days ago" : "Over 90 days ago";
  }
  return retailTypeOf(a);
}

export default function Outreach({ C, supabase, audience = "raise", onOpenRaiseSettings }) {
  const isRaise = audience === "raise";
  const isVendor = audience === "vendor";
  const isPress = audience === "press";
  const isCreator = audience === "creator";
  const isPitch = isPress || isCreator;
  const A = AUDIENCES[audience];
  const [view, setView] = useState(() => ls.get(`tenplus_outreach_view_${audience}`) || "templates");
  useEffect(() => ls.set(`tenplus_outreach_view_${audience}`, view), [view, audience]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [selId, setSelId] = useState(null);
  const [cfg, setCfg] = useState(() => normConfig({}));
  const [prospects, setProspects] = useState([]);
  const [events, setEvents] = useState({});
  const [touches, setTouches] = useState([]);
  const [paths, setPaths] = useState({});
  const [accounts, setAccounts] = useState([]);
  const [sends, setSends] = useState([]);
  const [stateRules, setStateRules] = useState({});
  const [facts, setFacts] = useState(DEFAULT_RETAIL_FACTS);
  const [cards, setCards] = useState([]);
  const [prLog, setPrLog] = useState([]);
  const [pitches, setPitches] = useState([]);
  const [genOpen, setGenOpen] = useState(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data: t, error: te } = await supabase.from("outreach_templates").select("*").eq("audience", audience).order("created_at");
      if (te) throw te;
      setTemplates(t || []);
      if (isRaise) {
        const [c, ps, tc, wp] = await Promise.all([
          supabase.from("raise_config").select("config").eq("id", 1).maybeSingle(),
          pageAll(() => supabase.from("raise_prospects").select("*").order("created_at")),
          pageAll(() => supabase.from("raise_touches").select("*").order("created_at")),
          pageAll(() => supabase.from("raise_warm_paths").select("*").order("created_at")),
        ]);
        const conf = normConfig(c.data?.config);
        setCfg(conf);
        setProspects(ps);
        setTouches(tc);
        const byP = {};
        for (const w of wp) (byP[w.prospect_id] ||= []).push(w);
        setPaths(byP);
        const ids = [...new Set(ps.map((p) => p.event_id).filter(Boolean))];
        const evs = ids.length ? (await supabase.from("financing_events").select("*").in("id", ids)).data || [] : [];
        setEvents(Object.fromEntries(evs.map((e) => [e.id, e])));
      } else if (isPitch) {
        const [doc, pp] = await Promise.all([
          isCreator ? supabase.from("creators").select("*") : supabase.from("tenplus").select("tasks").eq("id", 4).maybeSingle(),
          pageAll(() => supabase.from("press_pitches").select("*").order("drafted_at")),
        ]);
        let list = [];
        if (isCreator) list = rosterFrom(doc.data || []);
        else { try { list = JSON.parse(doc.data?.tasks || "{}").prLog || []; } catch { list = []; } }
        setPrLog(list);
        setPitches(pp.filter((p) => pitchAudienceOf(p) === audience));
      } else if (isVendor) {
        const [doc, sn] = await Promise.all([
          supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle(),
          pageAll(() => supabase.from("outreach_sends").select("*").not("vendor_id", "is", null).order("created_at")),
        ]);
        let list = [];
        try { list = JSON.parse(doc.data?.tasks || "{}").suppliers || []; } catch { list = []; }
        setCards(list);
        setSends(sn);
      } else {
        const [ac, sn, fs, sr] = await Promise.all([
          pageAll(() => supabase.from("crm_accounts").select("*").order("name")),
          pageAll(() => supabase.from("outreach_sends").select("*").is("vendor_id", null).order("created_at"))
            .catch((e) => (/vendor_id/.test(e?.message || "") ? pageAll(() => supabase.from("outreach_sends").select("*").order("created_at")) : Promise.reject(e))),
          supabase.from("settings").select("value").eq("key", "outreach_retail_facts").maybeSingle(),
          supabase.from("state_rules").select("*"),
        ]);
        setAccounts(ac);
        setSends(sn);
        setStateRules(byState(sr.data || []));
        let f = null;
        try { f = typeof fs.data?.value === "string" ? JSON.parse(fs.data.value) : fs.data?.value; } catch { f = null; }
        setFacts(Array.isArray(f) && f.length ? f : DEFAULT_RETAIL_FACTS);
      }
      setErr(null);
    } catch (e) {
      setErr(/outreach_/.test(e?.message || "") && /does not exist|schema cache/.test(e?.message || "")
        ? "The outreach tables aren't in the database yet — apply migration 20261011090000_outreach_templates.sql."
        : /vendor_id/.test(e?.message || "") ? "The vendor series isn't in the database yet — apply migration 20261110120000_vendor_outreach.sql."
        : /press_pitches/.test(e?.message || "") ? "Press pitches aren't in the database yet — apply migration 20261118150000_press_pitches.sql."
        : e?.message || String(e));
    }
    setLoading(false);
  }, [supabase, audience, isRaise, isVendor, isPitch, isCreator]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!supabase?.channel) return;
    let t = null;
    const again = () => { clearTimeout(t); t = setTimeout(load, 500); };
    const ch = supabase.channel(`outreach_${audience}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "outreach_templates" }, again)
      .on("postgres_changes", { event: "*", schema: "public", table: isRaise ? "raise_touches" : isPitch ? "press_pitches" : "outreach_sends" }, again)
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [supabase, audience, isRaise, isPitch, load]);

  const pressSynced = useRef(false);
  useEffect(() => {
    if (!isPitch || pressSynced.current || !pitches.some((p) => ["drafted", "sent"].includes(p.status))) return;
    pressSynced.current = true;
    syncPress().then((j) => {
      if (j.sent || j.replies || j.discarded) { setNote(`Gmail checked — ${j.sent} sent, ${j.replies} repl${j.replies === 1 ? "y" : "ies"}${j.discarded ? `, ${j.discarded} draft${j.discarded === 1 ? "" : "s"} deleted unsent` : ""}.`); load(); }
    }).catch((e) => setErr(e?.message || String(e)));
  }, [isPitch, pitches, load]);

  const autoSynced = useRef(false);
  useEffect(() => {
    if (!isRaise || autoSynced.current || !touches.some((t) => ["drafted", "sent"].includes(t.status))) return;
    autoSynced.current = true;
    syncRaise().then((j) => {
      if (j.sent || j.replies) { setNote(`Gmail checked — ${j.sent} newly sent, ${j.replies} new repl${j.replies === 1 ? "y" : "ies"}.`); load(); }
    }).catch((e) => setErr(e?.message || String(e)));
  }, [isRaise, touches, load]);

  const groupByForResults = useCallback((x) => (isRaise ? (x ? raiseGroup("type", x, { events, paths }) : "Other") : (x ? retailTypeOf(x) : "Other")), [isRaise, events, paths]);
  const rows = useMemo(() => (isRaise ? raiseSendRows(touches, prospects, groupByForResults) : isPitch ? (isCreator ? creatorSendRows(pitches, prLog) : pressSendRows(pitches, prLog)) : isVendor ? vendorSendRows(sends, cards) : retailSendRows(sends, accounts, groupByForResults)), [isRaise, isVendor, isPitch, isCreator, touches, prospects, sends, accounts, cards, pitches, prLog, groupByForResults]);
  const lbAll = useMemo(() => leaderboard(rows, templates, { by: "template" }), [rows, templates]);
  const sentCountsFor = useCallback((tid) => {
    const out = {};
    for (const r of (isRaise ? touches.filter((t) => t.template_id === tid && ["drafting", "drafted", "sent", "replied"].includes(t.status)) : isPitch ? pitches.filter((p) => p.template_id === tid && p.status !== "discarded") : sends.filter((s) => s.template_id === tid && ["queued", "sending", "sent"].includes(s.status)))) {
      if (r.subject_key) out[r.subject_key] = (out[r.subject_key] || 0) + 1;
    }
    return out;
  }, [isRaise, isPitch, touches, sends, pitches]);

  const live = templates.filter((t) => t.status === "active");
  const drafts = templates.filter((t) => t.status === "draft");
  const sent90 = rows.filter((r) => Date.now() - Date.parse(r.sent_at) < 90 * DAY);
  const pos90 = sent90.filter((r) => sendOutcome(r) === "positive").length;
  const toLabel = rows.filter((r) => sendOutcome(r) === "to_label");
  const leader = lbAll.find((r) => r.verdict === "leading") || null;

  const writeVariants = (base) => { setView("templates"); setGenOpen({ base: base || leader?.template_id || null, t: Date.now() }); };

  if (loading) return <div style={{ padding: 24 }}><Skeleton C={C} rows={5} /></div>;

  return (
    <div>
      <PageHeader C={C} title={isRaise ? "Investor outreach" : isPress ? "Press pitches" : isCreator ? "Creator outreach" : isVendor ? "Vendor outreach" : "Retail outreach"}
        info={isRaise && !cfg.outreach.enabled ? <Pill C={C} tone="amber" strong>Outreach off · turn on in Raise › Settings</Pill> : null}
        right={<>
          <Segmented C={C} label="Outreach view" value={view} onChange={setView}
            options={[{ value: "templates", label: "Templates" }, { value: "send", label: "Send" }, { value: "results", label: `Results${toLabel.length ? ` · ${toLabel.length}` : ""}` }]} />
        </>} />
      {err && <Banner C={C} t="rose" onClose={() => setErr(null)}>{err}</Banner>}
      {note && <Banner C={C} t="teal" onClose={() => setNote(null)}>{note}</Banner>}

      <TileRow min={220}>
        <Tile C={C} tone={live.length ? "teal" : "amber"} value={live.length} label="Live templates" sub={`${live.reduce((n, t) => n + (t.subjects || []).filter((s) => s.text).length, 0)} subject lines · ${drafts.length} draft${drafts.length === 1 ? "" : "s"}`} onClick={() => setView("templates")} />
        <Tile C={C} value={sent90.length} label="Emails sent" sub={isRaise ? "Investor first emails · 90 days" : isPitch ? `${isCreator ? "Emails" : "Pitches"} sent · ${pitches.filter((p) => p.status === "drafted").length} waiting in Drafts` : isVendor ? `Series emails · ${sends.filter((s) => s.status === "queued").length} queued` : `Last 90 days · ${sends.filter((s) => s.status === "queued").length} queued`} onClick={() => setView("send")} />
        <Tile C={C} value={sent90.length ? pct(pos90 / sent90.length) : "—"} tone={pos90 ? "teal" : undefined} label="Positive replies" sub={`${pos90} of ${sent90.length} · confirmed by you`} onClick={() => setView("results")} />
        {toLabel.length
          ? <Tile C={C} loud tone="rose" value={toLabel.length} label="Replies to label" sub="Claude labelled them — confirm or change" onClick={() => setView("results")} />
          : <Tile C={C} tone={leader ? "gold" : undefined} value={leader ? pct(leader.rate) : "—"} label={leader ? `Best: ${leader.template?.name || "template"}` : "No leader yet"} sub={leader ? `${leader.positive} of ${leader.sent} · likely ${pct(leader.lo)}–${pct(leader.hi)}` : `A template leads once it has ${10}+ sends and a positive reply`} onClick={() => setView("results")} />}
      </TileRow>

      {view === "templates" && (
        <TemplatesView C={C} supabase={supabase} audience={audience} templates={templates} setTemplates={setTemplates} selId={selId} setSelId={setSelId}
          lb={lbAll} rowsAll={rows} cfg={cfg} facts={facts} setFacts={setFacts} sample={isRaise ? raiseVars(prospects.find((p) => p.email) || { name: "Jeff Carter", firm: "Lantern Ventures" }) : isPress ? pressVars(pressAudience(prLog).find((e) => pressEmail(e)) || { contact: "Kirk Mason", outlet: "InsideHook", evidenceTitle: "the Dry January guide" }) : isCreator ? creatorVars(creatorAudience(prLog).find((e) => creatorEmail(e)) || creatorAudience(prLog)[0] || { name: "Sam Rivera", handle: "samsips", platform: "IG" }) : isVendor ? vendorVars(vendorAudience(cards).find((c) => vendorEmail(c)) || { name: "CanSupply", contact: { name: "Nate Cole" } }) : retailVars(accounts.find((a) => a.email) || { name: "The Muddy Root", city: "Orlando" })}
          genOpen={genOpen} setErr={setErr} setNote={setNote} onOpenRaiseSettings={onOpenRaiseSettings} reload={load} />
      )}
      {view === "send" && (isRaise
        ? <RaiseSend C={C} supabase={supabase} templates={templates} cfg={cfg} onOpenRaiseSettings={onOpenRaiseSettings} prospects={prospects} events={events} touches={touches} paths={paths} sentCountsFor={sentCountsFor} reload={load} setErr={setErr} setNote={setNote} />
        : isPitch ? <PressSend C={C} audience={audience} templates={templates} prLog={prLog} pitches={pitches} reload={load} setErr={setErr} setNote={setNote} />
        : isVendor ? <VendorSend C={C} supabase={supabase} templates={templates} cards={cards} sends={sends} reload={load} setErr={setErr} setNote={setNote} />
        : <RetailSend C={C} supabase={supabase} templates={templates} accounts={accounts} sends={sends} stateRules={stateRules} sentCountsFor={sentCountsFor} reload={load} setErr={setErr} setNote={setNote} />)}
      {view === "results" && (
        <ResultsView C={C} supabase={supabase} audience={audience} rows={rows} templates={templates} reload={load} setErr={setErr} setNote={setNote} onWriteVariants={writeVariants} />
      )}
      <div style={{ fontSize: 12.5, color: C.faint, marginTop: 8 }}>
        <MoreInfo>
          {isRaise
            ? "Investor email goes out as Gmail drafts, one per investor, through every Raise check (approved facts only, no valuation or return language, never “need”, confirmed-eligible investors only, nothing while outreach is off). You press Send in Gmail. Each draft remembers its template and subject line; Check Gmail reads replies and Claude labels them for you to confirm."
            : isPress ? "Press pitches go to the press list (Creators & Press › Press): everyone with an email who hasn't declined or run coverage yet. Draft pitches puts one Gmail draft per person in the mailbox you pick — nothing is sent. Rewrite the line in brackets for each person, then press Send in Gmail or Mail. Each person gets a template once. Gmail is checked when this opens and every hour: a sent draft reads Pitched, a reply Replied (Claude labels it for you to confirm on Results), a deleted draft drops off."
            : isCreator ? "Creator emails go to the creators on Creators & Press › Creators: everyone with an email who isn't Dropped — a Shortlist creator only once Dylan has picked them. Draft emails puts one Gmail draft per person in the mailbox you pick — nothing is sent. Rewrite the line in brackets for each person, then press Send in Gmail or Mail. We ask for a post, nicely — never as a condition of the cans — and whoever posts tags it #gifted / #ad. Each person gets a template once. Gmail is checked when this opens and every hour: a sent draft reads Emailed and moves their card to Contacted; a reply reads Replied (Claude labels it for you to confirm on Results); a deleted draft drops off."
            : isVendor ? `Every active vendor card with a contact email is on the list — a new card joins by itself, a retired one drops off. Start puts email 1 in Dylan's Drafts for each vendor you pick, set to go the next morning at 6am Vancouver time; when it goes, the next one is drafted for ${SERIES.gapDays} days later at 6am (a Saturday or Sunday moves to Monday), as a reply in email 1's thread. Whatever Dylan changes in a draft is what's sent. Each email carries ${A.company}'s address and an opt-out line. A reply, a bounce, a “no thanks” or retiring the vendor stops the rest.`
            : `Retail email is sent from Dylan's Gmail ${RETAIL_DELAY_DAYS} days after you press Send, from 6am Vancouver time on a weekday: ${SEND_RULES.dailyCap} a day at most, ${SEND_RULES.gapMinutes} minutes apart, one recipient per email, with ${A.company}'s address and an opt-out line. A “no thanks” reply opts the account out of all future email.`}
        </MoreInfo>
      </div>
    </div>
  );
}

function Banner({ C, t, children, onClose }) {
  const k = tone(C, t);
  return (
    <div className="tv-toast" style={{ background: k.tint, border: "1px solid " + k.line, color: k.fg, borderRadius: 12, padding: "10px 14px", marginBottom: 16, display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14 }}>
      <div style={{ flex: 1 }}>{children}</div>
      <button onClick={onClose} aria-label="Dismiss" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 16, fontWeight: 800 }}>✕</button>
    </div>
  );
}

const statusTone = { active: "teal", draft: "amber", retired: undefined };
const statusLabel = { active: "Live", draft: "Draft", retired: "Retired" };

const NO_WRITER = new Set(["vendor", "press", "creator"]);

function TemplatesView({ C, supabase, audience, templates, setTemplates, selId, setSelId, lb, rowsAll, cfg, facts, setFacts, sample, genOpen, setErr, setNote, onOpenRaiseSettings, reload }) {
  const [filter, setFilter] = useState("live");
  const shown = templates.filter((t) => (filter === "all" ? true : t.status !== "retired")).sort((a, b) => ({ active: 0, draft: 1, retired: 2 }[a.status] - { active: 0, draft: 1, retired: 2 }[b.status]) || String(b.updated_at).localeCompare(String(a.updated_at)));
  const sel = templates.find((t) => t.id === selId) || shown[0] || null;
  const statOf = (id) => lb.find((r) => r.template_id === id);

  const add = async () => {
    const row = { audience, name: "New template", subjects: [{ key: "A", text: "" }], body_html: "<p>Hi {{first_name}},</p><p></p>", status: "draft", written_by: "hendra" };
    const { data, error } = await supabase.from("outreach_templates").insert(row).select("*").single();
    if (error) return setErr(error.message);
    setTemplates((p) => [...p, data]); setSelId(data.id);
  };

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <Card C={C} title="Templates" style={{ flex: "1 1 300px", maxWidth: 380 }} right={<Segmented C={C} label="Which templates" value={filter} onChange={setFilter} options={[{ value: "live", label: "Live" }, { value: "all", label: "All" }]} />}>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((t) => {
            const s = statOf(t.id);
            const on = sel?.id === t.id;
            const lead = s?.verdict === "leading";
            return (
              <button key={t.id} onClick={() => setSelId(t.id)}
                style={{ textAlign: "left", font: "inherit", color: C.text, cursor: "pointer", background: on ? (C.accTint || C.inset) : C.inset, borderStyle: "solid", borderWidth: "1px 1px 1px 5px", borderColor: (() => { const side = on ? (C.accSolid || C.text) : C.border; return `${side} ${side} ${side} ${lead ? C.goldText : t.status === "active" ? C.tealDot : t.status === "draft" ? C.amberDot : C.faint}`; })(), boxShadow: on ? `inset 0 0 0 1px ${C.accSolid || C.text}` : "none", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 15, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name || "Untitled"}</span>
                  <Pill C={C} tone={lead ? "gold" : statusTone[t.status]} strong>{lead ? "Leading" : statusLabel[t.status]}</Pill>
                </div>
                <div style={{ fontSize: 13.5, color: C.text2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{(t.subjects || []).filter((x) => x.text).map((x) => `${x.key}: ${x.text}`).join(" · ") || "No subject yet"}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1, height: 7, background: C.bg, borderRadius: 999, overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: pct(s?.rate || 0), background: C.tealDot }} /></div>
                  <span style={{ fontSize: 12.5, color: C.text2, fontWeight: 700, ...NUM }}>{s ? `${s.positive} of ${s.sent} positive` : "Not sent yet"}</span>
                </div>
                {t.written_by === "claude" && t.status === "draft" && <span style={{ fontSize: 12.5, color: C.violet, fontWeight: 700 }}>✦ Written by Claude · read before sending</span>}
              </button>
            );
          })}
          {!shown.length && <div style={{ color: C.text2, fontSize: 14 }}>No templates yet. Start one, or let Claude write a few.</div>}
          <Button C={C} onClick={add}>+ Template</Button>
        </div>
      </Card>

      {sel ? <TemplateEditor key={sel.id} C={C} supabase={supabase} audience={audience} tpl={sel} setTemplates={setTemplates} setSelId={setSelId} rowsAll={rowsAll} cfg={cfg} facts={facts} sample={sample} setErr={setErr} />
        : <Card C={C} style={{ flex: "999 1 480px" }}><div style={{ color: C.text2 }}>Pick a template, or start one.</div></Card>}

      <div style={{ flex: "1 1 300px", maxWidth: 380, display: "flex", flexDirection: "column", gap: 20 }}>
        {!NO_WRITER.has(audience) && <GeneratePanel C={C} supabase={supabase} audience={audience} templates={templates} lb={lb} genOpen={genOpen} setErr={setErr} setNote={setNote} onMade={async (ids) => { await reload(); if (ids[0]) setSelId(ids[0]); }} />}
        {sel && <ChecksCard C={C} audience={audience} tpl={sel} cfg={cfg} facts={facts} />}
        {!NO_WRITER.has(audience) && <FactsCard C={C} supabase={supabase} audience={audience} cfg={cfg} facts={facts} setFacts={setFacts} setErr={setErr} onOpenRaiseSettings={onOpenRaiseSettings} />}
        <PlaybookCard C={C} audience={audience} />
      </div>
    </div>
  );
}

function TemplateEditor({ C, supabase, audience, tpl, setTemplates, setSelId, rowsAll, cfg, facts, sample, setErr }) {
  const [d, setD] = useState(() => ({ name: tpl.name, subjects: tpl.subjects?.length ? tpl.subjects : [{ key: "A", text: "" }], body_html: tpl.body_html || "", series_step: tpl.series_step ?? null, line: tpl.line ?? null }));
  const sentHereN = rowsAll.filter((r) => r.template_id === tpl.id).length;
  const [mode, setMode] = useState(sentHereN ? "preview" : "write");
  const [previewKey, setPreviewKey] = useState(d.subjects[0]?.key || "A");
  const [saved, setSaved] = useState(null);
  const pending = useRef(null);
  const ta = useRef(null);
  const sentHere = rowsAll.filter((r) => r.template_id === tpl.id);
  const locked = sentHere.length > 0;

  const flush = useCallback(async (next) => {
    const patch = { name: next.name, subjects: next.subjects, body_html: sanitizeHtml(next.body_html), series_step: next.series_step ?? null, line: next.line ?? null, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("outreach_templates").update(patch).eq("id", tpl.id);
    if (error) return setErr(error.message);
    setTemplates((p) => p.map((t) => (t.id === tpl.id ? { ...t, ...patch } : t)));
    setSaved(new Date());
  }, [supabase, tpl.id, setTemplates, setErr]);
  const edit = (patch) => setD((prev) => {
    const next = { ...prev, ...patch };
    clearTimeout(pending.current);
    pending.current = setTimeout(() => { pending.current = null; flush(next); }, 600);
    return next;
  });
  const latest = useRef(d); latest.current = d;
  useEffect(() => () => { if (pending.current) { clearTimeout(pending.current); flush(latest.current); } }, [flush]);

  const setStatus = async (status) => {
    const { error } = await supabase.from("outreach_templates").update({ status, updated_at: new Date().toISOString() }).eq("id", tpl.id);
    if (error) return setErr(error.message);
    setTemplates((p) => p.map((t) => (t.id === tpl.id ? { ...t, status } : t)));
  };
  const duplicate = async () => {
    const { data, error } = await supabase.from("outreach_templates").insert({ audience, name: `${d.name} (copy)`, subjects: d.subjects, body_html: sanitizeHtml(d.body_html), status: "draft", based_on: tpl.id, angle: tpl.angle, series_step: d.series_step ?? null, line: d.line ?? null, written_by: "hendra" }).select("*").single();
    if (error) return setErr(error.message);
    setTemplates((p) => [...p, data]); setSelId(data.id);
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${d.name}”? It hasn't been sent, so nothing else changes.`)) return;
    const { error } = await supabase.from("outreach_templates").delete().eq("id", tpl.id);
    if (error) return setErr(error.message);
    setTemplates((p) => p.filter((t) => t.id !== tpl.id)); setSelId(null);
  };

  const insert = (before, after = "") => {
    const el = ta.current;
    const v = d.body_html;
    const s = el ? el.selectionStart : v.length, e = el ? el.selectionEnd : v.length;
    edit({ body_html: v.slice(0, s) + before + v.slice(s, e) + after + v.slice(e) });
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = e + before.length + after.length; } });
  };
  const subjStat = (k) => { const r = sentHere.filter((x) => x.subject_key === k); return { n: r.length, pos: r.filter((x) => sendOutcome(x) === "positive").length }; };
  const email = renderEmail({ ...tpl, ...d }, previewKey, sample, audience);
  const inputStyle = { background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 12px", fontSize: 14, color: C.text, font: "inherit", width: "100%", boxSizing: "border-box" };

  return (
    <Card C={C} style={{ flex: "999 1 480px" }}
      title={<input value={d.name} onChange={(e) => edit({ name: e.target.value })} disabled={locked} aria-label="Template name" style={{ ...inputStyle, fontSize: 17, fontWeight: 800, background: "transparent", border: "1px solid transparent", padding: "4px 6px", flex: 1 }} />}
      right={<div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Pill C={C} tone={statusTone[tpl.status]} strong>{statusLabel[tpl.status]}</Pill>
        <span style={{ fontSize: 12.5, color: C.faint }}>{locked ? "Kept as sent" : saved ? `Saved ${saved.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Saves as you type"}</span>
        {tpl.status !== "active" && tpl.status !== "retired" && <Button C={C} kind="primary" onClick={() => setStatus("active")}>Make live</Button>}
        {tpl.status === "active" && <Button C={C} onClick={() => setStatus("retired")}>Retire</Button>}
        {tpl.status === "retired" && <Button C={C} onClick={() => setStatus("active")}>Bring back</Button>}
        <Button C={C} onClick={duplicate}>Duplicate</Button>
        {!locked && <Button C={C} onClick={remove}>Delete</Button>}
      </div>}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {locked && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "10px 14px" }}>
            <span style={{ fontSize: 14, color: C.text, flex: "1 1 260px" }}>This email has gone to {sentHere.length} {sentHere.length === 1 ? "person" : "people"}, so it's kept exactly as it went out. Edit a copy to change it — the copy starts as a draft.</span>
            <Button C={C} kind="primary" onClick={duplicate}>Edit a copy</Button>
          </div>
        )}
        <div>
          <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700, marginBottom: 6 }}>Subject lines <MoreInfo inline>Each recipient gets one, dealt evenly so no group skews a line. 2–4 words get the most replies.</MoreInfo></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {d.subjects.map((s, i) => {
              const st = subjStat(s.key);
              return (
                <div key={s.key} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <Pill C={C} tone="violet" strong>{s.key}</Pill>
                  <input value={s.text} disabled={locked} placeholder="Subject line" onChange={(e) => edit({ subjects: d.subjects.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} style={{ ...inputStyle, flex: 1 }} />
                  {!locked && (
                    <select value="" aria-label={`Add a field to subject ${s.key}`} onChange={(e) => { const k = e.target.value; if (!k) return; edit({ subjects: d.subjects.map((x, j) => (j === i ? { ...x, text: `${x.text}${x.text && !/\s$/.test(x.text) ? " " : ""}{{${k}}}` } : x)) }); }}
                      style={{ background: C.inset, color: C.violet, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 6px", font: "inherit", fontSize: 13, fontWeight: 700, maxWidth: 120 }}>
                      <option value="">+ Field</option>
                      {MERGE_FIELDS[audience].filter((f) => f.key !== "deck_link").map((f) => <option key={f.key} value={f.key}>{chipLabel(f)}</option>)}
                    </select>
                  )}
                  <span style={{ fontSize: 12.5, color: C.text2, width: 120, textAlign: "right", ...NUM }}>{st.n ? `${st.n} sent · ${st.pos} positive` : "not sent"}</span>
                  {!locked && d.subjects.length > 1 && <button aria-label={`Remove subject ${s.key}`} onClick={() => edit({ subjects: d.subjects.filter((_, j) => j !== i) })} style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontSize: 15, fontWeight: 800 }}>✕</button>}
                </div>
              );
            })}
            {!locked && d.subjects.length < 4 && <div><Button C={C} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }} onClick={() => edit({ subjects: [...d.subjects, { key: nextSubjectLetter(d.subjects), text: "" }] })}>+ Subject line</Button></div>}
          </div>
        </div>
        {audience === "retail" && (
          <label style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Promotes <MoreInfo inline>Which line the email sells. An INSPIRE email is held for an account in a state where INSPIRE can't be sold, and needs a tick where the state's rules ask for a check first; an HYDRATION email only where the state carries a kava note (NY). Rules: Retail › Accounts › an account's State rules card.</MoreInfo>
            <select value={d.line ?? ""} disabled={locked} onChange={(e) => edit({ line: e.target.value || null })} style={{ display: "block", marginTop: 5, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 10px", font: "inherit", fontSize: 14 }}>
              <option value="">HYDRATION</option>
              <option value="inspire">INSPIRE</option>
            </select>
          </label>
        )}
        {audience === "raise" && (
          <label style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Sent as <MoreInfo inline>A first touch carries the deck link and starts the pitch sequence. A rapport series introduces TenPlus first: no deck link, email 1 before any pitch, each next email at least {RAPPORT_GAP_DAYS} days after the last was sent, stopped by a reply.</MoreInfo>
            <select value={d.series_step ?? ""} disabled={locked} onChange={(e) => edit({ series_step: e.target.value ? Number(e.target.value) : null })} style={{ display: "block", marginTop: 5, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 10px", font: "inherit", fontSize: 14 }}>
              <option value="">First touch (with the deck link)</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>Rapport series · email {n}</option>)}
            </select>
          </label>
        )}
        {audience === "vendor" && (
          <label style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Sent as <MoreInfo inline>The vendor series is five emails: email 1 the morning after Start, each next one {SERIES.gapDays} days later, at 6am Vancouver time on a weekday, emails 2–5 as replies in email 1's thread. Each number needs one live or draft template; with two, the newest is used.</MoreInfo>
            <select value={d.series_step ?? ""} disabled={locked} onChange={(e) => edit({ series_step: e.target.value ? Number(e.target.value) : null })} style={{ display: "block", marginTop: 5, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 10px", font: "inherit", fontSize: 14 }}>
              <option value="">Not in the series</option>
              {Array.from({ length: VENDOR_SERIES.steps }, (_, i) => i + 1).map((n) => <option key={n} value={n}>Vendor series · email {n}</option>)}
            </select>
          </label>
        )}
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700, flex: 1 }}>Body</div>
            <Segmented C={C} label="Body view" value={mode} onChange={setMode} options={[...(locked ? [] : [{ value: "write", label: "Write" }]), { value: "preview", label: "Preview" }, ...(locked ? [] : [{ value: "html", label: "HTML" }])]} />
          </div>
          {mode === "html" && !locked && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8, alignItems: "center" }}>
              <Button C={C} style={{ minHeight: 30, padding: "4px 10px", fontSize: 13 }} onClick={() => insert("<b>", "</b>")}><b>B</b></Button>
              <Button C={C} style={{ minHeight: 30, padding: "4px 10px", fontSize: 13 }} onClick={() => insert("<i>", "</i>")}><i>I</i></Button>
              <Button C={C} style={{ minHeight: 30, padding: "4px 10px", fontSize: 13 }} onClick={() => insert("<p>", "</p>")}>¶</Button>
              {audience === "raise" && <Button C={C} style={{ minHeight: 30, padding: "4px 10px", fontSize: 13 }} onClick={() => insert('<a href="{{deck_link}}">', "</a>")}>Deck link</Button>}
              <span style={{ fontSize: 12.5, color: C.text2, marginLeft: 6 }}>Insert:</span>
              {MERGE_FIELDS[audience].filter((f) => f.key !== "deck_link").map((f) => (
                <button key={f.key} onClick={() => insert(`{{${f.key}}}`)} title={f.label} style={{ border: "none", cursor: "pointer", font: "inherit", fontSize: 13, fontWeight: 700, color: C.violet, background: C.violetTint, borderRadius: 6, padding: "3px 7px" }}>{`{{${f.key}}}`}</button>
              ))}
              <Button C={C} style={{ minHeight: 30, padding: "4px 10px", fontSize: 13, marginLeft: "auto" }} onClick={() => { const t = window.prompt("Paste plain text — paragraphs become <p>"); if (t) edit({ body_html: textToHtml(t) }); }}>Paste text</Button>
            </div>
          )}
          {mode === "write" && !locked
            ? <RichBody key={`${tpl.id}-write`} C={C} audience={audience} value={d.body_html} onChange={(html) => edit({ body_html: html })} />
            : mode === "html" && !locked
            ? <textarea ref={ta} value={d.body_html} onChange={(e) => edit({ body_html: e.target.value })} spellCheck rows={14} aria-label="Body HTML"
                style={{ ...inputStyle, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13, lineHeight: 1.55, resize: "vertical" }} />
            : <div>
                {d.subjects.filter((s) => s.text).length > 1 && <div style={{ marginBottom: 8 }}><Segmented C={C} label="Preview subject" value={previewKey} onChange={setPreviewKey} options={d.subjects.filter((s) => s.text).map((s) => ({ value: s.key, label: `Subject ${s.key}` }))} /></div>}
                <EmailPreview C={C} to={audience === "raise" ? `${sample.first_name} · ${sample.firm || ""}` : audience === "press" ? `${sample.first_name} · ${sample.outlet}` : audience === "creator" ? `${sample.first_name} · ${sample.handle}` : audience === "vendor" ? `${sample.first_name} · ${sample.company}` : sample.bar} email={email} />
              </div>}
        </div>
      </div>
    </Card>
  );
}

function EmailPreview({ email, to, compact }) {
  return (
    <div style={{ background: "#FAFAFA", color: "#1F1F24", borderRadius: 12, padding: compact ? "14px 16px" : "18px 22px", fontFamily: "Arial, Helvetica, sans-serif", fontSize: compact ? 13.5 : 14.5, lineHeight: 1.6 }}>
      <div style={{ fontSize: 12.5, color: "#6B6B72", borderBottom: "1px solid #E2DED8", paddingBottom: 8, marginBottom: 10 }}>
        {to ? <>To: <b>{to}</b> · </> : null}Subject: <b>{email.subject || "—"}</b>
      </div>
      <div className="outreach-email" dangerouslySetInnerHTML={{ __html: email.html }} />
      {email.missing?.length > 0 && <div style={{ marginTop: 10, fontSize: 12.5, color: "#9A4A0B" }}>Nothing to fill for {email.missing.map((m) => `{{${m}}}`).join(", ")} on this recipient — it would be left blank.</div>}
    </div>
  );
}

function ChecksCard({ C, audience, tpl, cfg, facts }) {
  const checks = copyChecks(audience, { subjects: tpl.subjects || [], body_html: tpl.body_html, cfg, facts, series_step: tpl.series_step });
  const score = copyScore(checks);
  const icon = { ok: ["✓", C.tealText], warn: ["!", C.amber], hold: ["✕", C.rose] };
  return (
    <Card C={C} title="Checks on this copy" right={score != null && <Pill C={C} tone={score >= 80 ? "teal" : score >= 50 ? "amber" : "rose"} strong>Copy score {score}</Pill>}>
      {checks.map((c, i) => (
        <div key={i} style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: i ? "1px solid " + C.border : "none" }}>
          <span style={{ color: icon[c.level][1], fontWeight: 900, width: 14 }}>{icon[c.level][0]}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{c.title}</div>
            {c.detail && <div style={{ fontSize: 12.5, color: C.text2 }}>{c.detail}</div>}
          </div>
        </div>
      ))}
    </Card>
  );
}

function FactsCard({ C, supabase, audience, cfg, facts, setFacts, setErr, onOpenRaiseSettings }) {
  const [draft, setDraft] = useState(facts.join("\n"));
  useEffect(() => setDraft(facts.join("\n")), [facts]);
  if (audience === "raise") {
    return (
      <Card C={C} title="Approved facts" right={onOpenRaiseSettings && <Button C={C} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }} onClick={onOpenRaiseSettings}>Edit in Settings ›</Button>}>
        {cfg.approved_facts.length
          ? <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6, fontSize: 14, color: C.text }}>{cfg.approved_facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
          : <div style={{ fontSize: 14, color: C.amber }}>No approved facts yet — investor copy can't state any number until there are.</div>}
      </Card>
    );
  }
  const save = async () => {
    const list = draft.split("\n").map((s) => s.trim()).filter(Boolean);
    const { error } = await supabase.from("settings").upsert({ key: "outreach_retail_facts", value: JSON.stringify(list) }, { onConflict: "key" });
    if (error) return setErr(error.message);
    setFacts(list.length ? list : DEFAULT_RETAIL_FACTS);
  };
  return (
    <Card C={C} title="Facts Claude may use">
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} rows={5} aria-label="Retail facts, one per line"
        style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 12px", fontSize: 13.5, color: C.text, font: "inherit", lineHeight: 1.5, resize: "vertical" }} />
      <MoreInfo style={{ fontSize: 12.5, color: C.text2, marginTop: 6 }}>One per line. Written copy states only these — add wholesale price, case size and minimums here once they're set, and every number in a retail email is checked against them.</MoreInfo>
    </Card>
  );
}

function PlaybookCard({ C, audience }) {
  const pb = COPY_PLAYBOOK[audience];
  return (
    <Card C={C} title="The copy playbook">
      <ol style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6, fontSize: 13.5, color: C.text, lineHeight: 1.45 }}>
        {pb.structure.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      <MoreInfo style={{ fontSize: 12.5, color: C.text2, marginTop: 8, lineHeight: 1.5 }}>
        {`${pb.body.minWords}–${pb.body.idealMax} words (never over ${pb.body.maxWords}), grade-5 reading level, one question that is the ask, at most one link, subject lines of 2–${pb.subject.idealMax} words. ${pb.notes.join(" ")} Sources and numbers: docs/outreach/copy-playbook.md.`}
      </MoreInfo>
    </Card>
  );
}

function GeneratePanel({ C, supabase, audience, templates, lb, genOpen, setErr, setNote, onMade }) {
  const liveish = templates.filter((t) => t.status !== "retired" && (t.body_html || "").trim());
  const leaderId = lb.find((r) => r.verdict === "leading")?.template_id || null;
  const [base, setBase] = useState(genOpen?.base || leaderId || "");
  const [angles, setAngles] = useState([]);
  const [group, setGroup] = useState("");
  const [count, setCount] = useState(3);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (genOpen?.base) setBase(genOpen.base); }, [genOpen]);
  const groups = audience === "raise" ? ["Operator angels", "CPG funds", "Strategic investors", "Angels", "Family offices"] : ["Kava bars", "Premium clubs & lifestyle", "Retail stores"];
  const toggle = (k) => setAngles((a) => (a.includes(k) ? a.filter((x) => x !== k) : a.length >= count ? [...a.slice(1), k] : [...a, k]));
  const run = async () => {
    setBusy(true);
    const id = jobId();
    try {
      await authFetch("/.netlify/functions/outreach-background", { method: "POST", body: JSON.stringify({ job_id: id, action: "generate", audience, base_template_id: base || null, angles, group: group || null, count }) });
      const t0 = Date.now();
      while (Date.now() - t0 < 180000) {
        await new Promise((r) => setTimeout(r, 2500));
        const { data } = await supabase.from("outreach_jobs").select("*").eq("id", id).maybeSingle();
        if (data?.status === "done") { const ids = data.result?.template_ids || []; setNote(`Claude wrote ${ids.length} draft${ids.length === 1 ? "" : "s"} — read and edit before making them live.`); onMade(ids); setBusy(false); return; }
        if (data?.status === "failed") throw new Error(data.error || "Writing failed");
      }
      throw new Error("Still writing after 3 minutes — the drafts will appear here when they land");
    } catch (e) { setErr(e?.message || String(e)); }
    setBusy(false);
  };
  const chip = (on) => ({ border: "1px solid " + (on ? (C.accSolid || C.text) : C.border), background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2, font: "inherit", fontSize: 13, fontWeight: 700, padding: "5px 11px", borderRadius: 999, cursor: "pointer" });
  return (
    <Card C={C} title={<span style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 17, fontWeight: 800, color: C.text }}><span style={{ color: C.violet }}>✦</span>Write new variants</span>} style={{ borderColor: C.violetDot }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Start from
          <select value={base} onChange={(e) => setBase(e.target.value)} style={{ display: "block", width: "100%", marginTop: 5, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 10px", font: "inherit", fontSize: 14 }}>
            <option value="">The playbook only</option>
            {liveish.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === leaderId ? " · leading" : ""}</option>)}
          </select>
        </label>
        <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Angles <MoreInfo inline>One per variant, so the test teaches something. Leave empty to let Claude pick.</MoreInfo></div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{ANGLES[audience].map((a) => <button key={a.key} title={a.hint} onClick={() => toggle(a.key)} style={chip(angles.includes(a.key))}>{a.label}</button>)}</div>
        <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>For</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{["", ...groups].map((g) => <button key={g || "all"} onClick={() => setGroup(g)} style={chip(group === g)}>{g || "Everyone"}</button>)}</div>
        <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>How many</div>
        <Segmented C={C} label="How many variants" value={count} onChange={(n) => { setCount(n); setAngles((a) => a.slice(0, n)); }} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} />
        <button onClick={run} disabled={busy} style={{ marginTop: 4, border: "1px solid " + C.violetDot, background: C.violetTint, color: C.violet, font: "inherit", fontSize: 14, fontWeight: 800, padding: "10px 14px", borderRadius: 10, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "✦ Writing… about 30 seconds" : `✦ Write ${count} drafts`}
        </button>
      </div>
    </Card>
  );
}

function Check({ C, on, mixed, onClick, label }) {
  return (
    <button role="checkbox" aria-checked={mixed ? "mixed" : !!on} aria-label={label} onClick={onClick}
      style={{ width: 20, height: 20, borderRadius: 6, flex: "none", cursor: "pointer", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 900, padding: 0,
        border: "1.5px solid " + (on || mixed ? C.text : C.borderLight), background: on || mixed ? C.text : "transparent", color: C.bg }}>
      {on ? "✓" : mixed ? "–" : ""}
    </button>
  );
}

function RecipientList({ C, items, picked, setPicked, groupings, groupBy, setGroupBy, subgroupOf, filters = null }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const shown = q ? items.filter((x) => `${x.name} ${x.meta}`.toLowerCase().includes(q.toLowerCase())) : items;
  const groups = useMemo(() => {
    const m = new Map();
    for (const x of shown) { if (!m.has(x.group)) m.set(x.group, []); m.get(x.group).push(x); }
    return [...m.entries()].sort((a, b) => (a[1][0]?.rank != null && b[1][0]?.rank != null ? a[1][0].rank - b[1][0].rank : 0) || b[1].length - a[1].length);
  }, [shown]);
  const readyIds = (list) => list.filter((x) => !x.block).map((x) => x.id);
  const tickIds = (list) => { const r = readyIds(list); return r.length ? r : list.filter((x) => !x.block?.soft).map((x) => x.id); };
  const setMany = (ids, on) => setPicked((p) => { const n = new Set(p); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const tri = (list) => { const k = list.filter((x) => picked.has(x.id)).length; const want = tickIds(list).length; const on = k > 0 && k >= want; return { on, mixed: k > 0 && !on, k }; };
  const tickGroup = (g, list) => {
    const t = tri(list);
    if (t.k) return setMany(list.map((x) => x.id), false);
    const ids = tickIds(list);
    if (ids.length) setMany(ids, true);
    else setOpen((o) => new Set(o).add(g));
  };
  const toggleOpen = (g) => setOpen((o) => { const n = new Set(o); n.has(g) ? n.delete(g) : n.add(g); return n; });
  const row = (x, indent) => (
    <div key={x.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: `9px 18px 9px ${indent}px`, borderTop: "1px solid " + C.border }}>
      <Check C={C} on={picked.has(x.id)} label={x.name} onClick={() => setMany([x.id], !picked.has(x.id))} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.name}</div>
        <div style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{x.meta}{x.link && <> · <a href={x.link} target="_blank" rel="noreferrer" style={{ color: C.tealText }}>their piece ↗</a></>}</div>
      </div>
      {x.block ? <Pill C={C} tone={x.block.tone}>{x.block.label}</Pill> : <Pill C={C} tone="teal">Ready</Pill>}
    </div>
  );
  const groupHead = (g, list, indent, sub) => {
    const t = tri(list);
    const isOpen = open.has(g);
    return (
      <div key={`h-${g}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: `10px 18px 10px ${indent}px`, borderTop: "1px solid " + C.border, background: sub ? "transparent" : C.inset }}>
        <Check C={C} on={t.on} mixed={t.mixed} label={`All ready in ${g}`} onClick={() => tickGroup(g, list)} />
        <button onClick={() => toggleOpen(g)} aria-expanded={isOpen} style={{ background: "none", border: "none", color: C.text, cursor: "pointer", font: "inherit", display: "flex", alignItems: "center", gap: 8, flex: 1, textAlign: "left", padding: 0 }}>
          <span style={{ fontSize: 12, color: C.faint, width: 10 }}>{isOpen ? "▾" : "▸"}</span>
          <span style={{ fontSize: sub ? 14.5 : 15, fontWeight: 800 }}>{g}</span>
          <span style={{ fontSize: 12.5, color: C.faint, fontWeight: 600 }}>{readyIds(list).length} ready of {list.length}</span>
        </button>
        <span style={{ fontSize: 12.5, color: C.text2, ...NUM }}>{t.k} picked</span>
      </div>
    );
  };
  return (
    <Card C={C} flush style={{ flex: "999 1 520px" }} title="Recipients"
      right={<div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Segmented C={C} label="Group by" value={groupBy} onChange={setGroupBy} options={groupings} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" aria-label="Search recipients" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px", fontSize: 14, color: C.text, font: "inherit", width: 170 }} />
      </div>}>
      {filters && <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "10px 18px", borderTop: "1px solid " + C.border }}>{filters}</div>}
      {groups.map(([g, list]) => {
        const subs = subgroupOf ? (() => { const m = new Map(); for (const x of list) { const s = subgroupOf(x); if (!m.has(s)) m.set(s, []); m.get(s).push(x); } return [...m.entries()].sort((a, b) => b[1].length - a[1].length); })() : null;
        return [
          groupHead(g, list, 18, false),
          ...(open.has(g) || q ? (subs && subs.length > 1
            ? subs.flatMap(([s, sl]) => [groupHead(`${g} › ${s}`, sl, 34, true), ...((open.has(`${g} › ${s}`) || q) ? sl.map((x) => row(x, 64)) : [])])
            : list.map((x) => row(x, 50))) : []),
        ];
      })}
      {!groups.length && <div style={{ padding: 18, color: C.text2 }}>No one matches.</div>}
    </Card>
  );
}

function TemplatePicker({ C, templates, value, onChange }) {
  const usable = templates.filter((t) => t.status !== "retired" && (t.subjects || []).some((s) => s.text) && htmlToText(t.body_html).trim());
  return (
    <label style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>Template
      <select value={value || ""} onChange={(e) => onChange(e.target.value)} style={{ display: "block", width: "100%", marginTop: 5, background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "9px 10px", font: "inherit", fontSize: 14 }}>
        <option value="">Choose a template…</option>
        {usable.map((t) => <option key={t.id} value={t.id}>{t.name} · {(t.subjects || []).filter((s) => s.text).length} subject line{(t.subjects || []).filter((s) => s.text).length === 1 ? "" : "s"}{t.series_step ? ` · rapport ${t.series_step}` : ""}{t.status === "draft" ? " · draft" : ""}</option>)}
      </select>
    </label>
  );
}

function SplitPreview({ C, tpl, assigned }) {
  const n = {};
  for (const k of Object.values(assigned)) if (k) n[k] = (n[k] || 0) + 1;
  return (
    <div>
      <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700, marginBottom: 4 }}>Subject split <MoreInfo inline>Dealt at random, least-sent line first, so the split stays even across batches and no group gets one line more than another.</MoreInfo></div>
      {(tpl.subjects || []).filter((s) => s.text).map((s) => (
        <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0" }}>
          <Pill C={C} tone="violet" strong>{s.key}</Pill><span style={{ flex: 1, fontSize: 14, color: C.text }}>{s.text}</span><b style={{ color: C.text, ...NUM }}>{n[s.key] || 0}</b>
        </div>
      ))}
    </div>
  );
}

function RaiseSend({ C, supabase, templates, cfg, onOpenRaiseSettings, prospects, events, touches, paths, sentCountsFor, reload, setErr, setNote }) {
  const box = cfg.outreach.gmail_account === "dylan" ? "dylan" : "hendra";
  const waitingDrafts = touches.filter((t) => t.status === "drafted" && t.gmail_draft_id).length;
  const setBox = async (m) => {
    if (m === box || waitingDrafts) return;
    const { data, error } = await supabase.from("raise_config").select("config").eq("id", 1).maybeSingle();
    if (error) return setErr(error.message);
    const config = { ...(data?.config || {}), outreach: { ...(data?.config?.outreach || {}), gmail_account: m } };
    const { error: e2 } = await supabase.from("raise_config").update({ config }).eq("id", 1);
    if (e2) return setErr(e2.message);
    setNote(`Investor email now goes from ${MAILBOXES[m]}.`);
    reload();
  };
  const [tplId, setTplId] = useState(() => templates.find((t) => t.status === "active")?.id || "");
  const tpl = templates.find((t) => t.id === tplId) || null;
  const kind = tpl?.series_step ? "rapport" : "first_touch";
  const starts = Number(tpl?.series_step) === 1;
  const plan = useMemo(() => seriesPlan(new Date()), []);
  const [groupBy, setGroupBy] = useState("type");
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(null);
  const [results, setResults] = useState([]);
  const [hideHad, setHideHad] = useState(true);
  const [fitFloor, setFitFloor] = useState(null);
  const had = useMemo(() => hadTemplate(touches, tpl), [touches, tpl]);
  const hiddenHad = hideHad && tpl ? prospects.filter((p) => had.has(p.id)).length : 0;
  const shownProspects = useMemo(
    () => prospects.filter((p) => !(hideHad && tpl && had.has(p.id)) && meetsFit(p, fitFloor)),
    [prospects, had, hideHad, tpl, fitFloor],
  );
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const items = useMemo(() => shownProspects.map((p) => {
    const ev = events[p.event_id] || null;
    const mine = touches.filter((t) => t.prospect_id === p.id);
    let block = null;
    if (!tpl) block = null;
    if (isDoNotContact(p, today)) block = { label: "Do not contact", tone: undefined };
    else {
      const body = tpl ? renderEmail(tpl, (tpl.subjects || [])[0]?.key, raiseVars(p), "raise").text : "x";
      const v = checkDraft({ cfg: { ...cfg, outreach: { ...cfg.outreach, enabled: true } }, prospect: p, event: ev, touches: mine, paths: paths[p.id] || [], kind, subject: "x", body, now, agent: false, series_step: tpl?.series_step ?? null });
      const r = v.refusals[0];
      if (r) block = { label: { not_verified: "Not confirmed eligible", no_recipient: "No email", not_in_round: "Not in the round", replied: "Replied", pending_draft: "Draft waiting in Gmail", not_due: "Already contacted", wrong_touch: /intro/i.test(r.message) ? "Warm intro due first" : "Already contacted", too_early: dueLabel(r.message), stage_past_outreach: "Past outreach", stage_lost: "Passed", nurture: "In nurture", draft_deleted: "You deleted the last draft", low_score: "Under the score floor", cap_reached: "Weekly cap reached", rapport_sent: "Already had this email", rapport_late: "Past the rapport series", rapport_not_started: "Rapport email 1 first", rapport_order: "Earlier email not sent yet" }[r.code] || r.message, tone: ["not_verified", "no_recipient"].includes(r.code) ? "amber" : undefined };
      else if (v.blocked.length) block = { label: "Held: " + v.blocked.map((b) => b.match).slice(0, 2).join(", "), tone: "amber" };
    }
    return { id: p.id, p, name: `${p.name}${p.firm ? ` · ${p.firm}` : ""}`, meta: [p.email || "no email", ev ? (STAGES[ev.stage]?.label || ev.stage) : "not in the round", p.fit_score != null ? `fit ${p.fit_score}` : null].filter(Boolean).join(" · "), group: raiseGroup(groupBy, p, { events, paths }), block };
  }), [shownProspects, events, touches, paths, cfg, tpl, kind, groupBy, today, now]);

  const shownIds = useMemo(() => new Set(items.map((x) => x.id)), [items]);
  useEffect(() => {
    setPicked((p) => { const n = new Set([...p].filter((id) => shownIds.has(id))); return n.size === p.size ? p : n; });
  }, [shownIds]);

  const filterBar = (
    <>
      {tpl && (hiddenHad
        ? <span style={{ fontSize: 13.5, color: C.text2 }}><b style={{ color: C.text, ...NUM }}>{hiddenHad}</b> already had {tpl.series_step ? `Rapport ${tpl.series_step}` : "this email"} · hidden{" "}
            <button onClick={() => setHideHad(false)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: C.tealText, cursor: "pointer", textDecoration: "underline" }}>Show them</button></span>
        : !hideHad && had.size
          ? <span style={{ fontSize: 13.5, color: C.text2 }}>Showing the {had.size} who already had it{" "}
              <button onClick={() => setHideHad(true)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: C.tealText, cursor: "pointer", textDecoration: "underline" }}>Hide them</button></span>
          : <span style={{ fontSize: 13.5, color: C.text2 }}>No one has had this email yet</span>)}
      <label style={{ fontSize: 13.5, color: C.text2, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" }}>Fit
        <select value={fitFloor ?? ""} onChange={(e) => setFitFloor(e.target.value ? Number(e.target.value) : null)} aria-label="Fit score at least"
          style={{ background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "6px 8px", font: "inherit", fontSize: 14 }}>
          {FIT_FLOORS.map((f) => <option key={f ?? "any"} value={f ?? ""}>{f == null ? "Any" : `${f}+`}</option>)}
        </select>
      </label>
      <span style={{ fontSize: 13.5, color: C.faint, ...NUM }}>{items.length} shown</span>
    </>
  );

  const chosen = items.filter((x) => picked.has(x.id));
  const ready = chosen.filter((x) => !x.block);
  const assigned = useMemo(() => (tpl ? assignSubjects(ready.map((x) => x.id), tpl, sentCountsFor(tpl.id)) : {}), [tpl, ready.map((x) => x.id).join(","), sentCountsFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const reasons = {};
  for (const x of chosen.filter((y) => y.block)) reasons[x.block.label] = (reasons[x.block.label] || 0) + 1;
  const sample = ready[0]?.p || chosen[0]?.p || prospects.find((p) => p.email);
  const waiting = touches.filter((t) => t.template_id && t.status === "drafted");

  const go = async () => {
    if (!tpl || !ready.length) return;
    if (!cfg.outreach.enabled) return setErr("Outreach is off — turn it on in Raise › Settings first.");
    if (starts && !window.confirm(`Start the Rapport series for ${ready.length} investor${ready.length === 1 ? "" : "s"}? Email 1 goes into ${cfg.outreach.gmail_account === "dylan" ? "Dylan's" : "Hendra's"} Drafts now and sends itself ${when(plan[0], SERIES.tz)}; each next email is drafted and sent ${SERIES.gapDays} days later at 6am Vancouver time.`)) return;
    setBusy({ done: 0, of: ready.length });
    const out = [];
    for (const x of ready) {
      const e = renderEmail(tpl, assigned[x.id], raiseVars(x.p), "raise");
      try {
        const r = await authFetch("/.netlify/functions/raise-agent", { method: "POST", body: JSON.stringify({ action: "draft", job: "outreach", prospect_id: x.id, kind, subject: e.subject, html: e.html, template_id: tpl.id, subject_key: e.subject_key, ...(starts ? { auto_series: true } : {}) }) });
        const j = await r.json().catch(() => ({}));
        out.push({ name: x.name, ok: !!j.ok, why: j.ok ? null : j.error || (j.refused || []).map((f) => f.message).join("; ") || (j.blocked?.length ? `held for review: ${j.blocked.map((b) => b.match).join(", ")}` : "not drafted") });
      } catch (err) { out.push({ name: x.name, ok: false, why: err?.message || String(err) }); }
      setBusy((b) => ({ ...b, done: b.done + 1 }));
    }
    setResults(out);
    setBusy(null);
    setPicked(new Set());
    const made = out.filter((o) => o.ok).length;
    setNote(starts
      ? `${made} investor${made === 1 ? "" : "s"} started — Rapport email 1 is in ${cfg.outreach.gmail_account === "dylan" ? "Dylan's" : "Hendra's"} Drafts, sending ${when(plan[0], SERIES.tz)}; each next email is drafted ${SERIES.gapDays} days on.${out.length - made ? ` ${out.length - made} not started (below).` : ""}`
      : `${made} draft${made === 1 ? "" : "s"} in Gmail — open Gmail to read and send them.${out.length - made ? ` ${out.length - made} not drafted (below).` : ""}`);
    if (tpl.status === "draft" && made) await reload();
    reload();
  };

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <RecipientList C={C} items={items} picked={picked} setPicked={setPicked} groupings={RAISE_GROUPINGS} groupBy={groupBy} setGroupBy={setGroupBy} filters={filterBar} />
      <div style={{ flex: "1 1 360px", maxWidth: 440, display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <TemplatePicker C={C} templates={templates} value={tplId} onChange={setTplId} />
            <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}><span style={{ fontSize: 34, fontWeight: 800, color: C.text, ...NUM }}>{ready.length}</span><span style={{ fontSize: 15, fontWeight: 800, color: C.text }}>ready to draft</span><span style={{ fontSize: 12.5, color: C.faint }}>of {chosen.length} picked</span></div>
            {Object.keys(reasons).length > 0 && <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
              {Object.entries(reasons).map(([k, n]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text }}><span>{k}</span><b>{n}</b></div>)}
            </div>}
            {tpl && <SplitPreview C={C} tpl={tpl} assigned={assigned} />}
            {tpl && sample && <EmailPreview compact to={`${raiseVars(sample).first_name}${sample.firm ? ` · ${sample.firm}` : ""}`} email={renderEmail(tpl, assigned[sample.id] || tpl.subjects?.[0]?.key, raiseVars(sample), "raise")} />}
            <FromPicker C={C} value={box} onChange={setBox} disabled={waitingDrafts > 0} why={waitingDrafts ? `${waitingDrafts} draft${waitingDrafts === 1 ? "" : "s"} waiting in ${MAILBOXES[box]} — switch once they've gone` : null} />
            {starts
              ? <div style={{ fontSize: 13.5, color: C.text2 }}>Starts the Rapport series: email 1 goes into {cfg.outreach.gmail_account === "dylan" ? "Dylan's" : "Hendra's"} Drafts now and sends itself {when(plan[0], SERIES.tz)}; emails 2–{SERIES.steps} are drafted one at a time, {SERIES.gapDays} days apart at 6am Vancouver time (weekends move to Monday) — {plan.slice(1).map((d) => shortDate(d)).join(" · ")}. Every Raise check runs on each one; a reply, a pass, do-not-contact or a deleted draft stops it.</div>
              : <div style={{ fontSize: 13.5, color: C.text2 }}>One Gmail draft per investor in {cfg.outreach.gmail_account === "dylan" ? "Dylan's" : "Hendra's"} mailbox — read and send each one. The deck link becomes their own tracked link.</div>}
            {}
            {!cfg.outreach.enabled && <div role="alert" style={{ fontSize: 14, color: C.amber, fontWeight: 700 }}>
              Outreach is off, so no drafts can be made.{onOpenRaiseSettings && <> <button onClick={onOpenRaiseSettings} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: C.tealText, cursor: "pointer", textDecoration: "underline" }}>Turn it on in Raise › Settings</button></>}
            </div>}
            <Button C={C} kind="primary" disabled={!tpl || !ready.length || !!busy || !cfg.outreach.enabled} onClick={go} style={{ minHeight: 44, fontSize: 15, opacity: !tpl || !ready.length || !cfg.outreach.enabled ? 0.5 : 1 }}>
              {busy ? `Drafting ${busy.done} of ${busy.of}…` : starts ? `Start the series for ${ready.length} investor${ready.length === 1 ? "" : "s"}` : `Create ${ready.length} draft${ready.length === 1 ? "" : "s"} in Gmail`}
            </Button>
          </div>
        </Card>
        {results.some((r) => !r.ok) && <Card C={C} title="Not drafted" right={<button onClick={() => setResults([])} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}>
          {results.filter((r) => !r.ok).map((r, i) => <div key={i} style={{ fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none" }}><b style={{ color: C.text }}>{r.name}</b><div style={{ fontSize: 12.5, color: C.amber }}>{r.why}</div></div>)}
        </Card>}
        <Card C={C} title="Drafts waiting in Gmail" right={<a href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noreferrer" style={{ fontSize: 14, color: C.tealText, fontWeight: 700 }}>Open Gmail ›</a>}>
          {waiting.length
            ? waiting.slice(-8).reverse().map((t, i) => <div key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}><span>{prospects.find((p) => p.id === t.prospect_id)?.name || t.to_email}</span><span style={{ color: C.text2 }}>{templates.find((x) => x.id === t.template_id)?.name} · {t.subject_key} · {t.send_at ? `sends ${when(t.send_at, SERIES.tz)}` : shortDate(t.created_at)}</span></div>)
            : <div style={{ fontSize: 14, color: C.text2 }}>None waiting.</div>}
        </Card>
      </div>
    </div>
  );
}

function RetailSend({ C, supabase, templates, accounts, sends, stateRules, sentCountsFor, reload, setErr, setNote }) {
  const [tplId, setTplId] = useState(() => templates.find((t) => t.status === "active")?.id || "");
  const tpl = templates.find((t) => t.id === tplId) || null;
  const [groupBy, setGroupBy] = useState("zone");
  const [mailbox, setMailbox] = useMailbox("retail");
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState([]);
  const [hidden, setHidden] = useState(() => new Set(JSON.parse(ls.get("tenplus_outreach_hidden_failed") || "[]")));
  const byAcct = useMemo(() => { const m = {}; for (const s of sends) (m[s.account_id] ||= []).push(s); return m; }, [sends]);

  const items = useMemo(() => accounts.map((a) => ({
    id: a.id, a, name: a.name, meta: [[a.city, a.state].filter(Boolean).join(", "), a.email || "no email", a.contact_name || null].filter(Boolean).join(" · "),
    group: retailGroup(groupBy, a), rank: groupBy === "zone" ? retailZone(a).rank : null, state: a.state || "No state", block: retailBlock(a, { sent: byAcct[a.id] || [], templateId: tpl?.id || null, rules: stateRules, line: tpl?.line || null }),
  })).map((x) => (x.block?.soft ? { ...x, block: { ...x.block, soft: true } } : x)), [accounts, byAcct, tpl, groupBy, stateRules]);
  const listItems = items.map((x) => (x.block?.soft && picked.has(x.id) ? { ...x, block: null, note: x.block.label } : x));

  const chosen = listItems.filter((x) => picked.has(x.id));
  const okish = chosen.filter((x) => !x.block);
  const { keep, dupes } = dedupeByEmail(okish.map((x) => x.a));
  const assigned = useMemo(() => (tpl ? assignSubjects(keep.map((a) => a.id), tpl, sentCountsFor(tpl.id)) : {}), [tpl, keep.map((a) => a.id).join(","), sentCountsFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const reasons = {};
  for (const x of chosen.filter((y) => y.block)) reasons[x.block.label] = (reasons[x.block.label] || 0) + 1;
  if (dupes.length) reasons["Shared inbox — sent once"] = dupes.length;
  const noName = keep.filter((a) => !String(a.contact_name || "").trim()).length;
  const sample = keep[0] || accounts.find((a) => a.email);
  const queued = sends.filter((s) => s.status === "queued" || s.status === "sending").sort((a, b) => String(a.scheduled_at).localeCompare(String(b.scheduled_at)));
  const failed = sends.filter((s) => s.status === "failed" && !hidden.has(s.id));

  const go = async () => {
    if (!tpl || !keep.length) return;
    if (!window.confirm(`Send ${keep.length} email${keep.length === 1 ? "" : "s"} from ${MAILBOXES[mailbox]}? They start ${when(retailStartAt(new Date()), SEND_RULES.tz)}, Florida zone 1 first, then ${SEND_RULES.dailyCap} a day at most — you can cancel any before it goes.`)) return;
    setBusy(true);
    try {
      const labels = Object.fromEntries(keep.map((a) => [a.id, retailGroup(groupBy, a)]));
      const r = await authFetch("/.netlify/functions/outreach-send", { method: "POST", body: JSON.stringify({ action: "queue", template_id: tpl.id, account_ids: keep.map((a) => a.id), group_labels: labels, mailbox }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Queueing failed (${r.status})`);
      setSkipped(j.skipped || []);
      const first = j.queued?.[0]?.scheduled_at, last = j.queued?.at(-1)?.scheduled_at;
      setNote(`${j.queued?.length || 0} queued — ${first ? `first ${when(first, j.zone)}` : ""}${last && last !== first ? `, last ${when(last, j.zone)}` : ""}. Cancel any below before it goes.`);
      setPicked(new Set());
      reload();
    } catch (e) { setErr(e?.message || String(e)); }
    setBusy(false);
  };
  const cancel = async (ids) => {
    const { error } = await supabase.from("outreach_sends").update({ status: "cancelled" }).in("id", ids).eq("status", "queued");
    if (error) return setErr(error.message);
    reload();
  };
  const hideFailed = (id) => { const n = new Set(hidden); n.add(id); setHidden(n); ls.set("tenplus_outreach_hidden_failed", JSON.stringify([...n])); };
  const acctName = (id) => accounts.find((a) => a.id === id)?.name || "";

  const lookupScope = (picked.size ? accounts.filter((a) => picked.has(a.id)) : accounts).filter((a) => retailNeedsLookup(a));
  const noSite = accounts.filter((a) => !a.email && !a.email_opt_out_at && a.stage !== "passed" && !shopDomain(a)).length;
  const [finding, setFinding] = useState(null);
  const findEmails = async () => {
    const list = lookupScope;
    if (!list.length) return;
    if (!window.confirm(`Ask Apollo for an email for ${list.length} shop${list.length === 1 ? "" : "s"}${picked.size ? " you picked" : ""}? Each one it finds can cost an Apollo credit; only verified emails are kept.`)) return;
    let found = 0, done = 0, failed = null;
    setFinding({ done, of: list.length, found });
    for (const a of list) {
      try {
        const r = await authFetch("/.netlify/functions/retail-find-email", { method: "POST", body: JSON.stringify({ account_id: a.id }) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 429 || r.status === 503 || r.status === 403) { failed = j.error || `Apollo stopped (${r.status})`; break; }
        if (j.saved) found++;
      } catch (e) { failed = e?.message || String(e); break; }
      done++;
      setFinding({ done, of: list.length, found });
    }
    setFinding(null);
    setNote(`Apollo found ${found} verified email${found === 1 ? "" : "s"} for ${done} shop${done === 1 ? "" : "s"} asked.${failed ? ` Stopped: ${failed}` : ""}`);
    reload();
  };

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <RecipientList C={C} items={listItems} picked={picked} setPicked={setPicked} groupings={RETAIL_GROUPINGS} groupBy={groupBy} setGroupBy={setGroupBy} subgroupOf={groupBy === "type" ? (x) => x.state : null} />
      <div style={{ flex: "1 1 360px", maxWidth: 440, display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <TemplatePicker C={C} templates={templates} value={tplId} onChange={setTplId} />
            <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}><span style={{ fontSize: 34, fontWeight: 800, color: C.text, ...NUM }}>{keep.length}</span><span style={{ fontSize: 15, fontWeight: 800, color: C.text }}>emails ready</span><span style={{ fontSize: 12.5, color: C.faint }}>{chosen.length} picked</span></div>
            {(Object.keys(reasons).length > 0 || noName > 0) && <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
              {Object.entries(reasons).map(([k, n]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text }}><span>{k}</span><b>{n}</b></div>)}
              {noName > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text }}><span>No contact name → “Hi {"{bar}"} team”</span><b>{noName}</b></div>}
            </div>}
            {tpl && <SplitPreview C={C} tpl={tpl} assigned={assigned} />}
            {tpl && sample && <EmailPreview compact to={retailVars(sample).bar} email={renderEmail(tpl, assigned[sample.id] || tpl.subjects?.[0]?.key, retailVars(sample), "retail")} />}
            <FromPicker C={C} value={mailbox} onChange={setMailbox} />
            <div style={{ fontSize: 13.5, color: C.text2 }}>Sent from {MAILBOXES[mailbox]} starting {when(retailStartAt(new Date()), SEND_RULES.tz)}, in send order — Florida zone 1 (Tampa Bay & Samesota), 2 (Orlando, Daytona & Melbourne), 3 (South Florida), 4, then New York, Colorado, California ({RETAIL_DELAY_DAYS} days on, 6am Vancouver time): {SEND_RULES.dailyCap} a day at most, {SEND_RULES.gapMinutes} minutes apart. One recipient per email, never BCC.</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <Button C={C} disabled={!lookupScope.length || !!finding} onClick={findEmails} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13.5, opacity: lookupScope.length ? 1 : 0.5 }}>
                {finding ? `Asking Apollo ${finding.done} of ${finding.of}… ${finding.found} found` : `Find emails with Apollo · ${lookupScope.length}`}
              </Button>
              <MoreInfo inline>Shops with their own website and no email{picked.size ? " (of the ones you picked)" : ""}: Apollo is asked for the owner or a manager at that domain, and only an email it has verified is kept. {noSite ? `${noSite} shop${noSite === 1 ? " has" : "s have"} no website of their own, so Apollo can't look them up.` : ""} A shop asked in the last 30 days isn't asked again.</MoreInfo>
            </div>
            <Button C={C} kind="act" disabled={!tpl || !keep.length || busy} onClick={go} style={{ minHeight: 44, fontSize: 15, opacity: !tpl || !keep.length ? 0.5 : 1 }}>
              {busy ? "Queueing…" : `Send ${keep.length} email${keep.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </Card>
        {skipped.length > 0 && <Card C={C} title={`Not queued · ${skipped.length}`} right={<button onClick={() => setSkipped([])} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}>
          {skipped.slice(0, 12).map((s, i) => <div key={i} style={{ fontSize: 14, padding: "5px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>{acctName(s.account_id)} <span style={{ color: C.amber, fontSize: 12.5 }}>· {s.reason}</span></div>)}
        </Card>}
        <Card C={C} title={`Queued · ${queued.length}`} right={queued.some((s) => s.status === "queued") && <Button C={C} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }} onClick={() => window.confirm(`Cancel all ${queued.filter((s) => s.status === "queued").length} queued emails?`) && cancel(queued.filter((s) => s.status === "queued").map((s) => s.id))}>Cancel all</Button>}>
          {queued.length ? queued.slice(0, 12).map((s, i) => (
            <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{acctName(s.account_id) || s.to_email}</div><div style={{ fontSize: 12.5, color: C.faint }}>{s.status === "sending" ? "sending now" : when(s.scheduled_at)} · {s.subject_key}</div></div>
              {s.status === "queued" && <button onClick={() => cancel([s.id])} aria-label="Cancel" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}
            </div>
          )) : <div style={{ fontSize: 14, color: C.text2 }}>Nothing queued.</div>}
          {queued.length > 12 && <div style={{ fontSize: 12.5, color: C.faint, paddingTop: 6 }}>+ {queued.length - 12} more</div>}
        </Card>
        {failed.length > 0 && <Card C={C} title={`Didn't send · ${failed.length}`}>
          {failed.map((s, i) => <div key={s.id} style={{ display: "flex", gap: 10, fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none" }}><div style={{ flex: 1 }}><b style={{ color: C.text }}>{acctName(s.account_id) || s.to_email}</b><div style={{ fontSize: 12.5, color: C.rose }}>{s.error}</div></div><button onClick={() => hideFailed(s.id)} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button></div>)}
        </Card>}
      </div>
    </div>
  );
}

function useMailbox(audience) {
  const key = `tenplus_outreach_from_${audience}`;
  const [v, setV] = useState(() => normMailbox(ls.get(key)));
  return [v, (x) => { const m = normMailbox(x); setV(m); ls.set(key, m); }];
}
function FromPicker({ C, value, onChange, disabled, why }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <span style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>From</span>
      <Segmented C={C} label="Send from" value={value} onChange={disabled ? () => {} : onChange} options={[{ value: "dylan", label: MAILBOXES.dylan }, { value: "hendra", label: MAILBOXES.hendra }]} />
      {disabled && why && <span style={{ fontSize: 12.5, color: C.amber }}>{why}</span>}
    </div>
  );
}

const VENDOR_GROUPINGS = [{ value: "type", label: "Vendor type" }, { value: "series", label: "Series" }];
function vendorGroup(by, c, block) {
  if (by !== "series") return vendorTypeOf(c);
  if (!block) return "Not started";
  return { running: "In the series", had_series: "Had the series", replied: "Replied", opted_out: "Said no thanks", bounced: "Bounced", no_email: "No email on the card" }[block.code] || block.label;
}

function VendorSend({ C, supabase, templates, cards, sends, reload, setErr, setNote }) {
  const [groupBy, setGroupBy] = useState("type");
  const [mailbox, setMailbox] = useMailbox("vendor");
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState([]);
  const [step, setStep] = useState(1);
  const [hidden, setHidden] = useState(() => new Set(JSON.parse(ls.get("tenplus_outreach_hidden_failed") || "[]")));

  const series = useMemo(() => seriesTemplates(templates), [templates]);
  const audienceCards = useMemo(() => vendorAudience(cards), [cards]);
  const byVendor = useMemo(() => { const m = {}; for (const s of sends) (m[s.vendor_id] ||= []).push(s); return m; }, [sends]);
  const items = useMemo(() => audienceCards.map((c) => {
    const block = vendorBlock(c, { sent: byVendor[c.id] || [] });
    return { id: c.id, c, name: c.name, meta: [String(c.contact?.name || "").replace(/\([^)]*\)/g, "").trim() || null, vendorEmail(c) || "no email"].filter(Boolean).join(" · "), group: vendorGroup(groupBy, c, block), block };
  }), [audienceCards, byVendor, groupBy]);

  const chosen = items.filter((x) => picked.has(x.id));
  const ready = chosen.filter((x) => !x.block);
  const { keep, dupes } = dedupeByEmail(ready.map((x) => ({ ...x.c, email: vendorEmail(x.c) })));
  const reasons = {};
  for (const x of chosen.filter((y) => y.block)) reasons[x.block.label.replace(/ — \d+ of \d+ sent$/, "")] = (reasons[x.block.label.replace(/ — \d+ of \d+ sent$/, "")] || 0) + 1;
  if (dupes.length) reasons["Shared inbox — sent once"] = dupes.length;
  const sample = keep[0] || audienceCards.find((c) => vendorEmail(c)) || null;
  const tpl = series.steps[step - 1];
  const plan = useMemo(() => seriesPlan(new Date()), []);
  const cardName = (id) => cards.find((c) => c.id === id)?.name || "";

  const running = useMemo(() => Object.entries(byVendor).map(([id, rows]) => ({ id, rows, st: vendorSeriesState(rows) })).filter((v) => v.st.state === "running")
    .sort((a, b) => String(a.st.next?.scheduled_at).localeCompare(String(b.st.next?.scheduled_at))), [byVendor]);
  const failed = sends.filter((s) => s.status === "failed" && !hidden.has(s.id));

  const go = async () => {
    if (series.missing.length || !keep.length) return;
    if (!window.confirm(`Start the vendor series for ${keep.length} vendor${keep.length === 1 ? "" : "s"}? Email 1 goes into ${MAILBOXES[mailbox].replace("Gmail", "Drafts")} now, set to send ${when(plan[0], SERIES.tz)}; each next email is drafted when the one before goes, for ${SERIES.gapDays} days later at 6am. Stop any vendor with ✕.`)) return;
    setBusy(true);
    try {
      const r = await authFetch("/.netlify/functions/outreach-send", { method: "POST", body: JSON.stringify({ action: "queue_series", vendor_ids: keep.map((c) => c.id), mailbox }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Queueing failed (${r.status})`);
      setSkipped(j.skipped || []);
      setNote(`${j.vendors || 0} vendor${j.vendors === 1 ? "" : "s"} started — email 1 is in ${MAILBOXES[j.mailbox || mailbox].replace("Gmail", "Drafts")}${j.first ? `, sending ${when(j.first, j.zone)}` : ""}${j.plan?.length ? `; email ${VENDOR_SERIES.steps} around ${when(j.plan[j.plan.length - 1], j.zone)}` : ""}.`);
      setPicked(new Set());
      reload();
    } catch (e) { setErr(e?.message || String(e)); }
    setBusy(false);
  };
  const cancel = async (ids) => {
    const { error } = await supabase.from("outreach_sends").update({ status: "cancelled" }).in("id", ids).eq("status", "queued");
    if (error) return setErr(error.message);
    reload();
  };
  const hideFailed = (id) => { const n = new Set(hidden); n.add(id); setHidden(n); ls.set("tenplus_outreach_hidden_failed", JSON.stringify([...n])); };
  const queuedIds = (rows) => rows.filter((r) => r.status === "queued").map((r) => r.id);

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <RecipientList C={C} items={items} picked={picked} setPicked={setPicked} groupings={VENDOR_GROUPINGS} groupBy={groupBy} setGroupBy={setGroupBy} />
      <div style={{ flex: "1 1 360px", maxWidth: 440, display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700, marginBottom: 4 }}>The series · {VENDOR_SERIES.steps} emails · started now, they'd go</div>
              {series.steps.map((t, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", borderTop: i ? "1px solid " + C.border : "none" }}>
                  <Pill C={C} tone="violet" strong>{i + 1}</Pill>
                  <span style={{ flex: 1, fontSize: 14, color: t ? C.text : C.amber, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t ? t.name : `No email ${i + 1} — add one on Templates`}</span>
                  {t && <Pill C={C} tone={statusTone[t.status]}>{statusLabel[t.status]}</Pill>}
                  {plan[i] && <span style={{ fontSize: 12.5, color: C.faint, ...NUM }}>{shortDate(plan[i])}</span>}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}><span style={{ fontSize: 34, fontWeight: 800, color: C.text, ...NUM }}>{keep.length}</span><span style={{ fontSize: 15, fontWeight: 800, color: C.text }}>vendor{keep.length === 1 ? "" : "s"} ready</span><span style={{ fontSize: 12.5, color: C.faint }}>{chosen.length} picked</span></div>
            {Object.keys(reasons).length > 0 && <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
              {Object.entries(reasons).map(([k, n]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text }}><span>{k}</span><b>{n}</b></div>)}
            </div>}
            <Segmented C={C} label="Preview email" value={String(step)} onChange={(v) => setStep(Number(v))} options={Array.from({ length: VENDOR_SERIES.steps }, (_, i) => ({ value: String(i + 1), label: `Email ${i + 1}` }))} />
            {tpl && sample && <EmailPreview compact to={`${vendorVars(sample).first_name} · ${vendorVars(sample).company}`} email={renderEmail(tpl, tpl.subjects?.find((x) => x.text)?.key, vendorVars(sample), "vendor")} />}
            {step > 1 && <div style={{ fontSize: 12.5, color: C.faint }}>Goes as a reply in email 1's thread (“Re:” its subject).</div>}
            <FromPicker C={C} value={mailbox} onChange={setMailbox} />
            <div style={{ fontSize: 13.5, color: C.text2 }}>Email 1 goes into {MAILBOXES[mailbox].replace("Gmail", "Drafts")} now and sends {when(plan[0], SERIES.tz)}; each next one is drafted as the one before goes, {SERIES.gapDays} days later at 6am Vancouver time (weekends move to Monday). Edits to a draft are what's sent. A reply, a bounce, “no thanks” or a deleted draft stops the rest.</div>
            <Button C={C} kind="act" disabled={!!series.missing.length || !keep.length || busy} onClick={go} style={{ minHeight: 44, fontSize: 15, opacity: series.missing.length || !keep.length ? 0.5 : 1 }}>
              {busy ? "Queueing…" : series.missing.length ? `Email ${series.missing.join(", ")} missing` : `Start the series for ${keep.length} vendor${keep.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </Card>
        {skipped.length > 0 && <Card C={C} title={`Not started · ${skipped.length}`} right={<button onClick={() => setSkipped([])} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}>
          {skipped.slice(0, 12).map((x, i) => <div key={i} style={{ fontSize: 14, padding: "5px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>{cardName(x.vendor_id) || x.vendor_id} <span style={{ color: C.amber, fontSize: 12.5 }}>· {x.reason}</span></div>)}
        </Card>}
        <Card C={C} title={`In the series · ${running.length}`} right={running.length > 0 && <Button C={C} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }} onClick={() => { const ids = running.flatMap((v) => queuedIds(v.rows)); return window.confirm(`Cancel all ${ids.length} queued vendor emails?`) && cancel(ids); }}>Cancel all</Button>}>
          {running.length ? running.slice(0, 12).map((v, i) => (
            <div key={v.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cardName(v.id) || v.st.next?.to_email}</div>
                <div style={{ fontSize: 12.5, color: C.faint }}>{v.st.sent} of {VENDOR_SERIES.steps} sent · email {v.st.next?.series_step} {v.st.next?.status === "sending" ? "sending now" : `in ${MAILBOXES[normMailbox(v.st.next?.mailbox)].replace("Gmail", "Drafts")}, sends ${when(v.st.next?.scheduled_at, SERIES.tz)}`}</div>
              </div>
              {queuedIds(v.rows).length > 0 && <button onClick={() => cancel(queuedIds(v.rows))} aria-label={`Stop the series for ${cardName(v.id)}`} title="Stop the rest of the series" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}
            </div>
          )) : <div style={{ fontSize: 14, color: C.text2 }}>No vendor is in the series yet.</div>}
          {running.length > 12 && <div style={{ fontSize: 12.5, color: C.faint, paddingTop: 6 }}>+ {running.length - 12} more</div>}
        </Card>
        {failed.length > 0 && <Card C={C} title={`Didn't send · ${failed.length}`}>
          {failed.map((x, i) => <div key={x.id} style={{ display: "flex", gap: 10, fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none" }}><div style={{ flex: 1 }}><b style={{ color: C.text }}>{cardName(x.vendor_id) || x.to_email}</b> <span style={{ fontSize: 12.5, color: C.faint }}>· email {x.series_step}</span><div style={{ fontSize: 12.5, color: C.rose }}>{x.error}</div></div><button onClick={() => hideFailed(x.id)} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button></div>)}
        </Card>}
      </div>
    </div>
  );
}

const PRESS_GROUPINGS = [{ value: "type", label: "Type" }, { value: "priority", label: "Priority" }, { value: "market", label: "Market" }, { value: "status", label: "Pitch" }];
const CREATOR_GROUPINGS = [{ value: "roster", label: "Stage" }, { value: "group", label: "Group" }, { value: "platform", label: "Platform" }, { value: "status", label: "Email" }];
function creatorGroup(by, e, st) {
  if (by === "tier") return creatorTier(e);
  if (by === "group") return groupLabel(e.group);
  if (by === "roster") return e.status || "Active";
  if (by === "status") return st.state === "none" ? "Not emailed" : st.state === "sent" ? "Emailed" : PRESS_STATE[st.state]?.label || st.state;
  return creatorPlatform(e);
}
function creatorLink(e) {
  const h = creatorHandle(e).slice(1);
  if (!h) return null;
  return /tiktok/i.test(e.platform || "") ? `https://www.tiktok.com/@${h}` : `https://www.instagram.com/${h}`;
}
function pressGroup(by, e, st) {
  if (by === "priority") return e.priority ? `P${e.priority}` : "No priority";
  if (by === "market") return e.market || (/^local/i.test(e.type || "") ? "Florida" : "National");
  if (by === "status") return st.state === "none" ? "Not pitched" : PRESS_STATE[st.state]?.label || st.state;
  return pressTypeOf(e);
}
async function syncPress() {
  const res = await authFetch("/.netlify/functions/outreach-send", { method: "POST", body: JSON.stringify({ action: "press_sync" }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Gmail check failed (${res.status})`);
  return j;
}

function PressSend({ C, audience = "press", templates, prLog, pitches, reload, setErr, setNote }) {
  const isC = audience === "creator";
  const word = isC ? "email" : "pitch";
  const words = isC ? "emails" : "pitches";
  const [tplId, setTplId] = useState(() => ls.get(`tenplus_${audience}_tpl`) || "");
  useEffect(() => ls.set(`tenplus_${audience}_tpl`, tplId || ""), [tplId, audience]);
  const tpl = templates.find((t) => t.id === tplId && t.status !== "retired") || null;
  const [groupBy, setGroupBy] = useState(isC ? "roster" : "type");
  const [prio, setPrio] = useState("all");
  const [type, setType] = useState("");
  const [rosterStatus, setRosterStatus] = useState("");
  const [picked, setPicked] = useState(() => new Set());
  const [mailbox, setMailbox] = useMailbox(audience);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [skipped, setSkipped] = useState([]);
  const people = useMemo(() => (isC ? creatorAudience(prLog) : pressAudience(prLog)), [prLog, isC]);
  const emailOf = isC ? creatorEmail : pressEmail;
  const varsOf = isC ? creatorVars : pressVars;
  const typeOf = isC ? creatorPlatform : pressTypeOf;
  const byPr = useMemo(() => { const m = {}; for (const p of pitches) (m[p.pr_id] ||= []).push(p); return m; }, [pitches]);
  const types = useMemo(() => [...new Set(people.map((e) => typeOf(e)))].sort(), [people, typeOf]);
  const items = useMemo(() => people
    .filter((e) => prio === "all" || (Number(isC ? e.tier : e.priority) || 9) <= Number(prio))
    .filter((e) => !type || typeOf(e) === type)
    .filter((e) => !isC || !rosterStatus || (e.status || "Active") === rosterStatus)
    .map((e) => {
      const id = String(e.id);
      const st = pressPitchState(byPr[id] || []);
      const block = (isC ? creatorBlock : pressBlock)(e, { pitches: byPr[id] || [], templateId: tpl?.id || null });
      const stLabel = isC && st.state === "sent" ? "Emailed" : PRESS_STATE[st.state]?.label || st.state;
      const status = st.state !== "none" ? `${stLabel} ${shortDate(st.last.reply_at || st.last.sent_at || st.last.drafted_at)}` : null;
      return isC ? {
        id, e, name: e.name || creatorHandle(e), link: creatorLink(e),
        meta: [creatorHandle(e), creatorPlatform(e), creatorTier(e), creatorEmail(e) || "no email", status].filter(Boolean).join(" · "),
        group: creatorGroup(groupBy, e, st), block,
      } : {
        id, e, name: e.contact || e.outlet, link: /^https?:\/\//.test(e.evidence || "") ? e.evidence : null,
        meta: [e.outlet, e.role, pressEmail(e) || "no email", status].filter(Boolean).join(" · "),
        group: pressGroup(groupBy, e, st), block,
      };
    }), [people, prio, type, rosterStatus, byPr, tpl, groupBy, isC, typeOf]);

  const chosen = items.filter((x) => picked.has(x.id));
  const ready = chosen.filter((x) => !x.block || x.block.soft);
  const sample = (ready[0] || items.find((x) => !x.block))?.e || people.find((e) => emailOf(e)) || null;
  const reasons = {};
  for (const x of chosen.filter((y) => y.block && !y.block.soft)) reasons[x.block.label] = (reasons[x.block.label] || 0) + 1;
  const waiting = pitches.filter((p) => p.status === "drafted").sort((a, b) => String(b.drafted_at).localeCompare(String(a.drafted_at)));
  const box = MAILBOXES[mailbox].replace("Gmail", "Drafts");

  const go = async () => {
    if (!tpl || !ready.length) return;
    if (!window.confirm(`Put ${ready.length} ${word} draft${ready.length === 1 ? "" : "s"} in ${box}? Nothing is sent — rewrite the line in brackets for each person, then press Send yourself.`)) return;
    setBusy(true);
    try {
      const r = await authFetch("/.netlify/functions/outreach-send", { method: "POST", body: JSON.stringify({ action: "draft_press", audience, template_id: tpl.id, pr_ids: ready.map((x) => x.id), mailbox }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Drafting failed (${r.status})`);
      setSkipped(j.skipped || []);
      setNote(`${j.drafted?.length || 0} ${word} draft${j.drafted?.length === 1 ? "" : "s"} in ${MAILBOXES[j.mailbox || mailbox].replace("Gmail", "Drafts")} — rewrite the bracketed line in each, then send.`);
      setPicked(new Set());
      reload();
    } catch (e) { setErr(e?.message || String(e)); }
    setBusy(false);
  };
  const check = async () => {
    setChecking(true);
    try { const j = await syncPress(); setNote(`Gmail checked — ${j.sent} sent, ${j.replies} repl${j.replies === 1 ? "y" : "ies"}${j.discarded ? `, ${j.discarded} deleted unsent` : ""}.`); reload(); }
    catch (e) { setErr(e?.message || String(e)); }
    setChecking(false);
  };
  const nameOf = (id) => { const e = prLog.find((x) => String(x.id) === String(id)); return !e ? id : isC ? `${e.name || ""}${creatorHandle(e) ? ` · ${creatorHandle(e)}` : ""}` : `${e.contact || ""}${e.outlet ? ` · ${e.outlet}` : ""}`; };
  const selStyle = { background: C.inset, color: C.text, border: "1px solid " + C.border, borderRadius: 10, padding: "7px 10px", font: "inherit", fontSize: 13.5 };

  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <RecipientList C={C} items={items} picked={picked} setPicked={setPicked} groupings={isC ? CREATOR_GROUPINGS : PRESS_GROUPINGS} groupBy={groupBy} setGroupBy={setGroupBy}
        filters={<>
          <Segmented C={C} label={isC ? "Tier" : "Priority"} value={prio} onChange={setPrio} options={isC
            ? [{ value: "all", label: "Any tier" }, { value: "1", label: "Tier 1" }, { value: "2", label: "Tier 1–2" }]
            : [{ value: "all", label: "Any priority" }, { value: "1", label: "P1" }, { value: "2", label: "P1–P2" }]} />
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label={isC ? "Platform" : "Type"} style={selStyle}>
            <option value="">{isC ? "Every platform" : "Every type"}</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {isC && <select value={rosterStatus} onChange={(e) => setRosterStatus(e.target.value)} aria-label="Stage" style={selStyle}>
            <option value="">Every stage</option>
            {[...new Set(people.map((e) => e.status || "Active"))].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>}
          <span style={{ fontSize: 12.5, color: C.faint }}>{items.length} of {people.length} {isC ? "creators" : "on the press list"}</span>
        </>} />
      <div style={{ flex: "1 1 360px", maxWidth: 440, display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <TemplatePicker C={C} templates={templates} value={tplId} onChange={setTplId} />
            <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}><span style={{ fontSize: 34, fontWeight: 800, color: C.text, ...NUM }}>{ready.length}</span><span style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{ready.length === 1 ? word : words} to draft</span><span style={{ fontSize: 12.5, color: C.faint }}>{chosen.length} picked</span></div>
            {Object.keys(reasons).length > 0 && <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
              {Object.entries(reasons).map(([k, n]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: C.text }}><span>{k}</span><b>{n}</b></div>)}
            </div>}
            {tpl && sample && <EmailPreview compact to={`${varsOf(sample).first_name} · ${isC ? varsOf(sample).handle : varsOf(sample).outlet}`} email={renderEmail(tpl, tpl.subjects?.find((x) => x.text)?.key, varsOf(sample), audience)} />}
            <FromPicker C={C} value={mailbox} onChange={setMailbox} />
            <div style={{ fontSize: 13.5, color: C.text2 }}>Each {word} is a draft in {box}, never sent by the app. Rewrite the line in brackets for each person, then press Send in Gmail or Mail.</div>
            <Button C={C} kind="act" disabled={!tpl || !ready.length || busy} onClick={go} style={{ minHeight: 44, fontSize: 15, opacity: !tpl || !ready.length ? 0.5 : 1 }}>
              {busy ? "Drafting…" : !tpl ? "Choose a template" : `Draft ${ready.length} ${ready.length === 1 ? word : words}`}
            </Button>
          </div>
        </Card>
        {skipped.length > 0 && <Card C={C} title={`Not drafted · ${skipped.length}`} right={<button onClick={() => setSkipped([])} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}>
          {skipped.slice(0, 12).map((x, i) => <div key={i} style={{ fontSize: 14, padding: "5px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>{nameOf(x.pr_id)} <span style={{ color: C.amber, fontSize: 12.5 }}>· {x.reason}</span></div>)}
        </Card>}
        <Card C={C} title={`Waiting in Drafts · ${waiting.length}`} right={<Button C={C} onClick={check} disabled={checking} style={{ minHeight: 32, padding: "5px 12px", fontSize: 13 }}>{checking ? "Checking…" : "Check Gmail"}</Button>}>
          {waiting.length ? waiting.slice(0, 12).map((p, i) => (
            <div key={p.id} style={{ fontSize: 14, padding: "6px 0", borderTop: i ? "1px solid " + C.border : "none", color: C.text }}>
              <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.contact || p.to_email}{p.outlet ? ` · ${p.outlet}` : ""}</div>
              <div style={{ fontSize: 12.5, color: C.faint }}>In {MAILBOXES[normMailbox(p.mailbox)].replace("Gmail", "Drafts")} since {shortDate(p.drafted_at)} · “{p.subject}”</div>
            </div>
          )) : <div style={{ fontSize: 14, color: C.text2 }}>No {word} is waiting to be sent.</div>}
          {waiting.length > 12 && <div style={{ fontSize: 12.5, color: C.faint, paddingTop: 6 }}>+ {waiting.length - 12} more</div>}
        </Card>
      </div>
    </div>
  );
}

async function syncRaise({ rounds = 10 } = {}) {
  const tot = { sent: 0, replies: 0 };
  for (let i = 0; i < rounds; i++) {
    const res = await authFetch("/.netlify/functions/raise-agent", { method: "POST", body: JSON.stringify({ action: "sync", job: "outreach" }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Gmail check failed (${res.status})`);
    tot.sent += j.sent?.length || 0;
    tot.replies += j.replies?.length || 0;
    if (!j.more) break;
  }
  return tot;
}

function ResultsView({ C, supabase, audience, rows, templates, reload, setErr, setNote, onWriteVariants }) {
  const isRaise = audience === "raise";
  const [by, setBy] = useState("subject");
  const [period, setPeriod] = useState("90");
  const [checking, setChecking] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const since = period === "all" ? null : new Date(Date.now() - Number(period) * DAY);
  const lb = leaderboard(rows, templates, { by, since });
  const leader = lb.find((r) => r.verdict === "leading");
  const ddKey = leader ? `tenplus_outreach_dd_${leader.key}_${leader.sent}` : null;
  const [ddHidden, setDdHidden] = useState(() => (ddKey ? !!ls.get(ddKey) : false));
  useEffect(() => setDdHidden(ddKey ? !!ls.get(ddKey) : false), [ddKey]);
  const gm = groupMatrix(since ? rows.filter((r) => Date.parse(r.sent_at) >= since.getTime()) : rows);
  const tplsInMatrix = templates.filter((t) => gm.groups.some((g) => gm.cells[`${t.id}|${g}`]));
  const replies = rows.filter((r) => r.outcome_suggested || r.outcome).sort((a, b) => String(b.reply_at || b.sent_at).localeCompare(String(a.reply_at || a.sent_at)));
  const toLabel = replies.filter((r) => sendOutcome(r) === "to_label");
  const listed = showAll ? replies : toLabel;
  const tplName = (id) => templates.find((t) => t.id === id)?.name || "Template";

  const label = async (r, outcome) => {
    const { data: { user } = {} } = (await supabase.auth.getUser?.()) || {};
    const { error } = await supabase.from(r.table).update({ outcome, outcome_by: user?.email || "hendra", outcome_at: new Date().toISOString() }).eq("id", r.id);
    if (error) return setErr(error.message);
    reload();
  };
  const check = async () => {
    setChecking(true);
    try {
      if (isRaise) {
        const j = await syncRaise();
        setNote(`Gmail checked — ${j.sent} newly sent, ${j.replies} new repl${j.replies === 1 ? "y" : "ies"}.`);
      } else if (audience === "press" || audience === "creator") {
        const j = await syncPress();
        setNote(`Gmail checked — ${j.sent} sent, ${j.replies} new repl${j.replies === 1 ? "y" : "ies"}.`);
      } else {
        const id = jobId();
        await authFetch("/.netlify/functions/outreach-background", { method: "POST", body: JSON.stringify({ job_id: id, action: "sweep" }) });
        const t0 = Date.now();
        for (;;) {
          await new Promise((r) => setTimeout(r, 2500));
          const { data } = await supabase.from("outreach_jobs").select("*").eq("id", id).maybeSingle();
          if (data?.status === "done") { setNote(`Gmail checked — ${data.result?.checked || 0} threads, ${data.result?.replies || 0} new repl${data.result?.replies === 1 ? "y" : "ies"}${data.result?.opted_out ? `, ${data.result.opted_out} opted out` : ""}.`); break; }
          if (data?.status === "failed") throw new Error(data.error || "Gmail check failed");
          if (Date.now() - t0 > 120000) throw new Error("Still checking — replies will appear as they're read");
        }
      }
      reload();
    } catch (e) { setErr(e?.message || String(e)); }
    setChecking(false);
  };

  const th = { fontSize: 12.5, color: C.faint, fontWeight: 800, textAlign: "right", padding: "9px 10px", whiteSpace: "nowrap" };
  const td = { fontSize: 14.5, color: C.text, textAlign: "right", padding: "11px 10px", ...NUM, borderTop: "1px solid " + C.border };
  return (
    <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
        <Card C={C} flush title="Leaderboard" right={<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Segmented C={C} label="Rows" value={by} onChange={setBy} options={[{ value: "subject", label: "By subject line" }, { value: "template", label: "By template" }]} />
          <Segmented C={C} label="Period" value={period} onChange={setPeriod} options={[{ value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "all", label: "All" }]} />
        </div>}>
          {lb.length ? (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead style={{ background: C.inset }}><tr>
                  <th style={{ ...th, textAlign: "left", paddingLeft: 20 }}>{by === "subject" ? "Template · subject" : "Template"}</th>
                  <th style={th}>Sent</th><th style={th}>Positive</th><th style={th}>Not now</th><th style={th}>Negative</th><th style={th}>No reply</th>
                  <th style={{ ...th, textAlign: "left", minWidth: 190 }}>Positive rate · likely range</th><th style={{ ...th, paddingRight: 20 }}>Read</th>
                </tr></thead>
                <tbody>{lb.map((r) => (
                  <tr key={r.key}>
                    <td style={{ ...td, textAlign: "left", paddingLeft: 20 }}><div style={{ fontWeight: 800 }}>{r.template?.name || "Deleted template"}</div>{r.subject_key && <div style={{ fontSize: 12.5, color: C.faint }}>{r.subject_key} · {r.subject}</div>}</td>
                    <td style={td}>{r.sent}</td>
                    <td style={{ ...td, color: C.tealText, fontWeight: 800 }}>{r.positive}</td>
                    <td style={{ ...td, color: C.text2 }}>{r.not_now}</td>
                    <td style={{ ...td, color: C.text2 }}>{r.negative}</td>
                    <td style={{ ...td, color: C.faint }}>{r.no_reply + r.waiting + r.auto_reply + r.to_label}</td>
                    <td style={{ ...td, textAlign: "left" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <div title={`Likely ${pct(r.lo)}–${pct(r.hi)}`} style={{ flex: 1, height: 10, background: C.inset, borderRadius: 999, position: "relative", minWidth: 110 }}>
                          <span style={{ position: "absolute", left: pct(r.lo), width: pct(r.hi - r.lo), top: 0, bottom: 0, background: C.tealLine, borderRadius: 999 }} />
                          <span style={{ position: "absolute", left: `calc(${pct(r.rate)} - 1px)`, width: 3, top: -3, bottom: -3, background: C.tealDot, borderRadius: 2 }} />
                        </div>
                        <b style={{ width: 40, textAlign: "right" }}>{pct(r.rate)}</b>
                      </div>
                    </td>
                    <td style={{ ...td, paddingRight: 20 }}><Pill C={C} tone={VERDICTS[r.verdict].tone === "grey" ? undefined : VERDICTS[r.verdict].tone} strong>{VERDICTS[r.verdict].label}</Pill></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div style={{ padding: 20, color: C.text2 }}>Nothing sent from a template in this period yet.</div>}
          {leader && !ddHidden && (
            <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 20px", borderTop: "1px solid " + C.border, background: C.goldTint, flexWrap: "wrap" }}>
              <span style={{ color: C.goldText, fontWeight: 900 }}>✦</span>
              <div style={{ flex: 1, fontSize: 14, color: C.text, minWidth: 220 }}><b>Double down:</b> {leader.template?.name}{leader.subject_key ? ` (${leader.subject_key})` : ""} is ahead at {pct(leader.rate)} of {leader.sent}. Write variants on it and test them against it.</div>
              <button onClick={() => onWriteVariants(leader.template_id)} style={{ border: "1px solid " + C.violetDot, background: C.violetTint, color: C.violet, font: "inherit", fontSize: 13.5, fontWeight: 800, padding: "7px 12px", borderRadius: 10, cursor: "pointer" }}>✦ Write variants</button>
              <button onClick={() => { ls.set(ddKey, "1"); setDdHidden(true); }} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>
            </div>
          )}
          <MoreInfo style={{ fontSize: 12.5, color: C.text2, margin: "8px 20px 14px" }}>{`Positive rate = positive replies you confirmed ÷ emails sent (bounces left out). The bar is the likely range (95%): with few sends it is wide, and a lucky 2 of 3 isn't a winner. A line reads “Leading” once it has ${10}+ sends and the best rate; “Trailing” when even its best case is under the leader.`}</MoreInfo>
        </Card>

        {tplsInMatrix.length > 0 && gm.groups.length > 0 && (
          <Card C={C} flush title="Which copy works for whom">
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead style={{ background: C.inset }}><tr><th style={{ ...th, textAlign: "left", paddingLeft: 20 }}>Template</th>{gm.groups.map((g) => <th key={g} style={{ ...th, textAlign: "center" }}>{g}</th>)}</tr></thead>
                <tbody>{tplsInMatrix.map((t) => (
                  <tr key={t.id}><td style={{ ...td, textAlign: "left", paddingLeft: 20, fontWeight: 700 }}>{t.name}</td>
                    {gm.groups.map((g) => { const c = gm.cells[`${t.id}|${g}`]; const r = c ? c.positive / c.sent : 0; const hot = c && c.sent >= 4 && r >= 0.25;
                      return <td key={g} style={{ ...td, textAlign: "center" }}><span style={{ display: "inline-block", minWidth: 84, padding: "5px 8px", borderRadius: 8, fontWeight: 800, fontSize: 13.5, background: hot ? C.tealTint : C.inset, color: c ? (hot ? C.tealText : C.text2) : C.faint }}>{c ? `${pct(r)} (${c.sent})` : "—"}</span></td>; })}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <Card C={C} flush style={{ flex: "1 1 340px", maxWidth: 420 }} title={showAll ? "Replies" : "Replies to label"}
        right={<div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {toLabel.length > 0 && !showAll && <Pill C={C} tone="rose" strong>{toLabel.length} new</Pill>}
          <Button C={C} onClick={check} disabled={checking} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>{checking ? "Checking…" : "Check Gmail"}</Button>
        </div>}>
        {listed.map((r) => {
          const o = sendOutcome(r);
          const cur = r.outcome && r.outcome !== "ignored" ? r.outcome : null;
          return (
            <div key={r.id} style={{ padding: "12px 18px", borderTop: "1px solid " + C.border, display: "flex", flexDirection: "column", gap: 7 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <b style={{ fontSize: 14.5, flex: 1, color: C.text, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.recipient}{r.org ? <span style={{ color: C.text2, fontWeight: 600 }}> · {r.org}</span> : null}</b>
                <span style={{ fontSize: 12.5, color: C.faint }}>{shortDate(r.reply_at || r.sent_at)}</span>
                {o === "to_label" && <button onClick={() => label(r, "ignored")} title="Not a reply to this email — leave it out" aria-label="Dismiss" style={{ background: "none", border: "none", color: C.faint, cursor: "pointer", fontWeight: 800 }}>✕</button>}
              </div>
              <div style={{ fontSize: 12.5, color: C.text2 }}>{tplName(r.template_id)} · {r.subject_key}</div>
              {r.reply_snippet && <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px", fontSize: 13.5, color: C.text, lineHeight: 1.5 }}>“{r.reply_snippet}”</div>}
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                {r.outcome_suggested && <Pill C={C} tone={OUTCOMES[r.outcome_suggested]?.tone === "grey" ? undefined : OUTCOMES[r.outcome_suggested]?.tone} strong style={{ marginRight: 4 }}>Claude: {OUTCOMES[r.outcome_suggested]?.label}</Pill>}
                {Object.entries(OUTCOMES).map(([k, v]) => {
                  const on = cur === k;
                  return <button key={k} onClick={() => label(r, k)} aria-pressed={on} style={{ border: "1px solid " + (on ? (C.accSolid || C.text) : C.border), background: on ? (C.accSolid || C.text) : "transparent", color: on ? (C.accOn || C.bg) : C.text2, font: "inherit", fontSize: 12.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999, cursor: "pointer" }}>{v.label}</button>;
                })}
              </div>
            </div>
          );
        })}
        {!listed.length && <div style={{ padding: "14px 18px", color: C.text2, fontSize: 14, borderTop: "1px solid " + C.border }}>{showAll ? "No replies yet." : "Nothing to label — every reply is confirmed."}</div>}
        {replies.length > 0 && <div style={{ padding: "12px 18px", borderTop: "1px solid " + C.border }}><button onClick={() => setShowAll((s) => !s)} style={{ background: "none", border: "none", color: C.tealText, fontWeight: 700, cursor: "pointer", font: "inherit", fontSize: 14, padding: 0 }}>{showAll ? "Only replies to label ›" : `All ${replies.length} replies ›`}</button></div>}
      </Card>
    </div>
  );
}
