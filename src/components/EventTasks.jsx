import { useState, useEffect, useCallback } from "react";
import { appendGanttTask, patchGanttTask, applyGanttOps } from "../lib/ganttPatch";
import { docTasks, tasksForEvent, newEventTask, eventTaskDue } from "../lib/eventChecklist";
import { projectIdsFor } from "../lib/eventProject";

const OWNERS = [["hendra", "Hendra"], ["dylan", "Dylan"], ["both", "Both"]];

export async function removeEventTasks(supabase, eventId) {
  const { data } = await supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle();
  const all = docTasks(data?.tasks);
  const ids = [...tasksForEvent(all, eventId).map((t) => t.id), ...projectIdsFor(all, eventId)];
  if (ids.length) await applyGanttOps(supabase, { remove: ids });
}

export default function EventTasks({ C, supabase, event, iS, bP }) {
  const [tasks, setTasks] = useState([]);
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const [owner, setOwner] = useState("hendra");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!event?.id) return undefined;
    let alive = true, t = null;
    const load = () => supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle()
      .then(({ data }) => { if (alive && data) setTasks(tasksForEvent(docTasks(data.tasks), event.id)); });
    load();
    const ch = supabase.channel("event_tasks_" + event.id)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tenplus", filter: "id=eq.2" }, () => { clearTimeout(t); t = setTimeout(load, 300); })
      .subscribe();
    return () => { alive = false; clearTimeout(t); supabase.removeChannel(ch); };
  }, [supabase, event?.id]);

  const run = useCallback(async (job) => {
    try { const doc = await job(); setErr(""); if (doc) setTasks(tasksForEvent(docTasks(doc), event.id)); }
    catch (e) { setErr(e.message || "Couldn't save."); }
  }, [event?.id]);

  const add = () => {
    const n = name.trim();
    if (!n) return;
    const task = newEventTask({ id: crypto.randomUUID(), event, name: n, due: due || null, owner });
    setName(""); setDue("");
    run(() => appendGanttTask(supabase, task));
  };
  const tick = (t) => run(() => patchGanttTask(supabase, t.id, (x) => ({ ...x, s: x.s === "done" ? "todo" : "done" })));
  const remove = (t) => run(() => applyGanttOps(supabase, { remove: [t.id] }));

  if (!event?.id) return <div style={{ fontSize: 13, color: C.muted, marginBottom: 8 }}>Save the event (give it a name and close) to add tasks.</div>;
  return (
    <div style={{ marginBottom: 8 }}>
      {tasks.map((t) => {
        const done = t.s === "done";
        return (
          <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 13.5 }}>
            <input type="checkbox" checked={done} onChange={() => tick(t)} />
            <span style={{ flex: 1, color: done ? C.muted : C.text, textDecoration: done ? "line-through" : "none" }}>{t.name}</span>
            <span style={{ fontSize: 12.5, color: C.muted, whiteSpace: "nowrap" }}>{eventTaskDue(t)} · {t.o === "both" ? "Both" : t.o === "dylan" ? "Dylan" : "Hendra"}</span>
            <button onClick={() => remove(t)} title="Delete task" style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14 }}>✕</button>
          </div>
        );
      })}
      {tasks.length === 0 && <div style={{ fontSize: 13, color: C.muted, marginBottom: 6 }}>No tasks yet.</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Add a task…" style={{ ...iS, flex: 1 }} />
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} title="Due (blank = the event's first day)" style={{ ...iS, width: 140 }} />
        <select value={owner} onChange={(e) => setOwner(e.target.value)} style={{ ...iS, width: 84 }}>{OWNERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button onClick={add} style={bP}>Add</button>
      </div>
      {err && <div style={{ fontSize: 13, color: "#FF6B6B", marginTop: 4 }}>{err}</div>}
    </div>
  );
}
