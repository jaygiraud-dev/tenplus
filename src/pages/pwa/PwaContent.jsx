import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, Flag, Row, Skeleton, Dot, DISPLAY } from "../../components/ui";
import MoreInfo from "../../components/MoreInfo";
import ContentCardPage from "../../components/marketing/ContentCardPage";
import ContentShoot from "../../components/marketing/ContentShoot";
import ContentPlan from "../../components/marketing/ContentPlan";
import ContentIdeas from "../../components/marketing/ContentIdeas";
import { needsApproval } from "../../lib/contentIdeas";
import { imageOf, shootPlan, shownDateInfo } from "../../lib/contentView";
import { Sheet, Screen, Toast, field, TAP } from "./kit";
import { uploadBroll } from "../../lib/brollUpload";
import { FOLDER_SETTING, isUploadable } from "../../lib/footage";
import { contentSummary, flagsOf, destinationsText, needsYouText, moveOf } from "../../lib/contentCards";
import { SPACES, readSpace, writeSpace, cardsIn, ideaIsJoes, withoutHendra } from "../../lib/contentSpaces";
import { TYPES, ofType, readType, writeType, emptyText } from "../../lib/contentTypes";
import LinkedInPostPicker from "../../components/marketing/LinkedInPostPicker";
import { loadContent, loadWeekRow, createTextPost, addReference, undo, readRefDraft, writeRefDraft, markAllWentOut, restoreDeleted } from "../../lib/contentData";

const dayText = (v) => { const t = Date.parse(v); return Number.isNaN(t) ? "" : new Date(v.length === 10 ? v + "T12:00:00" : v).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); };

export default function PwaContent({ C, supabase, active, refreshSignal, me }) {
  const [allCards, setCards] = useState(null);
  const store = typeof window !== "undefined" ? window.localStorage : null;
  const [space, setSpaceRaw] = useState(() => readSpace(store, me));
  useEffect(() => { setSpaceRaw(readSpace(store, me)); }, [me]);   // eslint-disable-line react-hooks/exhaustive-deps
  const setSpace = (v) => { setSpaceRaw(v); writeSpace(store, me, v); };
  const cards = useMemo(() => (allCards ? cardsIn(allCards, space) : null), [allCards, space]);
  const [type, setTypeRaw] = useState(() => readType(store, me));
  useEffect(() => { setTypeRaw(readType(store, me)); }, [me]);   // eslint-disable-line react-hooks/exhaustive-deps
  const setType = (v) => { setTypeRaw(v); writeType(store, me, v); };
  const listed = useMemo(() => (cards ? ofType(cards, type) : null), [cards, type]);
  const [cadence, setCadence] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);
  const [fold, setFold] = useState({});
  const draft0 = useMemo(() => readRefDraft(store), []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [adding, setAdding] = useState(!!draft0);
  const [link, setLink] = useState(draft0?.link || "");
  const [note, setNote] = useState(draft0?.note || "");
  const [saving, setSaving] = useState(false);
  const [refErr, setRefErr] = useState("");
  const [toast, setToast] = useState(null);
  const [shooting, setShooting] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [ideas, setIdeas] = useState(false);
  const [addingIdea, setAddingIdea] = useState(false);
  const [pickingLi, setPickingLi] = useState(false);
  const [liBusy, setLiBusy] = useState(false);
  const [liErr, setLiErr] = useState("");
  const [weekRow, setWeekRow] = useState(null);
  const timer = useRef(null);
  const brollInput = useRef(null);
  const [uploads, setUploads] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [brollFolder, setBrollFolder] = useState(null);
  const pickBroll = async () => {
    try {
      const { data } = await supabase.from("settings").select("value").eq("key", FOLDER_SETTING).maybeSingle();
      const f = data?.value ? JSON.parse(data.value) : null;
      if (!f?.id) { flash("Pick the B-roll folder first: Content › Library on the desktop"); return; }
      setBrollFolder(f.name || null);
    } catch {  }
    brollInput.current?.click();
  };
  const runBroll = async (files, at = null) => {
    setUploading(true);
    for (let k = 0; k < files.length; k++) {
      const i = at ?? k;
      const set = (patch) => setUploads((p) => p.map((u, j) => (j === i ? { ...u, ...patch } : u)));
      set({ state: "sending", pct: 0, error: null });
      try {
        const out = await uploadBroll(files[k], (pct) => set({ pct }));
        if (out.folder) setBrollFolder(out.folder);
        set({ state: out.existing ? "existing" : "done", pct: 1 });
      } catch (e) { set({ state: "failed", error: e.message || "Not sent" }); }
    }
    setUploading(false);
  };
  const startBroll = (list) => {
    const files = [...(list || [])].filter(isUploadable);
    if (!files.length) { if (list?.length) flash("Only videos and photos go to B-roll"); return; }
    setUploads(files.map((file) => ({ name: file.name, file, pct: 0, state: "waiting", error: null })));
    runBroll(files);
  };

  const load = useCallback(async () => {
    const r = await loadContent(supabase);
    if (r.error) setError(r.error.message || "Could not load");
    else setError("");
    setCards(r.cards); setCadence(r.cadence);
    loadWeekRow(supabase).then(setWeekRow);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (active) load(); }, [active]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (refreshSignal) load(); }, [refreshSignal]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), []);

  const sum = useMemo(() => (listed ? contentSummary(listed, new Date(), cadence) : null), [listed, cadence]);
  const patchLocal = (id, patch) => setCards((p) => p.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const makeLinkedIn = async (templateId) => {
    if (liBusy) return;
    setLiBusy(true); setLiErr("");
    const res = await createTextPost(supabase, templateId);
    setLiBusy(false);
    if (res.error) { setLiErr(res.error.message || "Could not make the post. Try again."); return; }
    setCards((p) => ((p || []).some((x) => x.id === res.card.id) ? p : [{ ...res.card, versions: [] }, ...(p || [])]));
    setPickingLi(false); setOpenId(res.card.id);
  };
  const flash = (msg, action) => { clearTimeout(timer.current); setToast({ msg, action, k: Date.now() }); timer.current = setTimeout(() => setToast(null), action ? 10000 : 3500); };

  const deleted = (c, snap) => {
    setOpenId(null); setCards((p) => (p || []).filter((x) => x.id !== c.id));
    flash(`${c.title || "Card"} deleted`, { label: "Undo", run: async () => {
      setToast(null);
      const res = await restoreDeleted(supabase, snap);
      if (res.error) { flash("Could not bring it back"); return; }
      load();
    } });
  };
  const decided = ({ label, id, prev, patch }) => {
    patchLocal(id, patch); setOpenId(null);
    flash(label, { label: "Undo", run: async () => { setToast(null); patchLocal(id, prev); await undo(supabase, id, prev); load(); } });
  };
  const wentOut = async (c) => {
    const res = await markAllWentOut(supabase, c.id, c);
    if (res.error) { flash("Could not save — try again"); return; }
    decided({ label: `${c.title || "Post"} marked posted`, id: c.id, prev: res.prev, patch: res.patch });
  };
  useEffect(() => { writeRefDraft(store, link, note); }, [link, note]);   // eslint-disable-line react-hooks/exhaustive-deps
  const saveRef = async () => {
    const l = link.trim();
    if (!l || saving) return;
    setSaving(true); setRefErr("");
    const r = await addReference(supabase, l, note, { hendra: ideaIsJoes(space, me), by: me });
    setSaving(false);
    if (r.error) { setRefErr("Not saved: " + (r.error.message || "try again") + ". Your link is still here."); return; }
    setLink(""); setNote(""); writeRefDraft(store, "", ""); setAdding(false);
    flash(r.refError ? "Reference saved as an Idea card" : "Reference saved · Claude will study it");
    load();
  };
  const closeAdd = () => { if (link.trim()) saveRef(); else { setAdding(false); setRefErr(""); writeRefDraft(store, "", ""); setNote(""); } };
  const paste = async () => {
    try { const t = (await navigator.clipboard.readText()).trim(); if (t) setLink(t); } catch { setRefErr("Couldn't read the clipboard. Tap the box and paste."); }
  };

  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
  const shoot = useMemo(() => (listed ? shootPlan(listed, today) : null), [listed, today]);
  const open = cards && openId ? cards.find((c) => c.id === openId) : null;
  const muted = { fontSize: 12.5, color: C.text2 };
  const foldRow = (key, label, list, extra) => {
    const isOpen = fold[key] ?? (sum.yours.length === 0);
    return (
      <div style={{ marginTop: 10 }}>
        <button onClick={() => setFold((f) => ({ ...f, [key]: !isOpen }))} aria-expanded={isOpen}
          style={{ width: "100%", minHeight: TAP, display: "flex", alignItems: "center", gap: 8, textAlign: "left", background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 14px", font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer" }}>
          <span>{isOpen ? "▾" : "▸"}</span>{key === "going" && <Dot color={C.tealDot} />}
          <span style={{ flex: 1 }}>{label} · {list.length}</span>{extra}
        </button>
        {isOpen && list.map((c) => {
          const m = sum.moves.get(c.id);
          return <button key={c.id} onClick={() => setOpenId(c.id)} style={{ display: "block", width: "100%", minHeight: TAP, textAlign: "left", background: "none", border: "none", font: "inherit", padding: "8px 6px 8px 34px", fontSize: 14, color: C.text, cursor: "pointer" }}>{c.title || "Untitled"}<span style={muted}> · {m.stuck ? "stuck" : m.move}{shownDateInfo(c).day ? " · " + dayText(shownDateInfo(c).day) : ""}</span></button>;
        })}
      </div>
    );
  };

  return (
    <div style={{ padding: "6px 2px 24px" }}>
      {}
      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 14px" }}>
        <h1 style={{ flex: 1, fontFamily: DISPLAY, fontSize: 24, fontWeight: 600, color: C.text, margin: 0 }}>{sum ? needsYouText(sum.yours.length) : "Content"}</h1>
        <button onClick={pickBroll} aria-label="Upload B-roll to Drive" style={{ minHeight: TAP, padding: "0 14px", borderRadius: 12, background: C.card, border: `1px solid ${C.border}`, color: C.text, font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer", flex: "none" }}>↑ B-roll</button>
        <button onClick={() => setAdding(true)} aria-label="Add a reference" style={{ minHeight: TAP, padding: "0 14px", borderRadius: 12, background: C.roseFill, border: "none", color: "#fff", font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer", flex: "none" }}>+ Ref</button>
        <input ref={brollInput} type="file" accept="video/*,image/*" multiple hidden onChange={(e) => { startBroll(e.target.files); e.target.value = ""; }} />
      </div>
      {type !== "linkedin" && <button onClick={() => { setLiErr(""); setPickingLi(true); }} style={{ width: "100%", minHeight: TAP, margin: "0 0 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.border}`, color: C.text, font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>+ LinkedIn post</button>}
      {uploads.length > 0 && (
        <Sheet C={C} title="B-roll to Drive" onClose={() => { if (!uploading) setUploads([]); }}>
          <div style={{ fontSize: 14, color: C.text2, marginBottom: 10 }}>{uploading ? `Into ${brollFolder || "the B-roll folder"}. Keep this screen open until it's done.` : `Done. It's in ${brollFolder || "the B-roll folder"} and on Content › Library.`}</div>
          {uploads.map((u, i) => (
            <div key={i} style={{ padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: u.state === "failed" ? C.rose : u.state === "done" || u.state === "existing" ? C.tealText || C.teal : C.text2 }}>{u.state === "existing" ? "✓ Already in your Library" : u.state === "done" ? "✓ In Drive" : u.state === "failed" ? "Not sent" : u.state === "waiting" ? "Waiting" : `${Math.round(u.pct * 100)}%`}</span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: C.inset, marginTop: 6, overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.round((u.state === "done" || u.state === "existing" ? 1 : u.pct) * 100)}%`, background: u.state === "failed" ? C.rose : C.accSolid || C.text, transition: "width 200ms" }} /></div>
              {u.state === "failed" && <div style={{ fontSize: 13, color: C.rose, marginTop: 4 }}>{u.error}{!uploading && <button onClick={() => runBroll([u.file], i)} style={{ marginLeft: 8, font: "inherit", fontSize: 13, fontWeight: 700, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>Retry</button>}</div>}
            </div>
          ))}
        </Sheet>
      )}
      <div role="group" aria-label="Showing" style={{ display: "flex", gap: 6, margin: "0 2px 12px", flexWrap: "wrap" }}>
        {SPACES.map((o) => (
          <button key={o.value} onClick={() => setSpace(o.value)} aria-pressed={space === o.value}
            style={{ minHeight: TAP, padding: "0 12px", borderRadius: 999, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer",
              border: `1px solid ${C.border}`, background: space === o.value ? C.text : C.card, color: space === o.value ? C.bg : C.text }}>{o.label}</button>
        ))}
      </div>
      <div role="group" aria-label="Type" style={{ display: "flex", gap: 6, margin: "0 2px 12px", flexWrap: "wrap" }}>
        <span aria-hidden="true" style={{ alignSelf: "center", fontSize: 12.5, fontWeight: 700, color: C.text2, marginRight: 2 }}>Type</span>
        {TYPES.map((o) => (
          <button key={o.value} onClick={() => setType(o.value)} aria-pressed={type === o.value}
            style={{ minHeight: TAP, padding: "0 12px", borderRadius: 999, font: "inherit", fontSize: 13.5, fontWeight: 700, cursor: "pointer",
              border: `1px solid ${C.border}`, background: type === o.value ? C.text : C.card, color: type === o.value ? C.bg : C.text }}>{o.label}</button>
        ))}
      </div>
      {type === "linkedin" && <button onClick={() => { setLiErr(""); setPickingLi(true); }} style={{ width: "100%", minHeight: TAP, margin: "0 0 12px", borderRadius: 12, background: C.card, border: `1px solid ${C.border}`, color: C.text, font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>+ LinkedIn post</button>}
      {listed && type !== "all" && listed.length === 0 && <div data-testid="type-empty" style={{ margin: "0 2px 12px", fontSize: 14.5, color: C.text2 }}>{emptyText(type)}.</div>}
      {!sum ? <Skeleton C={C} rows={4} /> : (
        <>
          {error && <Flag C={C} tone="amber" onDismiss={() => setError("")} style={{ marginBottom: 10 }}>{error}</Flag>}
          {sum.yours.map((c) => {
            const m = moveOf(c), img = imageOf(c), fl = flagsOf(c)[0];
            return (
              <div key={c.id} style={{ marginBottom: 12 }}>
                <Card C={C} flush>
                  <div style={{ padding: 14 }}>
                    <div onClick={() => setOpenId(c.id)} style={{ display: "flex", gap: 12, cursor: "pointer" }}>
                      {img ? <img src={img} alt="" style={{ width: 56, height: 100, objectFit: "cover", borderRadius: 8, flex: "none" }} />
                        : <div aria-hidden="true" style={{ width: 56, height: 100, borderRadius: 8, background: C.inset, border: "1px solid " + C.border, flex: "none" }} />}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{c.title || "Untitled"}</div>
                        <div style={muted}>{destinationsText(c)}</div>
                        {shownDateInfo(c).day && <div style={muted}>{{ posted: "Posted", scheduled: "Going out", target: "Target" }[shownDateInfo(c).kind]} {dayText(shownDateInfo(c).day)}</div>}
                      </div>
                    </div>
                    {fl && <Flag C={C} tone="amber" style={{ marginTop: 10 }}>⚑ {fl.text}</Flag>}
                    {m.move === "Did it go out?" ? (
                      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                        <button onClick={() => wentOut(c)} style={{ flex: 2, minHeight: TAP, border: "none", borderRadius: 12, background: C.roseFill, color: "#fff", font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>✓ Yes, it went out</button>
                        <button onClick={() => setOpenId(c.id)} style={{ flex: 1, minHeight: TAP, borderRadius: 12, background: "transparent", border: "1px solid " + C.border, color: C.text, font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>No ›</button>
                      </div>
                    ) : <button onClick={() => setOpenId(c.id)} style={{ width: "100%", minHeight: TAP, marginTop: 12, border: "none", borderRadius: 12, background: C.roseFill, color: "#fff", font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>{m.move} ›</button>}
                  </div>
                </Card>
              </div>
            );
          })}
          {shoot && (
            <button onClick={() => setShooting(true)} style={{ width: "100%", minHeight: TAP, display: "flex", alignItems: "center", gap: 8, textAlign: "left", background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 14px", font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", marginTop: 10 }}>
              <span>🎬</span><span style={{ flex: 1 }}>To do · this week {shoot.thisWeek} · next {shoot.nextWeek}</span>
              {shoot.questions > 0 && <span style={{ fontSize: 12.5, color: C.amber, fontWeight: 700 }}>{shoot.questions} question{shoot.questions === 1 ? "" : "s"} first</span>}
              <span style={{ color: C.text2 }}>›</span>
            </button>
          )}
          <button onClick={() => setIdeas(true)} style={{ width: "100%", minHeight: TAP, display: "flex", alignItems: "center", gap: 8, textAlign: "left", background: C.card, border: "1px solid " + (listed.some(needsApproval) ? C.roseFill : C.border), borderRadius: 12, padding: "0 14px", font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", marginTop: 10 }}>
            <span>💡</span><span style={{ flex: 1 }}>Ideas waiting for your yes · {listed.filter(needsApproval).length}</span><span style={{ color: C.text2 }}>›</span>
          </button>
          <button onClick={() => setPlanning(true)} style={{ width: "100%", minHeight: TAP, display: "flex", alignItems: "center", gap: 8, textAlign: "left", background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 14px", font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", marginTop: 10 }}>
            <span>📋</span><span style={{ flex: 1 }}>The plan</span><span style={{ color: C.text2 }}>›</span>
          </button>
          {foldRow("claude", "With Claude", sum.claude, sum.stuck.length ? <span style={{ fontSize: 12.5, color: C.amber, fontWeight: 700 }}>({sum.stuck.length} stuck)</span> : null)}
          {foldRow("going", "Going out in 7 days", sum.going)}
        </>
      )}
      {shooting && !open && (
        <Screen C={C} title="To do: this week and next" onBack={() => setShooting(false)}>
          <ContentShoot C={C} supabase={supabase} cards={listed} today={today} onOpen={(c) => setOpenId(c.id)} onPatched={patchLocal} notify={flash} phone />
        </Screen>
      )}
      {ideas && !open && (
        <Screen C={C} title="Ideas" onBack={() => setIdeas(false)}>
          <button onClick={() => setAddingIdea(true)} style={{ width: "100%", minHeight: TAP, border: "none", borderRadius: 12, background: C.roseFill, color: "#fff", font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer", marginBottom: 12 }}>+ Idea</button>
          <ContentIdeas C={C} supabase={supabase} cards={listed} slotCards={cards} person={me || "amber"} hendraSpace={space === "hendra"} hendraIdeas={ideaIsJoes(space, me)} weekRow={weekRow} today={today} phone onOpen={(c) => setOpenId(c.id)} onDecided={({ label, id, prev, patch }) => { patchLocal(id, patch); flash(label, { label: "Undo", run: async () => { setToast(null); patchLocal(id, prev); await undo(supabase, id, prev); load(); } }); }} onPatched={patchLocal} notify={flash}
            adding={addingIdea} setAdding={setAddingIdea} onAdded={(card) => card && setCards((p) => (p.some((x) => x.id === card.id) ? p : [{ ...card, versions: [] }, ...p]))} />
        </Screen>
      )}
      {planning && !open && (
        <Screen C={C} title="The plan" onBack={() => setPlanning(false)}>
          <ContentPlan C={C} supabase={supabase} phone cards={withoutHendra(cards || [])} onOpen={(it) => { setPlanning(false); setOpenId(it.id); }} />
        </Screen>
      )}
      {open && <ContentCardPage C={C} card={open} phone supabase={supabase} onClose={() => setOpenId(null)} onDecided={decided} onPatched={patchLocal} onDeleted={deleted} />}
      {adding && (
        <Sheet C={C} title="Save a reference" onClose={closeAdd}>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input value={link} onChange={(e) => { setLink(e.target.value); setRefErr(""); }} aria-label="Paste the link" placeholder="Paste the link" inputMode="url" autoCapitalize="none" style={{ ...field(C), flex: 1, minWidth: 0 }} />
            {!link && <button onClick={paste} style={{ minHeight: TAP, padding: "0 14px", borderRadius: 12, background: C.inset, border: "1px solid " + C.border, color: C.text, font: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer", flex: "none" }}>Paste</button>}
          </div>
          <input value={note} onChange={(e) => setNote(e.target.value)} aria-label="What you like about it" placeholder="What you like about it (optional)" style={{ ...field(C), marginBottom: 10 }} />
          {refErr && <Flag C={C} tone="rose" style={{ marginBottom: 10 }}>{refErr}</Flag>}
          <button onClick={saveRef} disabled={!link.trim() || saving} style={{ width: "100%", minHeight: TAP, border: "none", borderRadius: 12, background: link.trim() ? C.roseFill : C.inset, color: link.trim() ? "#fff" : C.text2, font: "inherit", fontSize: 15, fontWeight: 700, cursor: link.trim() ? "pointer" : "default", marginBottom: 8 }}>{saving ? "Saving…" : "Save"}</button>
          <MoreInfo style={{ fontSize: 13.5, color: C.text2 }}>It becomes an Idea card and goes on the reference list Claude reads first. Claude studies it, writes why it works and turns it into a plan that comes back to you to approve. If the app reloads while you copy a link, what you typed is kept.</MoreInfo>
        </Sheet>
      )}
      {pickingLi && <LinkedInPostPicker C={C} phone busy={liBusy} error={liErr} onPick={makeLinkedIn} onClose={() => setPickingLi(false)} />}
      <Toast C={C} toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
