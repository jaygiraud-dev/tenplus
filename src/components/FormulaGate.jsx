import { useState, useMemo } from "react";
import {
  normFormula, setLine, lineList, suggestsFormulaDep, formulaImpact, applyReformulation,
  taskLines, taskStamps, staleLinesFor, reaffirm,
  BLOCKER_KINDS, daysHeld, DAY,
} from "../lib/formulaGate";
import MoreInfo from "./MoreInfo";


const fmtD = (ts) => {
  if (ts == null) return "—";
  const x = new Date(ts);
  return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][x.getMonth()] + " " + x.getDate();
};
const todayISO = () => new Date().toISOString().slice(0, 10);
const uid = (p) => p + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);

function Section({ C, title, count, accent, children, right }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: accent || C.muted }}>
          {title}{count != null ? " · " + count : ""}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function Row({ C, children, tone }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", marginBottom: 5,
      background: C.card, border: "1px solid " + (tone || C.border), borderRadius: 6, fontSize: 13.5,
    }}>{children}</div>
  );
}

function ReformModal({ C, tasks, line, onCancel, onConfirm }) {
  const [reason, setReason] = useState("");
  const [changed, setChanged] = useState("");
  const newRev = line.rev + 1;
  const [now] = useState(() => Date.now());
  const impact = useMemo(() => formulaImpact(tasks, { line: line.key, newRev, from: now }), [tasks, line.key, newRev, now]);

  const bP = { padding: "6px 16px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13.5, fontWeight: 600 };
  const bG = { padding: "6px 16px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13.5 };
  const iS = { width: "100%", padding: "6px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };

  return (
    <div onClick={onCancel} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: C.modalBg, border: "1px solid " + C.borderLight, borderRadius: 10, width: 620, maxWidth: "100%", maxHeight: "88vh", overflowY: "auto", padding: 20 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 2 }}>Reformulate {line.name} → Rev {newRev}</div>
        <MoreInfo style={{ fontSize: 13, color: C.muted, marginBottom: 16, lineHeight: 1.5 }}>
          Work that {line.name}'s formula owns and that was finished against Rev {line.rev} or earlier gets reopened and re-dated from today. Work sitting behind it just moves. The other lines are untouched.
        </MoreInfo>

        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 }}>What changed</div>
          <input value={changed} onChange={(e) => setChanged(e.target.value)} placeholder="e.g. kava extract → Gilmore 30% kavalactone, dropped erythritol" style={iS} autoFocus />
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 3 }}>Why</div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. round 13 — bitter finish, kava settled out" style={iS} />
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
          {[
            { l: "Tasks reopened", v: impact.redo.length, c: C.accent },
            { l: "Tasks pushed", v: impact.pushed.length, c: C.yellow },
            { l: "Rework days", v: impact.reworkDays, c: C.muted },
            { l: "Latest finish slips", v: impact.slipDays + "d", c: impact.slipDays > 0 ? C.red : C.green },
          ].map((s) => (
            <div key={s.l} style={{ flex: 1, background: C.card, border: "1px solid " + C.border, borderRadius: 6, padding: "8px 10px" }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: s.c, fontFamily: "'JetBrains Mono',monospace" }}>{s.v}</div>
              <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{s.l}</div>
            </div>
          ))}
        </div>

        {impact.redo.length === 0 && (
          <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, padding: "10px 12px", background: C.card, borderRadius: 6, marginBottom: 14 }}>
            No work is tracked against {line.name}'s formula yet, so this reformulation reopens nothing. Tick what has to be redone below first — otherwise the revision is just a note.
          </div>
        )}

        {impact.redo.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.accent, marginBottom: 6 }}>Reopened — has to be redone</div>
            {impact.redo.map((t) => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", background: C.card, borderRadius: 5, marginBottom: 4, fontSize: 13 }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
                <span style={{ fontSize: 12, color: C.muted }}>done @ Rev {taskStamps(t)[line.key] ?? "?"}</span>
                <span style={{ fontSize: 12, color: C.muted, fontFamily: "'JetBrains Mono',monospace" }}>
                  {t.start != null ? fmtD(impact.dates[t.id].start) + " → " + fmtD(impact.dates[t.id].end) : "no dates"}
                </span>
              </div>
            ))}
          </div>
        )}

        {impact.pushed.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.yellow, marginBottom: 6 }}>Pushed — same work, later</div>
            {impact.pushed.map((t) => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", background: C.card, borderRadius: 5, marginBottom: 4, fontSize: 13, color: C.muted }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
                <span style={{ fontSize: 12, fontFamily: "'JetBrains Mono',monospace" }}>
                  {t.end != null ? fmtD(t.end) + " → " + fmtD(impact.dates[t.id].end) : "—"}
                </span>
              </div>
            ))}
          </div>
        )}

        {impact.vendors.length > 0 && (
          <div style={{ fontSize: 13, color: C.muted, marginBottom: 12, lineHeight: 1.5 }}>
            Vendor-linked work in the redo set: {impact.vendors.join(", ")} — applications and specs sent against Rev {line.rev} are now out of date.
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
          <button onClick={onCancel} style={bG}>Cancel</button>
          <button onClick={() => onConfirm({ newRev, reason, changed, impact })} style={bP}>
            Commit {line.name} Rev {newRev}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function FormulaGate({ C, tasks, formula: rawFormula, onSetFormula, onSetTasks, onEditTask }) {
  const formula = normFormula(rawFormula);
  const lines = lineList(formula);
  const [activeKey, setActiveKey] = useState(() => {
    try { return localStorage.getItem("tenplus_formula_line") || "hydration"; } catch { return "hydration"; }
  });
  const line = formula.lines[activeKey] || lines[0];
  const pickLine = (k) => { setActiveKey(k); try { localStorage.setItem("tenplus_formula_line", k); } catch {  } };

  const [reforming, setReforming] = useState(false);
  const [addingBlocker, setAddingBlocker] = useState(false);
  const [bTitle, setBTitle] = useState("");
  const [bKind, setBKind] = useState("sample");
  const [bEta, setBEta] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const [showSuggest, setShowSuggest] = useState(true);

  const tracked = tasks.filter((t) => taskLines(t).includes(line.key));
  const staleT = tasks.filter((t) => staleLinesFor(t, formula).includes(line.key));
  const suggested = tasks
    .filter((t) => !taskLines(t).includes(line.key) && suggestsFormulaDep(t))
    .sort((a, b) => ((a.s || "todo") === "done" ? 1 : 0) - ((b.s || "todo") === "done" ? 1 : 0));
  const blockers = (line.blockers || []).filter((b) => !b.resolved);
  const resolved = (line.blockers || []).filter((b) => b.resolved);

  const bP = { padding: "5px 12px", background: C.accent, color: C.bg, border: "none", borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const bG = { padding: "5px 12px", background: "transparent", color: C.muted, border: "1px solid " + C.borderLight, borderRadius: 4, cursor: "pointer", fontSize: 13, fontWeight: 600 };
  const iS = { padding: "5px 8px", background: C.inputBg, border: "1px solid " + C.borderLight, borderRadius: 4, color: C.text, fontSize: 13, fontFamily: "inherit", outline: "none" };

  const setF = (fn) => onSetFormula((prev) => {
    const base = normFormula(prev);
    return typeof fn === "function" ? fn(base) : { ...base, ...fn };
  });
  const patchLine = (patch) => setF((base) => setLine(base, line.key, patch));

  const toggleDep = (id) => onSetTasks((p) => p.map((t) => {
    if (t.id !== id) return t;
    const cur = taskLines(t);
    const next = cur.includes(line.key) ? cur.filter((k) => k !== line.key) : [...cur, line.key];
    const stamps = { ...taskStamps(t) };
    if (!next.includes(line.key)) delete stamps[line.key];
    else if ((t.s || "todo") === "done") stamps[line.key] = line.rev;
    const { fdep, frev, stale, staleFrom, staleRev, ...rest } = t;
    const out = { ...rest, flines: next };
    if (Object.keys(stamps).length) out.frevs = stamps; else delete out.frevs;
    return out;
  }));

  const clearStale = (id) => onSetTasks((p) => p.map((t) => t.id === id ? reaffirm(t, formula, line.key) : t));

  const commitReform = ({ newRev, reason, changed, impact }) => {
    onSetTasks((p) => applyReformulation(p, impact, { newRev, reason, lineName: line.name }));
    setF((base) => setLine(base, line.key, (cur) => ({
      rev: newRev,
      revisions: [
        { id: uid("rev"), rev: newRev, date: todayISO(), changed, reason,
          reopened: impact.redo.length, pushed: impact.pushed.length,
          reworkDays: impact.reworkDays, slipDays: impact.slipDays,
          taskNames: impact.redo.map((t) => t.name) },
        ...(cur.revisions || []),
      ],
    })));
    setReforming(false);
  };

  const addBlocker = () => {
    if (!bTitle.trim()) return;
    patchLine((cur) => ({ blockers: [{ id: uid("blk"), title: bTitle.trim(), kind: bKind, eta: bEta || null, opened: todayISO(), resolved: false }, ...(cur.blockers || [])] }));
    setBTitle(""); setBEta(""); setAddingBlocker(false);
  };
  const patchBlocker = (id, patch) => patchLine((cur) => ({ blockers: (cur.blockers || []).map((b) => b.id === id ? { ...b, ...patch } : b) }));
  const dropBlocker = (id) => patchLine((cur) => ({ blockers: (cur.blockers || []).filter((b) => b.id !== id) }));

  const heldTotal = resolved.reduce((s, b) => s + daysHeld(b), 0);

  return (
    <div style={{ padding: "16px 20px 60px", overflowY: "auto", margin: "0 auto" }}>
      {}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
        {lines.map((l) => {
          const on = l.key === line.key;
          const n = tasks.filter((t) => staleLinesFor(t, formula).includes(l.key)).length;
          return (
            <button key={l.key} onClick={() => pickLine(l.key)}
              style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 13px", borderRadius: 8, cursor: "pointer",
                background: on ? l.color + "22" : "transparent", border: "1px solid " + (on ? l.color : C.borderLight),
                color: on ? C.text : C.muted, fontSize: 13.5, fontWeight: 700, fontFamily: "inherit" }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: l.color, display: "inline-block" }} />
              {l.name}
              <span style={{ fontSize: 12, fontWeight: 600, color: C.muted }}>Rev {l.rev}</span>
              {n > 0 && <span style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: C.red, borderRadius: 999, padding: "1px 6px" }}>{n}</span>}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button
          title="Set this line's current revision number — use it once to catch the app up to how many times this drink has already been reformulated"
          onClick={() => {
            const v = window.prompt(line.name + " — current formula revision number", String(line.rev));
            const n = parseInt(v, 10);
            if (Number.isFinite(n) && n > 0) patchLine({ rev: n });
          }}
          style={{ ...bG, color: C.muted }}>Set Rev</button>
        <button onClick={() => setReforming(true)} style={bP}>⚗ Reformulate {line.name}</button>
      </div>

      <MoreInfo style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.6, marginBottom: 20, maxWidth: 780 }}>
        Tick the work whose output is only valid for one version of <b style={{ color: C.text }}>{line.name}</b>'s recipe. When that formula changes, this work is reopened and re-dated in one move — instead of being rediscovered task by task a week later. Each line carries its own revision, so reformulating one leaves the others alone.
        {" "}Rounds of samples, the materials they burn, and the run each revision leads to live on <b style={{ color: C.text }}>Operations › R&amp;D / Formulation</b>; closing a round there as <i>Revise</i> does the same thing as reformulating here, and also opens the next round.
      </MoreInfo>

      {}
      {staleT.length > 0 && (
        <Section C={C} title={line.name + " redo queue — invalidated by a reformulation"} count={staleT.length} accent={C.accent}
          right={<button onClick={() => onSetTasks((p) => p.map((t) => staleT.some((x) => x.id === t.id) ? reaffirm(t, formula, line.key) : t))} style={bG}>Clear all flags</button>}>
          {staleT.map((t) => (
            <Row key={t.id} C={C} tone={C.accent + "55"}>
              <span style={{ color: C.accent, fontSize: 13.5 }}>⚗</span>
              <span onClick={() => onEditTask && onEditTask(t.id)} style={{ flex: 1, minWidth: 0, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
              <span style={{ fontSize: 12, color: C.muted }}>valid @ Rev {taskStamps(t)[line.key] ?? "?"} of {line.rev}</span>
              <span style={{ fontSize: 12, color: C.muted, fontFamily: "'JetBrains Mono',monospace" }}>{fmtD(t.start)} → {fmtD(t.end)}</span>
              <button onClick={() => clearStale(t.id)} title="Still valid — clear this flag"
                style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.5, padding: "0 2px" }}>✕</button>
            </Row>
          ))}
        </Section>
      )}

      {}
      <Section C={C} title={"Open blockers · " + line.name} count={blockers.length} accent={C.yellow}
        right={<button onClick={() => setAddingBlocker((v) => !v)} style={bG}>{addingBlocker ? "Cancel" : "+ Blocker"}</button>}>
        {addingBlocker && (
          <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
            <input value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="What's holding things up?" autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") addBlocker(); }} style={{ ...iS, flex: 1, minWidth: 220 }} />
            <select value={bKind} onChange={(e) => setBKind(e.target.value)} style={iS}>
              {Object.keys(BLOCKER_KINDS).map((k) => <option key={k} value={k}>{BLOCKER_KINDS[k].label}</option>)}
            </select>
            <input type="date" value={bEta} onChange={(e) => setBEta(e.target.value)} title="Expected clear date" style={iS} />
            <button onClick={addBlocker} style={bP}>Add</button>
          </div>
        )}
        {blockers.length === 0 && !addingBlocker && (
          <div style={{ fontSize: 13, color: C.muted, padding: "10px 12px", background: C.card, borderRadius: 6 }}>
            Nothing logged as blocking {line.name}. Add one when you're waiting on a sample round, a lab result, or a vendor.
          </div>
        )}
        {blockers.map((b) => {
          const k = BLOCKER_KINDS[b.kind] || BLOCKER_KINDS.other;
          const held = daysHeld(b);
          const overdue = b.eta && new Date(b.eta).getTime() < Date.now() - DAY;
          return (
            <Row key={b.id} C={C} tone={overdue ? C.red + "55" : C.border}>
              <span style={{ fontSize: 12, fontWeight: 700, color: k.color, minWidth: 92 }}>{k.label}</span>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.title}</span>
              <span style={{ fontSize: 12, color: held > 7 ? C.red : C.muted, fontFamily: "'JetBrains Mono',monospace" }} title="Days held">{held}d held</span>
              <span style={{ fontSize: 12, color: overdue ? C.red : C.muted }}>{b.eta ? "ETA " + fmtD(new Date(b.eta).getTime()) : "no ETA"}</span>
              <button onClick={() => patchBlocker(b.id, { resolved: true, resolvedAt: todayISO() })} style={{ ...bG, padding: "3px 9px", fontSize: 12 }}>Cleared</button>
              <button onClick={() => dropBlocker(b.id)} title="Remove"
                style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.5, padding: "0 2px" }}>✕</button>
            </Row>
          );
        })}
        {resolved.length > 0 && (
          <button onClick={() => setShowResolved((v) => !v)} style={{ ...bG, marginTop: 4 }}>
            {showResolved ? "Hide" : "Show"} {resolved.length} cleared · {heldTotal}d held in total
          </button>
        )}
        {showResolved && resolved.map((b) => (
          <Row key={b.id} C={C}>
            <span style={{ flex: 1, minWidth: 0, color: C.muted, textDecoration: "line-through", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.title}</span>
            <span style={{ fontSize: 12, color: C.muted, fontFamily: "'JetBrains Mono',monospace" }}>{daysHeld(b)}d</span>
            <button onClick={() => patchBlocker(b.id, { resolved: false, resolvedAt: null })} style={{ ...bG, padding: "3px 9px", fontSize: 12 }}>Reopen</button>
            <button onClick={() => dropBlocker(b.id)} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.5, padding: "0 2px" }}>✕</button>
          </Row>
        ))}
      </Section>

      {}
      <Section C={C} title={line.name + " formula owns this work"} count={tracked.length} accent={line.color}>
        {tracked.length === 0 && (
          <div style={{ fontSize: 13, color: C.muted, padding: "10px 12px", background: C.card, borderRadius: 6, lineHeight: 1.5 }}>
            Nothing tracked against {line.name} yet. Tick from the suggestions below, or use the per-line checkboxes in any task’s editor.
          </div>
        )}
        {tracked.map((t) => {
          const done = (t.s || "todo") === "done";
          const stamp = taskStamps(t)[line.key];
          const behind = stamp != null && stamp < line.rev;
          const also = taskLines(t).filter((k) => k !== line.key).map((k) => formula.lines[k]?.name).filter(Boolean);
          return (
            <Row key={t.id} C={C} tone={behind ? C.accent + "55" : C.border}>
              <input type="checkbox" checked readOnly onClick={() => toggleDep(t.id)} title={"Stop tracking against " + line.name} style={{ cursor: "pointer" }} />
              <span onClick={() => onEditTask && onEditTask(t.id)} style={{ flex: 1, minWidth: 0, cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
              {also.length > 0 && <span style={{ fontSize: 12, color: C.muted }}>also {also.join(" + ")}</span>}
              <span style={{ fontSize: 12, color: done ? C.green : C.muted }}>{(t.s || "todo").replace("_", " ")}</span>
              <span style={{ fontSize: 12, color: behind ? C.accent : C.muted, minWidth: 74, textAlign: "right" }}>
                {stamp != null ? "valid @ Rev " + stamp : "not done"}
              </span>
            </Row>
          );
        })}
      </Section>

      {suggested.length > 0 && (
        <Section C={C} title={"Suggested — not tracked against " + line.name} count={suggested.length} accent={C.muted}
          right={<button onClick={() => setShowSuggest((v) => !v)} style={bG}>{showSuggest ? "Hide" : "Show"}</button>}>
          {showSuggest && suggested.map((t) => {
            const on = taskLines(t).map((k) => formula.lines[k]?.name).filter(Boolean);
            return (
              <Row key={t.id} C={C}>
                <input type="checkbox" checked={false} onChange={() => toggleDep(t.id)} title={"Track against " + line.name} style={{ cursor: "pointer" }} />
                <span onClick={() => onEditTask && onEditTask(t.id)} style={{ flex: 1, minWidth: 0, cursor: "pointer", color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
                {on.length > 0 && <span style={{ fontSize: 12, color: C.muted }}>tracked for {on.join(" + ")}</span>}
                <span style={{ fontSize: 12, color: C.muted }}>{(t.s || "todo").replace("_", " ")}</span>
              </Row>
            );
          })}
        </Section>
      )}

      {}
      <Section C={C} title={line.name + " reformulation history"} count={(line.revisions || []).length} accent={C.purple}>
        {(line.revisions || []).length === 0 && (
          <div style={{ fontSize: 13, color: C.muted, padding: "10px 12px", background: C.card, borderRadius: 6 }}>
            No reformulations logged for {line.name} yet. Each one recorded here builds the count — how many times, how much rework, how many days of slip.
          </div>
        )}
        {(line.revisions || []).map((r) => (
          <div key={r.id} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 6, padding: "10px 12px", marginBottom: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: r.changed || r.reason ? 5 : 0 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: C.purple }}>REV {r.rev}</span>
              <span style={{ fontSize: 12, color: C.muted }}>{r.date}</span>
              <div style={{ flex: 1 }} />
              <span style={{ fontSize: 12, color: C.muted }}>{r.reopened} reopened · {r.pushed} pushed · {r.reworkDays}d rework · {r.slipDays}d slip</span>
              <button onClick={() => patchLine((cur) => ({ revisions: (cur.revisions || []).filter((x) => x.id !== r.id) }))} title="Remove this entry"
                style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", fontSize: 14.5, opacity: 0.5, padding: "0 2px" }}>✕</button>
            </div>
            {r.changed && <div style={{ fontSize: 13.5 }}>{r.changed}</div>}
            {r.reason && <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Why: {r.reason}</div>}
            {r.taskNames?.length > 0 && (
              <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5, lineHeight: 1.5 }}>Redone: {r.taskNames.join(" · ")}</div>
            )}
          </div>
        ))}
        {(line.revisions || []).length > 1 && (
          <div style={{ fontSize: 13, color: C.muted, marginTop: 8, lineHeight: 1.5 }}>
            {line.revisions.length} reformulations so far · {line.revisions.reduce((s, r) => s + (r.reworkDays || 0), 0)} days of rework · {line.revisions.reduce((s, r) => s + (r.slipDays || 0), 0)} days of cumulative slip.
          </div>
        )}
      </Section>

      {reforming && (
        <ReformModal C={C} tasks={tasks} line={line} onCancel={() => setReforming(false)} onConfirm={commitReform} />
      )}
    </div>
  );
}
