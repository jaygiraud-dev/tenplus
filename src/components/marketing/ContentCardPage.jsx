import { useEffect, useRef, useState } from "react";
import { Card, Flag, Pill, DISPLAY } from "../ui";
import { onFocusLeave } from "../../lib/useAutoSave";
import { Screen } from "../../pages/pwa/kit";
import { useLiveFields, useSaveState, saveLabel } from "../../lib/liveSave";
import { SaveMark, GrowArea } from "./LiveBits";
import { flagsOf, stageOf, isTextPost, isCarousel, isOneLiner } from "../../lib/contentCards";
import { PillarPicker } from "./WeekPlanUI";
import { pillarInfo, pillarOf } from "../../lib/weekPlan";
import { isHendraCard } from "../../lib/contentSpaces";
import { geminiOf, roundsOf, cutStats } from "../../lib/cutRounds";
import { coverShotOf, coverDefinition, coverTitleFor, titleWords, titleLengthOk, titleAimed, COVER_TYPES, COVER_TAKE_TIP, CANDID_FALLBACK } from "../../lib/coverShot";
import {
  reviewCut, cutIt, restoreCard, dismissFlag, saveField, saveReference, saveCoverShot, savePillar, saveSpace, saveScriptLine, saveBrollLine, addBeat, changeBeat, shiftBeat, saveWhat, markWentOut, markTextPosted, deleteCard, saveHooks,
} from "../../lib/contentData";
import {
  PLATFORM_NAME, whenLabel, dayLabel, scheduleRows, referenceLines, qaOf, resultsOf,
  resultNumbers, imageOf, latestCut, exampleUrl, exampleLabel, wordCount, isHttp, needsReupload,
  scriptBeats, blankParts, isV2, liveRefs, shownDateInfo,
  mainRef, beatsSource, filmWaitText, slideSets, cameraOf, cameraPatch, downloadHref, cutFileName, readTime, otherLines, earlierLines, soundPicks, soundPlan, soundPickPatch, savedPatch, songRows, embedUrl, oneLinerFilmPatch, oneLinerFilmValues, filmedInAppPatch, cameraWayPatch, frameBoxes, frameTickPatch, pickedSound } from "../../lib/contentView";
import { RefsStep, LessonBox, LengthBar, BeatHelpers, hasHelpers, ScriptStep, FilmLines, FilmExample, HaveNeed, ForTheEdit, ReviewStep, BeforeYouFilm, TakeCheck, PhoneCheck, approveScript, sendScriptFor, MainRefPeek } from "./ContentBriefSteps";
import FilmingView from "./FilmingView";
import { ruleChecks, wordRange, lengthCheck, beatWarnings, wordsIn } from "../../lib/scriptChecks";
import EngineJob, { useCardJobs } from "./EngineJob";
import UploadTakes from "./UploadTakes";
import ShotPlanStep from "./ShotPlanStep";
import CardChat from "./CardChat";
import CarouselMakeIt from "./CarouselMakeIt";
import { useMe, NowBar } from "./HandoffBar";
import { nowOf, actionAllowed, tabsOf } from "../../lib/cardNow";
import { brollMetaOf, brollHistoryOf, editedLine, versionLine } from "../../lib/brollHistory";
import { startJob } from "../../lib/contentJobsData";
import { FS, R, fieldFs, btnH, chipH, tapLink, Button, CardPhone, MoreInfo } from "./cardSizes";
import { linkedinStage, BAR_KEY, readBar, barLines, barCheck, LI_FORMATS, formatOf, formatInfo, formatReviewState, canAskFormat, postText, seeMoreCut, postFiles, downloadUrl, fromCarousel } from "../../lib/linkedinPost";
import { approvalOf } from "../../lib/contentIdeas";
import { hooksOf, hookLabel, addHook, editHook, removeHook, MAX_HOOKS, liveHooks } from "../../lib/trialHooks";
import { canSend, reviewState } from "../../lib/scriptReview";
import { typeOf, cardTypeOf, cardFormatPlan, typeChipFor, typeChipKey } from "../../lib/contentTypes";
import { saveAltLine, swapAltLine } from "../../lib/contentData";
import { saveApproval, saveFormat, askFormat, dismissBrollGap, saveOneLiner, saveAudio, saveExtra, markAppPosted, approveBuild, takeShotProposal, dropShotProposal } from "../../lib/contentData";
import TakesPicker from "./TakesPicker";
import BtsTick from "./BtsTick";
import { btsAnswered } from "../../lib/btsPhotos";
import { EditState } from "./ShotPlanStep";
import { openGaps, gapText, gapKey } from "../../lib/brollGaps";
import { authFetch } from "../../lib/authFetch";
import { HelpTip } from "../HelpPanel";

const MONO = "'JetBrains Mono', ui-monospace, monospace";
const lines = (t) => String(t || "").split("\n").map((x) => x.trim()).filter(Boolean);
const cardTitle = (C, t) => <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>{t}</h2>;
const shortDay = (iso) => (iso ? dayLabel(String(iso).slice(0, 10)) : "");

const TAB_OF = {
  "cc-write": "write", "cc-beats": "write", "cc-script": "write", "cc-refs": "write", "cc-reference": "write", "cc-review2": "write", "cc-lesson": "write", "cc-brief": "write",
  "cc-shoot": "plan", "cc-plan": "plan", "cc-shot-proposal": "plan",
  "cc-film": "film", "cc-before": "film", "cc-done-filming": "film",
  "cc-approve": "approve", "cc-review": "approve", "cc-qa": "approve",
  "cc-post": "post", "cc-schedule": "post", "cc-caption": "post", "cc-result": "post", "cc-hypothesis": "post",
};
const TAB_OF_CAROUSEL = {
  "cc-refs": "reference", "cc-reference": "reference", "cc-lesson": "reference",
  "cc-write": "slides", "cc-beats": "slides", "cc-script": "slides", "cc-review2": "slides",
  "cc-make": "make", "cc-photos": "make", "cc-plan": "make", "cc-film": "make",
  "cc-approve": "approve", "cc-review": "approve", "cc-qa": "approve",
  "cc-post": "post", "cc-schedule": "post", "cc-caption": "post", "cc-result": "post", "cc-hypothesis": "post",
};
const TAB_OF_LINKEDIN = {
  "cc-answer": "idea", "cc-refs": "idea", "cc-reference": "idea", "cc-brief": "idea", "cc-lesson": "idea",
  "cc-format": "format",
  "cc-write": "write", "cc-beats": "write", "cc-script": "write", "cc-review2": "write", "cc-preview": "write",
  "cc-post": "post", "cc-posted": "post", "cc-schedule": "post", "cc-result": "post", "cc-caption": "post", "cc-review": "post", "cc-approve": "post",
};
const TAB_OF_ONE_LINER = {
  "cc-line": "line", "cc-other-lines": "line", "cc-earlier": "line", "cc-refs": "line", "cc-reference": "line", "cc-lesson": "line", "cc-review2": "line", "cc-beats": "line", "cc-write": "line", "cc-script": "line", "cc-brief": "line",
  "cc-film": "film", "cc-before": "film", "cc-done-filming": "film", "cc-plan": "film", "cc-shot-proposal": "film",
  "cc-approve": "approve", "cc-review": "approve", "cc-qa": "approve",
  "cc-sound": "line", "cc-post": "post", "cc-songs": "post", "cc-posted": "post", "cc-schedule": "post", "cc-caption": "post", "cc-result": "post", "cc-hypothesis": "post",
};
const TAB_LABELS = { line: "Line", write: "Write", plan: "Plan the shoot", film: "Film", approve: "Approve", post: "Post", reference: "Reference", slides: "Plan the slides", make: "Make it", idea: "Idea", format: "Format" };

function useLinkedInBar(supabase, on) {
  const [bar, setBar] = useState(() => readBar(null));
  useEffect(() => {
    if (!on || !supabase) return undefined;
    let off = false;
    (async () => {
      try {
        const { data } = await supabase.from("settings").select("key, value").eq("key", BAR_KEY);
        const row = Array.isArray(data) ? data[0] : data;
        if (!off && row) setBar(readBar(row.value));
      } catch {  }
    })();
    return () => { off = true; };
  }, [supabase, on]);
  return bar;
}

export default function ContentCardPage({ C, card, phone, supabase, onClose, onDecided, onPatched, onDeleted, startAt, onIdeas, viewer }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(() => new Set());
  const [mode, setMode] = useState("");
  const [reason, setReason] = useState("");
  const [briefPick, setBriefOpen] = useState(null);
  const rootRef = useRef(null);
  const [liveLines, setLiveLines] = useState(null);
  const [editAgain, setEditAgain] = useState(false);
  useEffect(() => { setEditAgain(false); }, [card.id]);
  const [chatOpen, setChatOpen] = useState(false);
  const [refsSheet, setRefsSheet] = useState(false);
  const [filming, setFilming] = useState(false);
  const [rowReq, setRowReq] = useState(null);
  const [jobs, setJobs] = useCardJobs(supabase, card.id);
  const signedIn = useMe(supabase);
  const me = viewer !== undefined ? viewer : signedIn;
  const [, tickNow] = useState(0);
  useEffect(() => { const t = setInterval(() => tickNow((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  const rev = card.review || {};
  const plan = card.plan && typeof card.plan === "object" ? card.plan : {};
  const extra = card.studio_extra || {};
  const ws = card.workspace && typeof card.workspace === "object" ? card.workspace : null;
  const versions = card.versions || [];
  const flags = flagsOf(card).filter((f) => !gone.has(f.src + f.i));
  const textPost = isTextPost(card);
  const carousel = isCarousel(card);
  const oneLiner = isOneLiner(card);
  const bar = useLinkedInBar(supabase, textPost);
  const [info, setInfo] = useState("");
  const tabs = tabsOf(card);
  const now = nowOf(card, { viewer: me, jobs, now: Date.now() });
  const [tab, setTabRaw] = useState(() => (now.note?.tab && tabs.includes(now.note.tab) ? now.note.tab : now.tab) || tabs[0]);
  const setTab = (t) => { if (tabs.includes(t)) setTabRaw(t); };
  const kindKey = typeOf(card);
  const lastKind = useRef(kindKey);
  useEffect(() => {
    if (lastKind.current === kindKey) return;
    lastKind.current = kindKey;
    setTabRaw(now.tab && tabs.includes(now.tab) ? now.tab : tabs[0]);
  }, [kindKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const lastStep = useRef(now?.tab || null);
  useEffect(() => {
    if (lastStep.current && now.tab && now.tab !== lastStep.current) setTab(now.tab);
    lastStep.current = now.tab || lastStep.current;
  }, [now.tab]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [detailsOpen, setDetailsOpen] = useState(false);

  const decide = async (label, run) => {
    if (busy) return;
    setBusy(true);
    const res = await run();
    setBusy(false);
    if (res?.error) { setError(res.error.message || "Could not save"); return false; }
    onDecided?.({ label, id: card.id, prev: res.prev, patch: res.patch });
    return true;
  };
  const closeBox = () => { setMode(""); setReason(""); };
  const remove = async () => {
    if (busy || !window.confirm(`Delete "${card.title || "this card"}"? Its script, cuts and files go with it. You can Undo right after.`)) return;
    setBusy(true);
    const res = await deleteCard(supabase, card.id);
    setBusy(false);
    if (res.error) { setError(res.error.message || "Could not delete"); return; }
    onDeleted?.(card, res.snapshot);
  };
  const approveCut = async () => { closeBox(); await decide("Cut approved", () => reviewCut(supabase, card.id, "approved", null, [], card)); };
  const sendBack = async () => {
    const asks = lines(reason);
    if (!asks.length) return;
    if (await decide("Sent back to Claude", () => reviewCut(supabase, card.id, "changes", "Back to Claude.", asks, card))) {
      closeBox();
      if (carousel) return;
      const res = await startJob(supabase, card, "edit", { note: asks.join(" · ").slice(0, 280) });
      if (res.job) setJobs((js) => [res.job, ...js]);
    }
  };
  const cut = async () => { const t = reason; closeBox(); await decide("Cut", () => cutIt(supabase, card.id, t, card)); };
  const undoBack = async () => { await decide("Back in your review", () => restoreCard(supabase, card.id, card)); };
  const removeFlag = async (f) => {
    setGone((g) => new Set(g).add(f.src + f.i));
    const res = await dismissFlag(supabase, card.id, f.src, f.text, card);
    if (res?.error) { setGone((g) => { const n = new Set(g); n.delete(f.src + f.i); return n; }); setError(res.error.message || "Could not remove the flag"); }
    else onPatched?.(card.id, res.patch);
  };
  const pickPillar = async (value) => {
    const before = card.plan;
    const res = await savePillar(supabase, card.id, value, card);
    if (res?.error) { setError(res.error.message || "Could not save the pillar"); onPatched?.(card.id, { plan: before }); }
    else onPatched?.(card.id, res.patch);
  };
  const jays = isHendraCard(card);
  const pickSpace = async (toHendra) => {
    if (toHendra === jays) return;
    const res = await saveSpace(supabase, card.id, toHendra, card);
    if (res?.error) setError(res.error.message || "Could not move the card");
    else onPatched?.(card.id, res.patch);
  };
  const reveal = (el, then) => {
    const pane = el.closest("[data-tab-pane]");
    const sheet = el.closest("[data-refs-sheet]");
    if (sheet && sheet.hidden) setRefsSheet(true);
    if ((pane && pane.hidden) || (sheet && sheet.hidden)) { if (pane && pane.hidden) setTab(pane.getAttribute("data-tab-pane")); setTimeout(then, 60); } else then();
  };
  const jump = (id) => {
    const el = [].concat(id).map((x) => rootRef.current?.querySelector("#" + x)).find(Boolean);
    if (!el) {
      const t = [].concat(id).map((x) => (textPost ? TAB_OF_LINKEDIN : carousel ? TAB_OF_CAROUSEL : oneLiner ? TAB_OF_ONE_LINER : TAB_OF)[x]).find(Boolean);
      if (t) setTab(t);
      return;
    }
    reveal(el, () => {
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const runNow = async (a) => {
    if (!a) return;
    if (a.jump) {
      if (a.beat != null) {
        if (a.label === "Show me") setRowReq({ beat: a.beat, row: "claude", t: Date.now() });
        const el = rootRef.current?.querySelector(`#cc-beats [data-beat="${a.beat}"]`);
        if (el) {
          reveal(el, () => {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            const box = el.querySelector("textarea");
            if (box) setTimeout(() => box.focus({ preventScroll: true }), 300);
          });
          return;
        }
      }
      jump(a.jump);
      return;
    }
    if (!actionAllowed(card, a)) return;
    if (a.do === "ideas") { (onIdeas || onClose)?.(); return; }
    if (a.do === "film") { setTab("film"); setFilming(true); return; }
    if (a.do === "send") { await sendScriptFor(supabase, card, decide); return; }
    if (a.do === "approve_script" || a.do === "approve_post" || a.do === "lock_line") { await approveScript(supabase, card, decide); return; }
    if (a.do === "idea_yes") { await answerIdea("yes"); return; }
    if (a.do === "posted_link") { jump("cc-posted"); return; }
    if (a.do === "copy_post") { await copyPost(); return; }
    if (a.do === "restore") { await undoBack(); return; }
    if (a.do === "posted" || a.do === "not_posted") {
      const name = PLATFORM_NAME[a.platform] || a.platform;
      await decide(a.do === "posted" ? `${name}: posted` : `${name}: didn't go out`, () => markWentOut(supabase, card.id, a.platform, a.do === "posted", card));
      return;
    }
    if (a.do === "shot_plan" || a.do === "edit") {
      const res = await startJob(supabase, card, a.do);
      if (res.error) setError(res.error); else setJobs((js) => [res.job, ...js]);
    }
  };
  const answerIdea = (state, why = "") => decide({ yes: "Yes, make it", no: "Said no", later: "Parked under Not now" }[state] || "Answer saved",
    () => saveApproval(supabase, card.id, state, why, me || "dylan", card));
  const copyPost = async () => {
    const text = postText(scriptBeats(card).map((b) => (liveLines && liveLines[String(b.index)] != null ? liveLines[String(b.index)] : b.mine)));
    try { await navigator.clipboard.writeText(text); setInfo("Copied. Paste it into LinkedIn, then say so under Post it."); }
    catch { setError("Could not copy. Select the post and copy it by hand."); }
  };
  useEffect(() => {
    if (!startAt) return undefined;
    const t = setTimeout(() => jump(startAt), 120);
    return () => clearTimeout(t);
  }, [startAt]);   // eslint-disable-line react-hooks/exhaustive-deps

  const tap = phone ? { minHeight: 44 } : {};
  const lbl = { fontSize: FS.meta, fontWeight: 700, color: C.text2, margin: "0 0 4px" };
  const body = { fontSize: FS.body, color: C.text, lineHeight: 1.5 };
  const note = { fontSize: FS.body, color: C.text2, margin: "8px 0 0", lineHeight: 1.5 };
  const gap = { fontSize: FS.body, color: C.text2, background: C.inset, border: "1px dashed " + C.border, borderRadius: 12, padding: "12px 14px", lineHeight: 1.5 };
  const kv = { display: "grid", gridTemplateColumns: phone ? "1fr" : "170px 1fr", gap: phone ? "2px 0" : "8px 16px", margin: 0 };
  const dt = { ...lbl, margin: phone ? "8px 0 0" : "2px 0 0" };
  const dd = { ...body, margin: 0 };
  const KV = ({ rows }) => (
    <dl style={kv}>{rows.map(([k, v], i) => <div key={i} style={{ display: "contents" }}><dt style={dt}>{k}</dt><dd style={dd}>{v}</dd></div>)}</dl>
  );
  const link = { color: C.tealText, fontWeight: 700 };
  const v2 = isV2(card);
  const sty = { lbl, body, note, gap, link, tap };

  const ref = referenceLines(card.reference);
  const refEdit = <ReferenceFields C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} />;
  const sReferenceView = ref ? (
    <KV rows={[
      ["Post", ref.url ? <a href={ref.url} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone), overflowWrap: "anywhere" }}>{ref.label} ↗</a> : ref.label],
      ...(ref.views != null ? [["Its views", <span style={{ fontFamily: MONO, color: C.goldText }}>{ref.views}</span>]] : []),
      ...(ref.multiple != null ? [["Against its own median", <b style={{ fontFamily: MONO, color: C.goldText }}>{ref.multiple}x</b>]] : []),
      ...(ref.why ? [["Why it works", ref.why]] : []),
    ]} />
  ) : <div style={gap}>No reference recorded on this post. Paste its link below if you have it.</div>;
  const sReference = <div style={{ display: "grid", gap: 14 }}>{sReferenceView}{refEdit}</div>;

  const shots = Array.isArray(plan.shots) ? plan.shots : [];
  const sPlanDraft = shots.length ? <KV rows={shots.map((s, i) => [`${s.clip || "Shot " + (i + 1)}${s.in != null ? ` ${s.in}–${s.out}s` : ""}`, `${s.text || ""}${s.audio ? " · " + s.audio : ""}`])} />
    : plan.summary ? <p style={{ ...body, margin: 0 }}>{plan.summary}</p> : null;

  const sCoverShotFolded = <CoverShotFields C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} fold />;

  const v = latestCut(card);
  const cover = imageOf(card);
  const older = versions.slice(1);
  const reup = needsReupload(card);
  const back = rev.status === "changes" || rev.status === "declined" || card.archived;
  const player = (ver, preload, big) => (ver.src
    ? <video controls playsInline preload={preload} poster={ver.posterSrc || cover || undefined} src={ver.src} style={{ width: "100%", maxWidth: big ? 360 : 240, aspectRatio: "9 / 16", background: C.inset, borderRadius: R.box, display: "block" }} />
    : <div role="note" style={{ ...gap, maxWidth: big ? 360 : 240, aspectRatio: big ? undefined : "9 / 16", display: "flex", flexDirection: "column", gap: 4, alignItems: "center", justifyContent: "center", textAlign: "center" }}>
        {ver.needsUpload
          ? <><b>Video not uploaded yet</b><span>{ver.expects ? <>Expects <code>{ver.expects}</code></> : "File name not recorded"}</span></>
          : "This cut isn't stored here — Claude has the file."}
      </div>);
  const downloadLink = (ver) => {
    const href = ver?.src ? downloadHref(ver.src, cutFileName(card, ver)) : null;
    return href ? <a href={href} download={cutFileName(card, ver)} data-testid="download-cut" style={{ ...link, ...tapLink(phone), display: "inline-flex", alignItems: "center", minHeight: phone ? 44 : 32 }}>⬇ Download video</a> : null;
  };
  const downloadCover = async () => {
    try {
      const blob = await (await fetch(cover)).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `cover-${card.studio_id || card.id}.${(blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg")}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch { window.open(cover, "_blank", "noopener"); }
  };
  const fileNote = extra.files?.note ? <p style={{ ...note, marginTop: 0, marginBottom: 12 }}>{extra.files.note}</p> : null;
  const backBox = back ? (
    <div data-testid="back-box" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", marginBottom: 14 }}>
      <div style={{ fontSize: FS.body, fontWeight: 800, color: C.text }}>{rev.status === "changes" ? "Back with Claude" : "Cut"}{rev.at ? " · " + String(rev.at).slice(0, 10) : ""}</div>
      {rev.note && <p style={note}>{rev.note}</p>}
      {(rev.asks || []).length > 0 && <div style={{ marginTop: 6 }}>{rev.asks.map((a, i) => <div key={i} style={{ ...body, fontSize: FS.body }}>· {a}</div>)}</div>}
      <Button C={C} disabled={busy} style={{ ...tap, marginTop: 10 }} onClick={undoBack}>Undo</Button>
    </div>
  ) : null;
  const reupNote = reup.length > 0 ? <div role="note" style={{ ...gap, marginBottom: 12 }}><b>Needs re-uploading:</b> {reup.map((r) => r.label ? (r.expects ? `${r.label} (${r.expects})` : r.label) : r.expects || "a version").join(" · ")}</div> : null;
  const cutLabel = v ? <p style={lbl}>Latest version · {v.label || "v" + versions.length}</p> : null;
  const coverBlock = (small) => cover ? (
    <div style={small ? { display: "flex", gap: 12, alignItems: "center" } : { display: "grid", gap: 8, justifyItems: "start" }}>
      <img src={cover} alt="Cover" style={{ width: small ? 72 : "100%", maxWidth: 200, aspectRatio: "9 / 16", objectFit: "cover", borderRadius: 12, background: C.inset, flex: "none" }} />
      <Button C={C} style={tap} onClick={downloadCover}>⬇ Download cover</Button>
    </div>
  ) : <div style={{ ...gap, maxWidth: 260 }}>No cover stored here yet.</div>;
  const geminiAsk = v && !carousel && !geminiOf(v).checked && v.id ? <EngineJob C={C} supabase={supabase} card={card} kind="gemini_check" versionId={v.id} label="Ask Gemini to check this cut" jobs={jobs} setJobs={setJobs} phone={phone} /> : null;
  const nextEdit = v && !carousel && rev.status === "changes" ? <EngineJob C={C} supabase={supabase} card={card} kind="edit" label="Start the next edit" jobs={jobs} setJobs={setJobs} phone={phone} /> : null;
  const olderFold = older.length > 0 ? (
    <details data-testid="older-versions">
      <summary style={{ ...lbl, cursor: "pointer", margin: 0, minHeight: phone ? 44 : 36, display: "flex", alignItems: "center" }}>Older versions ({older.length})</summary>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10 }}>
        {older.map((o, i) => <figure key={o.id || i} style={{ margin: 0 }}>{player(o, "none", false)}<figcaption style={{ ...lbl, marginTop: 4 }}>{o.label}</figcaption>{downloadLink(o)}</figure>)}
      </div>
    </details>
  ) : null;
  const deciding = v && rev.status !== "approved" && !card.archived;
  const callButtons = deciding ? (
    <div style={{ display: "flex", gap: 8, flexWrap: phone ? "nowrap" : "wrap" }}>
      <Button C={C} kind="primary" disabled={busy} style={{ ...tap, ...(phone ? { flex: "1 1 0", padding: "10px 8px" } : null) }} onClick={approveCut}>Approve</Button>
      <Button C={C} disabled={busy} aria-expanded={mode === "changes"} style={{ ...tap, ...(phone ? { flex: "1 1 0", padding: "10px 8px", whiteSpace: "nowrap" } : null) }} onClick={() => { setReason(""); setMode(mode === "changes" ? "" : "changes"); }}>Ask for changes</Button>
      <Button C={C} disabled={busy} aria-expanded={mode === "cut"} style={{ ...tap, ...(phone ? { flex: "none", padding: "10px 12px" } : null) }} onClick={() => { setReason(""); setMode(mode === "cut" ? "" : "cut"); }}>Cut it</Button>
    </div>
  ) : null;
  const callBox = deciding && mode ? (
    <div data-testid="call-box" style={{ marginTop: 12, background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: 14 }}>
      <label htmlFor="cc-reason" style={lbl}>{mode === "changes" ? "What needs to change?" : "Why? (optional)"}</label>
      <textarea id="cc-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} rows={4}
        placeholder={mode === "changes" ? "The opening text is too small to read" : "It's not true to how it actually went"}
        style={{ width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", resize: "vertical" }} />
      <MoreInfo style={{ fontSize: FS.meta, color: C.text2, marginTop: 6 }}>{mode === "changes" ? "One change per line. The card goes back to Claude." : "The card leaves the board. You can bring it back from the Cut view."}</MoreInfo>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {mode === "changes"
          ? <Button C={C} kind="primary" disabled={busy || !reason.trim()} style={tap} onClick={sendBack}>Send back to Claude</Button>
          : <Button C={C} kind="act" disabled={busy} style={tap} onClick={cut}>Cut it</Button>}
        <Button C={C} style={tap} onClick={closeBox}>Cancel</Button>
      </div>
    </div>
  ) : null;
  const callBlock = deciding ? <div><p style={lbl}>Your call</p>{callButtons}{callBox}</div> : null;
  const approvedNote = rev.status === "approved" ? <p style={note}>✓ Approved{rev.at ? " " + String(rev.at).slice(0, 10) : ""}.</p> : null;
  const qa = qaOf(extra);
  const QA_IC = { pass: ["✓", "Done", C.tealText], wait: ["…", "Claude, next", C.text2], fix: ["!", "Claude is fixing", C.amber], you: ["?", "Your call", C.rose] };
  const wentOut = scheduleRows(card).some((r) => r.state === "posted");
  const sQa = qa && !wentOut && (
    <div>
      <MoreInfo style={{ fontSize: FS.body, color: C.text2, margin: "0 0 10px" }}>Claude checks every video before it's scheduled: quality, sound, length, text, caption, hashtags, brand rules. Green is done. Pink needs your call. Nothing goes out until every line is green.</MoreInfo>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Pill C={C} tone={qa.pass === qa.n ? "teal" : null}>{qa.pass} of {qa.n} done</Pill>
        {qa.you > 0 && <Pill C={C} tone="rose" strong>{qa.you} need{qa.you === 1 ? "s" : ""} your call</Pill>}
        {(qa.posting.when || qa.posting.where) && <span style={{ fontSize: FS.body, color: C.text2 }}>{qa.posting.when ? "Posting " + whenLabel(qa.posting.when) + " · " : ""}📍 {qa.posting.where}{qa.posting.mode ? " · " + qa.posting.mode : ""}</span>}
      </div>
      {qa.items.map((x, i) => {
        const ic = QA_IC[x.status] || ["·", "", C.text2];
        return (
          <div key={i} style={{ display: "flex", gap: 12, padding: "10px 0", borderTop: "1px solid " + C.border }}>
            <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: "50%", border: "1.5px solid " + ic[2], color: ic[2], display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: FS.meta, flex: "none" }}>{ic[0]}</span>
            <div style={{ minWidth: 0 }}>
              <div style={body}><b>{x.label}</b><span style={{ marginLeft: 8, fontSize: FS.meta, fontWeight: 700, color: ic[2] }}>{ic[1]}</span></div>
              <div style={{ fontSize: FS.body, color: C.text2 }}>{x.note}</div>
            </div>
          </div>
        );
      })}
      {qa.updated && <div style={{ ...lbl, marginTop: 8 }}>Checked by Claude · {qa.updated}</div>}
    </div>
  );

  const hyp = card.hypothesis && typeof card.hypothesis === "object" ? card.hypothesis : null;
  const sHyp = hyp ? (
    <KV rows={[
      ...["format", "hook_type", "length_s", "music", "cover_type", "slot"].filter((k) => hyp[k] != null).map((k) => [k.replace(/_/g, " "), String(hyp[k])]),
      ...(hyp.betting_on ? [["Betting on", hyp.betting_on]] : []),
    ]} />
  ) : <div style={gap}><b>Not recorded.</b> What this post is betting on, written down before it goes out. Without it, the result afterwards teaches nothing — you can only tell a story about it.</div>;

  const rows = scheduleRows(card);
  const sSchedule = rows.length ? (
    <div style={{ display: "grid", gap: 10 }}>
      {rows.map((r) => (
        <div key={r.platform} style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
          <span style={{ ...lbl, width: 86, margin: 0 }}>{r.name}</span>
          {r.state === "posted" ? (
            <span style={body}><b style={{ color: C.tealText }}>✓ Posted {whenLabel(r.at) || "(time not recorded)"}</b>{r.url && <> · <a href={r.url} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone) }}>View post ↗</a></>}</span>
          ) : r.passed ? (
            <span style={{ ...body, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span><b>{whenLabel(r.at)}</b> <span style={{ color: C.text2 }}>· time's up.</span> <b style={{ color: C.rose }}>Did it go out?</b></span>
              <Button C={C} kind="primary" disabled={busy} style={tap} onClick={() => decide(`${r.name}: posted`, () => markWentOut(supabase, card.id, r.platform, true, card))}>✓ Yes, posted</Button>
              <Button C={C} disabled={busy} style={tap} onClick={() => decide(`${r.name}: didn't go out`, () => markWentOut(supabase, card.id, r.platform, false, card))}>No, it didn't</Button>
            </span>
          ) : r.state === "scheduled" ? (
            <span style={body}><b>{whenLabel(r.at) || "Scheduled"}</b> <span style={{ color: C.text2 }}>· {r.mode === "reminder" ? "you tap the sound" : "posts itself"}</span>{r.note && <span style={{ color: C.text2 }}> — {r.note}</span>}</span>
          ) : <span style={{ ...body, color: C.text2 }}>{r.note || "not scheduled"}</span>}
        </div>
      ))}
    </div>
  ) : <div style={gap}><b>Not scheduled.</b> Everything goes out in reminder mode — your phone buzzes at the slot and you choose. Nothing here publishes on its own.</div>;

  const results = resultsOf(card);
  const resultBlock = (result, i) => {
    const nums = resultNumbers(result);
    return (
      <div key={i} style={i ? { marginTop: 16, paddingTop: 14, borderTop: "1px solid " + C.border } : null}>
        {results.length > 1 && <div style={{ ...lbl, marginBottom: 6 }}>{PLATFORM_NAME[result.platform] || result.platform}</div>}
        <div style={{ display: "grid", gridTemplateColumns: phone ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap: 10 }}>
          {nums.map((n) => (
            <div key={n.key} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 12px" }}>
              <div style={lbl}>{n.label}</div>
              <div style={{ fontFamily: MONO, fontSize: FS.card, fontWeight: 700, color: n.value ? C.goldText : C.faint }}>{n.value ?? "—"}</div>
            </div>
          ))}
        </div>
        <div style={{ ...body, marginTop: 10, color: C.text2 }}>
          {result.posted && <>Posted {shortDay(result.posted)}</>}{result.source && <> · {result.source}</>}{result.pulled_at && <> · pulled {shortDay(result.pulled_at)}</>}
          {isHttp(result.url) && <> · <a href={result.url} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone) }}>View post ↗</a></>}
        </div>
        {result.note && <p style={{ ...body, margin: "8px 0 0" }}>{result.note}</p>}
      </div>
    );
  };
  const sResult = results.length ? <div>{results.map(resultBlock)}</div>
    : <div style={gap}>Nothing recorded yet. At 24 hours, 72 hours and 7 days this fills with views, saves and sends — each as a multiple of your rolling median, not a raw number.</div>;

  const BRIEF_KEYS = ["what", "how", "why", "focus", "beats", "shots", "examples"];
  const hasPart = (k) => !!ws && (Array.isArray(ws[k]) ? ws[k].length > 0 : typeof ws[k] === "string" && !!ws[k].trim());
  const briefParts = (keys) => (
    <div style={{ display: "grid", gap: 18 }}>
      {keys.includes("what") && ws.what && <div><p style={lbl}>What it is</p><p style={{ ...body, margin: 0 }}>{ws.what}</p></div>}
      {keys.includes("how") && Array.isArray(ws.how) && ws.how.length > 0 && <div><p style={lbl}>How to do it</p><ol style={{ ...body, margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>{ws.how.map((h, i) => <li key={i}>{h}</li>)}</ol></div>}
      {keys.includes("why") && ws.why && <div><p style={lbl}>Why it works</p><p style={{ ...body, margin: 0 }}>{ws.why}</p></div>}
      {keys.includes("focus") && Array.isArray(ws.focus) && ws.focus.length > 0 && <div><p style={lbl}>Focus on this</p><div style={{ display: "grid", gap: 6 }}>{ws.focus.map((f, i) => <div key={i} style={body}>{f.lesson && <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.violet, marginRight: 8 }}>{f.lesson}</span>}{f.text}</div>)}</div></div>}
      {keys.includes("beats") && Array.isArray(ws.beats) && ws.beats.length > 0 && (
        <div><p style={lbl}>The script</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ws.beats.map((b, i) => (
              <div key={i} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ ...body, fontWeight: 800 }}>{b.name} <span style={{ fontWeight: 600, fontSize: FS.meta, color: C.text2 }}>· {b.start}–{b.end}s{b.budget ? ` · up to ${b.budget} words (${wordCount(b.draft)} in the draft)` : ""}</span></div>
                {(b.draft || b.sample) && <div style={{ ...body, whiteSpace: "pre-wrap", marginTop: 4 }}>{b.draft || b.sample}</div>}
                {b.prompt && <div style={{ fontSize: FS.body, color: C.text2, marginTop: 4 }}>{b.prompt}</div>}
                {b.coach && <div style={{ fontSize: FS.body, color: C.text2, marginTop: 2 }}>{b.coach}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
      {keys.includes("shots") && Array.isArray(ws.shots) && ws.shots.length > 0 && <div><p style={lbl}>Shot list</p><ul style={{ ...body, margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>{ws.shots.map((s, i) => <li key={i}>{typeof s === "string" ? s : s.text || s.shot}</li>)}</ul></div>}
      {keys.includes("examples") && Array.isArray(ws.examples) && ws.examples.length > 0 && (
        <div><p style={lbl}>Watch these first</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {ws.examples.map((id) => <a key={id} href={exampleUrl(id)} target="_blank" rel="noreferrer" style={{ ...link, fontSize: FS.body, border: "1px solid " + C.border, background: C.inset, borderRadius: 999, padding: phone ? "11px 14px" : "6px 12px" }}>{exampleLabel(id)} ↗</a>)}
          </div>
        </div>
      )}
    </div>
  );
  const briefOpen = briefPick ?? !versions.length;
  const sBrief = ws && (
    <div>
      <Button C={C} style={tap} aria-expanded={briefOpen} onClick={() => setBriefOpen(!briefOpen)}>{briefOpen ? "Close the brief" : "Open the brief"}</Button>
      {briefOpen && <div style={{ marginTop: 14 }}>{briefParts(BRIEF_KEYS)}</div>}
    </div>
  );

  let v2Body = null, tabDone = null;
  {
    const final = !!(plan.script && plan.script.final_at);
    const wBuilt = !!plan.build?.at || versions.length > 0;
    const wLocked = (final && !editAgain) || (final && wBuilt);
    const sCaptionPost = <CaptionFields C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} note={note} />;
    const hasPlan = shots.length > 0 || !!plan.summary;
    const hasTakes = Array.isArray(plan.take_check?.rows) && plan.take_check.rows.length > 0;
    const hasReview = !!plan.script?.review?.at;
    const h3 = { ...lbl, fontSize: FS.row, margin: "0 0 8px", color: C.text };
    const helpers = hasHelpers(card);
    const typed = scriptBeats(card).map((b) => ({ n: b.n, text: liveLines && liveLines[String(b.index)] != null ? liveLines[String(b.index)] : b.mine }));
    const marks = ruleChecks(card.workspace?.rules, typed);
    const sent = !!plan.script?.sent_at;
    const anyLine = scriptBeats(card).some((b) => String(b.mine || "").trim());
    const showBeat = (index) => {
      setRowReq({ beat: index, row: "claude", t: Date.now() });
      const el = rootRef.current?.querySelector(`#cc-beats [data-beat="${index}"]`);
      if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    };
    const beatsBlock = (
      <div style={{ minWidth: 0 }}>
        <ScriptFields key={card.id + ":" + scriptBeats(card).map((b) => b.beat).join("|")} C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} gap={gap} locked={wLocked} refs={liveRefs(card)} viewer={me}
          marks={marks} onLive={setLiveLines} openReq={rowReq} slides={carousel} textPost={textPost}
          beatOps={!wLocked && supabase ? { busy, run: (index, patch) => decide(patch === null ? (carousel ? "Slide removed" : "Beat removed") : "Beat changed", () => changeBeat(supabase, card.id, index, patch, card)),
            move: (from, to) => decide(carousel ? "Slide moved" : "Beat moved", () => shiftBeat(supabase, card.id, from, to, card)) } : null} />
        {!wLocked && supabase && scriptBeats(card).length > 0 && <AddBeat C={C} card={card} phone={phone} lbl={lbl} busy={busy} noun={textPost ? "part" : carousel ? "slide" : "beat"}
          run={(after, beat) => decide("Beat added", () => addBeat(supabase, card.id, after, beat, card))} />}
      </div>
    );
    const footer = (
      <div id="cc-script" style={{ marginTop: 4, position: "sticky", bottom: phone ? 0 : 8, zIndex: 3 }}>
        <ScriptStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} setError={setError} s={sty} live={liveLines}
          editing={final && !wLocked} onEdit={final && !wBuilt && supabase ? setEditAgain : null} />
      </div>
    );
    const refsAndRules = (
      <>
        <div id="cc-refs"><h3 style={h3}>References</h3><RefsStep C={C} card={card} phone={phone} s={sty} supabase={supabase} decide={decide} busy={busy} lesson={false} narrow foldOthers /></div>
        {helpers && <BeatHelpers C={C} card={card} phone={phone} s={sty} stacked marks={marks} />}
        <details id="cc-lesson" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 16px" }}>
          <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", cursor: "pointer" }}>What worked before</summary>
          <div style={{ paddingBottom: 14 }}><LessonBox C={C} card={card} phone={phone} s={sty} supabase={supabase} decide={decide} /></div>
        </details>
      </>
    );
    const proposed = !final && sPlanDraft && (
      <details id="cc-proposed" open={!anyLine || undefined} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? "0 12px" : "0 14px" }}>
        <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}>Claude's proposed script <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>Your starting point · read only</span></summary>
        <div style={{ paddingBottom: 12 }}>
          <p style={{ ...body, color: C.text2, margin: "0 0 10px" }}>Write your own lines in the beats below. When you approve your script, Claude builds the shot plan from your lines.</p>
          {sPlanDraft}
        </div>
      </details>
    );
    const fromCar = textPost ? fromCarousel(card) : null;
    const carBox = fromCar ? <CarouselSource C={C} phone={phone} supabase={supabase} src={fromCar} setError={setError} /> : null;
    const mainCol = (
      <>
        {carBox}
        {proposed}
        {(hasReview || sent) && <div id="cc-review2"><ReviewStep C={C} card={card} phone={phone} s={sty} onShow={showBeat} /></div>}
        <div id="cc-beats">
          <h3 style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: FS.card, color: C.text, margin: "6px 0 12px" }}>{textPost ? "Your post" : carousel ? "Your slides" : "Your script"}</h3>
          {beatsBlock}
        </div>
        {footer}
      </>
    );
    const write = phone ? (
      <div style={{ display: "grid", gap: 16 }}>
        <button type="button" aria-haspopup="dialog" aria-expanded={refsSheet} onClick={() => setRefsSheet(true)}
          style={{ font: "inherit", fontSize: FS.body, fontWeight: 700, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, minHeight: 44, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
          <span>References and rules</span><span aria-hidden="true">›</span>
        </button>
        <div data-refs-sheet hidden={!refsSheet} role="dialog" aria-modal="true" aria-label="References and rules"
          onKeyDown={(e) => { if (e.key === "Escape") setRefsSheet(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(11,31,48,0.45)", display: refsSheet ? "flex" : "none", alignItems: "flex-end" }}
          onClick={(e) => { if (e.target === e.currentTarget) setRefsSheet(false); }}>
          <div style={{ width: "100%", maxHeight: "92vh", overflowY: "auto", background: C.bg, borderRadius: "16px 16px 0 0", boxShadow: C.shadow, paddingBottom: "env(safe-area-inset-bottom)" }}>
            <div style={{ position: "sticky", top: 0, zIndex: 2, background: C.card, borderBottom: "1px solid " + C.border, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px 4px 16px" }}>
              <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>References and rules</h2>
              <button type="button" onClick={() => setRefsSheet(false)} style={{ font: "inherit", fontSize: FS.body, fontWeight: 800, color: C.text, background: "none", border: "none", minHeight: 44, minWidth: 44, padding: "0 10px", cursor: "pointer" }}>Done</button>
            </div>
            <div style={{ padding: 12, display: "grid", gap: 16 }}>{refsAndRules}</div>
          </div>
        </div>
        {mainCol}
      </div>
    ) : (
      <div className="cc-write" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{mainCol}</div>
        <aside aria-label="Rules and references" className="cc-side" style={{ flex: "1 1 340px", maxWidth: 420, minWidth: 0, display: "grid", gap: 16, position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflowY: "auto" }}>
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>References and rules</h2>
          {refsAndRules}
        </aside>
      </div>
    );
    const sec = (title, node, extra) => <section style={{ display: "grid", gap: 10, ...extra }}>{title && <h3 style={{ ...h3, margin: 0 }}>{title}</h3>}{node}</section>;
    const sideBox = { background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? 12 : 16 };
    const planShots = Array.isArray(card.plan?.shots) && card.plan.shots.length > 0;
    const filmBuilt = !!card.plan?.build?.at;
    const shotEditor = final
      ? <ShotPlanStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} jobs={jobs} setJobs={setJobs} part="shots" />
      : <p style={{ ...body, color: C.text2, margin: 0 }}>{hasPlan ? "Claude's proposed script is on the Write tab, above your lines. " : ""}{filmWaitText(card)}</p>;
    const stepHead = (n, title, sub) => (
      <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
        <span aria-hidden="true" style={{ flex: "none", fontSize: FS.row, fontWeight: 800, color: C.text2 }}>{n}</span>
        <div><div style={{ fontSize: FS.row, fontWeight: 800, color: C.text }}>{title}</div>{sub && <div style={{ fontSize: FS.meta, color: C.text2 }}>{sub}</div>}</div>
      </div>
    );
    const filmMain = (
      <>
        {}
        <BeforeYouFilm C={C} card={card} s={sty} phone={phone} />
        <FilmLines C={C} card={card} phone={phone} s={sty} onStart={() => setFilming(true)} />
        <section id="cc-done-filming" data-testid="after-filming" style={{ ...sideBox, display: "grid", gap: 16 }}>
          <h3 style={{ ...h3, margin: 0 }}>After filming</h3>
          {filmBuilt ? (
            <ShotPlanStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} jobs={jobs} setJobs={setJobs} part="done" />
          ) : (
            <>
              {}
              <div style={{ display: "grid", gap: 10 }}>
                {stepHead("1", "BTS photos for Saturday", "Did you snap the setup, the can and the lights? Put them in with Upload below so they're in the Library.")}
                <BtsTick C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} me={me} />
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                {stepHead("2", "Upload your clips", "Every take, plus any B-roll and BTS photos you shot")}
                <UploadTakes C={C} supabase={supabase} phone={phone} cardId={card.id} />
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                {stepHead("3", "Pick your takes", "Press Approve & build and tick this video's clips (the ones you uploaded here are already picked: you just check them). Claude and Gemini start the edit.")}
                {final ? <ShotPlanStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} jobs={jobs} setJobs={setJobs} part="done" btsNeeded={!btsAnswered(card)} />
                  : <p style={{ ...body, color: C.text2, margin: 0 }}>Approve your script on Write first.</p>}
              </div>
            </>
          )}
          {hasTakes && <TakeCheck C={C} card={card} s={sty} />}
        </section>
      </>
    );
    const filmSide = (
      <>
        <ForTheEdit C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} s={sty} />
      </>
    );
    const planMain = (
      <>
        <div id="cc-shoot" style={{ display: "grid", gap: 6 }}>
          <h3 style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: FS.card, color: C.text, margin: 0 }}>Shot by shot</h3>
          <p style={{ ...body, color: C.text2, margin: 0 }}>{final ? "For each line: what the camera does while you say it, and any extra B-roll to capture. Click a box to change it." : "Approve your script on Write first. Each line then gets its camera and B-roll here."}</p>
        </div>
        {final && <ScriptFields key={card.id + ":shoot:" + scriptBeats(card).map((b) => b.beat).join("|")} C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} gap={gap} locked refs={liveRefs(card)} mode="shoot" viewer={me} />}
        <div id="cc-plan" style={{ display: "grid", gap: 14 }}>
          {planShots ? (
            <details data-testid="shot-plan-fold" key={card.plan?.shot_proposal?.at || "plan"} open={!!card.plan?.shot_proposal && !filmBuilt} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 16px" }}>
              <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", gap: 8, cursor: "pointer", flexWrap: "wrap" }}>
                {filmBuilt ? "Claude's shot list" : "Claude's shot list"}
                <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>{filmBuilt ? "what the edit was built from" : "ask Claude to change it here"}</span>
              </summary>
              <div style={{ display: "grid", gap: 14, paddingBottom: 16 }}>
                {shotEditor}
                <HaveNeed C={C} card={card} phone={phone} s={sty} />
              </div>
            </details>
          ) : sec("Shot plan", shotEditor)}
        </div>
        {final && (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button C={C} kind="primary" onClick={() => setTab("film")} style={{ minHeight: btnH(phone), padding: "4px 16px" }}>Ready to film → Film</Button>
          </div>
        )}
      </>
    );
    const planSide = (
      <>
        {sec("Cover photo", sCoverShotFolded, sideBox)}
        {mainRef(card) && <div style={sideBox}><FilmExample C={C} card={card} phone={phone} s={sty} /></div>}
      </>
    );
    const planTab = phone ? (
      <div style={{ display: "grid", gap: 18 }}>{planMain}{planSide}</div>
    ) : (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <div style={{ flex: "999 1 640px", minWidth: 0, display: "grid", gap: 16 }}>{planMain}</div>
        <aside aria-label="Cover and look" style={{ flex: "1 1 300px", maxWidth: 380, minWidth: 0, display: "grid", gap: 16 }}>{planSide}</aside>
      </div>
    );
    const film = phone ? (
      <div style={{ display: "grid", gap: 18 }}>{filmMain}{filmSide}</div>
    ) : (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{filmMain}</div>
        <aside aria-label="Cover and reference" style={{ flex: "1 1 320px", maxWidth: 400, minWidth: 0, display: "grid", gap: 16 }}>{filmSide}</aside>
      </div>
    );
    const box = { background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? 12 : 16 };
    const top = (fileNote || backBox || reupNote) ? <div>{fileNote}{backBox}{reupNote}</div> : null;
    const qaBlock = v && sQa ? <div id="cc-qa">{sec("Before it posts", sQa)}</div> : null;
    const phoneCheck = deciding ? <PhoneCheck C={C} s={sty} /> : null;
    const yourCall = !deciding ? null : phone ? (
      <>
        {callBox && <div><p style={{ ...lbl, marginBottom: 0 }}>Your call</p>{callBox}</div>}
        <div aria-hidden="true" style={{ height: "calc(64px + env(safe-area-inset-bottom))" }} />
        <div data-testid="your-call" role="group" aria-label="Your call" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, background: C.card, borderTop: "1px solid " + C.border, boxShadow: "0 -2px 8px rgba(11,31,48,0.08)", padding: "8px 12px calc(10px + env(safe-area-inset-bottom))" }}>{callButtons}</div>
      </>
    ) : <div data-testid="your-call" style={box}>{callBlock}</div>;
    const rounds = <RoundsFold C={C} card={card} lbl={lbl} body={body} phone={phone} />;
    const cutCheck = v ? <CutCheck C={C} v={v} card={card} lbl={lbl} body={body} note={note} ask={geminiAsk} fold={phone} /> : null;
    const brollGaps = v && !carousel ? <BrollGaps C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} /> : null;
    const cutFig = v ? (
      <figure id="cc-review" style={{ margin: 0, ...(phone ? { display: "grid", justifyItems: "center" } : { flex: "0 1 360px", minWidth: 0 }) }}>
        {cutLabel}
        {phone ? <div style={{ width: 236, maxWidth: "100%" }}>{player(v, "metadata", false)}</div> : player(v, "metadata", true)}
        {downloadLink(v)}
      </figure>
    ) : <div id="cc-review" style={gap}>Nothing built yet.</div>;
    const approve = (v || reup.length > 0 || back) ? (phone ? (
      <div style={{ display: "grid", gap: 14 }}>
        {top}
        {cutFig}
        {brollGaps}
        {v && <div><p style={lbl}>Cover</p>{coverBlock(true)}</div>}
        {cutCheck}
        {nextEdit}
        {rounds}
        {olderFold}
        {approvedNote}
        {qaBlock}
        {phoneCheck}
        {yourCall}
      </div>
    ) : (
      <div style={{ display: "grid", gap: 14 }}>
        {top}
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
          {cutFig}
          <div style={{ flex: "999 1 420px", minWidth: 0, display: "grid", gap: 14 }}>
            {brollGaps}
            {cutCheck}
            {nextEdit}
            {approvedNote}
            {phoneCheck}
            {yourCall}
            {qaBlock}
          </div>
          {v && (
            <aside aria-label="Cover and earlier cuts" style={{ flex: "0 1 220px", minWidth: 0, display: "grid", gap: 12, alignContent: "start" }}>
              <div><p style={lbl}>Cover</p>{coverBlock(false)}</div>
              {rounds}
              {olderFold}
            </aside>
          )}
        </div>
      </div>
    )) : <p style={{ fontSize: FS.body, color: C.text2, margin: 0, lineHeight: 1.5 }}>Opens when the cut is ready to watch.</p>;
    const built = !!(plan.build && plan.build.at);
    const done = {
      write: final,
      plan: built || versions.length > 0,
      film: built || versions.length > 0,
      approve: rev.status === "approved",
      post: rows.some((r) => r.state === "posted"),
    };
    const pane = (key, node) => <div key={key} data-tab-pane={key} id={"cc-tab-" + key} role="tabpanel" aria-labelledby={"cc-tabbtn-" + key} hidden={tab !== key} style={{ display: tab === key ? "grid" : undefined, gap: 14 }}>{node}</div>;
    const reelPostTab = (
      <div id="cc-post" style={phone ? { display: "grid", gap: 14 } : { display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <div style={{ flex: "999 1 560px", minWidth: 0, display: "grid", gap: 14 }}>
          <Card C={C} id="cc-caption" title={cardTitle(C, "Caption")}>{sCaptionPost}</Card>
          <Card C={C} id="cc-schedule" title={cardTitle(C, "Schedule")}>{sSchedule}</Card>
        </div>
        <div style={{ flex: "1 1 340px", maxWidth: phone ? undefined : 420, minWidth: 0, display: "grid", gap: 14 }}>
          <Card C={C} id="cc-result" title={cardTitle(C, "Result")}>{sResult}</Card>
          <Card C={C} bodyStyle={phone ? { padding: "0 14px" } : { padding: "0 20px" }}>
            <details id="cc-hypothesis" data-testid="the-bet">
              <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>The bet</summary>
              <div style={{ paddingBottom: 16 }}>{sHyp}</div>
            </details>
          </Card>
        </div>
      </div>
    );
    if (textPost) {
      const fmt = formatOf(card);
      const fInfo = formatInfo(fmt.pick);
      const appr = approvalOf(card);
      const liLines = scriptBeats(card).map((b) => (liveLines && liveLines[String(b.index)] != null ? liveLines[String(b.index)] : b.mine));
      const postTxt = postText(liLines);
      const anyPart = liLines.some((t) => String(t || "").trim());
      const posted = rows.some((r) => r.state === "posted");
      const refList = liveRefs(card);
      const lead = refList.find((r) => r.main) || refList[0] || null;
      const briefMore = !!ws && ["how", "why", "focus", "beats", "shots", "examples"].some((k) => (Array.isArray(ws[k]) ? ws[k].length : !!ws[k]));
      const prev = card.reference && typeof card.reference.prev === "object" && card.reference.prev ? card.reference.prev : null;
      const barCard = (
        <section data-testid="li-bar" style={sideBox}>
          <h3 style={{ ...h3, margin: "0 0 8px" }}>The bar for a proven post</h3>
          <ul style={{ ...body, margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>{barLines(bar).map((l) => <li key={l}>{l}</li>)}</ul>
          <MoreInfo style={{ fontSize: FS.meta, color: C.text2, marginTop: 6 }}>From the reference audit (Nov 21). The numbers are a setting in the OS, not fixed in the page; two references that pass, for each post.</MoreInfo>
        </section>
      );
      const ideaMain = (
        <>
          <section id="cc-answer" style={{ display: "grid", gap: 10 }}>
            <h3 style={{ ...h3, margin: 0 }}>Your answer</h3>
            <IdeaAnswer C={C} appr={appr} phone={phone} busy={busy} body={body} onAnswer={answerIdea} yesAbove={now?.action?.do === "idea_yes"} />
          </section>
          <section id="cc-refs" style={{ display: "grid", gap: 10 }}>
            <h3 style={{ ...h3, margin: 0 }}>References · LinkedIn posts that worked</h3>
            <RefsStep C={C} card={card} phone={phone} s={sty} supabase={supabase} decide={decide} busy={busy} lesson={false} bar={bar} />
          </section>
          <section id="cc-reference" style={{ display: "grid", gap: 8 }}>{refEdit}</section>
          {prev && (prev.creator || prev.url) && (
            <details data-testid="li-prev" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "0 14px" }}>
              <summary style={{ ...lbl, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", cursor: "pointer" }}>The reference it replaced</summary>
              <div style={{ ...body, paddingBottom: 12, display: "grid", gap: 4 }}>
                <span><b>{prev.creator || "A reference"}</b>{prev.metrics_text || prev.metrics ? " · " + (prev.metrics_text || prev.metrics) : ""}</span>
                {prev.hook && <span style={{ color: C.text2 }}>“{prev.hook}”</span>}
                {isHttp(prev.url) && <a href={prev.url} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone) }}>Read ↗</a>}
              </div>
            </details>
          )}
          {sBrief && briefMore && <section id="cc-brief" style={{ display: "grid", gap: 8 }}><h3 style={{ ...h3, margin: 0 }}>The brief</h3>{sBrief}</section>}
        </>
      );
      const ideaTab = phone ? <div style={{ display: "grid", gap: 18 }}>{ideaMain}{barCard}</div> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{ideaMain}</div>
          <aside aria-label="The bar" style={{ flex: "1 1 320px", maxWidth: 400, minWidth: 0, display: "grid", gap: 16 }}>{barCard}</aside>
        </div>
      );
      const refSummary = (
        <section style={sideBox}>
          <h3 style={{ ...h3, margin: "0 0 8px" }}>The references</h3>
          {refList.length ? <div style={{ display: "grid", gap: 6 }}>{refList.map((r, i) => {
            const chk = barCheck(r, bar), n = chk.numbers;
            return <div key={i} style={body}><b>{r.creator || "A reference"}</b>{n.reactions != null ? ` · ${n.reactions.toLocaleString("en-US")} reactions` : ""}{n.comments != null ? ` · ${n.comments.toLocaleString("en-US")} comments` : ""} <span style={{ fontSize: FS.meta, fontWeight: 700, color: chk.passes ? C.tealText : C.amber }}>{chk.passes ? "· passes" : chk.below ? "· below the bar" : "· not checked"}</span></div>;
          })}</div> : <p style={{ ...body, color: C.text2, margin: 0 }}>No references yet.</p>}
          <Button C={C} style={{ marginTop: 10, minHeight: btnH(phone), padding: "0 14px" }} onClick={() => setTab("idea")}>Open them on Idea ›</Button>
        </section>
      );
      const formatMain = <div id="cc-format"><FormatStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} me={me} s={sty} /></div>;
      const formatTab = phone ? <div style={{ display: "grid", gap: 18 }}>{formatMain}{refSummary}</div> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{formatMain}</div>
          <aside aria-label="The references" style={{ flex: "1 1 320px", maxWidth: 400, minWidth: 0, display: "grid", gap: 16 }}>{refSummary}</aside>
        </div>
      );
      const preview = <div id="cc-preview"><PostPreview C={C} phone={phone} text={postTxt} setError={setError} cut /></div>;
      const orig = lead && isHttp(lead.url) ? lead.url : null;
      const fmtBox = (
        <section style={sideBox}>
          <h3 style={{ ...h3, margin: "0 0 6px" }}>Format</h3>
          <p style={{ ...body, margin: 0 }}>{fInfo ? <b>{fInfo.label}</b> : <span style={{ color: C.text2 }}>Not picked yet.</span>}{fInfo && fmt.pick === "other" && fmt.note ? ` · ${fmt.note}` : ""}</p>
          <Button C={C} style={{ marginTop: 8, minHeight: btnH(phone), padding: "0 14px" }} onClick={() => setTab("format")}>{fInfo ? "Change the format ›" : "Pick the format ›"}</Button>
        </section>
      );
      const leadBox = lead ? (
        <section style={sideBox}>
          <h3 style={{ ...h3, margin: "0 0 6px" }}>{lead.main ? "Main reference" : "Reference"}</h3>
          <p style={{ ...body, margin: 0 }}><b>{lead.creator || "A reference"}</b>{lead.hook ? <> · “{lead.hook}”</> : null}</p>
          {(() => { const n = barCheck(lead, bar).numbers; return n.reactions != null || n.comments != null ? <p style={{ fontSize: FS.meta, color: C.text2, margin: "4px 0 0" }}>{[n.reactions != null && n.reactions.toLocaleString("en-US") + " reactions", n.comments != null && n.comments.toLocaleString("en-US") + " comments"].filter(Boolean).join(" · ")}</p> : null; })()}
          {orig && <a href={orig} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone), display: "inline-flex", marginTop: 6 }}>Read the original ↗</a>}
        </section>
      ) : null;
      const liWrite = phone ? (
        <div style={{ display: "grid", gap: 16 }}>
          <details data-testid="li-side-fold" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: "0 14px" }}>
            <summary style={{ fontSize: FS.body, fontWeight: 700, color: C.text, minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer" }}>Format and reference</summary>
            <div style={{ display: "grid", gap: 12, paddingBottom: 12 }}>{fmtBox}{leadBox}</div>
          </details>
          {carBox}
          {(hasReview || sent) && <div id="cc-review2"><ReviewStep C={C} card={card} phone={phone} s={sty} onShow={showBeat} /></div>}
          <div id="cc-beats">
            <h3 style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: FS.card, color: C.text, margin: "6px 0 12px" }}>Your post</h3>
            {beatsBlock}
          </div>
          {preview}
          {footer}
        </div>
      ) : (
        <div className="cc-write" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{mainCol}</div>
          <aside aria-label="Preview, format and reference" className="cc-side" style={{ flex: "1 1 340px", maxWidth: 420, minWidth: 0, display: "grid", gap: 16, position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflowY: "auto" }}>
            {preview}{fmtBox}{leadBox}
          </aside>
        </div>
      );
      const anySched = rows.some((r) => r.state !== "none");
      const day0 = shownDateInfo(card);
      const postIt = (
        <div id="cc-schedule"><Card C={C} id="cc-posted" title={cardTitle(C, "Post it")}>
          <div style={{ display: "grid", gap: 12 }}>
            <p style={{ ...body, margin: 0 }}>{day0.day ? <>{day0.kind === "posted" ? "Posted" : day0.kind === "scheduled" ? "Going out" : "Target"} <b>{dayLabel(day0.day)}</b></> : <span style={{ color: C.text2 }}>No day set yet. Set it under Details.</span>}</p>
            {fInfo?.attach && !posted && <p style={{ ...body, margin: 0 }}>{fInfo.attach}</p>}
            {postFiles(card).length > 0 && (
              <div data-testid="li-files" style={{ display: "grid", gap: 8 }}>
                <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>Attach to the post</span>
                {postFiles(card).map((f) => (
                  <div key={f.url} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ ...body, flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}>{f.name}</span>
                    <a href={downloadUrl(f)} download={f.name} target="_blank" rel="noreferrer" style={{ ...link, ...tapLink(phone), display: "inline-flex", alignItems: "center", minHeight: btnH(phone) }}>Download ↓</a>
                  </div>
                ))}
              </div>
            )}
            {!final && !posted && <p style={{ ...body, color: C.text2, margin: 0 }}>Approve your post on Write first. You can still post it from here.</p>}
            {anySched && sSchedule}
            {!posted && <PostedBox C={C} phone={phone} busy={busy} onPosted={(url) => decide("Marked posted", () => markTextPosted(supabase, card.id, url, card))} />}
          </div>
        </Card></div>
      );
      const resultCard = (
        <Card C={C} id="cc-result" title={cardTitle(C, "Result")}>
          {results.length ? sResult : <div style={gap}>LinkedIn's numbers aren't pulled into the OS yet. Read them on the post itself.</div>}
        </Card>
      );
      const postTab = (
        <div id="cc-post" style={phone ? { display: "grid", gap: 14 } : { display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 560px", minWidth: 0, display: "grid", gap: 14 }}>
            <Card C={C} title={cardTitle(C, "Your post")}><PostPreview C={C} phone={phone} text={postTxt} setError={setError} cut /></Card>
            {postIt}
          </div>
          <div style={{ flex: "1 1 340px", maxWidth: phone ? undefined : 420, minWidth: 0, display: "grid", gap: 14 }}>{resultCard}</div>
        </div>
      );
      v2Body = <>
        {pane("idea", <Card C={C} id="cc-idea">{ideaTab}</Card>)}
        {pane("format", <Card C={C} id="cc-format-tab">{formatTab}</Card>)}
        {}
        {pane("write", <Card C={C} id="cc-write" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{liWrite}</Card>)}
        {pane("post", postTab)}
      </>;
      tabDone = { idea: appr?.state === "yes" || anyPart || !!final, format: !!fmt.pick, write: final, post: posted };
    } else if (oneLiner) {
      const ol = plan.one_liner && typeof plan.one_liner === "object" ? plan.one_liner : {};
      const nEarlier = earlierLines(card).length;
      const draftFold = sPlanDraft ? (
        <details data-testid="ol-draft" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? "0 12px" : "0 14px" }}>
          <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}>Claude's draft <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>read only</span></summary>
          <div style={{ paddingBottom: 12 }}>{sPlanDraft}</div>
        </details>
      ) : null;
      const earlierFold = nEarlier > 0 ? (
        <details id="cc-earlier" data-testid="ol-earlier" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? "0 10px" : "0 14px" }}>
          <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}>From an earlier idea ({nEarlier} {nEarlier === 1 ? "line" : "lines"}) <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>kept, not on screen</span></summary>
          <div id="cc-beats" style={{ display: "grid", gap: 12, paddingBottom: 14 }}>
            <ScriptFields key={card.id + ":earlier:" + scriptBeats(card).map((b) => b.beat).join("|")} C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} lbl={lbl} gap={gap} locked={final} refs={liveRefs(card)} viewer={me} skipFirst
              beatOps={!final && supabase ? { busy, run: (index, patch) => decide(patch === null ? "Beat removed" : "Beat changed", () => changeBeat(supabase, card.id, index, patch, card)),
                move: (from, to) => decide("Beat moved", () => shiftBeat(supabase, card.id, from, to, card)) } : null} />
            {!final && supabase && <AddBeat C={C} card={card} phone={phone} lbl={lbl} busy={busy} noun="beat"
              run={(after, beat) => decide("Beat added", () => addBeat(supabase, card.id, after, beat, card))} />}
          </div>
        </details>
      ) : null;
      const lineOnly = <OneLinerLine C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} decide={decide} busy={busy} s={sty} draft={draftFold} earlier={earlierFold} viewer={me} />;
      const soundBox = <OneLinerSound C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} decide={decide} busy={busy} s={sty} me={me} />;
      const lineMain = phone ? <div style={{ display: "grid", gap: 18 }}>{lineOnly}{soundBox}</div> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
          <div style={{ flex: "3 1 420px", minWidth: 0 }}>{lineOnly}</div>
          <div style={{ flex: "2 1 320px", minWidth: 0 }}>{soundBox}</div>
        </div>
      );
      const lineTab = phone ? (
        <div style={{ display: "grid", gap: 16 }}>
          <button type="button" aria-haspopup="dialog" aria-expanded={refsSheet} onClick={() => setRefsSheet(true)}
            style={{ font: "inherit", fontSize: FS.body, fontWeight: 700, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, minHeight: 44, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
            <span>Reference and rules</span><span aria-hidden="true">›</span>
          </button>
          <div data-refs-sheet hidden={!refsSheet} role="dialog" aria-modal="true" aria-label="Reference and rules"
            onKeyDown={(e) => { if (e.key === "Escape") setRefsSheet(false); }}
            style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(11, 31, 48,0.45)", display: refsSheet ? "flex" : "none", alignItems: "flex-end" }}
            onClick={(e) => { if (e.target === e.currentTarget) setRefsSheet(false); }}>
            <div style={{ width: "100%", maxHeight: "92vh", overflowY: "auto", background: C.bg, borderRadius: "16px 16px 0 0", boxShadow: C.shadow, paddingBottom: "env(safe-area-inset-bottom)" }}>
              <div style={{ position: "sticky", top: 0, zIndex: 2, background: C.card, borderBottom: "1px solid " + C.border, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px 4px 16px" }}>
                <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Reference and rules</h2>
                <button type="button" onClick={() => setRefsSheet(false)} style={{ font: "inherit", fontSize: FS.body, fontWeight: 800, color: C.text, background: "none", border: "none", minHeight: 44, minWidth: 44, padding: "0 10px", cursor: "pointer" }}>Done</button>
              </div>
              <div style={{ padding: 12, display: "grid", gap: 16 }}>{refsAndRules}</div>
            </div>
          </div>
          {lineMain}
        </div>
      ) : (
        <div className="cc-write" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{lineMain}</div>
          <aside aria-label="Reference and rules" className="cc-side" style={{ flex: "1 1 340px", maxWidth: 420, minWidth: 0, display: "grid", gap: 16, position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflowY: "auto" }}>
            <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Reference and rules</h2>
            {refsAndRules}
          </aside>
        </div>
      );
      const olBuilt = !!plan.build?.at;
      const songs = songRows(card);
      const songTable = songs ? (
        <div data-testid="songs" style={{ display: "grid", gap: 10 }}>
          {songs.map((r) => (
            <div key={r.where} style={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "150px 1fr", gap: phone ? 2 : 12, borderTop: "1px solid " + C.border, paddingTop: 10 }}>
              <span style={{ ...lbl, margin: 0, color: C.text }}>{r.where}</span>
              <span style={{ ...body }}><b>{r.song}</b><br /><span style={{ color: C.text2 }}>{r.how}</span></span>
            </div>
          ))}
        </div>
      ) : <p style={{ ...body, color: C.text2, margin: 0 }}>No sound picked yet. Pick it on Line.</p>;
      const olPostTab = (
        <div id="cc-post" style={phone ? { display: "grid", gap: 14 } : { display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 560px", minWidth: 0, display: "grid", gap: 14 }}>
            {ol.filmed_at && !rows.some((r) => r.state === "posted") && (
              <Card C={C} id="cc-posted" title={cardTitle(C, "Post it from the app")}>
                <PostedBox C={C} phone={phone} busy={busy} label="Link to your Instagram reel (optional)" placeholder="https://www.instagram.com/reel/…"
                  help="You filmed it in the app: add the song, paste your line, post it there. Press this once it's out and the card moves to Posted. Claude then sends it to YouTube and Facebook."
                  onPosted={(url) => decide("Marked posted", () => markAppPosted(supabase, card.id, url, card))} />
              </Card>
            )}
            <Card C={C} id="cc-songs" title={cardTitle(C, "Which song goes where")}>{songTable}</Card>
            {!tabs.includes("approve") && sQa && <Card C={C} id="cc-qa" title={cardTitle(C, "Before it posts")}>{sQa}</Card>}
            <Card C={C} id="cc-caption" title={cardTitle(C, "Caption")}>{sCaptionPost}</Card>
            <Card C={C} id="cc-schedule" title={cardTitle(C, "Schedule")}>{sSchedule}</Card>
          </div>
          <div style={{ flex: "1 1 340px", maxWidth: phone ? undefined : 420, minWidth: 0, display: "grid", gap: 14 }}>
            <Card C={C} id="cc-result" title={cardTitle(C, "Result")}>{sResult}</Card>
            <Card C={C} bodyStyle={phone ? { padding: "0 14px" } : { padding: "0 20px" }}>
              <details id="cc-hypothesis" data-testid="the-bet">
                <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>The bet</summary>
                <div style={{ paddingBottom: 16 }}>{sHyp}</div>
              </details>
            </Card>
          </div>
        </div>
      );
      const olFilm = <OneLinerFilm C={C} card={card} phone={phone} supabase={supabase} onPatched={onPatched} setError={setError} decide={decide} busy={busy} s={sty} me={me} jobs={jobs} setJobs={setJobs}
        cover={sCoverShotFolded} example={mainRef(card) ? <FilmExample C={C} card={card} phone={phone} s={sty} /> : null}
        before={<BeforeYouFilm C={C} card={card} s={sty} phone={phone} />} forEdit={ol.make === "app" ? null : <ForTheEdit C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} s={sty} />}
        takeCheck={hasTakes ? <TakeCheck C={C} card={card} s={sty} /> : null} onAsk={() => setChatOpen(true)} />;
      v2Body = <>
        {}
        {pane("line", <Card C={C} id="cc-write" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{lineTab}</Card>)}
        {pane("film", <Card C={C} id="cc-film">{olFilm}</Card>)}
        {tabs.includes("approve") && pane("approve", <Card C={C} id="cc-approve" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{approve}</Card>)}
        {pane("post", olPostTab)}
      </>;
      tabDone = { line: final || ol.no_line === true, film: olBuilt || versions.length > 0 || !!ol.filmed_at, approve: rev.status === "approved", post: rows.some((r) => r.state === "posted") };
    } else if (carousel) {
      const sets = slideSets(card);
      const latest = sets[0] || null;
      const main = mainRef(card);
      const lessonFold = (
        <details id="cc-lesson" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 16px" }}>
          <summary style={{ ...h3, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", cursor: "pointer" }}>What worked before</summary>
          <div style={{ paddingBottom: 14 }}><LessonBox C={C} card={card} phone={phone} s={sty} supabase={supabase} decide={decide} /></div>
        </details>
      );
      const referenceTab = (
        <div style={{ display: "grid", gap: 16 }}>
          <div id="cc-refs" style={{ display: "grid", gap: 10 }}>
            <h3 style={{ ...h3, margin: 0 }}>References · carousels</h3>
            <p style={{ ...body, color: C.text2, margin: 0 }}>Copy a carousel that already worked. Make one the main one: Claude maps your slides from it.</p>
            <RefsStep C={C} card={card} phone={phone} s={sty} supabase={supabase} decide={decide} busy={busy} lesson={false} />
          </div>
          {lessonFold}
        </div>
      );
      const peek = main ? <MainRefPeek C={C} card={card} phone={phone} s={sty} /> : null;
      const slideSide = (peek || helpers) ? <>{peek}{helpers && <BeatHelpers C={C} card={card} phone={phone} s={sty} stacked marks={marks} />}</> : null;
      const slidesTab = phone ? (
        <div style={{ display: "grid", gap: 16 }}>
          {slideSide && <button type="button" aria-haspopup="dialog" aria-expanded={refsSheet} onClick={() => setRefsSheet(true)}
            style={{ font: "inherit", fontSize: FS.body, fontWeight: 700, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, minHeight: 44, padding: "0 14px", display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}>
            <span>Main reference and rules</span><span aria-hidden="true">›</span>
          </button>}
          {slideSide && <div data-refs-sheet hidden={!refsSheet} role="dialog" aria-modal="true" aria-label="Main reference and rules"
            onKeyDown={(e) => { if (e.key === "Escape") setRefsSheet(false); }}
            style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(11,31,48,0.45)", display: refsSheet ? "flex" : "none", alignItems: "flex-end" }}
            onClick={(e) => { if (e.target === e.currentTarget) setRefsSheet(false); }}>
            <div style={{ width: "100%", maxHeight: "92vh", overflowY: "auto", background: C.bg, borderRadius: "16px 16px 0 0", boxShadow: C.shadow, paddingBottom: "env(safe-area-inset-bottom)" }}>
              <div style={{ position: "sticky", top: 0, zIndex: 2, background: C.card, borderBottom: "1px solid " + C.border, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px 4px 16px" }}>
                <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Main reference and rules</h2>
                <button type="button" onClick={() => setRefsSheet(false)} style={{ font: "inherit", fontSize: FS.body, fontWeight: 800, color: C.text, background: "none", border: "none", minHeight: 44, minWidth: 44, padding: "0 10px", cursor: "pointer" }}>Done</button>
              </div>
              <div style={{ padding: 12, display: "grid", gap: 16 }}>{slideSide}</div>
            </div>
          </div>}
          {mainCol}
        </div>
      ) : (
        <div className="cc-write" style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{mainCol}</div>
          {slideSide && <aside aria-label="Main reference and rules" className="cc-side" style={{ flex: "1 1 340px", maxWidth: 420, minWidth: 0, display: "grid", gap: 16, position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflowY: "auto" }}>{slideSide}</aside>}
        </div>
      );
      const thumbs = (set, size) => (
        <div style={{ display: "flex", gap: 10, overflowX: "auto", scrollSnapType: "x mandatory", paddingBottom: 6, WebkitOverflowScrolling: "touch" }}>
          {set.slides.map((sl, i) => (
            <figure key={sl.id || i} style={{ margin: 0, flex: "0 0 auto", width: size, scrollSnapAlign: "start" }}>
              {sl.src ? <img src={sl.src} alt={"Slide " + (sl.n ?? i + 1)} style={{ width: "100%", aspectRatio: "3 / 4", objectFit: "cover", borderRadius: R.box, background: C.inset, border: "1px solid " + C.border, display: "block" }} />
                : <div role="note" style={{ ...gap, aspectRatio: "3 / 4", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 8 }}>Not stored here</div>}
              <figcaption style={{ ...lbl, marginTop: 4 }}>Slide {sl.n ?? i + 1}</figcaption>
            </figure>
          ))}
        </div>
      );
      const make = <CarouselMakeIt C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} me={me} setError={setError} cover={sec("Cover photo", sCoverShotFolded, sideBox)} />;
      const olderSets = sets.slice(1);
      const olderSlides = olderSets.length > 0 ? (
        <details data-testid="older-versions">
          <summary style={{ ...lbl, cursor: "pointer", margin: 0, minHeight: phone ? 44 : 36, display: "flex", alignItems: "center" }}>Earlier rounds ({olderSets.length})</summary>
          <div style={{ display: "grid", gap: 12, marginTop: 10 }}>{olderSets.map((st) => <div key={st.round}><p style={{ ...lbl, margin: "0 0 4px" }}>{st.round}</p>{thumbs(st, 72)}</div>)}</div>
        </details>
      ) : null;
      const strip = latest ? (
        <figure id="cc-review" style={{ margin: 0, display: "grid", gap: 6, minWidth: 0 }}>
          <figcaption style={{ ...lbl, margin: 0 }}>{latest.round} · {latest.slides.length} slide{latest.slides.length === 1 ? "" : "s"} · swipe through them</figcaption>
          {thumbs(latest, phone ? 260 : 300)}
        </figure>
      ) : null;
      const capproveTop = backBox ? <div>{backBox}</div> : null;
      const capprove = latest || back ? (
        <div style={{ display: "grid", gap: 14 }}>
          {capproveTop}
          {strip}
          {approvedNote}
          {yourCall}
          {qaBlock}
          <RoundsFold C={C} card={card} lbl={lbl} body={body} phone={phone} />
          {olderSlides}
        </div>
      ) : <p style={{ fontSize: FS.body, color: C.text2, margin: 0, lineHeight: 1.5 }}>Opens when the slides are ready to swipe through.</p>;
      const posted = rows.some((r) => r.state === "posted");
      const cdone = { reference: !!main, slides: final, make: sets.length > 0, approve: rev.status === "approved", post: posted };
      v2Body = <>
        {pane("reference", <Card C={C} id="cc-reference">{referenceTab}</Card>)}
        {}
        {pane("slides", <Card C={C} id="cc-write" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{slidesTab}</Card>)}
        {pane("make", <Card C={C} id="cc-make">{make}</Card>)}
        {pane("approve", <Card C={C} id="cc-approve" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{capprove}</Card>)}
        {pane("post", <div id="cc-post" style={phone ? { display: "grid", gap: 14 } : { display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 560px", minWidth: 0, display: "grid", gap: 14 }}>
            <Card C={C} id="cc-caption" title={cardTitle(C, "Caption")}>{sCaptionPost}</Card>
            <Card C={C} id="cc-schedule" title={cardTitle(C, "Schedule")}>{sSchedule}</Card>
          </div>
          <div style={{ flex: "1 1 340px", maxWidth: phone ? undefined : 420, minWidth: 0, display: "grid", gap: 14 }}>
            <Card C={C} id="cc-result" title={cardTitle(C, "Result")}>{sResult}</Card>
            <Card C={C} bodyStyle={phone ? { padding: "0 14px" } : { padding: "0 20px" }}>
              <details id="cc-hypothesis" data-testid="the-bet">
                <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>The bet</summary>
                <div style={{ paddingBottom: 16 }}>{sHyp}</div>
              </details>
            </Card>
          </div>
        </div>)}
      </>;
      tabDone = cdone;
    } else {
    const oldWrite = !v2 && (
      <div style={{ display: "grid", gap: 18 }}>
        <section id="cc-reference" style={{ display: "grid", gap: 10 }}><h3 style={{ ...h3, margin: 0 }}>The reference</h3>{sReference}</section>
        <section id="cc-brief" style={{ display: "grid", gap: 10 }}>
          <h3 style={{ ...h3, margin: 0 }}>The brief</h3>
          {!hasPart("beats") && <p style={{ ...body, color: C.text2, margin: 0 }}>This post was made before scripts were kept on the card.</p>}
          {["focus", "beats", "examples"].some(hasPart) && briefParts(["focus", "beats", "examples"])}
        </section>
      </div>
    );
    const oldFilm = !v2 && (() => {
      const main = (
        <>
          <BeforeYouFilm C={C} card={card} s={sty} phone={phone} />
          <div id="cc-plan" style={{ display: "grid", gap: 14 }}>
            {sec("Shot plan", shots.length
              ? <ShotPlanStep C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} jobs={jobs} setJobs={setJobs} />
              : sPlanDraft || <p style={{ ...body, color: C.text2, margin: 0 }}>This post was filmed before shot plans were kept on the card.</p>)}
            <HaveNeed C={C} card={card} phone={phone} s={sty} />
          </div>
        </>
      );
      const side = (
        <>
          {sec("Cover photo", sCoverShotFolded, sideBox)}
          {mainRef(card) && <div style={sideBox}><FilmExample C={C} card={card} phone={phone} s={sty} /></div>}
          {hasTakes && <div style={sideBox}><TakeCheck C={C} card={card} s={sty} /></div>}
          <ForTheEdit C={C} card={card} phone={phone} supabase={supabase} decide={decide} busy={busy} s={sty} />
        </>
      );
      return phone ? <div style={{ display: "grid", gap: 18 }}>{main}{side}</div> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 600px", minWidth: 0, display: "grid", gap: 18 }}>{main}</div>
          <aside aria-label="Cover and reference" style={{ flex: "1 1 320px", maxWidth: 400, minWidth: 0, display: "grid", gap: 16 }}>{side}</aside>
        </div>
      );
    })();
    v2Body = <>
      {}
      {pane("write", v2 ? <Card C={C} id="cc-write" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{write}</Card> : <Card C={C} id="cc-write">{oldWrite}</Card>)}
      {v2 && pane("plan", <Card C={C} id="cc-plan-tab" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{planTab}</Card>)}
      {pane("film", <Card C={C} id="cc-film">{v2 ? film : oldFilm}</Card>)}
      {}
      {pane("approve", <Card C={C} id="cc-approve" style={{ overflow: "visible" }} bodyStyle={phone ? { padding: "14px 10px" } : undefined}>{approve}</Card>)}
      {pane("post", reelPostTab)}
      {filming && v2 && <FilmingView card={card} supabase={supabase} onPatched={onPatched} setError={setError}
        onClose={() => { setFilming(false); setTab("film"); }} />}
    </>;
    tabDone = v2 ? done : { ...done, write: true };
    }
  }

  const shown = shownDateInfo(card);
  const dests = (card.destinations || []).map((d) => `${PLATFORM_NAME[d.platform] || d.platform}${d.platform === "instagram" && d.collab ? " collab" : ""}`);
  const rename = (title, what) => decide("Card renamed", async () => {
    const a = title !== (card.title || "") ? await saveField(supabase, card.id, "title", title, card) : null;
    if (a?.error) return a;
    const b = what !== (card.workspace?.what || "") ? await saveWhat(supabase, card.id, what, card) : null;
    if (b?.error) return b;
    return { prev: { ...(a?.prev || {}), ...(b?.prev || {}) }, patch: { ...(a?.patch || {}), ...(b?.patch || {}) } };
  });
  const pickDate = (d) => decide(d ? "Date moved to " + dayLabel(d) : "Date cleared", () => saveField(supabase, card.id, "publish_date", d, card));
  const whoseSelect = (style) => (
    <select aria-label="Whose post" value={jays ? "hendra" : "dylan"} onChange={(e) => pickSpace(e.target.value === "hendra")}
      style={{ font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 999, padding: "2px 10px", minHeight: btnH(phone), ...style }}>
      <option value="dylan">For Dylan + TenPlus</option>
      <option value="hendra">For Hendra · @hendra</option>
    </select>
  );

  const pillar = pillarInfo(pillarOf(card));
  const stage = stageOf(card, versions);
  const sameWord = (shown.kind === "posted" && (stage === "Posted" || stage === "Scored")) || (shown.kind === "scheduled" && stage === "Scheduled");
  const dateText = sameWord ? dayLabel(shown.day) : shown.kind === "posted" ? "Posted " + dayLabel(shown.day) : shown.kind === "scheduled" ? "Going out " + dayLabel(shown.day)
    : shown.day ? "Target " + dayLabel(shown.day) : "No date";
  const dayFixed = shown.kind === "posted" || shown.kind === "scheduled";
  const dayVal = card.publish_date ? String(card.publish_date).slice(0, 10) : "";
  const dayChip = dayFixed ? null : (
    <label data-testid="day-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: FS.meta, fontWeight: 700, color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.pill, padding: "0 4px 0 12px", minHeight: btnH(phone), flex: "none", cursor: "pointer" }}>
      <span>{dayVal ? "Post day" : "Pick a day"}</span>
      <input type="date" aria-label="Post day" disabled={busy} value={dayVal} onChange={(e) => { if (e.target.value !== dayVal) pickDate(e.target.value || null); }}
        style={{ font: "inherit", fontSize: fieldFs(phone, FS.meta), fontWeight: 700, color: C.text, background: "transparent", border: "none", minHeight: phone ? 40 : 30, cursor: "pointer", colorScheme: C.mode === "dark" ? "dark" : "light" }} />
    </label>
  );
  const statusLine = [textPost ? linkedinStage(card) : oneLiner ? "One-liner" : carousel && stage === "Shot Plan" ? "Make it" : stage, ...(dayFixed ? [dateText] : []), ...dests, ...(pillar && !jays ? [pillar.label] : [])].join(" · ");
  const pillarGuess = !jays ? <PillarPicker C={C} card={card} phone={phone} onPick={pickPillar} show="guess" /> : null;
  const cardType = cardTypeOf(card);
  const setFormat = (v, ask = true) => {
    if (!cardType || v === cardType) return;
    if (ask && !window.confirm(v === "one_liner"
      ? "Make this a one-liner? The page becomes Line · Film · Post. Nothing you wrote is lost, and you can switch back in Details."
      : "Make this a talking video again? The reel page comes back with everything on it.")) return;
    decide(v === "one_liner" ? "Now a one-liner" : "Now a talking video", () => saveOneLiner(supabase, card.id, (plan) => cardFormatPlan(plan, v), card));
  };
  const [chipOff, setChipOff] = useState(() => { try { return localStorage.getItem(typeChipKey(card.id)) === "1"; } catch { return false; } });
  const typeChip = !chipOff && typeChipFor(card, versions) ? (
    <span data-testid="type-chip" style={{ display: "inline-flex", alignItems: "center", gap: 2, background: C.inset, border: "1px solid " + C.border, borderRadius: R.pill, minHeight: btnH(phone), flex: "none" }}>
      <button type="button" disabled={busy} onClick={() => setFormat("one_liner", false)}
        style={{ font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text, background: "none", border: "none", padding: "0 4px 0 12px", minHeight: btnH(phone), cursor: "pointer" }}>Type? One-liner ›</button>
      <button type="button" aria-label="Hide this suggestion" onClick={() => { setChipOff(true); try { localStorage.setItem(typeChipKey(card.id), "1"); } catch {  } }}
        style={{ font: "inherit", fontSize: FS.meta, color: C.text2, background: "none", border: "none", padding: "0 10px 0 4px", minHeight: btnH(phone), cursor: "pointer" }}>✕</button>
    </span>
  ) : null;
  const guessChip = (pillarGuess || typeChip) ? <>{typeChip}{pillarGuess}</> : null;
  const typeSelect = cardType ? (
    <select aria-label="Card type" data-testid="card-type" disabled={busy} value={cardType} onChange={(e) => setFormat(e.target.value)}
      style={{ font: "inherit", fontSize: fieldFs(phone, FS.body), color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.control, padding: "0 12px", minHeight: phone ? 44 : 36, height: phone ? 44 : 36, boxSizing: "border-box", width: "100%" }}>
      <option value="reel">Talking video</option>
      <option value="one_liner">One-liner</option>
    </select>
  ) : null;
  const detailsBtn = (
    <button type="button" aria-expanded={detailsOpen} aria-controls="cc-details" onClick={() => setDetailsOpen(!detailsOpen)}
      style={{ font: "inherit", fontSize: phone ? FS.body : FS.meta, fontWeight: 700, color: C.text, background: phone ? C.inset : "none", border: phone ? "1px solid " + C.border : "none", borderRadius: R.control, padding: phone ? "0 16px" : "0 4px", minHeight: btnH(phone), cursor: "pointer", textDecoration: phone ? "none" : "underline", flex: "none" }}>
      Details {detailsOpen ? "▴" : "▾"}
    </button>
  );
  const details = (
    <CardDetails C={C} card={card} phone={phone} open={detailsOpen} onClose={() => setDetailsOpen(false)} busy={busy} statusLine={statusLine}
      rename={rename} shown={shown} onPickDate={pickDate} whose={whoseSelect({ borderRadius: R.control, fontSize: fieldFs(phone, FS.body), minHeight: phone ? 44 : 36, width: "100%" })}
      pillar={!jays ? <PillarPicker C={C} card={card} phone={phone} onPick={pickPillar} show="select" /> : null}
      cardType={typeSelect} remove={onDeleted ? remove : null} />
  );
  const tabRow = (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <CardTabs C={C} phone={phone} tab={tab} done={tabDone || {}} onPick={setTab} keys={tabs} />
        {!phone && <span style={{ flex: "1 1 auto" }} />}
        {!phone && <span data-testid="status-line" style={{ fontSize: FS.meta, color: C.text2, fontWeight: 600 }}>{statusLine}</span>}
        {!phone && dayChip}
        {!phone && guessChip}
        {!phone && detailsBtn}
      </div>
      {phone && <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>{dayChip}{guessChip}{detailsBtn}</div>}
    </div>
  );
  const about = ws?.what ? (
    <details id="cc-about" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: R.box, padding: "0 14px", minWidth: 0, overflow: "hidden" }}>
      <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", gap: 8, fontSize: FS.body, color: C.text2, minWidth: 0 }}>
        <b style={{ color: C.text, flex: "none" }}>About this post</b>
        <span data-testid="about-first" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: "1 1 0" }}>{lines(ws.what)[0]}</span>
      </summary>
      <p style={{ ...body, color: C.text2, margin: "0 0 12px", whiteSpace: "pre-wrap" }}>{ws.what}</p>
    </details>
  ) : null;

  const content = (
    <div ref={rootRef} style={{ margin: "0 auto", display: "grid", gap: 14 }}>
      {!phone && <div><button type="button" onClick={onClose} style={{ background: "none", border: 0, padding: 0, font: "inherit", fontSize: FS.body, fontWeight: 700, color: C.text2, cursor: "pointer" }}>← Board</button></div>}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <InlineTitle C={C} card={card} phone={phone} onSave={(t) => rename(t, card.workspace?.what || "")} />
        <Button C={C} onClick={() => setChatOpen(true)} style={{ minHeight: btnH(phone), padding: "4px 14px", marginLeft: "auto" }}>Talk to Claude</Button>
      </div>
      <div><HelpTip C={C} page="content" section="flow" label="How a post goes from idea to posted" /></div>
      <NowBar C={C} card={card} phone={phone} supabase={supabase} me={me} now={now} tab={tab} onAction={runNow} onPatched={onPatched} setError={setError} busy={busy} />
      {error && <Flag C={C} tone="rose" onDismiss={() => setError("")}>{error}</Flag>}
      {info && <Flag C={C} tone="teal" onDismiss={() => setInfo("")}>{info}</Flag>}
      {flags.map((f) => <Flag key={f.src + f.i} C={C} tone="amber" onDismiss={() => removeFlag(f)}>{f.text}</Flag>)}
      {about}
      {tabRow}
      {details}
      {v2Body}
      {chatOpen && <CardChat C={C} card={card} supabase={supabase} phone={phone} decide={decide} onClose={() => setChatOpen(false)} />}
    </div>
  );

  if (phone) return <CardPhone.Provider value={true}><Screen C={C} title={card.title || "Card"} onBack={onClose} label="Card" right={<SaveState C={C} />}>{content}</Screen></CardPhone.Provider>;
  return <CardPhone.Provider value={false}><div role="region" aria-label="Card" className="tv-enter" style={{ padding: "0 4px 80px" }}>{content}</div></CardPhone.Provider>;
}

function CutCheck({ C, v, card, lbl, body, note, ask, fold = false }) {
  const g = geminiOf(v);
  const stats = cutStats(card);
  const head = (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <p style={{ ...lbl, margin: 0, ...(fold ? { fontSize: FS.row, color: C.text } : null) }}>Gemini's check</p>
      {!g.checked ? <Pill C={C} tone="amber">Gemini hasn't checked this cut</Pill>
        : g.ready === true ? <Pill C={C} tone="teal">Ready to post</Pill>
        : g.ready === false ? <Pill C={C} tone="amber">Not ready yet</Pill> : null}
      {g.overall != null && <Pill C={C}>Overall {g.overall}/10</Pill>}
      {stats.cuts > 1 && <span style={{ fontSize: FS.meta, color: C.text2 }}>Cut {stats.cuts}{stats.rounds ? ` · ${stats.rounds} round${stats.rounds === 1 ? "" : "s"} of changes so far` : ""}</span>}
    </div>
  );
  const inner = <>
    {g.text && <div style={{ ...body, fontSize: FS.body, marginTop: 6, whiteSpace: "pre-wrap" }}>{g.text}</div>}
    {!g.checked && (ask ? <div style={{ marginTop: 10 }}>{ask}</div> : <p style={{ ...note, marginBottom: 0 }}>Every cut gets Gemini's check before you see it.</p>)}
  </>;
  const box = { background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px" };
  const gem = fold ? (
    <details data-testid="gemini-check" open={!g.checked || g.ready === false || undefined} style={{ ...box, paddingTop: 0, paddingBottom: 0 }}>
      <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>{head}</summary>
      <div style={{ paddingBottom: 12 }}>{inner}</div>
    </details>
  ) : <div data-testid="gemini-check" style={box}>{head}{inner}</div>;
  return gem;
}
function RoundsFold({ C, card, lbl, body, phone }) {
  const rounds = roundsOf(card);
  if (!rounds.length) return null;
  return (
    <details data-testid="rounds">
      <summary style={{ ...lbl, cursor: "pointer", margin: 0, ...tapLink(phone) }}>Your notes, round by round ({rounds.length})</summary>
      <ol style={{ margin: "8px 0 0", paddingLeft: 20, display: "grid", gap: 8 }}>
        {rounds.map((r) => (
          <li key={r.n} style={{ ...body, fontSize: FS.body }}>
            <b>{r.version || "A cut"}</b> · {r.status === "changes" ? "changes asked" : r.status === "approved" ? "approved" : r.status}{r.at ? " · " + String(r.at).slice(0, 10) : ""}
            {r.asks.length > 0 ? <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{r.asks.map((a, i) => <li key={i}>{a}</li>)}</ul>
              : r.note && r.note !== "Back to Claude." && <div style={{ color: C.text2 }}>{r.note}</div>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function SaveState({ C }) {
  const st = useSaveState();
  const [, tick] = useState(0);
  useEffect(() => { if (!st.savedAt) return undefined; const t = setTimeout(() => tick((n) => n + 1), 4100); return () => clearTimeout(t); }, [st.savedAt]);
  const text = saveLabel(st);
  if (!text) return null;
  const color = text === "Not saved" ? C.rose : text === "Saving…" ? C.text2 : C.tealText;
  return <span role="status" aria-live="polite" style={{ fontSize: FS.meta, fontWeight: 700, color, paddingRight: 8, whiteSpace: "nowrap" }}>{text}</span>;
}

function ReferenceFields({ C, card, phone, supabase, onPatched, setError, lbl }) {
  const FIELDS = [["url", "Link to the reference", "url"]];
  const cardId = card.id;
  const live = useLiveFields({
    id: cardId, keys: FIELDS.map(([k]) => k),
    stored: () => { const r = card.reference && typeof card.reference === "object" ? card.reference : {}; return { url: r.url ?? "" }; },
    save: async (k, v) => {
      const res = await saveReference(supabase, cardId, k, v, card);
      if (res?.error) setError(res.error.message || "Could not save the reference"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const box = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", outline: "none" };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {FIELDS.map(([k, label]) => (
        <div key={k}>
          <label htmlFor={"cc-r-" + k} style={{ ...lbl, display: "flex", gap: 10, alignItems: "center" }}>{label}<SaveMark C={C} status={live.status[k]} onRetry={() => live.retry(k)} /></label>
          <input id={"cc-r-" + k} type="text" value={live.vals[k]} onChange={(e) => live.set(k, e.target.value)} onBlur={() => live.flush(k)}
            inputMode="url" autoCapitalize="none" autoCorrect="off" placeholder="Paste the TikTok / Instagram link"
            style={{ ...box, minHeight: phone ? 44 : undefined }} />
        </div>
      ))}
    </div>
  );
}

function CoverShotFields({ C, card, phone, supabase, onPatched, setError, lbl, fold = false }) {
  const FIELDS = [["title", "Title on the cover", "input"], ["shot", "The shot", "textarea"], ["framing", "Framing", "textarea"], ["light", "Light", "textarea"]];
  const cardId = card.id;
  const stored = coverShotOf(card.plan);
  const [ticks, setTicks] = useState({});
  const write = async (k, v) => {
    const res = await saveCoverShot(supabase, cardId, k, v, card);
    if (res?.error) setError(res.error.message || "Could not save the cover shot"); else onPatched?.(cardId, res.patch);
    return res;
  };
  const live = useLiveFields({
    id: cardId, keys: FIELDS.map(([k]) => k),
    stored: () => { const c = coverShotOf(card.plan); return { title: c.title, shot: c.shot, framing: c.framing, light: c.light }; },
    save: write,
  });
  const pick = async (k, v) => {
    setTicks((t) => ({ ...t, [k]: "saving" }));
    const res = await write(k, v);
    setTicks((t) => ({ ...t, [k]: res?.error ? "error" : "saved" }));
    if (!res?.error) setTimeout(() => setTicks((t) => ({ ...t, [k]: undefined })), 2500);
  };
  const box = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", outline: "none" };
  const vals = live.vals;
  const words = titleWords(vals.title);
  const def = coverDefinition(card);
  const typeDefaults = { title: titleAimed(stored.type) ? coverTitleFor(card) : "", shot: def.shot, framing: def.framing, light: def.light };
  const isDef = (k) => { const v = (vals[k] || "").trim(); return !v || (k !== "title" && v === typeDefaults[k]); };
  return (
    <div data-testid="cover-block" style={{ display: "grid", gap: 12 }}>
      <div style={{ fontSize: FS.body, lineHeight: 1.5, color: C.text }}>{COVER_TAKE_TIP}</div>
      <div>
        <label htmlFor="cc-cs-type" style={{ ...lbl, display: "flex", gap: 10, alignItems: "center" }}>Cover type<SaveMark C={C} status={ticks.type} onRetry={() => pick("type", stored.type)} /></label>
        <select id="cc-cs-type" value={stored.type} onChange={(e) => pick("type", e.target.value)} style={{ ...box, minHeight: phone ? 44 : undefined }}>
          {COVER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {(() => {
        const field = ([k, label, kind]) => (
        <div key={k}>
          <label htmlFor={"cc-cs-" + k} style={{ ...lbl, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {label}<SaveMark C={C} status={live.status[k]} onRetry={() => live.retry(k)} />
            {isDef(k) && <span data-testid={"cover-default-" + k} style={{ fontWeight: 600, fontSize: FS.meta, color: C.text2, border: "1px solid " + C.border, borderRadius: 999, padding: "0 8px" }}>default</span>}
            {k === "title" && words > 0 && titleAimed(stored.type) && !titleLengthOk(vals.title) && <span style={{ color: C.amber }}>{words} words — aim for 4 to 6</span>}
          </label>
          {kind === "textarea"
            ? <GrowArea id={"cc-cs-" + k} placeholder={CANDID_FALLBACK[k] || ""} value={vals[k]} min={64} rows={2} onChange={(e) => live.set(k, e.target.value)} onBlur={() => live.flush(k)} style={{ ...box, lineHeight: 1.5 }} />
            : <input id={"cc-cs-" + k} type="text" value={vals[k]} onChange={(e) => live.set(k, e.target.value)} onBlur={() => live.flush(k)} placeholder={typeDefaults.title || (titleAimed(stored.type) ? "4 to 6 words that sit on the cover" : "No title needed on a candid cover")} style={{ ...box, minHeight: phone ? 44 : undefined }} />}
        </div>
        );
        if (!fold) return FIELDS.map(field);
        return <>
          {field(FIELDS[0])}
          <details data-testid="cover-frame">
            <summary style={{ ...lbl, fontSize: FS.body, color: C.text, cursor: "pointer", margin: 0, minHeight: phone ? 44 : 36, display: "flex", alignItems: "center" }}>How to frame it ›</summary>
            <div style={{ display: "grid", gap: 12, marginTop: 8 }}>{FIELDS.slice(1).map(field)}</div>
          </details>
        </>;
      })()}
      <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: "pointer", minHeight: btnH(phone), fontSize: FS.body, color: C.text }}>
        <input type="checkbox" checked={stored.done} onChange={(e) => pick("done", e.target.checked)} style={{ width: 20, height: 20, accentColor: C.tealDot || C.tealText, flex: "none" }} />
        Cover photo taken <SaveMark C={C} status={ticks.done} onRetry={() => pick("done", !stored.done)} />
      </label>
    </div>
  );
}

function CaptionFields({ C, card, phone, supabase, onPatched, setError, lbl, note }) {
  const FIELDS = [["caption", "Caption", "textarea"], ["hashtags", "Hashtags", "input"], ["pinned", "Pinned comment", "input"]];
  const cardId = card.id;
  const live = useLiveFields({
    id: cardId, keys: FIELDS.map(([k]) => k),
    stored: () => ({ caption: card.caption ?? "", hashtags: card.hashtags ?? "", pinned: card.pinned ?? "" }),
    save: async (k, v) => {
      const res = await saveField(supabase, cardId, k, v, card);
      if (res?.error) setError(res.error.message || "Could not save"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const box = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", outline: "none" };
  const tip = card.workspace && card.workspace.caption_tip;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      {FIELDS.map(([k, label, kind]) => (
        <div key={k}>
          <label htmlFor={"cc-f-" + k} style={{ ...lbl, display: "flex", gap: 10, alignItems: "center" }}>{label}<SaveMark C={C} status={live.status[k]} onRetry={() => live.retry(k)} /></label>
          {kind === "textarea"
            ? <GrowArea id={"cc-f-" + k} value={live.vals[k]} min={120} rows={4} onChange={(e) => live.set(k, e.target.value)} onBlur={() => live.flush(k)} style={{ ...box, lineHeight: 1.5 }} />
            : <input id={"cc-f-" + k} type="text" value={live.vals[k]}
                onChange={(e) => live.set(k, e.target.value)} onBlur={() => live.flush(k)} style={{ ...box, minHeight: phone ? 44 : undefined }} />}
          {k === "caption" && tip && <MoreInfo style={{ ...note, fontSize: FS.body, marginTop: 6 }}>{tip}</MoreInfo>}
        </div>
      ))}
    </div>
  );
}

function CardTabs({ C, phone, tab, done, onPick, keys = ["write", "film", "approve", "post"] }) {
  const LABEL = TAB_LABELS;
  const scroll = phone && keys.length > 4;
  const listRef = useRef(null);
  useEffect(() => {
    if (!scroll) return;
    const el = listRef.current?.querySelector('[aria-selected="true"]');
    if (el && listRef.current) listRef.current.scrollLeft = Math.max(0, el.offsetLeft - 8);
  }, [tab, scroll]);
  const key = (e, i) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = keys[(i + (e.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
    onPick(next);
    setTimeout(() => document.getElementById("cc-tabbtn-" + next)?.focus(), 0);
  };
  return (
    <div ref={listRef} role="tablist" aria-label="Steps" style={{ display: phone && !scroll ? "grid" : scroll ? "flex" : "inline-flex", gridTemplateColumns: phone && !scroll ? "repeat(4, minmax(0, 1fr))" : undefined, overflowX: scroll ? "auto" : undefined, contain: scroll ? "inline-size" : undefined, gap: 4, padding: 4, background: C.card, border: "1px solid " + C.border, borderRadius: R.box, width: phone ? "100%" : undefined, boxSizing: "border-box" }}>
      {keys.map((k, i) => {
        const on = tab === k;
        return (
          <button key={k} type="button" role="tab" id={"cc-tabbtn-" + k} aria-selected={on} aria-controls={"cc-tab-" + k} tabIndex={on ? 0 : -1}
            onClick={() => onPick(k)} onKeyDown={(e) => key(e, i)}
            style={{ font: "inherit", fontSize: FS.body, fontWeight: on ? 800 : 700, border: "none", borderRadius: R.control - 1, minHeight: btnH(phone), padding: scroll ? "0 12px" : phone ? "0 4px" : "0 18px", flex: scroll ? "0 0 auto" : undefined, cursor: "pointer", whiteSpace: "nowrap",
              background: on ? (C.accSolid || C.violet) : "transparent", color: on ? (C.accOn || C.bg) : done[k] ? C.tealText : C.text }}>
            {(phone && k === "slides" ? "Slides" : phone && k === "plan" ? "Plan" : LABEL[k])}{done[k] ? " ✓" : ""}
          </button>
        );
      })}
    </div>
  );
}

function CardDetails({ C, card, phone, open, onClose, busy, statusLine, rename, shown, onPickDate, whose, pillar, cardType, remove }) {
  const close = () => { document.activeElement?.blur?.(); onClose(); };
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); close(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps
  const lbl = { fontSize: FS.meta, fontWeight: 700, color: C.text2 };
  const field = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: R.control, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "0 12px", minHeight: phone ? 44 : 36 };
  const dateVal = card.publish_date ? String(card.publish_date).slice(0, 10) : "";
  const fixedDate = shown.kind === "posted" || shown.kind === "scheduled";
  const row = (label, node, wide, forId) => (
    <div style={{ display: "grid", gap: 6, gridColumn: wide && !phone ? "1 / -1" : undefined, alignContent: "start" }}>
      {forId ? <label htmlFor={forId} style={lbl}>{label}</label> : <span style={lbl}>{label}</span>}
      {node}
    </div>
  );
  const body = (
    <div style={{ display: "grid", gap: 14 }}>
      {phone && statusLine && <div data-testid="status-line" style={{ fontSize: FS.meta, color: C.text2, fontWeight: 600 }}>{statusLine}</div>}
      <TitleFields C={C} card={card} phone={phone} rename={rename} lbl={lbl} field={field} />
      <div style={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: "14px 20px" }}>
        {row("Target date", fixedDate
          ? <div style={{ fontSize: FS.body, color: C.text, minHeight: phone ? 44 : 36, display: "flex", alignItems: "center" }}>{{ posted: "Posted", scheduled: "Going out" }[shown.kind]} {dayLabel(shown.day)} <MoreInfo inline style={{ fontSize: FS.meta, color: C.text2, marginLeft: 6 }}>That date is the schedule's, so it can't be moved here.</MoreInfo></div>
          : <input id="cc-d-date" type="date" disabled={busy} value={dateVal} onChange={(e) => { if (e.target.value !== dateVal) onPickDate(e.target.value || null); }} style={field} />, false, fixedDate ? null : "cc-d-date")}
        {row("Whose post", whose)}
        {pillar && row("Pillar", pillar)}
        {cardType && row("Card type", cardType)}
      </div>
      {remove && (
        <div style={{ borderTop: "1px solid " + C.border, paddingTop: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <MoreInfo style={{ fontSize: FS.meta, color: C.text2 }}>Saves when you click away. Deleting asks first and can be undone.</MoreInfo>
          <span style={{ flex: "1 1 auto" }} />
          <Button C={C} disabled={busy} onClick={remove} style={{ color: C.rose, minHeight: btnH(phone), padding: "0 16px", width: phone ? "100%" : undefined }}>Delete this post</Button>
        </div>
      )}
    </div>
  );
  const head = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Details</h2>
      <span style={{ flex: "1 1 auto" }} />
      <Button C={C} kind={phone ? "primary" : undefined} onClick={close} style={{ minHeight: btnH(phone), padding: "0 16px" }}>{phone ? "Done" : "Close"}</Button>
    </div>
  );
  if (phone) return (
    <div id="cc-details" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,0.5)", display: open ? "flex" : "none", alignItems: "flex-end" }}>
      <div role="dialog" aria-label="Details" style={{ background: C.card, width: "100%", maxHeight: "85dvh", overflowY: "auto", borderRadius: "18px 18px 0 0", padding: "16px 16px", paddingBottom: "max(24px, env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
        {head}{body}
      </div>
    </div>
  );
  return (
    <div id="cc-details" hidden={!open}>
      <Card C={C}>{head}{body}</Card>
    </div>
  );
}

function InlineTitle({ C, card, phone, onSave }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(card.title || "");
  useEffect(() => { if (!editing) setVal(card.title || ""); }, [card.title, editing]);
  const size = phone ? FS.card : FS.page;
  const done = async () => {
    setEditing(false);
    const t = val.trim();
    if (!t || t === (card.title || "")) { setVal(card.title || ""); return; }
    await onSave(t);
  };
  if (editing) {
    return (
      <input aria-label="Title" autoFocus value={val} onChange={(e) => setVal(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.stopPropagation(); setVal(card.title || ""); setEditing(false); } }}
        style={{ flex: "1 1 420px", minWidth: 0, fontFamily: DISPLAY, fontSize: size, fontWeight: 600, color: C.text, background: C.inset, border: `1px solid ${C.borderLight || C.border}`, borderRadius: 10, padding: "2px 10px", margin: "-3px 0 -3px -11px", lineHeight: 1.2 }} />
    );
  }
  return (
    <h1 style={{ fontFamily: DISPLAY, fontSize: size, fontWeight: 600, color: C.text, margin: 0, lineHeight: 1.2, flex: "1 1 420px", minWidth: 0 }}>
      <button type="button" onClick={() => setEditing(true)} title="Rename" aria-label={`${card.title || "Untitled"} · rename`}
        style={{ all: "unset", cursor: "text", borderRadius: 8, ...(phone ? { display: "inline-flex", alignItems: "center", minHeight: 44 } : {}) }}>{card.title || "Untitled"}</button>
      <button type="button" onClick={() => setEditing(true)} aria-label="Rename"
        style={{ background: "none", border: 0, cursor: "pointer", color: C.text2, fontSize: FS.body, marginLeft: phone ? 2 : 10, verticalAlign: "middle", minWidth: phone ? 44 : 32, minHeight: phone ? 44 : 32 }}>✎</button>
    </h1>
  );
}

function TitleFields({ C, card, phone, rename, lbl, field }) {
  const [title, setTitle] = useState(card.title || ""), [what, setWhat] = useState(card.workspace?.what || "");
  const editing = useRef(false);
  useEffect(() => {
    if (editing.current) return;
    setTitle(card.title || ""); setWhat(card.workspace?.what || "");
  }, [card.title, card.workspace?.what]);   // eslint-disable-line react-hooks/exhaustive-deps
  const done = async () => {
    editing.current = false;
    const t = title.trim(), w = what.trim();
    if (!t) { setTitle(card.title || ""); return; }
    if (t === (card.title || "") && w === (card.workspace?.what || "")) return;
    await rename(t, w);
  };
  const key = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); setTitle(card.title || ""); setWhat(card.workspace?.what || ""); editing.current = false; }
    if (e.key === "Enter" && e.target.tagName === "INPUT") e.target.blur();
  };
  return (
    <div style={{ display: "grid", gap: 14 }} onFocus={() => { editing.current = true; }} onKeyDown={key} onBlur={(e) => onFocusLeave(e, done)}>
      <div style={{ display: "grid", gap: 6 }}>
        <label htmlFor="cc-d-title" style={lbl}>Title</label>
        <input id="cc-d-title" value={title} onChange={(e) => setTitle(e.target.value)} style={field} />
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        <label htmlFor="cc-d-what" style={lbl}>What this post is (one line)</label>
        <textarea id="cc-d-what" value={what} rows={2} onChange={(e) => setWhat(e.target.value)} placeholder="One line on what this post is"
          style={{ ...field, padding: "8px 12px", lineHeight: 1.5, resize: "vertical" }} />
      </div>
    </div>
  );
}

function BeatTools({ C, b, words, phone, ops, noun = "beat" }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(b.beat), [move, setMove] = useState(b.move || ""), [said, setSaid] = useState(words || "");
  const small = { font: "inherit", fontSize: FS.meta, fontWeight: 700, color: C.text2, background: "none", border: "1px solid " + C.border, borderRadius: R.control, minHeight: chipH(phone), padding: "0 12px", cursor: "pointer" };
  const field = { width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: R.control, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "6px 8px" };
  if (!open) return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button style={small} disabled={ops.busy} aria-label={`Change ${noun} ${b.n}`} onClick={() => { setName(b.beat); setMove(b.move || ""); setSaid(words || ""); setOpen(true); }}>✎ Change this {noun}</button>
      <button style={small} disabled={ops.busy} aria-label={`Remove ${noun} ${b.n}`} onClick={() => { if (window.confirm(`Remove ${noun} ${b.n} · ${b.beat}? Your ${noun === "beat" ? "line" : "words"} for it go${noun === "beat" ? "es" : ""} too.`)) ops.run(b.index, null); }}>✕ Remove this {noun}</button>
    </div>
  );
  const save = async () => {
    if (!name.trim() || (name.trim() === b.beat && move.trim() === (b.move || "") && said.trim() === (words || ""))) { setOpen(false); return; }
    if (await ops.run(b.index, { beat: name, move, words: said })) setOpen(false);
  };
  return (
    <div style={{ display: "grid", gap: 6 }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} onBlur={(e) => onFocusLeave(e, save)}>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="Beat name" style={field} />
      <textarea value={move} rows={2} onChange={(e) => setMove(e.target.value)} aria-label="Its job" placeholder="Its job" style={{ ...field, resize: "vertical" }} />
      <textarea value={said} rows={2} onChange={(e) => setSaid(e.target.value)} aria-label="What the reference says" placeholder="What the reference says" style={{ ...field, resize: "vertical" }} />
    </div>
  );
}

function AddBeat({ C, card, phone, lbl, busy, run, noun = "beat" }) {
  const beats = scriptBeats(card);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""), [move, setMove] = useState(""), [words, setWords] = useState("");
  const [after, setAfter] = useState(String(beats[beats.length - 1]?.index ?? -1));
  const field = { width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px", minHeight: phone ? 44 : undefined };
  const reset = () => { setName(""); setMove(""); setWords(""); setOpen(false); };
  if (!open) return <div style={{ marginTop: 12 }}><Button C={C} style={{ minHeight: btnH(phone), padding: "4px 14px" }} onClick={() => { setAfter(String(beats[beats.length - 1]?.index ?? -1)); setOpen(true); }}>+ Add a {noun}</Button></div>;
  const add = async () => { if (await run(Number(after), { beat: name, move, words })) reset(); };
  return (
    <div style={{ marginTop: 12, background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 10, maxWidth: 640 }}>
      <label htmlFor="cc-beat-name" style={{ ...lbl, margin: 0 }}>{noun === "slide" ? "Slide name" : "Beat name"}</label>
      <input id="cc-beat-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Been on the job long?" style={field} />
      <label htmlFor="cc-beat-words" style={{ ...lbl, margin: 0 }}>What the reference says (optional)</label>
      <input id="cc-beat-words" value={words} onChange={(e) => setWords(e.target.value)} placeholder={'"You\'ve been on the job long?"'} style={field} />
      <label htmlFor="cc-beat-move" style={{ ...lbl, margin: 0 }}>Its job (optional)</label>
      <input id="cc-beat-move" value={move} onChange={(e) => setMove(e.target.value)} placeholder="One line on how long you've been at it" style={field} />
      <label htmlFor="cc-beat-after" style={{ ...lbl, margin: 0 }}>Goes after</label>
      <select id="cc-beat-after" value={after} onChange={(e) => setAfter(e.target.value)} style={field}>
        <option value="-1">At the start</option>
        {beats.map((b) => <option key={b.index} value={String(b.index)}>{b.n} · {b.beat}</option>)}
      </select>
      <div style={{ display: "flex", gap: 8 }}>
        <Button C={C} kind="primary" disabled={busy || !name.trim()} style={{ minHeight: btnH(phone) }} onClick={add}>Add {noun}</Button>
        <Button C={C} style={{ minHeight: btnH(phone) }} onClick={reset}>Discard</Button>
      </div>
    </div>
  );
}

function PostPreview({ C, phone, text, setError, cut = false }) {
  const [copied, setCopied] = useState(false);
  const words = wordCount(text);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError("Could not copy. Select the post and copy it by hand."); }
  };
  const parts = cut ? seeMoreCut(text) : null;
  const shownText = { fontSize: FS.row, color: C.text, lineHeight: 1.55, whiteSpace: "pre-wrap", wordBreak: "break-word" };
  return (
    <div data-testid="post-preview" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 12 : "14px 18px", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: FS.row, color: C.text }}>Preview</b>
        <span data-testid="post-words" style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>{words} word{words === 1 ? "" : "s"}</span>
        <MoreInfo inline style={{ fontSize: FS.meta, color: C.text2 }}>LinkedIn sweet spot ~100–300 words.</MoreInfo>
        <span style={{ flex: 1 }} />
        <Button C={C} kind="primary" onClick={copy} disabled={!text} style={{ minHeight: btnH(phone), padding: "4px 14px" }}>{copied ? "✓ Copied" : "Copy post"}</Button>
      </div>
      {!text ? <div style={{ fontSize: FS.body, color: C.text2, lineHeight: 1.5 }}>Your post shows here as you write each part.</div>
        : !cut ? <div style={shownText}>{text}</div>
        : (
          <div style={{ background: C.mode === "dark" ? C.card : "#FFFFFF", border: "1px solid " + C.border, borderRadius: R.control, padding: "10px 12px", display: "grid", gap: 8 }}>
            <div data-testid="see-more-shown" style={shownText}>{parts.shown}</div>
            {parts.rest ? <>
              <div data-testid="see-more" style={{ borderTop: "1px dashed " + C.text2, paddingTop: 6, fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>LinkedIn cuts here with “…see more”</div>
              <div style={{ ...shownText, color: C.text2 }}>{parts.rest}</div>
            </> : <div style={{ fontSize: FS.meta, color: C.tealText, fontWeight: 600 }}>All of it shows before “…see more”.</div>}
          </div>
        )}
    </div>
  );
}

function IdeaAnswer({ C, appr, phone, busy, body, onAnswer, yesAbove = false }) {
  const [change, setChange] = useState(false);
  const [no, setNo] = useState(false), [why, setWhy] = useState("");
  const day = (iso) => (iso ? dayLabel(String(iso).slice(0, 10)) : "");
  const state = appr?.state || null;
  const said = state === "yes" ? <>✓ You said yes{appr.at ? " on " + day(appr.at) : ""}.</>
    : state === "no" ? <>You said no{appr.why ? ": " + appr.why : ""}.</>
    : state === "later" ? <>Parked under Not now.</>
    : yesAbove ? <>Nothing is written for this post until you say yes at the top. Or:</> : <>Nothing is written for this post until you say yes.</>;
  const answer = async (st, w) => { if (await onAnswer(st, w)) { setChange(false); setNo(false); setWhy(""); } };
  const open = !state || state !== "yes" || change;
  const tapB = { minHeight: btnH(phone), padding: "0 16px" };
  return (
    <div data-testid="li-answer" style={{ display: "grid", gap: 10 }}>
      <p style={{ ...body, margin: 0, color: state === "yes" ? C.tealText : C.text2, fontWeight: state === "yes" ? 700 : 500 }}>{said}
        {state === "yes" && !change && <button type="button" onClick={() => setChange(true)} style={{ background: "none", border: 0, padding: "0 0 0 8px", color: C.text2, fontSize: FS.meta, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>Change your answer</button>}
      </p>
      {open && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {state !== "yes" && !(yesAbove && !state) && <Button C={C} kind="primary" disabled={busy} style={tapB} onClick={() => answer("yes")}>Yes, make it</Button>}
          {state !== "no" && <Button C={C} disabled={busy} aria-expanded={no} style={tapB} onClick={() => setNo(!no)}>No</Button>}
          {state !== "later" && <Button C={C} disabled={busy} style={tapB} onClick={() => answer("later")}>Not now</Button>}
          {change && <Button C={C} style={tapB} onClick={() => setChange(false)}>Keep my yes</Button>}
        </div>
      )}
      {no && (
        <div style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: 12, display: "grid", gap: 8, maxWidth: 560 }}>
          <label htmlFor="cc-li-no" style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>Why not? (optional, Claude reads it before pitching)</label>
          <input id="cc-li-no" autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Too early to say this publicly"
            style={{ width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px", minHeight: phone ? 44 : 36 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <Button C={C} kind="primary" disabled={busy} style={tapB} onClick={() => answer("no", why)}>Say no</Button>
            <Button C={C} style={tapB} onClick={() => setNo(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function FormatStep({ C, card, phone, supabase, decide, busy, me, s }) {
  const f = formatOf(card);
  const st = formatReviewState(card);
  const rv = f.review && typeof f.review === "object" ? f.review : null;
  const [note, setNote] = useState(f.note || "");
  useEffect(() => { setNote(f.note || ""); }, [f.note]);   // eslint-disable-line react-hooks/exhaustive-deps
  const by = me || "dylan";
  const pick = (id) => decide(formatInfo(id) ? "Format: " + formatInfo(id).label : "Format cleared", () => saveFormat(supabase, card.id, { pick: id }, by, card));
  const saveNote = () => { if ((note.trim() || "") !== (f.note || "")) decide("Note saved", () => saveFormat(supabase, card.id, { note }, by, card)); };
  const ask = () => decide("Asked Claude for a format", async () => {
    const res = await askFormat(supabase, card.id, card);
    if (res?.error) return res;
    try {
      const r = await authFetch("/.netlify/functions/script-review-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ card_id: card.id, mode: "format" }) });
      if (!r.ok && r.status !== 202) return { error: { message: "Claude couldn't start. Try again in a minute." } };
    } catch { return { error: { message: "Claude couldn't start. Check your signal and try again." } }; }
    return res;
  });
  const canAsk = canAskFormat(card) && !!supabase;
  const box = { background: C.accTint || C.violetTint, border: "1px solid " + (C.accLine || C.border), borderRadius: 12, padding: phone ? 12 : "14px 16px", display: "grid", gap: 8 };
  const recInfo = rv ? formatInfo(rv.recommend) : null;
  const askLabel = st === "none" ? "Ask Claude which format fits" : "Ask Claude again";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section data-testid="li-format-rec" style={box}>
        <h3 style={{ margin: 0, fontSize: FS.row, fontWeight: 800, color: C.acc || C.violet }}>{recInfo && st !== "error" ? <>Claude recommends · {recInfo.label}</> : "Claude's recommendation"}</h3>
        {st === "asking" && <p style={{ ...s.body, margin: 0 }}>Claude is reading the references. Its pick shows here in about a minute.</p>}
        {st === "error" && <p style={{ ...s.body, margin: 0, color: C.rose }}>{f.review_error?.message || "The recommendation didn't come back."}</p>}
        {st === "stuck" && <p style={{ ...s.body, margin: 0 }}>No answer came back.</p>}
        {rv && st !== "error" && st !== "asking" && <>
          <p style={{ ...s.body, margin: 0 }}>{rv.why}</p>
          {Array.isArray(rv.based_on) && rv.based_on.length > 0 && <div style={{ fontSize: FS.meta, color: C.text2, lineHeight: 1.5 }}>Based on: {rv.based_on.join(" · ")}</div>}
          {st === "stale" && <div style={{ fontSize: FS.meta, color: C.amber, fontWeight: 600 }}>The references changed since Claude picked this.</div>}
        </>}
        {!rv && st === "none" && <p style={{ ...s.body, margin: 0, color: C.text2 }}>Claude reads the reference posts and says which format fits them, and why.</p>}
        {canAsk && <div><Button C={C} disabled={busy} style={{ minHeight: btnH(phone), padding: "0 14px" }} onClick={ask}>{askLabel}</Button></div>}
      </section>
      <section style={{ display: "grid", gap: 8 }}>
        <h3 style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: FS.card, color: C.text, margin: 0 }}>Your pick</h3>
        <div role="radiogroup" aria-label="Format" style={{ display: "grid", gap: 8 }}>
          {LI_FORMATS.map((o) => {
            const on = f.pick === o.id;
            return (
              <label key={o.id} data-format={o.id} style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 44, border: "1px solid " + (on ? (C.accSolid || C.violet) : C.border), borderRadius: 12, padding: "6px 14px", background: on ? (C.mode === "dark" ? C.card : "#FFFFFF") : "transparent", cursor: busy ? "default" : "pointer" }}>
                <input type="radio" name={"cc-format-" + card.id} checked={on} disabled={busy || !supabase} onChange={() => pick(o.id)} style={{ width: 18, height: 18, accentColor: C.accSolid || C.violetDot, flex: "none" }} />
                <span style={{ fontSize: FS.body, color: C.text, lineHeight: 1.4 }}><b>{o.label}</b> <span style={{ color: C.text2 }}>· {o.hint}{recInfo && recInfo.id === o.id && st !== "error" ? " · Claude's pick" : ""}</span></span>
              </label>
            );
          })}
        </div>
        {f.pick === "other" && (
          <div style={{ display: "grid", gap: 6, maxWidth: 560 }}>
            <label htmlFor="cc-format-note" style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>What would you rather do?</label>
            <input id="cc-format-note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} placeholder="A poll, a video, a quote card…"
              style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px", minHeight: phone ? 44 : 36 }} />
          </div>
        )}
        <MoreInfo style={{ fontSize: FS.meta, color: C.text2 }}>Saves when you pick. Then write it on Write.</MoreInfo>
      </section>
    </div>
  );
}

function CarouselSource({ C, phone, supabase, src, setError }) {
  const [srcCard, setSrcCard] = useState(null);
  useEffect(() => {
    if (!src.cardId || !supabase) return undefined;
    let off = false;
    supabase.from("content_cards").select("id,title,caption,reference,plan").eq("id", src.cardId).maybeSingle()
      .then(({ data }) => { if (!off && data) setSrcCard(data); }).catch(() => {});
    return () => { off = true; };
  }, [supabase, src.cardId]);
  const body = { fontSize: FS.body, color: C.text, lineHeight: 1.5 };
  const lbl = { fontSize: FS.meta, fontWeight: 800, color: C.text2, margin: "0 0 4px" };
  const slides = srcCard ? scriptBeats(srcCard).map((b) => b.mine.trim()).filter(Boolean) : [];
  const caption = srcCard && typeof srcCard.caption === "string" ? srcCard.caption.trim() : "";
  const copy = async () => { try { await navigator.clipboard.writeText(caption); } catch { setError("Couldn't copy. Select the text and copy it."); } };
  return (
    <section data-testid="li-carousel" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: phone ? 12 : 16, display: "grid", gap: 12 }}>
      <h3 style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: FS.card, color: C.text, margin: 0 }}>Your carousel · ready</h3>
      <p style={{ ...body, margin: 0, color: C.text2 }}>The slides are done. Write the few lines that go with them below, then attach the PDF when you post.</p>
      {src.files.map((f) => (
        <div key={f.url} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ ...body, flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere", fontWeight: 700 }}>{f.name}</span>
          <a href={f.url} target="_blank" rel="noreferrer" style={{ color: C.tealText, fontWeight: 700, ...tapLink(phone), display: "inline-flex", alignItems: "center", minHeight: btnH(phone) }}>Open ↗</a>
          <a href={downloadUrl(f)} download={f.name} target="_blank" rel="noreferrer" style={{ color: C.tealText, fontWeight: 700, ...tapLink(phone), display: "inline-flex", alignItems: "center", minHeight: btnH(phone) }}>Download ↓</a>
        </div>
      ))}
      {srcCard && (
        <div style={{ fontSize: FS.meta, color: C.text2 }}>Made from the Instagram carousel “{srcCard.title}” · <a href={"/?card=" + srcCard.id} target="_blank" rel="noreferrer" style={{ color: C.tealText, fontWeight: 700 }}>Open it ↗</a></div>
      )}
      {slides.length > 0 && (
        <details>
          <summary style={{ ...body, fontWeight: 700, cursor: "pointer", minHeight: phone ? 44 : 32, display: "flex", alignItems: "center" }}>What the slides say ({slides.length})</summary>
          <ol style={{ ...body, margin: "4px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>{slides.map((t, i) => <li key={i} style={{ whiteSpace: "pre-wrap" }}>{t}</li>)}</ol>
        </details>
      )}
      {caption && (
        <div>
          <p style={lbl}>Your Instagram caption, to start from</p>
          <div style={{ ...body, whiteSpace: "pre-wrap", background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "8px 12px" }}>{caption}</div>
          <Button C={C} style={{ marginTop: 8, minHeight: btnH(phone), padding: "0 14px" }} onClick={copy}>Copy caption</Button>
        </div>
      )}
    </section>
  );
}

function PostedBox({ C, phone, busy, onPosted, label = "Link to your LinkedIn post (optional)", placeholder = "https://www.linkedin.com/posts/…", help = "Copy the post above, paste it into LinkedIn and post it yourself. Nothing here posts for you. Press this once it's out and the card moves to Posted." }) {
  const [url, setUrl] = useState("");
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label htmlFor="cc-li-url" style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{label}</label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <input id="cc-li-url" type="url" inputMode="url" autoCapitalize="none" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={placeholder}
          style={{ flex: "1 1 260px", minWidth: 0, boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", minHeight: phone ? 44 : undefined }} />
        <Button C={C} kind="primary" disabled={busy} style={{ minHeight: btnH(phone), padding: "4px 14px" }} onClick={() => onPosted(url)}>✓ I posted it</Button>
      </div>
      <MoreInfo style={{ fontSize: FS.meta, color: C.text2 }}>{help}</MoreInfo>
    </div>
  );
}

const cvKey = (cardId, beat) => "tenplus_cc_cv:" + cardId + ":" + beat;
const cvRead = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const cvWrite = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {  } };
function ClaudeVersion({ C, phone, box, n, text, onUse, cardId, beat, mine = "", what = "line" }) {
  const shot = what === "broll" || what === "photo";
  const photo = what === "photo", words = what === "words" || what === "part";
  const thing = photo ? "photo" : shot ? "B-roll" : words ? "words" : "line";
  const unit = what === "part" ? "part" : photo || words ? "slide" : "beat";
  const key = cvKey(cardId, beat);
  const [draft, setDraft] = useState(() => cvRead(key) ?? text);
  const edited = draft !== text;
  useEffect(() => { if (cvRead(key) == null) setDraft(text); }, [text, key]);
  const change = (v) => { setDraft(v); cvWrite(key, v === text ? null : v); };
  const t = draft.trim();
  return (
    <div data-testid="claude-version" style={{ display: "grid", gap: 6, borderLeft: "3px solid " + (C.accLine || C.border), paddingLeft: 10 }}>
      <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{shot
        ? (edited ? `Your change to Claude's ${thing} idea · kept until you use it` : `Claude's ${thing} idea · change it, then use it`)
        : (edited ? "Your rewrite of Claude's version · kept until you use it" : "Claude's version. Change it into your words.")}</span>
      <GrowArea aria-label={(shot ? `Claude's ${thing} idea for ${unit} ` : `Claude's version of ${unit} `) + n} rows={2} value={draft} onChange={(e) => change(e.target.value)} autoCapitalize="sentences" spellCheck
        style={{ ...box, fontSize: fieldFs(phone, FS.row), minHeight: 52 }} />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <Button C={C} disabled={!t} style={{ minHeight: btnH(phone), padding: "4px 14px" }} onClick={() => { if (mine && mine !== t && !window.confirm(`Replace your ${thing} for ${unit} ${n} with this one?`)) return; onUse(t); cvWrite(key, null); setDraft(text); }}>{photo ? "Use this as my photo" : shot ? "Use this as my B-roll" : words ? "Use these words" : "Use this as my line"}</Button>
        {edited && <button type="button" onClick={() => { if (window.confirm("Swap your rewrite for Claude's newest version? Your rewrite will be gone.")) change(text); }} style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.meta, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>Show Claude's newest version</button>}
      </div>
    </div>
  );
}

const PERSON = { dylan: "Dylan", hendra: "Hendra" };
function TrialHooks({ C, phone, box, card, supabase, onPatched, setError, me, mainText, onMakeMain, locked, canSwap = true, noun = "hook" }) {
  const Noun = noun === "line" ? "Line" : "Hook";
  const cardId = card.id;
  const list = hooksOf(card.plan?.script);
  const keys = list.map((h) => h.id);
  const f = useLiveFields({
    id: cardId + ":hooks", keys,
    stored: () => Object.fromEntries(hooksOf(card.plan?.script).map((h) => [h.id, h.text])),
    save: async (k, v) => {
      const res = await saveHooks(supabase, cardId, (sc, by, at) => editHook(sc, k, v, by, at), card, me);
      if (res?.error) setError(res.error.message || "Could not save the hook"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const run = async (change, msg) => {
    const res = await saveHooks(supabase, cardId, change, card, me);
    if (res?.error) setError(res.error.message || msg); else onPatched?.(cardId, res.patch);
  };
  if (locked && !list.length) return null;
  const who = (h) => [PERSON[h.by] || null, h.at ? new Date(h.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null].filter(Boolean).join(" · ");
  return (
    <div data-testid="trial-hooks" style={{ display: "grid", gap: 8, borderTop: "1px dashed " + C.border, paddingTop: 10 }}>
      <div style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>{noun === "line" ? "Trial lines" : "Trial hooks"} <span style={{ fontWeight: 600, color: C.text2 }}>{noun === "line" ? "· other lines to film as trial reels, one take each. Line A is your line above." : "· other first lines to film and test as trial reels. Hook A is your line above."}</span></div>
      {list.map((h, i) => {
        const t = String(f.vals[h.id] ?? "").trim();
        return (
          <div key={h.id} data-hook={hookLabel(i)} style={{ display: "grid", gap: 6, borderLeft: "3px solid " + C.border, paddingLeft: 10 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: FS.meta, color: C.text2 }}>
              <b style={{ color: C.text }}>{Noun} {hookLabel(i)}</b>
              {who(h) && <span>{who(h)}</span>}
              {!locked && <SaveMark C={C} status={f.status[h.id]} onRetry={() => f.retry(h.id)} />}
            </div>
            {locked
              ? <div style={{ fontSize: FS.row, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{h.text || "—"}</div>
              : <GrowArea aria-label={"Trial " + noun + " " + hookLabel(i)} rows={1} value={f.vals[h.id] ?? ""} placeholder={noun === "line" ? "Another line to try" : "Another way to open this reel"} autoCapitalize="sentences" spellCheck
                  onChange={(e) => f.set(h.id, e.target.value)} onBlur={() => f.flush(h.id)} style={{ ...box, fontSize: fieldFs(phone, FS.row), minHeight: 44 }} />}
            {!locked && (
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                {canSwap && <Button C={C} disabled={!t} style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => {
                  if (!window.confirm(`Make ${Noun} ${hookLabel(i)} the main line? Your line above becomes ${Noun} ${hookLabel(i)}, so nothing is lost.`)) return;
                  f.flush(h.id);
                  const old = mainText;
                  onMakeMain(t);
                  run((sc, by, at) => editHook(sc, h.id, old, by, at), "Could not swap the hooks");
                }}>Make this the main line</Button>}
                <button type="button" onClick={() => { if ((!t || window.confirm(`Remove ${Noun} ${hookLabel(i)}?`))) run((sc) => removeHook(sc, h.id), "Could not remove the hook"); }}
                  style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.meta, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>Remove</button>
              </div>
            )}
          </div>
        );
      })}
      {!locked && list.length < MAX_HOOKS && (
        <span><Button C={C} data-testid="add-hook" style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => run((sc, by, at) => addHook(sc, "", by, at), "Could not add a hook")}>+ Try another {noun}</Button></span>
      )}
    </div>
  );
}

function OneLinerLine({ C, card, phone, supabase, onPatched, setError, decide, busy, s, draft, earlier, viewer }) {
  const cardId = card.id;
  const plan = card.plan && typeof card.plan === "object" ? card.plan : {};
  const sc = plan.script && typeof plan.script === "object" ? plan.script : {};
  const ol = plan.one_liner && typeof plan.one_liner === "object" ? plan.one_liner : {};
  const approved = !!sc.final_at;
  const noLine = ol.no_line === true;
  const built = !!plan.build?.at || (card.versions || []).length > 0;
  const [editing, setEditing] = useState(false);
  const final = approved && (!editing || built);
  const signedMe = useMe(supabase);
  const me = viewer !== undefined ? viewer : signedMe;
  const [info, setInfo] = useState("");
  const f = useLiveFields({
    id: cardId, keys: ["0"],
    stored: () => ({ 0: typeof sc.lines?.[0] === "string" ? sc.lines[0] : "" }),
    save: async (k, v) => {
      const res = await saveScriptLine(supabase, cardId, 0, v, card);
      if (res?.error) setError(res.error.message || "Could not save your line"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const text = String(f.vals["0"] ?? "");
  const rt = readTime(text);
  const warns = beatWarnings(ruleChecks(card.workspace?.rules, [{ n: 1, text }]), 1);
  const first = scriptBeats(card)[0];
  const main = mainRef(card);
  const refSaid = (first && first.index === 0 && first.words) || "";
  const refBy = [main?.creator, main?.views != null && Number.isFinite(+main.views) ? (+main.views >= 1000 ? Math.round(+main.views / 1000) + "K plays" : main.views + " plays") : null].filter(Boolean).join(" · ");
  const claudeLines = otherLines(card).filter((x) => x.from !== "trial");
  const rs = reviewState(card);
  const rv = sc.review && typeof sc.review === "object" ? sc.review : null;
  const src = beatsSource(card);
  const box = { background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 12 : 14, display: "grid", gap: 6, alignContent: "start", minWidth: 0 };
  const lbl = { fontSize: FS.meta, fontWeight: 700, color: C.text2, margin: 0 };
  const lineBox = { width: "100%", boxSizing: "border-box", font: "inherit", fontSize: FS.page, fontWeight: 800, lineHeight: 1.25, color: C.text, background: C.mode === "dark" ? C.inset : "#FFFFFF", border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 14 : 18, resize: "vertical" };
  const btn = { minHeight: btnH(phone), padding: "0 14px" };
  const takeLine = async (t) => {
    const old = text.trim();
    if (old && old !== t) {
      if (hooksOf(sc).length >= MAX_HOOKS) { setError("There are six trial lines already. Remove one first, so your line has somewhere to go."); return; }
      if (!window.confirm("Make this your line? Yours moves to the trial lines below, so nothing is lost.")) return;
    }
    f.flush("0");
    await decide("Line changed", () => saveHooks(supabase, cardId, (scr, by, at) => {
      let next = scr;
      if (old && old !== t) { next = addHook(scr, old, by, at); if (!next) return null; }
      return { ...next, lines: { ...(scr.lines && typeof scr.lines === "object" ? scr.lines : {}), 0: t }, updated_at: at };
    }, card, me));
  };
  const copyLine = async () => {
    try { await navigator.clipboard.writeText(text.trim()); setInfo("Line copied."); setTimeout(() => setInfo(""), 2500); }
    catch { setError("Could not copy. Select the line and copy it by hand."); }
  };
  const toggleNoLine = (on) => decide(on ? "No words on this one" : "Words back on", () => saveOneLiner(supabase, cardId, (p) => ({ ...p, one_liner: { ...(p.one_liner && typeof p.one_liner === "object" ? p.one_liner : {}), no_line: on } }), card));
  const askable = !final && !noLine && !!text.trim() && canSend(card);
  return (
    <div style={{ display: "grid", gap: 16, minWidth: 0 }}>
      {src.stale && <div role="note" data-testid="beats-stale" style={{ fontSize: FS.body, color: C.amber, fontWeight: 600 }}>! These beats came from a different video than your main reference.</div>}
      {draft}
      {(rv || rs === "reviewing" || rs === "error" || rs === "stuck") && (
        <section id="cc-review2" data-testid="ol-review" style={{ ...box, background: C.card }}>
          <p style={{ ...lbl, color: C.text }}>Claude's read</p>
          {rs === "reviewing" ? <p style={{ ...s.body, margin: 0, color: C.text2 }}>Claude is reading your line. About a minute.</p>
            : rs === "error" || rs === "stuck" ? <p style={{ ...s.body, margin: 0, color: C.amber }}>Claude's read didn't come back{sc.review_error?.message ? ": " + sc.review_error.message : "."}</p>
            : (
              <>
                {rv.verdict && <p style={{ ...s.body, margin: 0, fontWeight: 600 }}>{rv.verdict}</p>}
                {rv.notes?.[0] && <p style={{ ...s.body, margin: 0, color: C.text2 }}>{rv.notes[0]}</p>}
                {(rv.missing || []).filter((m) => m && m.index === 0 && m.ask).map((m, i) => <p key={i} style={{ ...s.body, margin: 0 }}><b>Ask yourself:</b> {m.ask}</p>)}
                {rv.lines?.[0] && (
                  <div style={{ display: "grid", gap: 6, borderTop: "1px solid " + C.border, paddingTop: 8 }}>
                    <span style={lbl}>Claude's version</span>
                    <span style={{ fontSize: FS.line, fontWeight: 700, color: C.text }}>{rv.lines[0]}</span>
                    {!final && <span><Button C={C} disabled={busy || rv.lines[0] === text.trim()} style={btn} onClick={() => takeLine(rv.lines[0])}>Use this as my line</Button></span>}
                  </div>
                )}
                {(rv.flags || []).map((fl, i) => <p key={i} style={{ ...s.body, margin: 0, color: C.amber, fontWeight: 600 }}>! {fl}</p>)}
              </>
            )}
        </section>
      )}
      <section id="cc-line" style={{ display: "grid", gap: 8 }}>
        <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>Your line · on screen</span>
        {noLine ? <div style={{ ...box, fontSize: FS.line, color: C.text2 }}>No words on this one. The clip and the sound carry it.</div>
          : final ? <div data-testid="ol-line" style={{ ...lineBox, border: "1px solid " + C.border, whiteSpace: "pre-wrap" }}>{text || "—"}</div>
          : <GrowArea id="cc-ol-line" data-testid="ol-line" aria-label="Your line, on screen" rows={2} value={text} placeholder="Your line" autoCapitalize="sentences" spellCheck
              onChange={(e) => f.set("0", e.target.value)} onBlur={() => f.flush("0")} style={lineBox} />}
        {!noLine && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span data-testid="read-time" style={{ fontSize: FS.body, fontWeight: 700, color: !rt.words ? C.text2 : rt.ok ? C.tealText : C.amber }}>{rt.words ? (rt.ok ? "✓ " : "! ") : ""}{rt.text}{rt.words && !rt.ok ? " · aim for under 2s" : ""}</span>
            {!final && <SaveMark C={C} status={f.status["0"]} onRetry={() => f.retry("0")} />}
          </div>
        )}
        {warns.map((w, j) => <div key={j} data-testid="beat-warn" style={{ fontSize: FS.meta, fontWeight: 600, color: C.amber, lineHeight: 1.45 }}>! {w}</div>)}
        {first?.move && first.index === 0 && !noLine && <div style={{ fontSize: FS.meta, color: C.text2 }}>{first.move}</div>}
      </section>
      <div style={{ display: "grid", gridTemplateColumns: phone ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))", gap: 12, alignItems: "start" }}>
        <div data-testid="ol-ref-said" style={box}>
          <p style={lbl}>The reference said</p>
          <p style={{ ...s.body, margin: 0 }}>{refSaid || <span style={{ color: C.text2 }}>Not mapped from the reference.</span>}</p>
          {refBy && <p style={{ ...lbl, fontWeight: 600 }}>{refBy}</p>}
        </div>
        <div id="cc-other-lines" data-testid="ol-other-lines" style={box}>
          <p style={lbl}>Other lines to try</p>
          {claudeLines.length === 0 && !hooksOf(sc).length && <p style={{ ...s.body, margin: 0, color: C.text2 }}>None yet. Ask Claude, or try one of your own below.</p>}
          {claudeLines.map((x, i) => (
            <div key={i} data-other-line style={{ display: "grid", gap: 4, borderLeft: "3px solid " + C.border, paddingLeft: 10 }}>
              <span style={{ fontSize: FS.row, color: C.text }}>{x.text}</span>
              <span style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: FS.meta, color: C.text2 }}>{x.from === "review" ? "Claude's idea" : "Claude, in a chat"}</span>
                {!final && <Button C={C} disabled={busy} style={btn} onClick={() => takeLine(x.text)}>Make this the main line</Button>}
              </span>
            </div>
          ))}
          <TrialHooks C={C} phone={phone} box={{ width: "100%", boxSizing: "border-box", font: "inherit", color: C.text, background: C.card, border: "1px solid " + C.border, borderRadius: R.control, padding: "8px 10px", resize: "vertical" }}
            card={card} supabase={supabase} onPatched={onPatched} setError={setError} me={me} locked={built} canSwap={!final && !noLine} noun="line"
            mainText={text} onMakeMain={(t) => { f.set("0", t); f.flush("0"); }} />
        </div>
      </div>
      {!noLine && <AltVersion C={C} phone={phone} box={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.control, color: C.text, font: "inherit", padding: "8px 12px", width: "100%", boxSizing: "border-box" }}
        card={card} index={0} supabase={supabase} onPatched={onPatched} setError={setError} me={me} built={built} mine={text.trim()} onSwapped={() => f.reset?.("0")} />}
      {earlier}
      {!final && (
        <label style={{ display: "flex", gap: 10, alignItems: "center", minHeight: phone ? 44 : 32, fontSize: FS.body, color: C.text, cursor: "pointer" }}>
          <input type="checkbox" data-testid="ol-no-line" checked={noLine} disabled={busy} onChange={(e) => toggleNoLine(e.target.checked)} style={{ width: 18, height: 18 }} />
          No words on this one
        </label>
      )}
      <div id="cc-script" data-testid="ol-footer" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: "1px solid " + C.border, paddingTop: 14 }}>
        {!noLine && <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{text.trim() ? `Line written · ${rt.text.replace(/^(\d+ words?) · /, "$1 · ")}` : "No line yet"}</span>}
        <span style={{ flex: "1 1 auto" }} />
        {info && <span role="status" style={{ fontSize: FS.meta, fontWeight: 700, color: C.tealText }}>{info}</span>}
        {!noLine && <Button C={C} disabled={!text.trim()} style={btn} onClick={copyLine}>Copy line</Button>}
        {askable && <Button C={C} disabled={busy} style={btn} onClick={() => { f.flush("0"); sendScriptFor(supabase, card, decide); }}>Ask Claude</Button>}
        {approved && !built && <Button C={C} data-testid="edit-again" disabled={busy} style={btn} onClick={() => { if (editing) f.flush("0"); setEditing(!editing); }}>{editing ? "✓ Done editing" : "✎ Edit line"}</Button>}
        {approved ? <span style={{ fontSize: FS.body, fontWeight: 800, color: C.tealText }}>{final ? "✓ That's your line" : "Editing · still your line"}</span>
          : !noLine && <Button C={C} kind="primary" disabled={busy || !text.trim()} style={btn} onClick={() => { f.flush("0"); approveScript(supabase, card, decide); }}>✓ That's my line</Button>}
      </div>
    </div>
  );
}

function AltVersion({ C, phone, box, card, index, supabase, onPatched, setError, me, built, mine, onSwapped }) {
  const cardId = card.id;
  const sc = card.plan?.script && typeof card.plan.script === "object" ? card.plan.script : {};
  const cur = sc.alt && typeof sc.alt === "object" && sc.alt[index] && typeof sc.alt[index] === "object" ? sc.alt[index] : null;
  const key = "alt" + index;
  const f = useLiveFields({
    id: cardId, keys: [key],
    stored: () => ({ [key]: cur?.text || "" }),
    save: async (k, v) => {
      const res = await saveAltLine(supabase, cardId, index, v, me, card);
      if (res?.error) { setError(res.error.message || "Could not save the version"); return false; }
      onPatched?.(cardId, res.patch); return true;
    },
  });
  const text = f.vals[key] ?? "";
  const who = cur?.swapped ? (cur.by === "hendra" ? "Hendra" : "Dylan") + "'s earlier line" : "Hendra's version";
  if (me !== "hendra" && !String(text).trim()) return null;
  const use = async () => {
    f.flush(key);
    if (mine && !window.confirm(`Use ${cur?.swapped ? "this line" : "Hendra's version"}? Your line moves into this box, so nothing is lost.`)) return;
    const res = await swapAltLine(supabase, cardId, index, me, card);
    if (res?.error) { setError(res.error.message || "Could not use it"); return; }
    onPatched?.(cardId, res.patch); onSwapped?.(res.patch);
  };
  return (
    <div data-testid="alt-version" style={{ display: "grid", gap: 6, borderLeft: "3px solid " + (C.amberLine || C.border), paddingLeft: 10 }}>
      <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>{who}{cur?.swapped ? "" : " · for Dylan's approval"}</span>
        {!built && <SaveMark C={C} status={f.status[key]} onRetry={() => f.retry(key)} />}
      </span>
      {built ? <div style={{ fontSize: FS.body, color: C.text, whiteSpace: "pre-wrap" }}>{text}</div>
        : <GrowArea data-testid="alt-box" aria-label={"Hendra's version of line " + (index + 1)} rows={1} value={text} placeholder="Hendra: your version of this line" autoCapitalize="sentences" spellCheck
            onChange={(e) => f.set(key, e.target.value)} onBlur={() => f.flush(key)} style={{ ...box, fontSize: FS.body, minHeight: phone ? 44 : 36 }} />}
      {!built && String(text).trim() && me !== "hendra" && <span><Button C={C} data-testid="alt-use" style={{ minHeight: btnH(phone), padding: "0 14px" }} onClick={use}>{cur?.swapped ? "Use this one" : "Use Hendra's version"}</Button></span>}
    </div>
  );
}

function OneLinerSound({ C, card, phone, supabase, onPatched, setError, decide, busy, s, me }) {
  const picks = soundPicks(card);
  const picked = picks.find((p) => p.picked) || null;
  const [choice, setChoice] = useState(() => (picked || picks.find((p) => p.canUse) || {}).key || null);
  const [playing, setPlaying] = useState(null);
  const built = !!card.plan?.build?.at || (card.versions || []).length > 0;
  const chosen = picks.find((p) => p.key === choice) || null;
  const [saved, setSaved] = useState(chosen?.saved || "");
  useEffect(() => { setSaved(chosen?.saved || ""); }, [choice, chosen?.saved]);   // eslint-disable-line react-hooks/exhaustive-deps
  const preview = chosen ? soundPlan({ ...card, plan: { ...(card.plan || {}), sound: { ...(card.plan?.sound || {}), pick: { name: chosen.name, artist: chosen.artist, platform: chosen.platform } } } }) : null;
  const tone = { commercial: [C.tealTint || C.inset, C.tealText], not: [C.amberTint || C.inset, C.amber], unchecked: [C.inset, C.text2] };
  const chip = (t, [bg, fg]) => <span style={{ fontSize: FS.meta, fontWeight: 700, padding: "3px 9px", borderRadius: R.pill, background: bg, color: fg, border: "1px solid " + C.border }}>{t}</span>;
  const where = (p) => (p.platform === "tiktok" ? "TikTok" : "Instagram");
  const use = () => chosen && decide(picked ? "Sound changed" : "Sound picked", () => saveOneLiner(supabase, card.id, (plan, at) => soundPickPatch(plan, chosen, me, at), card));
  const saveWhere = () => {
    if (!chosen || saved.trim() === (chosen.saved || "")) return;
    saveAudio(supabase, card.id, (audio) => savedPatch(audio, chosen.key, saved), card).then((res) => {
      if (res?.error) setError(res.error.message || "Could not save where you saved it"); else onPatched?.(card.id, res.patch);
    });
  };
  const btn = { minHeight: btnH(phone), padding: "0 14px" };
  return (
    <section id="cc-sound" data-testid="ol-sound" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: R.card, padding: phone ? 14 : 18, display: "grid", gap: 12, alignContent: "start" }}>
      <div>
        <h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>Sound</h3>
        <p style={{ fontSize: FS.meta, color: C.text2, margin: "2px 0 0" }}>{built ? "The clip was filmed to the sound below." : "You film to this, so pick it first. Press Play to hear each one."}</p>
      </div>
      {picks.length === 0 && <p style={{ ...s.body, margin: 0, color: C.text2 }}>No sound picks on this post yet. Ask Claude in Talk to Claude for three to hear.</p>}
      <div role="radiogroup" aria-label="Sound" style={{ display: "grid", gap: 10 }}>
        {picks.map((p) => {
          const on = p.key === choice;
          const emb = p.sample ? embedUrl(p.sample) : null;
          const open = p.link || p.sample;
          return (
            <div key={p.key} data-pick={p.name} style={{ border: (on ? "2px solid " + C.text : "1px solid " + C.border), borderRadius: R.box, padding: 12, display: "grid", gap: 8, opacity: p.canUse ? 1 : 0.8 }}>
              <label style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: p.canUse && !built ? "pointer" : "default", minHeight: phone ? 44 : undefined }}>
                <input type="radio" name={"sound-" + card.id} checked={on} disabled={!p.canUse || built} onChange={() => setChoice(p.key)} aria-label={p.name} style={{ width: 18, height: 18, marginTop: 2, flex: "none" }} />
                <span style={{ display: "grid", gap: 6, minWidth: 0 }}>
                  <span style={{ fontSize: FS.row, fontWeight: 700, color: C.text }}>{p.name}{p.artist ? <span style={{ fontWeight: 500, color: C.text2 }}> · {p.artist}</span> : null}{p.picked ? <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.tealText }}> · ✓ your sound</span> : null}</span>
                  <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {chip(p.stateLabel, tone[p.state])}
                    {p.where && chip(p.where, tone.unchecked)}
                    {p.trending && chip("Trending", tone.unchecked)}
                    {p.platform === "tiktok" && chip("TikTok", tone.unchecked)}
                  </span>
                  {p.why && <span style={{ fontSize: FS.meta, color: C.text2 }}>{p.why}</span>}
                  {p.saved && <span style={{ fontSize: FS.meta, color: C.text2 }}>Saved: {p.saved}</span>}
                </span>
              </label>
              {p.canHear ? (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", paddingLeft: 30 }}>
                  {emb && <Button C={C} data-testid="sound-play" aria-expanded={playing === p.key} style={btn} onClick={() => setPlaying(playing === p.key ? null : p.key)}>{playing === p.key ? "■ Stop" : "▶ Play"}</Button>}
                  {open && <a href={open} target="_blank" rel="noreferrer" style={{ color: C.tealText, fontWeight: 700, fontSize: FS.body, display: "inline-flex", alignItems: "center", minHeight: btnH(phone) }}>Open in {where(p)} ↗</a>}
                </div>
              ) : <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.amber, paddingLeft: 30 }}>No way to hear this yet. Claude adds a link before you can use it.</span>}
              {emb && playing === p.key && (
                <iframe title={"Play " + p.name} src={emb} allow="autoplay; encrypted-media" data-testid="sound-embed"
                  style={{ width: "100%", maxWidth: 300, aspectRatio: "9 / 16", border: 0, borderRadius: R.box, background: C.inset, marginLeft: phone ? 0 : 30 }} />
              )}
            </div>
          );
        })}
      </div>
      {chosen && !built && (
        <div style={{ display: "grid", gap: 4 }}>
          <label htmlFor={"cc-saved-" + card.id} style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>Where you saved it</label>
          <input id={"cc-saved-" + card.id} value={saved} placeholder="e.g. Instagram, Saved audio" onChange={(e) => setSaved(e.target.value)} onBlur={saveWhere}
            style={{ font: "inherit", fontSize: fieldFs(phone), color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.control, padding: "8px 12px", minHeight: phone ? 44 : 36, boxSizing: "border-box", width: "100%" }} />
        </div>
      )}
      {preview && (
        <div data-testid="sound-plan" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: 12, display: "grid", gap: 4 }}>
          <p style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2, margin: 0 }}>{preview.heading}</p>
          {preview.rows.map((r) => <p key={r.where} style={{ ...s.body, margin: 0 }}><b>{r.where}</b> · {r.text}</p>)}
        </div>
      )}
      {!built && chosen && !chosen.picked && <span><Button C={C} kind="primary" disabled={busy || !chosen.canUse} style={btn} onClick={use}>Use this sound</Button></span>}
    </section>
  );
}

function OneLinerFilm({ C, card, phone, supabase, onPatched, setError, decide, busy, s, me, jobs, setJobs, cover, example, before, forEdit, takeCheck, onAsk }) {
  const cardId = card.id;
  const plan = card.plan && typeof card.plan === "object" ? card.plan : {};
  const ol = plan.one_liner && typeof plan.one_liner === "object" ? plan.one_liner : {};
  const final = !!plan.script?.final_at;
  const locked = final || ol.no_line === true;
  const built = !!plan.build?.at;
  const hasCut = (card.versions || []).length > 0;
  const line = String(plan.script?.lines?.[0] || "").trim();
  const snd = pickedSound(card);
  const [picking, setPicking] = useState(false);
  const [info, setInfo] = useState("");
  const keys = ["what", "where", "wearing", "hit", "start"];
  const f = useLiveFields({
    id: cardId + ":ol-film", keys,
    stored: () => oneLinerFilmValues(card),
    save: async (k, v) => {
      const res = await saveOneLiner(supabase, cardId, (p) => oneLinerFilmPatch(p, k, v), card);
      if (res?.error) setError(res.error.message || "Could not save the shot"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const [ticked, setTicked] = useState({});
  const boxes = frameBoxes(card).map((b) => (b.key in ticked ? { ...b, on: ticked[b.key] } : b));
  const tick = (key, on) => {
    setTicked((t) => ({ ...t, [key]: on }));
    return saveExtra(supabase, cardId, (ex, at) => frameTickPatch(ex, key, on, me, at), card).then((res) => {
      if (res?.error) { setError(res.error.message || "Could not save the tick"); setTicked((t) => { const n = { ...t }; delete n[key]; return n; }); }
      else onPatched?.(cardId, res.patch);
    });
  };
  const copyLine = async () => {
    try { await navigator.clipboard.writeText(line); setInfo("Line copied."); setTimeout(() => setInfo(""), 2500); }
    catch { setError("Could not copy. Select the line and copy it by hand."); }
  };
  const inApp = () => {
    if (!window.confirm("You filmed it in Instagram with the song, and you'll post it from there? Claude won't make a cut. You can still upload a clip instead later.")) return;
    decide("Filmed in the app", () => saveOneLiner(supabase, cardId, (p, at) => filmedInAppPatch(p, at, me), card));
  };
  const cameraWay = () => decide("Back to uploading the clip", () => saveOneLiner(supabase, cardId, (p) => cameraWayPatch(p), card));
  const send = async (takes, note) => {
    setPicking(false);
    const ok = await decide("Clip sent to Claude", async () => {
      const a = await approveBuild(supabase, cardId, { takes, note }, card);
      if (a?.error) return a;
      const b = await saveOneLiner(supabase, cardId, (p) => ({ ...p, one_liner: { ...(p.one_liner && typeof p.one_liner === "object" ? p.one_liner : {}), make: "edit" } }), card);
      if (b?.error) return b;
      return { prev: a.prev, patch: { ...(a.patch || {}), ...(b.patch || {}) } };
    });
    if (!ok) return;
    const res = await startJob(supabase, card, "edit", { note: note || null });
    if (res.error) setError(res.error); else setJobs((js) => [res.job, ...js]);
  };
  const editJob = (jobs || []).find((j) => j.card_id === cardId && j.kind === "edit") || null;
  const prop = plan.shot_proposal && Array.isArray(plan.shot_proposal.shots) ? plan.shot_proposal : null;
  const lbl = { fontSize: FS.meta, fontWeight: 700, color: C.text2, margin: 0 };
  const card2 = { background: C.card, border: "1px solid " + C.border, borderRadius: R.card, padding: phone ? 14 : 18, display: "grid", gap: 10, alignContent: "start", minWidth: 0 };
  const field = { width: "100%", boxSizing: "border-box", font: "inherit", fontSize: fieldFs(phone, FS.row), color: C.text, background: C.inset, border: "1px solid " + C.border, borderRadius: R.control, padding: "8px 12px", minHeight: phone ? 44 : 36 };
  const row = (k, label, node) => (
    <div key={k} style={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "120px minmax(0, 1fr)", gap: phone ? 4 : 10, padding: "8px 0", borderTop: "1px solid " + C.border, alignItems: "start" }}>
      <label htmlFor={k ? "cc-olf-" + k : undefined} style={{ ...lbl, paddingTop: phone ? 0 : 8 }}>{label}</label>{node}
    </div>
  );
  const box = (k, ph) => <GrowArea id={"cc-olf-" + k} data-testid={"olf-" + k} rows={1} value={f.vals[k] ?? ""} placeholder={ph} autoCapitalize="sentences" spellCheck onChange={(e) => f.set(k, e.target.value)} onBlur={() => f.flush(k)} style={{ ...field, resize: "vertical" }} />;
  const cam = cameraOf(card, 0)?.text;
  const btn = { minHeight: btnH(phone), padding: "0 14px" };
  const fold = (title, node, testid) => node ? (
    <details data-testid={testid} style={{ borderTop: "1px solid " + C.border }}>
      <summary style={{ fontSize: FS.body, fontWeight: 700, color: C.text, minHeight: 44, display: "flex", alignItems: "center", cursor: "pointer" }}>{title}</summary>
      <div style={{ paddingBottom: 10 }}>{node}</div>
    </details>
  ) : null;

  const look = example ? <section style={card2}><h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>The look to copy</h3>{example}</section> : null;
  const shot = (
    <section id="cc-plan" data-testid="ol-shot" style={card2}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>The shot</h3>
        {onAsk && <button type="button" onClick={onAsk} style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.meta, fontWeight: 700, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>Ask Claude about the shot</button>}
      </div>
      <div>
        {row("what", "What", box("what", "One shot: what happens, how long, how many takes"))}
        {cam && row(null, "Camera", <span style={{ ...s.body, paddingTop: phone ? 0 : 8 }}>{cam}</span>)}
        {row("where", "Where", box("where", "e.g. the gym door"))}
        {row("wearing", "Wearing", box("wearing", "e.g. gym gear, TenPlus can in hand"))}
        {row(null, "Song", <span style={{ ...s.body, paddingTop: phone ? 0 : 8 }}>{snd ? <><b>{snd.name}</b>{snd.artist ? " · " + snd.artist : ""}. Play it out loud while you film.</> : <span style={{ color: C.text2 }}>No sound picked yet. Pick it on Line.</span>}</span>)}
        {row("start", "Which part of the song", box("start", "e.g. from 0:23, or the chorus"))}
        {row("hit", "The beat you hit", box("hit", "e.g. arms up on the drop"))}
      </div>
      {prop && (
        <div data-testid="ol-shot-proposal" style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: 12, display: "grid", gap: 8 }}>
          <span style={lbl}>Claude's version of the shot</span>
          <span style={s.body}>{prop.shots.map((x) => x?.text).filter(Boolean).join(" · ") || "—"}</span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button C={C} disabled={busy} style={btn} onClick={() => { if (window.confirm("Use Claude's version of the shot? Yours is kept, and Undo puts it back.")) decide("Claude's version is the shot", () => takeShotProposal(supabase, cardId, card)); }}>Use this</Button>
            <Button C={C} disabled={busy} style={btn} onClick={() => decide("Claude's version dismissed", () => dropShotProposal(supabase, cardId, card))}>Dismiss</Button>
          </span>
        </div>
      )}
      {!ol.no_line && (() => {
        const trial = liveHooks(plan.script);
        const copyText = async (t) => {
          try { await navigator.clipboard.writeText(t); setInfo("Line copied."); setTimeout(() => setInfo(""), 2500); }
          catch { setError("Could not copy. Select the line and copy it by hand."); }
        };
        const row = (label, text, testid, onCopy) => (
          <div key={label} data-testid={testid} style={{ background: C.inset, border: "1px solid " + C.border, borderRadius: R.box, padding: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {trial.length > 0 && <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>Hook {label}</span>}
            <span data-testid={label === "A" ? "olf-line" : undefined} style={{ flex: "1 1 200px", minWidth: 0, fontSize: FS.row, fontWeight: 800, color: text ? C.text : C.text2 }}>{text || "No line yet. Write it on Line."}</span>
            <Button C={C} disabled={!text} style={btn} onClick={onCopy}>Copy line</Button>
          </div>
        );
        return (
          <div style={{ display: "grid", gap: 8 }}>
            {trial.length > 0 && <p style={{ ...s.body, margin: 0, color: C.text2 }}>Film one take for each line. Claude makes a video for each.</p>}
            {row("A", line, "olf-line-row", copyLine)}
            {trial.map((h) => row(h.label, h.text, "olf-hook", () => copyText(h.text)))}
            {info && <span role="status" style={{ fontSize: FS.meta, fontWeight: 700, color: C.tealText }}>{info}</span>}
          </div>
        );
      })()}
    </section>
  );
  const frame = (
    <section data-testid="ol-frame" style={card2}>
      <h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>In the frame</h3>
      {boxes.map((b) => (
        <label key={b.key} style={{ display: "flex", gap: 10, alignItems: "center", minHeight: phone ? 44 : 32, fontSize: FS.body, color: C.text, cursor: "pointer" }}>
          <input type="checkbox" data-testid={"box-" + b.key} checked={b.on} onChange={(e) => tick(b.key, e.target.checked)} style={{ width: 18, height: 18, flex: "none" }} />{b.label}
        </label>
      ))}
      {fold("Cover photo", cover, "ol-cover")}
      {fold("Before you film", before, "ol-before")}
      {fold("For the edit", forEdit, "ol-for-edit")}
    </section>
  );
  const after = (
    <section id="cc-done-filming" data-testid="after-filming" style={{ ...card2, background: C.inset }}>
      <h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: FS.card, fontWeight: 600, color: C.text }}>After filming</h3>
      {built || hasCut ? (
        <div style={{ display: "grid", gap: 6 }}>
          <b style={{ fontSize: FS.body, color: C.tealText }}>✓ Sent to Claude{plan.build?.at ? " " + dayLabel(String(plan.build.at).slice(0, 10)) : ""} · {plan.build?.takes?.length || 0} clip{plan.build?.takes?.length === 1 ? "" : "s"}</b>
          {editJob && <EditState C={C} job={editJob} />}
          {hasCut && <span style={{ fontSize: FS.body, color: C.text2 }}>Your cut is on Approve.</span>}
        </div>
      ) : ol.filmed_at ? (
        <div style={{ display: "grid", gap: 8 }}>
          <b style={{ fontSize: FS.body, color: C.tealText }}>✓ Filmed in the app. Post it from there, then say it went out on Post.</b>
          <span><button type="button" onClick={cameraWay} disabled={busy} style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.body, fontWeight: 600, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>I'll upload a clip instead</button></span>
        </div>
      ) : (
        <>
          <p style={{ ...s.body, margin: 0, color: C.text2 }}>Claude lines your clip up to the song and puts the line on. You watch it once.</p>
          <UploadTakes C={C} supabase={supabase} phone={phone} cardId={cardId} />
          {locked ? <span><Button C={C} kind="primary" disabled={busy} style={btn} onClick={() => setPicking(true)}>Send the clip to Claude</Button></span>
            : <p style={{ ...s.body, margin: 0, color: C.text2 }}>Lock your line on Line first, then send the clip.</p>}
          <span><button type="button" data-testid="filmed-in-app" onClick={inApp} disabled={busy || !locked} style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.body, fontWeight: 600, textDecoration: "underline", cursor: locked ? "pointer" : "default", minHeight: phone ? 44 : undefined }}>I filmed it in the app instead</button></span>
        </>
      )}
      {takeCheck}
      {picking && <TakesPicker C={C} supabase={supabase} phone={phone} card={card} onClose={() => setPicking(false)} onApprove={send} />}
    </section>
  );
  return phone ? (
    <div style={{ display: "grid", gap: 14 }}>{shot}{frame}{after}{look}</div>
  ) : (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-start" }}>
        {look && <div style={{ flex: "1 1 220px", minWidth: 0, maxWidth: 320 }}>{look}</div>}
        <div style={{ flex: "3 1 460px", minWidth: 0 }}>{shot}</div>
        <div style={{ flex: "2 1 300px", minWidth: 0 }}>{frame}</div>
      </div>
      {after}
    </div>
  );
}

function ScriptFields({ C, card, phone, supabase, onPatched, setError, lbl, gap, locked = false, refs = [], beatOps = null, marks = null, onLive = null, openReq = null, slides = false, textPost = false, mode = "write", skipFirst = false, viewer }) {
  const reel = !textPost && !slides;
  const shoot = reel && mode === "shoot";
  const beats = scriptBeats(card).filter((b) => !skipFirst || b.index !== 0);
  const cardId = card.id;
  const lineKeys = beats.map((b) => String(b.index));
  const lines = useLiveFields({
    id: cardId, keys: lineKeys,
    stored: () => Object.fromEntries(beats.map((b) => [String(b.index), b.mine ?? ""])),
    save: async (k, v) => {
      const res = await saveScriptLine(supabase, cardId, Number(k), v, card);
      if (res?.error) setError(res.error.message || "Could not save the line"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const vals = lines.vals;
  const saved = lines.status;
  const signedMe = useMe(supabase);
  const me = viewer !== undefined ? viewer : signedMe;
  const [openHist, setOpenHist] = useState(null);
  const shotKeys = beats.map((b) => "b" + b.index);
  const shots = useLiveFields({
    id: cardId + ":broll", keys: shotKeys,
    stored: () => Object.fromEntries(beats.map((b) => ["b" + b.index, b.broll ?? ""])),
    save: async (k, v) => {
      const res = await saveBrollLine(supabase, cardId, Number(k.slice(1)), v, card, me);
      if (res?.error) setError(res.error.message || "Could not save the B-roll"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const shotsLocked = !!card.plan?.build?.at;
  const camKeys = beats.map((b) => "c" + b.index);
  const cams = useLiveFields({
    id: cardId + ":camera", keys: camKeys,
    stored: () => Object.fromEntries(beats.map((b) => ["c" + b.index, cameraOf(card, b.index).text])),
    save: async (k, v) => {
      const res = await saveHooks(supabase, cardId, (sc, by) => cameraPatch(sc, Number(k.slice(1)), v, by), card, me);
      if (res?.error) setError(res.error.message || "Could not save the camera line"); else onPatched?.(cardId, res.patch);
      return res;
    },
  });
  const camAtStart = useRef(null);
  if (!camAtStart.current) camAtStart.current = new Set(beats.filter((b) => cameraOf(card, b.index).text).map((b) => String(b.index)));
  const valsKey = JSON.stringify(vals);
  useEffect(() => { onLive?.(vals); }, [valsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showRef, setShowRef] = useState(() => { try { return localStorage.getItem("tenplus_cc_show_ref") === "on"; } catch { return false; } });
  const setShowRefPref = (on) => { setShowRef(on); try { localStorage.setItem("tenplus_cc_show_ref", on ? "on" : "off"); } catch {  } };
  const [showAll, setShowAll] = useState(() => { try { return localStorage.getItem("tenplus_cc_show_all") === "on"; } catch { return false; } });
  const setShowAllPref = (on) => { setShowAll(on); try { localStorage.setItem("tenplus_cc_show_all", on ? "on" : "off"); } catch {  } };
  const [picks, setPicks] = useState({});
  const brollAtStart = useRef(null);
  if (!brollAtStart.current) brollAtStart.current = new Set(beats.filter((b) => String(b.broll ?? "").trim()).map((b) => String(b.index)));
  const rvAt = card.plan?.script?.review?.at || null;
  const seenKey = "tenplus_cc_seen_review:" + cardId;
  const seenRead = () => { try { return localStorage.getItem(seenKey); } catch { return null; } };
  const [freshAt, setFreshAt] = useState(() => (rvAt && seenRead() !== rvAt ? rvAt : null));
  useEffect(() => {
    if (!rvAt || seenRead() === rvAt) return;
    setFreshAt(rvAt);
    try { localStorage.setItem(seenKey, rvAt); } catch {  }
  }, [rvAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openReq && openReq.beat != null) setPicks((p) => ({ ...p, [String(openReq.beat)]: [openReq.row] })); }, [openReq]);
  const ref = card.reference && typeof card.reference === "object" ? card.reference : {};
  const box = { width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 12, color: C.text, font: "inherit", fontSize: fieldFs(phone), padding: "10px 12px", outline: "none", resize: "vertical", minHeight: 76, lineHeight: 1.5 };
  if (!beats.length) return <div style={gap}>Claude is mapping the beats from the references. Your lines go here once they're in.</div>;
  const raw = Array.isArray(card.reference?.structure) ? card.reference.structure : [];
  const main = mainRef(card);
  const alsoOf = (b) => (main ? [] : Array.isArray(raw[b.index]?.also) ? raw[b.index].also.filter((x) => x && x.words) : []);
  const names = [main?.creator ? "Main · " + main.creator : (ref.creator || "Reference A"), ...refs.slice(1).map((r, i) => r.creator || "Reference " + String.fromCharCode(66 + i))];
  const rv = card.plan?.script?.review && typeof card.plan.script.review === "object" ? card.plan.script.review : {};
  const notes = rv.notes && typeof rv.notes === "object" ? rv.notes : {};
  const theirLines = rv.lines && typeof rv.lines === "object" ? rv.lines : {};
  const theirShots = rv.broll && typeof rv.broll === "object" ? rv.broll : {};
  const missingAt = Object.fromEntries((Array.isArray(rv.missing) ? rv.missing : []).filter((m) => m && typeof m === "object").map((m) => [String(m.index), m]));
  const check = lengthCheck(wordsIn(beats.map((b) => vals[String(b.index)] ?? "").join("\n")), wordRange(card.workspace?.rules));
  const said = (t, who) => <div style={{ fontSize: FS.body, color: C.text2, lineHeight: 1.5 }}>{who && <b style={{ color: C.text }}>{who}: </b>}{t}</div>;
  const toolsOps = beatOps;
  const chip = (on, tone) => ({
    font: "inherit", fontSize: FS.meta, fontWeight: 700, minHeight: chipH(phone), padding: phone ? "0 10px" : "0 12px", borderRadius: R.pill, cursor: "pointer",
    maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
    background: tone === "claude" ? (C.accTint || C.violetTint) : on ? C.card : C.inset,
    color: tone === "claude" ? (C.acc || C.violet) : C.text,
    border: "1px solid " + (on ? (tone === "claude" ? (C.acc || C.violet) : C.text2) : tone === "claude" ? (C.accLine || C.border) : C.border),
  });
  const short = (t, n = 30) => { const x = String(t || "").replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1).trimEnd() + "…" : x; };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {!locked && !shoot && !skipFirst && <LengthBar C={C} check={check} noSeconds={slides || textPost} />}
      {!shoot && beatsSource(card).stale && (
        <div role="status" style={{ background: C.inset, border: "1px solid " + (C.amber || C.border), borderRadius: 12, padding: "10px 12px", fontSize: FS.body, color: C.text, lineHeight: 1.5 }}>
          <b>These beats came from a different video</b> than your main reference{main?.creator ? " (" + main.creator + ")" : ""}. Ask Claude to re-map them from the main one. Your lines stay where they are.
        </div>
      )}
      {slides && beats.length > 0 && (
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: FS.meta, fontWeight: 600, color: C.text2, minHeight: btnH(phone), cursor: "pointer", justifySelf: "start" }}>
          <input type="checkbox" data-testid="show-all" checked={showAll} onChange={(e) => { setShowAllPref(e.target.checked); setPicks({}); }} style={{ width: 18, height: 18, accentColor: C.accSolid || C.violetDot }} />
          {slides ? "Show all photos and Claude's notes" : "Show all B-roll and Claude's notes"}
        </label>
      )}
      {!reel && beats.some((b) => b.words || alsoOf(b).length) && (
        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: FS.meta, fontWeight: 600, color: C.text2, minHeight: btnH(phone), cursor: "pointer", justifySelf: "start" }}>
          <input type="checkbox" checked={showRef} onChange={(e) => { setShowRefPref(e.target.checked); setPicks({}); }} style={{ width: 18, height: 18, accentColor: C.accSolid || C.violetDot }} />
          Open every reference line
        </label>
      )}
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
        {beats.map((b, bi) => {
          const k = String(b.index);
          const mineWords = wordsIn(vals[k] ?? "");
          const warns = beatWarnings(marks, b.n);
          const note = typeof notes[b.index] === "string" ? notes[b.index].trim() : "";
          const ask = !locked && missingAt[k]?.ask ? missingAt[k].ask : "";
          const version = !locked && typeof theirLines[k] === "string" && theirLines[k].trim() && theirLines[k].trim() !== String(vals[k] ?? "").trim() ? theirLines[k].trim() : "";
          const brollNow = String(shots.vals["b" + k] ?? "").trim();
          const brollIdea = !shotsLocked && typeof theirShots[k] === "string" && theirShots[k].trim() && theirShots[k].trim() !== brollNow ? theirShots[k].trim() : "";
          const talk = !textPost && !slides;
          const cam = cameraOf(card, b.index);
          const camNow = String(cams.vals["c" + k] ?? "").trim();
          const hasClaude = !!((talk ? "" : note) || ask || version);
          const hasRef = !!(b.words || alsoOf(b).length > 0);
          const nNotes = (note && !talk ? 1 : 0) + (ask ? 1 : 0);
          const auto = [
            ...(talk && (showAll || camAtStart.current.has(k)) ? ["camera"] : []),
            ...(hasClaude && (showAll || ask || (freshAt && freshAt === rvAt)) ? ["claude"] : []),
            ...(!textPost && (showAll || brollAtStart.current.has(k) || slides) ? ["broll"] : []),
            ...(hasRef && showRef ? ["ref"] : []),
          ];
          const open = picks[k] ?? auto;
          const isOpen = (row) => open.includes(row);
          const flip = (row) => setPicks((p) => { const cur = p[k] ?? auto; return { ...p, [k]: cur.includes(row) ? cur.filter((r) => r !== row) : [...cur, row] }; });
          const rowId = (row) => `cc-row-${row}-${b.index}`;
          const chipBtn = (row, label, tone, extra = {}) => (
            <button type="button" data-chip={row} aria-expanded={isOpen(row)} aria-controls={rowId(row)} onClick={() => flip(row)} style={chip(isOpen(row), tone)} {...extra}>{label}</button>
          );
          const rowBox = { display: "grid", gap: 8, borderTop: "1px dashed " + C.border, paddingTop: 10 };
          const brollField = (<>
                  <label htmlFor={"cc-b-" + b.index} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: FS.meta, fontWeight: 800, color: C.text2 }}>
                    {slides ? <span>Photo for this slide. <span style={{ fontWeight: 600 }}>Which photo, or what to shoot.</span></span>
                      : <span style={{ color: C.text }}>Extra B-roll · a separate shot (optional) <span style={{ fontWeight: 600, color: C.text2 }}>Filmed on its own, no talking. 1–2 s of it plays over this line while your voice keeps going.</span></span>}
                    {!shotsLocked && <SaveMark C={C} status={shots.status["b" + k]} onRetry={() => shots.retry("b" + k)} />}
                  </label>
                  {shotsLocked
                    ? <div style={{ fontSize: FS.row, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{shots.vals["b" + k] || "—"}</div>
                    : <GrowArea id={"cc-b-" + b.index} aria-label={(slides ? "Photo for slide " : "B-roll for beat ") + b.n + ", " + b.beat} rows={1} value={shots.vals["b" + k] ?? ""} placeholder={slides ? "Which photo, or what to shoot" : "Leave empty if this line is all you, to camera"}
                        autoCapitalize="sentences" spellCheck onChange={(e) => shots.set("b" + k, e.target.value)} onBlur={() => shots.flush("b" + k)}
                        style={{ ...box, fontSize: fieldFs(phone, FS.row), minHeight: 44 }} />}
                  {(() => {
                    const meta = brollMetaOf(card.plan?.script, k), hist = brollHistoryOf(card.plan?.script, k), line = editedLine(meta);
                    if (!line && !hist.length) return null;
                    const open = openHist === k;
                    return (
                      <div style={{ display: "grid", gap: 6 }}>
                        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: FS.meta, color: C.text2 }}>
                          {line && <span data-testid="broll-edited">{line}</span>}
                          {hist.length > 0 && <button type="button" onClick={() => setOpenHist(open ? null : k)} style={{ background: "none", border: 0, padding: 0, color: C.text2, fontSize: FS.meta, textDecoration: "underline", cursor: "pointer", minHeight: phone ? 44 : undefined }}>{open ? "Hide earlier versions" : `Earlier versions (${hist.length})`}</button>}
                        </div>
                        {open && (
                          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                            {hist.map((v, j) => (
                              <li key={j} style={{ background: C.inset, borderRadius: 10, padding: "8px 10px", display: "grid", gap: 4 }}>
                                <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>{versionLine(v)}</span>
                                <span style={{ fontSize: FS.body, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{v.text}</span>
                                {!shotsLocked && <span><Button C={C} style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => {
                                  const cur = String(shots.vals["b" + k] ?? "").trim();
                                  if (cur && !window.confirm(`Put this earlier version back for beat ${b.n}? What's there now is kept in the earlier versions.`)) return;
                                  shots.set("b" + k, v.text); shots.flush("b" + k); setOpenHist(null);
                                }}>Use this one</Button></span>}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    );
                  })()}
                  {brollIdea && (
                    <ClaudeVersion C={C} phone={phone} box={box} n={b.n} what={slides ? "photo" : "broll"} text={brollIdea} cardId={cardId} beat={"b" + k} mine={brollNow}
                      onUse={(t) => { shots.set("b" + k, t); shots.flush("b" + k); }} />
                  )}
          </>);
          if (reel) {
            const cellLbl = { fontSize: FS.meta, fontWeight: 800, color: C.text2, margin: 0 };
            const cell = (bg, children, extra = {}) => <div style={{ background: bg, borderRadius: R.control, padding: "10px 12px", display: "grid", gap: 6, alignContent: "start", minWidth: 0, ...extra }}>{children}</div>;
            const num = <span aria-hidden="true" style={{ flex: "0 0 28px", height: 28, borderRadius: "50%", background: C.accTint || C.violetTint, color: C.acc || C.violet, fontWeight: 800, fontSize: FS.meta, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{b.n}</span>;
            const head = (
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                {num}
                <h3 style={{ margin: 0, fontSize: FS.row, fontWeight: 800, color: C.text }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Beat {b.n}: </span>{b.beat}</h3>
                <span style={{ flex: 1 }} />
                {!shoot && mineWords > 0 && <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>{mineWords} words</span>}
                {!shoot && !locked && <SaveMark C={C} status={saved[b.index]} onRetry={() => lines.retry(k)} />}
                {!shoot && toolsOps?.move && beats.length > 1 && (() => {
                  const mini = { font: "inherit", fontSize: FS.row, fontWeight: 800, color: C.text2, background: "none", border: "1px solid " + C.border, borderRadius: R.control, minHeight: chipH(phone), minWidth: chipH(phone), padding: 0, cursor: "pointer", lineHeight: 1 };
                  const prev = beats[bi - 1], next = beats[bi + 1];
                  return (
                    <span role="group" aria-label={`Move or remove beat ${b.n}`} style={{ display: "inline-flex", gap: 4 }}>
                      <button type="button" data-testid="beat-up" style={{ ...mini, opacity: prev ? 1 : 0.35 }} disabled={toolsOps.busy || !prev} aria-label={`Move beat ${b.n} up`} title="Move up" onClick={() => prev && toolsOps.move(b.index, prev.index)}>↑</button>
                      <button type="button" data-testid="beat-down" style={{ ...mini, opacity: next ? 1 : 0.35 }} disabled={toolsOps.busy || !next} aria-label={`Move beat ${b.n} down`} title="Move down" onClick={() => next && toolsOps.move(b.index, next.index)}>↓</button>
                    </span>
                  );
                })()}
                {!shoot && toolsOps && chipBtn("tools", "⋯", "plain", { "aria-label": "Change or remove beat " + b.n, style: { ...chip(isOpen("tools"), "plain"), minWidth: chipH(phone), fontSize: FS.row, fontWeight: 800 } })}
              </div>
            );
            const liStyle = { background: C.card, border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 12 : "14px 16px", display: "grid", gap: 10, boxShadow: C.shadow };
            const cols = phone ? "minmax(0, 1fr)" : shoot ? "minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1fr)" : skipFirst ? "minmax(0, 0.85fr) minmax(0, 1.25fr)" : "minmax(0, 0.85fr) minmax(0, 1fr) minmax(0, 1.25fr)";
            if (shoot) {
              const hooks = !skipFirst && b.index === beats[0].index ? (Array.isArray(card.plan?.script?.hooks) ? card.plan.script.hooks.filter((h) => String(h?.text || "").trim()).length : 0) : 0;
              return (
                <li key={b.index} data-beat={b.index} data-shoot-line={b.index} style={liStyle}>
                  {head}
                  <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10 }}>
                    {cell(C.inset, <>
                      <p style={cellLbl}>Your line · said to camera</p>
                      <div style={{ fontSize: FS.row, fontWeight: 600, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{String(vals[k] ?? "").trim() || "—"}</div>
                      {hooks > 0 && <span style={{ fontSize: FS.meta, fontWeight: 700, color: C.text2 }}>+ {hooks} trial hook{hooks === 1 ? "" : "s"} to film, one take each</span>}
                    </>)}
                    {cell("transparent", <>
                      <label htmlFor={"cc-c-" + b.index} style={{ ...cellLbl, display: "flex", gap: 8, alignItems: "center", color: C.text }}>Camera while you say it {!shotsLocked && <SaveMark C={C} status={cams.status["c" + k]} onRetry={() => cams.retry("c" + k)} />}</label>
                      {shotsLocked
                        ? <div style={{ fontSize: FS.row, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{camNow || "—"}</div>
                        : <GrowArea id={"cc-c-" + b.index} aria-label={"Camera while you say line " + b.n} rows={1} value={cams.vals["c" + k] ?? ""} placeholder="Where you are, how it's framed, what you do" autoCapitalize="sentences" spellCheck
                            onChange={(e) => cams.set("c" + k, e.target.value)} onBlur={() => cams.flush("c" + k)} style={{ ...box, fontSize: fieldFs(phone, FS.row), minHeight: 44 }} />}
                      <span data-testid="camera-from" style={{ fontSize: FS.meta, color: C.text2 }}>{cam.from === "claude" ? "Claude's suggestion" : cam.from === "you" ? "Edited" + (cam.by === "hendra" ? " by Hendra" : cam.by === "dylan" ? " by Dylan" : "") : ""}</span>
                    </>, { padding: 0 })}
                    {cell("transparent", <div id={rowId("broll")} data-testid="beat-broll" style={{ display: "grid", gap: 6 }}>{brollField}</div>, { padding: 0 })}
                  </div>
                </li>
              );
            }
            const refWords = [...(b.words ? [{ t: b.words, who: names[0] }] : []), ...alsoOf(b).map((x) => ({ t: x.words, who: x.creator }))];
            return (
              <li key={b.index} data-beat={b.index} style={liStyle}>
                {head}
                {b.move && <div style={{ fontSize: FS.meta, color: C.text2, lineHeight: 1.5 }}>{blankParts(b.move).map((p, j) => p.blank ? <mark key={j} style={{ background: C.amberTint, color: C.amber, border: "1px solid " + C.amberLine, borderRadius: 6, padding: "0 4px" }}>{p.t}</mark> : <span key={j}>{p.t}</span>)}</div>}
                <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10 }}>
                  {cell(C.inset, <div data-testid="beat-ref" style={{ display: "grid", gap: 6 }}>
                    <p style={cellLbl}>Reference said</p>
                    {refWords.length ? refWords.map((x, j) => <div key={j}>{said(x.t, refWords.length > 1 ? x.who : null)}</div>) : <span style={{ fontSize: FS.body, color: C.text2 }}>—</span>}
                  </div>, phone ? { order: 3 } : {})}
                  {!skipFirst && cell(C.accTint || C.violetTint, <div data-testid="beat-claude" style={{ display: "grid", gap: 8 }}>
                    <p style={{ ...cellLbl, color: C.acc || C.violet }}>Claude suggests</p>
                    {ask && <div data-testid="beat-ask" style={{ fontSize: FS.body, lineHeight: 1.45, color: C.amber, fontWeight: 600 }}>Missing here · ask yourself: {ask}</div>}
                    {version
                      ? <ClaudeVersion C={C} phone={phone} box={box} n={b.n} what="line" text={version} cardId={cardId} beat={k} mine={String(vals[k] ?? "").trim()} onUse={(t) => { lines.set(k, t); lines.flush(k); }} />
                      : !ask && <span style={{ fontSize: FS.body, color: C.text2, lineHeight: 1.45 }}>{rv.at ? "Keeps your line as it is." : "Send your script to Claude and its version shows here."}</span>}
                  </div>, phone ? { order: 2 } : {})}
                  {cell("transparent", <>
                    <label htmlFor={"cc-s-" + b.index} style={{ ...cellLbl, color: C.text }}>{skipFirst ? "Your line" : "Your line · said to camera"}</label>
                    {locked
                      ? <div style={{ fontSize: FS.line, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{vals[k] || "—"}</div>
                      : <GrowArea id={"cc-s-" + b.index} aria-label={"Your line for beat " + b.n + ", " + b.beat} rows={2} value={vals[k] ?? ""} placeholder={phone ? "Type or tap the mic to talk" : "Your line"}
                          autoCapitalize="sentences" spellCheck onChange={(e) => lines.set(k, e.target.value)} onBlur={() => lines.flush(k)}
                          style={{ ...box, background: C.mode === "dark" ? C.inset : "#FFFFFF", fontSize: FS.line, minHeight: 64, fontWeight: 600 }} />}
                    {warns.map((w, j) => <div key={j} data-testid="beat-warn" style={{ fontSize: FS.meta, fontWeight: 600, color: C.amber, lineHeight: 1.45 }}>! {w}</div>)}
                    {!shoot && !slides && !textPost && <AltVersion C={C} phone={phone} box={box} card={card} index={b.index} supabase={supabase} onPatched={onPatched} setError={setError} me={me} built={shotsLocked} mine={String(vals[k] ?? "").trim()} />}
                  </>, { padding: 0, ...(phone ? { order: 1 } : {}) })}
                </div>
                {!skipFirst && b.index === beats[0].index && (
                  <TrialHooks C={C} phone={phone} box={box} card={card} supabase={supabase} onPatched={onPatched} setError={setError} me={me} locked={shotsLocked} canSwap={!locked}
                    mainText={String(vals[k] ?? "")} onMakeMain={(t) => { lines.set(k, t); lines.flush(k); }} />
                )}
                {toolsOps && isOpen("tools") && (
                  <div id={rowId("tools")} data-testid="beat-tools" style={rowBox}>
                    <BeatTools C={C} b={b} words={b.words} phone={phone} ops={toolsOps} noun="beat" />
                  </div>
                )}
              </li>
            );
          }
          return (
            <li key={b.index} data-beat={b.index} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: R.box, padding: phone ? 12 : "16px 18px", display: "flex", gap: phone ? 10 : 14, boxShadow: C.shadow }}>
              {}
              {!phone && <span aria-hidden="true" style={{ flex: "0 0 30px", height: 30, borderRadius: "50%", background: C.accTint || C.violetTint, color: C.acc || C.violet, fontWeight: 800, fontSize: FS.body, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{b.n}</span>}
              <div style={{ flex: "1 1 auto", minWidth: 0, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap" }}>
                  <h3 style={{ margin: 0, fontSize: FS.row, fontWeight: 800, color: C.text }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{textPost ? "Part" : slides ? "Slide" : "Beat"} {b.n}: </span>{phone && <span aria-hidden="true" style={{ display: "inline-flex", width: 26, height: 26, marginRight: 8, borderRadius: "50%", background: C.accTint || C.violetTint, color: C.acc || C.violet, fontSize: FS.meta, alignItems: "center", justifyContent: "center", verticalAlign: "1px" }}>{b.n}</span>}{b.beat}</h3>
                  <span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
                    {mineWords > 0 && <span style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>{mineWords} words</span>}
                    {!locked && <SaveMark C={C} status={saved[b.index]} onRetry={() => lines.retry(k)} />}
                    {}
                    {toolsOps?.move && beats.length > 1 && (() => {
                      const noun = textPost ? "part" : slides ? "slide" : "beat";
                      const mini = { font: "inherit", fontSize: FS.row, fontWeight: 800, color: C.text2, background: "none", border: "1px solid " + C.border, borderRadius: R.control, minHeight: chipH(phone), minWidth: chipH(phone), padding: 0, cursor: "pointer", lineHeight: 1 };
                      const prev = beats[bi - 1], next = beats[bi + 1];
                      return (
                        <span role="group" aria-label={`Move or remove ${noun} ${b.n}`} style={{ display: "inline-flex", gap: 4 }}>
                          <button type="button" data-testid="beat-up" style={{ ...mini, opacity: prev ? 1 : 0.35 }} disabled={toolsOps.busy || !prev} aria-label={`Move ${noun} ${b.n} up`} title="Move up"
                            onClick={() => prev && toolsOps.move(b.index, prev.index)}>↑</button>
                          <button type="button" data-testid="beat-down" style={{ ...mini, opacity: next ? 1 : 0.35 }} disabled={toolsOps.busy || !next} aria-label={`Move ${noun} ${b.n} down`} title="Move down"
                            onClick={() => next && toolsOps.move(b.index, next.index)}>↓</button>
                          {slides && <button type="button" data-testid="slide-remove" style={mini} disabled={toolsOps.busy} aria-label={`Remove slide ${b.n}`} title="Remove this slide"
                            onClick={() => { if (window.confirm(`Remove slide ${b.n} · ${b.beat}? Its words and photo go too.`)) toolsOps.run(b.index, null); }}>✕</button>}
                        </span>
                      );
                    })()}
                  </span>
                </div>
                {b.move && <div style={{ fontSize: FS.meta, color: C.text2, lineHeight: 1.5 }}>{blankParts(b.move).map((p, j) => p.blank ? <mark key={j} style={{ background: C.amberTint, color: C.amber, border: "1px solid " + C.amberLine, borderRadius: 6, padding: "0 4px" }}>{p.t}</mark> : <span key={j}>{p.t}</span>)}</div>}
                {textPost && b.question && <div data-testid="part-ask" style={{ fontSize: FS.body, color: C.text, lineHeight: 1.5 }}><b>Ask yourself:</b> {b.question}</div>}
                <span style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>{textPost ? "Your words" : slides ? "Words on the slide" : "Your line · said to camera"}</span>
                {slides && !locked && <span data-testid="slide-words-hint" style={{ fontSize: FS.meta, color: C.text2 }}>First line: the headline. Next line: the small line under it (optional).</span>}
                {locked
                  ? <div style={{ fontSize: FS.line, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{vals[k] || "—"}</div>
                  : <GrowArea id={"cc-s-" + b.index} aria-label={(textPost ? "Your words for part " : slides ? "Words on slide " : "Your line for beat ") + b.n + ", " + b.beat} rows={2} value={vals[k] ?? ""} placeholder={slides ? "The headline\nThe small line under it" : textPost ? "Your words" : phone ? "Type or tap the mic to talk" : "Your line"}
                      autoCapitalize="sentences" spellCheck onChange={(e) => lines.set(k, e.target.value)} onBlur={() => lines.flush(k)}
                      style={{ ...box, background: C.mode === "dark" ? C.inset : "#FFFFFF", fontSize: FS.line, minHeight: 64 }} />}
                {warns.map((w, j) => <div key={j} data-testid="beat-warn" style={{ fontSize: FS.meta, fontWeight: 600, color: C.amber, lineHeight: 1.45 }}>! {w}</div>)}
                {!shoot && !slides && !textPost && <AltVersion C={C} phone={phone} box={box} card={card} index={b.index} supabase={supabase} onPatched={onPatched} setError={setError} me={me} built={shotsLocked} mine={String(vals[k] ?? "").trim()} />}
                {!textPost && !slides && !skipFirst && b.index === beats[0].index && (
                  <TrialHooks C={C} phone={phone} box={box} card={card} supabase={supabase} onPatched={onPatched} setError={setError} me={me} locked={shotsLocked} canSwap={!locked}
                    mainText={String(vals[k] ?? "")} onMakeMain={(t) => { lines.set(k, t); lines.flush(k); }} />
                )}
                <div role="group" aria-label={(textPost ? "More for part " : "More for beat ") + b.n} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {textPost ? null : slides
                    ? chipBtn("broll", brollNow ? "Photo · " + short(brollNow) : brollIdea ? "Photo · Claude's idea" : "Photo · none", "plain", { "aria-label": "Photo for slide " + b.n + (brollNow ? ": " + short(brollNow, 60) : brollIdea ? ": Claude has an idea" : ": none") })
                    : <>
                      {chipBtn("camera", camNow ? "Camera · " + short(camNow) : "Camera · not set", "plain", { "aria-label": "Camera while you say line " + b.n + (camNow ? ": " + short(camNow, 60) : ": not set") })}
                      {chipBtn("broll", brollNow ? "Extra B-roll · " + short(brollNow) : brollIdea ? "Extra B-roll · Claude's idea" : "Extra B-roll · none", "plain", { "aria-label": "Extra B-roll for beat " + b.n + (brollNow ? ": " + short(brollNow, 60) : brollIdea ? ": Claude has an idea" : ": none") })}
                    </>}
                  {hasClaude && chipBtn("claude", nNotes ? `Claude · ${nNotes} note${nNotes === 1 ? "" : "s"}` : "Claude's version", "claude")}
                  {hasRef && chipBtn("ref", "Reference", "plain")}
                  {toolsOps && chipBtn("tools", "⋯", "plain", { "aria-label": (textPost ? "Change or remove part " : slides ? "Change or remove slide " : "Change or remove beat ") + b.n, style: { ...chip(isOpen("tools"), "plain"), minWidth: chipH(phone), fontSize: FS.row, fontWeight: 800 } })}
                </div>
                {talk && isOpen("camera") && (
                  <div id={rowId("camera")} data-testid="beat-camera" style={{ ...rowBox, borderLeft: "3px solid " + C.text, paddingLeft: 10 }}>
                    <label htmlFor={"cc-c-" + b.index} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: FS.meta, fontWeight: 800, color: C.text }}>
                      <span>Camera · while you say this line <span style={{ fontWeight: 600, color: C.text2 }}>Where you are, how it's framed, what you do as you talk.</span></span>
                      {!shotsLocked && <SaveMark C={C} status={cams.status["c" + k]} onRetry={() => cams.retry("c" + k)} />}
                    </label>
                    {shotsLocked
                      ? <div style={{ fontSize: FS.row, color: C.text, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{camNow || "—"}</div>
                      : <GrowArea id={"cc-c-" + b.index} aria-label={"Camera while you say line " + b.n} rows={1} value={cams.vals["c" + k] ?? ""} placeholder="e.g. Kitchen, can in hand, walk into frame" autoCapitalize="sentences" spellCheck
                          onChange={(e) => cams.set("c" + k, e.target.value)} onBlur={() => cams.flush("c" + k)} style={{ ...box, fontSize: fieldFs(phone, FS.row), minHeight: 44 }} />}
                    <span data-testid="camera-from" style={{ fontSize: FS.meta, color: C.text2 }}>{cam.from === "claude" ? "Claude's suggestion · change it if you like" : cam.from === "you" ? "Edited" + (cam.by === "hendra" ? " by Hendra" : cam.by === "dylan" ? " by Dylan" : "") : ""}</span>
                  </div>
                )}
                {hasClaude && isOpen("claude") && (
                  <div id={rowId("claude")} data-testid="beat-claude" style={rowBox}>
                    {note && !talk && <div data-testid="beat-note" style={{ display: "flex", gap: 8, fontSize: FS.body, lineHeight: 1.45, color: C.text, background: C.accTint || C.violetTint, borderRadius: R.control, padding: "8px 10px" }}><b style={{ color: C.acc || C.violet, whiteSpace: "nowrap" }}>Claude's note</b><span>{note}</span></div>}
                    {ask && <div data-testid="beat-ask" style={{ fontSize: FS.body, lineHeight: 1.45, color: C.amber, fontWeight: 600 }}>Missing here · ask yourself: {ask}</div>}
                    {version && (
                      <ClaudeVersion C={C} phone={phone} box={box} n={b.n} what={textPost ? "part" : slides ? "words" : "line"} text={version} cardId={cardId} beat={k} mine={String(vals[k] ?? "").trim()}
                        onUse={(t) => { lines.set(k, t); lines.flush(k); }} />
                    )}
                  </div>
                )}
                {!textPost && isOpen("broll") && <div id={rowId("broll")} data-testid="beat-broll" style={slides ? rowBox : { ...rowBox, borderLeft: "3px dashed " + C.text2, paddingLeft: 10 }}>
                  {brollField}
                </div>}
                {hasRef && isOpen("ref") && (
                  <div id={rowId("ref")} data-testid="beat-ref" style={{ ...rowBox, gap: 4 }}>
                    {b.words && said(b.words, textPost ? (names[0] ? names[0] + " · their opening line" : "Their opening line") : names[0])}
                    {alsoOf(b).map((x, j) => <div key={j}>{said(x.words, x.creator)}</div>)}
                  </div>
                )}
                {toolsOps && isOpen("tools") && (
                  <div id={rowId("tools")} data-testid="beat-tools" style={rowBox}>
                    <BeatTools C={C} b={b} words={b.words} phone={phone} ops={toolsOps} noun={textPost ? "part" : "beat"} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function BrollGaps({ C, card, phone, supabase, onPatched, setError }) {
  const [gone, setGone] = useState(() => new Set());
  const gaps = openGaps(card).filter((g) => !gone.has(gapKey(g)));
  if (!gaps.length) return null;
  const drop = async (g) => {
    const k = gapKey(g);
    setGone((s) => new Set(s).add(k));
    const res = await dismissBrollGap(supabase, card.id, g, card);
    if (res?.error) { setGone((s) => { const n = new Set(s); n.delete(k); return n; }); setError?.(res.error.message || "Could not remove it"); }
    else if (res?.patch) onPatched?.(card.id, res.patch);
  };
  const x = btnH(phone);
  return (
    <div data-testid="broll-gaps" role="note" style={{ background: C.amberTint || C.inset, border: "1px solid " + (C.amberLine || C.border), borderRadius: R.box, padding: "4px 4px 4px 14px", display: "grid" }}>
      {gaps.map((g) => (
        <div key={gapKey(g)} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: x }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: FS.body, color: C.amber, lineHeight: 1.4, padding: "6px 0" }}>{gapText(g)}</span>
          <button aria-label={`Dismiss: no clip for line ${g.n}`} title="Dismiss" onClick={() => drop(g)}
            style={{ border: "none", background: "transparent", color: C.amber, font: "inherit", fontSize: FS.row, fontWeight: 700, width: x, height: x, borderRadius: R.control, cursor: "pointer", flex: "none" }}>✕</button>
        </div>
      ))}
    </div>
  );
}
