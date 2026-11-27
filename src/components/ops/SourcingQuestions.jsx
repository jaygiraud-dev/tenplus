import { useEffect, useMemo, useState } from "react";
import { Card, Tile, TileRow, Pill, Button, Segmented, Skeleton } from "../ui";
import MoreInfo from "../MoreInfo";
import { STATUSES, STATUS, UNITS, VIA, counts, currentEvent, whomText, numbersText, canImpact, centsText, linesFor } from "../../lib/sourcingQuestions";
import { loadQuestions, patchQuestion, addQuestion, addAnswer, deleteAnswer, watchQuestions } from "../../lib/sourcingQuestionsData";
import { useCommitOnClose, onFocusLeave } from "../../lib/useAutoSave";
import { isSecondDrink } from "../../lib/lineInterest";
import SecondDrinkInterest from "./SecondDrinkInterest";

const fmtDay = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const fmtWhen = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default function SourcingQuestions({ C, supabase, currentUser }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [eventId, setEventId] = useState(null);
  const [status, setStatus] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [answering, setAnswering] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = () => loadQuestions(supabase).then(setData, (e) => setErr(e.message || String(e)));
  useEffect(() => { load(); return watchQuestions(supabase, () => load()); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const show = useMemo(() => (data ? currentEvent(data.events, data.questions) : null), [data]);
  const evId = eventId ?? show?.id ?? "all";
  const inEvent = (data?.questions || []).filter((q) => evId === "all" || q.event_id === evId);
  const n = counts(inEvent);
  const list = inEvent.filter((q) => !status || q.status === status);
  const eventsWithQ = (data?.events || []).filter((e) => (data?.questions || []).some((q) => q.event_id === e.id));
  const ev = (data?.events || []).find((e) => e.id === evId) || null;

  const patch = async (q, p) => {
    setData((d) => ({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, ...p } : x)) }));
    try { await patchQuestion(supabase, q.id, p); } catch (e) { setErr(e.message); load(); }
  };

  if (!data) return err ? <div style={{ color: C.rose, padding: 20 }}>{err}</div> : <Skeleton C={C} rows={5} />;
  return (
    <div>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", color: C.text }}>Questions</h1>
          {ev && <div style={{ fontSize: 14, color: C.text2, marginTop: 4 }}>{ev.name} · {fmtDay(ev.event_date)}{ev.end_date && ev.end_date !== ev.event_date ? `–${fmtDay(ev.end_date)}` : ""}{ev.location ? ` · ${ev.location}` : ""}</div>}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {eventsWithQ.length > 0 && (
            <Segmented C={C} label="Which show" value={evId} onChange={(v) => { setEventId(v); setStatus(null); }}
              options={[...eventsWithQ.map((e) => ({ value: e.id, label: e.name })), { value: "all", label: "All" }]} />
          )}
          <Button C={C} kind="primary" onClick={() => setAdding(true)}>+ Question</Button>
        </div>
      </header>
      {err && <div role="alert" style={{ display: "flex", gap: 8, color: C.rose, fontSize: 14, marginBottom: 10 }}><span>{err}</span><button onClick={() => setErr(null)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></div>}

      <TileRow min={180}>
        {STATUSES.filter((s) => s.key !== "parked" || n.parked).map((s) => (
          <Tile key={s.key} C={C} value={n[s.key]} label={s.label} tone={s.key === "open" && n.open ? "rose" : s.tone}
            loud={s.key === "open" && n.open > 0} selected={status === s.key} onClick={() => setStatus(status === s.key ? null : s.key)} />
        ))}
      </TileRow>

      <Card C={C} flush style={{ marginTop: 16 }}>
        {list.length === 0 && <div style={{ padding: 20, color: C.text2, fontSize: 14 }}>{status ? `Nothing ${STATUS[status].label.toLowerCase()}.` : "No questions yet — + Question adds one."}</div>}
        {list.map((q, i) => (
          <QuestionRow key={q.id} C={C} q={q} first={i === 0} open={openId === q.id} data={data} supabase={supabase}
            onToggle={() => setOpenId(openId === q.id ? null : q.id)} onPatch={(p) => patch(q, p)}
            onAnswer={() => setAnswering(q)}
            onDeleteAnswer={async (a) => { if (!window.confirm("Delete this answer?")) return; try { await deleteAnswer(supabase, a.id); load(); } catch (e) { setErr(e.message); } }} />
        ))}
      </Card>

      {answering && <AnswerWindow C={C} q={answering} data={data} onClose={() => setAnswering(null)}
        onCommit={async (a) => { try { await addAnswer(supabase, { ...a, question_id: answering.id }, currentUser); load(); } catch (e) { setErr(e.message); } }} />}
      {adding && <QuestionWindow C={C} data={data} eventId={evId === "all" ? show?.id || null : evId} onClose={() => setAdding(false)}
        onCommit={async (q) => { try { await addQuestion(supabase, { ...q, created_by: currentUser || null }); load(); } catch (e) { setErr(e.message); } }} />}
    </div>
  );
}

function bestImpact(q, data) {
  const priced = [...(q.answers || [])].reverse().find((a) => Number(a.price) > 0);
  if (!priced) return null;
  const imp = canImpact(priced, q, data.bom, data.prices).find((x) => x.delta != null);
  return imp ? { text: centsText(imp.delta), who: priced.who, good: imp.delta < 0 } : null;
}

function QuestionRow({ C, q, first, open, data, supabase, onToggle, onPatch, onAnswer, onDeleteAnswer }) {
  const st = STATUS[q.status] || STATUS.open;
  const imp = bestImpact(q, data);
  const [decision, setDecision] = useState(q.decision || "");
  useEffect(() => { setDecision(q.decision || ""); }, [q.decision]);
  const lines = linesFor(q, data.bom);
  return (
    <div style={{ borderTop: first ? "none" : `1px solid ${C.border}` }}>
      <div role="button" tabIndex={0} onClick={onToggle} onKeyDown={(e) => { if (e.key === "Enter") onToggle(); }}
        style={{ display: "grid", gridTemplateColumns: "44px minmax(0,1fr) auto", gap: 12, padding: "14px 20px", cursor: "pointer", alignItems: "center", background: open ? C.inset : "transparent" }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: C.text2 }}>Q{q.num}</div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{q.question}</div>
          <div style={{ fontSize: 12.5, color: C.text2, marginTop: 2 }}>{[q.topic, whomText(q.ask_whom) && `Ask ${whomText(q.ask_whom)}`].filter(Boolean).join(" · ")}</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {imp && <Pill C={C} tone={imp.good ? "teal" : "amber"}>{imp.text}</Pill>}
          {q.answers.length > 0 && <span style={{ fontSize: 12.5, color: C.text2 }}>{q.answers.length} answer{q.answers.length === 1 ? "" : "s"}</span>}
          <Pill C={C} tone={st.tone}>{st.label}</Pill>
          <span style={{ color: C.muted, fontSize: 13 }}>{open ? "▾" : "▸"}</span>
        </div>
      </div>
      {open && (
        <div style={{ padding: "4px 20px 18px 76px", display: "grid", gap: 14 }}>
          {q.context && <div style={{ fontSize: 14, color: C.text2, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{q.context}</div>}
          {isSecondDrink(q) && <SecondDrinkInterest C={C} supabase={supabase} />}
          {lines.length > 0 && <div style={{ fontSize: 12.5, color: C.text2 }}>Recipe line: {lines.map((l) => `${l.ingredient} (${l.cost_code}) · ${(Number(l.grams_per_can) || 0).toFixed(2)} g/can in ${l.sku_name}`).join(" · ")}</div>}
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <Segmented C={C} label="Status" value={q.status} onChange={(v) => onPatch({ status: v })} options={STATUSES.map((s) => ({ value: s.key, label: s.label }))} />
            <Button C={C} kind="primary" onClick={onAnswer}>+ Answer</Button>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {q.answers.length === 0 && <div style={{ fontSize: 14, color: C.text2 }}>No answers yet.</div>}
            {q.answers.map((a) => {
              const im = canImpact(a, q, data.bom, data.prices).filter((x) => x.delta != null);
              return (
                <div key={a.id} style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 700 }}>{[a.who, a.via, fmtWhen(a.created_at), a.captured_by && `by ${a.captured_by}`].filter(Boolean).join(" · ")}</div>
                    <button onClick={() => onDeleteAnswer(a)} title="Delete this answer" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 13 }}>✕</button>
                  </div>
                  <div style={{ fontSize: 14, color: C.text, marginTop: 4, whiteSpace: "pre-wrap" }}>{a.said}</div>
                  {(numbersText(a) || im.length > 0) && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
                      {numbersText(a) && <span style={{ fontSize: 13, color: C.text2, fontVariantNumeric: "tabular-nums" }}>{numbersText(a)}</span>}
                      {im.map((x) => <Pill key={x.sku_id} C={C} tone={x.delta < 0 ? "teal" : "amber"}>{centsText(x.delta)} · {x.sku_name}</Pill>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <label onBlur={(e) => onFocusLeave(e, () => { if ((decision || "") !== (q.decision || "")) onPatch({ decision: decision || null }); })} style={{ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: C.text2 }}>
            Decision
            <textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={2} placeholder="What we decided, and what changes (price, vendor, recipe)…"
              style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, color: C.text, padding: "8px 10px", font: "inherit", fontSize: 14, resize: "vertical" }} />
          </label>
        </div>
      )}
    </div>
  );
}

const inp = (C) => ({ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 10, color: C.text, padding: "8px 10px", font: "inherit", fontSize: 14, width: "100%", boxSizing: "border-box" });
const lab = (C) => ({ display: "grid", gap: 4, fontSize: 12.5, fontWeight: 700, color: C.text2 });

function Window({ C, title, onClose, onDiscard, children }) {
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, boxShadow: C.shadow, padding: 18, width: "min(620px, 100%)", maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: C.text }}>{title}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onDiscard} style={{ fontSize: 13, background: "none", border: `1px solid ${C.border}`, color: C.text2, borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>Discard</button>
            <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: C.text2, cursor: "pointer", fontSize: 15 }}>✕</button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function AnswerWindow({ C, q, data, onClose, onCommit }) {
  const [d, setD] = useState({ who: "", said: "", price: "", unit: "lb", moq: "", lead_days: "", via: "show" });
  const discard = useCommitOnClose(d, (v) => !!v.said.trim(), (v) => {
    const pick = (q.ask_whom || []).find((a) => a.name && a.name.toLowerCase() === v.who.trim().toLowerCase());
    onCommit({ ...v, vendor_id: pick?.vendor_id || null });
  });
  const set = (p) => setD((x) => ({ ...x, ...p }));
  const preview = canImpact(d, q, data.bom, data.prices).filter((x) => x.delta != null);
  return (
    <Window C={C} title={`Answer · Q${q.num}`} onClose={onClose} onDiscard={() => { discard(); onClose(); }}>
      <div style={{ fontSize: 14, color: C.text, fontWeight: 700, marginBottom: 12 }}>{q.question}</div>
      <div style={{ display: "grid", gap: 10 }}>
        <label style={lab(C)}>Who said it
          <input list="sq-who" value={d.who} onChange={(e) => set({ who: e.target.value })} placeholder="Greenfield · Matt" style={inp(C)} />
          <datalist id="sq-who">{(q.ask_whom || []).map((a) => <option key={a.name} value={a.name} />)}</datalist>
        </label>
        <label style={lab(C)}>What they said
          <textarea autoFocus value={d.said} onChange={(e) => set({ said: e.target.value })} rows={3} style={{ ...inp(C), resize: "vertical" }} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10 }}>
          <label style={lab(C)}>Price<input inputMode="decimal" value={d.price} onChange={(e) => set({ price: e.target.value })} placeholder="$" style={inp(C)} /></label>
          <label style={lab(C)}>Per<select value={d.unit} onChange={(e) => set({ unit: e.target.value })} style={inp(C)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
          <label style={lab(C)}>MOQ<input value={d.moq} onChange={(e) => set({ moq: e.target.value })} placeholder="4 pails" style={inp(C)} /></label>
          <label style={lab(C)}>Lead (days)<input inputMode="numeric" value={d.lead_days} onChange={(e) => set({ lead_days: e.target.value })} style={inp(C)} /></label>
          <label style={lab(C)}>How<select value={d.via} onChange={(e) => set({ via: e.target.value })} style={inp(C)}>{VIA.map((u) => <option key={u}>{u}</option>)}</select></label>
        </div>
        {preview.length > 0 && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{preview.map((x) => <Pill key={x.sku_id} C={C} tone={x.delta < 0 ? "teal" : "amber"}>{centsText(x.delta)} · {x.sku_name}</Pill>)}</div>}
        <MoreInfo style={{ fontSize: 12.5, color: C.text2 }}>Saved when you close the window, once "What they said" has words. A price per kg, lb, g or oz (or the recipe line's own purchase unit) shows what it would mean per can against today's cost.</MoreInfo>
      </div>
    </Window>
  );
}

function QuestionWindow({ C, data, eventId, onClose, onCommit }) {
  const [d, setD] = useState({ question: "", topic: "", context: "", whom: "", sku_id: "", cost_code: "", event_id: eventId || "" });
  const discard = useCommitOnClose(d, (v) => !!v.question.trim(), (v) => onCommit({
    question: v.question.trim(), topic: v.topic.trim() || null, context: v.context.trim() || null,
    sku_id: v.sku_id || null, cost_code: v.cost_code || null, event_id: v.event_id || null,
    ask_whom: v.whom.split(",").map((s) => s.trim()).filter(Boolean).map((s) => { const m = s.match(/^(.*?)\s*#\s*(\w+)$/); return m ? { name: m[1].trim(), booth: m[2] } : { name: s }; }),
  }));
  const set = (p) => setD((x) => ({ ...x, ...p }));
  const skus = [...new Map(data.bom.map((b) => [b.sku_id, b.sku_name])).entries()];
  const lines = data.bom.filter((b) => b.sku_id === d.sku_id);
  return (
    <Window C={C} title="New question" onClose={onClose} onDiscard={() => { discard(); onClose(); }}>
      <div style={{ display: "grid", gap: 10 }}>
        <label style={lab(C)}>Question<textarea autoFocus value={d.question} onChange={(e) => set({ question: e.target.value })} rows={2} style={{ ...inp(C), resize: "vertical" }} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label style={lab(C)}>Topic<input value={d.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Pear concentrate" style={inp(C)} /></label>
          <label style={lab(C)}>Show<select value={d.event_id} onChange={(e) => set({ event_id: e.target.value })} style={inp(C)}><option value="">—</option>{data.events.slice().sort((a, b) => String(b.event_date).localeCompare(String(a.event_date))).map((e) => <option key={e.id} value={e.id}>{e.name} · {fmtDay(e.event_date)}</option>)}</select></label>
        </div>
        <label style={lab(C)}>Ask whom<input value={d.whom} onChange={(e) => set({ whom: e.target.value })} placeholder="Victoria Dale #3465, Native Development" style={inp(C)} /></label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label style={lab(C)}>SKU<select value={d.sku_id} onChange={(e) => set({ sku_id: e.target.value, cost_code: "" })} style={inp(C)}><option value="">—</option>{skus.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label style={lab(C)}>Recipe line<select value={d.cost_code} onChange={(e) => set({ cost_code: e.target.value })} style={inp(C)} disabled={!d.sku_id}><option value="">—</option>{lines.map((l) => <option key={l.id} value={l.cost_code}>{l.ingredient} ({l.cost_code})</option>)}</select></label>
        </div>
        <label style={lab(C)}>What we know now<textarea value={d.context} onChange={(e) => set({ context: e.target.value })} rows={3} style={{ ...inp(C), resize: "vertical" }} /></label>
      </div>
    </Window>
  );
}
