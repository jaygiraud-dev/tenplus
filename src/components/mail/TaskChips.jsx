import { useState } from "react";
import { Card, Pill } from "../ui";
import { tone } from "../ui";
import { KIND, TASK_KINDS, TASK_RULES, chipDetail, chipHue, isOverdue, whatAfterVerb, formNote, invoiceState } from "../../lib/mailTasks";

export function AskPill({ C, a, prefix, onDismiss }) {
  return (
    <Pill C={C} tone={a.by === "us" ? "rose" : "amber"} style={{ whiteSpace: "normal", maxWidth: "100%", minWidth: 0, borderRadius: 14, lineHeight: 1.35, alignItems: "flex-start" }}>
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{prefix}{a.what}</span>
      {onDismiss && <button type="button" onClick={(e) => { e.stopPropagation(); onDismiss(a); }} title="Remove this line" aria-label="Remove this line" style={{ border: "none", background: "transparent", color: "inherit", font: "inherit", fontWeight: 800, cursor: "pointer", marginLeft: 2, padding: "0 2px", flex: "none" }}>✕</button>}
    </Pill>
  );
}

export function TaskChip({ C, t, act, compact }) {
  const K = KIND[t.kind] || KIND.send;
  const h = chipHue(t.kind, C.mode);
  const late = isOverdue(t);
  const detail = chipDetail(t);
  const what = whatAfterVerb(t);
  const payable = t.kind === "pay" && t.invoice && t.invoice.status === "pending";
  const askable = !!act?.askInvoice && invoiceState(t) === "missing";
  const btn = { border: "none", background: "transparent", color: h.fg, font: "inherit", fontWeight: 800, cursor: "pointer", borderRadius: 999, minWidth: 26, height: 26, padding: "0 6px", flex: "none" };
  const title = `${K.label}: ${t.what}${detail ? ` · ${detail}` : ""}${t.gantt_id ? " — a Gantt task" : ""}`;
  return (
    <span title={title} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 0, maxWidth: "100%", minWidth: 0, boxSizing: "border-box", background: h.bg, color: h.fg, borderRadius: 14, padding: act ? "2px 4px 2px 11px" : "3px 11px", fontSize: 12.5, fontWeight: 700, boxShadow: late ? `0 0 0 1.5px ${C.roseFill}` : "none" }}>
      <span aria-hidden="true">{K.icon}</span>
      <span style={{ fontWeight: 800, whiteSpace: "nowrap" }}>{K.label}</span>
      {!compact && what && <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{what}</span>}
      {detail && <span style={{ fontWeight: 600, opacity: 0.85, minWidth: 0, overflowWrap: "anywhere" }}>· {detail}</span>}
      {act && (payable
        ? <button onClick={(e) => { e.stopPropagation(); act.pay(t.invoice); }} title="Mark the invoice paid — Finance's own form" style={{ ...btn, textDecoration: "underline" }}>Mark paid…</button>
        : askable
        ? <button onClick={(e) => { e.stopPropagation(); act.askInvoice(t); }} title="No invoice yet — draft a reply asking them for it" style={{ ...btn, textDecoration: "underline", whiteSpace: "nowrap" }}>Ask for invoice…</button>
        : <button onClick={(e) => { e.stopPropagation(); act.done(t); }} aria-label={`Done: ${t.what}`} title="Done — ticks its Gantt task too" style={btn}>✓</button>)}
      {act && <button onClick={(e) => { e.stopPropagation(); act.dismiss(t); }} aria-label={`Not a task: ${t.what}`} title="Not a task — never shown again for this email" style={btn}>✕</button>}
    </span>
  );
}

export function TaskChips({ C, tasks, act, compact, style }) {
  const [leaving, setLeaving] = useState(new Set());
  if (!tasks?.length) return null;
  const wrap = act && {
    done: (t) => { setLeaving((s) => new Set(s).add(t.id)); setTimeout(() => act.done(t), 170); },
    dismiss: (t) => { setLeaving((s) => new Set(s).add(t.id)); setTimeout(() => act.dismiss(t), 170); },
    pay: act.pay,
    askInvoice: act.askInvoice,
  };
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 6, ...style }}>
      {tasks.map((t) => <span key={`${t.thread_id || ""}${t.id}`} className={leaving.has(t.id) ? "tv-out" : undefined} style={{ maxWidth: "100%", display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <TaskChip C={C} t={t} act={wrap} compact={compact} />
        {!compact && <FormNote C={C} t={t} act={act} />}
      </span>)}
    </span>
  );
}

export function YourMove({ C, tasks, asks = [], act, onAskDismiss }) {
  const [leaving, setLeaving] = useState(new Set());
  if (!tasks?.length && !asks.length) return null;
  const go = (t, fn) => { setLeaving((s) => new Set(s).add(t.id)); setTimeout(() => fn(t), 170); };
  const btn = { border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 13, fontWeight: 800, cursor: "pointer", borderRadius: 999, minWidth: 36, height: 32, padding: "0 10px", flex: "none" };
  const quiet = { ...btn, color: C.text2 };
  const line = (key, icon, text, detail, buttons, late, extra) => (
    <div key={key} className={leaving.has(key) ? "tv-out" : undefined} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0", borderTop: "1px solid " + C.border }}>
      <span aria-hidden="true" style={{ fontSize: 15, width: 20, textAlign: "center", flex: "none" }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: C.text, lineHeight: 1.35, overflowWrap: "anywhere" }}>{text}</span>
        {detail && <span style={{ display: "block", fontSize: 12.5, color: late ? C.rose : C.text2, marginTop: 2 }}>{detail}</span>}
        {extra}
      </span>
      <span style={{ display: "flex", gap: 6, flex: "none" }}>{buttons}</span>
    </div>
  );
  return (
    <div style={{ marginTop: 4 }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: C.text2, marginBottom: 2 }}>Yours</div>
      {tasks.map((t) => {
        const K = KIND[t.kind] || KIND.send;
        const payable = t.kind === "pay" && t.invoice && t.invoice.status === "pending";
        const askable = !!act?.askInvoice && invoiceState(t) === "missing";
        const late = isOverdue(t);
        const buttons = act && <>
          {payable ? <button onClick={() => act.pay(t.invoice)} title="Mark the invoice paid — Finance's own form" style={btn}>Mark paid…</button>
            : askable ? <button onClick={() => act.askInvoice(t)} title="No invoice yet — draft a reply asking them for it" style={btn}>Ask for invoice…</button>
            : <button onClick={() => go(t, act.done)} aria-label={`Done: ${t.what}`} title="Done — ticks its Gantt task too" style={btn}>✓</button>}
          <button onClick={() => go(t, act.dismiss)} aria-label={`Not a task: ${t.what}`} title="Not a task — never shown again for this email" style={quiet}>✕</button>
        </>;
        const detail = [chipDetail(t), late ? "overdue" : ""].filter(Boolean).join(" · ");
        return line(t.id, K.icon, t.what, detail, buttons, late, <FormNote C={C} t={t} act={act} />);
      })}
      {asks.map((a, i) => line(`ask${i}`, "•", a.what, "", onAskDismiss && <button onClick={() => onAskDismiss(a)} aria-label="Remove this line" title="Remove this line" style={quiet}>✕</button>))}
    </div>
  );
}

function FormNote({ C, t, act }) {
  const n = formNote(t);
  if (!n) return null;
  const f = t.form;
  const link = { border: "none", background: "none", padding: 0, font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.tealText, cursor: "pointer", textDecoration: "underline" };
  return (
    <span style={{ display: "inline-flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12.5 }}>
      <span title={f.left?.length ? `Left for you: ${f.left.join(", ")}` : undefined} style={{ fontWeight: 700, color: tone(C, n.tone).fg }}>📝 {n.text}</span>
      {f.drive_link && <a href={f.drive_link} target="_blank" rel="noreferrer" style={{ ...link, textDecoration: "underline" }}>Open the form</a>}
      {f.draft_id && act?.openDraft && <button onClick={(e) => { e.stopPropagation(); act.openDraft(f.draft_id); }} style={link}>Open the reply draft</button>}
      {f.status === "error" && act?.fill && <button onClick={(e) => { e.stopPropagation(); act.fill(t); }} style={link}>Fill again</button>}
    </span>
  );
}

export function TaskRules({ C, onClose }) {
  const li = { fontSize: 14, color: C.text2, lineHeight: 1.5 };
  return (
    <div className="tv-enter"><Card C={C} title="How tasks are found" right={<button onClick={onClose} aria-label="Close" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 15, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 24 }}>
        <section>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 800, color: C.text }}>The tags</h3>
          {TASK_KINDS.map((k) => (
            <div key={k.key} style={{ display: "flex", gap: 12, padding: "8px 0", borderTop: "1px solid " + C.border, alignItems: "flex-start" }}>
              <span style={{ width: 150, flex: "none" }}><TaskChip C={C} t={{ id: k.key, kind: k.key, what: "" }} compact /></span>
              <span style={li}>{k.catches}.<br /><span style={{ color: C.faint }}>Clears: {k.clears}.</span></span>
            </div>
          ))}
        </section>
        <section>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 800, color: C.text }}>The rules</h3>
          {TASK_RULES.map((r) => <div key={r.key} style={{ ...li, padding: "5px 0", borderTop: "1px solid " + C.border }}>{r.rule}</div>)}
          <div style={{ fontSize: 12.5, color: C.faint, marginTop: 14 }}>A ringed tag is past its due date. The kinds and rules live in src/lib/mailTasks.js; this panel reads them from there.</div>
        </section>
      </div>
    </Card></div>
  );
}
