import { useEffect, useMemo, useState } from "react";
import { PageHeader, Card, Tile, TileRow, Pill, Button, Skeleton } from "../ui.jsx";
import MoreInfo from "../MoreInfo.jsx";
import { planProgress, planMilestones, isBuyersMilestone, STATUS, PLAN_FROM, PLAN_TO } from "../../lib/planProgress.js";
import { changeGanttDoc } from "../../lib/ganttPatch.js";
import { loadScoreboard } from "../../lib/scoreboardData.js";
import { firstTimeBuyers, pace, TARGET } from "../../lib/scoreboard.js";
import { openApp } from "../../lib/appNav.js";
import { useProductionDate } from "../../lib/productionDateData.js";

const OWNER = { dylan: "Dylan", hendra: "Hendra", both: "Both" };
const pct = (x) => Math.round(x * 100) + "%";
const short = (iso) => { if (!iso) return ""; const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" }); };
const toList = () => openApp({ tab: "timeline", view: "list" });

function PaceBar({ C, progress, elapsed, tone }) {
  const fill = tone === "rose" ? C.roseFill : tone === "amber" ? C.amberDot : tone === "teal" ? C.teal : C.faint;
  return (
    <div aria-hidden="true" style={{ position: "relative", height: 10, borderRadius: 6, background: C.inset, flex: 1, minWidth: 120 }}>
      <div style={{ width: pct(progress), height: "100%", borderRadius: 6, background: fill, transition: "width 500ms" }} />
      {elapsed != null && elapsed > 0 && elapsed < 1 && <div title="Time gone" style={{ position: "absolute", top: -3, bottom: -3, left: pct(elapsed), width: 2, background: C.text, borderRadius: 1 }} />}
    </div>
  );
}

function StatusPill({ C, status }) {
  const s = STATUS[status] || STATUS.not_started;
  return <Pill C={C} tone={s.tone} strong={status === "behind"}>{s.label}</Pill>;
}

const KIND = { launch: "Launch", production: "Production", milestone: "Milestone", event: "Event" };
const openFor = (m) => {
  if (m.kind === "event") return openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "events" } });
  if (m.kind === "production") return openApp({ tab: "powerman", jacuzzi: { layer: "supply", supplySub: "purchasing" } });
  return openApp({ tab: "timeline", view: m.task ? "list" : "gantt" });
};
const when = (m) => (m.status === "done" ? "Done" : m.status === "late" ? `${-m.days}d late` : m.days === 0 ? "Today" : m.days === 1 ? "Tomorrow" : `in ${m.days} days`);

function Milestones({ C, list, buyers, onPace, supabase }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [err, setErr] = useState(null);
  const add = async () => {
    const n = name.trim();
    if (!n || !date) { setAdding(false); return; }
    const [y, mo, d] = date.split("-").map(Number);
    const t = { id: "tgt_" + Date.now().toString(36), ws: "growth", name: n, date: new Date(y, mo - 1, d).getTime(), src: "launch-plan" };
    try {
      await changeGanttDoc(supabase, (raw) => { const doc = typeof raw === "string" ? JSON.parse(raw) : raw; if (!doc || Array.isArray(doc)) return null; return JSON.stringify({ ...doc, targets: [...(doc.targets || []), t] }); });
      setName(""); setDate(""); setAdding(false); setErr(null);
    } catch (e) { setErr(e.message || String(e)); }
  };
  const field = { padding: "7px 10px", fontSize: 14, background: C.inputBg, color: C.text, border: "1px solid " + C.border, borderRadius: 8, font: "inherit" };
  return (
    <Card C={C} flush title="Milestones" right={!adding && <button onClick={() => setAdding(true)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 14, fontWeight: 700, color: C.tealText, cursor: "pointer" }}>+ Milestone</button>}>
      {adding && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "4px 20px 14px" }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Milestone" aria-label="Milestone name" onKeyDown={(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} style={{ ...field, flex: "1 1 220px" }} />
          <input type="date" value={date} min={PLAN_FROM} max={PLAN_TO} onChange={(e) => setDate(e.target.value)} aria-label="Milestone date" style={field} />
          <Button C={C} kind="primary" onClick={add} disabled={!name.trim() || !date}>Add</Button>
          <button onClick={() => { setAdding(false); setName(""); setDate(""); }} style={{ background: "none", border: "none", color: C.text2, font: "inherit", fontSize: 13, cursor: "pointer" }}>Cancel</button>
          {err && <span style={{ fontSize: 13, color: C.rose }}>Couldn't add — {err}</span>}
        </div>
      )}
      {list.length === 0 && !adding && <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>No milestones in the plan's window yet.</div>}
      {list.map((m, i) => {
        const past = m.status !== "upcoming";
        const tone = m.status === "late" ? C.rose : m.status === "done" ? C.teal : m.days <= 14 ? C.text : C.text2;
        const live = isBuyersMilestone(m) && buyers ? `${buyers.total} / 100${onPace?.started ? (onPace.onPace ? " · on pace" : " · behind pace") : ""}` : null;
        return (
          <button key={m.key} data-milestone={m.key} onClick={() => openFor(m)}
            style={{ display: "flex", width: "100%", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "11px 20px", border: "none", borderTop: (i || adding) ? "1px solid " + C.border : "none", background: "none", textAlign: "left", font: "inherit", cursor: "pointer", opacity: m.status === "done" ? 0.6 : 1 }}>
            <span style={{ width: 64, fontSize: 13, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }}>{new Date(m.date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
            <span aria-hidden="true" style={{ width: 10, height: 10, transform: "rotate(45deg)", borderRadius: 2, flexShrink: 0, background: m.status === "late" ? C.roseFill : m.status === "done" ? C.teal : m.kind === "launch" ? C.text : "transparent", border: "2px solid " + (m.status === "late" ? C.roseFill : m.status === "done" ? C.teal : C.text) }} />
            <span style={{ flex: "1 1 220px", minWidth: 0, fontSize: 14.5, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: m.status === "done" && m.done ? "line-through" : "none" }}>{m.name}</span>
            {live && <span style={{ fontSize: 13, fontWeight: 700, color: onPace?.started && !onPace.onPace ? C.rose : C.text2, whiteSpace: "nowrap" }}>{live}</span>}
            <span style={{ fontSize: 12.5, color: C.faint, whiteSpace: "nowrap", minWidth: 74 }}>{KIND[m.kind]}</span>
            <span style={{ fontSize: 13, fontWeight: past ? 700 : 600, color: tone, whiteSpace: "nowrap", minWidth: 80, textAlign: "right" }}>{when(m)}</span>
          </button>
        );
      })}
    </Card>
  );
}

export default function PlanProgress({ C, supabase }) {
  const [tasks, setTasks] = useState(null);
  const [targets, setTargets] = useState([]);
  const [events, setEvents] = useState([]);
  const prodState = useProductionDate(supabase);
  const prodDate = prodState?.date || null, prodTentative = !!prodState?.tentative;
  const [sales, setSales] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => supabase.from("tenplus").select("tasks").eq("id", 2).maybeSingle().then(({ data, error }) => {
      if (!alive) return;
      if (error) { setErr(error.message); return; }
      const doc = data?.tasks ? (typeof data.tasks === "string" ? JSON.parse(data.tasks) : data.tasks) : null;
      setTasks(Array.isArray(doc) ? doc : doc?.tasks || []);
      setTargets(Array.isArray(doc?.targets) ? doc.targets : []);
    });
    load();
    supabase.from("events").select("id, name, event_date, end_date, status, plan_key").then(({ data }) => { if (alive && Array.isArray(data)) setEvents(data); });
    loadScoreboard(supabase).then((d) => { if (alive && !d?.error) setSales(d); }).catch(() => {});
    const ch = supabase.channel("plan_progress").on("postgres_changes", { event: "*", schema: "public", table: "tenplus", filter: "id=eq.2" }, load).subscribe();
    return () => { alive = false; supabase.removeChannel(ch); };
  }, [supabase]);

  const P = useMemo(() => (tasks ? planProgress(tasks) : null), [tasks]);
  const buyers = useMemo(() => (sales ? firstTimeBuyers(sales) : null), [sales]);
  const onPace = buyers ? pace(buyers.total) : null;
  const M = useMemo(() => (tasks ? planMilestones({ targets, tasks, events, productionDate: prodDate, productionTentative: prodTentative }) : []), [tasks, targets, events, prodDate, prodTentative]);

  return (
    <div style={{ margin: "0 auto", padding: "8px 20px 60px" }}>
      <PageHeader C={C} eyebrow="Launch plan" title="Are we on track?"
        info={<MoreInfo inline style={{ fontSize: 13, fontFamily: "inherit", fontWeight: 400 }}>Read live from the Gantt: every task linked to the Launch Plan, the Florida + marketing launch set and the seven campaigns. A task counts as done, or by the share of its subtasks ticked; it is late when the date it's filed by has passed. Each bar is work done; the dark line is how much of that phase's time has gone. At risk = nothing late yet, but work done trails time gone by 20 points or more. The Scoreboard tab says whether the plan is working.</MoreInfo>}
        right={<Button C={C} onClick={toList}>Open the List ›</Button>} />

      {err && <Card C={C}><div style={{ color: C.rose, fontSize: 14 }}>Couldn't read the Gantt — {err}</div></Card>}
      {!P && !err && <Card C={C}><Skeleton C={C} rows={4} /></Card>}

      {P && (
        <>
          <TileRow min={190}>
            <Tile C={C} loud={P.overall.status === "behind"} tone={P.overall.status === "behind" ? "rose" : "teal"}
              value={P.overall.status === "behind" ? P.overall.overdue : "✓"} label={P.overall.status === "behind" ? `Behind · ${P.overall.overdue === 1 ? "task" : "tasks"} late` : "On track"}
              sub={P.overall.status === "behind" ? "See what's late below" : "Nothing late"}
              onClick={P.overdue.length ? () => document.getElementById("pp-late")?.scrollIntoView({ behavior: "smooth" }) : undefined} />
            <Tile C={C} tone="violet" value={pct(P.overall.progress)} label="Of the plan done" sub={`${P.overall.done} of ${P.overall.total} tasks`} />
            {P.current && <Tile C={C} tone={STATUS[P.current.status]?.tone || "teal"} value={pct(P.current.progress)} label={`${P.current.label} done`} sub={`${pct(P.current.elapsed)} of its time gone`} />}
            <Tile C={C} tone="gold" value={buyers ? buyers.total : "—"} unit={`/ ${TARGET.buyers}`} label="First-time buyers"
              sub={!onPace ? "Loading…" : onPace.started ? `${onPace.onPace ? "On pace" : "Behind pace"} · ${onPace.expected} by today` : `Counting from ${short(TARGET.from)}`}
              onClick={() => openApp({ tab: "powerman", jacuzzi: { layer: "marketing", marketingSub: "scoreboard" } })} />
            <Tile C={C} value={P.launch.days > 0 ? P.launch.days : "Live"} unit={P.launch.days > 0 ? "days" : null} label={P.launch.days > 0 ? `To launch · ${short(P.launch.date)}` : `Launched ${short(P.launch.date)}`} />
          </TileRow>

          <Card C={C} flush title="Phases" right={<span style={{ fontSize: 12.5, color: C.faint }}>bar = done · line = time gone</span>}>
            {P.phases.map((p, i) => (
              <div key={p.key} data-phase={p.key} style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "14px 20px", borderTop: i ? "1px solid " + C.border : "none", background: p.current ? C.inset : "transparent" }}>
                <div style={{ width: 150, minWidth: 120 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{p.label}{p.current ? <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text2 }}> · now</span> : null}</div>
                  <div style={{ fontSize: 12.5, color: C.faint }}>{short(p.from)} – {short(p.to)}</div>
                </div>
                <PaceBar C={C} progress={p.progress} elapsed={p.current ? p.elapsed : null} tone={STATUS[p.status]?.tone} />
                <span style={{ fontSize: 14, color: C.text, minWidth: 92, textAlign: "right", fontVariantNumeric: "tabular-nums" }}><b>{p.done}</b> of {p.total} done</span>
                <span style={{ minWidth: 70, fontSize: 13, color: p.overdue ? C.rose : C.faint, fontWeight: p.overdue ? 700 : 400 }}>{p.overdue ? `${p.overdue} late` : "—"}</span>
                <StatusPill C={C} status={p.status} />
              </div>
            ))}
            {P.unscheduled > 0 && <div style={{ padding: "10px 20px 14px", fontSize: 13, color: C.faint, borderTop: "1px solid " + C.border }}>{P.unscheduled} plan task{P.unscheduled === 1 ? " has" : "s have"} no date yet — in the List's No date group.</div>}
          </Card>

          <div style={{ height: 20 }} />
          <Card C={C} flush title="Campaigns">
            {P.campaigns.length === 0 && <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>No campaigns on the Gantt yet — Content › Plan a campaign adds one.</div>}
            {P.campaigns.map((c, i) => (
              <div key={c.id} data-campaign={c.campaign} style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "13px 20px", borderTop: i ? "1px solid " + C.border : "none" }}>
                <div style={{ width: 220, minWidth: 160 }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>{c.name.replace(/ campaign$/, "")}</div>
                  <div style={{ fontSize: 12.5, color: C.faint }}>{c.launch ? "Launches " + short(c.launch) : ""}</div>
                </div>
                <PaceBar C={C} progress={c.progress} tone={STATUS[c.status]?.tone} />
                <span style={{ fontSize: 14, color: C.text, minWidth: 92, textAlign: "right", fontVariantNumeric: "tabular-nums" }}><b>{c.done}</b> of {c.total} steps</span>
                <span style={{ flex: "1 1 200px", minWidth: 0, fontSize: 13, color: c.status === "behind" ? C.rose : C.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.next ? `Next: ${c.next.text}${c.next.due ? " · " + short(c.next.due) : ""}` : "All steps done"}
                </span>
                <StatusPill C={C} status={c.status} />
              </div>
            ))}
          </Card>

          <div style={{ height: 20 }} />
          <Milestones C={C} list={M} buyers={buyers} onPace={onPace} supabase={supabase} />

          <div style={{ height: 20 }} />
          <Card C={C} flush id="pp-late" title="What's late" right={P.overdue.length > 6 ? <button onClick={toList} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 14, fontWeight: 700, color: C.tealText, cursor: "pointer" }}>All {P.overdue.length} in the List ›</button> : null}>
            {P.overdue.length === 0 && <div style={{ padding: "4px 20px 18px", fontSize: 14, color: C.text2 }}>Nothing late.</div>}
            {P.overdue.slice(0, 6).map((o, i) => (
              <button key={o.id} onClick={toList} data-late={o.id} style={{ display: "flex", width: "100%", alignItems: "center", gap: 12, padding: "12px 20px", border: "none", borderTop: i ? "1px solid " + C.border : "none", background: "none", textAlign: "left", font: "inherit", cursor: "pointer" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.name}</span>
                <span style={{ fontSize: 13, color: C.text2, whiteSpace: "nowrap" }}>{OWNER[o.owner] || "No owner"}</span>
                <span style={{ fontSize: 13, fontWeight: 700, color: C.rose, whiteSpace: "nowrap", minWidth: 80, textAlign: "right" }}>{o.days}d late</span>
              </button>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
