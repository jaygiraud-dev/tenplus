import { useEffect, useMemo, useRef, useState } from "react";
import PlanCampaign from "./PlanCampaign";
import ContentCardPage from "./ContentCardPage";
import { ResultsView, CutView, AllView } from "./ContentViews";
import { Tile, TileRow, Card, CardTitle, Segmented, Skeleton, Pill } from "../ui";
import { STAGES, stageOf, moveOf, contentSummary, destinationsText, flagsOf, localDay, dropAction, ONE_LINER_STAGES, oneLinerColumn, oneLinerDropAction } from "../../lib/contentCards";
import { imageOf, lastPostedDay, shownDate } from "../../lib/contentView";
import ContentShoot from "./ContentShoot";
import ContentPlan from "./ContentPlan";
import ContentLibrary from "./ContentLibrary";
import ContentPipeline from "./ContentPipeline";
import { WeekStrip } from "./WeekPlanUI";
import ContentIdeas from "./ContentIdeas";
import LinkedInPostPicker from "./LinkedInPostPicker";
import { createTextPost, saveField } from "../../lib/contentData";
import { shownDateInfo } from "../../lib/contentView";
import { needsApproval } from "../../lib/contentIdeas";
import { vancouverDay, weekStartOf, addDays, openingWeekView } from "../../lib/weekPlan";
import { loadContent, loadWeekRow, restoreCard, undo as undoContent, markAllWentOut, restoreDeleted, markPosted } from "../../lib/contentData";
import { Toast } from "../../pages/pwa/kit";
import { buildTag, jobPill } from "../../lib/contentEngine";
import { loadJobs } from "../../lib/contentJobsData";
import { SPACES, personOf, readSpace, writeSpace, cardsIn, withoutHendra, ideaIsJoes } from "../../lib/contentSpaces";
import { TYPES, ofType, readType, writeType, emptyText } from "../../lib/contentTypes";
import { LINKEDIN_STAGES, linkedinStage, linkedinDropAction, BAR_KEY, readBar, barCheck } from "../../lib/linkedinPost";
import { isTextPost } from "../../lib/contentCards";
import { liveRefs } from "../../lib/contentView";

const VIEWS = [{ value: "week", label: "This week" }, { value: "next", label: "Next week" }, { value: "board", label: "Board" }, { value: "ideas", label: "Ideas" }, { value: "library", label: "Library" }, { value: "plan", label: "Plan" }];
const LAYOUTS = [{ value: "columns", label: "Columns" }, { value: "list", label: "List by date" }, { value: "results", label: "Results" }];
const LAYOUT_KEY = "tenplus_content_board_layout";
const readLayout = () => { try { const v = localStorage.getItem(LAYOUT_KEY); return LAYOUTS.some((l) => l.value === v) ? v : "columns"; } catch { return "columns"; } };
const GROUP_TITLE = { yours: "Your move", claude: "With Claude", going: "Going out in 7 days", posted: "Posted this week", scored: "Scored" };

export default function ContentCommandCenter({ C, supabase, openCardId }) {
  const [cards, setCards] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [cadence, setCadence] = useState(null);
  const [weekRow, setWeekRow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setViewRaw] = useState(() => openingWeekView(vancouverDay()));
  const setView = (v) => setViewRaw(v);
  const [layout, setLayoutRaw] = useState(readLayout);
  const setLayout = (v) => { setLayoutRaw(v); try { localStorage.setItem(LAYOUT_KEY, v); } catch {  } };
  const [newOpen, setNewOpen] = useState(false);
  const [addingIdea, setAddingIdea] = useState(false);
  const [pickingLi, setPickingLi] = useState(false);
  const [liBusy, setLiBusy] = useState(false);
  const [liErr, setLiErr] = useState("");
  const [openId, setOpenId] = useState(null);
  const lastOpen = useRef(null);
  const [flashId, setFlashId] = useState(null);
  const [startAt, setStartAt] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overStage, setOverStage] = useState(null);
  const [group, setGroup] = useState(null);
  const [search, setSearch] = useState("");
  const [planning, setPlanning] = useState(false);
  const [more, setMore] = useState(() => new Set());
  const [toast, setToast] = useState(null);
  const [jobs, setJobs] = useState([]);
  const toastTimer = useRef(null);
  const deepLinked = useRef(false);
  const [person, setPerson] = useState(null);
  const [space, setSpaceRaw] = useState("dylan");
  const setSpace = (v) => { setSpaceRaw(v); writeSpace(typeof window !== "undefined" ? window.localStorage : null, person, v); setGroup(null); };
  const [type, setTypeRaw] = useState("all");
  const [liBar, setLiBar] = useState(() => readBar(null));
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { data } = await supabase.from("settings").select("key, value").eq("key", BAR_KEY);
        const row = Array.isArray(data) ? data[0] : data;
        if (!off && row) setLiBar(readBar(row.value));
      } catch {  }
    })();
    return () => { off = true; };
  }, [supabase]);
  const setType = (v) => { setTypeRaw(v); writeType(typeof window !== "undefined" ? window.localStorage : null, person, v); };
  useEffect(() => {
    let off = false;
    supabase.auth.getSession().then(({ data }) => {
      if (off) return;
      const p = personOf(data?.session?.user?.email);
      setPerson(p); setSpaceRaw(readSpace(typeof window !== "undefined" ? window.localStorage : null, p)); setTypeRaw(readType(typeof window !== "undefined" ? window.localStorage : null, p));
    }).catch(() => {});
    return () => { off = true; };
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [r, opt, wk, jb] = await Promise.all([
          loadContent(supabase),
          supabase.from("content_field_options").select("*").eq("archived", false).eq("field_key", "campaign").order("sort_order", { ascending: true }),
          loadWeekRow(supabase),
          loadJobs(supabase),
        ]);
        if (cancelled) return;
        setJobs(jb);
        if (r.error) console.error("content_cards load error:", r.error);
        setCards(r.cards); setCadence(r.cadence);
        setCampaigns(opt?.data || []); setWeekRow(wk); setLoading(false);
        if (!deepLinked.current) {
          let stashed = null;
          try { stashed = localStorage.getItem("tenplus_deeplink_card"); } catch {}
          const id = openCardId || new URLSearchParams(window.location.search).get("card") || stashed;
          const target = id && r.cards.find((c) => c.id === id);
          if (target) { deepLinked.current = true; setOpenId(target.id); }
          try { localStorage.removeItem("tenplus_deeplink_card"); } catch {}
        }
      } catch { if (!cancelled) setLoading(false); }
    };
    load();
    const ch = supabase.channel("ccc_sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "content_cards" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "content_versions" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "content_jobs" }, () => { loadJobs(supabase).then((jb) => { if (!cancelled) setJobs(jb); }); })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [supabase]);   // eslint-disable-line react-hooks/exhaustive-deps

  const handled = useRef(null);
  useEffect(() => {
    if (!openCardId || handled.current === openCardId || !cards.some((c) => c.id === openCardId)) return;
    handled.current = openCardId; setOpenId(openCardId);
  }, [openCardId, cards]);

  const shownCards = useMemo(() => cardsIn(cards, space), [cards, space]);
  const hendraSpace = space === "hendra";
  const summary = useMemo(() => contentSummary(hendraSpace ? shownCards : withoutHendra(shownCards), new Date(), cadence), [shownCards, hendraSpace, cadence]);
  const listed = useMemo(() => ofType(shownCards, type), [shownCards, type]);
  const notify = (msg, action) => { clearTimeout(toastTimer.current); setToast({ msg, action, k: Date.now() }); toastTimer.current = setTimeout(() => setToast(null), action ? 10000 : 3500); };
  const patchLocal = (id, patch) => setCards((p) => p.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const decided = ({ label, id, prev, patch }) => {
    patchLocal(id, patch);
    notify(label, { label: "Undo", run: async () => { setToast(null); patchLocal(id, prev); await undoContent(supabase, id, prev); } });
  };
  const wentOut = async (c) => {
    const res = await markAllWentOut(supabase, c.id, c);
    if (res.error) { notify("Could not save — try again"); return; }
    decided({ label: `${c.title || "Post"} marked posted`, id: c.id, prev: res.prev, patch: res.patch });
  };
  const deleted = (c, snap) => {
    setOpenId(null); setCards((p) => p.filter((x) => x.id !== c.id));
    notify(`${c.title || "Card"} deleted`, { label: "Undo", run: async () => {
      setToast(null);
      const res = await restoreDeleted(supabase, snap);
      if (res.error) { notify("Could not bring it back"); return; }
      setCards((p) => (p.some((x) => x.id === c.id) ? p : [c, ...p]));
    } });
  };
  const dropOn = async (stage, id) => {
    setDragId(null); setOverStage(null);
    const c = cards.find((x) => x.id === id);
    if (!c) return;
    const a = liBoard ? linkedinDropAction(c, stage) : olBoard ? oneLinerDropAction(c, stage) : dropAction(c, c.versions || [], stage);
    if (a.kind === "none") return;
    if (a.kind === "posted") {
      const res = await markPosted(supabase, c.id, a.platforms, c);
      if (res.error) { notify("Could not save — try again"); return; }
      decided({ label: `${c.title || "Post"} marked posted`, id: c.id, prev: res.prev, patch: res.patch });
      return;
    }
    setStartAt(a.jump);
    openCard(c);
    notify(a.msg);
  };
  const moveDay = async (c, date) => {
    const info = shownDateInfo(c);
    if (info.kind !== "target") { setStartAt("cc-schedule"); openCard(c); notify("It's scheduled, so its day is the schedule's: change it here"); return; }
    if (info.day === date) return;
    const res = await saveField(supabase, c.id, "publish_date", date, c);
    if (res?.error) { notify("Could not save — try again"); return; }
    decided({ label: `${c.title || "Post"} moved to ${new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`, id: c.id, prev: res.prev, patch: res.patch });
  };
  const restore = async (c) => {
    const res = await restoreCard(supabase, c.id, c);
    if (res.error) { notify("Could not bring it back"); return; }
    patchLocal(c.id, res.patch);
    notify(`${c.title || "The card"} is back on the board`);
  };

  const liBoard = type === "linkedin";
  const olBoard = type === "one_liner";
  const COLUMNS = liBoard ? LINKEDIN_STAGES : olBoard ? ONE_LINER_STAGES : STAGES;
  const colOf = (c) => (liBoard ? linkedinStage(c) : olBoard ? oneLinerColumn(c) : stageOf(c, c.versions || []));
  const visible = useMemo(() => {
    let out = listed.filter((c) => !c.archived);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter((c) => [c.title, c.caption, c.hashtags].some((t) => String(t || "").toLowerCase().includes(q)));
    }
    if (group) { const ids = new Set((summary[group] || []).map((c) => c.id)); out = out.filter((c) => ids.has(c.id)); }
    return out;
  }, [listed, search, group, summary]);

  useEffect(() => {
    const last = lastOpen.current;
    if (openId) { window.scrollTo(0, 0); return undefined; }
    if (!last) return undefined;
    lastOpen.current = null;
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector(`[data-card-id="${last.id}"]`);
      if (el) el.scrollIntoView({ block: "center", inline: "center" });
      else window.scrollTo(0, last.y || 0);
      setFlashId(last.id);
    });
    const t = setTimeout(() => setFlashId(null), 1800);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [openId]);

  const open = openId && cards.find((c) => c.id === openId);
  if (open) {
    return (
      <>
        <ContentCardPage C={C} card={open} supabase={supabase} startAt={startAt} onClose={() => { setOpenId(null); setStartAt(null); }} onIdeas={() => { setOpenId(null); setStartAt(null); setView("ideas"); }} onDecided={decided} onPatched={patchLocal} onDeleted={deleted} />
        <Toast C={C} toast={toast} onClose={() => setToast(null)} />
      </>
    );
  }

  const field = { background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, height: 36, padding: "0 12px", fontSize: 14, color: C.text, outline: "none", fontFamily: "inherit" };
  const openCard = (c) => {
    lastOpen.current = { id: c.id, y: window.scrollY };
    const stage = colOf(c);
    const col = visible.filter((x) => colOf(x) === stage);
    if (col.findIndex((x) => x.id === c.id) >= 5) setMore((m) => new Set(m).add(stage));
    setOpenId(c.id);
  };
  const makeLinkedIn = async (templateId) => {
    if (liBusy) return;
    setLiBusy(true); setLiErr("");
    const res = await createTextPost(supabase, templateId);
    setLiBusy(false);
    if (res.error) { setLiErr(res.error.message || "Could not make the post. Try again."); return; }
    setCards((p) => (p.some((x) => x.id === res.card.id) ? p : [{ ...res.card, versions: [] }, ...p]));
    setPickingLi(false); setStartAt(null); setOpenId(res.card.id);
  };
  const liButton = <button onClick={() => { setLiErr(""); setPickingLi(true); }} style={{ font: "inherit", fontSize: 14, fontWeight: 700, height: 40, padding: "0 16px", borderRadius: 10, border: `1px solid ${C.border}`, cursor: "pointer", background: C.inset, color: C.text }}>+ LinkedIn post</button>;
  const ideasWaiting = listed.filter((c) => !c.archived && needsApproval(c)).length;
  const cutCount = listed.filter((c) => c.archived).length;
  const typeEmpty = type !== "all" && listed.length === 0 && ["ideas", "board", "cut"].includes(view);
  const sub = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : undefined);

  return (
    <div className="tv-enter" style={{ padding: "0 4px 80px" }}>
      {}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 12, borderBottom: `1px solid ${C.border}`, marginBottom: 12, flexWrap: "wrap" }}>
        <div role="group" aria-label="View" style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
          {(hendraSpace ? VIEWS.filter((v) => v.value !== "plan") : VIEWS).map((v) => {
            const on = view === v.value;
            return (
              <button key={v.value} onClick={() => setView(v.value)} aria-pressed={on}
                style={{ font: "inherit", fontSize: 15, fontWeight: on ? 800 : 700, color: on ? C.text : C.text2, background: "none", border: "none", borderBottom: `3px solid ${on ? (C.accSolid || C.violet) : "transparent"}`, padding: "10px 2px 9px", marginBottom: -1, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                {v.label}
                {v.value === "ideas" && ideasWaiting > 0 && <span aria-label={`${ideasWaiting} waiting`} style={{ minWidth: 20, height: 20, padding: "0 6px", borderRadius: 999, background: C.roseFill, color: "#FFFFFF", fontSize: 12, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{ideasWaiting}</span>}
              </button>
            );
          })}
        </div>
        <span style={{ flex: 1 }} />
        <div style={{ position: "relative", paddingBottom: 8 }}>
          <button onClick={() => setNewOpen((o) => !o)} aria-expanded={newOpen} aria-haspopup="menu"
            style={{ font: "inherit", fontSize: 14, fontWeight: 800, height: 38, padding: "0 16px", borderRadius: 10, border: "none", cursor: "pointer", background: C.text, color: C.bg }}>+ New ▾</button>
          {newOpen && (
            <>
              <div onClick={() => setNewOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
              <div role="menu" aria-label="New" style={{ position: "absolute", right: 0, top: 44, zIndex: 41, width: 270, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowLoud || C.shadow, padding: 6 }}>
                {[
                  ["Idea", "Your idea, a link optional; it waits for your yes", () => { if (type === "linkedin" || type === "carousel") setType("all"); setView("ideas"); setAddingIdea(true); }],
                  ["LinkedIn post", "Pick a format, then write", () => { setLiErr(""); setPickingLi(true); }],
                  ["Plan a campaign", "Adds dated steps to the Gantt", () => setPlanning(true)],
                ].map(([label, hint, go]) => (
                  <button key={label} role="menuitem" onClick={() => { setNewOpen(false); go(); }}
                    style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: "100%", textAlign: "left", font: "inherit", background: "none", border: "none", borderRadius: 8, padding: "10px 12px", cursor: "pointer", color: C.text }}>
                    <span style={{ fontSize: 14, fontWeight: 800 }}>{label}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: C.text2, marginTop: 2 }}>{hint}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 16, flexWrap: "wrap" }}>
        <Segmented C={C} quiet label="Showing" options={SPACES} value={space} onChange={setSpace} />
        <Segmented C={C} quiet label="Type" options={TYPES} value={type} onChange={setType} />
        {view === "board" && <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts…" aria-label="Search posts" style={{ ...field, width: 200, height: 32 }} />}
        {group && <button onClick={() => setGroup(null)} style={{ font: "inherit", fontSize: 13, fontWeight: 700, height: 32, padding: "0 12px", borderRadius: 999, border: `1px solid ${C.border}`, background: "transparent", color: C.text2, cursor: "pointer" }}>✕ Clear filter</button>}
        <span style={{ flex: 1 }} />
        {view === "board" && <Segmented C={C} quiet label="Layout" options={LAYOUTS} value={layout} onChange={setLayout} />}
        <button onClick={() => setView(view === "cut" ? "board" : "cut")} aria-pressed={view === "cut"}
          style={{ font: "inherit", fontSize: 13, fontWeight: 700, height: 32, padding: "0 6px", border: "none", background: "none", color: view === "cut" ? C.text : C.text2, textDecoration: "underline", cursor: "pointer" }}>{view === "cut" ? "← Back from Cut" : `Cut (${cutCount})`}</button>
        {!loading && !hendraSpace && <ContentPipeline C={C} supabase={supabase} cards={withoutHendra(cards)} onOpenLibrary={() => setView("library")} />}
      </div>
      {view === "board" && layout === "columns" && (
        <TileRow min={175} style={{ marginBottom: 18 }}>
        <Tile C={C} onClick={() => setGroup((x) => (x === "yours" ? null : "yours"))} selected={group === "yours"}
          tone={summary.yours.length ? "rose" : null} loud={!loading && summary.yours.length > 0}
          value={loading ? "…" : summary.yours.length} label="Your move" />
        <Tile C={C} onClick={() => setGroup((x) => (x === "claude" ? null : "claude"))} selected={group === "claude"}
          tone={summary.stuck.length ? "amber" : null} value={loading ? "…" : summary.claude.length} label="With Claude"
          sub={summary.stuck.length ? `${summary.stuck.length} stuck over 2 days` : undefined} />
        <Tile C={C} onClick={() => setGroup((x) => (x === "going" ? null : "going"))} selected={group === "going"}
          tone={summary.going.length ? "teal" : null} value={loading ? "…" : summary.going.length} label="Going out in 7 days"
          sub={summary.nextOut ? `Next ${sub(summary.nextOut)}` : undefined} />
        <Tile C={C} onClick={() => setGroup((x) => (x === "posted" ? null : "posted"))} selected={group === "posted"}
          tone={hendraSpace ? null : summary.cadence.every((a) => a.met) ? "teal" : summary.cadence.some((a) => !a.met && !a.canReach) ? "amber" : null}
          value={loading ? "…" : summary.posted.length} label="Posted this week"
          sub={hendraSpace ? "@hendra" : `Dylan's World ${summary.cadence[0].posted} · House of TenPlus ${summary.cadence[1].posted} — min ${summary.cadence[0].min}, aim ${summary.cadence[0].aim}`} />
        <Tile C={C} onClick={() => setGroup((x) => (x === "scored" ? null : "scored"))} selected={group === "scored"}
          tone={summary.scored.length ? "teal" : null} value={loading ? "…" : summary.scored.length} label="Scored" />
        </TileRow>
      )}
      {pickingLi && <LinkedInPostPicker C={C} busy={liBusy} error={liErr} onPick={makeLinkedIn} onClose={() => setPickingLi(false)} bar={liBar} />}
      {planning && <PlanCampaign C={C} supabase={supabase} campaigns={campaigns} onClose={() => setPlanning(false)} />}

      {loading ? <Card C={C}><Skeleton C={C} rows={6} /></Card>
        : typeEmpty ? (
          <Card C={C} title={emptyText(type)}>
            <div data-testid="type-empty" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 14, color: C.text2 }}>
              <span style={{ flex: 1, minWidth: 220 }}>{type === "linkedin" ? "Start one with + LinkedIn post." : `None in ${hendraSpace ? "Hendra's space" : space === "all" ? "any space" : "Dylan + TenPlus"} yet.`}</span>
              {type === "linkedin" && liButton}
              <button onClick={() => setType("all")} style={{ font: "inherit", fontSize: 14, fontWeight: 700, height: 40, padding: "0 16px", borderRadius: 10, border: `1px solid ${C.border}`, cursor: "pointer", background: "transparent", color: C.text }}>Show all types</button>
            </div>
          </Card>
        )
        : view === "ideas" ? <ContentIdeas C={C} supabase={supabase} cards={listed} slotCards={shownCards} person={person || "dylan"} hendraSpace={hendraSpace} hendraIdeas={ideaIsJoes(space, person)} weekRow={weekRow} today={vancouverDay()} onOpen={openCard} onDecided={decided} onPatched={patchLocal} notify={notify}
            adding={addingIdea} setAdding={setAddingIdea} onAdded={(card) => card && setCards((p) => (p.some((x) => x.id === card.id) ? p : [{ ...card, versions: [] }, ...p]))} />
        : view === "week" || view === "next" ? (
          <div style={{ display: "grid", gap: 16 }}>
            {hendraSpace
              ? <Card C={C}><div style={{ fontSize: 14, color: C.text2 }}>The week plan is Dylan + TenPlus's. Your posts are on the Board.</div></Card>
              : <WeekStrip key={view} C={C} cards={withoutHendra(cards)} cadenceRow={weekRow} today={vancouverDay()} onOpen={openCard} onMoveDay={moveDay} alwaysOpen
                  startAt={addDays(weekStartOf(vancouverDay()), view === "next" ? 7 : 0)} />}
            <ContentShoot C={C} supabase={supabase} cards={listed} today={localDay()} onOpen={openCard} onPatched={patchLocal} notify={notify} only={view === "next" ? "next" : "this"} />
          </div>
        )
        : view === "board" && layout === "list" ? <AllView C={C} cards={listed} today={vancouverDay()} onOpen={openCard} />
        : view === "board" && layout === "results" ? <ResultsView C={C} cards={listed} onOpen={openCard} />
        : view === "plan" && !hendraSpace ? <ContentPlan C={C} supabase={supabase} cards={withoutHendra(cards || [])} onGo={setView} onOpen={(it) => { const c = (cards || []).find((x) => x.id === it.id); if (c) openCard(c); }} />
        : view === "library" ? <ContentLibrary C={C} supabase={supabase} />
        : view === "cut" ? <CutView C={C} cards={listed} onOpen={openCard} onRestore={restore} />
        : (
          <Card C={C} flush title={<CardTitle C={C} dot={C.violet}>{group ? GROUP_TITLE[group] : `Every ${{ reel: "reel", one_liner: "one-liner", carousel: "carousel", linkedin: "LinkedIn post" }[type] || "post"} by stage`}</CardTitle>} right={<span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.inset, padding: "3px 10px", borderRadius: 999 }}>{visible.length} post{visible.length === 1 ? "" : "s"}</span>}>
            <div style={{ borderTop: `1px solid ${C.border}`, padding: 16 }}>
              <div style={{ display: "flex", gap: 14, overflowX: "auto", paddingBottom: 6 }}>
                {COLUMNS.map((stage) => {
                  const col = visible.filter((c) => colOf(c) === stage);
                  const expanded = more.has(stage);
                  const shown = expanded ? col : col.slice(0, 5);
                  return (
                    <section key={stage} aria-label={stage}
                      onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (overStage !== stage) setOverStage(stage); }}
                      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOverStage((o) => (o === stage ? null : o)); }}
                      onDrop={(e) => { e.preventDefault(); dropOn(stage, e.dataTransfer.getData("text/plain") || dragId); }}
                      style={{ flex: "0 0 270px", background: C.inset, border: `1px ${overStage === stage ? "dashed" : "solid"} ${overStage === stage ? (C.accSolid || C.violet) : C.border}`, borderRadius: 16, display: "flex", flexDirection: "column", transition: "border-color 120ms" }}>
                      <div style={{ padding: "13px 15px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <h3 style={{ margin: 0, fontWeight: 800, fontSize: 15, color: C.text }}>{stage}</h3>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, background: C.card, padding: "2px 9px", borderRadius: 999 }}>{col.length}</span>
                      </div>
                      <div className="tv-stagger" style={{ padding: "0 10px 10px", display: "flex", flexDirection: "column", gap: 8, minHeight: 80 }}>
                        {col.length === 0
                          ? <div style={{ padding: 16, textAlign: "center", color: C.faint, fontSize: 13.5, border: `1.5px dashed ${C.border}`, borderRadius: 12 }}>{(liBoard && LI_EMPTY[stage]) || (olBoard && OL_EMPTY[stage]) || `Nothing at ${stage} yet`}</div>
                          : shown.map((c) => <BoardCard key={c.id} c={c} C={C} jobs={jobs} liBar={liBar} flash={flashId === c.id} dragging={dragId === c.id} onOpen={() => openCard(c)} onWentOut={() => wentOut(c)}
                              onDragStart={(e) => { e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.effectAllowed = "move"; setDragId(c.id); }}
                              onDragEnd={() => { setDragId(null); setOverStage(null); }} />)}
                        {col.length > 5 && (
                          <button onClick={() => setMore((m) => { const n = new Set(m); expanded ? n.delete(stage) : n.add(stage); return n; })}
                            style={{ background: "none", border: "none", font: "inherit", fontSize: 14, fontWeight: 700, color: C.text2, cursor: "pointer", padding: 6 }}>
                            {expanded ? "Show fewer" : `${col.length - 5} more ›`}
                          </button>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </Card>
        )}
      <Toast C={C} toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

const OL_EMPTY = { "Line and sound": "A one-liner lands here after your yes.", "Ready to film": "Line locked and sound picked: ready to film." };
const LI_EMPTY = { Writing: "A post lands here after your yes.", "Ready to post": "Approved posts wait here until you post them." };
function liRefPill(c, bar) {
  if (!isTextPost(c)) return null;
  const refs = liveRefs(c);
  const lead = refs.find((r) => r.main) || refs[0];
  if (!lead) return { tone: "amber", text: "No reference yet" };
  const chk = barCheck(lead, bar);
  return chk.passes ? null : chk.below ? { tone: "amber", text: "Reference below the bar" } : { tone: "amber", text: "Reference to check" };
}
function BoardCard({ c, C, jobs, liBar = null, flash, dragging, onOpen, onWentOut, onDragStart, onDragEnd }) {
  const m = moveOf(c);
  const img = imageOf(c);
  const day = (d) => (d ? new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "");
  const out = shownDate(c);
  let pill;
  if (m.who === "you") pill = <Pill C={C} tone="rose" strong>Your move</Pill>;
  else if (m.who === "claude") pill = m.stuck
    ? <Pill C={C} tone="amber">Stuck {Math.max(2, Math.floor((Date.now() - Date.parse(c.updated_at)) / 86400000))}d</Pill>
    : <Pill C={C}>With Claude</Pill>;
  else if (m.who === "going" && lastPostedDay(c)) pill = <Pill C={C} tone="teal">Posted {new Date(lastPostedDay(c) + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</Pill>;
  else if (m.who === "going") pill = <Pill C={C} tone="teal">Going out {out ? new Date(out + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" }) : ""}</Pill>;
  else if (m.reason === "window passed") pill = <Pill C={C} style={{ opacity: 0.6 }}>Window passed</Pill>;
  const fl = flagsOf(c).length;
  const unapproved = needsApproval(c);
  const liPill = liRefPill(c, liBar);
  const tag = buildTag(c);
  const job = jobPill(c.id, jobs);
  return (
    <div onClick={onOpen} role="button" tabIndex={0} data-card-id={c.id} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }} className="tv-lift"
      draggable={!!onDragStart} onDragStart={onDragStart} onDragEnd={onDragEnd}
      style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: "11px 12px", cursor: onDragStart ? "grab" : "pointer", boxShadow: flash ? `0 0 0 3px ${C.accSolid || C.violet}` : C.shadow, transition: "box-shadow 240ms", opacity: dragging ? 0.45 : m.reason === "window passed" ? 0.7 : 1 }}>
      <div style={{ display: "flex", gap: 10 }}>
        {img ? <img src={img} alt="" style={{ width: 64, height: 114, objectFit: "cover", borderRadius: 8, flex: "none" }} />
          : <div aria-hidden="true" style={{ width: 64, height: 114, borderRadius: 8, background: C.inset, border: `1px solid ${C.border}`, flex: "none" }} />}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text, lineHeight: 1.3 }}>{c.title || "Untitled"}</div>
          <div style={{ fontSize: 12.5, color: C.text2, marginTop: 3 }}>{destinationsText(c)}</div>
          {out && <div style={{ fontSize: 12.5, color: C.text2 }}>{day(out)}</div>}
          {fl > 0 && <div style={{ fontSize: 12.5, color: C.amber, marginTop: 2 }}>⚑ {fl} flag{fl === 1 ? "" : "s"}</div>}
          {unapproved && <div style={{ marginTop: 4 }}><Pill C={C} tone="amber">Not approved yet</Pill></div>}
          {liPill && <div style={{ marginTop: 4 }}><Pill C={C} tone={liPill.tone}>{liPill.text}</Pill></div>}
          {(tag || job) && <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }}>
            {tag && (tag.loud
              ? <span data-build-tag="" style={{ fontSize: 12.5, fontWeight: 800, color: "#FFFFFF", background: "#267A41", borderRadius: 999, padding: "3px 10px", whiteSpace: "nowrap" }}>{tag.text}</span>
              : <Pill C={C} tone={tag.tone}>{tag.text}</Pill>)}
            {job && <span title={job.detail || undefined}><Pill C={C} tone={job.tone}>{job.text}</Pill></span>}
          </div>}
        </div>
      </div>
      <div style={{ marginTop: 9, display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
        {pill}
        {m.move === "Did it go out?" && onWentOut ? (
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>Did it go out?</span>
            <button onClick={(e) => { e.stopPropagation(); onWentOut(); }}
              style={{ font: "inherit", fontSize: 14, fontWeight: 800, color: C.accOn || "#fff", background: C.accSolid || C.text, border: "none", borderRadius: 10, padding: "7px 12px", cursor: "pointer" }}>✓ Yes</button>
            <span style={{ fontSize: 12.5, color: C.text2 }}>No? Open it</span>
          </div>
        ) : m.who === "you" && <span style={{ fontSize: 14, fontWeight: 800, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "7px 12px" }}>{m.move} ›</span>}
      </div>
    </div>
  );
}
