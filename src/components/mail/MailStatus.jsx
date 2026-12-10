import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Card, Pill, Button, Skeleton, Segmented, tone } from "../ui";
import { RUN1_STEPS, GROUPS, agoText, fmtDay, NEXT_RULES, STEP_RULES, BALL_RULES, GROUP_RULES, SCOPE_RULES, WRITES, NEVER, QUIET_DAYS, ORDER_LATE_DAYS, SOON_DAYS } from "../../lib/pulse";
import { TURN } from "../../lib/mailbox";
import { TaskChips, AskPill } from "./TaskChips";
import { shownAsks } from "../../lib/mailTasks";

const BALL = {
  you: { label: "You", tone: "rose" },
  them: { label: "Them", tone: "teal" },
  quiet: { label: "Quiet", tone: "amber" },
  none: { label: "Nothing open", tone: null },
};
const COLS = "minmax(200px, 250px) repeat(7, 62px) minmax(240px, 1fr) minmax(220px, 300px)";

export default function MailStatus({ C, data, loading, filter, setFilter, onReply, onNudge, onOpen, onFind, onPay, onMark, onSet, onFlagDelete, onUnlink, taskAct }) {
  const [open, setOpen] = useState(null);
  const [rules, setRules] = useState(false);
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem("tenplus_status_folded") === "1"; } catch { return false; } });
  const fold = () => setFolded((v) => { const n = !v; try { localStorage.setItem("tenplus_status_folded", n ? "1" : "0"); } catch {  } return n; });
  const p = data?.pipelines?.[0];
  if (loading && !p) return <Card C={C}><Skeleton C={C} rows={8} /></Card>;
  if (!p) return <Card C={C}><div style={{ fontSize: 14, color: C.text2 }}>No pipeline to show yet.</div></Card>;

  const rows = p.rows.filter((r) => filter === "all" || r.group === filter);
  const groups = GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.key) })).filter((g) => g.rows.length);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {rules && <RulesPanel C={C} onClose={() => setRules(false)} />}
      <style>{STEP_CSS}</style>
      <div style={{ padding: "12px 20px", borderRadius: 12, background: C.inset, border: "1px solid " + C.border, fontSize: 14, fontWeight: 700, color: C.text2 }}>
        Between purchase runs
      </div>
      <Card C={C} flush
        title={<div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <button onClick={fold} aria-expanded={!folded} title={folded ? "Show" : "Fold"} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 14, fontWeight: 800, color: C.text, cursor: "pointer" }}>{folded ? "▸" : "▾"}</button>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.text }}>{p.label}</h2>
          {p.target && <Pill C={C} strong>Production {fmtDay(new Date(p.target + "T00:00:00"))} · {p.daysLeft} days</Pill>}
          <button onClick={() => setRules((v) => !v)} aria-expanded={rules} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13, fontWeight: 700, color: C.tealText, cursor: "pointer" }}>ⓘ How Status decides</button>
        </div>}
        right={<Segmented C={C} label="Show" value={filter} onChange={setFilter} options={[
          { value: "all", label: `All ${p.counts.total}` },
          { value: "you", label: `Needs you · ${p.counts.you}` },
          { value: "stalled", label: `Stalled · ${p.counts.stalled}` },
          { value: "moving", label: `Moving · ${p.counts.moving}` },
        ]} />}>
        {!folded && <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 1210 }}>
            <div style={{ display: "grid", gridTemplateColumns: COLS, columnGap: 8, padding: "10px 20px", background: C.inset, borderTop: "1px solid " + C.border, fontSize: 12.5, fontWeight: 700, color: C.faint, alignItems: "end" }}>
              <span>Who · what</span>
              {RUN1_STEPS.map((s) => <span key={s.key} style={{ textAlign: "center" }}>{s.label}</span>)}
              <span>Ball · last word</span>
              <span>Next move · by</span>
            </div>
            {!groups.length && <div style={{ padding: "20px", fontSize: 14, color: C.text2 }}>Nothing here.</div>}
            {groups.map((g) => (
              <div key={g.key}>
                <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "14px 20px 6px", borderTop: "1px solid " + C.border }}>
                  <span style={{ fontSize: 13.5, fontWeight: 800, color: g.tone ? tone(C, g.tone).fg : C.text }}>{g.label}</span>
                  <span style={{ fontSize: 12.5, color: C.faint }}>{g.rows.length}</span>
                </div>
                {g.rows.map((r) => (
                  <StatusRow key={r.id} C={C} r={r} open={open === r.id} toggle={() => setOpen(open === r.id ? null : r.id)}
                    onReply={onReply} onNudge={onNudge} onOpen={onOpen} onFind={onFind} onPay={onPay} onMark={onMark} onSet={onSet} onFlagDelete={onFlagDelete} taskAct={taskAct} />
                ))}
              </div>
            ))}
          </div>
        </div>}
      </Card>

      {p.linked.length > 0 && (
        <Card C={C} flush title={`Other conversations ${p.label.replace(/ suppliers$/, "")} waits on`}>
          {p.linked.map((l, i) => {
            const b = BALL[l.kind] || BALL.none;
            return (
              <div key={l.thread.thread_id} style={{ display: "flex", gap: 14, alignItems: "center", padding: "13px 20px", borderTop: i ? "1px solid " + C.border : "none", flexWrap: "wrap" }}>
                <Pill C={C} tone={b.tone} strong>{b.label}</Pill>
                <button onClick={() => onOpen(l.thread.thread_id)} style={{ flex: 1, minWidth: 240, textAlign: "left", border: "none", background: "none", padding: 0, font: "inherit", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 15, fontWeight: 700 }}>{l.thread.counterpart_name || l.thread.counterpart_email} — {l.thread.subject}</span>
                  <span style={{ fontSize: 13.5, color: C.text2 }}>{l.thread.last_said}</span>
                </button>
                {l.tasks?.length > 0 && <TaskChips C={C} tasks={l.tasks} act={taskAct?.(l.thread.thread_id)} />}
                <span style={{ fontSize: 12.5, color: C.faint }}>{agoText(l.days)}</span>
                {l.kind === "you" && <Button C={C} onClick={() => onReply(l.thread.thread_id)} style={SMALL}>Reply</Button>}
                {l.kind === "quiet" && <Button C={C} onClick={() => onNudge(l.thread.thread_id, null)} style={SMALL}>Nudge</Button>}
                <button onClick={() => onUnlink(l.thread.thread_id)} aria-label="Unlink from this pipeline" title="Unlink" style={X(C)}>✕</button>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

const shortName = (n) => String(n || "").split(/ \/ | \(/)[0].trim();
const ruleTip = (key) => { const i = NEXT_RULES.findIndex((x) => x.key === key); return i < 0 ? "" : `Rule ${i + 1}: ${NEXT_RULES[i].rule}`; };

function RulesPanel({ C, onClose }) {
  const h = { margin: "0 0 8px", fontSize: 15, fontWeight: 800, color: C.text };
  const li = { fontSize: 14, color: C.text2, lineHeight: 1.5 };
  const sym = (k) => {
    const base = { width: 18, height: 18, borderRadius: "50%", boxSizing: "border-box", display: "inline-block", flex: "none", marginTop: 2 };
    if (k === "d") return <span style={{ ...base, background: C.tealTint, border: "1px solid " + C.tealLine }} />;
    if (k === "p") return <span style={{ ...base, background: C.amberTint, border: "1.5px solid " + C.amberDot }} />;
    if (k === "l") return <span style={{ ...base, background: C.roseFill }} />;
    if (k === "n") return <span style={{ ...base, textAlign: "center", color: C.faint, fontSize: 13 }}>—</span>;
    return <span style={{ ...base, border: "1.5px solid " + C.borderLight }} />;
  };
  return (
    <div className="tv-enter"><Card C={C} title="How Status decides" right={<button onClick={onClose} aria-label="Close" style={X(C)}>✕</button>}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 24 }}>
        <section>
          <h3 style={h}>The steps</h3>
          <div style={{ ...li, marginBottom: 8 }}>A circle with a ▾ can be set by hand — the PO's status, or the shipment (Landed at the production site receives it into stock; going back takes it out again, whether it came in on Purchasing or by its shipment). Gantt, Inventory & Freight and Purchasing follow. A plain circle is read from somewhere else; its tooltip says where.</div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, color: C.text2, marginBottom: 10 }}>
            {[["d", "Done"], ["p", "In progress"], ["t", "Not yet"], ["l", "Late"], ["n", "Not needed"]].map(([k, l]) => <span key={k} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>{sym(k)}{l}</span>)}
          </div>
          {RUN1_STEPS.map((s) => (
            <div key={s.key} style={{ display: "flex", gap: 10, padding: "6px 0", borderTop: "1px solid " + C.border }}>
              <strong style={{ width: 92, flex: "none", fontSize: 14, color: C.text }}>{s.label}</strong>
              <span style={li}>{STEP_RULES[s.key]}</span>
            </div>
          ))}
          <h3 style={{ ...h, marginTop: 18 }}>Whose turn (the Ball)</h3>
          {BALL_RULES.map((b) => <div key={b.kind} style={{ ...li, padding: "4px 0" }}>{b.rule}</div>)}
          <h3 style={{ ...h, marginTop: 18 }}>Whose Status</h3>
          {Object.entries(SCOPE_RULES).map(([k, r]) => <div key={k} style={{ ...li, padding: "4px 0" }}>{r}</div>)}
          <h3 style={{ ...h, marginTop: 18 }}>The groups</h3>
          {GROUPS.map((g) => <div key={g.key} style={{ ...li, padding: "4px 0" }}><strong style={{ color: g.tone ? tone(C, g.tone).fg : C.text }}>{g.label}</strong> — {GROUP_RULES[g.key]}</div>)}
        </section>
        <section>
          <h3 style={h}>The next move — the first rule that applies</h3>
          <ol style={{ margin: 0, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 4 }}>
            {NEXT_RULES.map((r) => (
              <li key={r.key} style={li}>{r.rule}{r.yours && <span style={{ marginLeft: 8 }}><Pill C={C} tone="rose">Needs you</Pill></span>}{r.mail && <span style={{ marginLeft: 8 }}><Pill C={C}>from your email</Pill></span>}</li>
            ))}
          </ol>
          <h3 style={{ ...h, marginTop: 18 }}>What Status can change</h3>
          {WRITES.map((w) => <div key={w.action} style={{ ...li, padding: "3px 0" }}>✓ {w.what}</div>)}
          <h3 style={{ ...h, marginTop: 18 }}>What it never does</h3>
          {NEVER.map((n) => <div key={n} style={{ ...li, padding: "3px 0" }}>✕ {n}</div>)}
          <div style={{ fontSize: 12.5, color: C.faint, marginTop: 16 }}>
            Thresholds: quiet = their turn over {QUIET_DAYS} days · a missing PO is late {ORDER_LATE_DAYS} day before its order-by date · “soon” = within {SOON_DAYS} days. Change them by asking Claude; they live in src/lib/pulse.js and this panel reads them from there.
          </div>
        </section>
      </div>
    </Card></div>
  );
}

const SMALL = { minHeight: 34, padding: "6px 12px", fontSize: 13 };
const X = (C) => ({ border: "none", background: "transparent", color: C.text2, fontSize: 15, width: 32, height: 32, borderRadius: 8, cursor: "pointer" });

const STEP_CSS = ".tv-stepbtn:hover,.tv-stepbtn:focus-visible{border-color:var(--ring)!important;box-shadow:0 0 0 2px color-mix(in srgb,var(--ring) 25%,transparent)!important;outline:none}";

function Step({ C, s, row, onSet, onPay }) {
  const [at, setAt] = useState(null);
  const [busy, setBusy] = useState(false);
  const btn = useRef(null), pop = useRef(null);
  const base = { width: 26, height: 26, borderRadius: "50%", boxSizing: "border-box", display: "inline-flex", alignItems: "center", justifyContent: "center" };
  let el;
  if (s.k === "d") el = <span style={{ ...base, background: C.tealTint, border: "1px solid " + C.tealLine }}><svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke={C.tealText} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>;
  else if (s.k === "p") el = <span style={{ ...base, background: C.amberTint, border: "1.5px solid " + C.amberDot }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: C.amber }} /></span>;
  else if (s.k === "l") el = <span style={{ ...base, background: C.roseFill, color: "#fff", fontSize: 14, fontWeight: 800 }}>!</span>;
  else if (s.k === "n") el = <span style={{ ...base, fontSize: 14, color: C.faint }}>—</span>;
  else el = <span style={{ ...base, border: "1.5px solid " + C.borderLight }} />;
  useEffect(() => {
    if (!at) return undefined;
    const out = (e) => { if (!pop.current?.contains(e.target) && !btn.current?.contains(e.target)) setAt(null); };
    const esc = (e) => { if (e.key === "Escape") setAt(null); };
    const gone = () => setAt(null);
    document.addEventListener("mousedown", out); document.addEventListener("keydown", esc); window.addEventListener("resize", gone);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); window.removeEventListener("resize", gone); };
  }, [at]);
  const set = s.set || {};
  const label = RUN1_STEPS.find((x) => x.key === s.key)?.label || "";
  const openIt = () => {
    if (at) return setAt(null);
    const r = btn.current.getBoundingClientRect();
    const w = 280;
    setAt({ top: r.bottom + 6, left: Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12)), w });
  };
  const pick = async (v) => {
    if (v === set.current || busy) return;
    setBusy(true);
    await onSet?.(row.id, s.key, v, set.current);
    setBusy(false); setAt(null);
  };
  const settable = !!(set.options || set.pay);
  if (!settable) return <span title={`${s.tip}${set.locked ? ` — ${set.locked}` : ""}`} aria-label={`${label}: ${s.tip}`} style={{ display: "flex", justifyContent: "center" }}>{el}</span>;
  return (
    <span style={{ display: "flex", justifyContent: "center" }}>
      <button ref={btn} onClick={openIt} className="tv-stepbtn" title={`${s.tip} — click to change`} aria-label={`${label}: ${s.tip}. Change`} aria-haspopup="dialog" aria-expanded={!!at}
        style={{ "--ring": C.tealText, border: "1px solid " + (at ? C.tealText : C.borderLight), background: at ? C.inset : C.card, padding: "2px 4px 2px 2px", borderRadius: 999, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 2, boxShadow: at ? "0 0 0 2px " + C.tealTint : "none", transition: "border-color 120ms, box-shadow 120ms, background 120ms" }}>
        {el}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" fill="none" stroke={C.text2} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {}
      {at && createPortal(
        <div ref={pop} role="dialog" aria-label={`${label} — ${row.name}`} className="tv-enter"
          style={{ position: "fixed", top: at.top, left: at.left, width: at.w, zIndex: 900, background: C.card, border: "1px solid " + C.border, borderRadius: 12, boxShadow: C.shadowLoud, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>{label} · {row.name}</div>
          <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.4 }}>{s.tip}</div>
          {set.options && (
            <div role="radiogroup" aria-label={label} style={{ display: "flex", flexDirection: "column", gap: 2, opacity: busy ? 0.55 : 1 }}>
              {set.options.map((o) => (
                <label key={o.value} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "7px 6px", borderRadius: 8, cursor: busy ? "wait" : "pointer", background: o.value === set.current ? C.inset : "transparent" }}>
                  <input type="radio" name={`${row.id}-${s.key}`} value={o.value} checked={o.value === set.current} disabled={busy} onChange={() => pick(o.value)} style={{ marginTop: 3, accentColor: C.tealText }} />
                  <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    <span style={{ fontSize: 14, fontWeight: o.value === set.current ? 800 : 600, color: C.text }}>{o.label}</span>
                    {o.note && <span style={{ fontSize: 12, color: C.faint }}>{o.note}</span>}
                  </span>
                </label>
              ))}
            </div>
          )}
          {set.pay && <Button C={C} onClick={() => { setAt(null); onPay?.(set.pay); }} style={SMALL}>{set.label || "Mark paid…"}</Button>}
          {set.locked && <div style={{ fontSize: 13.5, color: C.text2, lineHeight: 1.45 }}>{set.locked}</div>}
          {busy && <div style={{ fontSize: 12.5, color: C.faint }}>Saving…</div>}
        </div>, document.body,
      )}
    </span>
  );
}

function StatusRow({ C, r, open, toggle, onReply, onNudge, onOpen, onFind, onPay, onMark, onSet, onFlagDelete, taskAct }) {
  const b = BALL[r.ball.kind] || BALL.none;
  const nt = r.next.tone ? tone(C, r.next.tone).fg : C.faint;
  const t = r.ball.thread;
  const act = () => {
    if (r.next.action === "reply" && t) return <Button C={C} kind="primary" onClick={() => onReply(t.thread_id)} style={SMALL}>Reply</Button>;
    if (r.next.action === "nudge" && t) return <Button C={C} onClick={() => onNudge(t.thread_id, r)} style={SMALL}>Nudge</Button>;
    if (r.next.action === "invoice" && (r.next.thread_id || t)) return <Button C={C} onClick={() => onNudge(r.next.thread_id || t.thread_id, r)} style={SMALL}>Ask for invoice</Button>;
    if (r.next.action === "order") return <Button C={C} onClick={() => onFind({ folder: "DRAFT", q: shortName(r.name) })} style={SMALL}>Find the PO draft</Button>;
    if (r.next.action === "pay" && r.next.invoice_id && onPay) return <Button C={C} onClick={() => onPay(r.next.invoice_id)} style={SMALL}>Mark paid…</Button>;
    if (r.next.action === "pay") return <Button C={C} onClick={() => onFind({ folder: "ALL", q: `${shortName(r.name)} invoice` })} style={SMALL}>Find the invoice</Button>;
    if (r.next.action === "task" && r.tasks?.[0]) return <Button C={C} onClick={() => onOpen(r.tasks[0].thread_id)} style={SMALL}>Open the email</Button>;
    return null;
  };
  const action = act();
  const chips = (r.tasks || []).filter((t) => !(r.next.action === "pay" && t.kind === "pay"));
  return (
    <div style={{ borderTop: "1px solid " + C.border, background: open ? C.inset : "transparent" }}>
      <div style={{ display: "grid", gridTemplateColumns: COLS, columnGap: 8, alignItems: "center", padding: "12px 20px" }}>
        <button onClick={toggle} aria-expanded={open} style={{ textAlign: "left", border: "none", background: "none", padding: 0, font: "inherit", color: C.text, cursor: "pointer", display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
          <span style={{ fontSize: 15, fontWeight: 800, display: "flex", gap: 6, alignItems: "center" }}>
            <span aria-hidden="true" style={{ fontSize: 11, color: C.faint, transform: open ? "rotate(90deg)" : "none", transition: "transform 160ms" }}>▶</span>{r.name}
          </span>
          <span style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.35 }}>{r.what}</span>
        </button>
        {r.steps.map((s, i) => <Step key={i} C={C} s={s} row={r} onSet={onSet} onPay={onPay} />)}
        <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Pill C={C} tone={b.tone} strong>{b.label}</Pill>
            {r.ball.days != null && <span style={{ fontSize: 12.5, fontWeight: 700, color: C.faint }}>{agoText(r.ball.days)}</span>}
            {r.ball.more > 0 && <span style={{ fontSize: 12.5, color: C.faint }}>+{r.ball.more} more</span>}
          </div>
          {t && <button onClick={() => onOpen(t.thread_id)} style={{ textAlign: "left", border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13.5, color: C.text2, lineHeight: 1.4, cursor: "pointer" }}>{t.last_said || t.subject}</button>}
        </div>
        {}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3, minWidth: 0 }}>
          <span title={ruleTip(r.next.rule)} style={{ fontSize: 14.5, fontWeight: 800, color: C.text, lineHeight: 1.35 }}>{r.next.text}</span>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: nt }}>{r.next.by}</span>
          {chips.length > 0 && <TaskChips C={C} tasks={chips} compact style={{ marginTop: 3, maxWidth: "100%" }} />}
          {action && <div style={{ marginTop: 6 }}>{action}</div>}
        </div>
      </div>
      {open && <Detail C={C} r={r} onReply={onReply} onNudge={onNudge} onOpen={onOpen} onMark={onMark} onFlagDelete={onFlagDelete} taskAct={taskAct} />}
    </div>
  );
}

function Fact({ C, label, children }) {
  return (
    <div style={{ display: "flex", gap: 10, fontSize: 14, lineHeight: 1.45 }}>
      <span style={{ width: 92, flex: "none", fontSize: 12.5, fontWeight: 700, color: C.faint, paddingTop: 2 }}>{label}</span>
      <span style={{ color: C.text, minWidth: 0 }}>{children}</span>
    </div>
  );
}

function Detail({ C, r, onReply, onNudge, onOpen, onMark, onFlagDelete, taskAct }) {
  const f = r.facts;
  const poOpen = ["t", "l", "p"].includes(r.steps[2].k);
  return (
    <div className="tv-enter" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 16, padding: "4px 20px 18px" }}>
      <section style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
        {r.tasks?.length > 0 && <>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>Tasks from their email</div>
          <TaskChips C={C} tasks={r.tasks} act={taskAct?.(null)} />
        </>}
        <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>Conversations</div>
        {!r.threads.length && <div style={{ fontSize: 14, color: C.text2 }}>No conversation with {r.name} yet.</div>}
        {r.threads.filter((t) => t.live).map((t) => {
          const turn = TURN[t.whose_turn] || TURN.none;
          const ours = shownAsks(t).filter((a) => a.by === "us");
          const theirs = (t.open_asks || []).filter((a) => a.by === "them");
          return (
            <div key={t.thread_id} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid " + C.border }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <Pill C={C} tone={turn.tone} strong>{turn.short}</Pill>
                <strong style={{ fontSize: 14.5 }}>{t.counterpart_name || t.counterpart_email}</strong>
                <span style={{ fontSize: 12.5, color: C.faint }}>{t.subject}</span>
              </div>
              {t.last_said && <div style={{ fontSize: 14, color: C.text2 }}>{t.last_said}</div>}
              {ours.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{ours.map((a, i) => <AskPill key={i} C={C} a={a} prefix="You: " onDismiss={taskAct && ((x) => taskAct(t.thread_id).askDismiss(t.thread_id, x))} />)}</div>}
              {theirs.length > 0 && <div style={{ fontSize: 13, color: C.text2 }}>Waiting on them: {theirs.map((a) => a.what).join(" · ")}</div>}
              {(t.promised || []).length > 0 && <div style={{ fontSize: 13, color: C.text2 }}>{t.promised.map((p) => `${p.who}: ${p.what}${p.by_date ? ` by ${fmtDay(new Date(p.by_date + "T00:00:00"))}` : ""}`).join(" · ")}</div>}
              <div style={{ display: "flex", gap: 6 }}>
                <Button C={C} kind={t.whose_turn === "us" ? "primary" : "quiet"} onClick={() => onReply(t.thread_id)} style={SMALL}>Reply</Button>
                {t.whose_turn === "them" && <Button C={C} onClick={() => onNudge(t.thread_id, r)} style={SMALL}>Nudge</Button>}
                <Button C={C} onClick={() => onOpen(t.thread_id)} style={SMALL}>Open</Button>
              </div>
            </div>
          );
        })}
        {r.threads.some((t) => !t.live) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingTop: 8, borderTop: "1px solid " + C.border }}>
            <div style={{ fontSize: 12.5, color: C.faint }}>Earlier conversations</div>
            {r.threads.filter((t) => !t.live).map((t) => (
              <button key={t.thread_id} onClick={() => onOpen(t.thread_id)} title="Open this conversation" style={{ font: "inherit", textAlign: "left", background: "transparent", border: "none", padding: "4px 0", cursor: "pointer", color: C.text2, fontSize: 13.5, display: "flex", gap: 8, minWidth: 0 }}>
                <span style={{ color: C.faint, flexShrink: 0, width: 52 }}>{t.last_message_at ? fmtDay(new Date(t.last_message_at)).replace(/^\w+, /, "") : ""}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      <section style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>Where it stands</div>
        <Fact C={C} label="PO">{f.po ? <>{f.po.number} · {f.po.status}{f.po.total ? ` · ${f.po.total}` : ""}{f.po.delivery_by ? ` · deliver by ${fmtDay(new Date(f.po.delivery_by + "T00:00:00"))}` : ""}{f.po.link && <> · <a href={f.po.link} target="_blank" rel="noreferrer" style={{ color: C.tealText }}>PDF</a></>}</> : f.mark === "ordered" ? "Ordered without a PO" : f.mark === "not_needed" ? "No PO needed" : "None yet"}</Fact>
        {f.orderBy && <Fact C={C} label="Order by">{fmtDay(f.orderBy)} · lead {f.lead} days</Fact>}
        <Fact C={C} label="Invoices">{f.invoices.length ? f.invoices.map((i) => <span key={i.number || i.amount} style={{ display: "block", color: i.overdue ? C.rose : C.text, fontWeight: i.overdue ? 800 : 500 }}>{i.amount}{i.number ? ` · #${i.number}` : ""}{i.due ? ` · ${i.overdue ? "was due" : "due"} ${fmtDay(new Date(i.due + "T00:00:00"))}` : ""}</span>) : "Nothing open"}</Fact>
        {f.shipment && <Fact C={C} label="Shipment">{f.shipment.carrier} {f.shipment.status}{f.shipment.eta ? ` · ETA ${fmtDay(new Date(f.shipment.eta + "T00:00:00"))}` : ""}{f.shipment.url && <> · <a href={f.shipment.url} target="_blank" rel="noreferrer" style={{ color: C.tealText }}>track</a></>}</Fact>}
        <Fact C={C} label="Terms">{f.terms || "TBD"}</Fact>
        <Fact C={C} label="Account">{f.account}</Fact>
        {f.prices.length > 0 && <Fact C={C} label="Prices">{f.prices.map((x, i) => <span key={i} style={{ display: "block", color: C.text2 }}>{x}</span>)}</Fact>}
        {f.flags.map((fl) => (
          <div key={fl.id} style={{ display: "flex", gap: 8, alignItems: "center", background: C.amberTint, border: "1px solid " + C.amberLine, borderRadius: 10, padding: "6px 6px 6px 12px", fontSize: 13.5, color: C.amber }}>
            <span style={{ flex: 1 }}>⚑ {fl.message}</span>
            <button onClick={() => onFlagDelete(fl.id)} aria-label="Delete flag" style={{ ...X(C), color: C.amber }}>✕</button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {poOpen && !f.mark && <Button C={C} onClick={() => onMark(r.id, "ordered")} style={SMALL}>✓ Ordered</Button>}
          {poOpen && !f.mark && <Button C={C} onClick={() => onMark(r.id, "not_needed")} style={SMALL}>No PO needed</Button>}
          {f.mark && <Button C={C} onClick={() => onMark(r.id, null)} style={SMALL}>Undo “{f.mark === "ordered" ? "Ordered" : "No PO needed"}”</Button>}
        </div>
      </section>
    </div>
  );
}
