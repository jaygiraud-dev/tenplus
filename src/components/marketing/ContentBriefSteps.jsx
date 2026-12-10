import { useState, useEffect } from "react";
import { authFetch } from "../../lib/authFetch";
import { reviewState, canSend } from "../../lib/scriptReview";
import { Card, Flag } from "../ui";
import { finaliseScript, sendScript, pickEditStyle, saveRefs, saveSeriesNote, addReference } from "../../lib/contentData";
import { startJob } from "../../lib/contentJobsData";
import {
  briefRefs, embedUrl, refLabel, refTitle, refNumbers, scriptBeats, scriptText, scriptProgress,
  allLinesWritten, PHONE_CHECK, isHttp, dayLabel, mainRef,
  beforeYouFilm, filmingSteps, canFilm, refKind,
} from "../../lib/contentView";
import { isCarousel, isTextPost, isOneLiner } from "../../lib/contentCards";
import { barCheck, postText } from "../../lib/linkedinPost";
import { FS, fieldFs, btnH, tapLink, Button, MoreInfo } from "./cardSizes";
import { lengthCheck, wordsIn } from "../../lib/scriptChecks";
import { postRules, isHouseRule } from "../../lib/houseRules";

const MONO = "'JetBrains Mono', ui-monospace, monospace";
const day = (iso) => (iso ? dayLabel(String(iso).slice(0, 10)) : "");
const quiet = (C) => ({ fontSize: FS.body, color: C.text2, margin: 0, lineHeight: 1.5 });
const inset = (C) => ({ background: C.inset, border: "1px solid " + C.border, borderRadius: 12, padding: "10px 12px" });


function RefCard({ C, ref, i, phone, s, edit, idea, carousel = false, linkedin = false, bar = null, cardId = "" }) {
  const [play, setPlay] = useState(false);
  if (linkedin) return <LinkedInRefCard C={C} ref={ref} i={i} phone={phone} s={s} edit={edit} bar={bar} cardId={cardId} />;
  const kind = carousel ? refKind(ref) : null;
  const embed = embedUrl(ref.url);
  const nums = refNumbers(ref);
  const beats = Array.isArray(ref.beats) ? ref.beats.filter((b) => b && typeof b === "object") : [];
  return (
    <div style={{ ...inset(C), background: C.card, display: "grid", gap: 8, alignContent: "start", padding: "12px 14px", minWidth: 0 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ ...s.lbl, margin: 0 }}>{refLabel(ref, i)}</div>
        {kind && <span data-testid="ref-kind" style={{ display: "inline-flex", alignItems: "center", minHeight: 24, padding: "0 10px", borderRadius: 999, fontSize: FS.meta, fontWeight: 700, background: kind === "carousel" ? C.tealTint : C.amberTint, color: kind === "carousel" ? C.tealText : C.amber, border: "1px solid " + (kind === "carousel" ? C.tealLine : C.amberLine) }}>{kind === "carousel" ? "Carousel" : "Video"}</span>}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ ...s.body, fontWeight: 800 }}>{refTitle(ref)}</div>
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          {embed && <Button C={C} aria-expanded={play} style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => setPlay(!play)}>{play ? "■ Close player" : "▶ Play here"}</Button>}
          {isHttp(ref.url) && <a href={ref.url} target="_blank" rel="noreferrer" style={{ ...s.link, display: "inline-flex", alignItems: "center", minHeight: phone ? 44 : undefined }}>{kind === "carousel" ? "Open ↗" : "Watch ↗"}</a>}
        </div>
      </div>
      {embed && play && <iframe src={embed} title={"Reference " + String.fromCharCode(65 + i)} allow="autoplay; encrypted-media; fullscreen" allowFullScreen loading="lazy"
        style={{ width: "100%", maxWidth: 325, aspectRatio: "9 / 16", border: "1px solid " + C.border, borderRadius: 12, background: C.inset }} />}
      {nums.length > 0 && (
        <div style={{ display: "flex", gap: "4px 14px", flexWrap: "wrap", fontSize: FS.meta, color: C.text2 }}>
          {nums.map(([k, v]) => <span key={k}><b style={{ fontFamily: MONO, fontWeight: 700, color: C.goldText }}>{v}</b> {k.toLowerCase()}</span>)}
        </div>
      )}
      {ref.style && <div style={s.body}><b>Style:</b> {ref.style}</div>}
      {beats.length > 0 && (
        <div style={{ display: "grid", gap: 4 }}>
          {beats.map((b, k) => <div key={k} style={{ fontSize: FS.body, color: C.text2, lineHeight: 1.45 }}><b style={{ color: C.text }}>{[b.t, b.job].filter(Boolean).join(" · ")}</b>{b.said ? <> “{b.said}”</> : null}</div>)}
        </div>
      )}
      {ref.why_it_works && <div style={{ fontSize: FS.body, color: C.text, lineHeight: 1.45 }}><b>Why it works:</b> {ref.why_it_works}</div>}
      {edit ? <RefNotes C={C} ref={ref} i={i} phone={phone} s={s} edit={edit} carousel={carousel} extra={idea && !ref.main && isHttp(ref.url) ? <IdeaFromRef C={C} url={ref.url} phone={phone} s={s} make={idea} /> : null} />
        : idea && !ref.main && isHttp(ref.url) && <IdeaFromRef C={C} url={ref.url} phone={phone} s={s} make={idea} />}
    </div>
  );
}
const flagKey = (cardId, ref) => "tenplus_li_bar_ok:" + cardId + ":" + (ref.url || ref.creator || "");
function LinkedInRefCard({ C, ref, i, phone, s, edit, bar, cardId }) {
  const chk = barCheck(ref, bar);
  const n = chk.numbers;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(flagKey(cardId, ref)) === "1"; } catch { return false; } });
  const hide = () => { setHidden(true); try { localStorage.setItem(flagKey(cardId, ref), "1"); } catch {  } };
  const f = (x) => (typeof x === "number" ? x.toLocaleString("en-US") : x);
  const nums = [
    n.reactions != null && [f(n.reactions), "reactions"], n.comments != null && [f(n.comments), "comments"],
    n.usual != null && [f(n.usual), "their usual"], n.multiple != null && [(n.worked ? "≈" : "") + n.multiple + "x", "their usual"],
    n.followers != null && [f(n.followers), "followers"],
  ].filter(Boolean);
  const pill = (tone, text) => <span data-testid="ref-bar" style={{ display: "inline-flex", alignItems: "center", minHeight: 24, padding: "0 10px", borderRadius: 999, fontSize: FS.meta, fontWeight: 700, background: tone === "teal" ? C.tealTint : C.amberTint, color: tone === "teal" ? C.tealText : C.amber, border: "1px solid " + (tone === "teal" ? C.tealLine : C.amberLine) }}>{text}</span>;
  return (
    <div data-li-ref={i} style={{ ...inset(C), background: C.card, display: "grid", gap: 8, alignContent: "start", padding: "12px 14px", minWidth: 0 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ ...s.lbl, margin: 0 }}>{refLabel(ref, i)}</div>
        {chk.passes ? pill("teal", "Passes the bar") : chk.below ? pill("amber", "Below the bar") : pill("amber", "Numbers not checked")}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ ...s.body, fontWeight: 800 }}>{ref.hook ? `“${ref.hook}”` : refTitle(ref) || ref.creator || "LinkedIn post"}</div>
        {isHttp(ref.url) && <a href={ref.url} target="_blank" rel="noreferrer" style={{ ...s.link, display: "inline-flex", alignItems: "center", minHeight: phone ? 44 : undefined }}>Read ↗</a>}
      </div>
      {nums.length > 0 && (
        <div data-testid="li-numbers" style={{ display: "flex", gap: "4px 14px", flexWrap: "wrap", fontSize: FS.meta, color: C.text2 }}>
          {nums.map(([v, k], j) => <span key={j}><b style={{ fontFamily: MONO, fontWeight: 700, color: C.goldText }}>{v}</b> {k}</span>)}
        </div>
      )}
      {ref.metrics_text && nums.length < 2 && <div style={{ fontSize: FS.meta, color: C.text2 }}>{ref.metrics_text}</div>}
      {ref.checked_at && <div style={{ fontSize: FS.meta, color: C.text2 }}>Numbers checked {day(ref.checked_at)}</div>}
      {chk.below && !hidden && (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, background: C.amberTint, border: "1px solid " + C.amberLine, borderRadius: 12, padding: "6px 4px 6px 12px", fontSize: FS.body, color: C.amber, lineHeight: 1.45 }}>
          <span style={{ flex: 1, minWidth: 0 }}>Below the bar for a proven post: {chk.reasons.join("; ")}.</span>
          <button type="button" onClick={hide} aria-label="Dismiss" style={{ border: "none", background: "transparent", color: C.amber, font: "inherit", fontWeight: 700, width: phone ? 44 : 36, height: phone ? 44 : 36, borderRadius: 8, cursor: "pointer", flex: "none" }}>✕</button>
        </div>
      )}
      {ref.why_it_works && <div style={{ fontSize: FS.body, color: C.text, lineHeight: 1.45 }}><b>Why it works:</b> {ref.why_it_works}</div>}
      {edit && <RefNotes C={C} ref={ref} i={i} phone={phone} s={s} edit={edit} linkedin />}
    </div>
  );
}
function IdeaFromRef({ C, url, phone, s, make }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [state, setState] = useState("");
  if (state === "done") return <div style={{ fontSize: FS.body, color: C.tealText, fontWeight: 700, flexBasis: "100%" }}>✓ New idea added to Ideas, waiting for your yes</div>;
  if (!open) return <Button C={C} style={{ minHeight: btnH(phone), padding: "2px 10px", fontSize: FS.meta }} onClick={() => setOpen(true)}>+ Save for a future post</Button>;
  const create = async () => {
    setState("saving");
    const r = await make(url, text);
    if (r?.error) { setState("error"); return; }
    setState("done");
  };
  return (
    <div style={{ ...inset(C), display: "grid", gap: 8, flexBasis: "100%" }}>
      <label htmlFor={"cc-idea-" + url} style={{ ...s.lbl, margin: 0 }}>Your idea for this video (optional)</label>
      <textarea id={"cc-idea-" + url} autoFocus value={text} rows={3} onChange={(e) => setText(e.target.value)}
        placeholder="What you'd make with it, if you know yet: the hook, the story, the feeling. Claude refines it once you say yes."
        style={{ width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px", resize: "vertical" }} />
      {state === "error" && <div style={{ fontSize: FS.body, color: C.rose }}>Not saved. Try again.</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <Button C={C} kind="primary" disabled={state === "saving"} style={{ minHeight: btnH(phone) }} onClick={create}>Add to Ideas</Button>
        <Button C={C} style={{ minHeight: btnH(phone) }} onClick={() => { setOpen(false); setText(""); setState(""); }}>Discard</Button>
      </div>
    </div>
  );
}
function RefNotes({ C, ref, i, phone, s, edit, extra, carousel = false, linkedin = false }) {
  const [text, setText] = useState(ref.notes || "");
  const [drop, setDrop] = useState(false), [why, setWhy] = useState(""), [replace, setReplace] = useState(true);
  const id = "cc-refnote-" + i;
  const leave = () => { if ((text.trim() || null) !== (ref.notes || null)) edit.run("Notes saved", { notes: [i, text] }); };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label htmlFor={id} style={{ ...s.lbl, margin: 0 }}>Your notes</label>
      <textarea id={id} value={text} rows={1} onChange={(e) => setText(e.target.value)} onBlur={leave}
        placeholder="What to take from this one: the pace, the text, the cuts…"
        style={{ width: "100%", boxSizing: "border-box", background: C.inset, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px", resize: "vertical" }} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <Button C={C} disabled={edit.busy} aria-pressed={!!ref.main} style={{ minHeight: btnH(phone), padding: "2px 10px", fontSize: FS.meta, ...(ref.main ? { background: C.accSolid || C.violetDot, color: C.accOn || "#FFFFFF", borderColor: C.accSolid || C.violetDot } : null) }}
          onClick={() => edit.run(ref.main ? "No main reference" : "Main reference set", { main: i })}>
          {ref.main ? (linkedin ? "★ Main · Claude maps your parts from it" : carousel ? "★ Main · Claude maps the slides from it" : "★ Main · Claude copies this edit style") : "☆ Make main"}
        </Button>
        {ref.added_by === "dylan"
          ? <Button C={C} disabled={edit.busy} style={{ minHeight: btnH(phone), padding: "2px 10px", fontSize: FS.meta }} onClick={() => edit.run("Reference removed", { remove: i })}>✕ Remove</Button>
          : <Button C={C} disabled={edit.busy} aria-expanded={drop} style={{ minHeight: btnH(phone), padding: "2px 10px", fontSize: FS.meta }} onClick={() => setDrop(!drop)}>Not relevant</Button>}
        {extra}
      </div>
      {drop && (
        <div style={{ ...inset(C), display: "grid", gap: 8 }}>
          <label htmlFor={id + "-why"} style={{ ...s.lbl, margin: 0 }}>Why not? (optional)</label>
          <input id={id + "-why"} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Nothing to do with the carousel"
            style={{ width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px" }} />
          <label style={{ ...s.body, display: "flex", gap: 10, alignItems: "center", cursor: "pointer", minHeight: phone ? 44 : undefined }}>
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} style={{ width: 20, height: 20, accentColor: C.accSolid || C.violetDot }} />
            Ask Claude to find a better one
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <Button C={C} kind="primary" disabled={edit.busy} style={{ minHeight: btnH(phone) }} onClick={() => edit.run("Set aside", { drop: [i, why, replace] })}>Set it aside</Button>
            <Button C={C} style={{ minHeight: btnH(phone) }} onClick={() => setDrop(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
function AddRef({ C, phone, s, edit, carousel = false, linkedin = false }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(""), [notes, setNotes] = useState(""), [main, setMain] = useState(false);
  const field = { width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "8px 10px" };
  if (!open) return <div><Button C={C} style={{ minHeight: btnH(phone), padding: "4px 14px" }} onClick={() => setOpen(true)}>{linkedin ? "+ Add a LinkedIn post" : carousel ? "+ Add a carousel" : "+ Add a reference"}</Button></div>;
  const add = async () => {
    if (await edit.run("Reference added", { add: { url, notes, main } })) { setUrl(""); setNotes(""); setMain(false); setOpen(false); }
  };
  return (
    <div style={{ ...inset(C), display: "grid", gap: 10, maxWidth: 640 }}>
      <label style={{ ...s.lbl, margin: 0 }} htmlFor="cc-addref-url">{linkedin ? "Link to the LinkedIn post" : carousel ? "Link to the carousel" : "Link to the video"}</label>
      <input id="cc-addref-url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder={linkedin ? "https://www.linkedin.com/posts/…" : "https://www.tiktok.com/@…"} style={field} />
      <label style={{ ...s.lbl, margin: 0 }} htmlFor="cc-addref-notes">Your notes</label>
      <textarea id="cc-addref-notes" value={notes} rows={3} onChange={(e) => setNotes(e.target.value)} placeholder="What you like about it, what to copy" style={{ ...field, resize: "vertical" }} />
      <label style={{ ...s.body, display: "flex", gap: 10, alignItems: "center", cursor: "pointer", minHeight: phone ? 44 : undefined }}>
        <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} style={{ width: 20, height: 20, accentColor: C.accSolid || C.violetDot }} />
        {linkedin ? "The main one: Claude maps your parts from it" : carousel ? "The main one: Claude maps the slides from it" : "The main one: Claude copies its edit style"}
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <Button C={C} kind="primary" disabled={edit.busy || !isHttp(url.trim())} style={{ minHeight: btnH(phone) }} onClick={add}>Add reference</Button>
        <Button C={C} style={{ minHeight: btnH(phone) }} onClick={() => { setOpen(false); setUrl(""); setNotes(""); setMain(false); }}>Discard</Button>
      </div>
    </div>
  );
}
function Lesson({ C, s, phone, wins, flops, rule, save }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ wins: wins.join("\n"), flops: flops.join("\n"), rule: rule || "" });
  const has = wins.length > 0 || flops.length > 0 || rule;
  if (!has && !save) return null;
  const field = { width: "100%", boxSizing: "border-box", background: C.card, border: "1px solid " + C.border, borderRadius: 10, color: C.text, font: "inherit", fontSize: fieldFs(phone, FS.body), padding: "6px 10px", resize: "vertical" };
  if (open) return (
    <div style={{ ...inset(C), display: "grid", gap: 6 }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); save(v); } }}>
      <label style={{ ...s.lbl, margin: 0, color: C.tealText }}>What won (one per line)</label>
      <textarea autoFocus rows={2} value={v.wins} onChange={(e) => setV({ ...v, wins: e.target.value })} style={field} aria-label="What won" />
      <label style={{ ...s.lbl, margin: 0, color: C.amber }}>What flopped (one per line)</label>
      <textarea rows={2} value={v.flops} onChange={(e) => setV({ ...v, flops: e.target.value })} style={field} aria-label="What flopped" />
      <label style={{ ...s.lbl, margin: 0 }}>The rule</label>
      <textarea rows={1} value={v.rule} onChange={(e) => setV({ ...v, rule: e.target.value })} style={field} aria-label="The rule" />
    </div>
  );
  if (!has) return <div><Button C={C} style={{ minHeight: btnH(phone), padding: "2px 10px", fontSize: FS.meta }} onClick={() => setOpen(true)}>+ Lesson for this post</Button></div>;
  return (
    <div style={{ ...inset(C), display: "grid", gap: 6, fontSize: FS.body, position: "relative" }}>
      {wins.length > 0 && <div style={s.body}><b style={{ color: C.tealText }}>What won: </b>{wins.join(" · ")}</div>}
      {flops.length > 0 && <div style={s.body}><b style={{ color: C.amber }}>What flopped: </b>{flops.join(" · ")}</div>}
      {rule && <div style={s.body}><b>The rule:</b> {rule}</div>}
      {save && <button aria-label="Edit the lesson" onClick={() => { setV({ wins: wins.join("\n"), flops: flops.join("\n"), rule: rule || "" }); setOpen(true); }} style={{ position: "absolute", top: phone ? 0 : 6, right: phone ? 0 : 8, minWidth: phone ? 44 : undefined, minHeight: phone ? 44 : undefined, background: "none", border: "none", color: C.text2, cursor: "pointer", fontSize: FS.body }}>✎</button>}
    </div>
  );
}
export function RefsStep({ C, card, phone, s, supabase, decide, busy, lesson = true, narrow = false, foldOthers = false, bar = null }) {
  const carousel = isCarousel(card);
  const linkedin = isTextPost(card);
  const all = briefRefs(card).map((r, i) => ({ r, i }));
  const refs = all.filter(({ r }) => !r.dropped).sort((a, b) => (b.r.main ? 1 : 0) - (a.r.main ? 1 : 0));
  const aside = all.filter(({ r }) => r.dropped);
  const others = refs.filter(({ r }) => !r.main);
  const fold = foldOthers && others.length > 0 && others.length < refs.length;
  const edit = supabase && decide ? { busy, run: (label, op) => decide(label, () => saveRefs(supabase, card.id, op, card)) } : null;
  const idea = supabase ? (url, text) => addReference(supabase, url, text, { idea: true, from_card: card.id }) : null;
  const note = card.reference?.series_note;
  const wins = Array.isArray(note?.wins) ? note.wins : [], flops = Array.isArray(note?.flops) ? note.flops : [];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {lesson && <Lesson C={C} s={s} phone={phone} wins={wins} flops={flops} rule={note?.rule} save={supabase && decide ? (v) => decide("Lesson saved", () => saveSeriesNote(supabase, card.id, v, card)) : null} />}
      {refs.length > 0 && <div data-refs-grid style={{ display: "grid", gridTemplateColumns: phone || narrow ? "1fr" : "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
        {(fold ? refs.filter(({ r }) => r.main) : refs).map(({ r, i }) => <RefCard key={(r.url || "") + i} C={C} ref={r} i={i} phone={phone} s={s} edit={edit} idea={idea} carousel={carousel} linkedin={linkedin} bar={bar} cardId={card.id} />)}
      </div>}
      {}
      {fold && (
        <details data-refs-more>
          <summary style={{ ...s.lbl, fontSize: FS.body, color: C.text, cursor: "pointer", margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center" }}>{others.length === 1 ? "1 more reference" : others.length + " more references"}</summary>
          <div style={{ display: "grid", gap: 12, marginTop: 8 }}>
            {others.map(({ r, i }) => <RefCard key={(r.url || "") + i} C={C} ref={r} i={i} phone={phone} s={s} edit={edit} idea={idea} carousel={carousel} linkedin={linkedin} bar={bar} cardId={card.id} />)}
          </div>
        </details>
      )}
      {edit && <AddRef C={C} phone={phone} s={s} edit={edit} carousel={carousel} linkedin={linkedin} />}
      {aside.length > 0 && (
        <details>
          <summary style={{ ...s.lbl, cursor: "pointer", margin: 0, minHeight: phone ? 44 : undefined, display: "flex", alignItems: "center" }}>Set aside ({aside.length})</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
            {aside.map(({ r, i }) => (
              <div key={i} style={{ ...inset(C), display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={s.body}><b>{[r.creator, r.platform].filter(Boolean).join(" · ") || "Reference"}</b>
                  {r.dropped_why && <span style={{ color: C.text2 }}> · {r.dropped_why}</span>}
                  {r.replace && <span style={{ color: C.amber }}> · waiting on Claude for a better one</span>}
                  {isHttp(r.url) && <> · <a href={r.url} target="_blank" rel="noreferrer" style={{ ...s.link, ...tapLink(phone) }}>Watch ↗</a></>}</div>
                {edit && <Button C={C} disabled={edit.busy} style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => edit.run("Brought back", { drop: [i] })}>Bring back</Button>}
              </div>
            ))}
          </div>
        </details>
      )}
      {refs.length < 2 && <p style={quiet(C)}>{linkedin ? (refs.length ? "One reference so far. The bar asks for two that pass." : "No reference yet. The bar asks for two that pass.") : refs.length ? "One reference so far. A second is optional." : "No reference. That's fine: a reference is optional. Add one if you have it."}</p>}
    </div>
  );
}

export function MainRefPeek({ C, card, phone, s }) {
  const all = briefRefs(card);
  const i = all.findIndex((r) => r.main && !r.dropped);
  if (i < 0) return null;
  return <RefCard C={C} ref={all[i]} i={i} phone={phone} s={s} edit={null} idea={null} carousel={isCarousel(card)} />;
}

export function LessonBox({ C, card, phone, s, supabase, decide }) {
  const note = card.reference?.series_note;
  const wins = Array.isArray(note?.wins) ? note.wins : [], flops = Array.isArray(note?.flops) ? note.flops : [];
  return <Lesson C={C} s={s} phone={phone} wins={wins} flops={flops} rule={note?.rule} save={supabase && decide ? (v) => decide("Lesson saved", () => saveSeriesNote(supabase, card.id, v, card)) : null} />;
}

const helperLists = (card) => {
  const ws = card.workspace && typeof card.workspace === "object" ? card.workspace : {};
  return {
    points: (Array.isArray(ws.talking_points) ? ws.talking_points : []).filter((p) => p && (p.text || typeof p === "string")),
    rules: postRules(ws.rules),
    help: (Array.isArray(ws.hook_help) ? ws.hook_help : []).filter(Boolean),
    told: typeof ws.already_told === "string" ? ws.already_told.trim() : "",
  };
};
export const hasHelpers = (card) => { const h = helperLists(card); return !!(h.rules.length || h.help.length); };
const MARK = { ok: "✓", warn: "!", film: "·" };
const MARK_LABEL = { ok: "Looks right", warn: "Check this", film: "Checked at filming" };
export function BeatHelpers({ C, card, phone, s, stacked = false, marks = null }) {
  const car = isCarousel(card);
  const { rules: own, help } = helperLists(card);
  const byText = new Map((Array.isArray(marks) ? marks : []).map((m) => [m.text, m]));
  const flagged = (Array.isArray(card.workspace?.rules) ? card.workspace.rules : []).filter((r) => r && isHouseRule(r) && byText.get(String(r).trim())?.state === "warn" && !byText.get(String(r).trim())?.beat);
  const rules = [...own, ...flagged];
  if (!rules.length && !help.length) return null;
  const h = { ...s.lbl, fontSize: FS.meta, letterSpacing: "0.06em", textTransform: "uppercase", color: C.text2, margin: "0 0 10px" };
  const tone = { ok: C.tealText, warn: C.amber, film: C.text2 };
  const anyLive = rules.some((r) => byText.get(String(r).trim())?.state && byText.get(String(r).trim()).state !== "film");
  return (
    <div style={{ display: "grid", gridTemplateColumns: phone || stacked ? "1fr" : "repeat(auto-fit, minmax(300px, 1fr))", gap: 14, marginTop: stacked ? 0 : 16 }}>
      {rules.length > 0 && (
        <div data-testid="video-rules" style={{ ...inset(C), background: C.card, padding: "14px 16px" }}>
          <h3 style={h}>{car ? "Rules for this post" : "Rules for this video"}</h3>
          <ul style={{ ...s.body, listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {rules.map((r, i) => {
              const m = byText.get(String(r).trim()) || { state: "film" };
              return (
                <li key={i} data-mark={m.state} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <span role="img" aria-label={MARK_LABEL[m.state]} title={MARK_LABEL[m.state]} style={{ flex: "0 0 14px", fontWeight: 800, color: tone[m.state] }}>{MARK[m.state]}</span>
                  <span>{r}{m.why && <span style={{ display: "block", fontSize: FS.meta, fontWeight: 600, color: C.amber }}>{m.why}</span>}</span>
                </li>
              );
            })}
          </ul>
          {anyLive && <p style={{ margin: "10px 0 0", fontSize: FS.meta, color: C.text2 }}>✓ and ! are checked as you type · the rest at filming</p>}
        </div>
      )}
      {help.length > 0 && (
        <details style={{ ...inset(C), background: C.card, padding: "0 16px" }}>
          <summary style={{ ...h, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", cursor: "pointer" }}>Hook helpers</summary>
          <ul style={{ ...s.body, margin: "0 0 14px", paddingLeft: 20, display: "grid", gap: 6 }}>{help.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function LengthBar({ C, check, noSeconds = false }) {
  const { state, words, seconds, range } = check;
  const off = state === "long" || state === "short";
  const fg = off ? C.amber : state === "ok" ? C.tealText : C.text;
  const bg = off ? C.amberTint : state === "ok" ? C.tealTint : C.inset;
  const line = off ? C.amberLine : state === "ok" ? C.tealLine : C.border;
  const scale = range ? Math.max(range.max * 1.6, words) : 1;
  const pct = (n) => Math.min(100, (n / scale) * 100) + "%";
  return (
    <div role="status" aria-live="polite" data-testid="length-bar" data-state={state}
      style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px", padding: "12px 16px", borderRadius: 12, background: bg, border: "1px solid " + line }}>
      <b style={{ fontSize: FS.row, color: fg }}>{words} words{noSeconds ? "" : ` · about ${seconds}s`}</b>
      {range && <span style={{ fontSize: FS.body, color: fg }}>
        {state === "long" ? `Aim for ${range.min}–${range.max}. Cut about ${check.cut} words.`
          : state === "short" ? `Aim for ${range.min}–${range.max}. About ${check.add} more words.`
          : `In range (${range.min}–${range.max})`}
      </span>}
      {range && (
        <span aria-hidden="true" style={{ flex: "1 1 140px", minWidth: 120, height: 6, borderRadius: 6, background: line, position: "relative" }}>
          <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pct(words), borderRadius: 6, background: off ? (C.amberDot || C.amber) : (C.tealDot || C.tealText) }} />
          <span style={{ position: "absolute", left: pct(range.min), top: -4, bottom: -4, width: 2, background: C.text2 }} />
          <span style={{ position: "absolute", left: pct(range.max), top: -4, bottom: -4, width: 2, background: C.text2 }} />
        </span>
      )}
    </div>
  );
}

export function approveScript(supabase, card, decide) {
  return decide(isTextPost(card) ? "Post approved" : isCarousel(card) ? "Slides approved" : isOneLiner(card) ? "Line locked" : "Script approved", async () => {
    const res = await finaliseScript(supabase, card.id, card);
    if (res?.error) return res;
    if (!isCarousel(card) && !isTextPost(card) && !isOneLiner(card)) await startJob(supabase, card, "shot_plan");
    return res;
  });
}

export function sendScriptFor(supabase, card, decide) {
  return decide(isTextPost(card) ? "Post sent" : "Script sent", async () => {
    const res = await sendScript(supabase, card.id, card);
    if (res?.error) return res;
    try {
      const r = await authFetch("/.netlify/functions/script-review-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ card_id: card.id }) });
      if (!r.ok && r.status !== 202) return { error: { message: "Claude couldn't start the review. Try again in a minute." } };
    } catch { return { error: { message: "Claude couldn't start the review. Check your signal and try again." } }; }
    return res;
  });
}

export function ScriptStep({ C, card, phone, supabase, decide, busy, setError, s, live = null, editing = false, onEdit = null }) {
  const [copied, setCopied] = useState(false);
  const [, tick] = useState(0);
  const typed = live ? { ...card, plan: { ...(card.plan || {}), script: { ...(card.plan?.script || {}), lines: { ...(card.plan?.script?.lines || {}), ...live } } } } : card;
  const { filled, total } = scriptProgress(typed);
  const sc = card.plan?.script || {};
  const st = reviewState(card);
  useEffect(() => { if (st !== "reviewing") return; const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, [st]);
  const li = isTextPost(card);
  const text = li ? postText(scriptBeats(typed).map((b) => b.mine)) : scriptText(typed);
  const check = lengthCheck(wordsIn(scriptBeats(typed).map((b) => b.mine || "").join("\n")), null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError("Could not copy. Select the lines and copy them by hand."); }
  };
  const send = () => sendScriptFor(supabase, card, decide);
  const again = st === "stale" || st === "stuck" || st === "error";
  const showSend = canSend(card) && (!sc.final_at || editing);
  const tapS = phone ? { ...s.tap, padding: "0 10px", flex: "1 1 auto", whiteSpace: "nowrap" } : s.tap;
  const car = isCarousel(card);
  const moreInfo = <MoreInfo inline style={{ fontSize: FS.meta, color: C.text2 }}>{li ? "Approving locks your post and moves it to Ready to post. Then copy it and post it on LinkedIn yourself." : car ? "Approving locks your slides and moves the card to Make it, where you add the photos." : "Approving locks your lines, moves the card to Shot Plan and has Claude write the shot plan from them."}</MoreInfo>;
  const unit = li ? "parts" : car ? "slides" : "lines";
  return (
    <div data-testid="write-footer" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, boxShadow: "0 -4px 12px rgba(11,31,48,0.10)", padding: phone ? "10px 12px" : "10px 14px", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: phone ? "6px 8px" : 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", gap: "2px 10px", flexWrap: "wrap", alignItems: "baseline", flex: phone ? "1 1 100%" : "0 1 auto" }}>
          <span style={{ fontSize: phone ? FS.meta : FS.body, color: filled === total ? C.tealText : C.text, fontWeight: 700 }}>{filled} of {total} {unit}{phone ? "" : " written"}</span>
          <span style={{ fontSize: FS.meta, color: C.text2, fontWeight: 600 }}>{check.words} words{car || li ? "" : <> · {phone ? "" : "about "}{check.seconds}s</>}</span>
          {phone && !sc.final_at && moreInfo}
        </span>
        {!phone && <span style={{ flex: 1 }} />}
        {st === "reviewing" && <b data-testid="review-running" style={{ fontSize: FS.body, color: C.amber }}>Claude is reviewing…</b>}
        {st === "done" && <b style={{ fontSize: FS.body, color: C.tealText }}>✓ Reviewed {day(sc.review?.at)}</b>}
        <Button C={C} onClick={copy} disabled={!filled} aria-label={li ? "Copy post" : car ? "Copy my slides" : "Copy my script"} style={tapS}>{copied ? "✓ Copied" : phone ? "Copy" : li ? "Copy post" : car ? "Copy my slides" : "Copy my script"}</Button>
        {showSend && <Button C={C} disabled={busy || !allLinesWritten(card)} aria-label={again ? "Send it again" : li ? "Send my post to Claude" : car ? "Send my slides to Claude" : "Send my script to Claude"} style={tapS} onClick={send}>{again ? (phone ? "Send again" : "Send it again") : phone ? "Send to Claude" : li ? "Send my post to Claude" : car ? "Send my slides to Claude" : "Send my script to Claude"}</Button>}
        {}
        {!showSend && !li && st !== "reviewing" && !card.plan?.build?.at && filled > 0 && <Button C={C} disabled={busy} aria-label={car ? "Ask Claude to review the photos" : "Ask Claude to review the B-roll"} style={tapS} onClick={send}>{car ? (phone ? "Review photos" : "Ask Claude to review the photos") : phone ? "Review B-roll" : "Ask Claude to review the B-roll"}</Button>}
        {}
        {sc.final_at ? <>
            <b style={{ fontSize: FS.body, color: C.tealText }}>{editing ? `Editing · still approved ${day(sc.final_at)}` : `✓ ${li ? "Post" : car ? "Slides" : "Script"} approved ${day(sc.final_at)}`}</b>
            {}
            {onEdit && <Button C={C} data-testid="edit-again" disabled={busy} style={tapS} onClick={() => onEdit(!editing)}>{editing ? "✓ Done editing" : li ? "✎ Edit post" : car ? "✎ Edit slides" : "✎ Edit script"}</Button>}
          </>
          : <Button C={C} kind="primary" disabled={busy || !filled} style={tapS} onClick={() => approveScript(supabase, card, decide)}>{li ? "✓ Approve post" : car ? "✓ Approve slides" : "✓ Approve script"}</Button>}
        {!phone && !sc.final_at && moreInfo}
      </div>
      {st === "error" && sc.review_error?.message && <div style={{ fontSize: FS.body, color: C.rose }}>{sc.review_error.message}</div>}
    </div>
  );
}


export function FilmExample({ C, card, phone, s }) {
  const [play, setPlay] = useState(false);
  const main = mainRef(card);
  const embed = main ? embedUrl(main.url) : null;
  if (!main) return null;
  return (
    <div data-testid="film-example" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ ...s.lbl, fontSize: FS.row, margin: 0, color: C.text }}>Copy the look of your main reference</h3>
      {(main.creator || main.notes) && (
        <div style={s.body}>{main.creator && <b>{main.creator}</b>}{main.creator && main.notes ? " · " : ""}{main.notes && <span style={{ color: C.text2 }}>Your notes: {main.notes}</span>}</div>
      )}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {embed && <Button C={C} aria-expanded={play} style={{ minHeight: btnH(phone), padding: "2px 12px" }} onClick={() => setPlay(!play)}>{play ? "■ Close player" : "▶ Play here"}</Button>}
        {isHttp(main.url) && <a href={main.url} target="_blank" rel="noreferrer" style={{ ...s.link, display: "inline-flex", alignItems: "center", minHeight: phone ? 44 : undefined }}>Watch ↗</a>}
      </div>
      {embed && play && <iframe src={embed} title="Main reference" allow="autoplay; encrypted-media; fullscreen" allowFullScreen loading="lazy"
        style={{ width: "100%", maxWidth: 325, aspectRatio: "9 / 16", border: "1px solid " + C.border, borderRadius: 12, background: C.card }} />}
    </div>
  );
}

const footageOf = (card) => (card.plan?.footage && typeof card.plan.footage === "object" ? card.plan.footage : null);

export function HaveNeed({ C, card, phone, s }) {
  const foot = footageOf(card);
  const rows = foot && Array.isArray(foot.rows) ? foot.rows.filter((r) => r && typeof r === "object") : [];
  if (!rows.length) return null;
  return (
    <div data-testid="have-need" style={{ display: "grid", gap: 8 }}>
      <div style={s.lbl}>What you have, what to film</div>
      {!phone && <div style={{ display: "grid", gridTemplateColumns: "minmax(120px, 1fr) 2fr 2fr", gap: 12, ...s.lbl, margin: 0 }}><span>Beat</span><span style={{ color: C.tealText }}>Have it</span><span style={{ color: C.rose }}>Need it</span></div>}
      {rows.map((r, i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "minmax(120px, 1fr) 2fr 2fr", gap: phone ? 4 : 12, padding: "8px 0", borderTop: "1px solid " + C.border, ...s.body }}>
          <b>{String(r.beat ?? i + 1)}</b>
          <span>{phone && <span style={{ ...s.lbl, color: C.tealText, display: "block", margin: 0 }}>Have it</span>}{r.have || "—"}</span>
          <span>{phone && <span style={{ ...s.lbl, color: C.rose, display: "block", margin: 0 }}>Need it</span>}{r.need || "—"}</span>
        </div>
      ))}
    </div>
  );
}

export function ForTheEdit({ C, card, phone, supabase, decide, busy, s }) {
  const foot = footageOf(card);
  const options = foot && Array.isArray(foot.style_options) ? foot.style_options.filter((o) => o && o.key) : [];
  const match = card.plan?.can_we_match;
  if (!options.length && match == null) return null;
  return (
    <details data-testid="for-the-edit" style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "0 16px" }}>
      <summary style={{ ...s.lbl, fontSize: FS.row, color: C.text, margin: 0, minHeight: phone ? 44 : 40, display: "flex", alignItems: "center", cursor: "pointer" }}>For the edit</summary>
      <div style={{ display: "grid", gap: 10, paddingBottom: 14 }}>
        {match != null && <p style={{ ...s.body, margin: 0, color: C.text2 }}>Gemini's read on whether our footage can match it: <b style={{ color: C.goldText }}>{match}/10</b></p>}
        {options.length > 0 && (
          <div role="radiogroup" aria-label="Edit style" style={{ display: "grid", gap: 8 }}>
            <div style={s.lbl}>Pick a style</div>
            {options.map((o) => (
              <label key={o.key} style={{ ...inset(C), display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer", minHeight: phone ? 44 : undefined, borderColor: foot.style === o.key ? C.tealLine : C.border }}>
                <input type="radio" name="cc-style" checked={foot.style === o.key} disabled={busy} onChange={() => decide("Style picked", () => pickEditStyle(supabase, card.id, o.key, card))} style={{ width: 20, height: 20, marginTop: 2, accentColor: C.tealDot || C.tealText, flex: "none" }} />
                <span style={s.body}><b>{o.name || o.key}</b>{o.text ? <span style={{ color: C.text2 }}> · {o.text}</span> : null}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

export function FilmLines({ C, card, phone, s, onStart }) {
  const steps = filmingSteps(card).filter((x) => x.kind === "line");
  if (!steps.length) return null;
  const ready = canFilm(card);
  const part = (label, sub, body, testid, bar) => (
    <div data-testid={testid} style={{ display: "grid", gap: 3, borderLeft: bar, paddingLeft: 10 }}>
      <div style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>{label} {sub && <span style={{ fontWeight: 600, color: C.text2 }}>· {sub}</span>}</div>
      <div style={{ fontSize: FS.body, lineHeight: 1.5, color: C.text, whiteSpace: "pre-wrap" }}>{body}</div>
    </div>
  );
  return (
    <section data-testid="film-lines" aria-label="The lines" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <h3 style={{ ...s.lbl, fontSize: FS.row, margin: 0, color: C.text }}>The lines · {steps.length} steps</h3>
        <span style={{ flex: 1 }} />
        {ready ? <Button C={C} kind="primary" data-testid="start-filming" onClick={onStart} style={phone ? { width: "100%" } : null}>Start filming</Button>
          : <span style={{ fontSize: FS.meta, color: C.text2 }}>Write a line on Write, then Start filming here.</span>}
      </div>
      <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 12 }}>
        {steps.map((l) => (
          <li key={l.index} data-film-step={l.n} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 14, boxShadow: C.shadow, padding: phone ? 12 : "14px 16px", display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <span aria-hidden="true" style={{ flex: "none", width: 36, height: 36, borderRadius: "50%", background: C.accSolid || C.violetDot, color: C.accOn || C.card, fontSize: FS.row, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{l.n}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: FS.row, fontWeight: 800, color: C.text }}>Step {l.n} of {steps.length}</div>
                <div style={{ fontSize: FS.meta, fontWeight: 600, color: C.text2 }}>{[l.where, l.beat].filter(Boolean).join(" · ")}</div>
              </div>
            </div>
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ fontSize: FS.meta, fontWeight: 800, color: C.text }}>Say to camera</div>
              <div data-testid="film-say" style={{ fontSize: FS.line, fontWeight: 700, lineHeight: 1.4, color: l.line ? C.text : C.text2, whiteSpace: "pre-wrap" }}>{l.line || "No line written yet"}</div>
            </div>
            {Array.isArray(l.hooks) && l.hooks.length > 0 && part("Also film these hooks", "one take each, for trial reels", l.hooks.map((h) => `Hook ${h.label}: ${h.text}`).join("\n"), "film-line-hooks", "3px solid " + C.border)}
            {part("Camera while you say it", "what the camera does as you talk", l.note || "No note: just you, to camera.", "film-camera", "3px solid " + C.text)}
            {part("Extra B-roll", "a separate shot, no talking", l.cutaway ? `${l.cutaway}${l.cutawayLen ? ` (${l.cutawayLen})` : ""}${l.cutawayFrom === "claude" ? " · Claude's idea" : ""}` : "None. This line is all you.", "film-broll", "3px dashed " + C.text2)}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ReviewStep({ C, card, phone, s, onShow = null }) {
  const [gone, setGone] = useState(() => new Set());
  const car = isCarousel(card);
  const li = isTextPost(card);
  const thing = li ? "part" : car ? "slide" : "beat", lineWord = li ? "parts" : car ? "slides" : "lines";
  const sc = card.plan?.script && typeof card.plan.script === "object" ? card.plan.script : {};
  const rv = sc.review && typeof sc.review === "object" ? sc.review : null;
  const box = { background: C.accTint || C.violetTint, border: "1px solid " + (C.accLine || C.border), borderRadius: 12, padding: phone ? "12px" : "14px 16px", display: "grid", gap: 10 };
  const head = (when) => <h3 style={{ margin: 0, fontSize: FS.row, fontWeight: 800, color: C.acc || C.violet }}>Claude's review{when ? <span style={{ fontWeight: 600, color: C.text2 }}> · {when}</span> : null}</h3>;
  if (!rv?.at) {
    const st = reviewState(card);
    if (st !== "reviewing" && st !== "stuck" && st !== "error") return null;
    return (
      <div data-testid="claude-review" style={box}>
        {head()}
        <p style={quiet(C)}>{st === "reviewing" ? `Claude is reviewing your ${li ? "post" : car ? "slides" : "script"}. Its notes show up here and under your ${lineWord} in about a minute.` : `No notes came back. Send it again from the bar under your ${lineWord}.`}</p>
      </div>
    );
  }
  const lines = rv.lines && typeof rv.lines === "object" ? rv.lines : {};
  const notes = rv.notes && typeof rv.notes === "object" ? rv.notes : {};
  const flags = (Array.isArray(rv.flags) ? rv.flags : []).filter((f) => typeof f === "string" && f.trim());
  const hooks = (Array.isArray(rv.hooks) ? rv.hooks : []).filter(Boolean);
  const locked = !!sc.final_at;
  const missing = (Array.isArray(rv.missing) ? rv.missing : []).filter((m) => m && typeof m === "object");
  const nNotes = Object.values(notes).filter((n) => typeof n === "string" && n.trim()).length;
  return (
    <div data-testid="claude-review" style={box}>
      {head(day(rv.at))}
      {rv.verdict && <div style={{ ...s.body, fontWeight: 700 }}>{rv.verdict}</div>}
      {missing.length > 0 && !locked && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <b style={{ fontSize: FS.body, color: C.amber }}>{missing.length === 1 ? `1 ${thing} to rework` : `${missing.length} ${thing}s to rework`}. Their Claude rows are open below.</b>
          {onShow && <Button C={C} style={s.tap} onClick={() => onShow(missing[0].index)}>Show me</Button>}
        </div>
      )}
      {!locked && (nNotes > 0 || Object.keys(lines).length > 0) && <div style={quiet(C)}>{nNotes > 0 ? `${nNotes} note${nNotes === 1 ? "" : "s"} under your ${lineWord}` : `Claude's versions sit under your ${lineWord}`}, behind each ${thing}'s Claude chip. Change Claude's version into your own words, or ignore it.</div>}
      {flags.map((f, i) => !gone.has(i) && <Flag key={i} C={C} tone="amber" onDismiss={() => setGone((g) => new Set(g).add(i))}>{f}</Flag>)}
      {hooks.length > 0 && <div><div style={s.lbl}>{li ? "Other opening lines to compare" : "Other hooks to compare"}</div><ul style={{ ...s.body, margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>{hooks.map((h, i) => <li key={i}>{h}</li>)}</ul></div>}
      {rv.gemini && <div><div style={s.lbl}>Gemini's check</div><div style={s.body}>{rv.gemini}</div></div>}
    </div>
  );
}

export function BeforeYouFilm({ C, card, s, phone }) {
  const b = beforeYouFilm(card);
  const list = (items) => <ul style={{ ...s.body, margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>{items.map((t, i) => <li key={i} style={{ whiteSpace: "pre-wrap" }}>{t}</li>)}</ul>;
  const part = (title, node) => <div><div style={s.lbl}>{title}</div>{node}</div>;
  return (
    <section id="cc-before" aria-label="Before you film" style={{ display: "grid", gap: 14 }}>
      <h3 style={{ ...s.lbl, fontSize: FS.row, margin: 0, color: C.text }}>Before you film</h3>
      {b.bts && part("BTS photos", list([b.bts]))}
      {b.ready.length > 0 && part("Get ready", list(b.ready))}
      {b.how.length > 0 && part("How to do it", list(b.how))}
      {b.shots.length > 0 && part(b.shotsLabel || "Shot list", list(b.shots))}
      {part("When you film", list(b.rules))}
      {b.why.length > 0 && (
        <details>
          <summary style={{ ...s.lbl, cursor: "pointer", margin: 0, ...tapLink(phone) }}>Why it works</summary>
          <div style={{ marginTop: 8 }}>{list(b.why)}</div>
        </details>
      )}
    </section>
  );
}

export function TakeCheck({ C, card, s }) {
  const rows = Array.isArray(card.plan?.take_check?.rows) ? card.plan.take_check.rows.filter((r) => r && typeof r === "object") : [];
  if (!rows.length) return null;
  return (
    <div>
      <div style={s.lbl}>Take check</div>
      {rows.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 12, padding: "8px 0", borderTop: "1px solid " + C.border }}>
          <span aria-hidden="true" style={{ fontWeight: 800, color: r.ok ? C.tealText : C.rose, flex: "none", width: 18 }}>{r.ok ? "✓" : "!"}</span>
          <div style={s.body}><b>{String(r.beat ?? i + 1)}</b>{r.take ? " · " + r.take : ""}{r.note && <div style={{ fontSize: FS.body, color: C.text2 }}>{r.note}</div>}</div>
        </div>
      ))}
    </div>
  );
}
export function PhoneCheck({ C, s }) {
  return (
    <div style={{ ...inset(C), marginTop: 14 }}>
      <div style={s.lbl}>Check it on your phone first</div>
      <ul style={{ ...s.body, margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>{PHONE_CHECK.map((q) => <li key={q}>{q}</li>)}</ul>
    </div>
  );
}

