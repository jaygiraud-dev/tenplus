import { useMemo, useState, useRef, useEffect } from "react";
import { Card, Tile, TileRow, Pill, Button, Segmented } from "../ui.jsx";
import WorkloadCard from "./WorkloadCard.jsx";
import QuickAddBar, { decideQuick, writeQuick } from "./QuickAddBar.jsx";
import SubOwner from "./SubOwnerToggle.jsx";
import HardToggle, { HardChip } from "./HardToggle.jsx";
import { buildAgenda, fileDayOf, lateTasks, dueText, priorityOf, REPEAT, nextSubtask, subsFor, deferTask, rescheduleTo, setTaskDate, setSubtaskDate, DEFER_CHOICES, searchTasks, byWorkstream, blockPatch, unblockPatch, blockedLine, isMarkedBlocked } from "../../lib/taskAgenda.js";
import { dueLabel as subDueLabel, DUE_MARK, setSubtaskOwner, dueDay as dueDayOf, setSubtaskHard, hardDeadlines } from "../../lib/subtaskDue.js";
import { forSub, forProject, summary as workSummary } from "../../lib/taskWork.js";
import { WORKSTREAMS } from "../../lib/taskList.js";

const OWNER = { dylan: "Dylan", hendra: "Hendra", both: "Dylan + Hendra" };
const FOLD_KEY = "tenplus_agenda_folded";
const DEFAULT_FOLDED = ["later", "nodate", "low", "inprogress"];
const NEAR = new Set(["overdue", "today", "tomorrow", "week"]);

function useFold() {
  const [folded, setFolded] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem(FOLD_KEY)); if (Array.isArray(v)) return new Set(v); } catch {  }
    return new Set(DEFAULT_FOLDED);
  });
  const toggle = (k) => setFolded((p) => {
    const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k);
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...n])); } catch {  }
    return n;
  });
  return [folded, toggle];
}

function GroupHead({ C, label, count, tone, folded, onToggle, hint, onAdd, dot }) {
  const color = tone === "rose" ? C.rose : C.text;
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
    <button onClick={onToggle} aria-expanded={!folded}
      style={{ display: "flex", alignItems: "baseline", gap: 10, flex: 1, minWidth: 0, flexWrap: "wrap", background: "none", border: "none", padding: "18px 4px 8px", cursor: "pointer", font: "inherit", textAlign: "left" }}>
      <span style={{ fontSize: 13, color: C.faint, width: 12 }}>{folded ? "▸" : "▾"}</span>
      {dot && <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: dot, alignSelf: "center" }} />}
      <span style={{ fontSize: 17, fontWeight: 800, color }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 700, color: C.text2, background: C.inset, borderRadius: 999, padding: "1px 9px" }}>{count}</span>
      {hint && <span style={{ fontSize: 12.5, color: C.faint }}>{hint}</span>}
    </button>
    {onAdd && <button onClick={onAdd} aria-label={"Add a project to " + label}
      style={{ marginLeft: "auto", background: "none", border: "none", color: C.text2, font: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: "8px 4px", whiteSpace: "nowrap" }}>+ Add</button>}
    </div>
  );
}

function Check({ C, done, onClick, label, size = 22 }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick(); }} aria-label={label} aria-pressed={done}
      style={{ width: size, height: size, minWidth: size, borderRadius: "50%", border: "2px solid " + (done ? C.teal : C.faint), background: done ? (C.teal) : "transparent", color: "#fff", fontSize: size * 0.6, lineHeight: 1, cursor: "pointer", display: "grid", placeItems: "center", padding: 0, transition: "background 160ms, border-color 160ms" }}>
      {done ? "✓" : ""}
    </button>
  );
}

function WorkChip({ C, items, label, onOpen }) {
  if (!items || !items.length) return null;
  const { n, comments, chip } = workSummary(items);
  return (
    <button type="button" data-work-chip onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpen(); }} title={label + " — open"} aria-label={`${label}: ${n} attached, ${comments} comments${chip ? ", " + chip.label : ""}`}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, font: "inherit", fontSize: 12.5, fontWeight: 700, color: C.text2, cursor: "pointer" }}>
      {n > 0 && <span>📎 {n}</span>}{comments > 0 && <span style={{ fontWeight: 500 }}>💬 {comments}</span>}{chip && <Pill C={C} tone={chip.tone}>{chip.label}</Pill>}
    </button>
  );
}

function TaskRow({ C, t, A, now, first, onEdit, onDone, onToggleSub, onMove, onDelete, deferWeeks = 1, showDue = true, viewer, work, found, openSubs = false, allTasks = [] }) {
  const [picking, setPicking] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const blockedNote = blockedLine(t);
  const [open, setOpen] = useState(openSubs);
  const [justDone, setJustDone] = useState(false);
  const pri = priorityOf(t);
  const subs = subsFor(t, viewer);
  const doneN = subs.filter((s) => s.done).length;
  const blockers = A.graph.blockedBy.get(t.id) || [];
  const unblocks = A.graph.unblocks.get(t.id) || 0;
  const stuck = ["blocked", "waiting"].includes(t.s || "todo");
  const due = fileDayOf(t, viewer, now);
  const late = lateTasks(t, viewer, now);
  const overdue = due != null && due < new Date(new Date(now).toDateString()).getTime();
  const next = nextSubtask(t, viewer);
  const hard = hardDeadlines(t.n)[0] || null;
  const fromSub = due != null && !t.backlog && t.end != null && startOfDayMs(due) !== startOfDayMs(t.end);
  const tick = () => { setJustDone(true); setTimeout(() => onDone(t.id), 260); };
  return (
    <div data-task={t.id} style={{ borderTop: first ? "none" : "1px solid " + C.border, opacity: justDone ? 0.45 : 1, transition: "opacity 240ms" }}>
      <div style={{ display: "flex", gap: 14, padding: "13px 18px", alignItems: "flex-start" }}>
        <div style={{ paddingTop: 1 }}><Check C={C} done={justDone} onClick={tick} label={"Mark “" + t.name + "” done"} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
            <button onClick={() => onEdit(t.id)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 15, fontWeight: 700, color: C.text, cursor: "pointer", textAlign: "left", textDecoration: justDone ? "line-through" : "none" }}>{t.name}</button>
            {pri === "high" && <Pill C={C} tone="rose" strong>High</Pill>}
            {pri === "low" && <Pill C={C}>Low</Pill>}
            {hard && <HardChip C={C} label={"Hard deadline " + (hard.due ? new Date(dueDayOf(hard.due)).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "")} title={"Hard deadline: " + hard.text + " — a fine or penalty if missed."} />}
            {t.rep && <span title={REPEAT[t.rep]} style={{ fontSize: 12.5, color: C.text2 }}>↻ {t.rep === "weekly" ? "Weekly" : "Monthly"}</span>}
          </div>
          {found && <div data-found style={{ fontSize: 13, color: C.text2, marginTop: 4 }}>{found}</div>}
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 5, flexWrap: "wrap", fontSize: 13, color: C.text2 }}>
            {showDue && due != null && (fromSub || !onMove || overdue || due - startOfDayMs(now) < 2 * 86400000) && <span style={{ color: overdue ? C.rose : C.text2, fontWeight: overdue ? 700 : 400 }}>{fromSub ? "Next task: " + dueText(due, now).replace(/^Due /, "due ") : dueText(due, now)}</span>}
            {late.length > 0 && <button onClick={() => setOpen(true)} title={late.map((x) => x.text).join(" · ")} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 700, color: C.rose, cursor: "pointer" }}>{late.length} {late.length === 1 ? "task" : "tasks"} late</button>}
            {onMove && <DateChip C={C} label="Start" name={t.name} value={t.backlog ? null : t.start} onPick={(day) => onMove(t, setTaskDate(t, "start", day, now), day == null ? "Start cleared" : "Start " + shortDay(day))} />}
            {onMove && <DateChip C={C} label="Due" name={t.name} value={t.backlog ? null : t.end} late={!fromSub && overdue} onPick={(day) => onMove(t, setTaskDate(t, "end", day, now), day == null ? "Due date cleared" : "Due " + shortDay(day))} />}
            {t.o && OWNER[t.o] && <span>{OWNER[t.o]}</span>}
            {!t.o && <span style={{ color: C.faint }}>No owner</span>}
            <WorkChip C={C} items={forProject(work, t.id)} label="Comments and work on the project" onOpen={() => onEdit(t.id)} />
            {(t.s || "todo") === "in_progress" && <Pill C={C} tone="teal">In progress</Pill>}
            {stuck && <Pill C={C} tone="amber">{t.s === "waiting" ? "Waiting" : "Blocked"}</Pill>}
            {unblocks > 0 && <span style={{ color: C.teal, fontWeight: 700 }}>Unblocks {unblocks}</span>}
            {subs.length > 0 && (
              <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
                style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 700, color: C.text2, cursor: "pointer" }}>
                <span>{open ? "▾" : "▸"} {doneN}/{subs.length} subtasks</span>
                <span aria-hidden="true" style={{ width: 60, height: 5, borderRadius: 3, background: C.inset, overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", width: (subs.length ? (100 * doneN) / subs.length : 0) + "%", background: C.teal, transition: "width 400ms" }} />
                </span>
              </button>
            )}
          </div>
          {blockers.length > 0 && (
            <div style={{ fontSize: 13, color: C.amber, marginTop: 5 }}>
              Blocked by {blockers.map((b, i) => <span key={b.id}>{i ? ", " : ""}<button onClick={() => onEdit(b.id)} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>{b.name}</button></span>)}
            </div>
          )}
          {blockedNote && !blocking && (
            <div data-blocked-note style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 13, color: C.amber, fontWeight: 700, marginTop: 5 }}>
              <span>⛔ {t.bn ? "Blocked by: " + t.bn : "Blocked, no note yet"}</span>
              {onMove && <button onClick={() => setBlocking(true)} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontSize: 12.5, fontWeight: 500, color: C.text2, textDecoration: "underline", cursor: "pointer" }}>{t.bn ? "Edit note" : "Add note"}</button>}
            </div>
          )}
          {blocking && onMove && <BlockForm C={C} t={t} allTasks={allTasks} onCancel={() => setBlocking(false)}
            onSave={(note) => { setBlocking(false); onMove(t, blockPatch(t, note, allTasks), note.trim() ? "Blocked: " + note.trim() : "Marked blocked"); }} />}
          {!open && subs.length > 0 && doneN === subs.length && (
            <div style={{ fontSize: 13, color: C.teal, fontWeight: 700, marginTop: 5 }}>All tasks done — tick the project when it's finished</div>
          )}
          {!open && next && subs.length > 0 && (
            <div title={next.text} style={{ fontSize: 13, color: C.text2, marginTop: 5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Next: {next.text}{next.due ? " · " + subDueLabel(next.due, new Date(new Date(now).toDateString()).getTime()) : ""}</div>
          )}
          {open && (
            <div style={{ marginTop: 8, display: "grid", gap: 2 }}>
              {subs.map((s) => (
                <div key={s.idx} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 14, color: s.done ? C.faint : C.text }}>
                  <Check C={C} size={18} done={s.done} onClick={() => onToggleSub(t.id, s.idx)} label={(s.done ? "Untick " : "Tick ") + s.text} />
                  <span style={{ flex: 1, textDecoration: s.done ? "line-through" : "none" }}>{s.text}</span>
                  <WorkChip C={C} items={forSub(work, t.id, s.text)} label={`Comments and work on “${s.text}”`} onOpen={() => onEdit(t.id)} />
                  {onMove
                    ? <SubOwner C={C} who={s.assignee} text={s.text} onPick={(who) => onMove(t, { n: setSubtaskOwner(t.n, s.idx, who) }, who ? `“${s.text}” → ${OWNER[who]}` : `“${s.text}” has no owner`)} />
                    : s.assignee && <span style={{ fontSize: 12.5, color: C.text2 }}>{OWNER[s.assignee] || s.assignee}</span>}
                  {onMove && !s.done && <HardToggle C={C} small on={s.hard} text={s.text}
                    onPick={(on) => onMove(t, { n: setSubtaskHard(t.n, s.idx, on) }, on ? `“${s.text}” is a hard deadline` : `“${s.text}” is a normal date`)} />}
                  {(!onMove || s.done) && s.hard && <HardChip C={C} label="Hard deadline" />}
                  {onMove && !s.done
                    ? <DateChip C={C} label="Due" name={s.text} small value={s.due ? dueDayOf(s.due) : null} late={late.some((x) => x.idx === s.idx)}
                        onPick={(day) => onMove(t, setSubtaskDate(t, s.idx, day), day == null ? `“${s.text}” has no date` : `“${s.text}” due ${shortDay(day)}`)} />
                    : <span style={{ minWidth: 140, textAlign: "right", fontSize: 12.5, color: late.some((x) => x.idx === s.idx) ? C.rose : C.text2, fontWeight: late.some((x) => x.idx === s.idx) ? 700 : 400, whiteSpace: "nowrap" }}>{s.due && !s.done ? `${DUE_MARK} ${subDueLabel(s.due, new Date(new Date(now).toDateString()).getTime())}` : ""}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
        {(onEdit || onMove || onDelete) && (
          <div className="tv-row-actions" style={{ display: "flex", gap: 2, alignItems: "center", flexShrink: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {onEdit && <QuietBtn C={C} onClick={() => onEdit(t.id)} label={`Open “${t.name}”`}>Open</QuietBtn>}
            {onMove && (isMarkedBlocked(t)
              ? <QuietBtn C={C} onClick={() => onMove(t, unblockPatch(t), "Unblocked")} label={`Unblock “${t.name}”`}>Unblock</QuietBtn>
              : <QuietBtn C={C} onClick={() => setBlocking(true)} label={`Set “${t.name}” as blocked`}>Blocked</QuietBtn>)}
            {onMove && <QuietBtn C={C} onClick={() => onMove(t, deferTask(t, deferWeeks, now), `Deferred ${deferWeeks} week${deferWeeks === 1 ? "" : "s"}`)} label={`Defer “${t.name}” ${deferWeeks} week${deferWeeks === 1 ? "" : "s"}`}>Defer {deferWeeks}w</QuietBtn>}
            {onMove && (picking
              ? <input type="date" autoFocus aria-label={`New date for “${t.name}”`} defaultValue={due != null ? isoDay(due) : ""}
                  onChange={(e) => { const v = e.target.value; if (!v) return; const [y, m, d] = v.split("-").map(Number); setPicking(false); onMove(t, rescheduleTo(t, new Date(y, m - 1, d).getTime(), now), "Moved to " + new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })); }}
                  onBlur={() => setPicking(false)} onKeyDown={(e) => { if (e.key === "Escape") setPicking(false); }}
                  style={{ fontSize: 13, padding: "4px 6px", background: C.inputBg, color: C.text, border: "1px solid " + C.border, borderRadius: 6 }} />
              : <QuietBtn C={C} onClick={() => setPicking(true)} label={`Reschedule “${t.name}”`}>Reschedule</QuietBtn>)}
            {onDelete && <QuietBtn C={C} danger onClick={() => onDelete(t)} label={`Delete “${t.name}”`}>Delete</QuietBtn>}
          </div>
        )}
      </div>
    </div>
  );
}

function BlockForm({ C, t, allTasks, onSave, onCancel }) {
  const [note, setNote] = useState(t.bn || "");
  const listId = "tv-block-" + t.id;
  const open = (allTasks || []).filter((x) => x && x.id !== t.id && (x.s || "todo") !== "done" && x.name);
  return (
    <div data-block-form style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
      <input autoFocus value={note} list={listId} onChange={(e) => setNote(e.target.value)} placeholder="Blocked by what? A note, or pick a project"
        aria-label={`What is “${t.name}” blocked by?`}
        onKeyDown={(e) => { if (e.key === "Enter") onSave(note); if (e.key === "Escape") onCancel(); }}
        style={{ flex: "1 1 260px", minWidth: 0, fontSize: 13.5, padding: "6px 8px", background: C.inputBg, color: C.text, border: "1px solid " + C.border, borderRadius: 6, font: "inherit" }} />
      <datalist id={listId}>{open.map((x) => <option key={x.id} value={x.name} />)}</datalist>
      <Button C={C} kind="primary" style={{ fontSize: 13, padding: "6px 12px", minHeight: 32 }} onClick={() => onSave(note)}>{(t.s || "todo") === "blocked" ? "Save note" : "Mark blocked"}</Button>
      <QuietBtn C={C} onClick={onCancel} label="Cancel">Cancel</QuietBtn>
    </div>
  );
}

const startOfDayMs = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const shortDay = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

const SETTLE_MS = 900;
function DateChip({ C, label, name, value, late, onPick, small }) {
  const stored = value != null ? isoDay(value) : "";
  const [draft, setDraft] = useState(stored);
  const editing = useRef(false);
  const timer = useRef(null);
  const sent = useRef(stored);
  useEffect(() => { if (!editing.current) { setDraft(stored); sent.current = stored; } }, [stored]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const commit = (v) => {
    clearTimeout(timer.current);
    if (v === sent.current) return;
    if (!v) { sent.current = ""; return onPick(null); }
    const [y, m, d] = v.split("-").map(Number);
    if (!(y >= 2000 && y < 2100) || !m || !d) return;
    sent.current = v;
    onPick(new Date(y, m - 1, d).getTime());
  };
  return (
    <label data-date={small ? "sub-due" : label.toLowerCase()} title={`${label} date — click to change`}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, background: C.inset, border: "1px solid " + (late ? C.roseLine || C.rose : C.border), borderRadius: 8, padding: small ? "1px 4px 1px 7px" : "2px 4px 2px 9px", fontSize: 12.5, fontWeight: 700, color: late ? C.rose : C.text2, cursor: "pointer", flexShrink: 0 }}>
      {small ? DUE_MARK : label}
      <input type="date" aria-label={`${label} date for “${name}”`} value={draft}
        onClick={(e) => { e.stopPropagation(); try { e.currentTarget.showPicker?.(); } catch {  } }}
        onFocus={() => { editing.current = true; }}
        onChange={(e) => { const v = e.target.value; setDraft(v); clearTimeout(timer.current); if (v) timer.current = setTimeout(() => commit(v), SETTLE_MS); }}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(e.currentTarget.value); } }}
        onBlur={(e) => { editing.current = false; const el = e.currentTarget; if (el.validity?.badInput) { clearTimeout(timer.current); setDraft(stored); return; } commit(el.value); if (sent.current !== el.value) setDraft(stored); }}
        style={{ font: "inherit", fontSize: 12.5, fontWeight: 700, color: late ? C.rose : C.text, background: "transparent", border: "none", padding: "2px 0", colorScheme: C.mode === "light" ? "light" : "dark", cursor: "pointer", width: 118 }} />
    </label>
  );
}

const isoDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function QuietBtn({ C, onClick, label, danger, children }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick(); }} aria-label={label} title={label}
      style={{ background: "none", border: "none", borderRadius: 8, padding: "6px 8px", minHeight: 32, font: "inherit", fontSize: 13, fontWeight: 700, color: danger ? C.rose : C.text2, cursor: "pointer", whiteSpace: "nowrap" }}
      onMouseEnter={(e) => { e.currentTarget.style.background = C.inset; }} onMouseLeave={(e) => { e.currentTarget.style.background = "none"; }}>
      {children}
    </button>
  );
}

function SearchBox({ C, value, onChange }) {
  return (
    <div data-search style={{ position: "relative", flex: "0 1 240px", minWidth: 180 }}>
      <span aria-hidden="true" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", fontSize: 14, color: C.faint, pointerEvents: "none" }}>⌕</span>
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") onChange(""); }}
        placeholder="Search projects and tasks" aria-label="Search projects and tasks"
        style={{ width: "100%", boxSizing: "border-box", padding: "8px 30px 8px 30px", borderRadius: 10, border: "1px solid " + C.border, background: C.card, color: C.text, font: "inherit", fontSize: 14 }} />
      {value && <button type="button" onClick={() => onChange("")} aria-label="Clear the search"
        style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", color: C.text2, cursor: "pointer", fontSize: 13, padding: 4 }}>✕</button>}
    </div>
  );
}

function SearchResults({ C, q, hits, rowProps, onEdit, onClear }) {
  const open = hits.filter((h) => !h.done);
  const done = hits.filter((h) => h.done);
  const where = (h) => h.hit === "task" ? "Task: " + h.line : h.hit === "notes" ? "Found in the description" : null;
  const clear = <button onClick={onClear} style={{ background: "none", border: "none", color: C.text2, cursor: "pointer", font: "inherit", fontSize: 13 }}>Clear search ›</button>;
  return (
    <div data-group="search" style={{ marginTop: 8 }}>
      <Card C={C} flush title={`${open.length} open ${open.length === 1 ? "project matches" : "projects match"} “${q.trim()}”`} right={clear}>
        {open.length
          ? open.map((h, i) => <TaskRow key={h.t.id} {...rowProps} t={h.t} first={!i} found={where(h)} openSubs={h.hit === "task"} />)
          : <div style={{ padding: "4px 20px 18px", color: C.text2, fontSize: 14 }}>No open project matches.{done.length ? "" : " Try fewer words."}</div>}
      </Card>
      {done.length > 0 && (
        <Card C={C} flush title={`Done (${done.length})`} style={{ marginTop: 12 }}>
          {done.map((h, i) => (
            <div key={h.t.id} data-task={h.t.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 18px", borderTop: i ? "1px solid " + C.border : "none" }}>
              <Pill C={C} tone="teal">Done</Pill>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text2 }}>{h.t.name}</div>
                {where(h) && <div style={{ fontSize: 13, color: C.faint, marginTop: 2 }}>{where(h)}</div>}
              </div>
              {onEdit && <QuietBtn C={C} onClick={() => onEdit(h.t.id)} label={`Open “${h.t.name}”`}>Open</QuietBtn>}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

const DEFER_KEY = "tenplus_defer_weeks";
const BY_KEY = "tenplus_agenda_by";

export default function TaskAgenda({ C, tasks, ws, viewer, onEdit, onSetStatus, onToggleSubtask, onAdd, allTasks, people, capacity, onSetCapacity, onPatch, onDelete, onRestore, me, work = [] }) {
  const now = Date.now();
  const A = useMemo(() => buildAgenda(tasks, now, viewer), [tasks, viewer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [folded, toggle] = useFold();
  const [only, setOnly] = useState(null);
  const [q, setQ] = useState("");
  const hits = useMemo(() => searchTasks(tasks, q, { who: viewer, now }), [tasks, q, viewer]); // eslint-disable-line react-hooks/exhaustive-deps
  const searching = q.trim().length > 0;
  const [by, setBy] = useState(() => { try { return ["workstream", "category"].includes(localStorage.getItem(BY_KEY)) ? "workstream" : "date"; } catch { return "date"; } });
  const pickBy = (v) => { setBy(v); try { localStorage.setItem(BY_KEY, v); } catch {  } };
  const workstreams = useMemo(() => (ws ? Object.entries(ws).map(([key, v]) => ({ key, label: v.label || key, color: v.color })) : WORKSTREAMS), [ws]);
  const onDone = (id) => onSetStatus(id, "done");
  const [deferWeeks, setDeferWeeks] = useState(() => { try { const v = Number(localStorage.getItem(DEFER_KEY)); return DEFER_CHOICES.includes(v) ? v : 1; } catch { return 1; } });
  const pickDefer = (w) => { setDeferWeeks(w); try { localStorage.setItem(DEFER_KEY, String(w)); } catch {  } };
  const [undo, setUndo] = useState(null);
  const undoT = useRef(null);
  useEffect(() => () => clearTimeout(undoT.current), []);
  const offerUndo = (before, text, extra = {}) => { clearTimeout(undoT.current); setUndo({ before, text, ...extra }); undoT.current = setTimeout(() => setUndo(null), 10000); };
  const canQuick = !!(onPatch && onRestore && onDelete);
  const quickAdd = async (input) => {
    const decision = await decideQuick(input, { allTasks: allTasks || tasks, me });
    const r = writeQuick(input, decision, { allTasks: allTasks || tasks, onPatch, onRestore, onDelete });
    const show = (res) => offerUndo(null, res.text, { run: res.undo, own: res.own ? () => show(res.own()) : null });
    show(r);
  };
  const onMove = onPatch ? (t, patch, text) => { if (!Object.keys(patch).length) return; onPatch(t.id, patch); offerUndo(t, `${text} — “${t.name}”`); } : null;
  const onDel = onDelete ? (t) => { onDelete(t.id); offerUndo(t, `Deleted “${t.name}”`); } : null;
  const rowProps = { C, A, now, onEdit, onDone, onToggleSub: onToggleSubtask, onMove, onDelete: onDel, deferWeeks, viewer, work, allTasks: allTasks || tasks };

  const show = (k) => !only || only === k || (only === "week" && ["overdue", "today", "tomorrow", "week"].includes(k));
  const cats = by === "workstream" ? byWorkstream(A, workstreams, { who: viewer, now, keep: show }) : [];
  const byBar = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "16px 0 4px", fontSize: 13, color: C.text2 }}>
      {only !== "stuck" && <>
        Show
        <Segmented C={C} label="Show the List" value={by} onChange={pickBy} options={[{ value: "date", label: "By date" }, { value: "workstream", label: "By workstream" }]} />
        {only && <button onClick={() => setOnly(null)} style={{ background: "none", border: "none", color: C.text2, cursor: "pointer", font: "inherit", fontSize: 13 }}>Show everything ›</button>}
      </>}
      {onPatch && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
          Defer by
          <Segmented C={C} label="Defer by" value={deferWeeks} onChange={pickDefer} options={DEFER_CHOICES.map((w) => ({ value: w, label: w + (w === 1 ? " week" : " weeks") }))} />
        </span>
      )}
    </div>
  );
  const addBar = (
    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 14, flexWrap: "wrap", marginBottom: 14 }}>
      {canQuick && <QuickAddBar C={C} onAdd={quickAdd} />}
      <SearchBox C={C} value={q} onChange={setQ} />
      {onAdd && <Button C={C} kind="primary" onClick={() => onAdd("today")}>+ Add project</Button>}
    </div>
  );
  const undoBar = undo && (
    <div role="status" className="tv-enter" style={{ position: "sticky", bottom: 16, zIndex: 5, display: "flex", alignItems: "center", gap: 12, margin: "12px auto 0", maxWidth: 640, padding: "10px 16px", borderRadius: 12, background: C.text, color: C.bg, boxShadow: C.shadowLoud, fontSize: 14 }}>
      <span style={{ flex: 1, minWidth: 0 }}>{undo.text}</span>
      {undo.own && <button onClick={() => { setUndo(null); undo.own(); }} style={{ background: "none", border: "1px solid " + C.bg, color: C.bg, borderRadius: 8, padding: "5px 12px", font: "inherit", fontWeight: 800, cursor: "pointer" }}>Own project instead</button>}
      {onRestore && <button onClick={() => { if (undo.run) undo.run(); else onRestore(undo.before); setUndo(null); }} style={{ background: "none", border: "1px solid " + C.bg, color: C.bg, borderRadius: 8, padding: "5px 12px", font: "inherit", fontWeight: 800, cursor: "pointer" }}>Undo</button>}
      <button onClick={() => setUndo(null)} aria-label="Dismiss" style={{ background: "none", border: "none", color: C.bg, cursor: "pointer", fontSize: 14 }}>✕</button>
    </div>
  );

  return (
    <div style={{ margin: "0 auto", padding: "20px 20px 60px" }}>
      {addBar}
      <TileRow min={150}>
        <Tile C={C} value={A.counts.overdue} label="Overdue" tone={A.counts.overdue ? "rose" : undefined} loud={A.counts.overdue > 0} onClick={() => setOnly(only === "overdue" ? null : "overdue")} selected={only === "overdue"} />
        <Tile C={C} value={A.counts.today} label="Due today" onClick={() => setOnly(only === "today" ? null : "today")} selected={only === "today"} />
        <Tile C={C} value={A.counts.week} label="Due this week" onClick={() => setOnly(only === "week" ? null : "week")} selected={only === "week"} />
        <Tile C={C} value={A.counts.blocked} label="Blocked or waiting" tone={A.counts.blocked ? "amber" : undefined} onClick={() => setOnly(only === "stuck" ? null : "stuck")} selected={only === "stuck"} />
        <Tile C={C} value={A.counts.doneWeek} label="Done this week" tone="teal" />
      </TileRow>

      {!searching && byBar}
      {searching ? (
        <SearchResults C={C} q={q} hits={hits} rowProps={rowProps} onEdit={onEdit} onClear={() => setQ("")} />
      ) : only === "stuck" ? (
        <Card C={C} flush title="Blocked or waiting" right={<button onClick={() => setOnly(null)} style={{ background: "none", border: "none", color: C.text2, cursor: "pointer", font: "inherit", fontSize: 13 }}>Show everything ›</button>}>
          {A.waiting.length ? A.waiting.map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} />) : <div style={{ padding: "4px 20px 18px", color: C.text2, fontSize: 14 }}>Nothing is stuck.</div>}
        </Card>
      ) : (
        <>
          {!only && onPatch && people?.length > 0 && <WorkloadCard C={C} tasks={allTasks || tasks} people={people} capacity={capacity} onSetCapacity={onSetCapacity} onPatch={onPatch} onEdit={onEdit} />}
          {!only && A.unblock.length > 0 && (
            <div data-group="unblock"><Card C={C} flush tone="amber" title="Unblock these first" style={{ marginBottom: 8 }}>
              {A.unblock.slice(0, 5).map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} />)}
            </Card></div>
          )}

          {by === "workstream" && (cats.length ? cats.map((c) => {
            const fk = "ws:" + c.key;
            const isFolded = folded.has(fk);
            return (
              <section key={fk} data-workstream={c.key}>
                <GroupHead C={C} label={c.label} dot={c.color} count={c.tasks.length} folded={isFolded} onToggle={() => toggle(fk)} />
                {!isFolded && (
                  <Card C={C} flush style={{ marginBottom: 4 }}>
                    {c.tasks.map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} />)}
                  </Card>
                )}
              </section>
            );
          }) : <div style={{ padding: "18px 4px", fontSize: 14, color: C.text2 }}>Nothing open here.</div>)}

          {by === "date" && A.groups.filter((g) => show(g.key) && NEAR.has(g.key)).map((g) => {
            const isFolded = folded.has(g.key) && only !== g.key;
            return (
              <section key={g.key} data-group={g.key}>
                <GroupHead C={C} label={g.label} count={g.tasks.length} tone={g.tone} folded={isFolded} onToggle={() => toggle(g.key)}
                  hint={g.key === "low" ? "worked on when the rest is clear" : g.key === "nodate" ? "give these a date to plan them" : null}
                  onAdd={onAdd && g.key !== "overdue" ? () => onAdd(g.key) : null} />
                {!isFolded && !g.tasks.length && (
                  <div style={{ padding: "2px 30px 6px", fontSize: 14, color: C.text2 }}>{g.key === "today" ? "Nothing due today." : "Nothing due tomorrow."}</div>
                )}
                {!isFolded && g.tasks.length > 0 && (
                  <Card C={C} flush style={{ marginBottom: 4 }}>
                    {g.tasks.map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} showDue={!["today"].includes(g.key)} />)}
                  </Card>
                )}
              </section>
            );
          })}

          {by === "date" && !only && A.inProgress.length > 0 && (
            <section data-group="inprogress">
              <GroupHead C={C} label="In progress, due later" count={A.inProgress.length} folded={folded.has("inprogress")} onToggle={() => toggle("inprogress")} hint="started, not due until after this week" />
              {!folded.has("inprogress") && (
                <Card C={C} flush>
                  {A.inProgress.map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} />)}
                </Card>
              )}
            </section>
          )}
          {by === "date" && A.groups.filter((g) => show(g.key) && !NEAR.has(g.key)).map((g) => {
            const isFolded = folded.has(g.key) && only !== g.key;
            return (
              <section key={g.key} data-group={g.key}>
                <GroupHead C={C} label={g.label} count={g.tasks.length} tone={g.tone} folded={isFolded} onToggle={() => toggle(g.key)}
                  hint={g.key === "low" ? "worked on when the rest is clear" : g.key === "nodate" ? "give these a date to plan them" : null}
                  onAdd={onAdd && g.key !== "overdue" ? () => onAdd(g.key) : null} />
                {!isFolded && !g.tasks.length && (
                  <div style={{ padding: "2px 30px 6px", fontSize: 14, color: C.text2 }}>{g.key === "today" ? "Nothing due today." : "Nothing due tomorrow."}</div>
                )}
                {!isFolded && g.tasks.length > 0 && (
                  <Card C={C} flush style={{ marginBottom: 4 }}>
                    {g.tasks.map((t, i) => <TaskRow key={t.id} {...rowProps} t={t} first={!i} showDue={!["today"].includes(g.key)} />)}
                  </Card>
                )}
              </section>
            );
          })}

        </>
      )}
      {undoBar}
    </div>
  );
}
