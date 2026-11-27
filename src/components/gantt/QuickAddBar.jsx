import { useState } from "react";
import { authFetch } from "../../lib/authFetch.js";
import { quickContext, normalizeQuick, fallbackDecision, placeQuick, placedText, dueChips } from "../../lib/quickTask.js";

export async function decideQuick(input, { allTasks, me }) {
  const context = quickContext({ gantt: allTasks || [], me: me || "dylan" });
  let decision = fallbackDecision({ text: input.text, me: me || "dylan" });
  try {
    const r = await authFetch("/.netlify/functions/quick-task", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: input.text, due: input.due, start: input.start, context }) });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.decision) decision = normalizeQuick(j.decision, context, { ...input, me: me || "dylan" });
  } catch {  }
  return decision;
}

export function writeQuick(input, decision, { allTasks, onPatch, onRestore, onDelete }) {
  const project = decision.placement === "into" ? (allTasks || []).find((t) => t.id === decision.project_id) : null;
  const plan = placeQuick({ ...input, id: crypto.randomUUID() }, decision, { project });
  if (plan.mode === "into") {
    const next = plan.apply(project);
    const patch = { n: next.n };
    if (next.start !== project.start) patch.start = next.start;
    if (next.end !== project.end) patch.end = next.end;
    onPatch(project.id, patch);
    return { text: placedText(decision, project), undo: () => onRestore(project), own: () => { onRestore(project); return writeQuick(input, { ...decision, placement: "own", project_id: "" }, { allTasks, onPatch, onRestore, onDelete }); } };
  }
  onRestore(plan.task);
  return { text: `${placedText(decision, null)}: ${plan.task.name}`, undo: () => onDelete(plan.task.id) };
}

export default function QuickAddBar({ C, onAdd }) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const chips = dueChips();
  const ok = text.trim() && !busy;
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    await onAdd({ text: text.trim(), due, start: "" });
    setBusy(false); setText(""); setDue("");
  };
  const chip = (on) => ({ border: "1px solid " + (on ? C.text : C.border), background: on ? C.text : "transparent", color: on ? C.bg : C.text2, borderRadius: 8, padding: "5px 10px", font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" });
  return (
    <div data-quick-add style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: "1 1 520px", minWidth: 0 }}>
      <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go(); }}
        placeholder="Quick add a task — it goes into the project it belongs to" aria-label="Quick add a task"
        style={{ flex: "1 1 260px", minWidth: 200, padding: "8px 12px", borderRadius: 10, border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 14 }} />
      {chips.map((c) => <button key={c.label} type="button" onClick={() => setDue(due === c.day ? "" : c.day)} aria-pressed={due === c.day} style={chip(due === c.day)}>{c.label}</button>)}
      <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Quick add due date"
        style={{ padding: "5px 8px", borderRadius: 8, border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 13 }} />
      <button type="button" onClick={go} disabled={!ok}
        style={{ border: "none", background: C.text, color: C.bg, borderRadius: 10, padding: "8px 14px", font: "inherit", fontSize: 14, fontWeight: 800, cursor: ok ? "pointer" : "default", opacity: ok ? 1 : 0.5 }}>{busy ? "Finding where it goes…" : "Add"}</button>
    </div>
  );
}
