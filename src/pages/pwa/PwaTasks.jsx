import { stampSubDone } from "../../lib/doneRecap.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pill, Skeleton } from "../../components/ui";
import { TaskChip } from "../../components/mail/TaskChips";
import { MarkPaidDrawer } from "../../components/receipts/invoices";
import { mailCall } from "../../lib/mailApi";
import { LEAD_RISKS } from "../../lib/leadRisks";
import { orderedVendorSet, markVendorOrdered } from "../../lib/supplyOrders";
import { supplyAttention, plannedMatsDate } from "../../lib/supplyDeadlines";
import { resolveProductionDate } from "../../lib/productionDate";
import { toggleCheck, patchGanttTask, appendGanttTask, applyGanttOps } from "../../lib/ganttPatch";
import {
  SOURCES, SOURCE_FILTERS, STATUS, STATUS_ORDER, WORKSTREAMS, buildTaskList, filterTasks, groupTasks, counts,
  dueLabel, openSubtasks, addSubtaskLine, setSubtaskAssignee, nextAssignee, newGanttTask,
} from "../../lib/taskList";
import { loadContent as loadContentCards } from "../../lib/contentData";
import { Screen, Sheet, ChipRow, Chip, GroupHead, Toast, Check, iconBtn, field, TAP } from "./kit";
import PwaQuestions, { useShowQuestions } from "./PwaQuestions";
import PwaEvent from "./PwaEvent";
import { dueLabel as subDueLabel } from "../../lib/subtaskDue";
import { authFetch } from "../../lib/authFetch";
import { quickContext, normalizeQuick, fallbackDecision, placeQuick, placedText, dueChips } from "../../lib/quickTask";

const WHO_KEY = "tenplus_pwa_tasks_who";
const parseJson = (raw) => { try { return typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; } };
const tasksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.tasks) ? doc.tasks : []);

export default function PwaTasks({ C, supabase, me, active, onOpenEmail, onOpenContent, onBadge, refreshSignal, openTask, onOpened }) {
  const [qData, reloadQ] = useShowQuestions(supabase);
  const [showQ, setShowQ] = useState(false);
  const [showEvent, setShowEvent] = useState(null);
  const pageOf = (p) => p?.kind === "questions" ? { label: "Questions", go: () => setShowQ(true) }
    : p?.kind === "event" && p.event_id ? { label: "Event", go: () => setShowEvent(String(p.event_id)) } : null;
  const [gantt, setGantt] = useState(null);
  const [targets, setTargets] = useState([]);
  const [board, setBoard] = useState([]);
  const [content, setContent] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [ordered, setOrdered] = useState(() => new Set());
  const [prodTarget, setProdTarget] = useState(null);
  const [overrides, setOverrides] = useState({});
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WHO_KEY) || "me"; } catch { return "me"; } });
  const [source, setSource] = useState("all");
  const [openKey, setOpenKey] = useState(null);
  const [expanded, setExpanded] = useState(() => new Set());
  const [adding, setAdding] = useState(false);
  const [quick, setQuick] = useState(false);
  const [payInv, setPayInv] = useState(null);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState("");
  const stamp = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => { try { localStorage.setItem(WHO_KEY, who); } catch {  } }, [who]);

  const notify = useCallback((msg, t = "teal", undo, action) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, t, undo, action, k: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), action ? 9000 : undo ? 6000 : 3500);
  }, []);

  const loadGantt = useCallback(async () => {
    const { data, error: e } = await supabase.from("tenplus").select("tasks, updated_at").eq("id", 2).maybeSingle();
    if (e) { setError(e.message); return; }
    stamp.current = data?.updated_at || null;
    const doc = parseJson(data?.tasks);
    setGantt(tasksOf(doc));
    setTargets(Array.isArray(doc?.targets) ? doc.targets : []);
  }, [supabase]);
  const refreshGantt = useCallback(async () => {
    const { data } = await supabase.from("tenplus").select("updated_at").eq("id", 2).maybeSingle();
    if (data?.updated_at && data.updated_at !== stamp.current) loadGantt();
  }, [supabase, loadGantt]);
  const loadOrdered = useCallback(() => Promise.all([
    supabase.from("purchase_orders").select("vendor_id,status").neq("status", "cancelled"),
    supabase.from("supply_order_marks").select("vendor_id"),
  ]).then(([{ data }, { data: marks }]) => { if (Array.isArray(data)) setOrdered(orderedVendorSet(data, marks)); }), [supabase]);
  const loadContent = useCallback(() => loadContentCards(supabase).then((r) => { if (Array.isArray(r.cards)) setContent(r.cards); }), [supabase]);
  const loadInvoices = useCallback(() => supabase.from("receipts").select("*").eq("type", "invoice").order("due_date", { ascending: true })
    .then(({ data }) => { if (Array.isArray(data)) setInvoices(data.filter((r) => r.status !== "paid" && r.status !== "ignored")); }), [supabase]);
  const loadBoard = useCallback(() => mailCall("board").then((d) => setBoard(d.rows || [])).catch(() => {}), []);
  const loadAll = useCallback(() => Promise.all([
    loadGantt(), loadOrdered(), loadContent(), loadInvoices(), loadBoard(),
    supabase.from("tenplus").select("tasks").eq("id", 3).maybeSingle().then(({ data }) => { const d = parseJson(data?.tasks); if (Array.isArray(d?.suppliers)) setSuppliers(d.suppliers); }),
    supabase.from("finance_settings").select("key, txt").in("key", ["production_target_date", "production_run_overrides"]).then(({ data }) => {
      const by = Object.fromEntries((data || []).map((r) => [r.key, r.txt]));
      setProdTarget(by.production_target_date || null);
      setOverrides(parseJson(by.production_run_overrides || "{}") || {});
    }),
    me ? supabase.from("notifications").select("*").eq("target_user", me).in("type", ["review_request", "task_work"]).is("read_at", null)
      .then(({ data }) => { if (Array.isArray(data)) setReviews(data); }) : Promise.resolve(),
  ]), [supabase, me, loadGantt, loadOrdered, loadContent, loadInvoices, loadBoard]);

  useEffect(() => {
    loadAll();
    const ch = supabase.channel("pwa_tasks")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tenplus", filter: "id=eq.2" }, () => refreshGantt())
      .on("postgres_changes", { event: "*", schema: "public", table: "purchase_orders" }, loadOrdered)
      .on("postgres_changes", { event: "*", schema: "public", table: "supply_order_marks" }, loadOrdered)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [supabase, loadAll, refreshGantt, loadOrdered]);
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible") loadAll(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [loadAll]);
  useEffect(() => { if (refreshSignal) loadAll(); }, [refreshSignal]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active) refreshGantt(); }, [active, refreshGantt]);

  const supply = useMemo(() => {
    if (!gantt) return null;
    const supMap = Object.fromEntries((suppliers || []).filter((s) => s?.id).map((s) => [s.id, s]));
    const prod = resolveProductionDate({ targetDate: prodTarget, tasks: gantt, targets });
    return supplyAttention({ leadRisks: LEAD_RISKS, supMap, orderedVendors: ordered, tasks: gantt, prodStart: prod?.date ?? null, matsPlan: plannedMatsDate(overrides) });
  }, [gantt, suppliers, prodTarget, targets, ordered, overrides]);

  const items = useMemo(() => (gantt ? buildTaskList({ gantt, board, content, invoices, supply, reviews }) : []), [gantt, board, content, invoices, supply, reviews]);
  const mineAll = useMemo(() => filterTasks(items, { me, who: "me" }), [items, me]);
  const shown = useMemo(() => filterTasks(items, { me, who, source }), [items, me, who, source]);
  const groups = useMemo(() => groupTasks(shown), [shown]);
  const n = counts(who === "me" ? mineAll : items);
  useEffect(() => { onBadge?.(counts(mineAll).overdue); }, [mineAll, onBadge]);

  const gWrite = async (id, fn, optimistic) => {
    setGantt((p) => (p || []).map((t) => (t.id === id ? (optimistic || fn)(t) : t)));
    try { await patchGanttTask(supabase, id, fn); setError(""); }
    catch (e) { setError(e?.message || "Save failed"); }
    loadGantt();
  };
  const setStatus = (item, s) => {
    const id = item.ref.id;
    const before = (gantt || []).find((t) => t.id === id)?.s || "todo";
    const withStatus = (t, st) => { const { done_at, ...rest } = t; return st === "done" ? { ...rest, s: st, done_at: (t.s === "done" && done_at) || Date.now() } : { ...rest, s: st }; };
    gWrite(id, (t) => withStatus(t, s));
    if (s === "done") notify(item.source === "email" ? "Done — its email tag clears too" : "Done", "teal", () => gWrite(id, (t) => withStatus(t, before)));
  };
  const toggleSub = (item, sub) => {
    if (item.ref.kind === "gantt") return gWrite(item.ref.id, (t) => stampSubDone(t, { ...t, n: toggleCheck(t.n, sub.idx) }));
    if (item.ref.kind === "content") {
      const card = content.find((c) => c.id === item.ref.id);
      const next = (card?.checklist || []).map((s) => (s && s.id === sub.id ? { ...s, done: !s.done } : s));
      setContent((p) => p.map((c) => (c.id === item.ref.id ? { ...c, checklist: next } : c)));
      supabase.from("content_cards").update({ checklist: next, updated_at: new Date().toISOString() }).eq("id", item.ref.id)
        .then(({ error: e }) => { if (e) { setError(e.message); loadContent(); } });
    }
  };
  const addSub = (item, text) => {
    if (!text.trim()) return;
    if (item.ref.kind === "gantt") return gWrite(item.ref.id, (t) => ({ ...t, n: addSubtaskLine(t.n, text) }));
    if (item.ref.kind === "content") {
      const card = content.find((c) => c.id === item.ref.id);
      const next = [...(card?.checklist || []), { id: crypto.randomUUID(), text: text.trim(), done: false }];
      setContent((p) => p.map((c) => (c.id === item.ref.id ? { ...c, checklist: next } : c)));
      supabase.from("content_cards").update({ checklist: next, updated_at: new Date().toISOString() }).eq("id", item.ref.id)
        .then(({ error: e }) => { if (e) { setError(e.message); loadContent(); } });
    }
  };
  const reassign = (item, sub) => gWrite(item.ref.id, (t) => ({ ...t, n: setSubtaskAssignee(t.n, sub.idx, nextAssignee(sub.assignee)) }));
  const markOrdered = async (vendorId, kind) => {
    setOrdered((s) => new Set([...s, vendorId]));
    const { error: e } = await markVendorOrdered(supabase, vendorId, kind, { by: me });
    if (e) { setError(e.message); }
    notify(kind === "ordered" ? "Marked ordered" : "Marked: no PO needed");
    loadOrdered();
  };
  const mailTask = async (item, how) => {
    setBoard((rows) => rows.map((r) => (r.thread_id === item.ref.threadId ? { ...r, tasks: (r.tasks || []).filter((t) => t.id !== item.ref.taskId) } : r)));
    try { await mailCall(how === "done" ? "task_done" : "task_dismiss", { threadId: item.ref.threadId, taskId: item.ref.taskId }); notify(how === "done" ? "Done" : "Not a task — it won't come back"); }
    catch (e) { notify(e.message, "rose"); }
    loadBoard();
  };
  const seenReview = async (item) => {
    setReviews((p) => p.filter((r) => r.id !== item.ref.id));
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", item.ref.id);
  };
  const complete = (item) => {
    if (item.ref.kind === "gantt") return setStatus(item, "done");
    if (item.ref.kind === "mail") return mailTask(item, "done");
    if (item.ref.kind === "invoice") return setPayInv(item.invoice);
    if (item.ref.kind === "review") return seenReview(item);
    if (item.ref.kind === "content") return onOpenContent?.();
    setOpenKey(item.key);
  };
  const create = async (draft) => {
    const t = newGanttTask({ ...draft, id: crypto.randomUUID() });
    if (!t.name) return;
    setGantt((p) => [...(p || []), t]);
    try { await appendGanttTask(supabase, t); notify(`Added: ${t.name}`, "teal", () => applyGanttOps(supabase, { remove: [t.id] }).then(loadGantt)); }
    catch (e) { setError(e?.message || "Save failed"); }
    loadGantt();
  };

  const writeQuick = async (input, decision) => {
    const project = decision.placement === "into" ? (gantt || []).find((t) => t.id === decision.project_id) : null;
    const plan = placeQuick({ ...input, id: crypto.randomUUID() }, decision, { project });
    try {
      if (plan.mode === "into") {
        setGantt((p) => (p || []).map((t) => (t.id === plan.projectId ? plan.apply(t) : t)));
        await patchGanttTask(supabase, plan.projectId, plan.apply);
        const undo = () => patchGanttTask(supabase, plan.projectId, plan.undo).then(loadGantt);
        notify(placedText(decision, project), "teal", undo, {
          label: "Own project instead",
          run: async () => { setToast(null); await patchGanttTask(supabase, plan.projectId, plan.undo); writeQuick(input, { ...decision, placement: "own", project_id: "" }); },
        });
      } else {
        setGantt((p) => [...(p || []), plan.task]);
        await appendGanttTask(supabase, plan.task);
        notify(`${placedText(decision, null)}: ${plan.task.name}`, "teal", () => applyGanttOps(supabase, { remove: [plan.task.id] }).then(loadGantt));
      }
      setError("");
    } catch (e) { setError(e?.message || "Save failed"); }
    loadGantt();
  };
  const quickAdd = async (input) => {
    if (!input?.text?.trim()) return;
    notify("Finding where it goes…");
    const context = quickContext({ gantt: gantt || [], me: me || "dylan" });
    let decision = fallbackDecision({ text: input.text, me: me || "dylan" });
    try {
      const r = await authFetch("/.netlify/functions/quick-task", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: input.text, due: input.due, start: input.start, context }) });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.decision) decision = normalizeQuick(j.decision, context, { ...input, me: me || "dylan" });
    } catch {  }
    await writeQuick(input, decision);
  };

  useEffect(() => { if (openTask && gantt) { setOpenKey(openTask); onOpened?.(); } }, [openTask, gantt]);   // eslint-disable-line react-hooks/exhaustive-deps

  const open = items.find((i) => i.key === openKey) || null;
  const toggleExpand = (key) => setExpanded((s) => { const x = new Set(s); x.has(key) ? x.delete(key) : x.add(key); return x; });

  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
        <div role="group" aria-label="Whose tasks" style={{ display: "flex", flex: 1, background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: 3 }}>
          {[{ k: "me", l: "Mine" }, { k: "all", l: "Everyone" }].map((o) => (
            <button key={o.k} onClick={() => setWho(o.k)} aria-pressed={who === o.k}
              style={{ flex: 1, border: "none", borderRadius: 9, minHeight: 36, background: who === o.k ? C.text : "transparent", color: who === o.k ? C.bg : C.text2, font: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>{o.l}</button>
          ))}
        </div>
        <button onClick={() => setQuick(true)} aria-label="Quick add a task" style={{ ...iconBtn(C), background: C.roseFill, color: "#fff", borderRadius: 999, fontSize: 24, fontWeight: 600 }}>+</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 12 }}>
        <Stat C={C} n={gantt ? n.overdue : "–"} label="Overdue" tone={n.overdue ? "rose" : null} />
        <Stat C={C} n={gantt ? n.today : "–"} label="Today" />
        <Stat C={C} n={gantt ? n.week : "–"} label="Next 7 days" />
      </div>


      <ChipRow>
        {SOURCE_FILTERS.map((f) => {
          const k = f.key === "all" ? null : filterTasks(items, { me, who, source: f.key }).length;
          return <Chip key={f.key} C={C} on={source === f.key} onClick={() => setSource(f.key)} count={k}>{f.label}</Chip>;
        })}
      </ChipRow>

      {error && (
        <div role="alert" style={{ display: "flex", gap: 8, alignItems: "center", padding: "10px 12px", borderRadius: 12, background: C.roseTint, color: C.rose, fontSize: 14, marginBottom: 10 }}>
          <span style={{ flex: 1 }}>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss" style={{ border: "none", background: "none", color: "inherit", fontSize: 15, cursor: "pointer" }}>✕</button>
        </div>
      )}

      {!gantt ? <Skeleton C={C} rows={7} /> : !groups.length
        ? <div style={{ padding: "32px 8px", textAlign: "center", fontSize: 15, color: C.text2 }}>Nothing to do here. 🎉</div>
        : groups.map((g) => (
          <section key={g.key}>
            <GroupHead C={C} n={g.items.length} tone={g.key === "overdue" ? "rose" : null}>{g.label}</GroupHead>
            <div style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 16, overflow: "hidden" }}>
              {g.items.map((item, i) => (
                <TaskRow key={item.key} C={C} item={item} first={!i} me={me} open={expanded.has(item.key)}
                  onExpand={() => toggleExpand(item.key)} onOpen={() => (item.ref.kind === "content" ? onOpenContent?.() : setOpenKey(item.key))} onComplete={() => complete(item)}
                  onToggleSub={(s) => toggleSub(item, s)} onOrdered={markOrdered}
                  onOpenPage={pageOf(item.page)} />
              ))}
            </div>
          </section>
        ))}

      {open && (
        <TaskScreen C={C} item={open} me={me} onBack={() => setOpenKey(null)}
          onOpenPage={pageOf(open.page)}
          onStatus={(s) => setStatus(open, s)} onToggleSub={(s) => toggleSub(open, s)} onAddSub={(t) => addSub(open, t)}
          onReassign={(s) => reassign(open, s)} onOrdered={markOrdered}
          onEmail={open.threadId ? () => { setOpenKey(null); onOpenEmail?.(open.threadId); } : null}
          onPay={open.invoice || open.tag?.invoice?.status === "pending" ? () => setPayInv(open.invoice || open.tag.invoice) : null}
          onMailTask={(how) => { mailTask(open, how); setOpenKey(null); }}
          onSeen={() => { seenReview(open); setOpenKey(null); }} />
      )}
      {}
      {showEvent && <PwaEvent C={C} supabase={supabase} eventId={showEvent} onClose={() => setShowEvent(null)} />}
      {showQ && <PwaQuestions C={C} supabase={supabase} me={me} data={qData} reload={reloadQ} onBack={() => setShowQ(false)} />}

      {quick && <QuickAdd C={C} onMore={() => { setQuick(false); setAdding(true); }} onClose={(input) => { setQuick(false); if (input?.text?.trim()) quickAdd(input); }} />}
      {adding && <AddTask C={C} me={me} onClose={(draft) => { setAdding(false); if (draft?.name?.trim()) create(draft); }} />}

      {payInv && <MarkPaidDrawer inv={payInv} C={C} onClose={() => setPayInv(null)}
        onConfirmed={() => { setPayInv(null); notify("Marked paid in Finance"); loadInvoices(); loadBoard(); }} />}

      <Toast C={C} toast={toast && { ...toast, msg: toast.undo ? <>{toast.msg} <button onClick={() => { toast.undo(); setToast(null); }} style={{ border: "none", background: "none", color: "inherit", font: "inherit", fontWeight: 800, textDecoration: "underline", cursor: "pointer", marginLeft: 6 }}>Undo</button></> : toast.msg }} onClose={() => setToast(null)} />
    </div>
  );
}

function Stat({ C, n, label, tone }) {
  return (
    <div style={{ background: tone === "rose" ? C.roseTint : C.card, border: "1px solid " + (tone === "rose" ? C.roseLine : C.border), borderRadius: 14, padding: "10px 12px" }}>
      <div style={{ fontSize: 24, fontWeight: 800, color: tone === "rose" ? C.rose : C.text, fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>{n}</div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: C.text2 }}>{label}</div>
    </div>
  );
}

function metaOf(item, me) {
  return [
    item.due != null && dueLabel(item.due),
    item.vendor,
    item.owner && item.owner !== me && item.owner !== "both" ? `@${item.owner}` : null,
  ].filter(Boolean).join(" · ");
}

function TaskRow({ C, item, first, me, open, onExpand, onOpen, onComplete, onToggleSub, onOrdered, onOpenPage }) {
  const subs = openSubtasks(item);
  const total = item.subtasks.length;
  const src = SOURCES[item.source];
  const st = STATUS[item.status];
  const late = item.group === "overdue";
  const canTick = ["gantt", "mail", "review"].includes(item.ref.kind);
  return (
    <div style={{ borderTop: first ? "none" : "1px solid " + C.border, padding: "12px 14px 12px 12px" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        {canTick
          ? <Check C={C} done={false} onClick={onComplete} label={`Done: ${item.title}`} color={late ? C.rose : undefined} />
          : <span aria-hidden="true" style={{ width: 24, height: 24, flex: "none", borderRadius: 7, background: toneDot(C, src.tone), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: "#fff", fontWeight: 800 }}>{item.source === "pay" ? "$" : item.source === "supply" ? "▤" : item.source === "content" ? "▶" : "•"}</span>}
        <button onClick={onOpen} style={{ flex: 1, minWidth: 0, textAlign: "left", border: "none", background: "none", padding: 0, font: "inherit", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 4, WebkitTapHighlightColor: "transparent" }}>
          <span style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{item.title}</span>
          <span style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 13, color: late ? C.rose : C.text2, fontWeight: late ? 700 : 500 }}>
            {item.tag ? <TaskChip C={C} t={item.tag} compact /> : src.tone && <Pill C={C} tone={src.tone} style={{ padding: "1px 8px", fontSize: 12 }}>{src.label}</Pill>}
            {item.status !== "todo" && st && <Pill C={C} tone={st.tone} style={{ padding: "1px 8px", fontSize: 12 }}>{st.label}</Pill>}
            {item.crit && item.source === "gantt" && <Pill C={C} tone="amber" style={{ padding: "1px 8px", fontSize: 12 }}>Critical</Pill>}
            <span>{metaOf(item, me)}</span>
          </span>
        </button>
        {onOpenPage && <button onClick={onOpenPage.go} aria-label={`Open the ${onOpenPage.label.toLowerCase()} for ${item.title}`} style={{ flex: "none", alignSelf: "center", minHeight: 36, border: "none", borderRadius: 999, background: C.violetTint, color: C.violet, font: "inherit", fontSize: 13.5, fontWeight: 800, padding: "0 12px", cursor: "pointer" }}>{onOpenPage.label} ›</button>}
      </div>
      {total > 0 && (
        <button onClick={onExpand} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 34, marginTop: 6, border: "none", background: "none", padding: "4px 0", font: "inherit", fontSize: 13.5, fontWeight: 700, color: C.tealText, cursor: "pointer" }}>
          <span style={{ display: "inline-block", transform: open ? "rotate(90deg)" : "none", transition: "transform 160ms" }}>›</span>
          {subs.length ? `${subs.length} of ${total} subtask${total === 1 ? "" : "s"} left` : `All ${total} subtasks done`}
        </button>
      )}
      {open && subs.length > 0 && (
        <div className="tv-stagger" style={{ marginLeft: 34, marginTop: 2 }}>
          {subs.map((s) => <SubRow key={s.idx ?? s.id} C={C} s={s} onToggle={() => onToggleSub(s)} onOrdered={onOrdered} />)}
        </div>
      )}
    </div>
  );
}

const toneDot = (C, t) => (t === "gold" ? C.goldText : t === "teal" ? C.tealDot : t === "violet" ? C.violetDot : t === "rose" ? C.roseFill : C.faint);

function SubRow({ C, s, onToggle, onOrdered, onReassign }) {
  if (s.vendor) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: TAP, borderTop: "1px solid " + C.border }}>
        <span style={{ flex: 1, fontSize: 14.5, color: C.text }}>{s.text}</span>
        <button onClick={() => onOrdered(s.id, "ordered")} style={miniBtn(C, true)}>✓ Ordered</button>
        <button onClick={() => onOrdered(s.id, "not_needed")} style={miniBtn(C)}>No PO needed</button>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: TAP, borderTop: "1px solid " + C.border }}>
      <Check C={C} done={s.done} onClick={onToggle} label={`${s.done ? "Undo" : "Done"}: ${s.text}`} size={20} />
      <span style={{ flex: 1, fontSize: 14.5, lineHeight: 1.35, color: s.done ? C.faint : C.text, textDecoration: s.done ? "line-through" : "none", padding: "6px 0" }}>{s.text}</span>
      {s.due && !s.done && (() => {
        const lbl = subDueLabel(s.due, new Date(new Date().toDateString()).getTime());
        return <span style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: "nowrap", color: /overdue/.test(lbl) ? C.roseFill : C.text2 }}>{lbl.replace(/^Due /, "")}</span>;
      })()}
      {onReassign
        ? <button onClick={onReassign} aria-label={`Owner of ${s.text}: ${s.assignee || "nobody"} — tap to change`} style={{ ...miniBtn(C), minWidth: 56 }}>{s.assignee ? `@${s.assignee}` : "+ who"}</button>
        : s.assignee && <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text2 }}>@{s.assignee}</span>}
    </div>
  );
}

const miniBtn = (C, strong) => ({ minHeight: 34, border: strong ? "none" : "1px solid " + C.border, background: strong ? C.tealTint : "transparent", color: strong ? C.tealText : C.text2, borderRadius: 999, font: "inherit", fontSize: 13, fontWeight: 800, padding: "0 12px", cursor: "pointer", whiteSpace: "nowrap" });

function TaskScreen({ C, item, me, onBack, onStatus, onToggleSub, onAddSub, onReassign, onOrdered, onEmail, onPay, onMailTask, onSeen, onOpenPage }) {
  const [newSub, setNewSub] = useState("");
  const src = SOURCES[item.source];
  const isGantt = item.ref.kind === "gantt";
  const canAdd = isGantt || item.ref.kind === "content";
  const commitSub = () => { if (newSub.trim()) { onAddSub(newSub); setNewSub(""); } };
  const footer = (
    <div style={{ display: "flex", gap: 8 }}>
      {onEmail && <button onClick={onEmail} style={{ ...bigBtn(C), flex: 1 }}>Open the email</button>}
      {onPay && <button onClick={onPay} style={{ ...bigBtn(C), flex: 1, background: C.goldTint, color: C.goldText, border: "none" }}>Mark paid…</button>}
      {isGantt && <button onClick={() => { onStatus("done"); onBack(); }} style={{ ...bigBtn(C), flex: 1, background: C.text, color: C.bg, border: "none" }}>✓ Done</button>}
      {item.ref.kind === "mail" && <>
        <button onClick={() => onMailTask("dismiss")} style={{ ...bigBtn(C), flex: 1 }}>Not a task</button>
        <button onClick={() => onMailTask("done")} style={{ ...bigBtn(C), flex: 1, background: C.text, color: C.bg, border: "none" }}>✓ Done</button>
      </>}
      {item.ref.kind === "review" && <button onClick={onSeen} style={{ ...bigBtn(C), flex: 1, background: C.text, color: C.bg, border: "none" }}>Seen</button>}
    </div>
  );
  const hasFooter = onEmail || onPay || isGantt || item.ref.kind === "mail" || item.ref.kind === "review";
  return (
    <Screen C={C} title={src.label} label="Task" onBack={onBack} footer={hasFooter ? footer : null}>
      <h2 style={{ margin: "0 0 8px", fontSize: 21, fontWeight: 800, color: C.text, lineHeight: 1.3 }}>{item.title}</h2>
      {onOpenPage && (
        <button onClick={onOpenPage.go} style={{ ...bigBtn(C), width: "100%", marginBottom: 14, background: C.violetTint, color: C.violet, border: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          Open the {onOpenPage.label.toLowerCase()} <span aria-hidden="true">›</span>
        </button>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 14, fontSize: 14, color: item.group === "overdue" ? C.rose : C.text2, fontWeight: 600 }}>
        {item.tag && <TaskChip C={C} t={item.tag} />}
        {item.due != null && <span>{item.group === "overdue" ? dueLabel(item.due) : `Due ${dueLabel(item.due)}`}</span>}
        {item.due == null && isGantt && <span>No date — backlog</span>}
        {item.vendor && <span>· {item.vendor}</span>}
        {item.owner && item.owner !== "both" && <span>· @{item.owner}</span>}
        {item.ws && <span>· {WORKSTREAMS.find((w) => w.key === item.ws)?.label || item.ws}</span>}
      </div>

      {isGantt && (
        <div role="group" aria-label="Status" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
          {STATUS_ORDER.map((s) => {
            const on = item.status === s;
            const st = STATUS[s];
            return <button key={s} onClick={() => { onStatus(s); if (s === "done") onBack(); }} aria-pressed={on}
              style={{ minHeight: 36, borderRadius: 999, border: "1px solid " + (on ? C.text : C.border), background: on ? C.text : "transparent", color: on ? C.bg : C.text2, font: "inherit", fontSize: 13.5, fontWeight: 800, padding: "0 12px", cursor: "pointer" }}>{st.label}</button>;
          })}
        </div>
      )}

      {(item.subtasks.length > 0 || canAdd) && (
        <section style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 16, padding: "6px 14px 10px", marginBottom: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text2, margin: "8px 0 4px" }}>
            Subtasks{item.subtasks.length ? ` · ${item.subtasks.filter((s) => s.done).length} of ${item.subtasks.length} done` : ""}
          </div>
          {[...openSubtasks(item), ...item.subtasks.filter((s) => s.done)].map((s) => (
            <SubRow key={s.idx ?? s.id} C={C} s={s} onToggle={() => onToggleSub(s)} onOrdered={onOrdered} onReassign={isGantt && !s.done ? () => onReassign(s) : null} />
          ))}
          {canAdd && (
            <form onSubmit={(e) => { e.preventDefault(); commitSub(); }} style={{ display: "flex", gap: 8, alignItems: "center", borderTop: item.subtasks.length ? "1px solid " + C.border : "none", paddingTop: 10, marginTop: item.subtasks.length ? 4 : 0 }}>
              <input value={newSub} onChange={(e) => setNewSub(e.target.value)} onBlur={commitSub} placeholder="+ Add a subtask" aria-label="Add a subtask" enterKeyHint="done" style={{ ...field(C), background: "transparent", border: "none", padding: "8px 0" }} />
            </form>
          )}
        </section>
      )}

      {item.notes.length > 0 && (
        <section style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 16, padding: "12px 14px" }}>
          {item.notes.map((t, i) => <p key={i} style={{ margin: i ? "8px 0 0" : 0, fontSize: 14.5, lineHeight: 1.5, color: C.text2, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{t}</p>)}
        </section>
      )}
    </Screen>
  );
}

const bigBtn = (C) => ({ minHeight: TAP + 4, border: "1px solid " + C.border, background: C.inset, color: C.text, borderRadius: 12, font: "inherit", fontSize: 15, fontWeight: 800, padding: "0 12px", cursor: "pointer" });

function QuickAdd({ C, onClose, onMore }) {
  const [d, setD] = useState({ text: "", due: "", start: "", showStart: false });
  const ref = useRef(d);
  ref.current = d;
  const textRef = useRef(null);
  useEffect(() => { setTimeout(() => textRef.current?.focus(), 50); }, []);
  const close = () => onClose({ text: ref.current.text, due: ref.current.due, start: ref.current.start });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const lbl = { display: "block", fontSize: 13, fontWeight: 800, color: C.text2, margin: "12px 0 6px" };
  const ok = d.text.trim();
  return (
    <Sheet C={C} title="Quick add" onClose={close}>
      <textarea ref={textRef} value={d.text} onChange={set("text")} rows={3} placeholder="e.g. Fix overlay on chat widget on site — or paste a reel to copy" aria-label="What needs doing" style={{ ...field(C), resize: "vertical" }} />
      <span style={lbl}>Due</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {dueChips().map((c) => (
          <button key={c.label} onClick={() => setD((p) => ({ ...p, due: c.day }))} aria-pressed={d.due === c.day}
            style={{ ...bigBtn(C), minHeight: 38, padding: "0 12px", fontSize: 14, background: d.due === c.day ? C.text : C.inset, color: d.due === c.day ? C.bg : C.text }}>{c.label}</button>
        ))}
      </div>
      <input type="date" value={d.due} onChange={set("due")} aria-label="Due date" style={field(C)} />
      {d.showStart ? (
        <label><span style={lbl}>Start (optional)</span><input type="date" value={d.start} onChange={set("start")} aria-label="Start date" style={field(C)} /></label>
      ) : (
        <button onClick={() => setD((p) => ({ ...p, showStart: true }))} style={{ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 14, fontWeight: 700, padding: "12px 0 0", cursor: "pointer" }}>+ Start date</button>
      )}
      <div style={{ fontSize: 13, color: C.text2, marginTop: 10 }}>It goes into the project it belongs to, or becomes its own.</div>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button onClick={() => onClose(null)} style={{ ...bigBtn(C), flex: 1 }}>Discard</button>
        <button onClick={close} disabled={!ok} style={{ ...bigBtn(C), flex: 2, background: C.text, color: C.bg, border: "none", opacity: ok ? 1 : 0.5 }}>Add</button>
      </div>
      <button onClick={onMore} style={{ border: "none", background: "none", color: C.text2, font: "inherit", fontSize: 14, fontWeight: 700, padding: "14px 0 4px", cursor: "pointer", width: "100%" }}>More options ›</button>
    </Sheet>
  );
}

function AddTask({ C, me, onClose }) {
  const [d, setD] = useState({ name: "", due: "", owner: me || "hendra", ws: "product", subtasks: "" });
  const ref = useRef(d);
  ref.current = d;
  const nameRef = useRef(null);
  useEffect(() => { setTimeout(() => nameRef.current?.focus(), 50); }, []);
  const close = () => onClose({ ...ref.current, subtasks: ref.current.subtasks.split("\n").map((s) => s.trim()).filter(Boolean) });
  const set = (k) => (e) => setD((p) => ({ ...p, [k]: e.target.value }));
  const lbl = { display: "block", fontSize: 13, fontWeight: 800, color: C.text2, margin: "12px 0 6px" };
  return (
    <Sheet C={C} title="New task" onClose={close}>
      <input ref={nameRef} value={d.name} onChange={set("name")} placeholder="What needs doing?" aria-label="Task name" enterKeyHint="done" style={field(C)} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label><span style={lbl}>Due</span><input type="date" value={d.due} onChange={set("due")} aria-label="Due date" style={field(C)} /></label>
        <label><span style={lbl}>Who</span>
          <select value={d.owner} onChange={set("owner")} aria-label="Owner" style={field(C)}>
            <option value="hendra">Hendra</option><option value="dylan">Dylan</option><option value="both">Both</option>
          </select>
        </label>
      </div>
      <label><span style={lbl}>Workstream</span>
        <select value={d.ws} onChange={set("ws")} aria-label="Workstream" style={field(C)}>
          {WORKSTREAMS.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
        </select>
      </label>
      <label><span style={lbl}>Subtasks — one per line</span>
        <textarea value={d.subtasks} onChange={set("subtasks")} rows={3} aria-label="Subtasks" style={{ ...field(C), resize: "vertical" }} />
      </label>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button onClick={() => onClose(null)} style={{ ...bigBtn(C), flex: 1 }}>Discard</button>
        <button onClick={close} disabled={!d.name.trim()} style={{ ...bigBtn(C), flex: 2, background: C.text, color: C.bg, border: "none", opacity: d.name.trim() ? 1 : 0.5 }}>Done</button>
      </div>
    </Sheet>
  );
}
