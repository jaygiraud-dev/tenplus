import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardTitle, Tile, TileRow, Pill, Flag, Button, Skeleton, SeeAll, DISPLAY } from "../ui";
import MoreInfo from "../MoreInfo";
import { Sheet, field } from "../../pages/pwa/kit";
import { useCommitOnClose, onFocusLeave } from "../../lib/useAutoSave";
import { localDay } from "../../lib/contentCards";
import { WeekTable } from "./WeekPlanUI";
import { loadPlan, saveSection, addExperiment, patchExperiment, dismissDecide } from "../../lib/contentPlanData";
import { METRICS, STATUSES, blocks, lastChanged, whoLabel, dayText, decideFlags, runLabel, hitTarget, weeklyTiles, withTarget, targetsOf } from "../../lib/contentPlan";
import { testOf, phaseOf, outcomes, freshness, pace, nextMoves, sectionSummary } from "../../lib/planTracker";
import { TestHeader, YourMove, IsItWorking } from "./PlanTracker";

const STATUS_TONE = { testing: "amber", keep: "teal", change: "amber", drop: null };
const addDays = (day, n) => new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export default function ContentPlan({ C, supabase, phone, cards = [], onGo, onOpen }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [openExp, setOpenExp] = useState(null);
  const [allLog, setAllLog] = useState(false);
  const [openSec, setOpenSec] = useState(null);
  const [more, setMore] = useState(false);

  const load = useCallback(async () => { setData(await loadPlan(supabase)); }, [supabase]);
  useEffect(() => {
    load();
    const ch = supabase.channel("content_plan_sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "content_plan_sections" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "content_experiments" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "content_plan_log" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, load]);

  const today = localDay();
  const weekly = useMemo(() => (data ? weeklyTiles({ social: data.social, results: data.results, cards: data.cards, sections: data.sections, today: new Date().toISOString() }) : null), [data]);
  const flags = useMemo(() => (data ? decideFlags(data.experiments, today) : []), [data, today]);
  const test = useMemo(() => testOf(data?.sections), [data]);
  const track = useMemo(() => {
    if (!data) return null;
    const now = new Date().toISOString();
    return { phase: phaseOf(test, today), out: outcomes({ test, social: data.social, results: data.results, today }), fresh: freshness({ social: data.social, results: data.results, today: now }),
      pace: pace({ test, cards, today }), moves: nextMoves({ cards, today, test }) };
  }, [data, test, cards, today]);

  const done = async (p, okMsg) => {
    const r = await p;
    if (r?.error) setNotice("Could not save: " + (r.error.message || "try again"));
    else if (okMsg) setNotice("");
    await load();
    return r;
  };
  const saveBody = (key, body, why) => done(saveSection(supabase, key, { body }, { why }));
  const setTarget = (path, value) => done(saveSection(supabase, "cadence", { targets: withTarget(data.sections, path, value) }, { why: "Target changed on the Plan page" }));
  const patchExp = (id, patch, why) => done(patchExperiment(supabase, id, patch, { why }));
  const addExp = (input) => done(addExperiment(supabase, input, {}));
  const dismiss = async (f) => { await dismissDecide(supabase, f); await load(); };

  const fld = { ...field(C), fontSize: phone ? 16 : 14, padding: phone ? "10px 12px" : "7px 10px", borderRadius: 10 };
  const meta = { fontSize: 12.5, color: C.text2 };
  if (!data) return <Card C={C}><Skeleton C={C} rows={6} /></Card>;

  return (
    <div className="tv-enter" style={{ display: "grid", gap: 18 }}>
      {data.notSetUp && <Flag C={C} tone="amber" onDismiss={() => setData((d) => ({ ...d, notSetUp: false }))}>The plan is not set up yet. A keyed session needs to apply the content plan migration.</Flag>}
      {data.error && <Flag C={C} tone="amber" onDismiss={() => setData((d) => ({ ...d, error: null }))}>Could not load part of the plan: {data.error.message}</Flag>}
      {notice && <Flag C={C} tone="amber" onDismiss={() => setNotice("")}>{notice}</Flag>}
      <TestHeader C={C} test={test} phase={track.phase} pace={track.pace} phone={phone} goal="20,000 followers across all accounts by Nov 2027, so people know Dylan before TenPlus launches." />
      <YourMove C={C} moves={track.moves} onGo={onGo} onOpen={onOpen} phone={phone} />
      <IsItWorking C={C} out={track.out} fresh={track.fresh} phone={phone} />

      <WeekTable C={C} cadenceRow={data.sections.find((s) => s.key === "cadence")} />

      {}
      <Card C={C} flush title={<CardTitle C={C} dot={C.violet}>The plan</CardTitle>}
        right={<MoreInfo style={meta}>The plan Claude and Dylan work to. Each section shows its first line; open it to read the rest or edit it. Edits save when you click away and are added to the change log.</MoreInfo>}>
        {data.sections.length === 0 && <div style={{ padding: 20, color: C.text2, fontSize: 14 }}>No plan sections yet.</div>}
        {data.sections.map((s, i) => (
          <div key={s.key} style={{ borderTop: i === 0 ? "none" : "1px solid " + C.border }}>
            <button onClick={() => setOpenSec((k) => (k === s.key ? null : s.key))} aria-expanded={openSec === s.key}
              style={{ display: "flex", gap: 12, alignItems: "baseline", width: "100%", textAlign: "left", font: "inherit", background: "none", border: "none", padding: "13px 20px", cursor: "pointer", color: C.text, minHeight: phone ? 44 : 40, flexWrap: "wrap" }}>
              <span style={{ fontSize: 15, fontWeight: 800, minWidth: phone ? 0 : 170 }}>{s.title}</span>
              <span style={{ fontSize: 14, color: C.text2, flex: 1, minWidth: 200 }}>{sectionSummary(s.body)}</span>
              <span aria-hidden style={{ color: C.text2, fontSize: 13 }}>{openSec === s.key ? "▾" : "▸"}</span>
            </button>
            {openSec === s.key && <PlanSection C={C} s={s} first fld={fld} meta={meta} onSave={saveBody} bare />}
          </div>
        ))}
      </Card>

      {}
      <button onClick={() => setMore((v) => !v)} aria-expanded={more}
        style={{ justifySelf: "start", font: "inherit", fontSize: 14, fontWeight: 800, color: C.text2, background: "none", border: "1px solid " + C.border, borderRadius: 10, minHeight: phone ? 44 : 36, padding: "0 14px", cursor: "pointer" }}>
        {more ? "▾ Hide experiments, weekly numbers and change log" : "▸ Experiments, weekly numbers and change log"}
      </button>
      {more && <>
      <Card C={C} flush title={<CardTitle C={C} dot={C.violet}>Experiments</CardTitle>}
        right={<Button C={C} onClick={() => setAdding(true)} style={{ minHeight: phone ? 44 : 36, padding: "6px 14px" }}>+ Experiment</Button>}>
        {flags.length > 0 && (
          <div style={{ padding: "0 16px 12px", display: "grid", gap: 8 }}>
            {flags.map((f) => <Flag key={f.id} C={C} tone="amber" onDismiss={() => dismiss(data.experiments.find((e) => e.id === f.id))}>{f.text} <span style={{ opacity: 0.8 }}>· ended {dayText(f.end_on)}</span></Flag>)}
          </div>
        )}
        {data.experiments.length === 0 && <div style={{ padding: "4px 20px 20px", color: C.text2, fontSize: 14 }}>No experiments yet. Add one when you want to try something.</div>}
        {data.experiments.map((e, i) => (
          <ExperimentRow key={e.id} C={C} e={e} first={i === 0} today={today} open={openExp === e.id} phone={phone} fld={fld} meta={meta}
            onToggle={() => setOpenExp((x) => (x === e.id ? null : e.id))} onPatch={patchExp} />
        ))}
      </Card>

      <div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "0 2px 10px", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 17, fontWeight: 600, color: C.text }}>Weekly numbers</h2>
          <MoreInfo style={meta}>The last 7 whole days. Shares, follows and posts come from the Friday social pull{weekly.through ? ` (numbers through ${dayText(weekly.through)})` : ""}; the 3-second hold and the 2x and 10x counts come from each post's results. Change a target below and the colours follow.</MoreInfo>
        </div>
        <TileRow min={phone ? 150 : 200}>
          {weekly.tiles.map((t) => (
            <Tile key={t.key} C={C} label={t.label} value={t.waiting ? "—" : t.value} unit={t.waiting ? undefined : t.unit || undefined} tone={t.tone} sub={t.sub} />
          ))}
        </TileRow>
        <Targets C={C} fld={fld} meta={meta} targets={targetsOf(data.sections)} onSet={setTarget} phone={phone} />
      </div>

      <Card C={C} flush title={<CardTitle C={C} dot={C.violet}>Change log</CardTitle>}
        right={<MoreInfo style={meta}>Every change to a plan section or an experiment adds a line: when, who, what and why. Lines are never edited or removed.</MoreInfo>}>
        {data.log.length === 0 && <div style={{ padding: "4px 20px 20px", color: C.text2, fontSize: 14 }}>No changes yet.</div>}
        {(allLog ? data.log : data.log.slice(0, 8)).map((l, i) => (
          <div key={l.id} style={{ padding: "11px 20px", borderTop: i === 0 ? "none" : "1px solid " + C.border, fontSize: 14, color: C.text, lineHeight: 1.45 }}>
            <span style={{ ...meta, marginRight: 8 }}>{dayText(l.at)} · {whoLabel(l.changed_by)}</span>
            <strong>{l.ref_name || l.ref}</strong> <span style={{ color: C.text2 }}>{String(l.summary || "").replace(/^Changed /, "changed ").replace(/^Added$/, "added").replace(/^Deleted$/, "deleted")}</span>
            {l.why && <div style={{ color: C.text2, fontSize: 13.5 }}>Why: {l.why}</div>}
          </div>
        ))}
        {data.log.length > 8 && <div style={{ padding: "6px 20px 14px" }}><SeeAll C={C} onClick={() => setAllLog((v) => !v)}>{allLog ? "Show fewer" : `See all ${data.log.length}`}</SeeAll></div>}
      </Card>
      </>}

      {adding && <AddExperiment C={C} phone={phone} fld={fld} meta={meta} today={today} onClose={() => setAdding(false)} onCommit={addExp} />}
    </div>
  );
}

function PlanSection({ C, s, first, fld, meta, onSave, bare }) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(s.body || "");
  const [why, setWhy] = useState("");
  const ref = useRef(null);
  useEffect(() => { if (!editing) setBody(s.body || ""); }, [s.body, editing]);
  useEffect(() => { if (editing && ref.current) ref.current.focus(); }, [editing]);
  const leave = (e) => onFocusLeave(e, () => {
    setEditing(false);
    if (body !== (s.body || "")) onSave(s.key, body, why.trim() || null);
    setWhy("");
  });
  return (
    <div style={{ padding: bare ? "0 20px 16px" : "14px 20px 16px", borderTop: first ? "none" : "1px solid " + C.border }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
        {bare ? <span style={{ flex: 1 }} /> : <h3 style={{ margin: 0, fontFamily: DISPLAY, fontSize: 17, fontWeight: 600, color: C.text, flex: 1, minWidth: 140 }}>{s.title}</h3>}
        <span style={meta}>{lastChanged(s)}</span>
        {!editing && <button onClick={() => setEditing(true)} aria-label={"Edit " + s.title} style={{ font: "inherit", fontSize: 13.5, fontWeight: 700, color: C.text2, background: "none", border: "1px solid " + C.border, borderRadius: 8, minHeight: 32, padding: "0 12px", cursor: "pointer" }}>Edit</button>}
      </div>
      {editing ? (
        <div onBlur={leave} style={{ marginTop: 10, display: "grid", gap: 8 }}>
          <textarea ref={ref} value={body} onChange={(e) => setBody(e.target.value)} aria-label={s.title} rows={Math.max(4, body.split("\n").length + 1)} style={{ ...fld, resize: "vertical", lineHeight: 1.5 }} />
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why this change (optional)" aria-label="Why this change" style={fld} />
          <MoreInfo style={meta}>Start a line with a dash for a bullet or 1. for a numbered list. It saves when you click away.</MoreInfo>
        </div>
      ) : (
        <div style={{ marginTop: 8, fontSize: 14.5, lineHeight: 1.55, color: C.text }}>
          {blocks(s.body).length === 0 && <span style={{ color: C.faint }}>Empty. Click Edit to write it.</span>}
          {blocks(s.body).map((b, i) => b.type === "p" ? <p key={i} style={{ margin: "0 0 6px" }}>{b.text}</p>
            : b.type === "ul" ? <ul key={i} style={{ margin: "0 0 6px", paddingLeft: 20 }}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
            : <ol key={i} style={{ margin: "0 0 6px", paddingLeft: 22 }}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ol>)}
        </div>
      )}
    </div>
  );
}

function ExperimentRow({ C, e, first, today, open, phone, fld, meta, onToggle, onPatch }) {
  const [d, setD] = useState(e);
  const [why, setWhy] = useState("");
  useEffect(() => { if (!open) setD(e); }, [e, open]);
  const hit = hitTarget(e);
  const metric = METRICS.find((m) => m.key === e.metric);
  const diff = (draft) => { const p = {}; for (const k of ["name", "hypothesis", "format", "start_on", "end_on", "metric", "target", "result_value", "result_note"]) { const a = draft[k] ?? "", b = e[k] ?? ""; if (String(a) !== String(b)) p[k] = draft[k] === "" ? (k === "name" || k === "hypothesis" || k === "format" || k === "result_note" ? "" : null) : draft[k]; } return p; };
  const flush = (e2) => onFocusLeave(e2, () => { const p = diff(d); if (p.name === "") delete p.name; if (Object.keys(p).length) { onPatch(e.id, p, why.trim() || null); setWhy(""); } });
  const setStatus = (status) => { if (status !== e.status) { onPatch(e.id, { status }, why.trim() || null); setWhy(""); } };
  const lbl = { display: "grid", gap: 4, ...meta, fontWeight: 700 };
  return (
    <div style={{ borderTop: first ? "none" : "1px solid " + C.border }}>
      <button onClick={onToggle} aria-expanded={open} style={{ display: "block", width: "100%", textAlign: "left", font: "inherit", background: "none", border: "none", padding: "14px 20px", cursor: "pointer", color: C.text, minHeight: 44 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 15, fontWeight: 800, flex: 1, minWidth: 160 }}>{e.name}</span>
          <Pill C={C} tone={STATUS_TONE[e.status]} strong={e.status === "keep"}>{STATUSES.find((s) => s.key === e.status)?.label || e.status}</Pill>
        </div>
        {e.hypothesis && <div style={{ fontSize: 14, color: C.text2, marginTop: 3 }}>{e.hypothesis}</div>}
        <div style={{ ...meta, marginTop: 4 }}>
          {[e.format, runLabel(e, today), `${metric?.label || e.metric}${e.target != null ? `, target ${e.target}${metric?.unit || ""}` : ""}`].filter(Boolean).join(" · ")}
        </div>
        {(e.result_value != null || e.result_note) && (
          <div style={{ fontSize: 13.5, marginTop: 4, color: hit === true ? C.tealText : hit === false ? C.amber : C.text2, fontWeight: 700 }}>
            Result {e.result_value != null ? `${e.result_value}${metric?.unit || ""}` : ""}{e.result_note ? (e.result_value != null ? " · " : "") + e.result_note : ""}
          </div>
        )}
      </button>
      {open && (
        <div onBlur={flush} style={{ padding: "0 20px 18px", display: "grid", gap: 10 }}>
          <label style={lbl}>Name<input value={d.name || ""} onChange={(x) => setD({ ...d, name: x.target.value })} style={fld} /></label>
          <label style={lbl}>What we are testing<input value={d.hypothesis || ""} onChange={(x) => setD({ ...d, hypothesis: x.target.value })} style={fld} /></label>
          <label style={lbl}>Format<input value={d.format || ""} onChange={(x) => setD({ ...d, format: x.target.value })} style={fld} /></label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <label style={lbl}>Start<input type="date" value={d.start_on || ""} onChange={(x) => setD({ ...d, start_on: x.target.value })} style={fld} /></label>
            <label style={lbl}>End<input type="date" value={d.end_on || ""} onChange={(x) => setD({ ...d, end_on: x.target.value })} style={fld} /></label>
            <label style={lbl}>Deciding number<select value={d.metric} onChange={(x) => setD({ ...d, metric: x.target.value })} style={fld}>{METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
            <label style={lbl}>Target<input inputMode="decimal" value={d.target ?? ""} onChange={(x) => setD({ ...d, target: x.target.value })} style={fld} /></label>
            <label style={lbl}>Result<input inputMode="decimal" value={d.result_value ?? ""} onChange={(x) => setD({ ...d, result_value: x.target.value })} style={fld} /></label>
          </div>
          <label style={lbl}>Result note<input value={d.result_note || ""} onChange={(x) => setD({ ...d, result_note: x.target.value })} placeholder="What we saw" style={fld} /></label>
          <div role="group" aria-label="Verdict" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {STATUSES.map((s) => {
              const on = e.status === s.key;
              return <button key={s.key} onClick={() => setStatus(s.key)} aria-pressed={on} style={{ font: "inherit", fontSize: 14, fontWeight: 800, minHeight: 40, padding: "0 16px", borderRadius: 10, cursor: "pointer", border: "1px solid " + C.border, background: on ? C.text : C.inset, color: on ? C.bg : C.text }}>{s.label}</button>;
            })}
          </div>
          <input value={why} onChange={(x) => setWhy(x.target.value)} placeholder="Why this change (optional)" aria-label="Why this change" style={fld} />
          <MoreInfo style={meta}>Text saves when you click out of a field. A verdict saves at once. Each change adds a line to the log.</MoreInfo>
        </div>
      )}
    </div>
  );
}

function Targets({ C, fld, meta, targets, onSet, phone }) {
  const items = [
    ["shares_per_1k.instagram", "Shares per 1,000 · Instagram", targets.shares_per_1k.instagram],
    ["shares_per_1k.tiktok", "Shares per 1,000 · TikTok", targets.shares_per_1k.tiktok],
    ["follows_per_1k", "Follows per 1,000", targets.follows_per_1k],
    ["hold_3s", "Past 3 seconds (%)", targets.hold_3s],
    ["posts_per_week", "Posts a week, each platform", targets.posts_per_week],
  ];
  return (
    <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${phone ? 140 : 170}px, 1fr))`, gap: 10 }}>
      {items.map(([path, label, v]) => <TargetBox key={path} C={C} fld={fld} meta={meta} path={path} label={label} value={v} onSet={onSet} />)}
    </div>
  );
}
function TargetBox({ C, fld, meta, path, label, value, onSet }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const leave = (e) => onFocusLeave(e, () => { if (v !== String(value)) { if (!(Number(v) >= 0) || v.trim() === "") setV(String(value)); else onSet(path, v); } });
  return <label style={{ display: "grid", gap: 4, ...meta, fontWeight: 700 }}>Target · {label}<input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={leave} style={fld} aria-label={"Target " + label} /></label>;
}

function AddExperiment({ C, phone, fld, meta, today, onClose, onCommit }) {
  const [d, setD] = useState({ name: "", hypothesis: "", format: "", start_on: today, end_on: addDays(today, 21), metric: "shares_per_1k", target: "" });
  const discard = useCommitOnClose(d, (v) => !!v.name.trim(), onCommit);
  useEffect(() => { if (phone) return; const k = (ev) => { if (ev.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose, phone]);
  const lbl = { display: "grid", gap: 4, ...meta, fontWeight: 700 };
  const body = (
    <div style={{ display: "grid", gap: 10 }}>
      <label style={lbl}>Name<input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Daily numbered episode" style={fld} autoFocus /></label>
      <label style={lbl}>What we are testing (one line)<input value={d.hypothesis} onChange={(e) => setD({ ...d, hypothesis: e.target.value })} style={fld} /></label>
      <label style={lbl}>Format<input value={d.format} onChange={(e) => setD({ ...d, format: e.target.value })} style={fld} /></label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10 }}>
        <label style={lbl}>Start<input type="date" value={d.start_on} onChange={(e) => setD({ ...d, start_on: e.target.value })} style={fld} /></label>
        <label style={lbl}>End<input type="date" value={d.end_on} onChange={(e) => setD({ ...d, end_on: e.target.value })} style={fld} /></label>
        <label style={lbl}>Deciding number<select value={d.metric} onChange={(e) => setD({ ...d, metric: e.target.value })} style={fld}>{METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></label>
        <label style={lbl}>Target<input inputMode="decimal" value={d.target} onChange={(e) => setD({ ...d, target: e.target.value })} style={fld} /></label>
      </div>
      <MoreInfo style={meta}>It is added when you close this window, once it has a name. Discard drops it.</MoreInfo>
    </div>
  );
  if (phone) return <Sheet C={C} title="New experiment" onClose={onClose}>{body}</Sheet>;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="New experiment" onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 20, width: "min(620px, 100%)", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontFamily: DISPLAY, fontSize: 17, fontWeight: 600, color: C.text }}>New experiment</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button C={C} onClick={() => { discard(); onClose(); }}>Discard</Button>
            <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: C.text2, cursor: "pointer", fontSize: 16, width: 36 }}>✕</button>
          </div>
        </div>
        {body}
      </div>
    </div>
  );
}
