import { useMemo, useState } from "react";
import { Card, CardTitle, Tile, TileRow, Pill, Segmented, Flag } from "../ui";
import MoreInfo from "../MoreInfo";
import { PillarPicker } from "./WeekPlanUI";
import { Sheet, TAP } from "../../pages/pwa/kit";
import { useCommitOnClose } from "../../lib/useAutoSave";
import { savePillar, saveField, saveApproval, addReference } from "../../lib/contentData";
import { needsApproval, parked, saidNo, approvalOf, ideaSource, previewOf, whyIdea, scriptLine, statsOf, notesOf, slotFit, groupByWeek, groupByPillar, openSlots, bySource, ideaCounts } from "../../lib/contentIdeas";
import { PILLARS, pillarInfo, pillarOf, readWeek, weekStartOf, addDays } from "../../lib/weekPlan";
import { shownDate } from "../../lib/contentView";
import { destinationsText } from "../../lib/contentCards";
import { FORMATS, guessFormat } from "../../lib/contentTypes";

const dayText = (d) => (d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "");
const FILTERS = [{ value: "all", label: "All" }, { value: "you", label: "From you" }, { value: "claude", label: "From Claude" }];

export default function ContentIdeas({ C, supabase, cards, weekRow, today, onOpen, onDecided, onPatched, notify, phone, adding, setAdding, onAdded, person = "dylan", hendraSpace = false, hendraIdeas = false, slotCards }) {
  const me = person === "hendra" ? "Hendra" : "you";
  const [filter, setFilter] = useState(() => { try { return localStorage.getItem("tenplus_ideas_filter") || "all"; } catch { return "all"; } });
  const [by, setBy] = useState(() => { try { return localStorage.getItem("tenplus_ideas_by") || "week"; } catch { return "week"; } });
  const setByV = (v) => { setBy(v); try { localStorage.setItem("tenplus_ideas_by", v); } catch {  } };
  const [playing, setPlaying] = useState(null);
  const [asking, setAsking] = useState(null);
  const [why, setWhy] = useState("");
  const [open, setOpen] = useState({});
  const week = useMemo(() => readWeek(weekRow), [weekRow]);
  const live = (cards || []).filter((c) => !c.archived);
  const counts = ideaCounts(live);
  const waiting = bySource(live.filter(needsApproval), filter, me);
  const groups = by === "pillar" && !hendraSpace ? groupByPillar(waiting).map((g) => ({ ...g, key: "p:" + (g.key || "none"), pillar: true })) : groupByWeek(waiting, today);
  const focusWeek = addDays(weekStartOf(today), 7);
  const slots = openSlots(slotCards ? slotCards.filter((c) => !c.archived) : live, focusWeek, week);
  const later = bySource(parked(live), filter, me), no = bySource(saidNo(live), filter, me);
  const setF = (v) => { setFilter(v); try { localStorage.setItem("tenplus_ideas_filter", v); } catch {  } };

  const decide = async (c, state, reason) => {
    const res = await saveApproval(supabase, c.id, state, reason, person === "hendra" ? "hendra" : "dylan", c);
    if (res.error) { notify("Could not save — try again"); return; }
    const label = { yes: `${c.title || "The idea"}: yes — it's on the Board now`, no: `${c.title || "The idea"}: said no`, later: `${c.title || "The idea"}: parked under Later`, "": `${c.title || "The idea"} is back on Ideas` }[state];
    onDecided({ label, id: c.id, prev: res.prev, patch: res.patch });
    setAsking(null); setWhy("");
  };
  const pick = async (c, v) => { const r = await savePillar(supabase, c.id, v, c); if (r.error) notify("Could not save the pillar"); else onDecided({ label: "Pillar changed", id: c.id, prev: r.prev, patch: r.patch }); };
  const setDate = async (c, v) => { const r = await saveField(supabase, c.id, "publish_date", v, c); if (r.error) notify("Could not save the date"); else onDecided({ label: v ? `Planned for ${dayText(v)}` : "Date cleared", id: c.id, prev: r.prev, patch: r.patch }); };

  const btn = (kind) => ({ font: "inherit", fontSize: 13, fontWeight: 800, minHeight: phone ? TAP : 32, padding: "0 10px", borderRadius: 9, cursor: "pointer", flex: kind === "yes" ? 2 : 1,
    border: kind === "yes" ? "none" : `1px solid ${C.border}`, background: kind === "yes" ? (C.accSolid || C.text) : "transparent", color: kind === "yes" ? (C.accOn || C.bg) : C.text });
  const clamp = (n) => ({ display: "-webkit-box", WebkitLineClamp: n, WebkitBoxOrient: "vertical", overflow: "hidden" });

  const play = (c) => {
    const pv = previewOf(c);
    if (pv.kind === "embed" && !phone) return <button onClick={(e) => { e.stopPropagation(); setPlaying(playing === c.id ? null : c.id); }} aria-label={`Play ${c.title || "the reference"} here`} style={{ font: "inherit", fontSize: 12.5, fontWeight: 800, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, padding: "2px 8px", cursor: "pointer" }}>{playing === c.id ? "■ Close" : "▶ Play"}{pv.ref?.creator ? " · " + pv.ref.creator : ""}</button>;
    if (pv.url) return <a href={pv.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ fontSize: 12.5, fontWeight: 800, color: C.text, textDecoration: "none", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, padding: "2px 8px" }}>Watch ↗{pv.ref?.creator ? " · " + pv.ref.creator : ""}</a>;
    return null;
  };

  const ideaCard = (c) => {
    const p = hendraSpace ? null : pillarInfo(pillarOf(c)), fit = hendraSpace ? null : slotFit(c, week), day = shownDate(c) || "", stats = statsOf(c), notes = notesOf(c), reason = whyIdea(c);
    const src = ideaSource(c), asked = asking === c.id, pv = previewOf(c);
    return (
      <div key={c.id} data-idea-id={c.id} data-card-id={c.id} className="tv-lift" style={{ background: C.card, border: `1px solid ${C.border}`, borderTop: `3px solid ${p ? (C[p.tone] || C.border) : C.border}`, borderRadius: 12, boxShadow: C.shadow, padding: 10, display: "flex", flexDirection: "column", gap: 7, minWidth: 0 }}>
        {playing === c.id && pv.kind === "embed" && <iframe title={`Play ${c.title}`} src={pv.embed} loading="lazy" allow="autoplay; encrypted-media; fullscreen" style={{ width: "100%", height: 380, border: 0, borderRadius: 10, background: C.inset }} />}
        <div onClick={() => onOpen(c)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(c); }} style={{ cursor: "pointer", display: "flex", gap: 10, minWidth: 0 }}>
          {pv.kind === "thumb" && <img src={pv.thumb} alt="" loading="lazy" style={{ width: 48, height: 64, objectFit: "cover", borderRadius: 8, flex: "none" }} />}
          <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: C.text, lineHeight: 1.3, ...clamp(2) }}>{c.title || "Untitled"}</div>
            <div style={{ fontSize: 12.5, color: C.text2, ...clamp(1) }}>{[p?.label, src === me ? "From you" : src === "you" ? "From Dylan" : src === "Hendra" ? "From Hendra" : "From Claude", destinationsText(c) || "No account set", scriptLine(c)].filter(Boolean).join(" · ")}</div>
            {stats.length > 0 && <div style={{ fontSize: 12, color: C.text2, ...clamp(1) }}>{stats.map(([k, v]) => `${k} ${v}`).join(" · ")}</div>}
            {(notes || reason) && <div title={[notes && "Your notes: " + notes, reason && "Why this idea: " + reason].filter(Boolean).join("\n")} style={{ fontSize: 12.5, color: C.text2, ...clamp(2) }}>{notes ? <><b style={{ color: C.text }}>Notes:</b> {notes}</> : <><b style={{ color: C.text }}>Why:</b> {reason}</>}</div>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }} onClick={(e) => e.stopPropagation()}>
          {play(c)}
          {fit && <Pill C={C} tone={fit.endsWith("✓") ? "teal" : "amber"}>{fit}</Pill>}
          {!hendraSpace && <PillarPicker C={C} card={c} onPick={(v) => pick(c, v)} phone={phone} />}
          <input type="date" aria-label={`Planned date for ${c.title || "idea"}`} value={day} onChange={(e) => setDate(c, e.target.value)} style={{ font: "inherit", fontSize: 12.5, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 8, padding: "1px 6px", minHeight: phone ? 36 : undefined }} />
        </div>
        {asked ? (
          <div style={{ display: "grid", gap: 6 }} onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") decide(c, "no", why); if (e.key === "Escape") { setAsking(null); setWhy(""); } }}
              aria-label="Why not?" placeholder="Why not? A few words so Claude learns" style={{ font: "inherit", fontSize: 13.5, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 9, padding: "0 10px", minHeight: phone ? TAP : 32, outline: "none" }} />
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => decide(c, "no", why)} style={btn("yes")}>Say no</button>
              <button onClick={() => { setAsking(null); setWhy(""); }} style={btn()}>Cancel</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 6 }} onClick={(e) => e.stopPropagation()}>
            <button onClick={() => decide(c, "yes")} style={btn("yes")}>Yes, make it</button>
            <button onClick={() => { setAsking(c.id); setWhy(""); }} style={btn()}>No</button>
            <button onClick={() => decide(c, "later")} style={btn()}>Not now</button>
          </div>
        )}
      </div>
    );
  };

  const fold = (key, title, list) => list.length > 0 && (
    <div style={{ marginTop: 16 }}>
      <button onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))} aria-expanded={!!open[key]} style={{ font: "inherit", fontSize: 15, fontWeight: 800, color: C.text, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: "0 14px", minHeight: TAP, width: "100%", textAlign: "left", cursor: "pointer" }}>
        {open[key] ? "▾" : "▸"} {title} ({list.length})
      </button>
      {open[key] && list.map((c) => (
        <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 6px", borderBottom: `1px solid ${C.border}`, flexWrap: "wrap" }}>
          <button onClick={() => onOpen(c)} style={{ all: "unset", cursor: "pointer", flex: 1, minWidth: 160, fontSize: 14.5, fontWeight: 700, color: C.text }}>{c.title || "Untitled"}
            {approvalOf(c)?.why && <span style={{ display: "block", fontSize: 12.5, fontWeight: 500, color: C.text2 }}>{approvalOf(c).why}</span>}</button>
          <button onClick={() => decide(c, "")} style={{ ...btn(), flex: "none" }}>Bring back</button>
        </div>
      ))}
    </div>
  );

  return (
    <div data-ideas>
      <TileRow min={175} style={{ marginBottom: 14 }}>
        <Tile C={C} value={counts.waiting} label="Waiting for you" tone={counts.waiting ? "rose" : null} loud={counts.waiting > 0} />
        <Tile C={C} value={counts.yesWeek} label="Said yes this week" tone={counts.yesWeek ? "teal" : null} />
        <Tile C={C} value={counts.no} label="Said no" />
      </TileRow>
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
        {!hendraSpace && <Segmented C={C} label="Group" options={[{ value: "week", label: "By week" }, { value: "pillar", label: "By pillar" }]} value={by} onChange={setByV} />}
        <Segmented C={C} label="From" options={FILTERS} value={filter} onChange={setF} />
        <MoreInfo>Claude only fills in, scripts or plans a post after you say Yes here. A Yes puts it on the Board; No asks why so Claude pitches better next time; Not now parks it under Later.</MoreInfo>
      </div>
      {groups.length === 0
        ? <Card C={C}><div style={{ padding: 8, color: C.text2, fontSize: 14.5 }}>Nothing waiting for your yes. Add one with + Idea, or Claude will pitch new ones here.</div></Card>
        : groups.map((g) => {
          const later = !g.pillar && g.key !== "past" && g.key !== "none" && !g.focus && g.label !== "This week";
          const shut = later ? !open["w:" + g.key] : !!open["w:" + g.key];
          return (
          <section key={g.key} aria-label={g.label} data-idea-week={g.key} style={{ marginBottom: 18 }}>
            <Card C={C} title={<button onClick={() => setOpen((o) => ({ ...o, ["w:" + g.key]: !o["w:" + g.key] }))} aria-expanded={!shut} style={{ all: "unset", cursor: "pointer", display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                <CardTitle C={C} dot={g.focus ? (C.accSolid || C.text) : g.key === "past" ? C.amber : undefined}>{shut ? "▸" : "▾"} {g.label}{g.focus ? " · plan these now" : ""}</CardTitle>
                <span style={{ fontSize: 13, color: C.text2, fontWeight: 600 }}>{[g.range, g.cards.length + (g.cards.length === 1 ? " idea" : " ideas")].filter(Boolean).join(" · ")}</span>
              </button>}
              right={g.focus && slots.total && !hendraSpace ? <Pill C={C} tone={slots.open.length ? "amber" : "teal"}>{slots.filled} of {slots.total} days planned</Pill> : null} flush>
              {!shut && <div style={{ borderTop: `1px solid ${C.border}`, padding: 14, display: "grid", gap: 12 }}>
                {g.focus && !hendraSpace && slots.open.length > 0 && <div style={{ fontSize: 13.5, color: C.text2 }}><b style={{ color: C.text }}>Still open:</b> {slots.open.join(" · ")}</div>}
                {g.cards.length === 0 ? <div style={{ fontSize: 14, color: C.text2 }}>No ideas dated for this week yet. Set a Planned date on an idea below, or add one with + Idea.</div>
                  : <div className="tv-stagger" style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${phone ? 260 : 240}px, 1fr))`, gap: 10 }}>{g.cards.map((c) => ideaCard(c))}</div>}
              </div>}
            </Card>
          </section>
          );
        })}
      {fold("later", "Later", later)}
      {fold("no", "Said no", no)}
      {adding && <AddIdea C={C} supabase={supabase} phone={phone} hendra={hendraIdeas} by={person} onClose={() => setAdding(false)} onAdded={onAdded} notify={notify} />}
    </div>
  );
}

function AddIdea({ C, supabase, phone, hendra, by, onClose, onAdded, notify }) {
  const [link, setLink] = useState(""), [line, setLine] = useState(""), [pillar, setPillar] = useState(""), [date, setDate] = useState("");
  const [err, setErr] = useState("");
  const [picked, setPicked] = useState("");
  const format = picked || guessFormat(line, link);
  const cancel = useCommitOnClose({ link, line, pillar, date, format }, (v) => !!(v.link.trim() || v.line.trim()), async (v) => {
    const r = await addReference(supabase, v.link, v.line, { idea: true, pillar: v.pillar, publish_date: v.date, hendra, by, format: v.format });
    if (r.error) { notify("Idea not saved: " + (r.error.message || "try again")); return; }
    notify(hendra ? "Idea added to Hendra's @hendra ideas" : "Idea added — it's waiting for your yes");
    onAdded?.(r.card);
  });
  const inp = { font: "inherit", fontSize: 15, color: C.text, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, padding: "0 12px", minHeight: TAP, outline: "none", width: "100%", boxSizing: "border-box" };
  const body = (
    <div style={{ display: "grid", gap: 10 }}>
      <input value={link} onChange={(e) => { setLink(e.target.value); setErr(""); }} aria-label="Reference link" placeholder="Reference link (optional)" inputMode="url" autoCapitalize="none" style={inp} />
      <input value={line} onChange={(e) => setLine(e.target.value)} aria-label="Your idea" placeholder="Your idea, like “the can on its own, one line: a non-alc drink with a buzz”" style={inp} />
      <div role="radiogroup" aria-label="Type" data-testid="idea-type" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: C.text2, marginRight: 4 }}>Type</span>
        {FORMATS.map((f) => {
          const on = format === f.value;
          return <button key={f.value} type="button" role="radio" aria-checked={on} onClick={() => setPicked(f.value)}
            style={{ font: "inherit", fontSize: 13.5, fontWeight: 700, color: on ? (C.accOn || C.bg) : C.text, background: on ? (C.accSolid || C.text) : C.inset, border: `1px solid ${on ? (C.accSolid || C.text) : C.border}`, borderRadius: 999, padding: "0 14px", minHeight: phone ? 44 : 36, cursor: "pointer" }}>{f.label}</button>;
        })}
        {!picked && <span style={{ fontSize: 12.5, color: C.text2 }}>guessed from your words</span>}
      </div>
      {hendra && <div style={{ fontSize: 13.5, color: C.text2 }}>For Hendra's Instagram, @hendra. It stays out of Dylan's plan.</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {!hendra && <select aria-label="Pillar" value={pillar} onChange={(e) => setPillar(e.target.value)} style={{ ...inp, width: "auto", flex: 1, minWidth: 150 }}>
          <option value="">Pillar (optional)</option>
          {PILLARS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>}
        <input type="date" aria-label="Planned date" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...inp, width: "auto", flex: 1, minWidth: 150 }} />
      </div>
      {err && <Flag C={C} tone="rose" onDismiss={() => setErr("")}>{err}</Flag>}
      <button onClick={() => { cancel(); onClose(); }} style={{ font: "inherit", fontSize: 13.5, fontWeight: 700, color: C.text2, background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: 0 }}>Discard</button>
      <MoreInfo style={{ fontSize: 13.5, color: C.text2 }}>It saves when you close this window. It lands on Ideas as from you. A link is optional: an idea on its own is fine. Claude works on it only after you say Yes.</MoreInfo>
    </div>
  );
  if (phone) return <Sheet C={C} title="Add an idea" onClose={onClose}>{body}</Sheet>;
  return (
    <div role="dialog" aria-label="Add an idea" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(11,31,48,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(520px, 100%)", background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadowLoud, padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <h2 style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 800, color: C.text }}>Add an idea</h2>
          <button onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: C.text2, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        {body}
      </div>
    </div>
  );
}
