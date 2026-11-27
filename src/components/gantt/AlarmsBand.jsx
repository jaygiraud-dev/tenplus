import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, Pill, Button } from "../ui.jsx";
import MoreInfo from "../MoreInfo.jsx";
import { buildAlarms, forPerson, visible, snoozeUntil, snoozeLabel } from "../../lib/alarms.js";
import { loadAlarmInputs, setAlarmState, unsetAlarmState, dismissPlanFlag, markReviewRead } from "../../lib/alarmsData.js";
import { supplyAttention, plannedMatsDate } from "../../lib/supplyDeadlines.js";
import { resolveProductionDate } from "../../lib/productionDate.js";
import { markVendorOrdered, poVendorFor } from "../../lib/supplyOrders.js";
import { MarkPaidDrawer } from "../receipts/invoices.jsx";
import { NOTES_READ_EVENT, announceNotesRead } from "../../lib/taskWorkData.js";

const SHOW = 5;
const OWNER = { hendra: "Hendra", dylan: "Dylan", both: "Both" };

export default function AlarmsBand({ C, supabase, currentUser, viewer, tasks = [], targets = [], prodTargetDate, prodTentative = false, copackerName = null, runOverrides, suppliers = [], orderedVendors, leadRisks = [], goTo }) {
  const [inputs, setInputs] = useState(null);
  const [state, setState] = useState({});
  const [all, setAll] = useState(false);
  const [payInv, setPayInv] = useState(null);
  const [marked, setMarked] = useState(() => new Set());
  const [undo, setUndo] = useState(null);
  const [err, setErr] = useState(null);

  const reload = useCallback(() => loadAlarmInputs(supabase).then((x) => { setInputs(x); setState(x.state); }).catch((e) => setErr(String(e.message || e))), [supabase]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    const again = () => reload();
    window.addEventListener(NOTES_READ_EVENT, again);
    return () => window.removeEventListener(NOTES_READ_EVENT, again);
  }, [reload]);

  const alarms = useMemo(() => {
    if (!inputs) return [];
    const prod = resolveProductionDate({ targetDate: prodTargetDate, tasks, targets });
    const supMap = Object.fromEntries((suppliers || []).filter((s) => s && s.id).map((s) => [s.id, s]));
    const supply = supplyAttention({ leadRisks, supMap, orderedVendors: new Set([...(orderedVendors || []), ...marked]), tasks, prodStart: prod?.date ?? null, matsPlan: plannedMatsDate(runOverrides) });
    return buildAlarms({ supply, prodStart: prod?.date ?? null, prodTentative, copackerName, invoices: inputs.invoices, scan: inputs.scan, notes: inputs.notes, lowConfidence: inputs.lowConfidence, deadlines: inputs.deadlines, tasks, contentYours: inputs.contentYours, flags: inputs.flags });
  }, [inputs, prodTargetDate, prodTentative, copackerName, tasks, targets, suppliers, orderedVendors, marked, runOverrides, leadRisks]);

  const mine = visible(forPerson(alarms, viewer), state);
  const liveKeys = new Set(alarms.map((a) => a.key));
  const who = currentUser || null;

  const put = async (a, until, text) => {
    setState((s) => ({ ...s, [a.key]: { until, by: who, at: new Date().toISOString() } }));
    setUndo({ a, text });
    const { error } = await setAlarmState(supabase, a.key, until, who, liveKeys);
    if (error) setErr(error.message);
    if (until == null && a.flagKey) dismissPlanFlag(supabase, a.flagKey, who).catch(() => {});
    if (until == null && a.note) Promise.resolve(markReviewRead(supabase, a.note.id)).then(announceNotesRead, () => {});
  };
  const undoIt = async () => {
    const a = undo?.a; setUndo(null); if (!a) return;
    setState((s) => { const n = { ...s }; delete n[a.key]; return n; });
    await unsetAlarmState(supabase, a.key);
  };
  const open = (a) => {
    if (a.note) {
      setInputs((x) => (x ? { ...x, notes: x.notes.filter((n) => n.id !== a.note.id) } : x));
      Promise.resolve(markReviewRead(supabase, a.note.id)).then(announceNotesRead, () => {});
    }
    if (goTo && a.open) goTo(a.open.tab, a.open.target);
  };
  const mark = async (r, kind) => {
    const vid = poVendorFor(r);
    setMarked((p) => new Set([...p, vid]));
    const { error } = await markVendorOrdered(supabase, vid, kind, { by: who, note: kind === "ordered" ? `Ordered without a PO — ${r.ingredient || r.supplier} (Alarms)` : `No PO needed — ${r.ingredient || r.supplier} (Alarms)` });
    if (error) { setMarked((p) => { const n = new Set(p); n.delete(vid); return n; }); setErr(`${r.supplier}: ${error.message}`); }
  };

  if (!inputs) return null;
  const today = mine.filter((a) => a.priority === "today").length;
  const shown = all ? mine : mine.slice(0, SHOW);
  const others = viewer === "hendra" || viewer === "dylan" ? alarms.filter((a) => a.owner !== viewer && a.owner !== "both" && visible([a], state).length).length : 0;

  if (!mine.length) return (
    <div data-alarms="none" style={{ margin: "20px 20px 0", padding: "12px 18px", borderRadius: 14, border: "1px solid " + C.border, background: C.inset, fontSize: 14, color: C.text2, display: "flex", gap: 8, alignItems: "center" }}>
      <span style={{ width: 8, height: 8, borderRadius: "50%", background: C.tealDot }} /><b style={{ color: C.text }}>No alarms</b> — nothing needs you outside your projects.
      {others > 0 && <span>{others} {others === 1 ? "is" : "are"} {viewer === "hendra" ? "Dylan's" : "Hendra's"}.</span>}
    </div>
  );

  return (
    <div style={{ margin: "20px 20px 0" }} data-alarms={mine.length}>
      <Card C={C} flush tone="rose"
        title={<span style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontFamily: "'Inter', Georgia, serif", fontSize: 20, fontWeight: 600, color: C.text }}>Alarms · {mine.length}{viewer === "hendra" || viewer === "dylan" ? " yours" : ""}</span>
          {today > 0 && <Pill C={C} tone="rose" strong>{today} today</Pill>}
          <MoreInfo inline style={{ fontSize: 13, color: C.text2 }}>What the OS caught on every screen: bills due, supply orders, the Launch Plan's flags, content waiting on you, the month-end close, reviews and notes for you, event applications closing, receipts to check and data feeds that stopped. One alarm per cause, each with whose it is. Snooze brings it back later; ✕ clears it for both of you until the fact changes.{others > 0 ? ` ${others} more ${others === 1 ? "is" : "are"} ${viewer === "hendra" ? "Dylan's" : "Hendra's"}.` : ""}</MoreInfo>
        </span>}>
        {shown.map((a, i) => (
          <div key={a.key} data-alarm={a.key} style={{ borderTop: i ? "1px solid " + C.border : "none", padding: "13px 20px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", gap: 14, alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 800, borderRadius: 8, padding: "4px 9px", whiteSpace: "nowrap", background: a.priority === "today" ? C.roseFill : C.roseTint, color: a.priority === "today" ? "#FFFFFF" : C.rose }}>{a.priority === "today" ? "Today" : "This week"}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{a.title}</div>
                <div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>{a.why}{" · "}<span style={{ color: C.faint }}>{a.area} · {OWNER[a.owner] || a.owner}</span></div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
                {a.invoice && <Button C={C} kind="primary" style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }} onClick={() => setPayInv(a.invoice)}>Mark paid…</Button>}
                {a.link && <a href={a.link} target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 800, color: C.tealText, padding: "6px 6px" }}>Apply ↗</a>}
                {!a.invoice && a.open && <Button C={C} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }} onClick={() => open(a)}>Open ›</Button>}
                {a.done && <Button C={C} style={{ minHeight: 34, padding: "6px 12px", fontSize: 13 }} onClick={() => put(a, null, `Done — “${a.title}”`)}>✓ Done</Button>}
                <button onClick={() => put(a, snoozeUntil(a), `Snoozed — “${a.title}”`)} style={quiet(C)}>{snoozeLabel(a)}</button>
                <button onClick={() => put(a, null, `Cleared — “${a.title}”`)} aria-label={`Clear ${a.title}`} title="Clear for both of you until it changes" style={{ ...quiet(C), fontSize: 15, fontWeight: 800 }}>✕</button>
              </div>
            </div>
            {a.vendors?.length > 0 && (
              <div style={{ marginTop: 8, paddingLeft: 4, display: "flex", flexDirection: "column", gap: 6 }}>
                {a.vendors.map((r) => (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 14 }}>
                    <span style={{ flex: "1 1 220px", minWidth: 0, color: C.text }}><b>{r.supplier}</b> <span style={{ color: C.text2 }}>· {r.ingredient}</span></span>
                    <Button C={C} onClick={() => mark(r, "ordered")} title="Bought another way (web checkout, card) — clears it everywhere" style={{ minHeight: 32, padding: "5px 11px", fontSize: 13 }}>✓ Ordered</Button>
                    <Button C={C} onClick={() => mark(r, "not_needed")} title="Nothing to order from this vendor for this run" style={{ minHeight: 32, padding: "5px 11px", fontSize: 13 }}>No PO needed</Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {mine.length > SHOW && (
          <div style={{ borderTop: "1px solid " + C.border, padding: "10px 20px" }}>
            <button onClick={() => setAll((x) => !x)} style={{ ...quiet(C), color: C.tealText, fontWeight: 800 }}>{all ? "Show fewer" : `Show all ${mine.length} ›`}</button>
          </div>
        )}
      </Card>
      {err && <div style={{ marginTop: 8, fontSize: 13, color: C.rose, display: "flex", gap: 8 }}>Couldn't save — {err}<button onClick={() => setErr(null)} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.rose, cursor: "pointer" }}>✕</button></div>}
      {undo && (
        <div role="status" style={{ marginTop: 8, display: "flex", gap: 12, alignItems: "center", fontSize: 13.5, color: C.text2 }}>
          <span>{undo.text}</span>
          <button onClick={undoIt} style={{ ...quiet(C), color: C.text, fontWeight: 800, textDecoration: "underline" }}>Undo</button>
          <button onClick={() => setUndo(null)} aria-label="Dismiss" style={quiet(C)}>✕</button>
        </div>
      )}
      {payInv && <MarkPaidDrawer inv={payInv} C={C} sb={supabase} onClose={() => setPayInv(null)} onConfirmed={() => { setPayInv(null); reload(); }} />}
    </div>
  );
}

const quiet = (C) => ({ background: "none", border: "none", color: C.text2, font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: "6px 6px" });
