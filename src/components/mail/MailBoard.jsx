import { useState } from "react";
import { Card, Pill, Segmented, Skeleton, Button } from "../ui";
import { TURN, ageText, ageTone } from "../../lib/mailbox";
import { hiddenDupes, shownTasks, shownAsks } from "../../lib/mailTasks";
import { TaskChips, TaskRules, AskPill } from "./TaskChips";

export default function MailBoard({ C, heading, rows, loading, filter, setFilter, onOpen, onReply, onDone, syncedAt, onSync, syncing, runVendors, onLink, taskAct }) {
  const [leaving, setLeaving] = useState(new Set());
  const [rules, setRules] = useState(false);
  const hide = hiddenDupes(rows || []);
  const tasksOf = (r) => shownTasks(r, hide);
  const shown = (rows || []).filter((r) => filter === "all" || (filter === "tasks" ? tasksOf(r).length > 0 : r.whose_turn === filter));
  const n = (t) => (rows || []).filter((r) => r.whose_turn === t).length;
  const nTasks = (rows || []).filter((r) => tasksOf(r).length).length;
  const done = (r) => { setLeaving((s) => new Set(s).add(r.thread_id)); setTimeout(() => onDone(r), 170); };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
    {rules && <TaskRules C={C} onClose={() => setRules(false)} />}
    <Card C={C} flush
      title={<span style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {heading && <span style={{ fontSize: 17, fontWeight: 800, color: C.text }}>{heading}</span>}
        <Segmented C={C} label="Show" value={filter} onChange={setFilter} options={[
          { value: "us", label: `Waiting on you · ${n("us")}` },
          { value: "them", label: `Waiting on them · ${n("them")}` },
          { value: "tasks", label: `With tasks · ${nTasks}` },
          { value: "all", label: "All open" },
        ]} />
        <button onClick={() => setRules((v) => !v)} aria-expanded={rules} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 700, color: C.tealText, cursor: "pointer" }}>ⓘ How tasks are found</button>
      </span>}
      right={<span style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <span style={{ fontSize: 12.5, color: syncedAt && Date.now() - new Date(syncedAt).getTime() > 20 * 60000 ? C.amber : C.faint }}>{syncedAt ? `Updated ${ageText(syncedAt)} ago` : "Not synced yet"}</span>
        <Button C={C} onClick={onSync} disabled={syncing} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>{syncing ? "Reading mail…" : "↻ Update"}</Button>
      </span>}>
      {loading && !rows ? <div style={{ padding: 20 }}><Skeleton C={C} rows={6} /></div> : !shown.length
        ? <div style={{ padding: "22px 20px", fontSize: 14, color: C.text2 }}>{filter === "us" ? "Nothing is waiting on you." : filter === "them" ? "You aren't waiting on anyone." : filter === "tasks" ? "No open tasks in your email." : "No open conversations."}</div>
        : shown.map((r, i) => {
          const turn = TURN[r.whose_turn] || TURN.none;
          const who = r.counterpart_name || r.counterpart_email || "Unknown";
          const ageT = r.whose_turn === "none" ? null : ageTone(r.last_message_at);
          return (
            <div key={r.thread_id} className={leaving.has(r.thread_id) ? "tv-out" : undefined}
              style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: "14px 20px", borderTop: i ? "1px solid " + C.border : "none", flexWrap: "wrap" }}>
              <div style={{ width: 92, flex: "none", paddingTop: 2 }}><Pill C={C} tone={turn.tone} strong>{turn.short}</Pill></div>
              <button onClick={() => onOpen(r)} style={{ flex: 1, minWidth: 240, textAlign: "left", border: "none", background: "none", padding: 0, font: "inherit", cursor: "pointer", color: C.text, display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 15 }}>{who}</strong>
                  {r.vendor_name && <span style={{ fontSize: 12.5, color: C.tealText, fontWeight: 700 }}>{r.vendor_name}</span>}
                  <span style={{ fontSize: 13, color: C.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 420 }}>{r.subject}</span>
                </span>
                {r.last_said && <span style={{ fontSize: 14, color: C.text2 }}>{r.last_said}{r.needs_summary ? " · updating…" : ""}</span>}
                {shownAsks(r).length > 0 && (
                  <span style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                    {shownAsks(r).map((a, j) => <AskPill key={j} C={C} a={a} prefix={a.by === "us" ? "You: " : "Them: "} onDismiss={taskAct && ((x) => taskAct(r.thread_id).askDismiss(r.thread_id, x))} />)}
                  </span>
                )}
              </button>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flex: "none" }}>
                {runVendors?.has(r.vendor_id)
                  ? <span title="A Run 1 supplier — on Mail › Status" style={{ fontSize: 12, fontWeight: 800, color: C.bg, background: C.tealText, padding: "2px 9px", borderRadius: 999 }}>Run 1</span>
                  : r.pipeline === "run1"
                    ? <button onClick={() => onLink?.(r.thread_id, null)} aria-label="Unlink from Run 1" title="Unlink from Run 1" style={{ font: "inherit", fontSize: 12, fontWeight: 800, color: C.bg, background: C.tealText, border: "none", padding: "2px 9px", borderRadius: 999, cursor: "pointer" }}>Run 1 ✕</button>
                    : onLink && <button onClick={() => onLink(r.thread_id, "run1")} title="Run 1 waits on this conversation — show it on Status" style={{ font: "inherit", fontSize: 12, fontWeight: 700, color: C.text2, background: "transparent", border: "1px dashed " + C.borderLight, padding: "1px 8px", borderRadius: 999, cursor: "pointer" }}>+ Run 1</button>}
                                <span style={{ fontSize: 12.5, fontWeight: 700, color: ageT === "rose" ? C.rose : ageT === "amber" ? C.amber : C.faint, minWidth: 44, textAlign: "right" }}>{ageText(r.last_message_at)}</span>
                {r.whose_turn === "us" && <Button C={C} onClick={() => onReply(r)} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }}>Reply</Button>}
                <button onClick={() => done(r)} aria-label="Done — take it off the board" title="Done — off the board until a new message" style={{ border: "none", background: "transparent", color: C.text2, fontSize: 15, width: 32, height: 32, borderRadius: 8, cursor: "pointer" }}>✕</button>
              </div>
              {tasksOf(r).length > 0 && <TaskChips C={C} tasks={tasksOf(r)} act={taskAct?.(r.thread_id)} style={{ flexBasis: "100%", paddingLeft: 106 }} />}
            </div>
          );
        })}
    </Card>
    </div>
  );
}
