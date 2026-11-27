import { useEffect, useMemo, useRef, useState } from "react";
import { Screen, Sheet, ChipRow, Chip, GroupHead, field } from "./kit";
import { STATUSES, STATUS, UNITS, counts, currentEvent, whomText, numbersText, canImpact, centsText } from "../../lib/sourcingQuestions";
import { loadQuestions, patchQuestion, addAnswer, watchQuestions } from "../../lib/sourcingQuestionsData";

const fmtDay = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const pill = (C, tone) => {
  const m = { rose: [C.roseTint, C.rose], amber: [C.amberTint, C.amber], teal: [C.tealTint, C.tealText] }[tone] || [C.inset, C.text2];
  return { display: "inline-flex", alignItems: "center", fontSize: 12.5, fontWeight: 800, padding: "3px 10px", borderRadius: 999, background: m[0], color: m[1], whiteSpace: "nowrap" };
};
const bigBtn = (C) => ({ minHeight: 48, borderRadius: 12, border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 16, fontWeight: 800, cursor: "pointer" });

export function useShowQuestions(supabase) {
  const [data, setData] = useState(null);
  const load = () => loadQuestions(supabase).then(setData, () => setData((d) => d || { questions: [], events: [], bom: [], prices: [] }));
  useEffect(() => { load(); return watchQuestions(supabase, () => load()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [data, load];
}

export default function PwaQuestions({ C, supabase, me, data, reload, onBack }) {
  const ev = useMemo(() => (data ? currentEvent(data.events, data.questions) : null), [data]);
  const [status, setStatus] = useState(null);
  const [openId, setOpenId] = useState(null);
  const qs = (data?.questions || []).filter((q) => !ev || q.event_id === ev.id);
  const n = counts(qs);
  const shown = qs.filter((q) => (status ? q.status === status : q.status !== "parked" && q.status !== "decided"));
  const open = qs.find((q) => q.id === openId) || null;
  return (
    <Screen C={C} title={ev ? ev.name : "Questions"} label="Questions" onBack={onBack}>
      {ev && <div style={{ fontSize: 14, color: C.text2, marginBottom: 10 }}>{fmtDay(ev.event_date)}{ev.end_date && ev.end_date !== ev.event_date ? `–${fmtDay(ev.end_date)}` : ""}{ev.location ? ` · ${ev.location}` : ""}</div>}
      <ChipRow>
        <Chip C={C} on={!status} onClick={() => setStatus(null)} count={n.open + n.asked + n.answered}>To work</Chip>
        {STATUSES.map((s) => <Chip key={s.key} C={C} on={status === s.key} onClick={() => setStatus(s.key)} count={n[s.key]}>{s.label}</Chip>)}
      </ChipRow>
      <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 16, overflow: "hidden", marginTop: 6 }}>
        {shown.length === 0 && <div style={{ padding: 18, fontSize: 15, color: C.text2 }}>Nothing here.</div>}
        {shown.map((q, i) => (
          <button key={q.id} onClick={() => setOpenId(q.id)} style={{ width: "100%", display: "grid", gridTemplateColumns: "34px 1fr auto", gap: 10, alignItems: "center", textAlign: "left", padding: "12px 14px", minHeight: 56, border: "none", borderTop: i ? "1px solid " + C.border : "none", background: "transparent", color: C.text, font: "inherit", cursor: "pointer" }}>
            <span style={{ fontSize: 13, fontWeight: 800, color: C.text2 }}>Q{q.num}</span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 700 }}>{q.question}</span>
              {whomText(q.ask_whom) && <span style={{ display: "block", fontSize: 13, color: C.text2, marginTop: 2 }}>Ask {whomText(q.ask_whom)}</span>}
            </span>
            <span style={pill(C, STATUS[q.status]?.tone)}>{STATUS[q.status]?.label}{q.answers.length ? ` · ${q.answers.length}` : ""}</span>
          </button>
        ))}
      </div>
      {open && <QuestionScreen C={C} supabase={supabase} me={me} q={open} data={data} reload={reload} onBack={() => setOpenId(null)} />}
    </Screen>
  );
}

function QuestionScreen({ C, supabase, me, q, data, reload, onBack }) {
  const [answering, setAnswering] = useState(false);
  const [err, setErr] = useState("");
  const [decision, setDecision] = useState(q.decision || "");
  useEffect(() => { setDecision(q.decision || ""); }, [q.decision]);
  const patch = async (p) => { try { await patchQuestion(supabase, q.id, p); reload(); } catch (e) { setErr(e.message); } };
  return (
    <Screen C={C} title={`Q${q.num}`} label="Question" onBack={onBack}
      footer={<button onClick={() => setAnswering(true)} style={{ ...bigBtn(C), width: "100%", background: C.text, color: C.bg, border: "none" }}>+ Answer</button>}>
      <div style={{ fontSize: 18, fontWeight: 800, color: C.text, lineHeight: 1.3 }}>{q.question}</div>
      {whomText(q.ask_whom) && <div style={{ fontSize: 14, color: C.text2, marginTop: 6 }}>Ask {whomText(q.ask_whom)}</div>}
      {q.context && <div style={{ fontSize: 15, color: C.text2, marginTop: 10, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{q.context}</div>}
      {err && <div role="alert" style={{ color: C.rose, fontSize: 14, marginTop: 8 }}>{err}</div>}
      <GroupHead C={C}>Status</GroupHead>
      <ChipRow>{STATUSES.map((s) => <Chip key={s.key} C={C} on={q.status === s.key} onClick={() => patch({ status: s.key })}>{s.label}</Chip>)}</ChipRow>
      <GroupHead C={C} n={q.answers.length}>Answers</GroupHead>
      {q.answers.length === 0 && <div style={{ fontSize: 15, color: C.text2 }}>None yet.</div>}
      {q.answers.map((a) => {
        const im = canImpact(a, q, data.bom, data.prices).filter((x) => x.delta != null);
        return (
          <div key={a.id} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 14, padding: "10px 12px", marginBottom: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: C.text2 }}>{[a.who, a.via, a.captured_by].filter(Boolean).join(" · ")}</div>
            <div style={{ fontSize: 15, color: C.text, marginTop: 4, whiteSpace: "pre-wrap" }}>{a.said}</div>
            {(numbersText(a) || im.length > 0) && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6, alignItems: "center" }}>
              {numbersText(a) && <span style={{ fontSize: 13, color: C.text2 }}>{numbersText(a)}</span>}
              {im.map((x) => <span key={x.sku_id} style={pill(C, x.delta < 0 ? "teal" : "amber")}>{centsText(x.delta)} · {x.sku_name}</span>)}
            </div>}
          </div>
        );
      })}
      <GroupHead C={C}>Decision</GroupHead>
      <textarea value={decision} onChange={(e) => setDecision(e.target.value)} onBlur={() => { if ((decision || "") !== (q.decision || "")) patch({ decision: decision || null }); }}
        rows={3} aria-label="Decision" placeholder="What we decided…" style={{ ...field(C), resize: "vertical" }} />
      {answering && <AnswerSheet C={C} q={q} data={data} onClose={async (a) => {
        setAnswering(false);
        if (!a) return;
        try { const pick = (q.ask_whom || []).find((w) => w.name === a.who); await addAnswer(supabase, { ...a, question_id: q.id, vendor_id: pick?.vendor_id || null }, me); reload(); }
        catch (e) { setErr(e.message); }
      }} />}
    </Screen>
  );
}

function AnswerSheet({ C, q, data, onClose }) {
  const [d, setD] = useState({ who: (q.ask_whom || [])[0]?.name || "", said: "", price: "", unit: "lb", moq: "", lead_days: "", via: "show" });
  const ref = useRef(d);
  ref.current = d;
  const saidRef = useRef(null);
  useEffect(() => { setTimeout(() => saidRef.current?.focus(), 50); }, []);
  const close = () => onClose(ref.current.said.trim() ? ref.current : null);
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const lbl = { display: "block", fontSize: 13, fontWeight: 800, color: C.text2, margin: "12px 0 6px" };
  const preview = canImpact(d, q, data.bom, data.prices).filter((x) => x.delta != null);
  return (
    <Sheet C={C} title={`Answer · Q${q.num}`} onClose={close}>
      {(q.ask_whom || []).length > 0 && <ChipRow>{q.ask_whom.map((w) => <Chip key={w.name} C={C} on={d.who === w.name} onClick={() => setD((p) => ({ ...p, who: w.name }))}>{w.name}</Chip>)}</ChipRow>}
      <input value={d.who} onChange={set("who")} placeholder="Who said it" aria-label="Who said it" style={field(C)} />
      <span style={lbl}>What they said</span>
      <textarea ref={saidRef} value={d.said} onChange={set("said")} rows={4} aria-label="What they said" style={{ ...field(C), resize: "vertical" }} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label><span style={lbl}>Price $</span><input inputMode="decimal" value={d.price} onChange={set("price")} aria-label="Price" style={field(C)} /></label>
        <label><span style={lbl}>Per</span><select value={d.unit} onChange={set("unit")} aria-label="Per" style={field(C)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
        <label><span style={lbl}>MOQ</span><input value={d.moq} onChange={set("moq")} aria-label="MOQ" style={field(C)} /></label>
        <label><span style={lbl}>Lead (days)</span><input inputMode="numeric" value={d.lead_days} onChange={set("lead_days")} aria-label="Lead days" style={field(C)} /></label>
      </div>
      {preview.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>{preview.map((x) => <span key={x.sku_id} style={pill(C, x.delta < 0 ? "teal" : "amber")}>{centsText(x.delta)} · {x.sku_name}</span>)}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button onClick={() => onClose(null)} style={{ ...bigBtn(C), flex: 1 }}>Discard</button>
        <button onClick={close} disabled={!d.said.trim()} style={{ ...bigBtn(C), flex: 2, background: C.text, color: C.bg, border: "none", opacity: d.said.trim() ? 1 : 0.5 }}>Done</button>
      </div>
    </Sheet>
  );
}
